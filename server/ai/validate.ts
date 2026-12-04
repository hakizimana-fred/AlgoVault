// Post-generation validation. The model is asked to follow the mode contract, but the application checks the result itself:
// hint levels cannot leak code, "all tests pass" claims need runner confirmation, complexity claims are cross-checked.
import type { ComplexityCheck, MentorMode, Warning } from '../../shared/ai.ts';
import { crossCheck, type StaticComplexity } from './static-complexity.ts';

export interface ValidateOpts { mode: MentorMode; hintLevel?: number; strict: boolean; confirmedPass: boolean; analysis?: StaticComplexity }
export interface Validated { text: string; warnings: Warning[]; alternative?: { code: string }; complexity?: ComplexityCheck }

interface Block { start: number; end: number; lang: string; body: string }
export function codeBlocks(text: string): Block[] {
  const out: Block[] = []; const re = /```([^\n`]*)\n([\s\S]*?)(```|$)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) { out.push({ start: m.index, end: m.index + m[0].length, lang: m[1]!.trim().toLowerCase(), body: m[2]! }); if (m[0].length === 0) re.lastIndex++; }
  return out;
}

const PSEUDO = new Set(['', 'text', 'txt', 'pseudocode', 'pseudo', 'plaintext']);
/** Returns the maximum number of code lines allowed in a block for this mode, or 0 when no code is allowed. */
function lineLimit(o: ValidateOpts, lang: string): number {
  if (o.mode === 'hint') {
    const l = o.hintLevel ?? 1;
    if (l <= 4) return 0;
    if (l === 5) return PSEUDO.has(lang) ? 40 : 0;
    if (l === 6) return 120;
    return 10;
  }
  if (o.mode === 'socratic') return 6;
  if (o.mode === 'debug') return o.strict ? 8 : 20;
  if (o.mode === 'review') return 120;
  if (o.mode === 'visual') return 0;
  return 60;
}

const PASS_SENTENCE = /\b(all|every)\b[^.!?\n]{0,40}\b(tests?|test cases?|cases)\b[^.!?\n]{0,20}\bpass(es|ed|ing)?\b|\b(your|this|the)\s+(code|solution|implementation|program)\s+(now\s+)?(is\s+|looks\s+|appears\s+to\s+be\s+|seems\s+)?(correct|accepted|passing|passes|right)\b|\b(passes|passed)\s+(all|every)\b/i;
const HEDGE = /\b(should|would|will|might|may|could|if|once|when|until|unless|whether|hope|aim|goal|ensure|check|verify|make sure|want|so that|until)\b/i;
export function findPassClaims(text: string): string[] {
  const clean = text.replace(/```[\s\S]*?```/g, ' ');
  return clean.split(/(?<=[.!?])\s+|\n+/).filter((s) => PASS_SENTENCE.test(s) && !HEDGE.test(s)).map((s) => s.trim().slice(0, 140));
}

export function validateResponse(raw: string, o: ValidateOpts): Validated {
  const warnings: Warning[] = [];
  let text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return { text: '', warnings: [{ kind: 'empty', message: 'The model returned an empty reply. Try again, or switch to a larger model in AI settings.' }] };

  let alternative: Validated['alternative'];
  if (o.mode === 'review') { // lift the proposed alternative out of the prose: it is shown side by side, never applied
    const idx = text.search(/^\s*#{0,4}\s*\**ALTERNATIVE\**\s*:?\s*$/m);
    if (idx >= 0) { const b = codeBlocks(text.slice(idx))[0]; if (b) { alternative = { code: b.body.replace(/\n$/, '') }; text = (text.slice(0, idx + b.start) + '*(the alternative is shown in the comparison below; it has not been run)*' + text.slice(idx + b.end)).trim(); } }
  }

  let removed = 0;
  const blocks = codeBlocks(text).reverse();
  for (const b of blocks) {
    if (alternative && b.body.trim() === alternative.code.trim()) continue;
    const limit = lineLimit(o, b.lang);
    const lines = b.body.replace(/\n$/, '').split('\n').length;
    if (lines > limit) { text = text.slice(0, b.start) + `*(code omitted: ${limit === 0 ? 'this mode and level do not include code' : `blocks longer than ${limit} lines are not shown in this mode`})*` + text.slice(b.end); removed++; }
  }
  if (removed) warnings.push({ kind: 'code-removed', message: `${removed} code block${removed > 1 ? 's were' : ' was'} removed because ${o.mode === 'hint' ? `hint level ${o.hintLevel ?? 1} does not include code` : 'this mode keeps you writing the code'}. Ask for a higher level if you want it.` });

  if (!o.confirmedPass) {
    const claims = findPassClaims(text);
    if (claims.length) warnings.push({ kind: 'unverified-pass-claim', message: 'The mentor said your code passes, but the local test runner has not confirmed that for your current code. Press Run: only its result counts.' });
  }

  let complexity: ComplexityCheck | undefined;
  if (o.analysis && ['complexity', 'review', 'dp', 'ask', 'debug'].includes(o.mode)) {
    complexity = crossCheck(text, o.analysis);
    const bad = complexity.claims.filter((c) => c.verdict === 'disagrees');
    if (bad.length) warnings.push({ kind: 'complexity-disagrees', message: `Complexity claim${bad.length > 1 ? 's' : ''} ${bad.map((c) => `${c.kind} ${c.text}`).join(', ')} differ${bad.length > 1 ? '' : 's'} from a static analysis of your code (time ${o.analysis.time}, space ${o.analysis.space}). The analysis is heuristic and can be wrong; work it out by counting operations before trusting either.` });
  }
  return { text, warnings, alternative, complexity };
}

/** Extracts the first JSON object from model output (tolerates code fences and surrounding prose). */
export function parseJsonObject(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  const s = t.indexOf('{'); if (s < 0) throw new Error('no JSON object found');
  for (let e = t.lastIndexOf('}'); e > s; e = t.lastIndexOf('}', e - 1)) { try { return JSON.parse(t.slice(s, e + 1)); } catch { /* try a shorter slice */ } }
  throw new Error('the JSON could not be parsed');
}

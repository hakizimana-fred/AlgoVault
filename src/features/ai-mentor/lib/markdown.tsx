// Small, safe Markdown renderer. It parses to a tree and renders React elements: model output is never inserted as HTML,
// links are shown as text (nothing in a reply can navigate or load a remote resource), and code blocks get highlighting and a copy button.
import { useState, type ReactNode } from 'react';

export type Inline = { k: 'text'; v: string } | { k: 'code'; v: string } | { k: 'b'; v: Inline[] } | { k: 'i'; v: Inline[] } | { k: 'link'; text: string; url: string };
export type Block =
  | { k: 'h'; level: number; v: Inline[] } | { k: 'p'; v: Inline[] } | { k: 'ul'; items: Inline[][]; ordered: boolean }
  | { k: 'code'; lang: string; v: string } | { k: 'quote'; v: Inline[] } | { k: 'hr' };

export function parseInline(s: string): Inline[] {
  const out: Inline[] = []; let i = 0; let text = '';
  const flush = () => { if (text) { out.push({ k: 'text', v: text }); text = ''; } };
  while (i < s.length) {
    const c = s[i]!;
    if (c === '`') { const e = s.indexOf('`', i + 1); if (e > i) { flush(); out.push({ k: 'code', v: s.slice(i + 1, e) }); i = e + 1; continue; } }
    if (c === '*' && s[i + 1] === '*') { const e = s.indexOf('**', i + 2); if (e > i + 2) { flush(); out.push({ k: 'b', v: parseInline(s.slice(i + 2, e)) }); i = e + 2; continue; } }
    if ((c === '*' || c === '_') && s[i + 1] !== ' ' && s[i + 1] !== c && (i === 0 || /[\s(]/.test(s[i - 1]!))) { const e = s.indexOf(c, i + 1); if (e > i + 1 && s[e - 1] !== ' ') { flush(); out.push({ k: 'i', v: parseInline(s.slice(i + 1, e)) }); i = e + 1; continue; } }
    if (c === '[') { const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(s.slice(i)); if (m) { flush(); out.push({ k: 'link', text: m[1]!, url: m[2]! }); i += m[0].length; continue; } }
    text += c; i++;
  }
  flush(); return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n'); const out: Block[] = []; let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^\s*```\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) { const body: string[] = []; i++; while (i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) body.push(lines[i++]!); i++; out.push({ k: 'code', lang: fence[1]!.toLowerCase(), v: body.join('\n') }); continue; }
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line); if (h) { out.push({ k: 'h', level: h[1]!.length, v: parseInline(h[2]!) }); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { out.push({ k: 'hr' }); i++; continue; }
    if (/^\s*>\s?/.test(line)) { const q: string[] = []; while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, '')); out.push({ k: 'quote', v: parseInline(q.join(' ')) }); continue; }
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (li) {
      const ordered = !li[1]; const items: Inline[][] = [];
      while (i < lines.length) { const m = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(lines[i]!); if (!m || !m[1] !== ordered) break; let t = m[3]!; i++; while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !/^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i]!)) t += ' ' + lines[i++]!.trim(); items.push(parseInline(t)); }
      out.push({ k: 'ul', items, ordered }); continue;
    }
    const p: string[] = [line.trim()]; i++;
    while (i < lines.length && lines[i]!.trim() && !/^\s*(```|#{1,4}\s|>|(?:[-*+]|\d+[.)])\s)/.test(lines[i]!)) p.push(lines[i++]!.trim());
    out.push({ k: 'p', v: parseInline(p.join(' ')) });
  }
  return out;
}

// ---- syntax highlighting (JS/TS-like and pseudocode): lexical only, no evaluation
const KW = new Set('const let var function return if else for while do break continue new class extends import export from of in typeof instanceof switch case default throw try catch finally async await yield this null undefined true false void delete interface type enum implements public private readonly static'.split(' '));
const TYPES = new Set(['number', 'string', 'boolean', 'any', 'unknown', 'never', 'Map', 'Set', 'Array', 'Promise', 'Record', 'Math', 'Infinity', 'NaN']);
export interface Tok { cls: '' | 'k' | 's' | 'c' | 'n' | 't'; v: string }
export function highlight(code: string, lang: string): Tok[] {
  if (!/^(ts|tsx|typescript|js|jsx|javascript|java|c|cpp|go|rust|python|py|text|pseudo|pseudocode|)$/.test(lang) || code.length > 20_000) return [{ cls: '', v: code }];
  const out: Tok[] = []; const re = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)/g; let last = 0; let m: RegExpExecArray | null;
  const push = (cls: Tok['cls'], v: string) => { if (v) out.push({ cls, v }); };
  while ((m = re.exec(code))) {
    push('', code.slice(last, m.index)); last = m.index + m[0].length;
    if (m[1] !== undefined) push(m[1].startsWith('#') && lang !== 'python' && lang !== 'py' && lang !== 'text' && lang !== 'pseudo' && lang !== 'pseudocode' ? '' : 'c', m[1]);
    else if (m[2] !== undefined) push('s', m[2]); else if (m[3] !== undefined) push('n', m[3]);
    else push(KW.has(m[4]!) ? 'k' : TYPES.has(m[4]!) ? 't' : '', m[4]!);
  }
  push('', code.slice(last)); return out;
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn !px-1.5 !py-0 text-[11px]" aria-label={`${label} code`} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }).catch(() => {}); }}>{done ? 'Copied' : label}</button>;
}

function renderInline(parts: Inline[]): ReactNode[] {
  return parts.map((p, i) => {
    switch (p.k) {
      case 'text': return p.v;
      case 'code': return <code key={i} className="mono rounded bg-bg px-1 text-[12px]">{p.v}</code>;
      case 'b': return <strong key={i}>{renderInline(p.v)}</strong>;
      case 'i': return <em key={i}>{renderInline(p.v)}</em>;
      case 'link': return <span key={i}>{p.text} <span className="text-muted" title="Links in mentor replies are shown as text and never opened from here">({p.url.slice(0, 80)})</span></span>;
    }
  });
}

export function CodeBlock({ lang, code }: { lang: string; code: string }) {
  return (
    <figure className="my-2 overflow-hidden rounded border border-line bg-bg">
      <figcaption className="flex items-center justify-between border-b border-line px-2 py-0.5 text-[11px] text-muted"><span>{lang || 'code'}</span><CopyButton text={code} /></figcaption>
      <pre className="mono m-0 max-h-80 overflow-auto p-2 text-[12px] leading-snug"><code>{highlight(code, lang).map((t, i) => (t.cls ? <span key={i} className={`tok-${t.cls}`}>{t.v}</span> : t.v))}</code></pre>
    </figure>
  );
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md space-y-2">
      {parseMarkdown(text).map((b, i) => {
        switch (b.k) {
          case 'h': return <p key={i} className={`font-semibold ${b.level <= 2 ? 'text-[14px]' : ''}`}>{renderInline(b.v)}</p>;
          case 'p': return <p key={i}>{renderInline(b.v)}</p>;
          case 'ul': { const L = b.ordered ? 'ol' : 'ul'; return <L key={i} className={`${b.ordered ? 'list-decimal' : 'list-disc'} space-y-0.5 pl-5`}>{b.items.map((it, k) => <li key={k}>{renderInline(it)}</li>)}</L>; }
          case 'code': return <CodeBlock key={i} lang={b.lang} code={b.v} />;
          case 'quote': return <blockquote key={i} className="border-l-2 border-line pl-2 text-muted">{renderInline(b.v)}</blockquote>;
          case 'hr': return <hr key={i} className="border-line" />;
        }
      })}
    </div>
  );
}

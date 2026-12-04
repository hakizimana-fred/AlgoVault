// Deterministic evidence the AI Mentor contributes to the skill model.
// The model's own words never change a mastery estimate. Only recorded events do, through fixed rules:
//   - solved after AI hints   -> supplementary evidence, weaker with higher hint levels (the problem outcome itself is already
//                                 counted as "solved with hints" by the learner model, so these have low weight)
//   - transfer                -> after an assisted solve (level >= 3 or a full explanation), a DIFFERENT problem with the same primary
//                                 skill solved with no help at all is strong positive evidence
//   - verified challenges     -> solved generated challenges (validated by running both reference and brute force)
//   - correct complexity claim-> the learner's own time/space claim matched the static analysis (medium confidence only)
import type { DatabaseSync } from 'node:sqlite';
import { skillsOfProblem, type LabInfo, type ProblemInfo, type Skill, SKILLS } from '../learn/model.ts';

type Row = Record<string, unknown>;
const ms = (iso: unknown) => Date.parse(String(iso));
export const ASSISTED_VALUE = (maxLevel: number, full: boolean): number => (full || maxLevel >= 6 ? 0.3 : maxLevel >= 5 ? 0.5 : maxLevel >= 3 ? 0.7 : 0.85);

export function aiEvidence(db: DatabaseSync, problems: ProblemInfo[]): LabInfo[] {
  const out: LabInfo[] = []; const byId = new Map(problems.map((p) => [p.id, p]));
  const acceptedAfter = db.prepare("SELECT MIN(created_at) AS t FROM submissions WHERE problem_id = ? AND kind='submit' AND status='ACCEPTED' AND mode='practice' AND created_at >= ?");
  const states = db.prepare('SELECT * FROM ai_hint_state WHERE hints_requested > 0').all() as Row[];
  const assisted: { id: number; skill: Skill; at: number; strong: boolean }[] = [];
  for (const st of states) {
    const p = byId.get(Number(st.problem_id)); const skill = p ? skillsOfProblem(p)[0] : undefined; if (!p || !skill || !st.first_hint_at) continue;
    const t = (acceptedAfter.get(p.id, String(st.first_hint_at)) as { t: string | null }).t; if (!t) continue;
    const maxLevel = Number(st.max_level); const full = !!st.full_solution;
    out.push({ skill, value: ASSISTED_VALUE(maxLevel, full), weight: 0.3, at: ms(t), note: `Solved ${p.title} after AI mentor help (highest hint level ${maxLevel}${full ? ', full explanation used' : ''})` });
    if (maxLevel >= 3 || full) assisted.push({ id: p.id, skill, at: ms(t), strong: true });
  }
  if (assisted.length) {
    const indep = db.prepare("SELECT problem_id, MIN(created_at) AS t FROM submissions WHERE kind='submit' AND status='ACCEPTED' AND mode='practice' AND used_hints=0 GROUP BY problem_id").all() as Row[];
    const helped = new Set(states.map((s) => Number(s.problem_id)));
    for (const a of assisted) {
      const hit = indep.map((r) => ({ p: byId.get(Number(r.problem_id)), at: ms(r.t) })).filter((x) => x.p && x.p.id !== a.id && !helped.has(x.p.id) && x.at > a.at && skillsOfProblem(x.p)[0] === a.skill).sort((x, y) => x.at - y.at)[0];
      if (hit) out.push({ skill: a.skill, value: 1, weight: 0.8, at: hit.at, note: `Transfer: after mentor help on ${byId.get(a.id)!.title}, solved ${hit.p!.title} (same skill) with no help` });
    }
  }
  for (const r of db.prepare('SELECT title, def_json, reveal, solved_at FROM ai_challenges WHERE solved_at IS NOT NULL').all() as Row[]) {
    const skills = (JSON.parse(String(r.def_json)) as { skills: string[] }).skills.filter((s): s is Skill => (SKILLS as readonly string[]).includes(s));
    const reveal = Number(r.reveal);
    for (const skill of skills) out.push({ skill, value: reveal === 0 ? 1 : reveal <= 2 ? 0.8 : 0.5, weight: 0.5, at: ms(r.solved_at), note: `Solved verified AI-generated challenge "${r.title}"${reveal ? ` (${reveal} hint/explanation step(s) revealed)` : ''}` });
  }
  for (const r of db.prepare("SELECT created_at FROM ai_claims WHERE verdict = 'consistent' AND confidence = 'medium'").all() as Row[]) out.push({ skill: 'complexity analysis', value: 1, weight: 0.4, at: ms(r.created_at), note: 'Own complexity claim matched the static analysis of the code' });
  return out;
}

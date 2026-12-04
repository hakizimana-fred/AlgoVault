import type { DatabaseSync } from 'node:sqlite';
import { growthOf, predictionFor, type BenchSeries } from '../../shared/complexity.ts';
import { getContent } from '../core/catalog.ts';
import { dueReviews, listProblems } from '../core/progress.ts';
import { aiEvidence } from '../ai/evidence.ts';
import { trialEvidence } from './trials.ts';
import { TEMPLATES } from './challenges.ts';
import { QUESTIONS } from './diagnostic.ts';
import { analyzeWeaknesses, collectEvidence, computeSkills, currentStage, recommend, type AnalysisInput, type ComplexityInfo, type DiagnosticInfo, type LabInfo, skillsOfProblem, type ProblemInfo, type Recommendation, type SkillStatus, type Weakness } from './model.ts';

type Row = Record<string, unknown>;
const ms = (iso: unknown) => Date.parse(String(iso));

/** Reads the learner's recorded history and converts it into the model's input. */
export function loadAnalysisInput(db: DatabaseSync, now = Date.now()): AnalysisInput {
  const problems: ProblemInfo[] = listProblems(db).map((p) => ({ id: p.id, title: p.title, difficulty: p.difficulty as ProblemInfo['difficulty'], topic: p.topic, patterns: p.patterns, solved: p.status.startsWith('solved'), hasTests: !!getContent(p.id), status: p.status, lastActivityAt: p.lastActivityAt }));
  const submissions = (db.prepare('SELECT id, problem_id, kind, mode, status, used_hints, created_at FROM submissions').all() as Row[]).map((r) => ({ id: Number(r.id), problemId: Number(r.problem_id), kind: String(r.kind), mode: String(r.mode), status: String(r.status), usedHints: !!r.used_hints, at: ms(r.created_at) }));
  const findings = (db.prepare('SELECT f.submission_id, s.problem_id, f.category, f.kind, f.confidence, f.rule, s.created_at FROM submission_findings f JOIN submissions s ON s.id = f.submission_id').all() as Row[]).map((r) => ({ submissionId: Number(r.submission_id), problemId: Number(r.problem_id), category: String(r.category), kind: String(r.kind), confidence: String(r.confidence), rule: String(r.rule), at: ms(r.created_at) }));
  const reviews = (db.prepare('SELECT problem_id, reviewed_at, rating, interval_days FROM review_log').all() as Row[]).map((r) => ({ problemId: Number(r.problem_id), rating: String(r.rating) as 'again' | 'hard' | 'good' | 'easy', at: ms(r.reviewed_at), intervalDays: Number(r.interval_days) }));

  const complexity: ComplexityInfo[] = [];
  const seen = new Set<string>();
  for (const r of db.prepare('SELECT exercise_id, correct, created_at FROM complexity_answers ORDER BY id').all() as Row[]) {
    const id = String(r.exercise_id); if (seen.has(id)) continue; seen.add(id); // only the first attempt of an exercise counts
    complexity.push({ kind: 'exercise', id, correct: !!r.correct, at: ms(r.created_at) });
  }
  for (const r of db.prepare('SELECT id, predictions_json, results_json, created_at FROM complexity_runs').all() as Row[]) {
    const preds = JSON.parse(String(r.predictions_json)) as Record<string, string>; const series = JSON.parse(String(r.results_json)) as BenchSeries[];
    for (const s of series) { const g = growthOf(s.points); if (g && preds[s.id]) complexity.push({ kind: 'prediction', id: `${r.id}:${s.id}`, correct: predictionFor(g.doublingRatio) === preds[s.id], at: ms(r.created_at) }); }
  }

  const labs: LabInfo[] = (db.prepare('SELECT id, problem, mode, reveals, created_at FROM dp_attempts').all() as Row[]).map((r) => {
    const reveals = Number(r.reveals); const guided = r.mode === 'guided';
    return { skill: 'dynamic programming' as const, at: ms(r.created_at), value: reveals > 0 ? 0.4 : guided ? 0.7 : 1, note: `DP table "${r.problem}" (${r.mode}${reveals ? `, ${reveals} revealed` : ''})` };
  });
  const pById = new Map(problems.map((p) => [p.id, p]));
  for (const r of db.prepare('SELECT problem_id, complete, created_at FROM explanations ORDER BY id').all() as Row[]) {
    const p = pById.get(Number(r.problem_id)); const skill = p ? skillsOfProblem(p)[0] : undefined; if (!skill) continue;
    labs.push({ skill, at: ms(r.created_at), value: r.complete ? 1 : 0.5, note: `Explained ${p!.title} in own words (${r.complete ? 'covered the key ideas' : 'missing key ideas'})` });
  }
  for (const r of db.prepare('SELECT template, mode, reveal, solved_at FROM challenge_state WHERE solved_at IS NOT NULL').all() as Row[]) {
    const t = TEMPLATES.find((x) => x.id === r.template); if (!t) continue; const mutation = r.mode === 'mutation';
    labs.push({ skill: mutation ? 'debugging' : (t.skill as LabInfo['skill']), at: ms(r.solved_at), value: Number(r.reveal) === 0 ? 1 : Number(r.reveal) === 1 ? 0.8 : 0.5, note: `${mutation ? 'Fixed a bug in' : 'Solved'} generated challenge "${t.title}"${Number(r.reveal) ? ` (hint level ${r.reveal})` : ''}` });
  }
  for (const e of trialEvidence(db)) labs.push({ skill: e.skill as LabInfo['skill'], value: e.value, weight: e.weight, at: ms(e.at), note: e.note });
  labs.push(...aiEvidence(db, problems));
  const diagnostic: DiagnosticInfo[] = [];
  const last = db.prepare('SELECT results_json, created_at FROM diagnostic_attempts ORDER BY id DESC LIMIT 1').get() as Row | undefined;
  if (last) for (const q of (JSON.parse(String(last.results_json)) as { perQuestion: { id: string; correct: boolean; stage: number }[] }).perQuestion) {
    const def = QUESTIONS.find((x) => x.id === q.id); if (def) diagnostic.push({ skill: def.skill, correct: q.correct, at: ms(last.created_at), stage: q.stage });
  }
  return { problems, submissions, findings, reviews, complexity, diagnostic, labs, now };
}

export interface LearningSummary {
  skills: SkillStatus[]; stage: { n: number; name: string; missing: string[] };
  strengths: { skill: string; state: string; why: string }[]; weaknesses: Weakness[]; recommendations: Recommendation[];
  diagnosticTaken: boolean; evidenceCount: number;
}

export function buildLearningSummary(db: DatabaseSync, today?: string, now = Date.now()): LearningSummary {
  const inp = loadAnalysisInput(db, now);
  const evidence = collectEvidence(inp);
  const skills = computeSkills(evidence, now);
  const weaknesses = analyzeWeaknesses(inp);
  const diagnosticTaken = inp.diagnostic.length > 0;
  const recommendations = recommend({ problems: inp.problems, skills, weaknesses, dueReviewIds: dueReviews(db, today).map((d) => d.problemId), diagnosticTaken, hasAnyEvidence: evidence.some((e) => e.source !== 'diagnostic') });
  return {
    skills, stage: currentStage(skills), weaknesses, recommendations, diagnosticTaken, evidenceCount: evidence.length,
    strengths: skills.filter((s) => s.state === 'Proficient' || s.state === 'Mastered').map((s) => ({ skill: s.skill, state: s.state, why: s.because[0] ?? '' })),
  };
}

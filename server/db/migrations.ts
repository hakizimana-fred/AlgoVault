export interface Migration { version: number; sql: string }

// Append-only. Never edit a released migration; add a new one.
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
CREATE TABLE problems (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  url TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  topic TEXT NOT NULL,
  patterns TEXT NOT NULL,
  metadata TEXT NOT NULL,
  premium INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL
);
CREATE TABLE problem_state (
  problem_id INTEGER PRIMARY KEY,
  bookmarked INTEGER NOT NULL DEFAULT 0,
  seconds_spent INTEGER NOT NULL DEFAULT 0,
  first_opened_at TEXT,
  last_activity_at TEXT
);
CREATE TABLE drafts (
  problem_id INTEGER NOT NULL,
  language TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'practice',
  code TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (problem_id, language, mode)
);
CREATE TABLE submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                -- 'run' | 'submit'
  mode TEXT NOT NULL DEFAULT 'practice', -- 'practice' | 'review'
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  status TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  measured_ms REAL,
  wall_ms INTEGER,
  used_hints INTEGER NOT NULL DEFAULT 0,
  results_json TEXT,
  diagnostics_json TEXT,
  message TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_submissions_problem ON submissions(problem_id, id DESC);
CREATE INDEX idx_submissions_created ON submissions(created_at);
CREATE TABLE notes (
  problem_id INTEGER PRIMARY KEY,
  initial_approach TEXT NOT NULL DEFAULT '',
  final_approach TEXT NOT NULL DEFAULT '',
  insights TEXT NOT NULL DEFAULT '',
  mistakes TEXT NOT NULL DEFAULT '',
  time_complexity TEXT NOT NULL DEFAULT '',
  space_complexity TEXT NOT NULL DEFAULT '',
  alternatives TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE TABLE reviews (
  problem_id INTEGER PRIMARY KEY,
  due_date TEXT NOT NULL,            -- local calendar date YYYY-MM-DD
  step INTEGER NOT NULL DEFAULT 0,
  ease REAL NOT NULL DEFAULT 2.0,
  lapses INTEGER NOT NULL DEFAULT 0,
  interval_days INTEGER NOT NULL DEFAULT 1,
  last_reviewed_at TEXT
);
CREATE TABLE review_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL,
  reviewed_at TEXT NOT NULL,
  rating TEXT NOT NULL,
  interval_days INTEGER NOT NULL,
  step INTEGER NOT NULL
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  },
  {
    version: 2,
    sql: `
CREATE TABLE statements (
  problem_id INTEGER PRIMARY KEY,
  body TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
`,
  },
  {
    version: 3,
    sql: `
CREATE TABLE coach_progress (
  problem_id INTEGER PRIMARY KEY,
  max_level INTEGER NOT NULL DEFAULT 0,        -- highest assistance level requested (0 = independent)
  answers_json TEXT NOT NULL DEFAULT '{}',     -- the learner's own answers per decomposition step
  revealed_json TEXT NOT NULL DEFAULT '[]',    -- step ids whose reference answer was shown
  updated_at TEXT NOT NULL
);
CREATE TABLE submission_findings (
  submission_id INTEGER NOT NULL,
  rule TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL,
  confidence TEXT NOT NULL,
  symptom TEXT NOT NULL,
  PRIMARY KEY (submission_id, rule)
);
CREATE TABLE learn_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                          -- 'coach_level' | 'finding_hint' | 'finding_detail' | 'reference_shown' ...
  problem_id INTEGER,
  detail TEXT,
  at TEXT NOT NULL
);
CREATE INDEX idx_learn_events_problem ON learn_events(problem_id, id DESC);
`,
  },
  {
    version: 4,
    sql: `
CREATE TABLE complexity_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment TEXT NOT NULL,
  predictions_json TEXT NOT NULL,      -- what the learner predicted before running, per implementation
  results_json TEXT NOT NULL,          -- measured series
  created_at TEXT NOT NULL
);
CREATE TABLE complexity_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exercise_id TEXT NOT NULL,
  choice TEXT NOT NULL,
  correct INTEGER NOT NULL,
  reasoning TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_complexity_answers_ex ON complexity_answers(exercise_id, id DESC);
`,
  },
  {
    version: 5,
    sql: `
CREATE TABLE diagnostic_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  answers_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`,
  },
  {
    version: 6,
    sql: `
CREATE TABLE pattern_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  mode TEXT NOT NULL,                 -- guided | open | blind
  chosen_json TEXT NOT NULL,          -- pattern ids chosen (or detected from free text)
  correct INTEGER NOT NULL,
  straightforward TEXT NOT NULL DEFAULT '',
  reasoning TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',      -- blind mode: the learner's own words
  self_graded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_pattern_attempts_item ON pattern_attempts(item_id, id DESC);
`,
  },
  {
    version: 7,
    sql: `
CREATE TABLE dp_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem TEXT NOT NULL,
  mode TEXT NOT NULL,                 -- guided | partial | blank (how much of the table was prefilled)
  checks INTEGER NOT NULL,            -- how many times the learner pressed Check before finishing
  reveals INTEGER NOT NULL,           -- cells revealed instead of computed
  created_at TEXT NOT NULL
);
`,
  },
  {
    version: 8,
    sql: `
CREATE TABLE explanations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  complete INTEGER NOT NULL,           -- did the keyword check find all required ideas?
  assessment_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_explanations_problem ON explanations(problem_id, id DESC);
`,
  },
  {
    version: 9,
    sql: `
CREATE TABLE challenge_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,                   -- template:seed:mode:params
  template TEXT NOT NULL,
  seed INTEGER NOT NULL,
  mode TEXT NOT NULL,                  -- solve | mutation
  status TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_challenge_attempts_key ON challenge_attempts(key, id DESC);
CREATE TABLE challenge_state (
  key TEXT PRIMARY KEY,
  template TEXT NOT NULL,
  mode TEXT NOT NULL,
  reveal INTEGER NOT NULL DEFAULT 0,   -- highest bug-hint level used
  solved_at TEXT
);
CREATE TABLE challenge_drafts (
  key TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`,
  },
  {
    version: 10,
    sql: `
CREATE TABLE trials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_id TEXT NOT NULL,              -- which authored trial (hidden from the learner until it is over)
  seed INTEGER NOT NULL,
  stage TEXT NOT NULL,                 -- understand | constraints | approach | implement | complexity | justify | variation | done | abandoned
  data_json TEXT NOT NULL,             -- answers (locked once submitted), code, run records, stage times
  feedback_json TEXT,                  -- per-dimension feedback; there is no overall score
  created_at TEXT NOT NULL,
  finished_at TEXT
);
`,
  },
  {
    version: 11,
    sql: `
CREATE TABLE ai_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,                 -- problem | concept | complexity
  problem_id INTEGER,
  topic TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_ai_conv_problem ON ai_conversations(problem_id, updated_at DESC);
CREATE TABLE ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  role TEXT NOT NULL,                  -- user | assistant
  mode TEXT NOT NULL,
  content TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}', -- model, stats, warnings, hint level, plan; never the full prompt or context
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ai_msg_conv ON ai_messages(conversation_id, id);
CREATE TABLE ai_hint_state (
  problem_id INTEGER PRIMARY KEY,
  hints_requested INTEGER NOT NULL DEFAULT 0,
  max_level INTEGER NOT NULL DEFAULT 0,
  full_solution INTEGER NOT NULL DEFAULT 0,
  strict_paused INTEGER NOT NULL DEFAULT 0,
  approach TEXT NOT NULL DEFAULT '',
  first_hint_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE ai_hint_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL,
  level INTEGER NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE ai_challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_problem_id INTEGER,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  def_json TEXT NOT NULL,              -- validated definition incl. tests and the verified reference
  validation_json TEXT NOT NULL,       -- what was checked and how
  model TEXT NOT NULL,
  draft TEXT NOT NULL DEFAULT '',
  reveal INTEGER NOT NULL DEFAULT 0,
  solved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE ai_challenge_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE ai_dp_drafts (
  problem_key TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE ai_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER,
  time_claim TEXT NOT NULL,
  space_claim TEXT NOT NULL,
  static_time TEXT NOT NULL,
  static_space TEXT NOT NULL,
  confidence TEXT NOT NULL,
  verdict TEXT NOT NULL,               -- consistent | disagrees | unchecked
  created_at TEXT NOT NULL
);
`,
  },
];

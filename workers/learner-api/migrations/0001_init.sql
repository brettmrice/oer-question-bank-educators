-- MLSASCP Learner API — Initial Cloudflare D1 Schema (SQLite)

CREATE TABLE IF NOT EXISTS learners (
  github_id INTEGER PRIMARY KEY,
  github_login TEXT NOT NULL,
  display_name TEXT,
  contribute_benchmarks INTEGER NOT NULL DEFAULT 1,
  daily_goal_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  educator_github_id INTEGER NOT NULL,
  educator_login TEXT NOT NULL,
  educator_email TEXT NOT NULL,
  title TEXT NOT NULL,
  term TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  learner_github_id INTEGER NOT NULL,
  course_display_name TEXT,
  student_identifier TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  joined_at TEXT NOT NULL,
  UNIQUE(course_id, learner_github_id),
  FOREIGN KEY (course_id) REFERENCES courses(id),
  FOREIGN KEY (learner_github_id) REFERENCES learners(github_id)
);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  mode TEXT NOT NULL,
  time_limit_seconds INTEGER,
  max_attempts INTEGER,
  due_at TEXT,
  feedback_policy TEXT NOT NULL DEFAULT 'immediate',
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (course_id) REFERENCES courses(id)
);

CREATE TABLE IF NOT EXISTS learner_attempts (
  id TEXT PRIMARY KEY,
  learner_github_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT,
  assignment_id TEXT,
  title TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  total_questions INTEGER NOT NULL,
  correct_count INTEGER NOT NULL DEFAULT 0,
  score_pct REAL,
  adaptive_score REAL,
  adaptive_theta REAL,
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  benchmark_recorded INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  FOREIGN KEY (learner_github_id) REFERENCES learners(github_id)
);

CREATE TABLE IF NOT EXISTS shared_attempts (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  learner_github_id INTEGER NOT NULL,
  assignment_id TEXT,
  shared_at TEXT NOT NULL,
  share_source TEXT NOT NULL,
  UNIQUE(attempt_id, course_id),
  FOREIGN KEY (attempt_id) REFERENCES learner_attempts(id),
  FOREIGN KEY (course_id) REFERENCES courses(id),
  FOREIGN KEY (learner_github_id) REFERENCES learners(github_id)
);

CREATE TABLE IF NOT EXISTS global_question_stats (
  question_id TEXT PRIMARY KEY,
  discipline_code TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_time_ms INTEGER NOT NULL DEFAULT 0,
  option_counts_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS global_bucket_stats (
  bucket_key TEXT PRIMARY KEY,
  bucket_type TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  score_sum REAL NOT NULL DEFAULT 0,
  histogram_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_learner_updated
  ON learner_attempts(learner_github_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_attempts_assignment
  ON learner_attempts(assignment_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_learner
  ON enrollments(learner_github_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course
  ON enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_shared_course
  ON shared_attempts(course_id);
CREATE INDEX IF NOT EXISTS idx_shared_attempt
  ON shared_attempts(attempt_id);
CREATE INDEX IF NOT EXISTS idx_assignments_course
  ON assignments(course_id);
CREATE INDEX IF NOT EXISTS idx_courses_educator
  ON courses(educator_github_id, archived, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_learner
  ON shared_attempts(learner_github_id, course_id);

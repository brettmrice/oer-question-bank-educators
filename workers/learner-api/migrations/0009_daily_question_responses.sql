CREATE TABLE IF NOT EXISTS daily_question_responses (
  day TEXT PRIMARY KEY,
  response_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

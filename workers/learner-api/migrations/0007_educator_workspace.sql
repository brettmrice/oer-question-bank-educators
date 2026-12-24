-- Educator workspace auto-sync (quizzes, bookmarks/ratings/notes, remixes, search history, adaptive attempts)

CREATE TABLE IF NOT EXISTS educator_workspaces (
  github_id INTEGER PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (github_id) REFERENCES learners(github_id) ON DELETE CASCADE
);

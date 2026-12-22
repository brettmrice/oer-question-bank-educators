-- Security hardening: store assignment answer keys server-side and support explicit educator role overrides.
ALTER TABLE assignments ADD COLUMN answer_key_json TEXT;

CREATE TABLE IF NOT EXISTS educator_overrides (
  github_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')),
  note TEXT,
  updated_at TEXT NOT NULL
);

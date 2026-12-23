-- Email-linked and domain-verified course invite codes.
ALTER TABLE enrollments ADD COLUMN verified_email TEXT;

CREATE TABLE IF NOT EXISTS course_invites (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  student_email TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  created_at TEXT NOT NULL,
  accepted_by_github_id INTEGER,
  accepted_at TEXT,
  FOREIGN KEY (course_id) REFERENCES courses(id),
  FOREIGN KEY (accepted_by_github_id) REFERENCES learners(github_id)
);

CREATE INDEX IF NOT EXISTS idx_course_invites_course
  ON course_invites(course_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_course_invites_pending_email
  ON course_invites(course_id, student_email)
  WHERE status = 'pending';

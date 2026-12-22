-- Add missing indexes for educator course listing and learner shared-attempt lookups.
CREATE INDEX IF NOT EXISTS idx_courses_educator
  ON courses(educator_github_id, archived, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_learner
  ON shared_attempts(learner_github_id, course_id);

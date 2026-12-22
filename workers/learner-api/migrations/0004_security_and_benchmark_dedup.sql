-- Deduplicates anonymous global benchmark contributions to at most 1 vote per (learner, stat_key)
-- so a single authenticated user retaking a question or quiz cannot skew global difficulty/percentile stats.
CREATE TABLE IF NOT EXISTS benchmark_voter_dedup (
  learner_github_id INTEGER NOT NULL,
  stat_key TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (learner_github_id, stat_key)
);

-- Prevents concurrent active in_progress attempts per (assignment, learner) to block timer-hopping across attempt IDs.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_assigned_attempt
  ON learner_attempts(assignment_id, learner_github_id)
  WHERE assignment_id IS NOT NULL AND status = 'in_progress';

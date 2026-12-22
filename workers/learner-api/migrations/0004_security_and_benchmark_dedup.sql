-- Deduplicates anonymous global benchmark contributions using a non-PII keyed SHA-256 voter_hash
-- so cycling DELETE /api/me -> PUT /api/attempts cannot poison global difficulty/percentile stats.
CREATE TABLE IF NOT EXISTS benchmark_voter_dedup (
  voter_hash TEXT NOT NULL,
  stat_key TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (voter_hash, stat_key)
);

-- Prevents concurrent active in_progress attempts per (assignment, learner) to block timer-hopping across attempt IDs.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_assigned_attempt
  ON learner_attempts(assignment_id, learner_github_id)
  WHERE assignment_id IS NOT NULL AND status = 'in_progress';

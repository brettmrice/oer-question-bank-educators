-- Adds streaming sufficient-statistics columns for point-biserial item discrimination (r_pb)
-- computed incrementally from completed attempts with >= 5 scored items. Zero raw PII stored.
ALTER TABLE global_question_stats ADD COLUMN disc_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE global_question_stats ADD COLUMN disc_correct_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE global_question_stats ADD COLUMN disc_score_sum REAL NOT NULL DEFAULT 0;
ALTER TABLE global_question_stats ADD COLUMN disc_score_sq_sum REAL NOT NULL DEFAULT 0;
ALTER TABLE global_question_stats ADD COLUMN disc_correct_score_sum REAL NOT NULL DEFAULT 0;

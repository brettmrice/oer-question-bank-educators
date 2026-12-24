-- Cross-view / cross-device Usage Study telemetry consent sync

ALTER TABLE learners ADD COLUMN telemetry_consent TEXT;
ALTER TABLE learners ADD COLUMN telemetry_consent_updated_at TEXT;

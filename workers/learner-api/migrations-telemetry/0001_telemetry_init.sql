-- OER Question Bank — Dedicated Telemetry Research Database (Cloudflare D1 / SQLite)
-- Physically isolated from oer-learner-db (zero PII: no emails, handles, IPs, or raw free text).

CREATE TABLE IF NOT EXISTS telemetry_events (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  app_mode TEXT NOT NULL CHECK (app_mode IN ('educator', 'learner')),
  consent_version TEXT NOT NULL,
  event_name TEXT NOT NULL,
  event_family TEXT NOT NULL,
  client_ts TEXT NOT NULL,
  received_at TEXT NOT NULL,
  backfilled INTEGER NOT NULL DEFAULT 0,
  viewport_class TEXT,
  theme TEXT,
  app_version TEXT,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_received_at
  ON telemetry_events(received_at, id);
CREATE INDEX IF NOT EXISTS idx_telemetry_participant_ts
  ON telemetry_events(participant_id, client_ts);
CREATE INDEX IF NOT EXISTS idx_telemetry_session_ts
  ON telemetry_events(session_id, client_ts);
CREATE INDEX IF NOT EXISTS idx_telemetry_family_name
  ON telemetry_events(event_family, event_name);

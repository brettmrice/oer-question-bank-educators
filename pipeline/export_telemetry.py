#!/usr/bin/env python3
"""Export anonymized telemetry events from /api/telemetry/export to Parquet, CSV, and Markdown docs."""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

EVENT_COLUMNS = [
    "id",
    "participant_id",
    "session_id",
    "app_mode",
    "consent_version",
    "event_name",
    "event_family",
    "client_ts",
    "received_at",
    "backfilled",
    "viewport_class",
    "theme",
    "app_version",
    "payload_json",
]

SESSION_COLUMNS = [
    "session_id",
    "participant_id",
    "app_mode",
    "consent_version",
    "first_client_ts",
    "last_client_ts",
    "event_count",
    "backfilled_count",
    "viewport_class",
    "theme",
]

DATA_DICTIONARY_MD = """# OER Question Bank Research Telemetry Data Dictionary

Generated automatically by `pipeline/export_telemetry.py`.

All rows are anonymized and metadata-only (no emails, GitHub handles, IP addresses, raw search queries, custom quiz titles, or question text).

## `events.parquet` / `events.csv`

| Column | Type | Description |
| --- | --- | --- |
| `id` | string | Unique event UUID (`evt_...`). |
| `participant_id` | string | Anonymous participant UUID (`p_...`). Cleared on opt-out unless the participant enables session linking. |
| `session_id` | string | Ephemeral browser tab session UUID (`s_...`). |
| `app_mode` | string | `'educator'` or `'learner'`. |
| `consent_version` | string | Version string of the study disclosure shown at consent time. |
| `event_name` | string | Specific event name (e.g., `view_change`, `item_dwell`, `quiz_export`, `study_opt_out`). |
| `event_family` | string | Event category: `consent`, `workflow`, `item`, `search`, `friction`, or `pointer`. |
| `client_ts` | ISO-8601 string | Client event timestamp (UTC). |
| `received_at` | ISO-8601 string | Server ingestion timestamp (UTC). |
| `backfilled` | int (0/1) | `1` if the participant chose to include historical local events when opting in. |
| `viewport_class` | string | Coarse viewport bucket: `mobile`, `tablet`, or `desktop`. |
| `theme` | string | `'light'` or `'dark'`. |
| `app_version` | string | Client application version string. |
| `payload_json` | JSON string | Event-specific metadata-only properties. |

## `sessions.parquet` / `sessions.csv`

One aggregated row per `(session_id, participant_id, app_mode)` summarizing session bounds and event counts.
"""


def fetch_all_events(
    export_url: str,
    token: str,
    since: str | None = None,
    until: str | None = None,
    limit: int = 5000,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    cursor: str | None = None

    while True:
        params: dict[str, str] = {"format": "ndjson", "limit": str(limit)}
        if since:
            params["since"] = since
        if until:
            params["until"] = until
        if cursor:
            params["cursor"] = cursor

        sep = "&" if "?" in export_url else "?"
        url = f"{export_url}{sep}{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/x-ndjson",
                "User-Agent": "oer-telemetry-exporter/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read().decode("utf-8")
                next_cursor = resp.headers.get("X-Next-Cursor")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Export API returned HTTP {exc.code}: {detail}") from exc

        for line in body.splitlines():
            line = line.strip()
            if not line:
                continue
            rows.append(json.loads(line))

        if not next_cursor:
            break
        cursor = next_cursor

    return rows


def build_sessions(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[tuple[str, str, str], dict[str, Any]] = {}
    for ev in events:
        key = (
            str(ev.get("session_id", "")),
            str(ev.get("participant_id", "")),
            str(ev.get("app_mode", "")),
        )
        client_ts = str(ev.get("client_ts", ""))
        backfilled = int(ev.get("backfilled", 0) or 0)
        entry = grouped.get(key)
        if entry is None:
            grouped[key] = {
                "session_id": key[0],
                "participant_id": key[1],
                "app_mode": key[2],
                "consent_version": str(ev.get("consent_version", "")),
                "first_client_ts": client_ts,
                "last_client_ts": client_ts,
                "event_count": 1,
                "backfilled_count": backfilled,
                "viewport_class": ev.get("viewport_class"),
                "theme": ev.get("theme"),
            }
        else:
            if client_ts and (not entry["first_client_ts"] or client_ts < entry["first_client_ts"]):
                entry["first_client_ts"] = client_ts
            if client_ts and client_ts > entry["last_client_ts"]:
                entry["last_client_ts"] = client_ts
            entry["event_count"] += 1
            entry["backfilled_count"] += backfilled
    return list(grouped.values())


def write_csv(path: Path, columns: list[str], rows: list[dict[str, Any]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def write_parquet(path: Path, columns: list[str], rows: list[dict[str, Any]]) -> None:
    if rows:
        data = {col: [row.get(col) for row in rows] for col in columns}
        table = pa.table(data)
    else:
        schema = pa.schema([(col, pa.string()) for col in columns])
        table = pa.Table.from_pydict({col: [] for col in columns}, schema=schema)
    pq.write_table(table, path, compression="zstd")


def main() -> int:
    parser = argparse.ArgumentParser(description="Export OER telemetry snapshots to Parquet/CSV.")
    parser.add_argument(
        "--export-url",
        default=os.environ.get("TELEMETRY_EXPORT_URL", "").strip(),
        help="Full URL to /api/telemetry/export",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("TELEMETRY_EXPORT_TOKEN", "").strip(),
        help="Bearer token for TELEMETRY_EXPORT_TOKEN",
    )
    parser.add_argument("--since", default=None, help="Optional ISO-8601 lower bound for received_at")
    parser.add_argument("--until", default=None, help="Optional ISO-8601 upper bound for received_at")
    parser.add_argument(
        "--out-dir",
        default="telemetry_export",
        help="Output directory for Parquet, CSV, and DATA_DICTIONARY.md",
    )
    args = parser.parse_args()

    if not args.export_url or not args.token:
        print(
            "Skipping telemetry export: TELEMETRY_EXPORT_URL or TELEMETRY_EXPORT_TOKEN not configured.",
            file=sys.stderr,
        )
        return 0

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    events = fetch_all_events(args.export_url, args.token, since=args.since, until=args.until)
    sessions = build_sessions(events)

    write_csv(out_dir / "events.csv", EVENT_COLUMNS, events)
    write_parquet(out_dir / "events.parquet", EVENT_COLUMNS, events)
    write_csv(out_dir / "sessions.csv", SESSION_COLUMNS, sessions)
    write_parquet(out_dir / "sessions.parquet", SESSION_COLUMNS, sessions)
    (out_dir / "DATA_DICTIONARY.md").write_text(DATA_DICTIONARY_MD, encoding="utf-8")

    print(f"Exported {len(events)} event(s) and {len(sessions)} session(s) to {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

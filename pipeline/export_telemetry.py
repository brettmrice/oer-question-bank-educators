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
from collections.abc import Iterator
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

EVENT_SCHEMA = pa.schema(
    [
        ("id", pa.string()),
        ("participant_id", pa.string()),
        ("session_id", pa.string()),
        ("app_mode", pa.string()),
        ("consent_version", pa.string()),
        ("event_name", pa.string()),
        ("event_family", pa.string()),
        ("client_ts", pa.string()),
        ("received_at", pa.string()),
        ("backfilled", pa.int64()),
        ("viewport_class", pa.string()),
        ("theme", pa.string()),
        ("app_version", pa.string()),
        ("payload_json", pa.string()),
    ]
)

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

SESSION_SCHEMA = pa.schema(
    [
        ("session_id", pa.string()),
        ("participant_id", pa.string()),
        ("app_mode", pa.string()),
        ("consent_version", pa.string()),
        ("first_client_ts", pa.string()),
        ("last_client_ts", pa.string()),
        ("event_count", pa.int64()),
        ("backfilled_count", pa.int64()),
        ("viewport_class", pa.string()),
        ("theme", pa.string()),
    ]
)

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

_LOCAL_DEV_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def validate_export_url(export_url: str) -> str:
    """Enforce https:// (allowing http://localhost or http://127.0.0.1 only for local dev)."""
    cleaned = export_url.strip()
    if not cleaned or any(ord(c) < 32 or ord(c) == 127 for c in cleaned):
        raise ValueError(f"Invalid export URL: {export_url!r}")
    parsed = urllib.parse.urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    if not parsed.netloc or not host:
        raise ValueError(f"Export URL must include a valid host: {export_url!r}")
    if scheme == "https":
        return cleaned
    if scheme == "http" and host in _LOCAL_DEV_HOSTS:
        return cleaned
    raise ValueError(
        f"Export URL must use https:// (or http://localhost / http://127.0.0.1 for local dev): {export_url!r}"
    )


def _resolve_schema(columns: list[str], schema: pa.Schema | None) -> pa.Schema:
    if schema is not None:
        return schema
    if columns == EVENT_COLUMNS:
        return EVENT_SCHEMA
    if columns == SESSION_COLUMNS:
        return SESSION_SCHEMA
    return pa.schema([(col, pa.string()) for col in columns])


def _rows_to_table(
    rows: list[dict[str, Any]],
    columns: list[str],
    schema: pa.Schema,
) -> pa.Table:
    if not rows:
        return pa.Table.from_pydict({col: [] for col in columns}, schema=schema)

    data: dict[str, list[Any]] = {}
    for field in schema:
        name = field.name
        if pa.types.is_integer(field.type):
            data[name] = [int(row.get(name) or 0) for row in rows]
        else:
            data[name] = [
                None if row.get(name) is None else str(row.get(name))
                for row in rows
            ]
    return pa.Table.from_pydict(data, schema=schema)


def _iter_ndjson_lines(resp: Any) -> Iterator[str]:
    if hasattr(resp, "__iter__"):
        for raw in resp:
            if isinstance(raw, bytes):
                line = raw.decode("utf-8").strip()
            else:
                line = str(raw).strip()
            if line:
                yield line
        return

    body = resp.read().decode("utf-8")
    for raw_line in body.splitlines():
        line = raw_line.strip()
        if line:
            yield line


def iter_event_pages(
    export_url: str,
    token: str,
    since: str | None = None,
    until: str | None = None,
    limit: int = 5000,
) -> Iterator[list[dict[str, Any]]]:
    """Stream paginated NDJSON event batches from /api/telemetry/export."""
    validated_url = validate_export_url(export_url)
    cursor: str | None = None

    while True:
        params: dict[str, str] = {"format": "ndjson", "limit": str(limit)}
        if since:
            params["since"] = since
        if until:
            params["until"] = until
        if cursor:
            params["cursor"] = cursor

        sep = "&" if "?" in validated_url else "?"
        url = f"{validated_url}{sep}{urllib.parse.urlencode(params)}"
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
                next_cursor = resp.headers.get("X-Next-Cursor")
                batch: list[dict[str, Any]] = []
                for line in _iter_ndjson_lines(resp):
                    batch.append(json.loads(line))
                    if len(batch) >= limit:
                        yield batch
                        batch = []
                if batch:
                    yield batch
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Export API returned HTTP {exc.code}: {detail}") from exc

        if not next_cursor:
            break
        cursor = next_cursor


def fetch_all_events(
    export_url: str,
    token: str,
    since: str | None = None,
    until: str | None = None,
    limit: int = 5000,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for page in iter_event_pages(
        export_url,
        token,
        since=since,
        until=until,
        limit=limit,
    ):
        rows.extend(page)
    return rows


def update_sessions(
    grouped: dict[tuple[str, str, str], dict[str, Any]],
    events: list[dict[str, Any]],
) -> None:
    """Incrementally fold a batch of events into a session summary dict."""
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


def build_sessions(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[tuple[str, str, str], dict[str, Any]] = {}
    update_sessions(grouped, events)
    return list(grouped.values())


def write_csv(path: Path, columns: list[str], rows: list[dict[str, Any]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def write_parquet(
    path: Path,
    columns: list[str],
    rows: list[dict[str, Any]],
    schema: pa.Schema | None = None,
) -> None:
    resolved_schema = _resolve_schema(columns, schema)
    table = _rows_to_table(rows, columns, resolved_schema)
    pq.write_table(table, path, compression="zstd")


def export_snapshot(
    export_url: str,
    token: str,
    out_dir: Path,
    since: str | None = None,
    until: str | None = None,
    limit: int = 5000,
) -> tuple[int, int]:
    """Stream telemetry pages incrementally to events/sessions Parquet + CSV files."""
    validated_url = validate_export_url(export_url)
    out_dir.mkdir(parents=True, exist_ok=True)

    events_csv_path = out_dir / "events.csv"
    events_pq_path = out_dir / "events.parquet"
    sessions_csv_path = out_dir / "sessions.csv"
    sessions_pq_path = out_dir / "sessions.parquet"

    grouped_sessions: dict[tuple[str, str, str], dict[str, Any]] = {}
    total_events = 0

    with (
        events_csv_path.open("w", encoding="utf-8", newline="") as csv_fh,
        pq.ParquetWriter(events_pq_path, EVENT_SCHEMA, compression="zstd") as pq_writer,
    ):
        csv_writer = csv.DictWriter(csv_fh, fieldnames=EVENT_COLUMNS, extrasaction="ignore")
        csv_writer.writeheader()

        for page in iter_event_pages(
            validated_url,
            token,
            since=since,
            until=until,
            limit=limit,
        ):
            if not page:
                continue
            total_events += len(page)
            csv_writer.writerows(page)
            pq_writer.write_table(_rows_to_table(page, EVENT_COLUMNS, EVENT_SCHEMA))
            update_sessions(grouped_sessions, page)

        if total_events == 0:
            pq_writer.write_table(_rows_to_table([], EVENT_COLUMNS, EVENT_SCHEMA))

    sessions = list(grouped_sessions.values())
    write_csv(sessions_csv_path, SESSION_COLUMNS, sessions)
    with pq.ParquetWriter(sessions_pq_path, SESSION_SCHEMA, compression="zstd") as sess_writer:
        if not sessions:
            sess_writer.write_table(_rows_to_table([], SESSION_COLUMNS, SESSION_SCHEMA))
        else:
            for start in range(0, len(sessions), limit):
                chunk = sessions[start : start + limit]
                sess_writer.write_table(_rows_to_table(chunk, SESSION_COLUMNS, SESSION_SCHEMA))

    (out_dir / "DATA_DICTIONARY.md").write_text(DATA_DICTIONARY_MD, encoding="utf-8")
    return total_events, len(sessions)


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

    try:
        total_events, total_sessions = export_snapshot(
            args.export_url,
            args.token,
            Path(args.out_dir),
            since=args.since,
            until=args.until,
        )
    except ValueError as exc:
        print(f"Telemetry export configuration error: {exc}", file=sys.stderr)
        return 1

    print(f"Exported {total_events} event(s) and {total_sessions} session(s) to {args.out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

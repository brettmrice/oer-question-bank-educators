"""Automated tests for pipeline.export_telemetry."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq
import pytest

from pipeline.export_telemetry import (
    EVENT_COLUMNS,
    EVENT_SCHEMA,
    SESSION_COLUMNS,
    SESSION_SCHEMA,
    build_sessions,
    export_snapshot,
    main as export_main,
    validate_export_url,
    write_parquet,
)


class _FakeResponse:
    def __init__(self, lines: list[dict[str, Any]], next_cursor: str | None = None) -> None:
        payload = "\n".join(json.dumps(item) for item in lines) + ("\n" if lines else "")
        self._buf = io.BytesIO(payload.encode("utf-8"))
        self.headers = {"X-Next-Cursor": next_cursor} if next_cursor else {}

    def __enter__(self) -> _FakeResponse:
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def __iter__(self) -> io.BytesIO:
        return self._buf

    def read(self) -> bytes:
        return self._buf.read()


def test_write_parquet_explicit_schema_empty_null_and_populated(tmp_path: Path) -> None:
    empty_ev = tmp_path / "empty_events.parquet"
    null_opt_ev = tmp_path / "null_opt_events.parquet"
    pop_ev = tmp_path / "pop_events.parquet"

    write_parquet(empty_ev, EVENT_COLUMNS, [])
    write_parquet(
        null_opt_ev,
        EVENT_COLUMNS,
        [
            {
                "id": "evt_1",
                "participant_id": "p_1",
                "session_id": "s_1",
                "app_mode": "learner",
                "consent_version": "v1",
                "event_name": "view_change",
                "event_family": "workflow",
                "client_ts": "2026-12-01T10:00:00Z",
                "received_at": "2026-12-01T10:00:01Z",
                "backfilled": 0,
                "viewport_class": None,
                "theme": None,
                "app_version": None,
                "payload_json": None,
            }
        ],
    )
    write_parquet(
        pop_ev,
        EVENT_COLUMNS,
        [
            {
                "id": "evt_2",
                "participant_id": "p_1",
                "session_id": "s_1",
                "app_mode": "learner",
                "consent_version": "v1",
                "event_name": "quiz_export",
                "event_family": "workflow",
                "client_ts": "2026-12-01T10:05:00Z",
                "received_at": "2026-12-01T10:05:01Z",
                "backfilled": 1,
                "viewport_class": "desktop",
                "theme": "dark",
                "app_version": "1.0.0",
                "payload_json": '{"format":"docx"}',
            }
        ],
    )

    assert pq.read_table(empty_ev).schema.equals(EVENT_SCHEMA)
    assert pq.read_table(null_opt_ev).schema.equals(EVENT_SCHEMA)
    assert pq.read_table(pop_ev).schema.equals(EVENT_SCHEMA)

    empty_sess = tmp_path / "empty_sessions.parquet"
    null_opt_sess = tmp_path / "null_opt_sessions.parquet"
    write_parquet(empty_sess, SESSION_COLUMNS, [])
    write_parquet(
        null_opt_sess,
        SESSION_COLUMNS,
        build_sessions(
            [
                {
                    "session_id": "s_1",
                    "participant_id": "p_1",
                    "app_mode": "educator",
                    "consent_version": "v1",
                    "client_ts": "2026-12-01T10:00:00Z",
                    "backfilled": 0,
                    "viewport_class": None,
                    "theme": None,
                }
            ]
        ),
    )
    assert pq.read_table(empty_sess).schema.equals(SESSION_SCHEMA)
    assert pq.read_table(null_opt_sess).schema.equals(SESSION_SCHEMA)


def test_export_snapshot_streams_paginated_ndjson(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pages = [
        (
            [
                {
                    "id": "evt_1",
                    "participant_id": "p_1",
                    "session_id": "s_1",
                    "app_mode": "learner",
                    "consent_version": "v1",
                    "event_name": "view_change",
                    "event_family": "workflow",
                    "client_ts": "2026-12-01T10:00:00Z",
                    "received_at": "2026-12-01T10:00:01Z",
                    "backfilled": 0,
                    "viewport_class": "desktop",
                    "theme": "light",
                    "app_version": "1.0.0",
                    "payload_json": "{}",
                }
            ],
            "cursor_2",
        ),
        (
            [
                {
                    "id": "evt_2",
                    "participant_id": "p_1",
                    "session_id": "s_1",
                    "app_mode": "learner",
                    "consent_version": "v1",
                    "event_name": "item_dwell",
                    "event_family": "item",
                    "client_ts": "2026-12-01T10:04:00Z",
                    "received_at": "2026-12-01T10:04:01Z",
                    "backfilled": 1,
                    "viewport_class": "desktop",
                    "theme": "dark",
                    "app_version": "1.0.0",
                    "payload_json": '{"ms":5000}',
                }
            ],
            None,
        ),
    ]
    seen_urls: list[str] = []

    def fake_urlopen(req: Any, timeout: int = 60) -> _FakeResponse:
        assert timeout == 60
        seen_urls.append(req.full_url)
        idx = len(seen_urls) - 1
        lines, next_cursor = pages[idx]
        return _FakeResponse(lines, next_cursor=next_cursor)

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)

    out_dir = tmp_path / "snapshot"
    ev_count, sess_count = export_snapshot(
        "https://api.mlsascp.prof/api/telemetry/export",
        "secret-token",
        out_dir,
        limit=1,
    )
    assert ev_count == 2
    assert sess_count == 1
    assert len(seen_urls) == 2
    assert "cursor=cursor_2" in seen_urls[1]

    ev_table = pq.read_table(out_dir / "events.parquet")
    assert ev_table.schema.equals(EVENT_SCHEMA)
    assert ev_table.num_rows == 2

    sess_table = pq.read_table(out_dir / "sessions.parquet")
    assert sess_table.schema.equals(SESSION_SCHEMA)
    assert sess_table.to_pylist() == [
        {
            "session_id": "s_1",
            "participant_id": "p_1",
            "app_mode": "learner",
            "consent_version": "v1",
            "first_client_ts": "2026-12-01T10:00:00Z",
            "last_client_ts": "2026-12-01T10:04:00Z",
            "event_count": 2,
            "backfilled_count": 1,
            "viewport_class": "desktop",
            "theme": "light",
        }
    ]

    with (out_dir / "events.csv").open("r", encoding="utf-8", newline="") as fh:
        csv_rows = list(csv.DictReader(fh))
        assert [r["id"] for r in csv_rows] == ["evt_1", "evt_2"]

    with (out_dir / "sessions.csv").open("r", encoding="utf-8", newline="") as fh:
        sess_csv_rows = list(csv.DictReader(fh))
        assert len(sess_csv_rows) == 1
        assert sess_csv_rows[0]["event_count"] == "2"

    assert (out_dir / "DATA_DICTIONARY.md").is_file()


def test_export_snapshot_empty_produces_valid_parquet(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "urllib.request.urlopen",
        lambda *_a, **_kw: _FakeResponse([], next_cursor=None),
    )
    out_dir = tmp_path / "empty_snapshot"
    ev_count, sess_count = export_snapshot(
        "http://127.0.0.1:8787/api/telemetry/export",
        "local-token",
        out_dir,
    )
    assert ev_count == 0
    assert sess_count == 0
    assert pq.read_table(out_dir / "events.parquet").schema.equals(EVENT_SCHEMA)
    assert pq.read_table(out_dir / "sessions.parquet").schema.equals(SESSION_SCHEMA)


def test_validate_export_url_enforces_https(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert validate_export_url("https://api.example.com/api/telemetry/export").startswith("https://")
    assert validate_export_url("http://localhost:8787/api/telemetry/export").startswith("http://localhost")
    assert validate_export_url("http://127.0.0.1:8787/api/telemetry/export").startswith("http://127.0.0.1")

    for bad_url in (
        "http://api.example.com/api/telemetry/export",
        "file:///etc/passwd",
        "ftp://example.com/events",
        "https://",
        "https://api.example.com\n/evil",
    ):
        with pytest.raises(ValueError):
            validate_export_url(bad_url)

    monkeypatch.setattr(
        "sys.argv",
        [
            "export_telemetry.py",
            "--export-url",
            "http://evil.example.com/export",
            "--token",
            "tok",
            "--out-dir",
            str(tmp_path / "unused"),
        ],
    )
    assert export_main() == 1

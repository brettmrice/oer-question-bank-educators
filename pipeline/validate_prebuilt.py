from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import re
from typing import Any

from pipeline.constants import CANONICAL_TOPIC_NAMES, DISCIPLINE_NAMES

MAX_TITLE_LEN = 200
MAX_DESCRIPTION_LEN = 2000
MAX_AUTHOR_LEN = 120
MAX_INSTITUTION_LEN = 120
MAX_TAGS = 50
MAX_TAG_LEN = 64
MAX_QUESTION_IDS = 1000
MAX_ROOT_ITEMS = 200
MAX_SECTIONS = 100
MAX_GROUPS = 200
MAX_CUSTOM_POINTS = 1000


MAX_SUBMISSION_BODY_LEN = 262_144
_QUIZ_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,79}$")
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+")


def _strip_control_chars(value: str) -> str:
    return _CONTROL_CHARS_RE.sub("", value)


def _iter_fenced_json_blocks(text: str) -> list[str]:
    """Extract fenced code block bodies in O(N) without regex backtracking."""
    blocks: list[str] = []
    in_fence = False
    fence_lines: list[str] = []
    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if not in_fence:
            if stripped.startswith("```"):
                lang = stripped[3:].strip().lower()
                if lang in ("", "json"):
                    in_fence = True
                    fence_lines = []
        else:
            if stripped == "```":
                candidate = "\n".join(fence_lines).strip()
                if candidate.startswith("{"):
                    blocks.append(candidate)
                in_fence = False
                fence_lines = []
            else:
                fence_lines.append(raw_line)
    return blocks


class PrebuiltValidationError(ValueError):
    """Raised when a community Pre-Built quiz submission fails schema or UID validation."""


def extract_json_payload_from_markdown(text: str) -> dict[str, Any]:
    """Extract JSON payload from a GitHub Issue markdown body or raw JSON text."""
    if len(text) > MAX_SUBMISSION_BODY_LEN:
        raise PrebuiltValidationError(
            f"Submission body exceeds maximum allowed size ({MAX_SUBMISSION_BODY_LEN} chars)."
        )
    stripped = text.strip()
    if stripped.startswith("{"):
        try:
            data = json.loads(stripped)
            if isinstance(data, dict):
                return data
        except (json.JSONDecodeError, RecursionError):
            pass

    for candidate in _iter_fenced_json_blocks(text):
        try:
            data = json.loads(candidate)
            if isinstance(data, dict):
                return data
        except (json.JSONDecodeError, RecursionError):
            continue

    raise PrebuiltValidationError(
        "Could not find a valid fenced ```json { ... } ``` block in the submission body."
    )


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")
    return slug[:48] or "community_quiz"


def load_question_index_from_data_dir(data_dir: Path) -> dict[str, dict[str, Any]]:
    """Load minimal question metadata keyed by immutable question UID from question_index.json or Parquet shards."""
    base_dir = data_dir.resolve()
    manifest_path = base_dir / "manifest.json"
    manifest: dict[str, Any] | None = None
    if manifest_path.is_file():
        try:
            loaded_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(loaded_manifest, dict):
                manifest = loaded_manifest
        except Exception as exc:
            raise PrebuiltValidationError(f"Invalid manifest.json in {base_dir}: {exc}") from exc

    q_index_path = base_dir / "question_index.json"
    if q_index_path.is_file():
        q_index_bytes = q_index_path.read_bytes()
        if manifest is not None:
            qi_meta = manifest.get("questionIndex")
            expected_qi_sha = (
                str(qi_meta.get("sha256", "")).strip().lower()
                if isinstance(qi_meta, dict)
                else ""
            )
            if expected_qi_sha:
                actual_qi_sha = hashlib.sha256(q_index_bytes).hexdigest().lower()
                if actual_qi_sha != expected_qi_sha:
                    raise PrebuiltValidationError(
                        f"SHA-256 mismatch for question_index.json: expected {expected_qi_sha}, got {actual_qi_sha}."
                    )
        raw = json.loads(q_index_bytes.decode("utf-8"))
        if isinstance(raw, dict) and raw:
            return {
                str(qid): {
                    "discipline_code": str(vals[0]),
                    "bloom_level": str(vals[1]),
                    "difficulty": int(vals[2]),
                }
                for qid, vals in raw.items()
                if isinstance(vals, list) and len(vals) >= 3
            }

    import pyarrow.parquet as pq

    parquet_files: list[Path] = []
    if manifest is not None:
        for shard in manifest.get("shards", []):
            raw_pq = shard.get("parquet") if isinstance(shard, dict) else None
            pq_meta = raw_pq if isinstance(raw_pq, dict) else {}
            rel = pq_meta.get("path")
            if isinstance(rel, str) and rel.strip():
                candidate = (base_dir / rel).resolve()
                if not candidate.is_relative_to(base_dir):
                    raise PrebuiltValidationError(f"Unsafe shard path in manifest.json: {rel}")
                if candidate.exists():
                    expected_sha = str(pq_meta.get("sha256", "")).strip().lower()
                    if expected_sha:
                        actual_sha = hashlib.sha256(candidate.read_bytes()).hexdigest().lower()
                        if actual_sha != expected_sha:
                            raise PrebuiltValidationError(
                                f"SHA-256 mismatch for shard {rel}: expected {expected_sha}, got {actual_sha}."
                            )
                    parquet_files.append(candidate)

    if not parquet_files:
        for folder in ("topics", "shards"):
            candidate_dir = data_dir / folder
            if candidate_dir.exists():
                parquet_files.extend(sorted(candidate_dir.glob("*.parquet")))

    if not parquet_files:
        parquet_files = sorted(data_dir.rglob("*.parquet"))

    if not parquet_files:
        raise PrebuiltValidationError(f"No Parquet shard files found under data dir: {data_dir}")

    index: dict[str, dict[str, Any]] = {}
    for pq_path in parquet_files:
        table = pq.read_table(
            pq_path,
            columns=["id", "discipline_code", "bloom_level", "difficulty"],
        )
        for qid, disc, bloom, diff in zip(
            table.column("id").to_pylist(),
            table.column("discipline_code").to_pylist(),
            table.column("bloom_level").to_pylist(),
            table.column("difficulty").to_pylist(),
            strict=True,
        ):
            index[qid] = {
                "discipline_code": disc,
                "bloom_level": bloom,
                "difficulty": diff,
            }

    if not index:
        raise PrebuiltValidationError(f"No Parquet question rows loaded from {data_dir}")
    return index


def _has_pool_backed_groups(structure: Any) -> bool:
    if not isinstance(structure, dict):
        return False
    items = structure.get("items")
    if not isinstance(items, list):
        return False

    def _walk(nodes: list[Any]) -> bool:
        for node in nodes:
            if not isinstance(node, dict):
                continue
            if node.get("type") == "group":
                pq = node.get("poolQuery")
                if isinstance(pq, dict) and isinstance(pq.get("disciplineCode"), str) and pq.get("disciplineCode").strip():
                    return True
            elif node.get("type") == "section" and isinstance(node.get("items"), list):
                if _walk(node["items"]):
                    return True
        return False

    return _walk(items)


def _is_finite_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _validate_question_uid(raw_qid: Any, question_index: dict[str, dict[str, Any]], context: str) -> str:
    if not isinstance(raw_qid, str) or not raw_qid.strip():
        raise PrebuiltValidationError(f"Invalid question ID in {context}: {raw_qid!r}")
    qid = raw_qid.strip()
    if qid.startswith("remix_") or qid.startswith("rmx_"):
        raise PrebuiltValidationError(
            f"Local remixed question ID cannot be included in Pre-Built catalog quizzes ({context}): {qid}."
        )
    if qid not in question_index:
        raise PrebuiltValidationError(
            f"Unknown question UID not present in current dataset ({context}): {qid}"
        )
    return qid


def _validate_and_normalize_structure(
    structure: Any,
    question_index: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], list[str]]:
    if not isinstance(structure, dict):
        raise PrebuiltValidationError('Field "structure" must be an object.')
    raw_items = structure.get("items")
    if not isinstance(raw_items, list):
        raise PrebuiltValidationError('Field "structure.items" must be an array.')
    if len(raw_items) > MAX_ROOT_ITEMS:
        raise PrebuiltValidationError(f'Field "structure.items" exceeds maximum of {MAX_ROOT_ITEMS} items.')

    section_count = 0
    group_count = 0
    referenced_qids: list[str] = []

    def _validate_group(node: dict[str, Any]) -> dict[str, Any]:
        nonlocal group_count
        group_count += 1
        if group_count > MAX_GROUPS:
            raise PrebuiltValidationError(f"Structure exceeds maximum of {MAX_GROUPS} question groups.")
        gid_raw = node.get("id")
        gid = _strip_control_chars(gid_raw).strip() if isinstance(gid_raw, str) else ""
        if not gid or len(gid) > 80:
            raise PrebuiltValidationError("Each group node must include a non-empty string id (<= 80 chars).")
        pick_raw = node.get("pickCount", 1)
        if not isinstance(pick_raw, int) or isinstance(pick_raw, bool) or pick_raw < 1 or pick_raw > 500:
            raise PrebuiltValidationError(f"Invalid pickCount in group {gid!r}: must be an integer between 1 and 500.")

        clean_group: dict[str, Any] = {
            "type": "group",
            "id": gid,
            "pickCount": pick_raw,
        }
        title = node.get("title")
        if isinstance(title, str):
            clean_gtitle = _strip_control_chars(title).strip()
            if clean_gtitle:
                clean_group["title"] = clean_gtitle[:160]
        points = node.get("points")
        if points is not None:
            if not _is_finite_number(points) or not (0 < float(points) <= 1000):
                raise PrebuiltValidationError(f"Invalid points value in group {gid!r}: must be in (0, 1000].")
            clean_group["points"] = float(points)

        raw_gids = node.get("questionIds")
        clean_gids: list[str] = []
        if raw_gids is not None:
            if not isinstance(raw_gids, list):
                raise PrebuiltValidationError(f'Field "questionIds" in group {gid!r} must be an array.')
            for rq in raw_gids:
                qid = _validate_question_uid(rq, question_index, f"group {gid.strip()}")
                if qid not in clean_gids:
                    clean_gids.append(qid)
                if len(referenced_qids) >= MAX_QUESTION_IDS:
                    raise PrebuiltValidationError(f"Structure exceeds maximum of {MAX_QUESTION_IDS} question references.")
                referenced_qids.append(qid)
        clean_group["questionIds"] = clean_gids

        pq_raw = node.get("poolQuery")
        if pq_raw is not None:
            if not isinstance(pq_raw, dict):
                raise PrebuiltValidationError(f'Field "poolQuery" in group {gid!r} must be an object.')
            disc = pq_raw.get("disciplineCode")
            if not isinstance(disc, str) or disc.strip() not in DISCIPLINE_NAMES:
                raise PrebuiltValidationError(f"Invalid poolQuery.disciplineCode in group {gid!r}: {disc!r}.")
            clean_pq: dict[str, Any] = {"disciplineCode": disc.strip()}
            t_codes = pq_raw.get("topicCodes")
            if t_codes is not None:
                if not isinstance(t_codes, list) or len(t_codes) > 48:
                    raise PrebuiltValidationError(f"Invalid poolQuery.topicCodes in group {gid!r}.")
                clean_topics: list[str] = []
                for tc in t_codes:
                    if not isinstance(tc, str) or tc.strip() not in CANONICAL_TOPIC_NAMES:
                        raise PrebuiltValidationError(
                            f"Unknown poolQuery.topicCode in group {gid!r}: {tc!r}."
                        )
                    tc_clean = tc.strip()
                    if tc_clean.split("_", 1)[0] != disc.strip():
                        raise PrebuiltValidationError(
                            f"poolQuery.topicCode {tc_clean!r} does not match disciplineCode {disc.strip()!r} in group {gid!r}."
                        )
                    clean_topics.append(tc_clean)
                if clean_topics:
                    clean_pq["topicCodes"] = clean_topics
            g_code = pq_raw.get("guidelineCode")
            if isinstance(g_code, str) and g_code.strip():
                clean_pq["guidelineCode"] = _strip_control_chars(g_code.strip())[:120]
            clean_group["poolQuery"] = clean_pq

        if not clean_gids and "poolQuery" not in clean_group:
            raise PrebuiltValidationError(f"Group {gid!r} must contain questionIds or a valid poolQuery.")
        if "poolQuery" not in clean_group and pick_raw > len(clean_gids):
            raise PrebuiltValidationError(
                f"Invalid pickCount in group {gid!r}: {pick_raw} exceeds group questionIds length ({len(clean_gids)})."
            )
        return clean_group

    def _validate_child_node(node: Any, allow_section: bool) -> dict[str, Any]:
        nonlocal section_count
        if not isinstance(node, dict):
            raise PrebuiltValidationError("Each structure item must be an object.")
        ntype = node.get("type")
        if ntype == "question":
            qid = _validate_question_uid(node.get("questionId"), question_index, "structure question node")
            if len(referenced_qids) >= MAX_QUESTION_IDS:
                raise PrebuiltValidationError(f"Structure exceeds maximum of {MAX_QUESTION_IDS} question references.")
            referenced_qids.append(qid)
            return {"type": "question", "questionId": qid}
        if ntype == "group":
            return _validate_group(node)
        if ntype == "section" and allow_section:
            section_count += 1
            if section_count > MAX_SECTIONS:
                raise PrebuiltValidationError(f"Structure exceeds maximum of {MAX_SECTIONS} sections.")
            sid_raw = node.get("id")
            stitle_raw = node.get("title")
            sid = _strip_control_chars(sid_raw).strip() if isinstance(sid_raw, str) else ""
            stitle = _strip_control_chars(stitle_raw).strip() if isinstance(stitle_raw, str) else ""
            if not sid or len(sid) > 80:
                raise PrebuiltValidationError("Each section node must include a non-empty string id (<= 80 chars).")
            if not stitle or len(stitle) > 160:
                raise PrebuiltValidationError("Each section node must include a non-empty string title (<= 160 chars).")
            children = node.get("items")
            if not isinstance(children, list):
                raise PrebuiltValidationError(f"Section {sid!r} must include an items array.")
            clean_sec: dict[str, Any] = {
                "type": "section",
                "id": sid,
                "title": stitle,
                "items": [_validate_child_node(c, allow_section=False) for c in children],
            }
            desc = node.get("description")
            if isinstance(desc, str):
                clean_desc = _strip_control_chars(desc).strip()
                if clean_desc:
                    clean_sec["description"] = clean_desc[:1000]
            if isinstance(node.get("shuffle"), bool):
                clean_sec["shuffle"] = node["shuffle"]
            return clean_sec
        raise PrebuiltValidationError(f"Unsupported structure node type: {ntype!r}.")

    normalized_items = [_validate_child_node(item, allow_section=True) for item in raw_items]
    return {"items": normalized_items}, referenced_qids


def validate_prebuilt_submission(
    raw_payload: dict[str, Any],
    question_index: dict[str, dict[str, Any]],
    *,
    quiz_id: str | None = None,
) -> dict[str, Any]:
    """Validate submission fields & UIDs and compute authoritative summary statistics."""
    title = raw_payload.get("title")
    clean_title = _strip_control_chars(title).strip()[:MAX_TITLE_LEN] if isinstance(title, str) else ""
    if not clean_title:
        raise PrebuiltValidationError('Field "title" must be a non-empty string.')

    structure = raw_payload.get("structure")
    normalized_structure: dict[str, Any] | None = None
    structure_qids: list[str] = []
    if structure is not None:
        normalized_structure, structure_qids = _validate_and_normalize_structure(structure, question_index)
    has_pool_backed = _has_pool_backed_groups(normalized_structure)

    raw_qids = raw_payload.get("questionIds")
    if not isinstance(raw_qids, list) or (len(raw_qids) == 0 and not structure_qids and not has_pool_backed):
        raise PrebuiltValidationError('Field "questionIds" must be a non-empty array of UIDs (or include pool-backed structure).')
    if len(raw_qids) > MAX_QUESTION_IDS:
        raise PrebuiltValidationError(f'Field "questionIds" exceeds maximum of {MAX_QUESTION_IDS} entries.')

    seen: set[str] = set()
    clean_qids: list[str] = []
    invalid_format: list[str] = []
    for item in raw_qids:
        if not isinstance(item, str) or not item.strip():
            invalid_format.append(repr(item))
            continue
        qid = item.strip()
        if qid not in seen:
            seen.add(qid)
            clean_qids.append(qid)

    if invalid_format:
        raise PrebuiltValidationError(
            f"Invalid question ID entries: {', '.join(invalid_format[:5])}"
        )

    remix_uids = [qid for qid in clean_qids if qid.startswith("remix_") or qid.startswith("rmx_")]
    if remix_uids:
        sample = ", ".join(remix_uids[:5])
        raise PrebuiltValidationError(
            f"Local remixed question ID(s) cannot be included directly in Pre-Built catalog quizzes: {sample}. "
            "Submit them as community question variants first."
        )

    missing_uids = [qid for qid in clean_qids if qid not in question_index]
    if missing_uids:
        sample = ", ".join(missing_uids[:10])
        suffix = f" (+{len(missing_uids) - 10} more)" if len(missing_uids) > 10 else ""
        raise PrebuiltValidationError(
            f"Unknown question UID(s) not present in current dataset: {sample}{suffix}"
        )

    for sqid in structure_qids:
        if sqid not in seen:
            if len(clean_qids) >= MAX_QUESTION_IDS:
                raise PrebuiltValidationError(f"Total unique question IDs exceed maximum of {MAX_QUESTION_IDS}.")
            seen.add(sqid)
            clean_qids.append(sqid)

    license_val = raw_payload.get("license")
    if license_val is not None and str(license_val).strip().upper() not in {"CC0-1.0", "CC0"}:
        raise PrebuiltValidationError(
            f'Unsupported license "{license_val}". Community Pre-Built quizzes must use CC0-1.0.'
        )

    disc_counts: Counter[str] = Counter()
    bloom_counts: Counter[str] = Counter()
    diff_sum = 0.0
    minutes_sum = 0.0
    for qid in clean_qids:
        meta = question_index[qid]
        disc_counts[str(meta["discipline_code"])] += 1
        bloom_code = str(meta["bloom_level"])
        bloom_counts[bloom_code] += 1
        diff_sum += float(meta["difficulty"])
        minutes_sum += 1.5 if bloom_code in ("AP", "AN") else 1.0

    tags_raw = raw_payload.get("tags")
    if tags_raw is None:
        tags_raw = []
    if not isinstance(tags_raw, list):
        raise PrebuiltValidationError('Field "tags" must be an array of strings.')
    tags = [
        _strip_control_chars(t.strip())[:MAX_TAG_LEN]
        for t in tags_raw[:MAX_TAGS]
        if isinstance(t, str) and t.strip()
    ]

    author = _strip_control_chars(str(raw_payload.get("author") or "Community Contributor").strip())[:MAX_AUTHOR_LEN]
    institution_raw = raw_payload.get("institution")
    institution = (
        _strip_control_chars(institution_raw.strip())[:MAX_INSTITUTION_LEN]
        if isinstance(institution_raw, str) and institution_raw.strip()
        else None
    )
    description = _strip_control_chars(str(raw_payload.get("description") or "").strip())[:MAX_DESCRIPTION_LEN]

    if quiz_id is not None:
        clean_quiz_id = _strip_control_chars(str(quiz_id)).strip()
        if not _QUIZ_ID_RE.fullmatch(clean_quiz_id) or clean_quiz_id.startswith("prebuilt_"):
            raise PrebuiltValidationError(
                f"Invalid quiz_id {quiz_id!r}: must match ^[a-z0-9][a-z0-9_-]{{0,79}}$ and cannot use reserved 'prebuilt_' prefix."
            )
        resolved_id = clean_quiz_id
    elif raw_payload.get("id") is not None:
        raw_id = str(raw_payload.get("id")).strip()
        if not _QUIZ_ID_RE.fullmatch(raw_id) or raw_id.startswith("prebuilt_"):
            raise PrebuiltValidationError(
                f"Invalid community quiz id {raw_id!r}: must match ^[a-z0-9][a-z0-9_-]{{0,79}}$ and cannot use reserved 'prebuilt_' prefix."
            )
        resolved_id = raw_id
    else:
        resolved_id = f"community_{_slugify(clean_title)}"

    entry: dict[str, Any] = {
        "id": resolved_id,
        "title": clean_title,
        "description": description or f"Community-curated Pre-Built quiz ({len(clean_qids)} questions).",
        "author": author,
        "license": "CC0-1.0",
        "tags": tags or ["community"],
        "questionIds": clean_qids,
        "questionCount": len(clean_qids),
        "disciplineCounts": dict(sorted(disc_counts.items())),
        "bloomCounts": dict(sorted(bloom_counts.items())),
        "avgDifficulty": round(diff_sum / len(clean_qids), 2) if clean_qids else 0.0,
        "estimatedMinutes": max(5, round(minutes_sum)) if clean_qids else 5,
    }
    if institution:
        entry["institution"] = institution
    raw_custom_points = raw_payload.get("customPoints")
    if raw_custom_points is not None:
        if not isinstance(raw_custom_points, dict):
            raise PrebuiltValidationError('Field "customPoints" must be an object mapping UIDs to positive numbers.')
        if len(raw_custom_points) > MAX_CUSTOM_POINTS:
            raise PrebuiltValidationError(f'Field "customPoints" exceeds maximum of {MAX_CUSTOM_POINTS} entries.')
        clean_cp: dict[str, float] = {}
        for k, v in raw_custom_points.items():
            uid = _validate_question_uid(k, question_index, "customPoints")
            if not _is_finite_number(v) or not (0 < float(v) <= 1000):
                raise PrebuiltValidationError(
                    f"Invalid customPoints value for {uid}: must be a finite number in (0, 1000]."
                )
            clean_cp[uid] = float(v)
        if clean_cp:
            entry["customPoints"] = clean_cp
    if normalized_structure is not None:
        entry["structure"] = normalized_structure
    return entry


def apply_prebuilt_entry_to_data_dir(data_dir: Path, entry: dict[str, Any]) -> None:
    """Upsert validated quiz into prebuilt_quizzes.json and refresh manifest.json digest."""
    prebuilt_path = data_dir / "prebuilt_quizzes.json"
    existing: list[dict[str, Any]] = []
    if prebuilt_path.exists():
        loaded = json.loads(prebuilt_path.read_text(encoding="utf-8"))
        if isinstance(loaded, list):
            existing = [item for item in loaded if isinstance(item, dict)]

    replaced = False
    for idx, item in enumerate(existing):
        if item.get("id") == entry["id"]:
            existing[idx] = entry
            replaced = True
            break
    if not replaced:
        existing.append(entry)

    prebuilt_bytes = json.dumps(existing, indent=2).encode("utf-8")
    tmp_pb = data_dir / f"prebuilt_quizzes.{os.getpid()}.tmp"
    tmp_pb.write_bytes(prebuilt_bytes)
    os.replace(tmp_pb, prebuilt_path)

    manifest_path = data_dir / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["prebuiltCatalog"] = {
            "path": "prebuilt_quizzes.json",
            "bytes": len(prebuilt_bytes),
            "sha256": hashlib.sha256(prebuilt_bytes).hexdigest(),
            "count": len(existing),
        }
        tmp_manifest = data_dir / f"manifest.{os.getpid()}.tmp"
        tmp_manifest.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        os.replace(tmp_manifest, manifest_path)


def _sanitize_md_inline(value: Any, max_len: int = 120) -> str:
    """Neutralize Markdown links, HTML tags, newlines, backticks, and @mentions in bot comments."""
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", " ", str(value if value is not None else ""))
    cleaned = " ".join(cleaned.split())[:max_len]
    cleaned = cleaned.replace("`", "'").replace("<", "&lt;").replace(">", "&gt;")
    cleaned = cleaned.replace("[", "\\[").replace("]", "\\]")
    cleaned = cleaned.replace("@", "@\u200b")
    return cleaned


def format_validation_report_md(entry: dict[str, Any]) -> str:
    disc_summary = ", ".join(f"{_sanitize_md_inline(k, 16)}: {int(v)}" for k, v in entry["disciplineCounts"].items())
    bloom_summary = ", ".join(f"{_sanitize_md_inline(k, 16)}: {int(v)}" for k, v in entry["bloomCounts"].items())
    safe_id = _sanitize_md_inline(entry["id"], 80)
    safe_title = _sanitize_md_inline(entry["title"], 160)
    safe_author = _sanitize_md_inline(entry["author"], 100)
    safe_inst = _sanitize_md_inline(entry["institution"], 100) if entry.get("institution") else ""
    safe_license = _sanitize_md_inline(entry["license"], 32)
    return "\n".join(
        [
            "<!-- prebuilt-validation-bot -->",
            "### Pre-Built Quiz Validation Passed",
            "",
            f"- **ID:** `{safe_id}`",
            f"- **Title:** {safe_title}",
            f"- **Author:** {safe_author}"
            + (f" ({safe_inst})" if safe_inst else ""),
            f"- **Question Count:** {int(entry['questionCount'])}",
            f"- **Disciplines:** {disc_summary}",
            f"- **Bloom Levels:** {bloom_summary}",
            f"- **Mean Difficulty:** {float(entry['avgDifficulty'])} / 10",
            f"- **Estimated Time:** {int(entry['estimatedMinutes'])} min",
            f"- **License:** `{safe_license}`",
        ]
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate a community Pre-Built quiz submission against MLS OER Parquet shards."
    )
    parser.add_argument("--data-dir", type=Path, default=Path("local_data"))
    parser.add_argument("--issue-body-file", type=Path, default=None)
    parser.add_argument("--issue-body-env", type=str, default=None)
    parser.add_argument("--quiz-id", type=str, default=None)
    parser.add_argument("--apply", action="store_true", help="Write validated quiz to prebuilt_quizzes.json & manifest.json.")
    parser.add_argument("--report-md", type=Path, default=None, help="Optional Markdown summary output file.")
    args = parser.parse_args()

    if args.issue_body_file is not None:
        raw_text = args.issue_body_file.read_text(encoding="utf-8")
    elif args.issue_body_env is not None:
        raw_text = os.environ.get(args.issue_body_env, "")
    else:
        raise SystemExit("Provide either --issue-body-file or --issue-body-env.")

    try:
        payload = extract_json_payload_from_markdown(raw_text)
        question_index = load_question_index_from_data_dir(args.data_dir)
        entry = validate_prebuilt_submission(payload, question_index, quiz_id=args.quiz_id)
        if args.apply:
            apply_prebuilt_entry_to_data_dir(args.data_dir, entry)
        report = format_validation_report_md(entry)
        if args.report_md is not None:
            args.report_md.write_text(report, encoding="utf-8")
        print(report)
        return 0
    except PrebuiltValidationError as exc:
        err_report = f"<!-- prebuilt-validation-bot -->\n### Pre-Built Quiz Validation Failed\n\n- **Reason:** {_sanitize_md_inline(str(exc), 400)}"
        if args.report_md is not None:
            args.report_md.write_text(err_report, encoding="utf-8")
        print(err_report)
        return 1
    except Exception as exc:
        err_report = (
            "<!-- prebuilt-validation-bot -->\n### Pre-Built Quiz Validation Failed\n\n"
            f"- **Reason:** Internal validation error ({_sanitize_md_inline(type(exc).__name__, 80)})."
        )
        if args.report_md is not None:
            args.report_md.write_text(err_report, encoding="utf-8")
        print(err_report)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

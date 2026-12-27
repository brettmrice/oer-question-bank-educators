"""Build sharded Parquet files, int8 vector shards, centroids, manifest, and Pre-Built quizzes."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import os
import re
import warnings
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import torch
from sentence_transformers import SentenceTransformer

from pipeline.parse_mappings import (
    GuidelineMappings,
    _lookup_mapping_entry,
    build_ascp_tree,
    load_guideline_mappings,
)
from pipeline.parse_md import QuestionRecord, parse_all_markdown
from pipeline.publish import publish_data_to_orphan_branch

DEFAULT_INPUT_DIR = Path(
    os.environ.get("MLS_OER_INPUT_DIR")
    or (Path(__file__).resolve().parents[2] / "AI_Teach_OER_QB" / "ASCP")
)
DEFAULT_EXTRA_INPUT_GLOBS: tuple[str, ...] = ()
DEFAULT_PUBLISH_REPO = os.environ.get("MLS_OER_DATA_REPO", "https://github.com/brettmrice/mls-oer-data.git")
DEFAULT_PUBLISH_BRANCH = "gh-pages"
DEFAULT_CNAME = os.environ.get("MLS_OER_DATA_CNAME", "data-educators.mlsascp.prof")
DEFAULT_CACHE_DIR = Path(__file__).resolve().parent.parent / ".cache" / "mls_oer_etl"
EMBEDDING_MODEL_ID = "BAAI/bge-small-en-v1.5"
EMBEDDING_MODEL_REVISION = "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a"
CLIENT_EMBEDDING_MODEL_ID = "Xenova/bge-small-en-v1.5"
EMBEDDING_DIM = 384

_PARQUET_DICT_COLUMNS = [
    "discipline_code",
    "discipline_name",
    "topic_code",
    "topic_name",
    "taxonomic_code",
    "ascp_subtopic",
    "leaf_topic",
    "ascp_path",
    "guidelines_json",
    "subset_tags_json",
    "bloom_level",
    "question_type",
    "source_files_json",
]

_PARQUET_STATS_COLUMNS = [
    "id",
    "display_id",
    "discipline_code",
    "topic_code",
    "taxonomic_code",
    "ascp_subtopic",
    "leaf_topic",
    "ascp_path",
    "bloom_level",
    "difficulty",
    "question_type",
]

_PARQUET_SCHEMA = pa.schema(
    [
        ("id", pa.string()),
        ("display_id", pa.string()),
        ("discipline_code", pa.string()),
        ("discipline_name", pa.string()),
        ("topic_code", pa.string()),
        ("topic_name", pa.string()),
        ("taxonomic_code", pa.string()),
        ("ascp_subtopic", pa.string()),
        ("leaf_topic", pa.string()),
        ("ascp_path", pa.string()),
        ("guidelines_json", pa.string()),
        ("subset_tags_json", pa.string()),
        ("bloom_level", pa.string()),
        ("difficulty", pa.int32()),
        ("difficulty_rationale", pa.string()),
        ("question_type", pa.string()),
        ("objective", pa.string()),
        ("question_text", pa.string()),
        ("options_json", pa.string()),
        ("hint", pa.string()),
        ("similar_ids_json", pa.string()),
        ("source_files_json", pa.string()),
    ]
)

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "what", "which", "when", "where", "why", "how", "who", "whom", "into",
    "than", "then", "have", "has", "had", "will", "would", "could", "should",
    "may", "might", "must", "can", "not", "but", "all", "any", "each", "both",
    "such", "more", "most", "less", "least", "only", "also", "very", "often",
    "patient", "presents", "following", "likely", "indicated", "indicates",
    "explain", "explains", "identify", "determine", "describe", "represents",
    "associated", "between", "during", "after", "before", "under", "over",
    "within", "without", "using", "based", "found", "observed", "measured",
    "result", "results", "finding", "findings", "test", "testing", "clinical",
    "laboratory", "values", "value", "normal", "abnormal", "high", "low",
    "elevated", "decreased", "increased", "causes", "cause", "caused", "true",
    "false", "best", "primary", "correct", "incorrect", "option", "question",
    "objective", "assessment", "level", "rate", "time", "type", "system",
}

_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9\-]{2,}")
_VOCAB_TOKEN_RE = re.compile(r"\b[a-z][a-z0-9]*(?:-[a-z0-9]+)*\b")
_SHARD_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _safe_resolve_under(base_dir: Path, rel_path: str) -> Path:
    resolved_base = base_dir.resolve()
    target = (resolved_base / rel_path).resolve()
    if not target.is_relative_to(resolved_base):
        raise ValueError(f"Unsafe path outside {resolved_base}: {rel_path!r}")
    return target


def _tokenize_for_vocab(text: str) -> set[str]:
    """Extract normalized letter-leading alphanumeric/hyphenated search tokens (2..48 chars)."""
    tokens: set[str] = set()
    for tok in _VOCAB_TOKEN_RE.findall(text.lower()):
        if 2 <= len(tok) <= 48:
            tokens.add(tok)
            if "-" in tok:
                for sub in tok.split("-"):
                    if 2 <= len(sub) <= 48 and sub[0].isalpha():
                        tokens.add(sub)
    return tokens


def build_search_vocabulary(
    rows: list[tuple[str, str, str, str, str | tuple[str, ...] | list[str]]],
    min_doc_freq: int | None = None,
) -> list[list[Any]]:
    """Build sorted [[word, doc_freq], ...] vocabulary from (question_text, objective, ascp_path, leaf_topic, option_texts_or_json)."""
    doc_freq: Counter[str] = Counter()
    for question_text, objective, ascp_path, leaf_topic, options_or_json in rows:
        opt_texts: list[str] | tuple[str, ...]
        if isinstance(options_or_json, str):
            opt_texts = []
            if options_or_json:
                try:
                    opts = json.loads(options_or_json)
                    if isinstance(opts, list):
                        for opt in opts:
                            if isinstance(opt, dict) and opt.get("text"):
                                opt_texts.append(str(opt["text"]))
                except json.JSONDecodeError:
                    pass
        else:
            opt_texts = options_or_json
        blob = " ".join((question_text, objective, ascp_path, leaf_topic, *opt_texts))
        doc_freq.update(_tokenize_for_vocab(blob))

    effective_min_freq = (2 if len(rows) >= 5000 else 1) if min_doc_freq is None else max(1, min_doc_freq)
    return [
        [word, freq]
        for word, freq in sorted(doc_freq.items(), key=lambda kv: (-kv[1], kv[0]))
        if freq >= effective_min_freq
    ]


def write_vocabulary_json(output_dir: Path, vocab_entries: list[list[Any]]) -> dict[str, Any]:
    """Write compact vocabulary.json and return its manifest metadata entry."""
    vocab_rel = "vocabulary.json"
    vocab_path = output_dir / vocab_rel
    vocab_path.write_text(json.dumps(vocab_entries, separators=(",", ":")), encoding="utf-8")
    v_bytes, v_sha = sha256_file(vocab_path)
    return {
        "path": vocab_rel,
        "bytes": v_bytes,
        "sha256": v_sha,
        "count": len(vocab_entries),
    }


def rebuild_vocabulary_from_shards(output_dir: Path) -> dict[str, Any]:
    """Rebuild vocabulary.json from existing Parquet shards and update manifest.json."""
    topics_dir = output_dir / "topics"
    parquet_files = sorted(topics_dir.glob("*.parquet"))
    if not parquet_files:
        raise FileNotFoundError(f"No Parquet shards found in {topics_dir}")

    rows: list[tuple[str, str, str, str, str]] = []
    cols = ["question_text", "objective", "ascp_path", "leaf_topic", "options_json"]
    for pq_path in parquet_files:
        table = pq.read_table(pq_path, columns=cols)
        q_texts = table.column("question_text").to_pylist()
        objs = table.column("objective").to_pylist()
        paths = table.column("ascp_path").to_pylist()
        leaves = table.column("leaf_topic").to_pylist()
        opts = table.column("options_json").to_pylist()
        for q, o, p, l, opt in zip(q_texts, objs, paths, leaves, opts):
            rows.append((q or "", o or "", p or "", l or "", opt or ""))

    vocab_entries = build_search_vocabulary(rows)
    vocab_meta = write_vocabulary_json(output_dir, vocab_entries)

    manifest_path = output_dir / "manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["vocabulary"] = vocab_meta
        manifest_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")

    print(f"[ETL] Built vocabulary.json ({vocab_meta['count']} terms, {vocab_meta['bytes']} bytes) in {output_dir}")
    return vocab_meta


def sha256_file(path: Path) -> tuple[int, str]:
    """Return (byte_size, sha256_hex) for a file on disk."""
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as fh:
        while chunk := fh.read(65536):
            size += len(chunk)
            h.update(chunk)
    return size, h.hexdigest()


def _extract_correct_answer_text(options_json: str) -> str:
    opts = json.loads(options_json)
    for opt in opts:
        if opt.get("weight", 0) == 100:
            return str(opt.get("text", ""))
    return str(opts[0].get("text", "")) if opts else ""


def _build_embedding_texts(records: list[QuestionRecord]) -> list[str]:
    texts: list[str] = []
    for rec in records:
        ans = rec.correct_answer_text or _extract_correct_answer_text(rec.options_json)
        texts.append(
            f"{rec.ascp_path} | Objective: {rec.objective} | Question: {rec.question_text} | Answer: {ans}"
        )
    return texts


def _compute_similar_ids(
    records: list[QuestionRecord],
    embeddings: np.ndarray,
    threshold: float = 0.90,
    top_k: int = 5,
    chunk_size: int | None = None,
) -> int:
    """Compute up to top_k neighbor UIDs with cosine similarity > threshold (in-place on records)."""
    n = len(records)
    if n <= 1:
        return 0

    use_cuda = torch.cuda.is_available()
    device = torch.device("cuda" if use_cuda else "cpu")
    mat_dtype = torch.float32
    effective_chunk = chunk_size if chunk_size is not None else (2048 if use_cuda else 1024)
    mat = torch.from_numpy(embeddings).to(device=device, dtype=mat_dtype)

    with_siblings = 0
    for start in range(0, n, effective_chunk):
        end = min(start + effective_chunk, n)
        sims = mat[start:end] @ mat.T  # (batch, N)
        row_indices = torch.arange(start, end, device=device)
        sims[torch.arange(end - start, device=device), row_indices] = -2.0

        k = min(top_k, n - 1)
        top_vals, top_idx = torch.topk(sims, k=k, dim=1)
        vals_np = top_vals.cpu().numpy()
        idx_np = top_idx.cpu().numpy()

        for offset in range(end - start):
            row_i = start + offset
            neighbors: list[str] = []
            for j in range(k):
                if float(vals_np[offset, j]) > threshold:
                    neighbors.append(records[int(idx_np[offset, j])].id)
            if neighbors:
                with_siblings += 1
                records[row_i].similar_ids_json = json.dumps(neighbors, separators=(",", ":"))
            else:
                records[row_i].similar_ids_json = "[]"

    return with_siblings


def _extract_shard_keywords(
    shard_records: dict[str, list[QuestionRecord]],
    top_n: int = 30,
) -> dict[str, list[str]]:
    """Compute top distinctive clinical terms per shard via TF-IDF across shards."""
    shard_tfs: dict[str, Counter[str]] = {}
    doc_freq: Counter[str] = Counter()

    for shard_id, recs in shard_records.items():
        tf: Counter[str] = Counter()
        for rec in recs:
            ans = rec.correct_answer_text or _extract_correct_answer_text(rec.options_json)
            blob = f"{rec.leaf_topic} {rec.leaf_topic} {rec.ascp_subtopic} {rec.objective} {rec.question_text} {ans}".lower()
            for tok in _TOKEN_RE.findall(blob):
                if tok in _STOPWORDS or tok.isdigit():
                    continue
                tf[tok] += 1
        shard_tfs[shard_id] = tf
        for tok in tf:
            doc_freq[tok] += 1

    num_shards = max(1, len(shard_records))
    result: dict[str, list[str]] = {}
    for shard_id, tf in shard_tfs.items():
        scored: list[tuple[float, str]] = []
        for tok, count in tf.items():
            # Smooth IDF so sample builds with 2 shards still rank domain terms cleanly
            idf = math.log((num_shards + 1.0) / (doc_freq[tok] + 0.5)) + 1.0
            scored.append((count * idf, tok))
        scored.sort(key=lambda pair: (-pair[0], pair[1]))
        result[shard_id] = [tok for _, tok in scored[:top_n]]
    return result


def _write_parquet_table(table: pa.Table, path: Path) -> None:
    pq.write_table(
        table,
        path,
        row_group_size=5000,
        compression="zstd",
        compression_level=19,
        use_dictionary=_PARQUET_DICT_COLUMNS,
        write_statistics=_PARQUET_STATS_COLUMNS,
        write_page_index=True,
    )


def _write_parquet_shard(path: Path, recs: list[QuestionRecord]) -> None:
    columns: dict[str, list[Any]] = {field.name: [] for field in _PARQUET_SCHEMA}
    for r in recs:
        columns["id"].append(r.id)
        columns["display_id"].append(r.display_id)
        columns["discipline_code"].append(r.discipline_code)
        columns["discipline_name"].append(r.discipline_name)
        columns["topic_code"].append(r.topic_code)
        columns["topic_name"].append(r.topic_name)
        columns["taxonomic_code"].append(r.taxonomic_code)
        columns["ascp_subtopic"].append(r.ascp_subtopic)
        columns["leaf_topic"].append(r.leaf_topic)
        columns["ascp_path"].append(r.ascp_path)
        columns["guidelines_json"].append(r.guidelines_json)
        columns["subset_tags_json"].append(r.subset_tags_json)
        columns["bloom_level"].append(r.bloom_level)
        columns["difficulty"].append(int(r.difficulty))
        columns["difficulty_rationale"].append(r.difficulty_rationale)
        columns["question_type"].append(r.question_type)
        columns["objective"].append(r.objective)
        columns["question_text"].append(r.question_text)
        columns["options_json"].append(r.options_json)
        columns["hint"].append(r.hint)
        columns["similar_ids_json"].append(r.similar_ids_json)
        columns["source_files_json"].append(r.source_files_json)

    table = pa.Table.from_pydict(columns, schema=_PARQUET_SCHEMA)
    _write_parquet_table(table, path)


def _has_pool_backed_group(structure: Any) -> bool:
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
                pq_cfg = node.get("poolQuery")
                if isinstance(pq_cfg, dict) and str(pq_cfg.get("disciplineCode") or "").strip():
                    return True
            elif node.get("type") == "section" and isinstance(node.get("items"), list):
                if _walk(node["items"]):
                    return True
        return False

    return _walk(items)


def _validate_preserved_prebuilt_quizzes(
    existing_pb: list[Any],
    valid_ids: set[str],
    *,
    is_partial_build: bool,
) -> list[dict[str, Any]]:
    """Preserve existing Pre-Built quizzes and warn/prune stale UIDs on full rebuilds."""
    items = [dict(item) for item in existing_pb if isinstance(item, dict)]
    if is_partial_build:
        return items

    validated: list[dict[str, Any]] = []
    for item in items:
        quiz_id = str(item.get("id") or "<unknown>")
        stale_uids: list[str] = []

        raw_qids = item.get("questionIds")
        if isinstance(raw_qids, list):
            kept_qids: list[str] = []
            for qid in raw_qids:
                if isinstance(qid, str) and qid in valid_ids:
                    kept_qids.append(qid)
                elif isinstance(qid, str):
                    stale_uids.append(qid)
            item["questionIds"] = kept_qids
            item["questionCount"] = len(kept_qids)

        raw_cp = item.get("customPoints")
        if isinstance(raw_cp, dict):
            kept_cp: dict[str, Any] = {}
            for k, v in raw_cp.items():
                if k in valid_ids:
                    kept_cp[k] = v
                else:
                    stale_uids.append(str(k))
            if kept_cp:
                item["customPoints"] = kept_cp
            else:
                item.pop("customPoints", None)

        structure = item.get("structure")
        if isinstance(structure, dict) and isinstance(structure.get("items"), list):
            def _prune_nodes(nodes: list[Any]) -> list[Any]:
                pruned: list[Any] = []
                for node in nodes:
                    if not isinstance(node, dict):
                        continue
                    ntype = node.get("type")
                    if ntype == "question":
                        qid = node.get("questionId")
                        if isinstance(qid, str) and qid in valid_ids:
                            pruned.append(node)
                        elif isinstance(qid, str):
                            stale_uids.append(qid)
                    elif ntype == "group":
                        node_copy = dict(node)
                        gids = node_copy.get("questionIds")
                        if isinstance(gids, list):
                            kept_gids = [q for q in gids if isinstance(q, str) and q in valid_ids]
                            stale_uids.extend(q for q in gids if isinstance(q, str) and q not in valid_ids)
                            node_copy["questionIds"] = kept_gids
                        has_pool = isinstance(node_copy.get("poolQuery"), dict) and bool(
                            str(node_copy["poolQuery"].get("disciplineCode") or "").strip()
                        )
                        if (isinstance(node_copy.get("questionIds"), list) and node_copy["questionIds"]) or has_pool:
                            if not has_pool and isinstance(node_copy.get("pickCount"), int):
                                node_copy["pickCount"] = min(node_copy["pickCount"], len(node_copy["questionIds"]))
                            pruned.append(node_copy)
                    elif ntype == "section" and isinstance(node.get("items"), list):
                        sec_copy = dict(node)
                        sec_copy["items"] = _prune_nodes(node["items"])
                        if sec_copy["items"]:
                            pruned.append(sec_copy)
                return pruned

            item["structure"] = {"items": _prune_nodes(structure["items"])}

        if stale_uids:
            unique_stale = sorted(set(stale_uids))
            sample = ", ".join(unique_stale[:5])
            suffix = f" (+{len(unique_stale) - 5} more)" if len(unique_stale) > 5 else ""
            msg = f"Pre-Built quiz '{quiz_id}' references {len(unique_stale)} stale UID(s) missing from rebuilt corpus: {sample}{suffix}"
            warnings.warn(msg, UserWarning, stacklevel=2)
            print(f"[ETL WARN] {msg}")

        has_questions = bool(item.get("questionIds"))
        has_pool = _has_pool_backed_group(item.get("structure"))
        if has_questions or has_pool:
            validated.append(item)
        else:
            drop_msg = f"Dropping Pre-Built quiz '{quiz_id}' because zero valid questions remain after rebuild."
            warnings.warn(drop_msg, UserWarning, stacklevel=2)
            print(f"[ETL WARN] {drop_msg}")

    return validated


def _resolve_extra_input_files(
    mappings_dir: Path,
    extra_globs: tuple[str, ...] | list[str],
) -> list[Path]:
    """Resolve sorted extra Markdown question files matching glob patterns relative to mappings_dir."""
    resolved: list[Path] = []
    seen: set[Path] = set()
    for pattern in extra_globs:
        for match in sorted(mappings_dir.glob(pattern)):
            if match.is_file() and match not in seen:
                seen.add(match)
                resolved.append(match)
    return sorted(resolved)


def _encode_texts_cached(
    embed_texts: list[str],
    model_id: str,
    device: str,
    batch_size: int,
    cache_dir: Path | None = DEFAULT_CACHE_DIR,
) -> np.ndarray:
    """Encode passage texts with an incremental content-addressed disk cache."""
    n = len(embed_texts)
    if n == 0:
        return np.empty((0, EMBEDDING_DIM), dtype=np.float32)

    cache_rev = EMBEDDING_MODEL_REVISION if model_id == EMBEDDING_MODEL_ID else "default"
    keys = [
        hashlib.sha256(f"{model_id}@{cache_rev}\0{text}".encode("utf-8")).digest()[:16]
        for text in embed_texts
    ]

    cached_lookup: dict[bytes, int] = {}
    cached_vecs = np.empty((0, EMBEDDING_DIM), dtype=np.float32)
    keys_path: Path | None = None
    vecs_path: Path | None = None

    if cache_dir is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)
        keys_path = cache_dir / "embed_keys.bin"
        vecs_path = cache_dir / "embed_vecs.f32.bin"
        if keys_path.is_file() and vecs_path.is_file():
            raw_keys = keys_path.read_bytes()
            key_count = len(raw_keys) // 16
            raw_vecs = np.fromfile(vecs_path, dtype=np.float32)
            if (
                len(raw_keys) % 16 == 0
                and raw_vecs.size == key_count * EMBEDDING_DIM
            ):
                cached_vecs = raw_vecs.reshape(key_count, EMBEDDING_DIM)
                for idx in range(key_count):
                    cached_lookup[raw_keys[idx * 16 : (idx + 1) * 16]] = idx

    out = np.empty((n, EMBEDDING_DIM), dtype=np.float32)
    miss_indices_by_key: dict[bytes, list[int]] = {}
    miss_texts: list[str] = []
    miss_keys: list[bytes] = []

    for i, k in enumerate(keys):
        hit_idx = cached_lookup.get(k)
        if hit_idx is not None:
            out[i] = cached_vecs[hit_idx]
        else:
            if k not in miss_indices_by_key:
                miss_indices_by_key[k] = []
                miss_keys.append(k)
                miss_texts.append(embed_texts[i])
            miss_indices_by_key[k].append(i)

    hits = n - sum(len(v) for v in miss_indices_by_key.values())
    if miss_texts:
        print(f"[ETL] Embedding cache: {hits} hits, {len(miss_texts)} misses. Encoding misses on {device}...")
        model = SentenceTransformer(
            model_id,
            device=device,
            revision=EMBEDDING_MODEL_REVISION if model_id == EMBEDDING_MODEL_ID else None,
        )
        new_vecs = model.encode(
            miss_texts,
            batch_size=batch_size,
            normalize_embeddings=True,
            convert_to_numpy=True,
            show_progress_bar=True,
        ).astype(np.float32)
        if not np.isfinite(new_vecs).all():
            raise ValueError("Embedding model returned non-finite (NaN/Inf) vector values.")

        for m_idx, k in enumerate(miss_keys):
            vec = new_vecs[m_idx]
            for row_i in miss_indices_by_key[k]:
                out[row_i] = vec

        if cache_dir is not None and keys_path is not None and vecs_path is not None:
            from filelock import FileLock

            lock_path = cache_dir / "embed_cache.lock"
            with FileLock(str(lock_path)):
                merged_keys_list = [miss_keys]
                merged_vecs_list = [new_vecs]
                if keys_path.is_file() and vecs_path.is_file():
                    disk_raw_keys = keys_path.read_bytes()
                    disk_count = len(disk_raw_keys) // 16
                    disk_vecs = np.fromfile(vecs_path, dtype=np.float32)
                    if (
                        len(disk_raw_keys) % 16 == 0
                        and disk_vecs.size == disk_count * EMBEDDING_DIM
                    ):
                        merged_keys_list.insert(0, [disk_raw_keys])
                        merged_vecs_list.insert(0, disk_vecs.reshape(disk_count, EMBEDDING_DIM))
                merged_keys = b"".join(
                    part for chunk in merged_keys_list for part in chunk
                )
                merged_vecs = (
                    np.vstack(merged_vecs_list).astype(np.float32)
                    if len(merged_vecs_list) > 1
                    else new_vecs
                )
                tmp_keys = cache_dir / f"embed_keys.{os.getpid()}.tmp"
                tmp_vecs = cache_dir / f"embed_vecs.{os.getpid()}.tmp"
                tmp_keys.write_bytes(merged_keys)
                merged_vecs.tofile(tmp_vecs)
                os.replace(tmp_keys, keys_path)
                os.replace(tmp_vecs, vecs_path)
    else:
        print(f"[ETL] Embedding cache: {hits}/{n} hits (0 misses; skipped neural inference).")

    return out


def run_etl(
    input_dir: Path,
    mappings_dir: Path,
    output_dir: Path,
    topics_filter: set[str] | None = None,
    batch_size: int = 256,
    similarity_threshold: float = 0.90,
    max_rows_per_shard: int = 50000,
    extra_input_files: list[Path] | None = None,
    cache_dir: Path | None = DEFAULT_CACHE_DIR,
) -> dict[str, Any]:
    """Execute the full ETL pipeline and return the generated manifest dictionary."""
    output_dir.mkdir(parents=True, exist_ok=True)
    topics_dir = output_dir / "topics"
    vectors_dir = output_dir / "vectors"
    topics_dir.mkdir(parents=True, exist_ok=True)
    vectors_dir.mkdir(parents=True, exist_ok=True)

    resolved_extra = extra_input_files
    if resolved_extra is None and input_dir.resolve() == DEFAULT_INPUT_DIR.resolve():
        resolved_extra = _resolve_extra_input_files(mappings_dir, DEFAULT_EXTRA_INPUT_GLOBS)

    mappings: GuidelineMappings = load_guideline_mappings(mappings_dir)
    parse_res = parse_all_markdown(
        input_dir=input_dir,
        mappings=mappings,
        topics_filter=topics_filter,
        extra_input_files=resolved_extra,
        extra_base_dir=mappings_dir,
    )
    records = parse_res.records
    if not records:
        raise ValueError("No valid questions parsed; check input_dir and topics filter.")

    # Clear stale shards only after parsing succeeds so a bad input never destroys existing output
    for old_f in topics_dir.glob("*.parquet"):
        old_f.unlink()
    for old_f in vectors_dir.glob("*"):
        if old_f.is_file():
            old_f.unlink()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"[ETL] Parsed {len(records)} unique questions ({parse_res.stats['duplicates_merged']} duplicates merged). Embedding on {device}...")

    embed_texts = _build_embedding_texts(records)
    embeddings = _encode_texts_cached(
        embed_texts=embed_texts,
        model_id=EMBEDDING_MODEL_ID,
        device=device,
        batch_size=batch_size,
        cache_dir=cache_dir,
    )

    print(f"[ETL] Computing top-5 nearest neighbors (cosine > {similarity_threshold})...")
    with_siblings = _compute_similar_ids(
        records=records,
        embeddings=embeddings,
        threshold=similarity_threshold,
        top_k=5,
    )

    # Group by topic_code
    grouped: dict[str, list[tuple[QuestionRecord, np.ndarray]]] = defaultdict(list)
    for rec, vec in zip(records, embeddings, strict=True):
        grouped[rec.topic_code].append((rec, vec))

    shard_items: dict[str, list[tuple[QuestionRecord, np.ndarray]]] = {}
    for topic_code in sorted(grouped.keys()):
        items = sorted(
            grouped[topic_code],
            key=lambda pair: (pair[0].bloom_level, pair[0].difficulty, pair[0].leaf_topic, pair[0].id),
        )
        if len(items) <= max_rows_per_shard:
            shard_items[topic_code] = items
        else:
            for part_idx, start in enumerate(range(0, len(items), max_rows_per_shard), start=1):
                shard_items[f"{topic_code}_p{part_idx:02d}"] = items[start : start + max_rows_per_shard]

    shard_records_only = {sid: [p[0] for p in pairs] for sid, pairs in shard_items.items()}
    shard_keywords = _extract_shard_keywords(shard_records_only, top_n=30)

    shard_order = sorted(shard_items.keys())
    centroid_rows: list[np.ndarray] = []
    manifest_shards: list[dict[str, Any]] = []
    all_subset_tags: set[str] = set()
    all_guidelines: set[str] = set()

    for shard_id in shard_order:
        if not _SHARD_ID_RE.fullmatch(shard_id):
            raise ValueError(f"Unsafe shard_id generated: {shard_id!r}")
        pairs = shard_items[shard_id]
        recs = [p[0] for p in pairs]
        vecs = np.stack([p[1] for p in pairs], axis=0).astype(np.float32)

        parquet_rel = f"topics/{shard_id}.parquet"
        vec_rel = f"vectors/{shard_id}.vec.bin"
        vec_gz_rel = f"vectors/{shard_id}.vec.bin.gz"
        ids_rel = f"vectors/{shard_id}.ids.json"

        parquet_path = _safe_resolve_under(output_dir, parquet_rel)
        vec_path = _safe_resolve_under(output_dir, vec_rel)
        vec_gz_path = _safe_resolve_under(output_dir, vec_gz_rel)
        ids_path = _safe_resolve_under(output_dir, ids_rel)

        _write_parquet_shard(parquet_path, recs)

        quantized = np.clip(np.round(vecs * 127.0), -127, 127).astype(np.int8)
        raw_vec_bytes = quantized.tobytes()
        vec_path.write_bytes(raw_vec_bytes)
        vec_gz_path.write_bytes(gzip.compress(raw_vec_bytes, compresslevel=9, mtime=0))
        ids_path.write_text(json.dumps([r.id for r in recs], separators=(",", ":")), encoding="utf-8")

        mean_vec = vecs.mean(axis=0).astype(np.float32)
        mean_norm = float(np.linalg.norm(mean_vec))
        if mean_norm > 1e-12:
            mean_vec = (mean_vec / mean_norm).astype(np.float32)
        centroid_rows.append(mean_vec)

        p_bytes, p_sha = sha256_file(parquet_path)
        v_bytes, v_sha = sha256_file(vec_path)
        vg_bytes, vg_sha = sha256_file(vec_gz_path)
        i_bytes, i_sha = sha256_file(ids_path)

        bloom_hist: Counter[str] = Counter()
        diff_hist: Counter[str] = Counter()
        qtype_hist: Counter[str] = Counter()
        guideline_hist: Counter[str] = Counter()
        guideline_bloom: dict[str, Counter[str]] = defaultdict(Counter)
        guideline_diff: dict[str, Counter[str]] = defaultdict(Counter)
        for r in recs:
            bloom_hist[r.bloom_level] += 1
            diff_hist[str(r.difficulty)] += 1
            qtype_hist[r.question_type] += 1
            tags = r.subset_tags if r.subset_tags else json.loads(r.subset_tags_json)
            for tag in tags:
                all_subset_tags.add(tag)
            gs = r.guidelines if r.guidelines else (json.loads(r.guidelines_json) if r.guidelines_json != "[]" else ())
            for g in gs:
                all_guidelines.add(g)
                guideline_hist[g] += 1
                guideline_bloom[g][r.bloom_level] += 1
                guideline_diff[g][str(r.difficulty)] += 1

        guideline_stats = {
            g: {
                "questionCount": cnt,
                "bloomHistogram": dict(sorted(guideline_bloom[g].items())),
                "difficultyHistogram": dict(sorted(guideline_diff[g].items(), key=lambda kv: int(kv[0]))),
            }
            for g, cnt in sorted(guideline_hist.items())
        }

        first = recs[0]
        manifest_shards.append(
            {
                "shardId": shard_id,
                "topicCode": first.topic_code,
                "topicName": first.topic_name,
                "disciplineCode": first.discipline_code,
                "disciplineName": first.discipline_name,
                "questionCount": len(recs),
                "parquet": {"path": parquet_rel, "bytes": p_bytes, "sha256": p_sha},
                "vectors": {"path": vec_rel, "bytes": v_bytes, "sha256": v_sha},
                "vectorsGzip": {"path": vec_gz_rel, "bytes": vg_bytes, "sha256": vg_sha},
                "ids": {"path": ids_rel, "bytes": i_bytes, "sha256": i_sha},
                "bloomHistogram": dict(sorted(bloom_hist.items())),
                "difficultyHistogram": dict(sorted(diff_hist.items(), key=lambda kv: int(kv[0]))),
                "questionTypeHistogram": dict(sorted(qtype_hist.items())),
                "guidelineHistogram": dict(sorted(guideline_hist.items())),
                "guidelineStats": guideline_stats,
                "topKeywords": shard_keywords.get(shard_id, []),
            }
        )

    centroids_rel = "vectors/topic_centroids.bin"
    centroids_path = output_dir / centroids_rel
    centroid_mat = np.stack(centroid_rows, axis=0).astype(np.float32)
    centroids_path.write_bytes(centroid_mat.tobytes())
    c_bytes, c_sha = sha256_file(centroids_path)

    prebuilt_quizzes: list[dict[str, Any]] = []
    prebuilt_path = output_dir / "prebuilt_quizzes.json"
    if prebuilt_path.is_file():
        try:
            existing_pb = json.loads(prebuilt_path.read_text(encoding="utf-8"))
            if isinstance(existing_pb, list):
                valid_ids = {r.id for r in records}
                prebuilt_quizzes = _validate_preserved_prebuilt_quizzes(
                    existing_pb,
                    valid_ids,
                    is_partial_build=bool(topics_filter),
                )
        except (OSError, ValueError):
            prebuilt_quizzes = []
    prebuilt_path.write_text(json.dumps(prebuilt_quizzes, indent=2), encoding="utf-8")
    pb_bytes, pb_sha = sha256_file(prebuilt_path)

    warnings_path = output_dir / "parse_warnings.json"
    warnings_path.write_text(
        json.dumps([w.model_dump() for w in parse_res.warnings], indent=2),
        encoding="utf-8",
    )

    vocab_rows: list[tuple[str, str, str, str, str | tuple[str, ...] | list[str]]] = [
        (r.question_text, r.objective, r.ascp_path, r.leaf_topic, r.option_texts or r.options_json)
        for r in records
    ]
    vocab_meta = write_vocabulary_json(output_dir, build_search_vocabulary(vocab_rows))

    q_index_path = output_dir / "question_index.json"
    q_index_payload = {
        r.id: [r.discipline_code, r.bloom_level, int(r.difficulty)]
        for r in records
    }
    q_index_path.write_text(
        json.dumps(q_index_payload, separators=(",", ":")),
        encoding="utf-8",
    )
    qi_bytes, qi_sha = sha256_file(q_index_path)

    source_epoch_raw = os.environ.get("SOURCE_DATE_EPOCH")
    if source_epoch_raw and source_epoch_raw.isdigit():
        generated_at = datetime.fromtimestamp(int(source_epoch_raw), tz=timezone.utc).isoformat()
    else:
        generated_at = datetime.now(timezone.utc).isoformat()

    manifest: dict[str, Any] = {
        "version": "1.0.0",
        "generatedAt": generated_at,
        "license": "CC0-1.0",
        "partialTopicsFilter": sorted(topics_filter) if topics_filter else None,
        "totalQuestions": len(records),
        "questionsWithSiblings": with_siblings,
        "similarityThreshold": similarity_threshold,
        "embeddingModel": CLIENT_EMBEDDING_MODEL_ID,
        "sourceEmbeddingModel": EMBEDDING_MODEL_ID,
        "embeddingDim": EMBEDDING_DIM,
        "vectorQuantization": "int8",
        "centroids": {
            "path": centroids_rel,
            "bytes": c_bytes,
            "sha256": c_sha,
            "dtype": "float32",
            "dim": EMBEDDING_DIM,
            "shardOrder": shard_order,
        },
        "prebuiltCatalog": {
            "path": "prebuilt_quizzes.json",
            "bytes": pb_bytes,
            "sha256": pb_sha,
            "count": len(prebuilt_quizzes),
        },
        "vocabulary": vocab_meta,
        "questionIndex": {
            "path": "question_index.json",
            "bytes": qi_bytes,
            "sha256": qi_sha,
            "count": len(records),
        },
        "disciplines": build_ascp_tree(mappings),
        "shards": manifest_shards,
        "guidelines": sorted(all_guidelines),
        "subsetTags": sorted(all_subset_tags),
        "parseSummary": parse_res.stats,
    }

    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    print(f"[ETL] Wrote {len(manifest_shards)} shards, manifest.json, and {len(prebuilt_quizzes)} Pre-Built quizzes to {output_dir}")
    return manifest


def refresh_guidelines_in_output_dir(output_dir: Path, mappings_dir: Path) -> dict[str, Any]:
    """Backfill/refresh guidelines_json in existing Parquet shards and guideline stats in manifest.json."""
    mappings = load_guideline_mappings(mappings_dir)
    manifest_path = output_dir / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"manifest.json not found in {output_dir}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    all_guidelines: set[str] = set()
    for shard_meta in manifest.get("shards", []):
        parquet_rel = shard_meta.get("parquet", {}).get("path")
        if not parquet_rel:
            continue
        pq_path = _safe_resolve_under(output_dir, str(parquet_rel))
        table = pq.read_table(pq_path)
        tax_codes = table.column("taxonomic_code").to_pylist()
        blooms = table.column("bloom_level").to_pylist()
        diffs = table.column("difficulty").to_pylist()

        new_guidelines_col: list[str] = []
        guideline_hist: Counter[str] = Counter()
        guideline_bloom: dict[str, Counter[str]] = defaultdict(Counter)
        guideline_diff: dict[str, Counter[str]] = defaultdict(Counter)

        source_files_col = table.column("source_files_json").to_pylist()
        leaf_topics_col = table.column("leaf_topic").to_pylist()

        for tc, bloom, diff, src_json, leaf in zip(
            tax_codes, blooms, diffs, source_files_col, leaf_topics_col, strict=True
        ):
            entry = mappings.by_code.get(tc or "")
            if entry is None:
                src_hint = ""
                try:
                    srcs = json.loads(src_json or "[]")
                    if isinstance(srcs, list) and srcs:
                        src_hint = str(srcs[0])
                except ValueError:
                    src_hint = ""
                _, _, entry = _lookup_mapping_entry(
                    mappings,
                    src_hint or (tc or ""),
                    str(leaf or ""),
                )
            gs = list(entry.guidelines) if entry else []
            new_guidelines_col.append(json.dumps(gs, ensure_ascii=False, separators=(",", ":")))
            for g in gs:
                all_guidelines.add(g)
                guideline_hist[g] += 1
                guideline_bloom[g][str(bloom)] += 1
                guideline_diff[g][str(diff)] += 1

        # Replace or insert guidelines_json column in _PARQUET_SCHEMA order via PyArrow
        guidelines_field = _PARQUET_SCHEMA.field("guidelines_json")
        guidelines_arr = pa.array(new_guidelines_col, type=pa.string())
        if "guidelines_json" in table.column_names:
            col_idx = table.schema.get_field_index("guidelines_json")
            new_table = table.set_column(col_idx, guidelines_field, guidelines_arr)
        else:
            insert_idx = _PARQUET_SCHEMA.get_field_index("guidelines_json")
            new_table = table.add_column(insert_idx, guidelines_field, guidelines_arr)
        new_table = new_table.select([f.name for f in _PARQUET_SCHEMA]).cast(_PARQUET_SCHEMA)
        _write_parquet_table(new_table, pq_path)

        p_bytes, p_sha = sha256_file(pq_path)
        shard_meta["parquet"] = {"path": parquet_rel, "bytes": p_bytes, "sha256": p_sha}
        shard_meta["guidelineHistogram"] = dict(sorted(guideline_hist.items()))
        shard_meta["guidelineStats"] = {
            g: {
                "questionCount": cnt,
                "bloomHistogram": dict(sorted(guideline_bloom[g].items())),
                "difficultyHistogram": dict(sorted(guideline_diff[g].items(), key=lambda kv: int(kv[0]))),
            }
            for g, cnt in sorted(guideline_hist.items())
        }

    manifest["guidelines"] = sorted(all_guidelines)
    manifest["disciplines"] = build_ascp_tree(mappings)
    manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
    manifest_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    print(f"[ETL] Refreshed guidelines_json across {len(manifest.get('shards', []))} shards ({sorted(all_guidelines)})")
    return manifest


def is_etl_stale(
    input_dir: Path,
    mappings_dir: Path,
    output_dir: Path,
    extra_input_files: list[Path] | None = None,
) -> bool:
    """Return True if output_dir/manifest.json is missing, empty, or older than any source/mapping file."""
    manifest_path = output_dir / "manifest.json"
    if not manifest_path.is_file():
        return True
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if not manifest.get("shards") or int(manifest.get("totalQuestions", 0)) <= 0:
            return True
        if manifest.get("partialTopicsFilter"):
            return True
        if not (output_dir / "question_index.json").is_file():
            return True
        if not (output_dir / "vocabulary.json").is_file():
            return True
        for shard in manifest.get("shards", []):
            for asset_key in ("parquet", "vectors", "vectorsGzip", "ids"):
                asset_meta = shard.get(asset_key)
                if not isinstance(asset_meta, dict) or not asset_meta.get("path"):
                    return True
                try:
                    asset_path = _safe_resolve_under(output_dir, str(asset_meta["path"]))
                except ValueError:
                    return True
                if not asset_path.is_file():
                    return True
        centroids_meta = manifest.get("centroids")
        if not isinstance(centroids_meta, dict) or not centroids_meta.get("path"):
            return True
        try:
            if not _safe_resolve_under(output_dir, str(centroids_meta["path"])).is_file():
                return True
        except ValueError:
            return True
    except (OSError, ValueError, TypeError):
        return True

    manifest_mtime = manifest_path.stat().st_mtime
    etl_dir = Path(__file__).resolve().parent
    for code_file in (
        etl_dir / "build_shards.py",
        etl_dir / "parse_md.py",
        etl_dir / "parse_mappings.py",
        etl_dir / "constants.py",
    ):
        if code_file.is_file() and code_file.stat().st_mtime > manifest_mtime:
            return True
    for mapping_file in mappings_dir.glob("*_guideline_mapping.md"):
        if mapping_file.stat().st_mtime > manifest_mtime:
            return True
    if input_dir.exists():
        for md_file in input_dir.rglob("*.md"):
            if md_file.stat().st_mtime > manifest_mtime:
                return True
    resolved_extra = extra_input_files
    if resolved_extra is None and input_dir.resolve() == DEFAULT_INPUT_DIR.resolve():
        resolved_extra = _resolve_extra_input_files(mappings_dir, DEFAULT_EXTRA_INPUT_GLOBS)
    for extra_file in resolved_extra or []:
        if extra_file.is_file() and extra_file.stat().st_mtime > manifest_mtime:
            return True
    return False


def publish_to_gh_pages(
    output_dir: Path,
    repo_url: str = DEFAULT_PUBLISH_REPO,
    branch: str = DEFAULT_PUBLISH_BRANCH,
    cname: str = DEFAULT_CNAME,
    allow_sample_publish: bool = False,
) -> None:
    """Verify runtime data assets and force-push an orphan commit via pipeline.publish."""
    manifest_path = output_dir / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Cannot publish: {manifest_path} not found.")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("partialTopicsFilter") and not allow_sample_publish:
        raise RuntimeError(
            "Refusing to publish a partial/sample build (manifest.partialTopicsFilter is set). "
            "Pass --allow-sample-publish to override."
        )

    publish_data_to_orphan_branch(
        data_dir=output_dir,
        repo_url=repo_url,
        branch=branch,
        commit_message="chore(data): publish MLS OER Parquet & vector shards [skip ci]",
        verify=True,
        cname=cname,
    )


def main() -> None:
    """CLI entrypoint for building Parquet and vector shards."""
    parser = argparse.ArgumentParser(description="Build MLS OER Parquet and int8 vector shards.")
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR, help="Path to ASCP question bank directory.")
    parser.add_argument("--mappings-dir", type=Path, default=None, help="Directory with *_guideline_mapping.md files.")
    parser.add_argument("--output-dir", "--data-dir", dest="output_dir", type=Path, default=Path("./local_data"), help="Output directory for shards.")
    parser.add_argument("--topics", nargs="*", default=None, help="Optional topic codes to filter (e.g. BB_01 CH_01).")
    parser.add_argument("--batch-size", type=int, default=256, help="Embedding batch size.")
    parser.add_argument("--similarity-threshold", type=float, default=0.90, help="Cosine threshold for similar_ids.")
    parser.add_argument("--max-rows-per-shard", type=int, default=50000, help="Max rows per Parquet/vector shard.")
    parser.add_argument("--publish", action="store_true", help="Publish runtime assets + CNAME as an orphan gh-pages commit.")
    parser.add_argument("--publish-repo", default=DEFAULT_PUBLISH_REPO, help="Target Git repository URL for --publish.")
    parser.add_argument("--publish-branch", default=DEFAULT_PUBLISH_BRANCH, help="Target branch name for --publish.")
    parser.add_argument("--cname", "--publish-cname", dest="cname", default=DEFAULT_CNAME, help="Custom domain for CNAME file (pass '' to omit).")
    parser.add_argument("--allow-sample-publish", action="store_true", help="Explicitly allow publishing a partial/sample build.")
    parser.add_argument("--force-etl", action="store_true", help="Force ETL rebuild even if output_dir is up-to-date.")
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR, help="Directory for incremental embedding cache.")
    parser.add_argument("--no-embedding-cache", action="store_true", help="Disable the incremental disk embedding cache.")
    parser.add_argument("--vocab-only", action="store_true", help="Rebuild vocabulary.json from existing Parquet shards without re-embedding.")
    parser.add_argument("--refresh-guidelines", action="store_true", help="Refresh guidelines_json and manifest guideline stats on existing Parquet shards without re-embedding.")
    parser.add_argument(
        "--extra-glob",
        nargs="*",
        default=None,
        help="Optional glob pattern(s) relative to mappings_dir for extra *__ALL.md question pools.",
    )
    args = parser.parse_args()

    if args.vocab_only:
        rebuild_vocabulary_from_shards(args.output_dir)
        return

    mappings_dir = args.mappings_dir or (
        args.input_dir if any(args.input_dir.glob("*_guideline_mapping.md")) else args.input_dir.parent
    )
    if args.refresh_guidelines:
        refresh_guidelines_in_output_dir(args.output_dir, mappings_dir)
        if args.publish:
            publish_to_gh_pages(
                output_dir=args.output_dir,
                repo_url=args.publish_repo,
                branch=args.publish_branch,
                cname=args.cname,
                allow_sample_publish=args.allow_sample_publish,
            )
        return

    if args.publish and args.topics:
        parser.error("--publish cannot be used with --topics (would overwrite production manifest with a partial subset).")

    topics_filter = set(args.topics) if args.topics else None
    extra_input_files = (
        _resolve_extra_input_files(mappings_dir, args.extra_glob)
        if args.extra_glob is not None
        else None
    )

    effective_cache_dir = None if args.no_embedding_cache else args.cache_dir

    if not topics_filter and not args.force_etl and not is_etl_stale(args.input_dir, mappings_dir, args.output_dir, extra_input_files=extra_input_files):
        print(f"[ETL] Existing shards in {args.output_dir} are up-to-date; skipping rebuild.")
    else:
        run_etl(
            input_dir=args.input_dir,
            mappings_dir=mappings_dir,
            output_dir=args.output_dir,
            topics_filter=topics_filter,
            batch_size=args.batch_size,
            similarity_threshold=args.similarity_threshold,
            max_rows_per_shard=args.max_rows_per_shard,
            extra_input_files=extra_input_files,
            cache_dir=effective_cache_dir,
        )

    if args.publish:
        publish_to_gh_pages(
            output_dir=args.output_dir,
            repo_url=args.publish_repo,
            branch=args.publish_branch,
            cname=args.cname,
            allow_sample_publish=args.allow_sample_publish,
        )


if __name__ == "__main__":
    main()

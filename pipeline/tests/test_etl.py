"""Automated tests for ASCP mappings, markdown ETL parsing, shard building, int8 recall, and local.py."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import pytest
import torch
from sentence_transformers import SentenceTransformer

from local import create_data_server, verify_local_data_server
from pipeline import build_shards as bs_mod
from pipeline.build_shards import (
    DEFAULT_INPUT_DIR,
    EMBEDDING_DIM,
    EMBEDDING_MODEL_ID,
    run_etl,
    sha256_file,
)
from pipeline.parse_mappings import load_guideline_mappings, resolve_ascp_metadata
from pipeline.parse_md import compute_content_hash, parse_all_markdown

MAPPINGS_DIR = DEFAULT_INPUT_DIR

requires_corpus = pytest.mark.skipif(
    not DEFAULT_INPUT_DIR.exists(),
    reason="Local MLS OER source corpus not present in this environment.",
)


def _create_synthetic_mappings_and_corpus(base_dir: Path) -> tuple[Path, Path]:
    """Create a self-contained synthetic mappings + Markdown corpus directory for CI tests."""
    mappings_dir = base_dir / "syn_mappings"
    mappings_dir.mkdir(parents=True, exist_ok=True)
    (mappings_dir / "BB_guideline_mapping.md").write_text(
        "# Blood Banking (BB)\n\n"
        "* **MLS:** 17–22%\n"
        "* **MLT:** 15–20%\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `BB_01-A-01_Donors` | **Blood Products** > **Donors** > **Donor Selection** | MLT, MLS, BB, SBB | ok |\n"
        "| `BB_01-C-05_Expiration` | **Blood Products** > **Storage** > **Expiration** | MLT, MLS, BB, SBB | ok |\n"
        "| `BB_02-B-01_Kidd` | **Blood Group Systems** > **Kidd** > **Antibodies** | MLT, MLS, BB, SBB | ok |\n"
        "| `BB_06-A-01_Ops` | **Laboratory Operations** > **QA** > **Quality** | BB, SBB | ok |\n",
        encoding="utf-8",
    )
    (mappings_dir / "UABF_guideline_mapping.md").write_text(
        "# Urinalysis and Body Fluids (UABF)\n\n"
        "* **MLS:** 5–10%\n"
        "* **MLT:** 5–10%\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `UABF_01-A-00-a_Color-Clarity` | **Urinalysis** > **Physical** > **Color and Clarity** | MLT, MLS | ok |\n"
        "| `UABF_02-A-00-a_Physiology` | **Body Fluids** > **Cerebrospinal** > **Physiology** | MLT, MLS | ok |\n",
        encoding="utf-8",
    )
    (mappings_dir / "LO_guideline_mapping.md").write_text(
        "# Laboratory Operations (LO)\n\n"
        "* **MLS:** 5–10%\n"
        "* **MLT:** 5–10%\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `LO_01-A-01_Safety` | **Laboratory Operations** > **Safety** > **PPE** | MLT, MLS | ok |\n"
        "| `LO_01-E-00_Mgmt` | **Laboratory Operations** > **Management** > **Basic Management Principles** | MLS | ok |\n",
        encoding="utf-8",
    )

    corpus_dir = base_dir / "syn_corpus"
    (corpus_dir / "BB" / "BB_01").mkdir(parents=True, exist_ok=True)
    (corpus_dir / "LO" / "LO_01").mkdir(parents=True, exist_ok=True)

    (corpus_dir / "BB" / "BB_01" / "BB_01-Blood-Products_MC_AP.md").write_text(
        "> **Topic**: `BB_01` Blood Products\n"
        "> **Cognitive Level**: Apply\n\n"
        "**Question 1**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Donor deferral temperature.\n"
        "**Question Text:** What donor temperature requires deferral?\n"
        "**Options:**\n"
        "A) 37.0 C\n"
        "B) 38.0 C\n"
        "**Feedback:**\n"
        "A) Incorrect.\n"
        "B) Correct! Exceeds 37.5 C.\n"
        "**Difficulty Level:** 4\n"
        "**Source:** BB_01-A-01_Donors_Actual_Covered_Audit.md\n\n"
        "**Question 2**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** CPDA-1 storage limit.\n"
        "**Question Text:** What is the shelf life of CPDA-1 RBCs?\n"
        "**Options:**\n"
        "A) 21 days\n"
        "B) 35 days\n"
        "**Feedback:**\n"
        "A) Incorrect.\n"
        "B) Correct! 35 days.\n"
        "**Difficulty Level:** 3\n"
        "**Source:** BB_01-C-05_Expiration_Actual_Covered_Audit.md\n\n"
        "**Question 3**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Kidd antibody complement.\n"
        "**Question Text:** Which antibody fixes complement?\n"
        "**Options:**\n"
        "A) Anti-Jk(a)\n"
        "B) Anti-A1\n"
        "**Feedback:**\n"
        "A) Correct! Kidd antibodies bind complement.\n"
        "B) Incorrect.\n"
        "**Difficulty Level:** 5\n"
        "**Source:** BB_02-B-01_Kidd_Actual_Covered_Audit.md\n\n"
        "**Question 4**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Blood bank QA.\n"
        "**Question Text:** Which agency inspects blood banks?\n"
        "**Options:**\n"
        "A) FDA\n"
        "B) EPA\n"
        "**Feedback:**\n"
        "A) Correct! FDA regulates blood establishments.\n"
        "B) Incorrect.\n"
        "**Difficulty Level:** 2\n"
        "**Source:** BB_06-A-01_Ops_Actual_Covered_Audit.md\n",
        encoding="utf-8",
    )
    (corpus_dir / "LO" / "LO_01" / "LO_01-Ops_MC_RE.md").write_text(
        "> **Topic**: `LO_01` Laboratory Operations\n"
        "> **Cognitive Level**: Remember\n\n"
        "**Question 1**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** PPE selection.\n"
        "**Question Text:** Which PPE protects against splashes?\n"
        "**Options:**\n"
        "A) Face shield\n"
        "B) Sandals\n"
        "**Feedback:**\n"
        "A) Correct!\n"
        "B) Incorrect.\n"
        "**Difficulty Level:** 2\n"
        "**Source:** LO_01-A-01_Safety_Actual_Covered_Audit.md\n\n"
        "**Question 2**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Management principles.\n"
        "**Question Text:** What is span of control?\n"
        "**Options:**\n"
        "A) Number of direct reports\n"
        "B) Centrifuge speed\n"
        "**Feedback:**\n"
        "A) Correct!\n"
        "B) Incorrect.\n"
        "**Difficulty Level:** 4\n"
        "**Source:** LO_01-E-00_Mgmt_Actual_Covered_Audit.md\n\n"
        "**Question 3**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Budget variance.\n"
        "**Question Text:** What is a variance report?\n"
        "**Options:**\n"
        "A) Budget vs actual comparison\n"
        "B) Blood smear\n"
        "**Feedback:**\n"
        "A) Correct!\n"
        "B) Incorrect.\n"
        "**Difficulty Level:** 5\n"
        "**Source:** LO_01-E-00_Mgmt_Actual_Covered_Audit.md\n",
        encoding="utf-8",
    )
    return mappings_dir, corpus_dir


def _install_dummy_embedder(monkeypatch: pytest.MonkeyPatch) -> None:
    class DummyModel:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        def encode(self, batch: list[str], **_kwargs: object) -> np.ndarray:
            rng = np.random.default_rng(7)
            vecs = rng.normal(size=(len(batch), EMBEDDING_DIM)).astype(np.float32)
            vecs /= np.linalg.norm(vecs, axis=1, keepdims=True)
            return vecs

    monkeypatch.setattr(bs_mod, "SentenceTransformer", DummyModel)


@requires_corpus
def test_parse_mappings_all_eight() -> None:
    mappings = load_guideline_mappings(MAPPINGS_DIR)
    generalist_discs = {"BB", "CH", "HE", "IM", "LO", "MB", "MI", "UA", "BF"}
    specialist_discs = {"CG", "CYM", "QLS"}
    expected_discs = generalist_discs | specialist_discs
    assert set(mappings.disciplines.keys()) == expected_discs
    for code in generalist_discs:
        info = mappings.disciplines[code]
        assert "MLS" in info.weights
        assert "MLT" in info.weights
        assert info.total_mapped_topics > 0
    for code in specialist_discs:
        info = mappings.disciplines[code]
        assert "Specialist" in info.weights
        assert info.total_mapped_topics > 0

    assert mappings.disciplines["UA"].weights["MLS"].min_pct == 2.0
    assert mappings.disciplines["UA"].weights["MLS"].max_pct == 5.0
    assert mappings.disciplines["UA"].weights["MLT"].raw_value == "2–5%"
    assert mappings.disciplines["BF"].weights["MLS"].min_pct == 3.0
    assert mappings.disciplines["BF"].weights["MLS"].max_pct == 5.0
    assert mappings.disciplines["BF"].weights["MLT"].raw_value == "3–5%"

    tax_code, subtopic, leaf, ascp_path = resolve_ascp_metadata(
        mappings=mappings,
        source_line=(
            "UABF_01-A-00-a_Color-Clarity_Actual_Covered_Audit.md | "
            "ASCP: Clinical Laboratory Science > Clinical Laboratory Science Category 01 > UABF_01-A-00-a"
        ),
        discipline_code="UA",
        fallback_topic_name="Urinalysis",
        fallback_leaf="Color Clarity",
    )
    assert tax_code == "UA_01-A-00-a"
    assert subtopic == "Physical"
    assert leaf == "Color and Clarity"
    assert ascp_path == "Urinalysis > Physical > Color and Clarity"

    bf_tax, bf_sub, bf_leaf, bf_path = resolve_ascp_metadata(
        mappings=mappings,
        source_line="UABF_02-A-00-a_Physiology_Actual_Covered_Audit.md",
        discipline_code="BF",
        fallback_topic_name="Body Fluids",
        fallback_leaf="Physiology",
    )
    assert bf_tax == "BF_02-A-00-a"
    assert bf_sub == "Cerebrospinal"
    assert bf_leaf == "Physiology"
    assert bf_path == "Body Fluids > Cerebrospinal > Physiology"


def test_parse_md_splits_uabf_to_ua_and_bf(tmp_path: Path) -> None:
    mappings_dir, _ = _create_synthetic_mappings_and_corpus(tmp_path)
    mappings = load_guideline_mappings(mappings_dir)
    corpus = tmp_path / "corpus"
    (corpus / "UABF" / "UABF_01").mkdir(parents=True)
    (corpus / "UABF" / "UABF_02").mkdir(parents=True)

    ua_md = """# UABF_01 (Urinalysis)
> **Topic**: `UABF_01` (Urinalysis)
> **Cognitive Level**: Remember (`RE`)

**Question 1**
**Question Type:** `MC`
**Bloom's Taxonomy Level:** Remember
**Topic:** Color Clarity
**Question Text:** What causes amber urine?
**Options:**
A) Bilirubin
B) Glucose
**Feedback:**
A) Correct! Bilirubin darkens urine.
B) Incorrect.
**Difficulty Level:** 3
**Source:** UABF_01-A-00-a_Color-Clarity_Actual_Covered_Audit.md
"""
    bf_md = """# UABF_02 (Body Fluids)
> **Topic**: `UABF_02` (Body Fluids)
> **Cognitive Level**: Apply (`AP`)

**Question 1**
**Question Type:** `MC`
**Bloom's Taxonomy Level:** Apply
**Topic:** Physiology
**Question Text:** Where is CSF produced?
**Options:**
A) Choroid plexus
B) Renal cortex
**Feedback:**
A) Correct! Produced in the choroid plexus.
B) Incorrect.
**Difficulty Level:** 4
**Source:** UABF_02-A-00-a_Physiology_Actual_Covered_Audit.md
"""
    (corpus / "UABF" / "UABF_01" / "UABF_01-Urinalysis_MC_RE.md").write_text(ua_md, encoding="utf-8")
    (corpus / "UABF" / "UABF_02" / "UABF_02-Body-Fluids_MC_AP.md").write_text(bf_md, encoding="utf-8")

    res = parse_all_markdown(corpus, mappings)
    by_topic = {r.topic_code: r for r in res.records}
    assert set(by_topic.keys()) == {"UA_01", "BF_02"}
    assert by_topic["UA_01"].discipline_code == "UA"
    assert by_topic["UA_01"].discipline_name == "Urinalysis"
    assert by_topic["UA_01"].taxonomic_code == "UA_01-A-00-a"
    assert by_topic["UA_01"].display_id == "UA_01-RE-0001"
    assert by_topic["BF_02"].discipline_code == "BF"
    assert by_topic["BF_02"].discipline_name == "Body Fluids"
    assert by_topic["BF_02"].taxonomic_code == "BF_02-A-00-a"
    assert by_topic["BF_02"].display_id == "BF_02-AP-0001"


def test_parse_md_self_corrected_and_dedup(tmp_path: Path) -> None:
    mappings_dir, _ = _create_synthetic_mappings_and_corpus(tmp_path)
    mappings = load_guideline_mappings(mappings_dir)
    corpus = tmp_path / "corpus"
    (corpus / "BB" / "BB_01").mkdir(parents=True)
    (corpus / "A1_EE-A1" / "BB" / "md").mkdir(parents=True)

    # Core file includes a self-corrected block (duplicate Feedback), a period-style Correct.,
    # and a block with "Correct choice is D." non-key distractors.
    core_md = """# BB_01-Blood-Products - Analyze (AN) Assessment Pool (3 Questions)
> **Discipline**: Blood Banking (`BB`)
> **Topic**: `BB_01` Blood Products
> **Cognitive Level**: Bloom's Taxonomy Level: Analyze

---

**Question 1**
**Question Type:** Multiple Choice (`MC`)
**Bloom's Taxonomy Level:** Analyze
**Assessment Objective:** Identify CPDA-1 storage limit.
**Topic:** CPDA-1 Expiration
**Question Text:** What is the shelf life of CPDA-1 RBCs?

**Options:**
A) 21 days
B) 35 days
C) 42 days
D) 50 days

**Feedback:**
A) Correct: Wrong draft key.
B) Correct: Also marked right in draft.
C) Incorrect: Additive solution limit.
D) Incorrect: Too long.

*(Correction in draft note: Exactly one key correct: Option B)*

**Feedback:**
A) Incorrect: ACD/CPD limit.
B) Correct: CPDA-1 preserves RBCs for 35 days.
C) Incorrect: Additive solution limit.
D) Incorrect: Exceeds standard shelf life.

**Hint:** Adenine extends storage to 35 days.
**Difficulty Level:** 2
**Difficulty Rational:** Recall of regulatory shelf life.
**Source:** BB_01-C-05_Expiration_Actual_Covered_Audit.md | ASCP: Blood Banking > Blood Products > Expiration

---

**Question 2**
**Question Type:** Analyze
**Bloom's Taxonomy Level:** Analyze
**Assessment Objective:** Verify bracket and period feedback formats.
**Topic:** Compatibility
**Question Text:** Which antibody binds complement efficiently?

**Options:**
A) Anti-IgM
B) Anti-Jk(a)
C) Anti-A1
D) Anti-Fy(a)

**Feedback:**
A) Correct choice is B. Not an alloantibody.
B) [Correct]. Anti-Jk(a) classically fixes complement.
C) Incorrect. Often cold-reactive.
D) Incorrect. Variable reactivity.

**Hint:** Think Kidd system.
**Difficulty Level:** 6
**Difficulty Rationale:** Antibody characterization.
**Source:** BB_02-B-01_Kidd_Actual_Covered_Audit.md | ASCP: Blood Banking > Blood Group Systems > Kidd
"""
    (corpus / "BB" / "BB_01" / "BB_01-Blood-Products_MC_AN.md").write_text(core_md, encoding="utf-8")

    subset_md = """# A1_EE-A1 | Question Slot 001 - BB_01-Blood-Products (AN)
> **Assessment**: `A1_EE-A1`
> **Slot Position**: `Q001` (Discipline: `BB`)
> **Topic**: `BB_01` (BB_01-Blood-Products)
> **Cognitive Tier**: Bloom's Taxonomy Level: Analyze

---

**Variant 1 (Candidate Question)**
**Question Type:** Multiple Choice (`MC`)
**Bloom's Taxonomy Level:** Analyze
**Assessment Objective:** Identify CPDA-1 storage limit.
**Topic:** CPDA-1 Expiration
**Question Text:** What is the   shelf life of CPDA-1 RBCs?

**Options:**
D) 50 days
B) 35 days
A) 21 days
C) 42 days

**Feedback:**
A) Incorrect: ACD/CPD limit.
B) Correct: CPDA-1 preserves RBCs for 35 days.
C) Incorrect: Additive solution limit.
D) Incorrect: Exceeds standard shelf life.

**Hint:** Adenine extends storage to 35 days.
**Difficulty Level:** 2
**Difficulty Rational:** Recall of regulatory shelf life.
**Source:** BB_01-C-05_Expiration_Actual_Covered_Audit.md | ASCP: Blood Banking > Blood Products > Expiration
"""
    (corpus / "A1_EE-A1" / "BB" / "md" / "Q001_BB_01-Blood-Products_AN_Set.md").write_text(
        subset_md, encoding="utf-8"
    )

    res = parse_all_markdown(corpus, mappings)
    assert res.stats["warnings_count"] == 0
    assert res.stats["unique_questions"] == 2
    assert res.stats["duplicates_merged"] == 1

    rec1 = next(r for r in res.records if "CPDA-1" in r.question_text)
    expected_hash = compute_content_hash(
        "What is the shelf life of CPDA-1 RBCs?",
        ["21 days", "35 days", "42 days", "50 days"],
    )
    assert rec1.id == f"q_{expected_hash[:12]}"
    assert rec1.display_id == "BB_01-AN-0001"
    assert json.loads(rec1.subset_tags_json) == ["Core_Pool", "A1_EE-A1"]
    opts1 = json.loads(rec1.options_json)
    assert [o["label"] for o in opts1 if o["weight"] == 100] == ["B"]

    rec2 = next(r for r in res.records if "complement" in r.question_text)
    assert rec2.question_type == "MC"
    opts2 = json.loads(rec2.options_json)
    assert [o["label"] for o in opts2 if o["weight"] == 100] == ["B"]
    assert res.subset_memberships["A1_EE-A1"] == [rec1.id]


@requires_corpus
def test_full_corpus_parse_zero_crashes() -> None:
    mappings = load_guideline_mappings(MAPPINGS_DIR)
    res = parse_all_markdown(DEFAULT_INPUT_DIR, mappings)

    assert res.stats["files_scanned"] >= 1000
    assert res.stats["unique_questions"] > 100000
    assert res.stats["duplicates_merged"] == 0
    assert res.stats["warnings_count"] == 0

    seen_ids = set()
    seen_norm_keys = set()
    for rec in res.records:
        assert rec.id.startswith("q_") and len(rec.id) == 14
        assert rec.id not in seen_ids
        seen_ids.add(rec.id)
        opts = json.loads(rec.options_json)
        norm_key = compute_content_hash(rec.question_text, [o["text"] for o in opts])
        assert norm_key not in seen_norm_keys
        seen_norm_keys.add(norm_key)

    disciplines_seen = {rec.discipline_code for rec in res.records}
    topics_seen = {rec.topic_code for rec in res.records}
    guidelines_seen = {g for rec in res.records for g in json.loads(rec.guidelines_json)}
    assert {"CG", "CYM", "QLS"}.issubset(disciplines_seen)
    assert {"IM_03", "IM_04", "IM_05", "IM_06"}.issubset(topics_seen)
    assert {"CG", "SCYM", "QLS"}.issubset(guidelines_seen)


@requires_corpus
def test_build_shards_sample_and_int8_recall(tmp_path: Path) -> None:
    out_dir = tmp_path / "sample_data"
    manifest = run_etl(
        input_dir=DEFAULT_INPUT_DIR,
        mappings_dir=MAPPINGS_DIR,
        output_dir=out_dir,
        topics_filter={"BB_01", "CH_01"},
        batch_size=256,
        similarity_threshold=0.90,
    )

    assert [s["shardId"] for s in manifest["shards"]] == ["BB_01", "CH_01"]
    assert manifest["totalQuestions"] > 1500
    assert manifest["questionsWithSiblings"] > 0

    required_cols = {
        "id",
        "display_id",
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
        "difficulty",
        "difficulty_rationale",
        "question_type",
        "objective",
        "question_text",
        "options_json",
        "hint",
        "similar_ids_json",
        "source_files_json",
    }

    all_ids: set[str] = set()
    rows_by_id: dict[str, dict] = {}
    vec_map: dict[str, np.ndarray] = {}

    for shard_meta in manifest["shards"]:
        pq_path = out_dir / shard_meta["parquet"]["path"]
        vec_path = out_dir / shard_meta["vectors"]["path"]
        vec_gz_path = out_dir / shard_meta["vectorsGzip"]["path"]
        ids_path = out_dir / shard_meta["ids"]["path"]

        assert sha256_file(pq_path) == (shard_meta["parquet"]["bytes"], shard_meta["parquet"]["sha256"])
        assert sha256_file(vec_path) == (shard_meta["vectors"]["bytes"], shard_meta["vectors"]["sha256"])
        assert sha256_file(vec_gz_path) == (shard_meta["vectorsGzip"]["bytes"], shard_meta["vectorsGzip"]["sha256"])
        assert sha256_file(ids_path) == (shard_meta["ids"]["bytes"], shard_meta["ids"]["sha256"])

        import gzip
        assert gzip.decompress(vec_gz_path.read_bytes()) == vec_path.read_bytes()

        table = pq.read_table(pq_path)
        assert required_cols.issubset(set(table.column_names))
        rows = table.to_pylist()
        assert len(rows) == shard_meta["questionCount"]

        # Verify Parquet rows are sorted by (bloom_level, difficulty, leaf_topic, id)
        sort_keys = [(r["bloom_level"], r["difficulty"], r["leaf_topic"], r["id"]) for r in rows]
        assert sort_keys == sorted(sort_keys)

        shard_ids = json.loads(ids_path.read_text(encoding="utf-8"))
        assert shard_ids == [r["id"] for r in rows]

        int8_mat = np.frombuffer(vec_path.read_bytes(), dtype=np.int8).reshape(len(rows), EMBEDDING_DIM)
        for row, qvec in zip(rows, int8_mat, strict=True):
            all_ids.add(row["id"])
            rows_by_id[row["id"]] = row
            vec_map[row["id"]] = qvec.astype(np.float32) / 127.0

    # Verify centroids binary
    centroids_path = out_dir / manifest["centroids"]["path"]
    assert sha256_file(centroids_path) == (manifest["centroids"]["bytes"], manifest["centroids"]["sha256"])
    centroids = np.frombuffer(centroids_path.read_bytes(), dtype=np.float32).reshape(2, EMBEDDING_DIM)
    centroid_norms = np.linalg.norm(centroids, axis=1)
    assert np.allclose(centroid_norms, 1.0, atol=1e-4)

    # Verify prebuilt_quizzes.json is an empty catalog by default
    prebuilt = json.loads((out_dir / "prebuilt_quizzes.json").read_text(encoding="utf-8"))
    assert prebuilt == []
    assert manifest["prebuiltCatalog"]["count"] == 0

    # Verify similar_ids reference valid UIDs with cosine > 0.90 (using dequantized vectors ~0.90 tolerance)
    checked_siblings = 0
    for r in rows_by_id.values():
        sims = json.loads(r["similar_ids_json"])
        if sims:
            v_self = vec_map[r["id"]]
            for sib in sims:
                assert sib in all_ids and sib != r["id"]
                cos = float(np.dot(v_self, vec_map[sib]))
                assert cos > 0.88
            checked_siblings += 1
            if checked_siblings >= 25:
                break
    assert checked_siblings > 0

    # Measure int8 top-10 recall vs float32 across 100 sampled queries on BB_01
    bb_rows = pq.read_table(out_dir / "topics" / "BB_01.parquet").to_pylist()
    bb_int8 = (
        np.frombuffer((out_dir / "vectors" / "BB_01.vec.bin").read_bytes(), dtype=np.int8)
        .reshape(len(bb_rows), EMBEDDING_DIM)
        .astype(np.float32)
        / 127.0
    )

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = SentenceTransformer(EMBEDDING_MODEL_ID, device=device)

    doc_texts = []
    for r in bb_rows:
        opts = json.loads(r["options_json"])
        ans = next((o["text"] for o in opts if o["weight"] == 100), "")
        doc_texts.append(f"{r['ascp_path']} | Objective: {r['objective']} | Question: {r['question_text']} | Answer: {ans}")

    bb_f32 = model.encode(doc_texts, batch_size=256, normalize_embeddings=True, convert_to_numpy=True).astype(np.float32)

    rng = np.random.default_rng(42)
    sample_idx = rng.choice(len(bb_rows), size=min(100, len(bb_rows)), replace=False)
    queries = [
        f"Represent this sentence for searching relevant passages: {bb_rows[i]['question_text']}"
        for i in sample_idx
    ]
    q_vecs = model.encode(queries, batch_size=64, normalize_embeddings=True, convert_to_numpy=True).astype(np.float32)

    recalls: list[float] = []
    for q_vec in q_vecs:
        scores_f32 = bb_f32 @ q_vec
        scores_i8 = bb_int8 @ q_vec
        top10_f32 = set(np.argsort(-scores_f32)[:10].tolist())
        top10_i8 = set(np.argsort(-scores_i8)[:10].tolist())
        recalls.append(len(top10_f32 & top10_i8) / 10.0)

    mean_recall = float(np.mean(recalls))
    print(f"[TEST] Measured int8 top-10 recall vs float32 over 100 queries: {mean_recall:.4f}")
    assert mean_recall >= 0.95


def test_local_server_range_cors_and_throttle(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _install_dummy_embedder(monkeypatch)
    mappings_dir, corpus_dir = _create_synthetic_mappings_and_corpus(tmp_path)
    data_dir = tmp_path / "sample_data"
    run_etl(
        input_dir=corpus_dir,
        mappings_dir=mappings_dir,
        output_dir=data_dir,
        topics_filter={"BB_01"},
        batch_size=32,
        cache_dir=None,
    )

    assert verify_local_data_server(data_dir)

    server = create_data_server(data_dir, host="127.0.0.1", port=0, throttle_mbps=20.0, quiet=True)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base_url = f"http://127.0.0.1:{port}"

    try:
        # Test 206 partial content on vectors file
        vec_file = data_dir / "vectors" / "BB_01.vec.bin"
        expected = vec_file.read_bytes()
        req = urllib.request.Request(
            f"{base_url}/vectors/BB_01.vec.bin",
            headers={"Range": "bytes=100-599"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            assert resp.status == 206
            assert resp.headers.get("Access-Control-Allow-Origin") == "*"
            assert resp.headers.get("Content-Range") == f"bytes 100-599/{len(expected)}"
            assert resp.read() == expected[100:600]

        # Test 416 on out-of-bounds range
        bad_req = urllib.request.Request(
            f"{base_url}/vectors/BB_01.vec.bin",
            headers={"Range": f"bytes={len(expected) + 100}-"},
        )
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(bad_req, timeout=10)
        assert exc_info.value.code == 416

        # Test throttled full download preserves exact byte integrity
        with urllib.request.urlopen(f"{base_url}/vectors/BB_01.vec.bin", timeout=15) as resp:
            assert resp.status == 200
            assert resp.read() == expected
    finally:
        server.shutdown()
        server.server_close()


def test_validate_prebuilt_issue_submission(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from pipeline.validate_prebuilt import (
        PrebuiltValidationError,
        apply_prebuilt_entry_to_data_dir,
        extract_json_payload_from_markdown,
        load_question_index_from_data_dir,
        validate_prebuilt_submission,
    )

    _install_dummy_embedder(monkeypatch)
    mappings_dir, corpus_dir = _create_synthetic_mappings_and_corpus(tmp_path)
    data_dir = tmp_path / "prebuilt_data"
    run_etl(
        input_dir=corpus_dir,
        mappings_dir=mappings_dir,
        output_dir=data_dir,
        topics_filter={"BB_01"},
        batch_size=32,
        cache_dir=None,
    )

    index = load_question_index_from_data_dir(data_dir)
    sample_uids = list(index.keys())[:4]

    issue_md = f"""
### Community Pre-Built Quiz Submission (CC0 1.0)

- **Title:** Donor Deferral Essentials
- **Author / Institution:** Prof. Smith (Augusta University)

```json
{{
  "title": "Donor Deferral Essentials",
  "description": "4 high-yield BB_01 items.",
  "author": "Prof. Smith",
  "institution": "Augusta University",
  "tags": ["donor", "bb01"],
  "questionIds": {json.dumps(sample_uids)},
  "license": "CC0-1.0"
}}
```
"""
    payload = extract_json_payload_from_markdown(issue_md)
    entry = validate_prebuilt_submission(payload, index, quiz_id="community_issue_55")
    assert entry["id"] == "community_issue_55"
    assert entry["questionCount"] == 4
    assert entry["disciplineCounts"] == {"BB": 4}

    apply_prebuilt_entry_to_data_dir(data_dir, entry)
    updated_manifest = json.loads((data_dir / "manifest.json").read_text(encoding="utf-8"))
    updated_prebuilt = json.loads((data_dir / "prebuilt_quizzes.json").read_text(encoding="utf-8"))
    assert any(item["id"] == "community_issue_55" for item in updated_prebuilt)
    assert updated_manifest["prebuiltCatalog"]["count"] == len(updated_prebuilt)

    with pytest.raises(PrebuiltValidationError, match="Unknown question UID"):
        validate_prebuilt_submission(
            {"title": "Bad Quiz", "questionIds": ["q_doesnotexist00"], "license": "CC0-1.0"},
            index,
        )

    with pytest.raises(PrebuiltValidationError, match="CC0-1.0"):
        validate_prebuilt_submission(
            {"title": "Proprietary Quiz", "questionIds": sample_uids, "license": "MIT"},
            index,
        )


def test_publish_data_to_orphan_branch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import shutil
    import subprocess
    import sys

    from local import ROOT_DIR, publish_data_to_orphan_branch

    git_exe = shutil.which("git")
    assert git_exe is not None, "git must be installed on PATH for publish tests"

    _install_dummy_embedder(monkeypatch)
    mappings_dir, corpus_dir = _create_synthetic_mappings_and_corpus(tmp_path)
    data_dir = tmp_path / "publish_data"
    run_etl(
        input_dir=corpus_dir,
        mappings_dir=mappings_dir,
        output_dir=data_dir,
        topics_filter={"BB_01"},
        batch_size=32,
        cache_dir=None,
    )

    bare_repo = tmp_path / "data_remote.git"
    subprocess.run([git_exe, "init", "--bare", str(bare_repo)], check=True)

    # First publish + second publish must replace history with a single orphan commit
    publish_data_to_orphan_branch(
        data_dir,
        repo_url=str(bare_repo),
        branch="gh-pages",
        commit_message="Initial publish",
    )
    publish_data_to_orphan_branch(
        data_dir,
        repo_url=str(bare_repo),
        branch="gh-pages",
        commit_message="Second publish",
    )

    count_res = subprocess.run(
        [git_exe, "--git-dir", str(bare_repo), "rev-list", "--count", "gh-pages"],
        capture_output=True,
        text=True,
        check=True,
    )
    assert count_res.stdout.strip() == "1"

    clone_dir = tmp_path / "cloned_gh_pages"
    subprocess.run(
        [git_exe, "clone", "--branch", "gh-pages", str(bare_repo), str(clone_dir)],
        check=True,
    )
    assert (clone_dir / ".nojekyll").is_file()
    for rel in (
        "manifest.json",
        "prebuilt_quizzes.json",
        "topics/BB_01.parquet",
        "vectors/BB_01.vec.bin",
    ):
        assert (clone_dir / rel).read_bytes() == (data_dir / rel).read_bytes()

    # Flag-injection & path-validation guards in pipeline.publish
    with pytest.raises(ValueError, match="Invalid publish repository URL"):
        publish_data_to_orphan_branch(data_dir, repo_url="--upload-pack=evil", verify=False)
    with pytest.raises(ValueError, match="Invalid publish branch name"):
        publish_data_to_orphan_branch(data_dir, repo_url=str(bare_repo), branch="-evil", verify=False)
    with pytest.raises(ValueError, match="Invalid CNAME value"):
        publish_data_to_orphan_branch(data_dir, repo_url=str(bare_repo), cname="-evil.com", verify=False)

    # CLI guardrail: --sample + --publish without --allow-sample-publish exits with code 2 before ETL
    guard_res = subprocess.run(
        [
            sys.executable,
            "local.py",
            "--sample",
            "--publish",
            "--publish-repo",
            str(bare_repo),
            "--data-dir",
            str(tmp_path / "unused_sample_out"),
        ],
        cwd=str(ROOT_DIR),
        capture_output=True,
        text=True,
    )
    assert guard_res.returncode == 2
    assert "--allow-sample-publish" in guard_res.stderr
    assert not (tmp_path / "unused_sample_out").exists()


def test_guideline_tags_parsed_and_mb_excludes_generalist(tmp_path: Path) -> None:
    mappings_dir, _ = _create_synthetic_mappings_and_corpus(tmp_path)
    mappings = load_guideline_mappings(mappings_dir)

    # BB_01-A-01 should have MLT, MLS, BB, SBB
    bb01 = mappings.by_code["BB_01-A-01"]
    assert bb01.guidelines == ["MLT", "MLS", "BB", "SBB"]

    # BB_06-A-01 (Lab Ops under BB) should exclude MLT and MLS
    bb06 = mappings.by_code["BB_06-A-01"]
    assert "MLT" not in bb06.guidelines
    assert "MLS" not in bb06.guidelines
    assert bb06.guidelines == ["BB", "SBB"]

    # LO_01-E-00 (Basic Management Principles) is MLS only
    lo_mgmt = mappings.by_code["LO_01-E-00"]
    assert lo_mgmt.guidelines == ["MLS"]

    # MB must never include MLT or MLS even if a synthetic mapping file lists them
    mb_dir = tmp_path / "mb_only"
    mb_dir.mkdir()
    synthetic_mb = mb_dir / "MB_guideline_mapping.md"
    synthetic_mb.write_text(
        "# Molecular Biology (MB)\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `MB_01-A-01_Sugars` | **Molecular Science** > **Nucleic Acid Chemistry** > **Sugars** | MLT, MLS, MB, SMB | ok |\n"
        "| `MB_04-F-01-a_Budgets` | **Laboratory Operations** > **Laboratory Administration** > **Budgets** | SMB | ok |\n",
        encoding="utf-8",
    )
    syn_mappings = load_guideline_mappings(mb_dir)
    assert syn_mappings.by_code["MB_01-A-01"].guidelines == ["MB", "SMB"]
    assert syn_mappings.by_code["MB_04-F-01-a"].guidelines == ["SMB"]


def test_refresh_guidelines_updates_parquet_and_manifest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from pipeline.build_shards import refresh_guidelines_in_output_dir

    _install_dummy_embedder(monkeypatch)
    mappings_dir, corpus_dir = _create_synthetic_mappings_and_corpus(tmp_path)
    out_dir = tmp_path / "sample_refresh"
    run_etl(
        input_dir=corpus_dir,
        mappings_dir=mappings_dir,
        output_dir=out_dir,
        topics_filter={"LO_01"},
        batch_size=32,
        extra_input_files=[],
        cache_dir=None,
    )
    manifest = refresh_guidelines_in_output_dir(out_dir, mappings_dir)
    assert "MLS" in manifest["guidelines"]
    assert "MLT" in manifest["guidelines"]

    lo_shard = next(s for s in manifest["shards"] if s["topicCode"] == "LO_01")
    assert lo_shard["guidelineHistogram"]["MLS"] > lo_shard["guidelineHistogram"]["MLT"]
    assert "MLS" in lo_shard["guidelineStats"]
    assert lo_shard["guidelineStats"]["MLS"]["questionCount"] == lo_shard["guidelineHistogram"]["MLS"]

    table = pq.read_table(out_dir / lo_shard["parquet"]["path"])
    assert "guidelines_json" in table.column_names
    sample_gs = [json.loads(v) for v in table.column("guidelines_json").to_pylist()]
    assert all(isinstance(g, list) and len(g) > 0 for g in sample_gs)

    # Path traversal in manifest.json shard path must be rejected by _safe_resolve_under
    manifest["shards"][0]["parquet"]["path"] = "../../outside.parquet"
    (out_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(ValueError, match="Unsafe path"):
        refresh_guidelines_in_output_dir(out_dir, mappings_dir)


def test_incremental_embedding_cache_hit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import pipeline.build_shards as bs

    cache_dir = tmp_path / "embed_cache"
    texts = [
        "Blood Banking > Donors | Objective: Deferral | Question: Donor deferral? | Answer: Yes",
        "Chemistry > Electrolytes | Objective: Sodium | Question: Normal Na? | Answer: 140",
    ]
    encode_calls = 0

    class DummyModel:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        def encode(self, batch: list[str], **_kwargs: object) -> np.ndarray:
            nonlocal encode_calls
            encode_calls += 1
            rng = np.random.default_rng(123)
            vecs = rng.normal(size=(len(batch), bs.EMBEDDING_DIM)).astype(np.float32)
            vecs /= np.linalg.norm(vecs, axis=1, keepdims=True)
            return vecs

    monkeypatch.setattr(bs, "SentenceTransformer", DummyModel)

    first = bs._encode_texts_cached(
        embed_texts=texts,
        model_id=bs.EMBEDDING_MODEL_ID,
        device="cpu",
        batch_size=32,
        cache_dir=cache_dir,
    )
    assert encode_calls == 1
    assert first.shape == (2, bs.EMBEDDING_DIM)

    # Second call with identical texts must hit disk cache and skip model.encode completely
    second = bs._encode_texts_cached(
        embed_texts=texts,
        model_id=bs.EMBEDDING_MODEL_ID,
        device="cpu",
        batch_size=32,
        cache_dir=cache_dir,
    )
    assert encode_calls == 1
    assert np.allclose(first, second, atol=1e-7)


def test_synthetic_parse_local_etag_and_question_index_validation(tmp_path: Path) -> None:
    from pipeline.validate_prebuilt import load_question_index_from_data_dir

    mappings_dir = tmp_path / "mappings"
    mappings_dir.mkdir()
    (mappings_dir / "BB_guideline_mapping.md").write_text(
        "# Blood Banking (BB)\n\n"
        "* **MLS:** 17–22%\n"
        "* **MLT:** 15–20%\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `BB_01-A-01_Donors` | **Blood Products** > **Donors** > **Donor Selection** | MLT, MLS | ok |\n",
        encoding="utf-8",
    )
    mappings = load_guideline_mappings(mappings_dir)

    corpus_dir = tmp_path / "corpus" / "BB"
    corpus_dir.mkdir(parents=True)
    (corpus_dir / "BB_01_AP.md").write_text(
        "> **Topic**: `BB_01` Blood Products\n"
        "> **Cognitive Level**: Apply\n\n"
        "**Question 1**\n"
        "**Question Type:** `MC`\n"
        "**Assessment Objective:** Donor deferral criteria.\n"
        "**Question Text:** Which donor temperature requires temporary deferral?\n"
        "**Options:**\n"
        "A) 37.0 C\n"
        "B) 38.0 C\n"
        "**Feedback:**\n"
        "A) Incorrect.\n"
        "B) Correct! Above 37.5 C.\n"
        "**Difficulty Level:** 4\n"
        "**Source:** BB_01-A-01_Donors.md\n",
        encoding="utf-8",
    )

    parse_res = parse_all_markdown(corpus_dir.parent, mappings)
    assert len(parse_res.records) == 1
    rec = parse_res.records[0]
    assert rec.correct_answer_text == "38.0 C"
    assert rec.option_texts == ("37.0 C", "38.0 C")
    assert rec.guidelines == ("MLT", "MLS")
    assert rec.subset_tags == ("Core_Pool",)

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    q_index_file = data_dir / "question_index.json"
    q_index_file.write_text(
        json.dumps({rec.id: [rec.discipline_code, rec.bloom_level, rec.difficulty]}),
        encoding="utf-8",
    )
    loaded_idx = load_question_index_from_data_dir(data_dir)
    assert loaded_idx[rec.id] == {
        "discipline_code": "BB",
        "bloom_level": "AP",
        "difficulty": 4,
    }

    server = create_data_server(data_dir, host="127.0.0.1", port=0, quiet=True)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{port}/question_index.json"
        with urllib.request.urlopen(url, timeout=5) as resp:
            assert resp.status == 200
            etag = resp.headers.get("ETag")
            assert etag

        req_304 = urllib.request.Request(url, headers={"If-None-Match": etag})
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(req_304, timeout=5)
        assert exc_info.value.code == 304
    finally:
        server.shutdown()
        server.server_close()


def test_parse_mappings_edge_cases_and_validate_prebuilt_pool_backed(tmp_path: Path) -> None:
    from pipeline.parse_mappings import extract_taxonomic_code
    from pipeline.validate_prebuilt import PrebuiltValidationError, validate_prebuilt_submission

    assert extract_taxonomic_code("---") == ""
    assert extract_taxonomic_code("N/A") == ""
    assert extract_taxonomic_code("BB_01-A-01_Donors") == "BB_01-A-01"

    mappings_dir = tmp_path / "mappings"
    mappings_dir.mkdir()
    (mappings_dir / "CG_guideline_mapping.md").write_text(
        "# Cytogenetics (CG)\n\n"
        "* **CG:** Single specialty (100%)\n\n"
        "| Input Folder Name | Official ASCP BOC Guideline Mapping | Guideline | Status |\n"
        "| :--- | :--- | :--- | :--- |\n"
        "| `CG_01-A-01_Prep` | **Specimen Prep** > **Culture** | CG | ok |\n",
        encoding="utf-8",
    )
    mappings = load_guideline_mappings(mappings_dir)
    assert mappings.disciplines["CG"].weights["Specialist"].min_pct == 100.0
    assert mappings.disciplines["CG"].weights["Specialist"].max_pct == 100.0

    pool_entry = validate_prebuilt_submission(
        {
            "title": "Pool-Backed Exam",
            "questionIds": [],
            "customPoints": {"q_1": 2},
            "structure": {
                "items": [
                    {
                        "type": "group",
                        "id": "grp_1",
                        "pickCount": 5,
                        "questionIds": [],
                        "poolQuery": {"disciplineCode": "BB"},
                    }
                ]
            },
            "license": "CC0-1.0",
        },
        {"q_1": {"discipline_code": "BB", "bloom_level": "AP", "difficulty": 4}},
    )
    assert pool_entry["structure"]["items"][0]["type"] == "group"
    assert pool_entry["customPoints"] == {"q_1": 2.0}

    with pytest.raises(PrebuiltValidationError, match="Local remixed question ID"):
        validate_prebuilt_submission(
            {"title": "Has Remix", "questionIds": ["remix_abc123"], "license": "CC0-1.0"},
            {},
        )


def test_format_validation_report_md_sanitizes_markdown_and_mentions() -> None:
    from pipeline.validate_prebuilt import format_validation_report_md

    report = format_validation_report_md(
        {
            "id": "quiz_1`evil",
            "title": "Bad [link](https://evil.test) @org/team <script>alert(1)</script>\nNewline",
            "author": "Prof `@admin`",
            "institution": "<b>AU</b>",
            "license": "CC0-1.0",
            "questionCount": 2,
            "disciplineCounts": {"BB": 2},
            "bloomCounts": {"AP": 2},
            "avgDifficulty": 5.0,
            "estimatedMinutes": 4,
        }
    )
    assert "<!-- prebuilt-validation-bot -->" in report
    assert "<script>" not in report
    assert "&lt;script&gt;" in report
    assert "\\[link\\]" in report
    assert "@\u200borg/team" in report
    assert "@\u200badmin" in report
    assert "<b>" not in report
    assert "&lt;b&gt;AU&lt;/b&gt;" in report


def test_validate_prebuilt_security_hardening(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib
    import json
    import re
    import numpy as np
    from pipeline import build_shards
    from pipeline.validate_prebuilt import (
        PrebuiltValidationError,
        load_question_index_from_data_dir,
        validate_prebuilt_submission,
    )

    q_index = {"q_1": {"discipline_code": "BB", "bloom_level": "AP", "difficulty": 4}}

    # 1. Path traversal in manifest.json shard paths
    trav_dir = tmp_path / "trav"
    trav_dir.mkdir()
    (trav_dir / "manifest.json").write_text(
        json.dumps({"shards": [{"parquet": {"path": "../../outside.parquet"}}]}),
        encoding="utf-8",
    )
    with pytest.raises(PrebuiltValidationError, match="Unsafe shard path"):
        load_question_index_from_data_dir(trav_dir)

    # 2. Tampered question_index.json SHA-256 mismatch
    tamper_dir = tmp_path / "tamper"
    tamper_dir.mkdir()
    good_qi = json.dumps({"q_1": ["BB", "AP", 4]}).encode("utf-8")
    (tamper_dir / "question_index.json").write_bytes(good_qi + b" ")
    (tamper_dir / "manifest.json").write_text(
        json.dumps({"questionIndex": {"path": "question_index.json", "sha256": hashlib.sha256(good_qi).hexdigest()}}),
        encoding="utf-8",
    )
    with pytest.raises(PrebuiltValidationError, match="SHA-256 mismatch"):
        load_question_index_from_data_dir(tamper_dir)

    # 3. Remixed or unknown QID nested inside structure.items
    with pytest.raises(PrebuiltValidationError, match="remixed question ID"):
        validate_prebuilt_submission(
            {
                "title": "Nested Remix",
                "questionIds": ["q_1"],
                "structure": {
                    "items": [
                        {"type": "group", "id": "g1", "pickCount": 1, "questionIds": ["remix_hidden"]},
                    ]
                },
            },
            q_index,
        )

    # 4. Invalid poolQuery disciplineCode / topicCodes
    with pytest.raises(PrebuiltValidationError, match="disciplineCode"):
        validate_prebuilt_submission(
            {
                "title": "Bad Pool Disc",
                "questionIds": [],
                "structure": {
                    "items": [
                        {
                            "type": "group",
                            "id": "g1",
                            "pickCount": 1,
                            "questionIds": [],
                            "poolQuery": {"disciplineCode": "EVIL"},
                        }
                    ]
                },
            },
            q_index,
        )
    with pytest.raises(PrebuiltValidationError, match="topicCode"):
        validate_prebuilt_submission(
            {
                "title": "Bad Pool Topic",
                "questionIds": [],
                "structure": {
                    "items": [
                        {
                            "type": "group",
                            "id": "g1",
                            "pickCount": 1,
                            "questionIds": [],
                            "poolQuery": {"disciplineCode": "BB", "topicCodes": ["EVIL_99"]},
                        }
                    ]
                },
            },
            q_index,
        )

    # 5. Invalid customPoints values and unknown UID keys
    for bad_cp in [
        {"q_1": -1},
        {"q_1": 0},
        {"q_1": 5000},
        {"q_1": True},
        {"q_1": float("nan")},
        {"unknown_uid": 2.0},
    ]:
        with pytest.raises(PrebuiltValidationError):
            validate_prebuilt_submission(
                {"title": "Bad Points", "questionIds": ["q_1"], "customPoints": bad_cp},
                q_index,
            )

    # 6. Pinned EMBEDDING_MODEL_REVISION is passed to SentenceTransformer
    assert re.fullmatch(r"[0-9a-f]{40}", build_shards.EMBEDDING_MODEL_REVISION)
    seen_revisions: list[str | None] = []

    class RecordingModel:
        def __init__(self, _model_id: str, device: str = "cpu", revision: str | None = None):
            seen_revisions.append(revision)

        def encode(self, texts: list[str], **_kwargs):
            return np.ones((len(texts), build_shards.EMBEDDING_DIM), dtype=np.float32)

    monkeypatch.setattr(build_shards, "SentenceTransformer", RecordingModel)
    build_shards._encode_texts_cached(
        ["BB | Objective: Obj | Question: Stem? | Answer: A"],
        model_id=build_shards.EMBEDDING_MODEL_ID,
        device="cpu",
        batch_size=8,
        cache_dir=tmp_path / "emb_cache",
    )
    assert seen_revisions == [build_shards.EMBEDDING_MODEL_REVISION]


def test_second_pass_etl_and_prebuilt_hardening() -> None:
    from pipeline.parse_md import _OPTION_LINE_RE, _normalize_qtype
    from pipeline.validate_prebuilt import (
        MAX_SUBMISSION_BODY_LEN,
        PrebuiltValidationError,
        extract_json_payload_from_markdown,
        validate_prebuilt_submission,
    )

    q_index = {
        "q_1": {"discipline_code": "BB", "bloom_level": "AP", "difficulty": 4},
        "q_2": {"discipline_code": "BB", "bloom_level": "AN", "difficulty": 6},
    }

    # Oversized markdown body rejected
    with pytest.raises(PrebuiltValidationError):
        extract_json_payload_from_markdown("x" * (MAX_SUBMISSION_BODY_LEN + 1))

    # Leading non-JSON brace falls through to fenced JSON block
    payload = extract_json_payload_from_markdown(
        '{not json}\n\n```json\n{"title": "Valid", "questionIds": ["q_1"]}\n```'
    )
    assert payload["title"] == "Valid"

    # Reserved prebuilt_ prefix rejected on untrusted id
    with pytest.raises(PrebuiltValidationError):
        validate_prebuilt_submission(
            {"id": "prebuilt_core", "title": "Spoof", "questionIds": ["q_1"]},
            q_index,
        )

    # topicCode must match disciplineCode in poolQuery
    with pytest.raises(PrebuiltValidationError):
        validate_prebuilt_submission(
            {
                "title": "Mismatch Pool",
                "questionIds": [],
                "structure": {
                    "items": [
                        {
                            "type": "group",
                            "id": "g1",
                            "pickCount": 1,
                            "questionIds": [],
                            "poolQuery": {"disciplineCode": "BB", "topicCodes": ["CH_01"]},
                        }
                    ]
                },
            },
            q_index,
        )

    # pickCount > len(questionIds) rejected for non-pool groups
    with pytest.raises(PrebuiltValidationError):
        validate_prebuilt_submission(
            {
                "title": "Overpick Group",
                "questionIds": ["q_1"],
                "structure": {
                    "items": [
                        {
                            "type": "group",
                            "id": "g1",
                            "pickCount": 3,
                            "questionIds": ["q_1"],
                        }
                    ]
                },
            },
            q_index,
        )

    # parse_md hardening: option letters up to H, restricted qtype codes
    assert _OPTION_LINE_RE.match("G) Option seven") is not None
    assert _OPTION_LINE_RE.match("H) Option eight") is not None
    assert _normalize_qtype("`ESSAY`") == "MC"
    assert _normalize_qtype("`MS`") == "MS"
    assert _normalize_qtype("`TF`") == "TF"


def test_validate_prebuilt_runs_without_pydantic(tmp_path: Path) -> None:
    import subprocess
    import sys

    from local import ROOT_DIR

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    (data_dir / "question_index.json").write_text(
        json.dumps({"q_abc123456789": ["BB", "AP", 4]}),
        encoding="utf-8",
    )
    issue_file = tmp_path / "issue.md"
    issue_file.write_text(
        '```json\n{"title": "Stdlib Only Check", "questionIds": ["q_abc123456789"], "license": "CC0-1.0"}\n```',
        encoding="utf-8",
    )
    report_file = tmp_path / "report.md"

    probe = """
import importlib.abc
import sys

class _BlockThirdParty(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path, target=None):
        top = fullname.split(".", 1)[0]
        if top in {"pydantic", "pyarrow", "torch", "numpy", "sentence_transformers"}:
            raise ModuleNotFoundError(f"Blocked third-party import: {fullname}")
        return None

sys.meta_path.insert(0, _BlockThirdParty())
from pipeline import validate_prebuilt
sys.argv = [
    "pipeline.validate_prebuilt",
    "--data-dir", sys.argv[1],
    "--issue-body-file", sys.argv[2],
    "--quiz-id", "community_issue_999",
    "--report-md", sys.argv[3],
]
raise SystemExit(validate_prebuilt.main())
"""
    res = subprocess.run(
        [sys.executable, "-c", probe, str(data_dir), str(issue_file), str(report_file)],
        cwd=str(ROOT_DIR),
        capture_output=True,
        text=True,
    )
    assert res.returncode == 0, res.stderr + res.stdout
    assert "Pre-Built Quiz Validation Passed" in report_file.read_text(encoding="utf-8")


def test_validate_prebuilt_strips_control_chars_and_validates_quiz_id() -> None:
    from pipeline.validate_prebuilt import PrebuiltValidationError, validate_prebuilt_submission

    q_index = {"q_1": {"discipline_code": "BB", "bloom_level": "AP", "difficulty": 4}}
    entry = validate_prebuilt_submission(
        {
            "title": "Clean\x00 Quiz",
            "questionIds": ["q_1"],
            "structure": {
                "items": [
                    {
                        "type": "section",
                        "id": "sec_\x071",
                        "title": "Section\x1f One",
                        "description": "Desc\x00ription",
                        "items": [
                            {
                                "type": "group",
                                "id": "grp_\x081",
                                "title": "Group\x0b Title",
                                "pickCount": 1,
                                "questionIds": ["q_1"],
                            }
                        ],
                    }
                ]
            },
            "license": "CC0-1.0",
        },
        q_index,
        quiz_id="community_issue_12",
    )
    sec = entry["structure"]["items"][0]
    grp = sec["items"][0]
    assert sec["id"] == "sec_1"
    assert sec["title"] == "Section One"
    assert sec["description"] == "Description"
    assert grp["id"] == "grp_1"
    assert grp["title"] == "Group Title"

    with pytest.raises(PrebuiltValidationError, match="non-empty string"):
        validate_prebuilt_submission(
            {"title": "\x00\x01 \x1f", "questionIds": ["q_1"], "license": "CC0-1.0"},
            q_index,
        )
    with pytest.raises(PrebuiltValidationError, match="Invalid quiz_id"):
        validate_prebuilt_submission(
            {"title": "Bad Quiz ID", "questionIds": ["q_1"], "license": "CC0-1.0"},
            q_index,
            quiz_id="../evil",
        )
    with pytest.raises(PrebuiltValidationError, match="Invalid quiz_id"):
        validate_prebuilt_submission(
            {"title": "Reserved Quiz ID", "questionIds": ["q_1"], "license": "CC0-1.0"},
            q_index,
            quiz_id="prebuilt_spoof",
        )


def test_run_etl_warns_and_prunes_stale_prebuilt_uids(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_dummy_embedder(monkeypatch)
    mappings_dir, corpus_dir = _create_synthetic_mappings_and_corpus(tmp_path)
    out_dir = tmp_path / "rebuild_out"
    first_manifest = run_etl(
        input_dir=corpus_dir,
        mappings_dir=mappings_dir,
        output_dir=out_dir,
        cache_dir=None,
    )
    assert first_manifest["totalQuestions"] > 0

    valid_uid = next(iter(json.loads((out_dir / "question_index.json").read_text(encoding="utf-8")).keys()))
    (out_dir / "prebuilt_quizzes.json").write_text(
        json.dumps(
            [
                {
                    "id": "community_mixed",
                    "title": "Mixed",
                    "questionIds": [valid_uid, "q_stale000000"],
                    "questionCount": 2,
                },
                {
                    "id": "community_all_stale",
                    "title": "All Stale",
                    "questionIds": ["q_stale000000"],
                    "questionCount": 1,
                },
            ]
        ),
        encoding="utf-8",
    )

    with pytest.warns(UserWarning) as recorded_warnings:
        run_etl(
            input_dir=corpus_dir,
            mappings_dir=mappings_dir,
            output_dir=out_dir,
            cache_dir=None,
        )

    warning_msgs = [str(w.message) for w in recorded_warnings]
    assert any("stale UID" in m for m in warning_msgs)
    assert any("Dropping Pre-Built quiz 'community_all_stale'" in m for m in warning_msgs)

    rebuilt_pb = json.loads((out_dir / "prebuilt_quizzes.json").read_text(encoding="utf-8"))
    assert len(rebuilt_pb) == 1
    assert rebuilt_pb[0]["id"] == "community_mixed"
    assert rebuilt_pb[0]["questionIds"] == [valid_uid]
    assert rebuilt_pb[0]["questionCount"] == 1


def test_sendfile_reraises_broken_pipe_before_fallback(tmp_path: Path) -> None:
    import io
    from pipeline.publish import RangeCORSRequestHandler

    sample = tmp_path / "sample.bin"
    sample.write_bytes(b"hello world")

    class BrokenSocket:
        def sendfile(self, *_args: object, **_kwargs: object) -> int:
            raise BrokenPipeError("client disconnected")

    handler = RangeCORSRequestHandler.__new__(RangeCORSRequestHandler)
    handler.directory = str(tmp_path)
    handler.path = "/sample.bin"
    handler.headers = {}
    handler.throttle_mbps = None
    handler.quiet = True
    handler.request = BrokenSocket()
    handler.wfile = io.BytesIO()
    handler.close_connection = False
    handler.send_response = lambda *_a, **_kw: None  # type: ignore[method-assign]
    handler.send_header = lambda *_a, **_kw: None  # type: ignore[method-assign]
    handler.end_headers = lambda *_a, **_kw: None  # type: ignore[method-assign]

    handler._serve_request(send_body=True)
    # Must exit directly via BrokenPipeError without falling back to buffered wfile.write
    assert handler.wfile.getvalue() == b""






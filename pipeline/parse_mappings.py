"""Parse ASCP BOC guideline mapping Markdown files (*_guideline_mapping.md)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

DISCIPLINE_NAMES: dict[str, str] = {
    "BB": "Blood Banking",
    "CH": "Chemistry",
    "HE": "Hematology",
    "IM": "Immunology",
    "LO": "Laboratory Operations",
    "MB": "Molecular Biology",
    "MI": "Microbiology",
    "UA": "Urinalysis",
    "BF": "Body Fluids",
    "CG": "Cytogenetics",
    "CYM": "Cytometry",
    "QLS": "Laboratory Safety",
}

DISCIPLINE_ALIASES: dict[str, str] = {}

UABF_SPLIT_PREFIXES: tuple[tuple[str, str, str], ...] = (
    ("UABF_01", "UA_01", "UA"),
    ("UABF_02", "BF_02", "BF"),
)

UABF_SPLIT_WEIGHTS: dict[str, tuple[float, float, str]] = {
    "UA": (2.0, 5.0, "2–5%"),
    "BF": (3.0, 5.0, "3–5%"),
}


def normalize_taxonomic_code(tax_code: str) -> str:
    """Split legacy UABF_01/UABF_02 taxonomic prefixes into UA_01/BF_02."""
    for old_prefix, new_prefix, _ in UABF_SPLIT_PREFIXES:
        if tax_code.startswith(old_prefix):
            return new_prefix + tax_code[len(old_prefix) :]
    return tax_code


class BlueprintWeight(BaseModel):
    """Exam weighting metadata for a certification track (MLT, MLS, Specialist)."""

    track: str
    raw_label: str
    raw_value: str
    min_pct: float | None = None
    max_pct: float | None = None


class MappingEntry(BaseModel):
    """Single row from a *_guideline_mapping.md table."""

    input_folder: str
    taxonomic_code: str
    discipline_code: str
    discipline_name: str
    level2_name: str
    ascp_subtopic: str
    leaf_topic: str
    segments: list[str]
    ascp_path: str
    guidelines: list[str] = Field(default_factory=list)


class DisciplineInfo(BaseModel):
    """Discipline metadata and ASCP BOC exam weightings."""

    discipline_code: str
    discipline_name: str
    weights: dict[str, BlueprintWeight] = Field(default_factory=dict)
    total_mapped_topics: int = 0


class GuidelineMappings(BaseModel):
    """Complete mapping index across all 12 MLS/specialist disciplines."""

    disciplines: dict[str, DisciplineInfo] = Field(default_factory=dict)
    by_folder: dict[str, MappingEntry] = Field(default_factory=dict)
    by_code: dict[str, MappingEntry] = Field(default_factory=dict)
    entries: list[MappingEntry] = Field(default_factory=list)
    resolution_cache: dict[
        tuple[str, str, str, str],
        tuple[str, str, str, str, tuple[str, ...]],
    ] = Field(default_factory=dict, exclude=True, repr=False)


_H1_RE = re.compile(r"^#\s+(.+?)\s*\(([A-Z]+)\)")
_BULLET_RE = re.compile(r"^\*\s+\*\*([^*:]+):\*\*\s*(.+)$")
_PCT_RANGE_RE = re.compile(r"(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?%")
_CODE_PREFIX_RE = re.compile(r"^([A-Z]+_\d{2}(?:-[A-Za-z0-9]+)*?)(?:-__|_|$)")
_AUDIT_SUFFIX_RE = re.compile(r"_(?:Raw_Discussion|Actual_Covered)(?:_Audit)?\.md$")
_MD_SUFFIX_RE = re.compile(r"\.md$")


def extract_taxonomic_code(slug_or_filename: str) -> str:
    """Extract canonical taxonomic code (e.g., BB_01-A-01 or UA_01-A-00-a) from a slug or filename."""
    cleaned = slug_or_filename.strip().strip("`")
    cleaned = _AUDIT_SUFFIX_RE.sub("", cleaned)
    cleaned = _MD_SUFFIX_RE.sub("", cleaned)
    match = _CODE_PREFIX_RE.match(cleaned)
    raw_code = match.group(1) if match else cleaned
    if raw_code.lower() == "n/a" or not any(ch.isalnum() for ch in raw_code):
        return ""
    return normalize_taxonomic_code(raw_code)


def _parse_weight_bullet(key: str, val: str) -> BlueprintWeight | None:
    key_clean = key.strip()
    if key_clean.startswith("["):
        return None
    val_clean = val.strip()
    paren_match = re.search(r"\(([^)]+)\)\s*$", val_clean)
    raw_value = paren_match.group(1).strip() if paren_match else val_clean
    raw_label = val_clean[: paren_match.start()].strip() if paren_match else val_clean

    min_pct: float | None = None
    max_pct: float | None = None
    pct_match = _PCT_RANGE_RE.search(raw_value)
    if pct_match:
        min_pct = float(pct_match.group(1))
        max_pct = float(pct_match.group(2)) if pct_match.group(2) is not None else min_pct

    return BlueprintWeight(
        track=key_clean,
        raw_label=f"{key_clean}: {raw_label}".strip(),
        raw_value=raw_value,
        min_pct=min_pct,
        max_pct=max_pct,
    )


def _strip_md_bold(text: str) -> str:
    return text.replace("**", "").replace("`", "").strip()


def _parse_guideline_tags(raw_col: str, entry_disc_code: str) -> list[str]:
    """Parse comma-separated Guideline column tags, excluding MLT/MLS from MB."""
    cleaned = _strip_md_bold(raw_col)
    if not cleaned or cleaned.lower() == "guideline" or cleaned.startswith(":---"):
        return []
    seen: set[str] = set()
    tags: list[str] = []
    for part in cleaned.split(","):
        tag = part.strip()
        if not tag:
            continue
        if entry_disc_code == "MB" and tag in ("MLT", "MLS"):
            continue
        if tag not in seen:
            seen.add(tag)
            tags.append(tag)
    return tags


def load_guideline_mappings(mappings_dir: Path) -> GuidelineMappings:
    """Load and index all *_guideline_mapping.md files in mappings_dir."""
    result = GuidelineMappings()
    files = sorted(mappings_dir.glob("*_guideline_mapping.md"))
    if not files:
        raise FileNotFoundError(f"No *_guideline_mapping.md files found in {mappings_dir}")

    for path in files:
        text = path.read_text(encoding="utf-8", errors="replace")
        lines = text.splitlines()

        disc_code = path.name.split("_", 1)[0].upper()
        disc_name = DISCIPLINE_NAMES.get(disc_code, disc_code)
        weights: dict[str, BlueprintWeight] = {}

        for line in lines:
            h1 = _H1_RE.match(line.strip())
            if h1:
                disc_code = h1.group(2).strip().upper()
                disc_name = DISCIPLINE_NAMES.get(
                    disc_code,
                    re.sub(r"^\s*Clinical\s+", "", h1.group(1).strip(), flags=re.IGNORECASE),
                )
                continue

            bullet = _BULLET_RE.match(line.strip())
            if bullet:
                parsed_w = _parse_weight_bullet(bullet.group(1), bullet.group(2))
                if parsed_w is not None:
                    slot = parsed_w.track if parsed_w.track in ("MLT", "MLS") else "Specialist"
                    weights[slot] = parsed_w
                continue

            if line.startswith("| `"):
                cols = [c.strip() for c in line.strip("|").split("|")]
                if len(cols) < 2:
                    continue
                input_folder = cols[0].strip("`").strip()
                raw_mapping = cols[1]
                segments = [_strip_md_bold(seg) for seg in raw_mapping.split(">") if _strip_md_bold(seg)]
                if not segments:
                    continue

                tax_code = extract_taxonomic_code(input_folder)
                entry_disc_code = disc_code
                entry_disc_name = disc_name
                if disc_code == "UABF":
                    entry_disc_code = tax_code.split("_", 1)[0]
                    entry_disc_name = DISCIPLINE_NAMES.get(entry_disc_code, entry_disc_code)

                seg0_clean = re.sub(r"^\s*Clinical\s+", "", segments[0], flags=re.IGNORECASE).strip()
                path_segments = (
                    segments[1:]
                    if seg0_clean.lower() == entry_disc_name.lower()
                    else segments
                )
                if not path_segments:
                    path_segments = segments
                level2_name = path_segments[0]
                ascp_subtopic = (
                    path_segments[1] if len(path_segments) >= 3 else path_segments[0]
                )
                leaf_topic = path_segments[-1]
                ascp_path = " > ".join([entry_disc_name, *path_segments])
                guidelines = _parse_guideline_tags(cols[2], entry_disc_code) if len(cols) >= 3 else []

                entry = MappingEntry(
                    input_folder=input_folder,
                    taxonomic_code=tax_code,
                    discipline_code=entry_disc_code,
                    discipline_name=entry_disc_name,
                    level2_name=level2_name,
                    ascp_subtopic=ascp_subtopic,
                    leaf_topic=leaf_topic,
                    segments=segments,
                    ascp_path=ascp_path,
                    guidelines=guidelines,
                )
                result.entries.append(entry)
                result.by_folder[input_folder] = entry
                if tax_code:
                    result.by_code[tax_code] = entry

        if disc_code == "UABF":
            for split_code, (min_pct, max_pct, raw_value) in UABF_SPLIT_WEIGHTS.items():
                mapped_for_split = sum(1 for e in result.entries if e.discipline_code == split_code)
                split_weights = {
                    k: w.model_copy(
                        update={
                            "raw_value": raw_value,
                            "min_pct": min_pct,
                            "max_pct": max_pct,
                        }
                    )
                    for k, w in weights.items()
                }
                result.disciplines[split_code] = DisciplineInfo(
                    discipline_code=split_code,
                    discipline_name=DISCIPLINE_NAMES[split_code],
                    weights=split_weights,
                    total_mapped_topics=mapped_for_split,
                )
        else:
            mapped_for_disc = sum(1 for e in result.entries if e.discipline_code == disc_code)
            result.disciplines[disc_code] = DisciplineInfo(
                discipline_code=disc_code,
                discipline_name=disc_name,
                weights=weights,
                total_mapped_topics=mapped_for_disc,
            )

    return result


_SHORT_CODE_RE = re.compile(r"^([A-Z]+_\d{2}-[A-Za-z0-9]+-\d{2}(?:-[a-z])?)")

_EXTRA_CODE_ALIASES: dict[str, str] = {
    "BF_02-A-00-g": "BF_02-A-00-f",
    "BF_02-B-00-h": "BF_02-B-00-g",
}


def _lookup_mapping_entry(
    mappings: GuidelineMappings,
    source_line: str,
    fallback_leaf: str,
) -> tuple[list[str], str, MappingEntry | None]:
    """Resolve (src_parts, tax_code, MappingEntry | None) from Source metadata."""
    src_parts = [p.strip() for p in source_line.split("|")]
    src_file = src_parts[0] if src_parts else ""
    cleaned_slug = _AUDIT_SUFFIX_RE.sub("", src_file)
    cleaned_slug = _MD_SUFFIX_RE.sub("", cleaned_slug)
    tax_code = extract_taxonomic_code(cleaned_slug)

    entry = mappings.by_folder.get(cleaned_slug) or mappings.by_code.get(tax_code)
    if entry is None and tax_code:
        short_m = _SHORT_CODE_RE.match(tax_code)
        if short_m:
            short_code = short_m.group(1)
            entry = mappings.by_code.get(short_code) or mappings.by_code.get(
                _EXTRA_CODE_ALIASES.get(short_code, "")
            )
    if entry is None and not tax_code:
        if "UABF_02-A-00-f" in fallback_leaf:
            entry = mappings.by_code.get("BF_02-A-00-f")
        elif fallback_leaf == "Quantitative Urinalysis":
            entry = mappings.by_code.get("UA_01-A-00-b")
    return src_parts, tax_code, entry


def resolve_ascp_metadata_with_guidelines(
    mappings: GuidelineMappings,
    source_line: str,
    discipline_code: str,
    fallback_topic_name: str,
    fallback_leaf: str,
) -> tuple[str, str, str, str, list[str]]:
    """Resolve (taxonomic_code, ascp_subtopic, leaf_topic, ascp_path, guidelines) from Source metadata."""
    cache_key = (source_line, discipline_code, fallback_topic_name, fallback_leaf)
    cached = mappings.resolution_cache.get(cache_key)
    if cached is not None:
        return cached[0], cached[1], cached[2], cached[3], list(cached[4])

    src_parts, tax_code, entry = _lookup_mapping_entry(mappings, source_line, fallback_leaf)
    if entry is not None:
        resolved = (
            entry.taxonomic_code,
            entry.ascp_subtopic,
            entry.leaf_topic,
            entry.ascp_path,
            tuple(entry.guidelines),
        )
        mappings.resolution_cache[cache_key] = resolved
        return resolved[0], resolved[1], resolved[2], resolved[3], list(resolved[4])

    # Fallback: parse ASCP string from Source line if present
    disc_name = DISCIPLINE_NAMES.get(discipline_code, discipline_code)
    ascp_str = ""
    for part in src_parts[1:]:
        if part.upper().startswith("ASCP:"):
            ascp_str = part.split(":", 1)[1].strip()
            break
    if ascp_str:
        segs = [s.strip() for s in ascp_str.split(">") if s.strip()]
        if segs and segs[0].lower() == disc_name.lower():
            segs = segs[1:]
        subtopic = segs[1] if len(segs) >= 3 else (segs[0] if segs else fallback_topic_name)
        leaf = segs[-1] if segs else fallback_leaf
        full_path = " > ".join([disc_name, *segs]) if segs else f"{disc_name} > {fallback_topic_name} > {leaf}"
        resolved = (tax_code, subtopic, leaf, full_path, ())
        mappings.resolution_cache[cache_key] = resolved
        return tax_code, subtopic, leaf, full_path, []

    leaf = fallback_leaf or fallback_topic_name
    resolved = (tax_code, fallback_topic_name, leaf, f"{disc_name} > {fallback_topic_name} > {leaf}", ())
    mappings.resolution_cache[cache_key] = resolved
    return resolved[0], resolved[1], resolved[2], resolved[3], []


def resolve_ascp_metadata(
    mappings: GuidelineMappings,
    source_line: str,
    discipline_code: str,
    fallback_topic_name: str,
    fallback_leaf: str,
) -> tuple[str, str, str, str]:
    """Resolve (taxonomic_code, ascp_subtopic, leaf_topic, ascp_path) from Source metadata and mappings."""
    tax_code, subtopic, leaf, full_path, _ = resolve_ascp_metadata_with_guidelines(
        mappings=mappings,
        source_line=source_line,
        discipline_code=discipline_code,
        fallback_topic_name=fallback_topic_name,
        fallback_leaf=fallback_leaf,
    )
    return tax_code, subtopic, leaf, full_path


def build_ascp_tree(mappings: GuidelineMappings) -> dict[str, Any]:
    """Build nested 4-level ASCP hierarchy dictionary for manifest.json."""
    tree: dict[str, Any] = {}
    for disc_code, disc_info in sorted(mappings.disciplines.items()):
        weights_json = {
            k: {
                "track": w.track,
                "rawLabel": w.raw_label,
                "rawValue": w.raw_value,
                "minPct": w.min_pct,
                "maxPct": w.max_pct,
            }
            for k, w in disc_info.weights.items()
        }
        tree[disc_code] = {
            "disciplineCode": disc_code,
            "disciplineName": disc_info.discipline_name,
            "blueprintWeights": weights_json,
            "totalMappedTopics": disc_info.total_mapped_topics,
            "level2Topics": {},
            "level2TopicsByGuideline": {},
        }

    for entry in mappings.entries:
        disc_node = tree.get(entry.discipline_code)
        if not disc_node:
            continue
        l2 = disc_node["level2Topics"].setdefault(entry.level2_name, {})
        sub = l2.setdefault(entry.ascp_subtopic, [])
        if entry.leaf_topic not in sub:
            sub.append(entry.leaf_topic)
        for guideline_code in entry.guidelines:
            g_l2 = disc_node["level2TopicsByGuideline"].setdefault(guideline_code, {})
            g_sub_map = g_l2.setdefault(entry.level2_name, {})
            g_sub = g_sub_map.setdefault(entry.ascp_subtopic, [])
            if entry.leaf_topic not in g_sub:
                g_sub.append(entry.leaf_topic)

    return tree

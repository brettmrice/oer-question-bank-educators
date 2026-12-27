# Developer & Architecture Guide

Technical documentation for the **Laboratory Science OER Question Bank**—a zero-cost, 100% static Open Educational Resource web application, offline Python ETL pipeline, and optional GitHub-backed collaboration layer, licensed under **CC0 1.0 Universal**

> Looking for the educator-friendly overview and quickstart? See the main [README.md](../README.md)

## Architecture Overview

```mermaid
flowchart LR
    subgraph ETL["Offline Python ETL (pipeline/)"]
        MD["Source Markdown Pools\n& Guideline Mappings"] --> PARSE["Parse & Deduplicate\n(q_<12-char sha256>)"]
        PARSE --> EMBED["Embed with\nBAAI/bge-small-en-v1.5"]
        EMBED --> SHARDS["Build Shards & Indexes"]
    end

    subgraph CDN["Static Data Host (data-educators.mlsascp.prof)"]
        PARQUET["topics/*.parquet\n(48 topics / 51 shards, ZSTD)"]
        VEC["vectors/*.vec.bin(.gz)\n(int8 quantized)"]
        META["manifest.json\nprebuilt_quizzes.json\nquestion_index.json\nvocabulary.json\ntopic_centroids.bin"]
    end

    subgraph SPA["Dual-Mode Static Browser SPA (src/ & src/learner/)"]
        DUCK["DuckDB-WASM\n(Cache API + registerFileBuffer,\nHTTP 206 Range fallback)"]
        SEM["Semantic Web Worker\n(@huggingface/transformers)\n+ Hybrid BM25/Vector Ranker"]
        DEXIE["Dexie.js (IndexedDB)\nGuest & Signed-In Workspaces"]
        EXPORT["Client-Side Exporters\nD2L, QTI, Aiken, DOCX, Printable\n+ D2L/Canvas Gradebooks"]
        ADAPT["Adaptive Exam Engine\n& Learner Course Portal"]
    end

    subgraph GH["Optional GitHub & Cloudflare Services"]
        RELAY["Cloudflare Worker\nOAuth Token Relay\n(Educator + Learner)"]
        LAPI["Cloudflare Worker + D1\nLearner API\n(Sync, Courses, Benchmarks)"]
        ISSUES["GitHub Issues\n(Errata, Variants & Pre-Built Quizzes)"]
        GISCUS["Giscus Discussions\n(Mapped by Question UID)"]
    end

    SHARDS --> PARQUET
    SHARDS --> VEC
    SHARDS --> META

    PARQUET -->|"Cache API + SHA-256 / HTTP 206"| DUCK
    META --> DUCK
    VEC --> SEM
    DUCK --> DEXIE
    SEM --> DEXIE
    DEXIE --> EXPORT
    DUCK --> ADAPT

    SPA <-->|"POST /oauth/exchange"| RELAY
    SPA <-->|"REST API"| LAPI
    SPA --> ISSUES
    SPA <--> GISCUS
```

### Key Architectural Principles

- **Dual-Mode Static SPA:** Builds two targets from one codebase—the Educator App (`https://educators.mlsascp.prof`) and the Learner Practice & Course Portal (`https://learners.mlsascp.prof`, built with `--mode learner`). All question querying, filtering, vector ranking, adaptive exam logic, quiz building, and file exports run directly in the browser
- **Content-Addressed Identity:** The ETL pipeline parses guideline mappings (`*_guideline_mapping.md`) and Markdown assessment pools across 12 disciplines (48 topics / 51 shards), deduplicating strictly by normalized stem + sorted options into immutable UIDs (`q_<12-char sha256>`)
- **Cached Partial Content Sharding:** ZSTD-compressed Parquet shards (`topics/*.parquet`) are fetched and stored in the browser Cache API with SHA-256 verification and loaded into DuckDB-WASM via `registerFileBuffer` (with HTTP `206 Partial Content` Range query support)
- **Consent-Gated Hybrid Search:** Semantic embeddings (`BAAI/bge-small-en-v1.5`) are precomputed offline, quantized to `int8` (`vectors/*.vec.bin` and gzipped `vectors/*.vec.bin.gz`), accompanied by `topic_centroids.bin`, `vocabulary.json`, `question_index.json`, and top-5 nearest neighbors (`similar_ids`). In the browser, semantic search runs in a dedicated Web Worker (`src/workers/semantic.worker.ts`) using `@huggingface/transformers`, fused with BM25 keyword scoring (`src/lib/hybridRanker.ts`)
- **Workspace Isolation:** Dexie.js (`src/lib/db.ts`) isolates local guest work from signed-in GitHub workspaces in IndexedDB. `LocalImportModal` (`src/lib/localImport.ts`) lets users selectively import their local guest data (quizzes, bookmarks, remixes, search history, and adaptive attempts) after signing in
- **Client-Side Exports:** Generated entirely in the browser using `docx`, `jszip`, and dedicated formatters under `src/lib/exporters/` (D2L CSV and course package, QTI, Aiken, Word `.docx`, and printable exams/answer keys)

## Tech Stack & Repository Layout

| Path | Responsibility |
| --- | --- |
| `src/` | React 19, TypeScript, Vite 6, Tailwind CSS v4 Educator SPA |
| `src/learner/` | Learner Practice & Course Portal views (`--mode learner`) |
| `src/components/` | UI views, filter sidebar, quiz builder, adaptive exam, student practice, courses dashboard, modals, and Giscus comments |
| `src/config/` | Runtime configuration helpers (`appMode.ts`, `dataSource.ts`, `github.ts`, `allowedEducatorDomains.ts` with unified `*.edu` + 466 NAACLS domains) |
| `src/lib/` | DuckDB-WASM client, Dexie.js DB, hybrid search ranker, adaptive engine, quiz analytics, GitHub auth/API, Learner API client, local guest-to-account import |
| `src/lib/exporters/` | Client-side generators: `exportAiken.ts`, `exportD2L.ts`, `exportD2LPackage.ts`, `exportDocx.ts`, `exportPrintable.ts`, `exportQTI.ts`, `gradebookExporters.ts` |
| `src/workers/semantic.worker.ts` | Web Worker for client-side embedding inference and cosine similarity search |
| `pipeline/` | Offline Python 3.11+ ETL (`constants.py`, `parse_mappings.py`, `parse_md.py`, `build_shards.py`, `publish.py`, `validate_prebuilt.py`, `export_telemetry.py`) and `pytest` suite |
| `local.py` | Local ETL runner, HTTP `206 Partial Content` + CORS static server (with optional `--throttle-mbps`), and Vite dev launcher |
| `workers/github-oauth-relay/` | Optional stateless Cloudflare Worker (`$0/month` free tier) for exchanging GitHub OAuth authorization codes (Educator & Learner apps) |
| `workers/learner-api/` | Optional Cloudflare Worker + D1 (SQLite) backend for cross-device learner sync, courses, assignments, roster/gradebooks, and anonymous benchmarks |
| `.github/workflows/` | GitHub Actions for Educator & Learner SPA deployments, landing & impact dashboards, daily telemetry/impact archiving, pipeline tests, data shard publishing, and pre-built quiz Issue validation |
| `landing/` | Standalone zero-dependency static portal landing page for `mlsascp.prof` routing visitors to the Learner and Educator apps |
| `impact/` | Standalone zero-dependency public impact dashboard for `impact.mlsascp.prof` |
| `public/` | Static favicon assets |

## Local Development

### Frontend-Only Setup (Using Hosted Data)

Prerequisites: Node.js 20+ (LTS) and npm

```bash
npm ci
```

Create `.env.local` in the repository root so Vite points to the hosted data shards instead of `http://localhost:8000` (the default when `import.meta.env.DEV` is true in `src/config/dataSource.ts`):

```env
VITE_DATA_BASE_URL=https://data-educators.mlsascp.prof
```

Common scripts from `package.json`:

```bash
npm run dev            # Start Educator Vite dev server at http://localhost:5173
npm run build          # Type-check (tsc -b) and build Educator production bundle to dist/
npm run preview        # Serve Educator dist/ locally for verification
npm run dev:learner    # Start Learner Vite dev server (--mode learner)
npm run build:learner  # Build Learner production bundle (--mode learner)
npm run preview:learner # Serve Learner dist/ locally for verification
```

### Full ETL & Local Data Harness (`local.py`)

The Python ETL pipeline lives in `pipeline/` and declares its dependencies in `pipeline/pyproject.toml` (`torch`, `pyarrow`, `sentence-transformers`, `numpy`, `pydantic`, plus `pytest` under the `dev` extra). Python `>=3.11` is required

#### Setting up the Python environment

Using `uv` (recommended):

```bash
cd pipeline
uv venv
uv pip install -e ".[dev]"
cd ..
```

Or with standard `python -m venv`:

```bash
python -m venv pipeline/.venv
pipeline/.venv/Scripts/python.exe -m pip install -e "pipeline[dev]"   # Windows
# pipeline/.venv/bin/python -m pip install -e "pipeline[dev]"         # macOS / Linux
```

> **Note on source corpus:** The curated Markdown question pools and guideline mappings are stored outside this repository. Set `MLS_OER_INPUT_DIR` or pass `--input-dir <path>` to `local.py` (or `pipeline.build_shards`) when building shards on a machine without the default sibling corpus directory

#### Running `local.py`

Replace `pipeline/.venv/Scripts/python.exe` with `pipeline/.venv/bin/python` on macOS/Linux

```bash
# Fast 2-topic sample build (BB_01 and CH_01) + automated HTTP 206 Range / CORS / SHA-256 checks
pipeline/.venv/Scripts/python.exe local.py --sample --check --input-dir /path/to/source_corpus

# Serve ./local_data/ over HTTP 206 + CORS and launch the Vite dev server
pipeline/.venv/Scripts/python.exe local.py

# Simulate a slower connection while testing shard streaming
pipeline/.venv/Scripts/python.exe local.py --throttle-mbps 5

# Run the full ETL across all topics and serve data only (without Vite)
pipeline/.venv/Scripts/python.exe local.py --full --data-only --input-dir /path/to/source_corpus
```

## Testing & Verification

### Frontend (Vitest + Testing Library + jsdom)

Frontend tests use Vitest, React Testing Library, `jsdom`, and `fake-indexeddb`:

```bash
npm run test        # Single CI-style run (vitest run)
npm run test:watch  # Interactive watch mode
```

### ETL Pipeline (pytest)

```bash
# Windows
pipeline/.venv/Scripts/python.exe -m pytest pipeline/tests/test_etl.py -v

# macOS / Linux
PYTHONPATH=. pipeline/.venv/bin/python -m pytest pipeline/tests/test_etl.py -v
```

## Environment Variables & Optional GitHub Services

All runtime configuration is supplied via `VITE_*` variables (see [.env.example](../.env.example)):

| Variable | Purpose | Default / Notes |
| --- | --- | --- |
| `VITE_APP_MODE` | Selects `'educator'` or `'learner'` build mode | `'educator'` (overridden to `'learner'` in `.env.learner`) |
| `VITE_DATA_BASE_URL` | Base URL serving `manifest.json`, `topics/*.parquet`, `vectors/*.vec.bin(.gz)`, `vocabulary.json`, `question_index.json`, and `prebuilt_quizzes.json` | Dev: `http://localhost:8000`; Prod fallback: `./data`; CI default: `https://data-educators.mlsascp.prof` |
| `VITE_GITHUB_REPO` | Target `owner/name` repository for OAuth, Issues, Errata, and Giscus discussions | Defaults to `brettmrice/mls-oer-question-bank` |
| `VITE_GITHUB_CLIENT_ID` | GitHub OAuth App Client ID (Educator SPA) | Optional; enables GitHub sign-in when paired with `VITE_OAUTH_RELAY_URL` |
| `VITE_LEARNER_GITHUB_CLIENT_ID` | GitHub OAuth App Client ID (Learner SPA) | Optional; falls back to `VITE_GITHUB_CLIENT_ID` when unset |
| `VITE_OAUTH_RELAY_URL` | Deployed URL of the stateless Cloudflare Worker OAuth token relay | Optional; see below |
| `VITE_LEARNER_API_URL` | Deployed URL of the Cloudflare Worker + D1 Learner API (`workers/learner-api/`) | Optional; enables attempt sync, courses, assignments, and benchmarks |
| `VITE_LEARNER_APP_URL` | Base URL of the Learner portal for course invite links | Defaults to `https://learners.mlsascp.prof` |
| `VITE_GISCUS_REPO_ID` | GitHub Discussions repository ID for Giscus | Optional |
| `VITE_GISCUS_CATEGORY` | GitHub Discussions category name | `Question Discussions` |
| `VITE_GISCUS_CATEGORY_ID` | GitHub Discussions category ID | Optional |
| `VITE_EDUCATOR_EMAIL_ALLOWLIST` | Comma-separated additional verified GitHub emails and/or domains permitted to contribute | Merged with `*.edu` and 466 NAACLS domains (`src/config/allowedEducatorDomains.ts`) |

### Optional GitHub OAuth Relay (Cloudflare Worker)

Because a static SPA cannot safely store a GitHub OAuth App `client_secret`, sign-in uses a stateless Cloudflare Worker that only forwards `POST /oauth/exchange` to GitHub's token endpoint and stores zero user data

See [workers/github-oauth-relay/README.md](../workers/github-oauth-relay/README.md) for deployment instructions with `wrangler`, setting `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` secrets, and configuring `ALLOWED_ORIGINS` in `workers/github-oauth-relay/wrangler.jsonc`.

### Recommended Edge HTTP Security Headers

When serving the Educator or Learner SPAs behind Cloudflare (Transform Rules / Response Header Modification), set:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY`
- `Content-Security-Policy: frame-ancestors 'none'`

Static hosts that honor `_headers` receive these headers from [public/_headers](../public/_headers).

## CI/CD Workflows

| Workflow | Trigger | Behavior |
| --- | --- | --- |
| [`.github/workflows/deploy-educators.yml`](../.github/workflows/deploy-educators.yml) | Push to `main`, `pull_request` (build/test only), or manual `workflow_dispatch` | Installs Node 22 deps (`npm ci`), runs `npm run lint` and `npm run test`, builds Educator `dist/` with repository `VITE_*` variables, and deploys to GitHub Pages |
| [`.github/workflows/deploy-learners.yml`](../.github/workflows/deploy-learners.yml) | Push to `main`, `pull_request` (build/test only, ignoring Educator-only workflows, `landing/`, `impact/`, & docs), or manual `workflow_dispatch` | Installs Node 22 deps (`npm ci`), runs `npm run lint` and `npm run test`, builds Learner `dist/` (`--mode learner`) with `LEARNERS_CNAME` (default `learners.mlsascp.prof`), and deploys to `LEARNERS_DEPLOY_REPO` |
| [`.github/workflows/deploy-landing.yml`](../.github/workflows/deploy-landing.yml) | Push or `pull_request` to `main` touching `landing/**`, shared `public/` favicon/`_headers`, or the workflow; or manual `workflow_dispatch` | Stages `dist-landing/` with `landing/*` plus `favicon.svg`, `favicon-400x400.png`, `_headers`, `CNAME` (`LANDING_CNAME`, default `mlsascp.prof`), and `.nojekyll`, verifies links, and publishes to `LANDING_DEPLOY_REPO` (`gh-pages`) when `LANDING_DEPLOY_REPO` and `LANDING_DEPLOY_TOKEN` are set |
| [`.github/workflows/deploy-impact.yml`](../.github/workflows/deploy-impact.yml) | Push or `pull_request` to `main` touching `impact/**`, shared `public/` favicon/`_headers`, or the workflow; or manual `workflow_dispatch` | Stages `dist-impact/` with `impact/*` plus favicons, `_headers`, `CNAME` (`IMPACT_CNAME`, default `impact.mlsascp.prof`), CSP `connect-src` / `IMPACT_DATA_BASE_URL` / `IMPACT_ARCHIVE_REPO` substitutions, and publishes to `IMPACT_DEPLOY_REPO` (`gh-pages`) |
| [`.github/workflows/archive-impact-stats.yml`](../.github/workflows/archive-impact-stats.yml) | Daily schedule (`15 6 * * *`) or manual `workflow_dispatch` | Fetches `history.json` over HTTPS from `IMPACT_DATA_BASE_URL`, builds daily JSON & CSV snapshots, and commits them to `IMPACT_ARCHIVE_REPO` |
| [`.github/workflows/export-telemetry.yml`](../.github/workflows/export-telemetry.yml) | Daily schedule (`0 6 * * *`) or manual `workflow_dispatch` | Installs `pyarrow==26.0.1`, streams anonymized events via `pipeline/export_telemetry.py`, and force-pushes a clean orphan `latest/` snapshot to `TELEMETRY_DATASET_REPO` |
| [`.github/workflows/test-pipeline.yml`](../.github/workflows/test-pipeline.yml) | Push or `pull_request` touching `pipeline/**`, `local.py`, or the workflow; or manual `workflow_dispatch` | Installs pinned CPU `torch`, `pipeline/requirements-ci.txt`, and `--no-deps -e "./pipeline"` via `uv`, and runs `pytest pipeline/tests/ -v` |
| [`.github/workflows/publish-data.yml`](../.github/workflows/publish-data.yml) | Manual `workflow_dispatch` (optional `topics` filter and `source_dir` input) | Installs pinned CPU `torch`, `pipeline/requirements-ci.txt`, and `--no-deps --no-build-isolation -e "./pipeline"` via `uv`, runs `pytest pipeline/tests/ -v`, builds 48-topic / 51-shard Parquet & vector shards if `source_dir` is present, validates via `local.py --skip-etl --check`, writes `.nojekyll` and `CNAME`, and publishes to an orphan `gh-pages` branch when `DATA_REPO_SLUG` is configured |
| [`.github/workflows/validate-prebuilt.yml`](../.github/workflows/validate-prebuilt.yml) | GitHub Issues labeled `prebuilt-quiz` (`opened`, `edited`, `labeled`) | Fetches compact `question_index.json` (falling back to Parquet shards if unavailable) and runs `pipeline/validate_prebuilt.py` to validate community pre-built quiz submissions |

## License

This project is dedicated to the public domain under **CC0 1.0 Universal**. See [LICENSE](../LICENSE)

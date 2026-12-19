# Developer & Architecture Guide

Technical documentation for the **Laboratory Science OER Question Bank**—a zero-cost, 100% static Open Educational Resource web application, offline Python ETL pipeline, and optional GitHub-backed collaboration layer, licensed under **CC0 1.0 Universal**.

> Looking for the educator-friendly overview and quickstart? See the main [README.md](../README.md).

## Architecture Overview

```mermaid
flowchart LR
    subgraph ETL["Offline Python ETL (pipeline/)"]
        MD["Source Markdown Pools\n& Guideline Mappings"] --> PARSE["Parse & Deduplicate\n(q_<12-char sha256>)"]
        PARSE --> EMBED["Embed with\nBAAI/bge-small-en-v1.5"]
        EMBED --> SHARDS["Build Shards & Indexes"]
    end

    subgraph CDN["Static Data Host (data-educators.mlsascp.prof)"]
        PARQUET["topics/*.parquet\n(ZSTD compressed)"]
        VEC["vectors/*.vec.bin\n(int8 quantized)"]
        META["manifest.json\nprebuilt_quizzes.json\nquestion_index.json\ntopic_centroids.bin"]
    end

    subgraph SPA["Static Browser SPA (src/)"]
        DUCK["DuckDB-WASM\n(HTTP 206 Range queries)"]
        SEM["Semantic Web Worker\n(@huggingface/transformers)\n+ Hybrid BM25/Vector Ranker"]
        DEXIE["Dexie.js (IndexedDB)\nGuest & Signed-In Workspaces"]
        EXPORT["Client-Side Exporters\nD2L, QTI, Aiken, DOCX, Printable"]
        ADAPT["Adaptive Exam Engine\n& Student Self-Practice"]
    end

    subgraph GH["Optional GitHub Collaboration"]
        RELAY["Cloudflare Worker\nOAuth Token Relay"]
        ISSUES["GitHub Issues\n(Errata & Pre-Built Quizzes)"]
        GISCUS["Giscus Discussions\n(Mapped by Question UID)"]
    end

    SHARDS --> PARQUET
    SHARDS --> VEC
    SHARDS --> META

    PARQUET -->|"HTTP 206 + CORS"| DUCK
    META --> DUCK
    VEC --> SEM
    DUCK --> DEXIE
    SEM --> DEXIE
    DEXIE --> EXPORT
    DUCK --> ADAPT

    SPA <-->|"POST /oauth/exchange"| RELAY
    SPA --> ISSUES
    SPA <--> GISCUS
```

### Key Architectural Principles

- **Static & Zero-Backend:** All question querying, filtering, vector ranking, adaptive exam logic, quiz building, and file exports run directly in the browser.
- **Content-Addressed Identity:** The ETL pipeline parses guideline mappings (`*_guideline_mapping.md`) and Markdown assessment pools, deduplicating strictly by normalized stem + sorted options into immutable UIDs (`q_<12-char sha256>`).
- **Partial Content Sharding:** ZSTD-compressed Parquet shards (`topics/*.parquet`) are queried on demand via DuckDB-WASM over HTTP `206 Partial Content` byte-range requests with CORS.
- **Consent-Gated Hybrid Search:** Semantic embeddings (`BAAI/bge-small-en-v1.5`) are precomputed offline, quantized to `int8` (`vectors/*.vec.bin`), accompanied by `topic_centroids.bin` and top-5 nearest neighbors (`similar_ids`). In the browser, semantic search runs in a dedicated Web Worker (`src/workers/semantic.worker.ts`) using `@huggingface/transformers`, fused with BM25 keyword scoring (`src/lib/hybridRanker.ts`).
- **Workspace Isolation:** Dexie.js (`src/lib/db.ts`) isolates local guest work from signed-in GitHub workspaces in IndexedDB. `LocalImportModal` (`src/lib/localImport.ts`) lets users selectively import their local guest data (quizzes, bookmarks, remixes, search history, and adaptive attempts) after signing in.
- **Client-Side Exports:** Generated entirely in the browser using `docx`, `jszip`, and dedicated formatters under `src/lib/exporters/` (D2L CSV and course package, QTI, Aiken, Word `.docx`, and printable exams/answer keys).

## Tech Stack & Repository Layout

| Path | Responsibility |
| --- | --- |
| `src/` | React 19, TypeScript, Vite 6, Tailwind CSS v4 SPA |
| `src/components/` | UI views, filter sidebar, quiz builder, adaptive exam, student practice, modals, and Giscus comments |
| `src/config/` | Runtime configuration helpers (`dataSource.ts`, `github.ts`) |
| `src/lib/` | DuckDB-WASM client, Dexie.js DB, hybrid search ranker, adaptive engine, quiz analytics, GitHub auth/API, local guest-to-account import |
| `src/lib/exporters/` | Client-side generators: `exportAiken.ts`, `exportD2L.ts`, `exportD2LPackage.ts`, `exportDocx.ts`, `exportPrintable.ts`, `exportQTI.ts` |
| `src/workers/semantic.worker.ts` | Web Worker for client-side embedding inference and cosine similarity search |
| `pipeline/` | Offline Python 3.11+ ETL (`parse_mappings.py`, `parse_md.py`, `build_shards.py`, `validate_prebuilt.py`) and `pytest` suite |
| `local.py` | Local ETL runner, HTTP `206 Partial Content` + CORS static server (with optional `--throttle-mbps`), and Vite dev launcher |
| `workers/github-oauth-relay/` | Optional stateless Cloudflare Worker (`$0/month` free tier) for exchanging GitHub OAuth authorization codes |
| `.github/workflows/` | GitHub Actions for SPA deployment, manual data shard publishing, and pre-built quiz Issue validation |
| `public/` | Static favicon assets |

## Local Development

### Frontend-Only Setup (Using Hosted Data)

Prerequisites: Node.js 20+ (LTS) and npm.

```bash
npm ci
```

Create `.env.local` in the repository root so Vite points to the hosted data shards instead of `http://localhost:8000` (the default when `import.meta.env.DEV` is true in `src/config/dataSource.ts`):

```env
VITE_DATA_BASE_URL=https://data-educators.mlsascp.prof
```

Common scripts from `package.json`:

```bash
npm run dev      # Start Vite dev server at http://localhost:5173
npm run build    # Type-check (tsc -b) and build production bundle to dist/
npm run preview  # Serve dist/ locally for verification
```

### Full ETL & Local Data Harness (`local.py`)

The Python ETL pipeline lives in `pipeline/` and declares its dependencies in `pipeline/pyproject.toml` (`pyarrow`, `sentence-transformers`, `numpy`, `tqdm`, `pydantic`, plus `pytest` under the `dev` extra). Python `>=3.11` is required.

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

> **Note on source corpus:** The curated Markdown question pools and guideline mappings are stored outside this repository. Pass `--input-dir <path>` to `local.py` (or `pipeline.build_shards`) when building shards on a machine other than the default author workspace path in `local.py`.

#### Running `local.py`

Replace `pipeline/.venv/Scripts/python.exe` with `pipeline/.venv/bin/python` on macOS/Linux.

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
| `VITE_DATA_BASE_URL` | Base URL serving `manifest.json`, `topics/*.parquet`, `vectors/*.vec.bin`, and `prebuilt_quizzes.json` | Dev: `http://localhost:8000`; Prod fallback: `./data`; CI default: `https://data-educators.mlsascp.prof` |
| `VITE_GITHUB_REPO` | Target `owner/name` repository for OAuth, Issues, Errata, and Giscus discussions | Defaults to `github.repository` in CI (`mls-oer-question-bank/mls-oer-question-bank` fallback in code) |
| `VITE_GITHUB_CLIENT_ID` | GitHub OAuth App Client ID | Optional; enables GitHub sign-in when paired with `VITE_OAUTH_RELAY_URL` |
| `VITE_OAUTH_RELAY_URL` | Deployed URL of the stateless Cloudflare Worker OAuth token relay | Optional; see below |
| `VITE_GISCUS_REPO_ID` | GitHub Discussions repository ID for Giscus | Optional |
| `VITE_GISCUS_CATEGORY` | GitHub Discussions category name | `Question Discussions` |
| `VITE_GISCUS_CATEGORY_ID` | GitHub Discussions category ID | Optional |
| `VITE_EDUCATOR_EMAIL_ALLOWLIST` | Comma-separated verified GitHub emails and/or domains permitted to submit community contributions | Supports exact emails and domains (e.g., `example.edu`) |

### Optional GitHub OAuth Relay (Cloudflare Worker)

Because a static SPA cannot safely store a GitHub OAuth App `client_secret`, sign-in uses a stateless Cloudflare Worker that only forwards `POST /oauth/exchange` to GitHub's token endpoint and stores zero user data.

See [workers/github-oauth-relay/README.md](../workers/github-oauth-relay/README.md) for deployment instructions with `wrangler`, setting `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` secrets, and configuring `ALLOWED_ORIGINS` in `workers/github-oauth-relay/wrangler.toml`.

## CI/CD Workflows

| Workflow | Trigger | Behavior |
| --- | --- | --- |
| [`.github/workflows/deploy-app.yml`](../.github/workflows/deploy-app.yml) | Push to `main` (ignoring `pipeline/`, `workers/`, `local.py`, unrelated workflows, and `README.md`) or manual `workflow_dispatch` | Installs Node 20 deps (`npm ci`), runs `npm run test`, builds `dist/` with repository `VITE_*` variables, and deploys to GitHub Pages. |
| [`.github/workflows/publish-data.yml`](../.github/workflows/publish-data.yml) | Manual `workflow_dispatch` (optional `topics` filter and `source_dir` input) | Installs Python 3.12 ETL dependencies with `uv`, runs `pytest pipeline/tests/test_etl.py`, builds Parquet & vector shards if `source_dir` is present, validates via `local.py --skip-etl --check`, and publishes to an orphan `gh-pages` branch with zero history bloat. |
| [`.github/workflows/validate-prebuilt.yml`](../.github/workflows/validate-prebuilt.yml) | GitHub Issues labeled `prebuilt-quiz` (`opened`, `edited`, `labeled`) | Fetches compact `question_index.json` (falling back to Parquet shards if unavailable) and runs `pipeline/validate_prebuilt.py` to validate community pre-built quiz submissions. |

## License

This project is dedicated to the public domain under **CC0 1.0 Universal**. See [LICENSE](../LICENSE).

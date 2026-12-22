# MLSASCP Learner API (`workers/learner-api`)

Stateless Cloudflare Worker + D1 (SQLite) backend powering:
- Cross-device signed-in learner attempt history sync (private by default)
- Verified-educator course creation (`*.edu`, 466 NAACLS institution domains via `src/config/allowedEducatorDomains.ts`, or optional `EDUCATOR_EMAIL_ALLOWLIST`) and invite codes
- Learner enrollments with per-course Display Name & Student ID
- Educator-assigned quiz snapshots (with feedback policy, due date, max attempts, mode)
- Automatic sharing of assigned quiz attempts + explicit opt-in sharing/revocation for self-directed attempts
- De-identified **Anonymous Global Benchmarks** (`n >= 10` minimum sample threshold, per-learner opt-out toggle)

## One-Time Setup & Deploy

```bash
cd workers/learner-api
npx wrangler d1 create oer-learner-db
# Copy the returned database_id into wrangler.jsonc
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0001_init.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0002_indexes.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0003_security_hardening.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0004_security_and_benchmark_dedup.sql
npx wrangler deploy
```

### Runtime Configuration (`wrangler.jsonc`)

- `ALLOWED_ORIGINS`: Comma-separated allowed SPA origins (originless requests to non-`/health` endpoints are rejected with `403`).
- `EDUCATOR_EMAIL_ALLOWLIST`: Optional comma-separated extra verified emails/domains merged with `*.edu` and the 466 NAACLS domains.
- `MIN_BENCHMARK_SAMPLE`: Minimum sample threshold for anonymous global benchmarks (default `"10"`).

Then set `VITE_LEARNER_API_URL` in your frontend build environment (and GitHub Actions repository variables) to the deployed Worker URL.

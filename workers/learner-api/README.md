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
npx wrangler d1 create oer-telemetry-db
# Copy the returned database_id values into wrangler.jsonc
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0001_init.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0002_indexes.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0003_security_hardening.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0004_security_and_benchmark_dedup.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0005_question_discrimination.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0006_email_linked_invites.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0007_educator_workspace.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0008_telemetry_consent.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0009_daily_question_responses.sql
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0010_daily_question_correct_count.sql
npx wrangler d1 execute oer-telemetry-db --remote --file=migrations-telemetry/0001_telemetry_init.sql
npx wrangler deploy
```

### Runtime Configuration (`wrangler.jsonc`) & Secrets

#### Vars (`wrangler.jsonc`)
- `ALLOWED_ORIGINS`: Comma-separated allowed SPA origins (originless requests to non-`/health` endpoints are rejected with `403`, except server-to-server `GET /api/telemetry/export` and `GET /api/telemetry/impact-summary`).
- `EDUCATOR_EMAIL_ALLOWLIST`: Optional comma-separated extra verified emails/domains merged with `*.edu` and the 466 NAACLS domains.
- `EDUCATOR_AUTO_ALLOW_EDU`: Whether verified `*.edu` emails (excluding student/alumni subdomains) automatically grant educator status (`"true"` by default).
- `EDUCATOR_REQUIRE_APPROVAL`: When `"true"`, requires exact email match in `EDUCATOR_EMAIL_ALLOWLIST` or `educator_overrides` approval.
- `ALLOW_NON_INSTITUTIONAL_LEARNERS`: When `"false"` (default), course enrollment and benchmark contributions require an institutional or educator email.
- `REQUIRE_TIMED_ATTEMPT_START`: When `"true"`, timed assignment submissions require a prior `in_progress` attempt start.
- `MIN_BENCHMARK_SAMPLE`: Minimum sample threshold for anonymous global benchmarks (default `"10"`).
- `TRUST_CLOUDFRONT_VIEWER_IP`: Fail-closed default `"false"`. Only enable `"true"` when proxying behind CloudFront AND `CLOUDFRONT_ORIGIN_SECRET` is configured to match `X-Origin-Verify`.
- `API_IP_RATE_LIMIT` / `AUTH_VERIFY_RATE_LIMIT`: Optional numeric per-minute IP rate limits (defaults `600` and `150`).
- `TELEMETRY_DATASET_REPO`: Optional `owner/repo` slug for research dataset collaborator access (`/api/telemetry/repo-access`).

#### Secrets (`wrangler secret put`)
- `CLOUDFRONT_ORIGIN_SECRET`: Shared secret matching CloudFront's `X-Origin-Verify` header (required when `TRUST_CLOUDFRONT_VIEWER_IP = "true"`).
- `BENCHMARK_DEDUP_SALT`: Salt for keyed SHA-256 voter deduplication hashes (`benchmark_voter_dedup`).
- `TELEMETRY_EXPORT_TOKEN`: Bearer token protecting `GET /api/telemetry/export`.
- `IMPACT_SUMMARY_TOKEN`: Bearer token protecting `GET /api/telemetry/impact-summary` (falls back to `TELEMETRY_EXPORT_TOKEN` if unset).
- `TELEMETRY_REPO_TOKEN`: Fine-grained GitHub token with collaborator invite/remove permissions for `TELEMETRY_DATASET_REPO`.

#### Rate Limiter Bindings (`wrangler.jsonc` `unsafe.bindings` templates)
- `RATE_LIMITER_API_IP` (`600`/60s), `RATE_LIMITER_AUTH` (`150`/60s), `RATE_LIMITER_WRITE` (`120`/60s), `RATE_LIMITER_MODERATE` (`20`/60s), `RATE_LIMITER_SENSITIVE` (`5`/60s), falling back to `RATE_LIMITER` or per-isolate in-memory buckets when unbound.

Then set `VITE_LEARNER_API_URL` in your frontend build environment (and GitHub Actions repository variables) to the deployed Worker URL.

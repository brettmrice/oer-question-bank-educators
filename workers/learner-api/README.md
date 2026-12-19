# MLSASCP Learner API (`workers/learner-api`)

Stateless Cloudflare Worker + D1 (SQLite) backend powering:
- Cross-device signed-in learner attempt history sync (private by default)
- Verified-educator course creation (`*.edu` or `EDUCATOR_EMAIL_ALLOWLIST`) and invite codes
- Learner enrollments with per-course Display Name & Student ID
- Educator-assigned quiz snapshots (with feedback policy, due date, max attempts, mode)
- Automatic sharing of assigned quiz attempts + explicit opt-in sharing/revocation for self-directed attempts
- De-identified **Anonymous Global Benchmarks** (`n >= 10` minimum sample threshold, per-learner opt-out toggle)

## One-Time Setup & Deploy

```bash
cd workers/learner-api
npx wrangler d1 create oer-learner-db
# Copy the returned database_id into wrangler.toml
npx wrangler d1 execute oer-learner-db --remote --file=migrations/0001_init.sql
npx wrangler deploy
```

Then set `VITE_LEARNER_API_URL` in your frontend build environment (and GitHub Actions repository variables) to the deployed Worker URL.

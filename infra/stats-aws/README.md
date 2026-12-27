# MLSASCP OER Public Impact Stats — AWS Pipeline

EventBridge Scheduler invokes a single TypeScript (`nodejs22.x`, `arm64`) Lambda function to fetch privacy-aggregated metrics from:
- **GA4 Realtime API** every 2 minutes → `realtime.json` (`max-age=60`)
- **GA4 Data API** + **`learner-api` `/api/telemetry/impact-summary`** every hour → `history.json` (`max-age=900`)

Both JSON files are stored in a private S3 bucket and served through CloudFront with CORS restricted to `https://impact.mlsascp.prof`.

## Prerequisites

1. **GA4 Service Account**
   - In Google Cloud Console, enable the **Google Analytics Data API**.
   - Create a Service Account and download its JSON key.
   - In **GA4 Admin → Property Access Management**, add the service account email with the **Viewer** role.
   - *(Recommended)* In **GA4 Admin → Custom definitions**, register `app_mode` as an **event-scoped custom dimension** so the Realtime portal split works out of the box (historical portal split already uses `hostName` as a fallback).

2. **Store secrets in AWS SSM Parameter Store (`SecureString`)**
   ```bash
   aws ssm put-parameter \
     --name /mlsascp-stats/ga4-service-account-json \
     --type SecureString \
     --value file://ga4-service-account.json

   aws ssm put-parameter \
     --name /mlsascp-stats/learner-api-token \
     --type SecureString \
     --value "<IMPACT_SUMMARY_TOKEN_OR_TELEMETRY_EXPORT_TOKEN>"
   ```

## Build & Deploy

```bash
cd infra/stats-aws
npm ci
npm run typecheck
npm test
npm run build
sam deploy --guided
```

During `sam deploy --guided`, supply:
- `Ga4PropertyId`: your numeric GA4 property ID
- `LearnerApiSummaryUrl`: `https://<your-learner-api>/api/telemetry/impact-summary` (optional; leave empty for GA4-only)
- `StatsOrigin`: `https://impact.mlsascp.prof`

## Connect to GitHub Pages & Daily Archive

Copy the `StatsDataBaseUrl` output (`https://<dist>.cloudfront.net`) into your repository **Settings → Secrets and variables → Actions**:
- **Variables:**
  - `IMPACT_DATA_BASE_URL` = `https://<dist>.cloudfront.net`
  - `IMPACT_CNAME` = `impact.mlsascp.prof` (optional default)
  - `IMPACT_DEPLOY_REPO` = `<owner>/<impact-pages-repo>`
  - `IMPACT_ARCHIVE_REPO` = `<owner>/<public-impact-archive-repo>` (optional)
- **Secrets:**
  - `IMPACT_DEPLOY_TOKEN` = GitHub token with push access to `IMPACT_DEPLOY_REPO`
  - `IMPACT_ARCHIVE_PUSH_TOKEN` = GitHub token with push access to `IMPACT_ARCHIVE_REPO`

You can trigger an immediate initial snapshot with:
```bash
aws lambda invoke --function-name <StatsUpdaterFunction> \
  --payload '{"mode":"both"}' --cli-binary-format raw-in-base64-out out.json && cat out.json
```

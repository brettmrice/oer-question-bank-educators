# Google Analytics 4 (GA4) Setup Guide

This platform uses a **single shared GA4 Measurement ID** (`VITE_GA_MEASUREMENT_ID`) across all three deployed hosts:

- **Landing page**: `https://mlsascp.prof` (`landing/analytics.js`)
- **Educators app**: `https://educators.mlsascp.prof` (`src/lib/googleAnalytics.ts`)
- **Learners app**: `https://learners.mlsascp.prof` (`src/lib/googleAnalytics.ts`)

Google Ads, Google Signals, and ad personalization are permanently disabled in code via Consent Mode v2 (`ad_storage`, `ad_user_data`, and `ad_personalization` set to `'denied'`). No PII, emails, GitHub usernames, raw search queries, or quiz/course titles are ever sent. Users can independently opt out across `.mlsascp.prof` from the **Settings** modal.

## 1. Create the GA4 Property & Web Data Stream

1. Go to [Google Analytics](https://analytics.google.com/) and create a new **GA4 Property** (e.g., `MLS OER Platform`).
2. Create a single **Web Data Stream**:
   - **Website URL**: `https://mlsascp.prof`
   - **Stream name**: `mlsascp.prof (Landing, Educators, Learners)`
   - **Enhanced Measurement**: Enabled (note: automatic page views are disabled in `gtag('config', ...)` because the SPAs emit virtual `page_view` events on route/view switches).
3. Copy the **Measurement ID** (`G-XXXXXXXXXX`).

## 2. Disable Google Signals (Recommended Privacy Hardening)

1. In GA4 **Admin → Data collection and modification → Data collection**:
   - Confirm **Google signals data collection** is turned **Off**.

## 3. Register Custom Dimension: `app_mode`

1. In GA4 **Admin → Data display → Custom definitions → Create custom dimension**:
   - **Dimension name**: `App Mode`
   - **Scope**: `Event`
   - **Event parameter**: `app_mode`
2. Save. Once data arrives, you can break down reports by `landing`, `educator`, and `learner`.

## 4. Configure GitHub Actions Variable

1. In this GitHub repository, open **Settings → Secrets and variables → Actions → Variables**.
2. Click **New repository variable**:
   - **Name**: `VITE_GA_MEASUREMENT_ID`
   - **Value**: your `G-XXXXXXXXXX` Measurement ID
3. Trigger a redeploy of all three workflows (push to `main` or run manually from the **Actions** tab):
   - `Deploy Educators SPA to GitHub Pages` (`deploy-educators.yml`)
   - `Deploy Learners SPA to GitHub Pages` (`deploy-learners.yml`)
   - `Deploy Landing Page to GitHub Pages` (`deploy-landing.yml`)

## 5. Verify Live Tracking

1. Open `https://mlsascp.prof`, `https://educators.mlsascp.prof`, and `https://learners.mlsascp.prof`.
2. In browser DevTools → **Console** / **Network**, verify:
   - Zero CSP violations.
   - `gtag/js?id=G-...` loads successfully.
3. In GA4 **Reports → Realtime**, confirm active users and events appear:
   - `page_view` with `app_mode` set to `landing`, `educator`, or `learner`
   - `landing_portal_click` (`target_app`: `learner` | `educator`)
   - `quiz_export` (`format`, `question_count`)
   - `search_used` (`search_mode`: `keyword` | `semantic`, `result_count`)
   - `practice_exam_start` / `practice_exam_complete`
   - `adaptive_exam_start` / `adaptive_exam_complete`
4. Open **Settings** in either app, toggle **Opt Out** under **Site Traffic Analytics (Google Analytics)**, and confirm no further GA4 events are sent and the `oer_ga_opt_out_v1=1` cookie is set on `.mlsascp.prof`.

## Local Development

GA4 is automatically disabled on `localhost` / `127.0.0.1` and in `vite dev`. To test locally against a measurement ID:

```bash
VITE_GA_MEASUREMENT_ID=G-TEST123456 VITE_GA_ALLOW_DEV=true npm run build
```

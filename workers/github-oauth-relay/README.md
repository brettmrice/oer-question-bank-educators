# Laboratory Science OER GitHub OAuth Token Relay (Stateless Cloudflare Worker)

GitHub's OAuth Web Application Flow requires exchanging the short-lived `code` parameter for an `access_token` using the OAuth App's `client_secret`, which cannot be embedded in a static SPA

This stateless Cloudflare Worker runs at **$0/month on Cloudflare's free tier**, stores **zero server-side user data**, forwards `POST /oauth/exchange` to `https://github.com/login/oauth/access_token`, and optionally issues an encrypted `HttpOnly` SSO cookie (`mls_oer_sso`) on `.mlsascp.prof` so `educators.mlsascp.prof` and `learners.mlsascp.prof` share sign-in state via `GET /oauth/session` and `POST /oauth/logout`.

## Setup

1. Create a GitHub OAuth App (`Settings -> Developer settings -> OAuth Apps`):
   - **Homepage URL:** your GitHub Pages SPA URL
   - **Authorization callback URL:** your GitHub Pages SPA URL
2. Set Worker secrets (Educator app required; SSO secret recommended; Learner app optional for a separate OAuth App):
   ```bash
   cd workers/github-oauth-relay
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   # Generate a random 32+ byte secret for AES-256-GCM cookie encryption (e.g. `openssl rand -base64 32`):
   npx wrangler secret put SESSION_COOKIE_SECRET
   # Optional: separate OAuth App credentials used when POST /oauth/exchange sends { "app": "learner" }
   npx wrangler secret put LEARNER_GITHUB_CLIENT_ID
   npx wrangler secret put LEARNER_GITHUB_CLIENT_SECRET
   ```
3. To enable cross-subdomain SSO between `educators.mlsascp.prof` and `learners.mlsascp.prof`:
   - Attach a custom domain such as `auth.mlsascp.prof` to this Worker (in the Cloudflare dashboard or via `routes` in `wrangler.jsonc` if DNS is on Cloudflare). This is strongly preferred over third-party proxies because `CF-Connecting-IP` accurately identifies the end-user IP for rate limiting.
   - If DNS is managed externally (e.g. AWS Route 53) and you proxy through CloudFront (`CachingDisabled` + `AllViewerExceptHostHeader`) in front of `*.workers.dev`, note that `CF-Connecting-IP` will reflect the CloudFront edge IP rather than the end-user IP; consider binding Cloudflare's native Rate Limiter (`RATE_LIMITER`) or putting rate limiting at the CloudFront WAF layer.
   - Point `VITE_OAUTH_RELAY_URL` in both SPAs to `https://auth.mlsascp.prof`.
   - `SESSION_COOKIE_DOMAIN = ".mlsascp.prof"` is applied automatically when served from `*.mlsascp.prof` or proxied for a validated `*.mlsascp.prof` `Origin` (and safely omitted on `localhost`).
4. Update `ALLOWED_ORIGINS` in `wrangler.jsonc` with your Educator and Learner SPA origins. The relay fails closed on empty `ALLOWED_ORIGINS` and strictly validates that `redirect_uri` (when provided) matches an allowed origin.
5. Deploy:
   ```bash
   npx wrangler deploy
   ```
6. Set `VITE_GITHUB_CLIENT_ID`, optional `VITE_LEARNER_GITHUB_CLIENT_ID`, and `VITE_OAUTH_RELAY_URL` in your SPA GitHub Actions variables or `.env`

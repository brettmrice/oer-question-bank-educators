# Laboratory Science OER GitHub OAuth Token Relay (Stateless Cloudflare Worker)

GitHub's OAuth Web Application Flow requires exchanging the short-lived `code` parameter for an `access_token` using the OAuth App's `client_secret`, which cannot be embedded in a static SPA

This stateless Cloudflare Worker runs at **$0/month on Cloudflare's free tier**, stores **zero server-side user data**, forwards `POST /oauth/exchange` to `https://github.com/login/oauth/access_token`, and optionally issues an encrypted, host-only `HttpOnly` SSO cookie (`__Host-mls_oer_sso` on HTTPS `auth.mlsascp.prof`, with legacy `mls_oer_sso` read/clear compatibility) so `educators.mlsascp.prof` and `learners.mlsascp.prof` share sign-in state via `GET /oauth/session` and `POST /oauth/logout` without exposing the cookie to unrelated subdomains such as `data-educators.mlsascp.prof`.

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
   - If DNS is managed externally (e.g. AWS Route 53) and you proxy through CloudFront (`CachingDisabled` + `AllViewerExceptHostHeader`) in front of `*.workers.dev`, note that `CF-Connecting-IP` will reflect the CloudFront edge IP rather than the end-user IP. `TRUST_CLOUDFRONT_VIEWER_IP` defaults to `"false"` (fail-closed) in `wrangler.jsonc`. To trust forwarded viewer IP headers (`X-CF-Viewer-IP`, `CloudFront-Viewer-Address`, or `X-Forwarded-For`), you MUST set **both** `TRUST_CLOUDFRONT_VIEWER_IP = "true"` AND the `CLOUDFRONT_ORIGIN_SECRET` Worker secret to match the CloudFront origin custom header `X-Origin-Verify`. You can also tune per-IP classroom limits via `RELAY_EXCHANGE_RATE_LIMIT` (default `120`/min), `RELAY_SESSION_RATE_LIMIT` (default `240`/min), and `RELAY_LOGOUT_RATE_LIMIT` (default `120`/min), or configure per-tier Cloudflare native Rate Limiter bindings (`RATE_LIMITER_EXCHANGE`, `RATE_LIMITER_SESSION`, `RATE_LIMITER_LOGOUT`, falling back to `RATE_LIMITER` or per-isolate Maps).
   - Point `VITE_OAUTH_RELAY_URL` in both SPAs to `https://auth.mlsascp.prof`.
   - By default, `SESSION_COOKIE_DOMAIN` is unset so HTTPS responses emit the host-only `__Host-mls_oer_sso` cookie (`Path=/; HttpOnly; Secure; SameSite=Lax`, no `Domain` attribute). Both SPAs hydrate SSO state via credentialed CORS requests to `https://auth.mlsascp.prof/oauth/session`. If you explicitly set `SESSION_COOKIE_DOMAIN = ".mlsascp.prof"`, it is only attached when the request host or validated `Origin` matches that domain (never on `localhost`).
4. Update `ALLOWED_ORIGINS` in `wrangler.jsonc` with your Educator and Learner SPA origins. The relay fails closed on empty `ALLOWED_ORIGINS` and strictly validates that `redirect_uri` (when provided) matches an allowed origin.
5. Deploy:
   ```bash
   npx wrangler deploy
   ```
6. Set `VITE_GITHUB_CLIENT_ID`, optional `VITE_LEARNER_GITHUB_CLIENT_ID`, and `VITE_OAUTH_RELAY_URL` in your SPA GitHub Actions variables or `.env`

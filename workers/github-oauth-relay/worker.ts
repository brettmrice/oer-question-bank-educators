import {
  PayloadTooLargeError,
  parsePositiveIntEnv,
  readJsonBounded,
  resolveClientIp,
  resolveOriginCorsHeaders,
  type RateLimiterBinding,
} from '../shared/http';

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerExportedHandler<E> {
  fetch(request: Request, env: E, ctx?: ExecutionContextLike): Promise<Response>;
}

export type { RateLimiterBinding };

export interface Env {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  LEARNER_GITHUB_CLIENT_ID?: string;
  LEARNER_GITHUB_CLIENT_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  SESSION_COOKIE_SECRET?: string;
  SESSION_COOKIE_DOMAIN?: string;
  REQUIRE_REDIRECT_URI?: string;
  TRUST_CLOUDFRONT_VIEWER_IP?: string;
  CLOUDFRONT_ORIGIN_SECRET?: string;
  RELAY_EXCHANGE_RATE_LIMIT?: string;
  RELAY_SESSION_RATE_LIMIT?: string;
  RELAY_LOGOUT_RATE_LIMIT?: string;
  RATE_LIMITER?: RateLimiterBinding;
}

interface ExchangeRequestBody {
  code?: unknown;
  redirect_uri?: unknown;
  code_verifier?: unknown;
  app?: unknown;
  shared_device?: unknown;
}

interface SsoCookiePayload {
  accessToken: string;
  scope: string;
  app: 'educator' | 'learner';
  issuedAt: number;
}

const MAX_OAUTH_CODE_LENGTH = 256;
const MAX_EXCHANGE_BODY_BYTES = 16_384;
const MAX_LOGOUT_BODY_BYTES = 8_192;
const UPSTREAM_TIMEOUT_MS = 8000;
const REVOKE_TIMEOUT_MS = 5000;
const SSO_HOST_COOKIE_NAME = '__Host-mls_oer_sso';
const SSO_LEGACY_COOKIE_NAME = 'mls_oer_sso';
const SSO_COOKIE_V2_PREFIX = 'v2.';
const SSO_COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const ELEVATED_SCOPES = new Set(['gist', 'public_repo', 'repo']);
const DEFAULT_EXCHANGE_RATE_LIMIT = 120;
const DEFAULT_SESSION_RATE_LIMIT = 240;
const DEFAULT_LOGOUT_RATE_LIMIT = 120;
const UPSTREAM_RETRY_DELAYS_MS = [150, 350] as const;
const RELAY_RATE_WINDOW_MS = 60_000;
const RELAY_RATE_MAX_KEYS = 2_000;

let cachedOriginsRaw: string | undefined;
let cachedAllowAny = false;
let cachedOriginSet = new Set<string>();
const relayRateMap = new Map<string, { count: number; resetAt: number }>();

export function clearRelayRateLimitsForTests(): void {
  relayRateMap.clear();
}

function getAllowedOriginSet(raw: string | undefined): { allowAny: boolean; set: Set<string> } {
  const normalized = raw ?? '';
  if (cachedOriginsRaw === normalized) {
    return { allowAny: cachedAllowAny, set: cachedOriginSet };
  }
  const entries = normalized
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
  cachedOriginsRaw = normalized;
  cachedAllowAny = entries.includes('*');
  cachedOriginSet = new Set(entries);
  return { allowAny: cachedAllowAny, set: cachedOriginSet };
}

function buildCorsHeaders(origin: string): Record<string, string> {
  const useOrigin = origin || '*';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': useOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (useOrigin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

function resolveCorsHeaders(request: Request, env: Env): Record<string, string> | null {
  return resolveOriginCorsHeaders(request, env.ALLOWED_ORIGINS, {
    allowMethods: 'GET, POST, OPTIONS',
    allowHeaders: 'Content-Type',
    allowCredentials: true,
  });
}

function jsonResponse(
  payload: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

async function checkRelayRateLimit(
  request: Request,
  env: Env,
  bucket: 'exchange' | 'logout' | 'session',
  limit: number = DEFAULT_EXCHANGE_RATE_LIMIT,
): Promise<boolean> {
  const ip = resolveClientIp(request, {
    trustCloudFrontHeaders: env.TRUST_CLOUDFRONT_VIEWER_IP === 'true',
    originVerifySecret: env.CLOUDFRONT_ORIGIN_SECRET,
  });
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = relayRateMap.get(key);
  if (!entry || entry.resetAt <= now) {
    if (relayRateMap.size >= RELAY_RATE_MAX_KEYS) {
      for (const [k, v] of relayRateMap.entries()) {
        if (v.resetAt <= now) {
          relayRateMap.delete(k);
        }
      }
      if (relayRateMap.size >= RELAY_RATE_MAX_KEYS) {
        const oldestKey = relayRateMap.keys().next().value;
        if (oldestKey !== undefined) {
          relayRateMap.delete(oldestKey);
        }
      }
    }
    relayRateMap.set(key, { count: 1, resetAt: now + RELAY_RATE_WINDOW_MS });
  } else {
    if (entry.count >= limit) {
      return false;
    }
    entry.count += 1;
  }
  if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === 'function') {
    const { success } = await env.RATE_LIMITER.limit({ key });
    return success;
  }
  return true;
}

async function revokeGitHubToken(
  token: string,
  clientId: string,
  clientSecret: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://api.github.com/applications/${encodeURIComponent(clientId)}/token`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'mls-oer-github-oauth-relay',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ access_token: token }),
        signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
      },
    );
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

function parseSsoSecrets(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function hasElevatedScope(scope: string): boolean {
  return scope
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .some((s) => ELEVATED_SCOPES.has(s));
}

function isLearnerOrigin(originHeader: string): boolean {
  if (!originHeader) return false;
  try {
    const parsed = new URL(originHeader);
    const host = parsed.hostname.toLowerCase();
    if (host === 'learners.mlsascp.prof') {
      return true;
    }
    if ((host === 'localhost' || host === '127.0.0.1') && (parsed.port === '5174' || parsed.port === '4174')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function deriveSsoKeyV2(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('mls-oer-sso-v2'),
      info: encoder.encode('aes-gcm-cookie'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function deriveSsoKeyLegacyV1(secret: string): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(secret);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptSsoPayload(payload: SsoCookiePayload, secret: string): Promise<string> {
  const key = await deriveSsoKeyV2(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return `${SSO_COOKIE_V2_PREFIX}${bytesToBase64Url(combined)}`;
}

async function decryptSsoPayload(token: string, secrets: string[]): Promise<SsoCookiePayload | null> {
  const isV2 = token.startsWith(SSO_COOKIE_V2_PREFIX);
  const encoded = isV2 ? token.slice(SSO_COOKIE_V2_PREFIX.length) : token;
  const combined = base64UrlToBytes(encoded);
  if (!combined || combined.length <= 12) {
    return null;
  }
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);

  for (const secret of secrets) {
    try {
      const key = isV2 ? await deriveSsoKeyV2(secret) : await deriveSsoKeyLegacyV1(secret);
      const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as Partial<SsoCookiePayload>;
      if (
        !parsed ||
        typeof parsed.accessToken !== 'string' ||
        parsed.accessToken.length === 0 ||
        typeof parsed.issuedAt !== 'number' ||
        !Number.isFinite(parsed.issuedAt)
      ) {
        continue;
      }
      if (Date.now() - parsed.issuedAt > SSO_COOKIE_MAX_AGE_SECONDS * 1000) {
        return null;
      }
      return {
        accessToken: parsed.accessToken,
        scope: typeof parsed.scope === 'string' ? parsed.scope : '',
        app: parsed.app === 'learner' ? 'learner' : 'educator',
        issuedAt: parsed.issuedAt,
      };
    } catch {
      // Try next secret for key rotation
    }
  }
  return null;
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('Cookie');
  if (!raw) return null;
  const parts = raw.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      return part.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

function readSsoCookie(request: Request): string | null {
  return readCookie(request, SSO_HOST_COOKIE_NAME) ?? readCookie(request, SSO_LEGACY_COOKIE_NAME);
}

function hostnameMatchesDomain(hostname: string, bareDomain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === bareDomain || lower.endsWith(`.${bareDomain}`);
}

function buildSsoCookieHeader(
  request: Request,
  requestUrl: URL,
  env: Env,
  value: string,
  maxAgeSeconds: number,
  options?: { cookieName?: string; domainOverride?: string | null },
): string {
  const originHeader = request.headers.get('Origin')?.trim() ?? '';
  let originUrl: URL | null = null;
  if (originHeader) {
    try {
      originUrl = new URL(originHeader);
    } catch {
      originUrl = null;
    }
  }

  const isHttps = requestUrl.protocol === 'https:' || originUrl?.protocol === 'https:';
  let domainAttr: string | null = null;
  if (options?.domainOverride !== undefined) {
    domainAttr = options.domainOverride;
  } else {
    const configuredDomain = env.SESSION_COOKIE_DOMAIN?.trim();
    if (configuredDomain) {
      const bareDomain = configuredDomain.replace(/^\./, '').toLowerCase();
      const matchesRequestHost = hostnameMatchesDomain(requestUrl.hostname, bareDomain);
      const matchesOriginHost = originUrl
        ? hostnameMatchesDomain(originUrl.hostname, bareDomain)
        : false;
      if (matchesRequestHost || matchesOriginHost) {
        domainAttr = configuredDomain;
      }
    }
  }

  const cookieName =
    options?.cookieName ?? (isHttps && !domainAttr ? SSO_HOST_COOKIE_NAME : SSO_LEGACY_COOKIE_NAME);

  const parts = [
    `${cookieName}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (maxAgeSeconds === 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (isHttps) {
    parts.push('Secure');
  }
  if (domainAttr) {
    parts.push(`Domain=${domainAttr}`);
  }
  return parts.join('; ');
}

function appendClearSsoCookies(
  headers: Headers,
  request: Request,
  requestUrl: URL,
  env: Env,
): void {
  const primary = buildSsoCookieHeader(request, requestUrl, env, '', 0);
  headers.append('Set-Cookie', primary);
  // Always clear host-only __Host-mls_oer_sso if present (prevents zombie cookie shadowing when SESSION_COOKIE_DOMAIN is set).
  if (readCookie(request, SSO_HOST_COOKIE_NAME) && !primary.startsWith(`${SSO_HOST_COOKIE_NAME}=`)) {
    headers.append(
      'Set-Cookie',
      `${SSO_HOST_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure`,
    );
  }
  if (!env.SESSION_COOKIE_DOMAIN?.trim() && readCookie(request, SSO_LEGACY_COOKIE_NAME)) {
    headers.append(
      'Set-Cookie',
      buildSsoCookieHeader(request, requestUrl, env, '', 0, {
        cookieName: SSO_LEGACY_COOKIE_NAME,
        domainOverride: null,
      }),
    );
    if (hostnameMatchesDomain(requestUrl.hostname, 'mlsascp.prof')) {
      headers.append(
        'Set-Cookie',
        buildSsoCookieHeader(request, requestUrl, env, '', 0, {
          cookieName: SSO_LEGACY_COOKIE_NAME,
          domainOverride: '.mlsascp.prof',
        }),
      );
    }
  }
}

function filterUpstreamOAuthPayload(parsed: Record<string, unknown>): Record<string, unknown> {
  const filtered: Record<string, unknown> = {};
  for (const key of ['access_token', 'token_type', 'scope', 'error', 'error_description', 'error_uri']) {
    if (typeof parsed[key] === 'string') {
      filtered[key] = parsed[key];
    }
  }
  return filtered;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = resolveCorsHeaders(request, env);

    // Allow originless uptime/curl checks on GET /health, while still rejecting disallowed Origins.
    if (request.method === 'GET' && url.pathname === '/health') {
      const hasOrigin = Boolean(request.headers.get('Origin'));
      if (hasOrigin && !corsHeaders) {
        return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return jsonResponse(
        { ok: true, service: 'mls-oer-github-oauth-relay' },
        200,
        corsHeaders ?? buildCorsHeaders('*'),
      );
    }

    if (!corsHeaders) {
      return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === 'GET' && url.pathname === '/oauth/session') {
      const sessionLimit = parsePositiveIntEnv(
        env.RELAY_SESSION_RATE_LIMIT,
        DEFAULT_SESSION_RATE_LIMIT,
        1,
        5000,
      );
      if (!(await checkRelayRateLimit(request, env, 'session', sessionLimit))) {
        return jsonResponse({ error: 'rate_limited' }, 429, corsHeaders, { 'Retry-After': '60' });
      }
      const secrets = parseSsoSecrets(env.SESSION_COOKIE_SECRET);
      if (secrets.length === 0) {
        return jsonResponse({ access_token: null, sso_configured: false }, 200, corsHeaders);
      }
      const cookieVal = readSsoCookie(request);
      if (!cookieVal) {
        return jsonResponse({ access_token: null, sso_configured: true }, 200, corsHeaders);
      }
      const payload = await decryptSsoPayload(cookieVal, secrets);
      if (!payload) {
        return jsonResponse({ access_token: null, sso_configured: true }, 200, corsHeaders);
      }

      const originHeader = request.headers.get('Origin') ?? '';
      const callerIsLearner =
        url.searchParams.get('app') === 'learner' || isLearnerOrigin(originHeader);
      if (callerIsLearner && hasElevatedScope(payload.scope)) {
        return jsonResponse(
          { access_token: null, sso_configured: true, scope_restricted: true },
          200,
          corsHeaders,
        );
      }

      return jsonResponse(
        {
          access_token: payload.accessToken,
          scope: payload.scope,
          app: payload.app,
          sso_configured: true,
        },
        200,
        corsHeaders,
      );
    }

    if (request.method === 'POST' && url.pathname === '/oauth/logout') {
      const logoutLimit = parsePositiveIntEnv(
        env.RELAY_LOGOUT_RATE_LIMIT,
        DEFAULT_LOGOUT_RATE_LIMIT,
        1,
        5000,
      );
      if (!(await checkRelayRateLimit(request, env, 'logout', logoutLimit))) {
        return jsonResponse({ error: 'rate_limited' }, 429, corsHeaders, { 'Retry-After': '60' });
      }
      const targets = new Map<string, { token: string; app: 'educator' | 'learner' }>();

      const secrets = parseSsoSecrets(env.SESSION_COOKIE_SECRET);
      const cookieVal = readSsoCookie(request);
      if (cookieVal && secrets.length > 0) {
        const cookiePayload = await decryptSsoPayload(cookieVal, secrets);
        if (cookiePayload?.accessToken) {
          targets.set(`${cookiePayload.app}:${cookiePayload.accessToken}`, {
            token: cookiePayload.accessToken,
            app: cookiePayload.app,
          });
        }
      }

      try {
        const logoutBody = await readJsonBounded<{ access_token?: unknown; app?: unknown }>(
          request,
          MAX_LOGOUT_BODY_BYTES,
        );
        if (typeof logoutBody?.access_token === 'string' && logoutBody.access_token.trim()) {
          const originHeader = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
          const app: 'educator' | 'learner' =
            isLearnerOrigin(originHeader) || logoutBody.app === 'learner' ? 'learner' : 'educator';
          const tok = logoutBody.access_token.trim();
          targets.set(`${app}:${tok}`, { token: tok, app });
        }
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          return jsonResponse({ error: 'payload_too_large' }, 413, corsHeaders);
        }
        // Empty or non-JSON logout body is valid (cookie-only clear).
      }

      let revoked = false;
      for (const target of targets.values()) {
        const useLearner =
          target.app === 'learner' &&
          Boolean(env.LEARNER_GITHUB_CLIENT_ID && env.LEARNER_GITHUB_CLIENT_SECRET);
        const clientId = useLearner ? env.LEARNER_GITHUB_CLIENT_ID! : env.GITHUB_CLIENT_ID;
        const clientSecret = useLearner
          ? env.LEARNER_GITHUB_CLIENT_SECRET!
          : env.GITHUB_CLIENT_SECRET;
        if (clientId && clientSecret) {
          const ok = await revokeGitHubToken(target.token, clientId, clientSecret);
          if (ok) revoked = true;
        }
      }

      const logoutHeaders = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...corsHeaders,
      });
      appendClearSsoCookies(logoutHeaders, request, url, env);
      return new Response(JSON.stringify({ ok: true, revoked }), {
        status: 200,
        headers: logoutHeaders,
      });
    }

    if (request.method !== 'POST' || url.pathname !== '/oauth/exchange') {
      return jsonResponse({ error: 'not_found' }, 404, corsHeaders);
    }

    const exchangeLimit = parsePositiveIntEnv(
      env.RELAY_EXCHANGE_RATE_LIMIT,
      DEFAULT_EXCHANGE_RATE_LIMIT,
      1,
      5000,
    );
    if (!(await checkRelayRateLimit(request, env, 'exchange', exchangeLimit))) {
      return jsonResponse({ error: 'rate_limited' }, 429, corsHeaders, { 'Retry-After': '60' });
    }

    let body: ExchangeRequestBody;
    try {
      body = await readJsonBounded<ExchangeRequestBody>(request, MAX_EXCHANGE_BODY_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        return jsonResponse({ error: 'payload_too_large' }, 413, corsHeaders);
      }
      return jsonResponse({ error: 'invalid_json' }, 400, corsHeaders);
    }

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri.trim() : undefined;
    const codeVerifier = typeof body.code_verifier === 'string' ? body.code_verifier.trim() : undefined;
    const sharedDevice = body.shared_device === true;
    const originHeader = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
    // Learner origins can never request Educator OAuth app credentials.
    const requestedLearner = isLearnerOrigin(originHeader) || body.app === 'learner';

    if (!code) {
      return jsonResponse({ error: 'missing_code' }, 400, corsHeaders);
    }
    if (code.length > MAX_OAUTH_CODE_LENGTH) {
      return jsonResponse({ error: 'invalid_code' }, 400, corsHeaders);
    }
    if (codeVerifier !== undefined && codeVerifier.length > 0 && !PKCE_VERIFIER_RE.test(codeVerifier)) {
      return jsonResponse({ error: 'invalid_code_verifier' }, 400, corsHeaders);
    }

    const useLearnerCreds =
      requestedLearner && Boolean(env.LEARNER_GITHUB_CLIENT_ID && env.LEARNER_GITHUB_CLIENT_SECRET);
    const clientId = useLearnerCreds ? env.LEARNER_GITHUB_CLIENT_ID! : env.GITHUB_CLIENT_ID;
    const clientSecret = useLearnerCreds
      ? env.LEARNER_GITHUB_CLIENT_SECRET!
      : env.GITHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      console.error(JSON.stringify({ event: 'relay_misconfigured', path: url.pathname, requestedLearner }));
      return jsonResponse({ error: 'relay_misconfigured' }, 500, corsHeaders);
    }

    const githubPayload: Record<string, string> = {
      client_id: clientId,
      client_secret: clientSecret,
      code,
    };
    if (codeVerifier) {
      githubPayload.code_verifier = codeVerifier;
    }

    if (env.REQUIRE_REDIRECT_URI === 'true' && !redirectUri) {
      return jsonResponse({ error: 'missing_redirect_uri' }, 400, corsHeaders);
    }
    if (redirectUri) {
      if (redirectUri.includes('..') || redirectUri.includes('\\')) {
        return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
      }
      const { allowAny, set } = getAllowedOriginSet(env.ALLOWED_ORIGINS);
      try {
        const parsedRedirect = new URL(redirectUri);
        const redirectOrigin = parsedRedirect.origin;
        if (!allowAny && !set.has(redirectOrigin)) {
          return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
        }
        if (originHeader && redirectOrigin !== originHeader) {
          return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
        }
      } catch {
        return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
      }
      githubPayload.redirect_uri = redirectUri;
    }

    let upstream: Response | null = null;
    for (let attempt = 0; attempt <= UPSTREAM_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        upstream = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'mls-oer-github-oauth-relay',
          },
          body: JSON.stringify(githubPayload),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
      } catch (err) {
        if (attempt < UPSTREAM_RETRY_DELAYS_MS.length) {
          await new Promise((resolve) => setTimeout(resolve, UPSTREAM_RETRY_DELAYS_MS[attempt]));
          continue;
        }
        console.error(
          JSON.stringify({
            event: 'upstream_unreachable',
            path: url.pathname,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
        return jsonResponse({ error: 'upstream_unreachable' }, 502, corsHeaders);
      }

      if (
        (upstream.status === 429 || upstream.status >= 500) &&
        attempt < UPSTREAM_RETRY_DELAYS_MS.length
      ) {
        await new Promise((resolve) => setTimeout(resolve, UPSTREAM_RETRY_DELAYS_MS[attempt]));
        continue;
      }
      break;
    }

    if (!upstream) {
      return jsonResponse({ error: 'upstream_unreachable' }, 502, corsHeaders);
    }

    if (upstream.status === 429) {
      const rawRetryAfter = upstream.headers.get('Retry-After')?.trim() ?? '';
      const retryAfter = /^\d+$/.test(rawRetryAfter) && Number(rawRetryAfter) > 0
        ? rawRetryAfter
        : '5';
      console.warn(
        JSON.stringify({
          event: 'upstream_rate_limited',
          path: url.pathname,
          status: upstream.status,
          retryAfter,
        }),
      );
      return jsonResponse(
        {
          error: 'github_rate_limited',
          error_description:
            'GitHub temporarily rate-limited sign-in. Please wait a few seconds and try again.',
          retry_after: Number(retryAfter),
        },
        429,
        corsHeaders,
        {
          'Retry-After': retryAfter,
          'Access-Control-Expose-Headers': 'Retry-After',
        },
      );
    }

    const contentType = upstream.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      console.error(
        JSON.stringify({
          event: 'upstream_invalid_response',
          path: url.pathname,
          status: upstream.status,
          contentType,
        }),
      );
      return jsonResponse(
        { error: 'upstream_invalid_response', status: upstream.status },
        502,
        corsHeaders,
      );
    }

    let parsedUpstream: Record<string, unknown>;
    try {
      parsedUpstream = (await upstream.json()) as Record<string, unknown>;
    } catch {
      console.error(
        JSON.stringify({
          event: 'upstream_invalid_json',
          path: url.pathname,
          status: upstream.status,
        }),
      );
      return jsonResponse(
        { error: 'upstream_invalid_response', status: upstream.status },
        502,
        corsHeaders,
      );
    }

    const filteredBody = filterUpstreamOAuthPayload(parsedUpstream);
    const responseHeaders = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    });

    const ssoSecrets = parseSsoSecrets(env.SESSION_COOKIE_SECRET);
    const primarySecret = ssoSecrets[0];
    if (upstream.ok && primarySecret && typeof filteredBody.access_token === 'string' && filteredBody.access_token.length > 0) {
      if (sharedDevice) {
        appendClearSsoCookies(responseHeaders, request, url, env);
      } else {
        const encrypted = await encryptSsoPayload(
          {
            accessToken: filteredBody.access_token,
            scope: typeof filteredBody.scope === 'string' ? filteredBody.scope : '',
            app: requestedLearner ? 'learner' : 'educator',
            issuedAt: Date.now(),
          },
          primarySecret,
        );
        responseHeaders.append(
          'Set-Cookie',
          buildSsoCookieHeader(
            request,
            url,
            env,
            encrypted,
            SSO_COOKIE_MAX_AGE_SECONDS,
          ),
        );
      }
    }

    return new Response(JSON.stringify(filteredBody), {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
} satisfies WorkerExportedHandler<Env>;

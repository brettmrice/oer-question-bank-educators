export interface Env {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  LEARNER_GITHUB_CLIENT_ID?: string;
  LEARNER_GITHUB_CLIENT_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  SESSION_COOKIE_SECRET?: string;
  SESSION_COOKIE_DOMAIN?: string;
}

interface ExchangeRequestBody {
  code?: unknown;
  redirect_uri?: unknown;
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
const UPSTREAM_TIMEOUT_MS = 8000;
const SSO_COOKIE_NAME = 'mls_oer_sso';
const SSO_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

let cachedOriginsRaw: string | undefined;
let cachedAllowAny = false;
let cachedOriginSet = new Set<string>();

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
  const origin = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
  const { allowAny, set } = getAllowedOriginSet(env.ALLOWED_ORIGINS);
  const allowed = allowAny || (origin.length > 0 && set.has(origin));
  if (!allowed) {
    return null;
  }
  return buildCorsHeaders(origin);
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

async function deriveSsoKey(secret: string): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(secret);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptSsoPayload(payload: SsoCookiePayload, secret: string): Promise<string> {
  const key = await deriveSsoKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return bytesToBase64Url(combined);
}

async function decryptSsoPayload(token: string, secret: string): Promise<SsoCookiePayload | null> {
  const combined = base64UrlToBytes(token);
  if (!combined || combined.length <= 12) {
    return null;
  }
  try {
    const key = await deriveSsoKey(secret);
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as Partial<SsoCookiePayload>;
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      parsed.accessToken.length === 0 ||
      typeof parsed.issuedAt !== 'number' ||
      !Number.isFinite(parsed.issuedAt)
    ) {
      return null;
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
    return null;
  }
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

  const parts = [
    `${SSO_COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (maxAgeSeconds === 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (requestUrl.protocol === 'https:' || originUrl?.protocol === 'https:') {
    parts.push('Secure');
  }
  const configuredDomain = env.SESSION_COOKIE_DOMAIN?.trim();
  if (configuredDomain) {
    const bareDomain = configuredDomain.replace(/^\./, '').toLowerCase();
    const matchesRequestHost = hostnameMatchesDomain(requestUrl.hostname, bareDomain);
    const matchesOriginHost = originUrl
      ? hostnameMatchesDomain(originUrl.hostname, bareDomain)
      : false;
    if (matchesRequestHost || matchesOriginHost) {
      parts.push(`Domain=${configuredDomain}`);
    }
  }
  return parts.join('; ');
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
      const secret = env.SESSION_COOKIE_SECRET?.trim();
      if (!secret) {
        return jsonResponse({ access_token: null, sso_configured: false }, 200, corsHeaders);
      }
      const cookieVal = readCookie(request, SSO_COOKIE_NAME);
      if (!cookieVal) {
        return jsonResponse({ access_token: null, sso_configured: true }, 200, corsHeaders);
      }
      const payload = await decryptSsoPayload(cookieVal, secret);
      if (!payload) {
        return jsonResponse({ access_token: null, sso_configured: true }, 200, corsHeaders);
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
      return jsonResponse(
        { ok: true },
        200,
        corsHeaders,
        {
          'Set-Cookie': buildSsoCookieHeader(request, url, env, '', 0),
        },
      );
    }

    if (request.method !== 'POST' || url.pathname !== '/oauth/exchange') {
      return jsonResponse({ error: 'not_found' }, 404, corsHeaders);
    }

    let body: ExchangeRequestBody;
    try {
      body = (await request.json()) as ExchangeRequestBody;
    } catch {
      return jsonResponse({ error: 'invalid_json' }, 400, corsHeaders);
    }

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri.trim() : undefined;
    const sharedDevice = body.shared_device === true;
    const originHeader = request.headers.get('Origin')?.toLowerCase() ?? '';
    const requestedLearner =
      body.app === 'learner' ||
      (body.app === undefined &&
        (originHeader.includes('learners.mlsascp.prof') || originHeader.includes(':5174')));

    if (!code) {
      return jsonResponse({ error: 'missing_code' }, 400, corsHeaders);
    }
    if (code.length > MAX_OAUTH_CODE_LENGTH) {
      return jsonResponse({ error: 'invalid_code' }, 400, corsHeaders);
    }

    const useLearnerCreds =
      requestedLearner && Boolean(env.LEARNER_GITHUB_CLIENT_ID && env.LEARNER_GITHUB_CLIENT_SECRET);
    const clientId = useLearnerCreds ? env.LEARNER_GITHUB_CLIENT_ID! : env.GITHUB_CLIENT_ID;
    const clientSecret = useLearnerCreds
      ? env.LEARNER_GITHUB_CLIENT_SECRET!
      : env.GITHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return jsonResponse({ error: 'relay_misconfigured' }, 500, corsHeaders);
    }

    const githubPayload: Record<string, string> = {
      client_id: clientId,
      client_secret: clientSecret,
      code,
    };
    if (redirectUri) {
      const { allowAny, set } = getAllowedOriginSet(env.ALLOWED_ORIGINS);
      try {
        const redirectOrigin = new URL(redirectUri).origin;
        if (!allowAny && !set.has(redirectOrigin)) {
          return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
        }
      } catch {
        return jsonResponse({ error: 'invalid_redirect_uri' }, 400, corsHeaders);
      }
      githubPayload.redirect_uri = redirectUri;
    }

    let upstream: Response;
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
    } catch {
      return jsonResponse({ error: 'upstream_unreachable' }, 502, corsHeaders);
    }

    const contentType = upstream.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return jsonResponse(
        { error: 'upstream_invalid_response', status: upstream.status },
        502,
        corsHeaders,
      );
    }

    const upstreamText = await upstream.text();
    const responseHeaders: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    };

    const ssoSecret = env.SESSION_COOKIE_SECRET?.trim();
    if (upstream.ok && ssoSecret) {
      try {
        const parsed = JSON.parse(upstreamText) as {
          access_token?: unknown;
          scope?: unknown;
        };
        if (typeof parsed.access_token === 'string' && parsed.access_token.length > 0) {
          if (sharedDevice) {
            responseHeaders['Set-Cookie'] = buildSsoCookieHeader(request, url, env, '', 0);
          } else {
            const encrypted = await encryptSsoPayload(
              {
                accessToken: parsed.access_token,
                scope: typeof parsed.scope === 'string' ? parsed.scope : '',
                app: requestedLearner ? 'learner' : 'educator',
                issuedAt: Date.now(),
              },
              ssoSecret,
            );
            responseHeaders['Set-Cookie'] = buildSsoCookieHeader(
              request,
              url,
              env,
              encrypted,
              SSO_COOKIE_MAX_AGE_SECONDS,
            );
          }
        }
      } catch {
        // Ignore non-parseable upstream JSON when setting optional SSO cookie
      }
    }

    return new Response(upstreamText, {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
};

export interface Env {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  LEARNER_GITHUB_CLIENT_ID?: string;
  LEARNER_GITHUB_CLIENT_SECRET?: string;
  ALLOWED_ORIGINS?: string;
}

interface ExchangeRequestBody {
  code?: unknown;
  redirect_uri?: unknown;
  app?: unknown;
}

const MAX_OAUTH_CODE_LENGTH = 256;
const UPSTREAM_TIMEOUT_MS = 8000;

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
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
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
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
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

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...corsHeaders,
      },
    });
  },
};

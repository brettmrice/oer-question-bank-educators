import worker, { type Env } from './worker';

export interface LambdaFunctionUrlEvent {
  rawPath?: string;
  rawQueryString?: string;
  headers?: Record<string, string | undefined>;
  cookies?: string[];
  body?: string;
  isBase64Encoded?: boolean;
  requestContext?: {
    http?: {
      method?: string;
      path?: string;
      sourceIp?: string;
    };
  };
}

export interface LambdaFunctionUrlResult {
  statusCode: number;
  headers: Record<string, string>;
  cookies?: string[];
  body: string;
  isBase64Encoded: boolean;
}

function decodeBase64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function resolveEnv(envOverride?: Env): Env {
  if (envOverride) {
    return envOverride;
  }
  const procEnv =
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  return {
    GITHUB_CLIENT_ID: procEnv.GITHUB_CLIENT_ID ?? '',
    GITHUB_CLIENT_SECRET: procEnv.GITHUB_CLIENT_SECRET ?? '',
    LEARNER_GITHUB_CLIENT_ID: procEnv.LEARNER_GITHUB_CLIENT_ID,
    LEARNER_GITHUB_CLIENT_SECRET: procEnv.LEARNER_GITHUB_CLIENT_SECRET,
    ALLOWED_ORIGINS: procEnv.ALLOWED_ORIGINS,
    SESSION_COOKIE_SECRET: procEnv.SESSION_COOKIE_SECRET,
    SESSION_COOKIE_DOMAIN: procEnv.SESSION_COOKIE_DOMAIN,
    REQUIRE_REDIRECT_URI: procEnv.REQUIRE_REDIRECT_URI,
    TRUST_CLOUDFRONT_VIEWER_IP: procEnv.TRUST_CLOUDFRONT_VIEWER_IP,
    CLOUDFRONT_ORIGIN_SECRET: procEnv.CLOUDFRONT_ORIGIN_SECRET,
    RELAY_EXCHANGE_RATE_LIMIT: procEnv.RELAY_EXCHANGE_RATE_LIMIT,
    RELAY_SESSION_RATE_LIMIT: procEnv.RELAY_SESSION_RATE_LIMIT,
    RELAY_LOGOUT_RATE_LIMIT: procEnv.RELAY_LOGOUT_RATE_LIMIT,
  };
}

export async function handleLambdaEvent(
  event: LambdaFunctionUrlEvent,
  envOverride?: Env,
): Promise<LambdaFunctionUrlResult> {
  const method = (event.requestContext?.http?.method ?? 'GET').toUpperCase();
  const headers = new Headers();

  if (event.headers) {
    for (const [key, value] of Object.entries(event.headers)) {
      if (typeof value === 'string') {
        headers.set(key, value);
      }
    }
  }

  // Payload Format 2.0 passes cookies in event.cookies rather than the Cookie header.
  if (Array.isArray(event.cookies) && event.cookies.length > 0 && !headers.has('cookie')) {
    headers.set('cookie', event.cookies.join('; '));
  }

  // Unconditionally overwrite cf-connecting-ip from the verified API Gateway/Lambda sourceIp
  // so direct callers cannot spoof CF-Connecting-IP against the Function URL.
  const sourceIp = event.requestContext?.http?.sourceIp?.trim();
  if (sourceIp) {
    headers.set('cf-connecting-ip', sourceIp);
  }

  const host = headers.get('x-forwarded-host') || headers.get('host') || 'auth.mlsascp.prof';
  const proto = headers.get('x-forwarded-proto') || 'https';
  const rawPath = event.rawPath || event.requestContext?.http?.path || '/';
  const query = event.rawQueryString ? `?${event.rawQueryString}` : '';
  const url = `${proto}://${host}${rawPath}${query}`;

  let body: BodyInit | undefined;
  if (method !== 'GET' && method !== 'HEAD' && typeof event.body === 'string') {
    body = event.isBase64Encoded
      ? (decodeBase64ToBytes(event.body) as unknown as BodyInit)
      : event.body;
  }

  const request = new Request(url, {
    method,
    headers,
    body,
  });

  const env = resolveEnv(envOverride);
  const res = await worker.fetch(request, env);

  const responseHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  let cookies: string[] = [];
  if (typeof responseHeaders.getSetCookie === 'function') {
    cookies = responseHeaders.getSetCookie();
  } else {
    const singleCookie = res.headers.get('set-cookie');
    if (singleCookie) {
      cookies = [singleCookie];
    }
  }

  const outHeaders: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') {
      return;
    }
    outHeaders[key] = value;
  });

  return {
    statusCode: res.status,
    headers: outHeaders,
    ...(cookies.length > 0 ? { cookies } : {}),
    body: await res.text(),
    isBase64Encoded: false,
  };
}

// AWS Lambda passes (event, context) as the two arguments to handler; never pass context as envOverride.
export async function handler(event: LambdaFunctionUrlEvent): Promise<LambdaFunctionUrlResult> {
  return handleLambdaEvent(event);
}

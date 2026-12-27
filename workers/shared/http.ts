export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Request body exceeded ${maxBytes} bytes`);
    this.name = 'PayloadTooLargeError';
  }
}

export async function readJsonBounded<T = unknown>(
  request: Request,
  maxBytes: number,
): Promise<T> {
  const clHeader = request.headers.get('Content-Length');
  if (clHeader) {
    const parsed = Number(clHeader);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  let text: string;
  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new PayloadTooLargeError(maxBytes);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    text = new TextDecoder().decode(merged);
  } else {
    text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  return JSON.parse(text) as T;
}

export function parseAllowedOrigins(raw: string | undefined): {
  allowAny: boolean;
  origins: Set<string>;
} {
  const entries = (raw ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
  return {
    allowAny: entries.includes('*'),
    origins: new Set(entries),
  };
}

export interface CorsHeaderOptions {
  allowMethods: string;
  allowHeaders: string;
  allowCredentials?: boolean;
}

export function resolveOriginCorsHeaders(
  request: Request,
  rawAllowedOrigins: string | undefined,
  options: CorsHeaderOptions,
): Record<string, string> | null {
  const origin = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
  const { allowAny, origins } = parseAllowedOrigins(rawAllowedOrigins);
  const explicitMatch = origin.length > 0 && origins.has(origin);
  if (!allowAny && !explicitMatch) {
    return null;
  }
  // Never reflect an arbitrary Origin alongside Access-Control-Allow-Credentials: true.
  const useOrigin = explicitMatch ? origin : '*';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': useOrigin,
    'Access-Control-Allow-Methods': options.allowMethods,
    'Access-Control-Allow-Headers': options.allowHeaders,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (options.allowCredentials && explicitMatch) {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export function normalizeClientIp(rawIp: string | null): string {
  const ip = (rawIp ?? '').trim().toLowerCase();
  if (!ip) return 'unknown-ip';
  if (ip.includes(':')) {
    const parts = ip.split(':').slice(0, 4);
    while (parts.length < 4) parts.push('0');
    return `${parts.join(':')}/64`;
  }
  return ip;
}

function extractCloudFrontViewerIp(rawHeader: string | null): string | null {
  const raw = (rawHeader ?? '').trim();
  if (!raw) return null;
  // IPv6 bracketed form: [2001:db8::1]:12345
  if (raw.startsWith('[')) {
    const endBracket = raw.indexOf(']');
    if (endBracket > 1) {
      return raw.slice(1, endBracket).trim() || null;
    }
    return null;
  }
  // IPv4 with port: 203.0.113.10:49152
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(raw)) {
    return raw.slice(0, raw.lastIndexOf(':'));
  }
  // IPv6 with trailing :port: 2001:db8::1:49152
  if (raw.includes(':') && /:\d{1,5}$/.test(raw)) {
    return raw.slice(0, raw.lastIndexOf(':'));
  }
  return raw;
}

const encoder = new TextEncoder();

export async function constantTimeEqualDigest(a: string, b: string): Promise<boolean> {
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: BufferSource, b: BufferSource) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(digestA, digestB);
  }
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export async function resolveClientIp(
  request: Request,
  options?: { trustCloudFrontHeaders?: boolean; originVerifySecret?: string },
): Promise<string> {
  const expectedSecret = options?.originVerifySecret?.trim() ?? '';
  const allowForwarded =
    options?.trustCloudFrontHeaders === true &&
    expectedSecret.length > 0 &&
    (await constantTimeEqualDigest(request.headers.get('X-Origin-Verify')?.trim() ?? '', expectedSecret));

  if (allowForwarded) {
    const cfViewerIpHeader = request.headers.get('X-CF-Viewer-IP')?.trim();
    if (cfViewerIpHeader) {
      return normalizeClientIp(cfViewerIpHeader);
    }
    const cfViewerIp = extractCloudFrontViewerIp(request.headers.get('CloudFront-Viewer-Address'));
    if (cfViewerIp) {
      return normalizeClientIp(cfViewerIp);
    }
    const xff = request.headers.get('X-Forwarded-For');
    if (xff) {
      const first = xff.split(',')[0]?.trim();
      if (first) {
        return normalizeClientIp(first);
      }
    }
  }
  return normalizeClientIp(request.headers.get('CF-Connecting-IP'));
}

export function parsePositiveIntEnv(
  raw: string | undefined,
  fallback: number,
  min = 1,
  max = 10_000,
): number {
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= min) {
    return Math.min(max, Math.floor(parsed));
  }
  return fallback;
}

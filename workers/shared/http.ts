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

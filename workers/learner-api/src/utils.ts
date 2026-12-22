import { ALLOWED_EDUCATOR_DOMAINS } from './allowedEducatorDomains';
import type { LearnerApiEnv } from './types';

export const DEFAULT_MIN_BENCHMARK_SAMPLE = 10;
export const D1_IN_CHUNK_SIZE = 90;
export const DEFAULT_MAX_JSON_BYTES = 524_288;

const RATE_LIMIT_MAX_KEYS = 2_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Request body exceeded ${maxBytes} bytes`);
    this.name = 'PayloadTooLargeError';
  }
}

export async function readJsonBounded<T = unknown>(
  request: Request,
  maxBytes: number = DEFAULT_MAX_JSON_BYTES,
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

export async function parseJsonBodyOrError<T = unknown>(
  request: Request,
  corsHeaders: Record<string, string>,
  maxBytes: number = DEFAULT_MAX_JSON_BYTES,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  try {
    const data = await readJsonBounded<T>(request, maxBytes);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return { ok: false, response: json({ error: 'payload_too_large' }, 413, corsHeaders) };
    }
    return { ok: false, response: json({ error: 'invalid_json' }, 400, corsHeaders) };
  }
}

export function clearRateLimitsForTests(): void {
  rateBuckets.clear();
}

export function getMinBenchmarkSample(env: LearnerApiEnv): number {
  const parsed = Number(env.MIN_BENCHMARK_SAMPLE);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : DEFAULT_MIN_BENCHMARK_SAMPLE;
}

export function parseAllowlist(raw: string | undefined): string[] {
  const defaults = [...ALLOWED_EDUCATOR_DOMAINS];
  if (!raw) return defaults;
  const entries = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return entries.length > 0 ? Array.from(new Set([...entries, ...defaults])) : defaults;
}

export function resolveCorsHeaders(request: Request, env: LearnerApiEnv): Record<string, string> | null {
  const origin = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
  const raw = env.ALLOWED_ORIGINS ?? '';
  const allowedEntries = raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowAny = allowedEntries.includes('*');
  const allowed = allowAny || (origin.length > 0 && allowedEntries.includes(origin));
  if (!allowed) {
    return null;
  }
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function json(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

function secureRandomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % maxExclusive;
}

export function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function generateInviteCode(title: string): string {
  const alpha = title.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 3) || 'MLS';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += chars[secureRandomInt(chars.length)];
  }
  return `${alpha}-${suffix}`;
}

export function extractEmailDomain(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return null;
  const domain = email.slice(at + 1).trim().toLowerCase();
  return domain || null;
}

export async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function trimBounded(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

export function isUniqueInviteCollision(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('invite_code');
}

export async function checkRateLimit(
  env: LearnerApiEnv | undefined,
  request: Request,
  bucket: string,
  subject: string | null,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP')?.trim();
  const keySubject = subject || ip;
  if (!keySubject) return true;
  const key = `${bucket}:${keySubject}`;

  if (env?.RATE_LIMITER && typeof env.RATE_LIMITER.limit === 'function') {
    const { success } = await env.RATE_LIMITER.limit({ key });
    return success;
  }

  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (rateBuckets.size >= RATE_LIMIT_MAX_KEYS) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt <= now) {
          rateBuckets.delete(k);
        }
      }
      if (rateBuckets.size >= RATE_LIMIT_MAX_KEYS) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          rateBuckets.delete(oldestKey);
        }
      }
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

export function canRevealFeedback(
  feedbackPolicy: unknown,
  dueAt: unknown,
  nowMs = Date.now(),
): boolean {
  if (feedbackPolicy === 'score_only') return false;
  if (feedbackPolicy === 'after_due_date') {
    if (typeof dueAt !== 'string' || !dueAt.trim()) return false;
    const dueMs = Date.parse(dueAt);
    return Number.isFinite(dueMs) && nowMs >= dueMs;
  }
  return feedbackPolicy === 'immediate';
}

export function redactAssignmentPayloadIfNeeded(
  rawPayload: Record<string, unknown>,
  feedbackPolicy: unknown,
  dueAt: unknown,
  options?: { mode?: unknown; hasCompletedAttempt?: boolean },
): Record<string, unknown> {
  const hideForExamBeforeSubmit =
    options?.mode === 'exam' && options?.hasCompletedAttempt === false;
  const shouldRedact =
    !canRevealFeedback(feedbackPolicy, dueAt) || hideForExamBeforeSubmit;
  if (!shouldRedact) return rawPayload;

  const cleaned: Record<string, unknown> = { ...rawPayload };
  delete cleaned.answerKey;

  const overrides = cleaned.questionOverrides;
  if (!overrides || typeof overrides !== 'object') return cleaned;
  const redactedOverrides: Record<string, unknown> = {};
  for (const [qid, rec] of Object.entries(overrides as Record<string, unknown>)) {
    if (!rec || typeof rec !== 'object') continue;
    const q = rec as Record<string, unknown>;
    const optionsArr = Array.isArray(q.options)
      ? q.options.map((opt) =>
          opt && typeof opt === 'object'
            ? { ...(opt as Record<string, unknown>), weight: 0, feedback: '' }
            : opt,
        )
      : q.options;
    redactedOverrides[qid] = { ...q, hint: '', options: optionsArr };
  }
  return { ...cleaned, questionOverrides: redactedOverrides };
}

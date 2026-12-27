import {
  PayloadTooLargeError,
  parsePositiveIntEnv,
  readJsonBounded,
  resolveClientIp,
  resolveOriginCorsHeaders,
} from '../../shared/http';
import { ALLOWED_EDUCATOR_DOMAINS } from './allowedEducatorDomains';
import type { LearnerApiEnv, RateLimiterBinding } from './types';

export { PayloadTooLargeError, parsePositiveIntEnv, readJsonBounded };

export const DEFAULT_MIN_BENCHMARK_SAMPLE = 10;
export const D1_IN_CHUNK_SIZE = 90;
export const DEFAULT_MAX_JSON_BYTES = 524_288;
export const DUE_DATE_GRACE_MS = 60_000;

const RATE_LIMIT_MAX_KEYS = 2_000;
const ipRateBuckets = new Map<string, { count: number; resetAt: number }>();
const userRateBuckets = new Map<string, { count: number; resetAt: number }>();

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
  ipRateBuckets.clear();
  userRateBuckets.clear();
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
  return resolveOriginCorsHeaders(request, env.ALLOWED_ORIGINS, {
    allowMethods: 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    allowHeaders: 'Content-Type, Authorization',
  });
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

function selectRateLimiterBinding(
  env: LearnerApiEnv | undefined,
  bucket: string,
): RateLimiterBinding | undefined {
  if (!env) return undefined;
  if (bucket === 'api-ip') {
    return env.RATE_LIMITER_API_IP ?? env.RATE_LIMITER;
  }
  if (bucket === 'gh-auth-verify' || bucket === 'gh-auth-refresh' || bucket === 'gh-auth-refresh-ip') {
    return env.RATE_LIMITER_AUTH ?? env.RATE_LIMITER;
  }
  if (bucket === 'account-delete') {
    return env.RATE_LIMITER_SENSITIVE ?? env.RATE_LIMITER;
  }
  if (
    bucket === 'attempt-bulk' ||
    bucket === 'telemetry-repo-access' ||
    bucket === 'benchmarks-contribute' ||
    bucket === 'question-resp-ip'
  ) {
    return env.RATE_LIMITER_MODERATE ?? env.RATE_LIMITER_SENSITIVE ?? env.RATE_LIMITER;
  }
  return env.RATE_LIMITER_WRITE ?? env.RATE_LIMITER;
}

export async function checkRateLimit(
  env: LearnerApiEnv | undefined,
  request: Request,
  bucket: string,
  subject: string | null,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const isUserScoped = Boolean(subject);
  const keySubject =
    subject ||
    (await resolveClientIp(request, {
      trustCloudFrontHeaders: env?.TRUST_CLOUDFRONT_VIEWER_IP === 'true',
      originVerifySecret: env?.CLOUDFRONT_ORIGIN_SECRET,
    }));
  const key = `${bucket}:${keySubject}`;
  const targetMap = isUserScoped ? userRateBuckets : ipRateBuckets;

  const now = Date.now();
  const entry = targetMap.get(key);
  if (!entry || entry.resetAt <= now) {
    if (targetMap.size >= RATE_LIMIT_MAX_KEYS) {
      for (const [k, v] of targetMap.entries()) {
        if (v.resetAt <= now) {
          targetMap.delete(k);
        }
      }
      if (targetMap.size >= RATE_LIMIT_MAX_KEYS) {
        const oldestKey = targetMap.keys().next().value;
        if (oldestKey !== undefined) {
          targetMap.delete(oldestKey);
        }
      }
    }
    targetMap.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    if (entry.count >= limit) {
      return false;
    }
    entry.count += 1;
  }

  const limiter = selectRateLimiterBinding(env, bucket);
  if (limiter && typeof limiter.limit === 'function') {
    const { success } = await limiter.limit({ key });
    return success;
  }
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
    return Number.isFinite(dueMs) && nowMs > dueMs + DUE_DATE_GRACE_MS;
  }
  return feedbackPolicy === 'immediate';
}

export function redactAssignmentPayloadIfNeeded(
  rawPayload: Record<string, unknown>,
  feedbackPolicy: unknown,
  dueAt: unknown,
  options?: {
    mode?: unknown;
    hasCompletedAttempt?: boolean;
    hasActiveAttempt?: boolean;
    hasRemainingAttempts?: boolean;
  },
): Record<string, unknown> {
  const hideForExam =
    options?.mode === 'exam' &&
    (options?.hasCompletedAttempt === false ||
      options?.hasActiveAttempt === true ||
      options?.hasRemainingAttempts === true);
  const shouldRedact = !canRevealFeedback(feedbackPolicy, dueAt) || hideForExam;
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
    redactedOverrides[qid] = {
      ...q,
      hint: '',
      difficultyRationale: '',
      options: optionsArr,
    };
  }
  return { ...cleaned, questionOverrides: redactedOverrides };
}

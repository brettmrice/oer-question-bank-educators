import { ALLOWED_EDUCATOR_DOMAINS, isVerifiedEducatorEmail } from './allowedEducatorDomains';

export { isVerifiedEducatorEmail };

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export interface LearnerApiEnv {
  DB: D1DatabaseLike;
  ALLOWED_ORIGINS?: string;
  EDUCATOR_EMAIL_ALLOWLIST?: string;
  MIN_BENCHMARK_SAMPLE?: string;
}

interface VerifiedGitHubUser {
  githubId: number;
  githubLogin: string;
  displayName: string | null;
  verifiedEmails: string[];
  isVerifiedEducator: boolean;
  educatorEmail: string | null;
}

interface AttemptItemPayload {
  questionId: string;
  disciplineCode: string;
  topicCode: string;
  guidelineCode?: string;
  selectedOption: string | null;
  correctOption?: string;
  isCorrect: boolean | null;
  timeSpentMs?: number;
}

interface AttemptUpsertBody {
  id?: string;
  kind: 'fixed' | 'adaptive';
  sourceType: 'assigned' | 'prebuilt' | 'custom' | 'adaptive';
  sourceId?: string | null;
  assignmentId?: string | null;
  title: string;
  mode: 'tutor' | 'exam';
  status: 'in_progress' | 'completed';
  totalQuestions: number;
  correctCount: number;
  scorePct?: number | null;
  adaptiveScore?: number | null;
  adaptiveTheta?: number | null;
  elapsedSeconds?: number;
  startedAt: string;
  completedAt?: string | null;
  updatedAt?: string;
  payload: Record<string, unknown>;
  items?: AttemptItemPayload[];
}

const DEFAULT_MIN_BENCHMARK_SAMPLE = 10;
const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 500;
const authCache = new Map<string, { expiresAt: number; user: VerifiedGitHubUser }>();

export function clearAuthCacheForTests(): void {
  authCache.clear();
}

function getMinBenchmarkSample(env: LearnerApiEnv): number {
  const parsed = Number(env.MIN_BENCHMARK_SAMPLE);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : DEFAULT_MIN_BENCHMARK_SAMPLE;
}

function parseAllowlist(raw: string | undefined): string[] {
  const defaults = [...ALLOWED_EDUCATOR_DOMAINS];
  if (!raw) return defaults;
  const entries = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return entries.length > 0 ? Array.from(new Set([...entries, ...defaults])) : defaults;
}

function resolveCorsHeaders(request: Request, env: LearnerApiEnv): Record<string, string> | null {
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

function json(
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

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function generateInviteCode(title: string): string {
  const alpha = title.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 3) || 'MLS';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += chars[secureRandomInt(chars.length)];
  }
  const num = String(100 + secureRandomInt(900));
  return `${alpha}-${num}-${suffix}`;
}

async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return value.slice(0, 24);
}

async function authenticateGitHub(
  request: Request,
  env: LearnerApiEnv,
  fetchFn: typeof fetch,
): Promise<VerifiedGitHubUser | null> {
  const authHeader = request.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const cacheKey = await sha256Hex(`${token}|${env.EDUCATOR_EMAIL_ALLOWLIST ?? ''}`);
  const nowMs = Date.now();
  const cached = authCache.get(cacheKey);
  if (cached) {
    if (cached.expiresAt > nowMs) {
      return cached.user;
    }
    authCache.delete(cacheKey);
  }

  const ghHeaders = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'oer-learner-api',
  };

  let userRes: Response;
  let emailsRes: Response | null = null;
  try {
    [userRes, emailsRes] = await Promise.all([
      fetchFn('https://api.github.com/user', { headers: ghHeaders }),
      fetchFn('https://api.github.com/user/emails', { headers: ghHeaders }).catch(() => null),
    ]);
  } catch {
    return null;
  }

  if (!userRes.ok) return null;
  const userData = (await userRes.json()) as {
    id?: unknown;
    login?: unknown;
    name?: unknown;
  };
  if (typeof userData.id !== 'number' || typeof userData.login !== 'string') {
    return null;
  }

  const verifiedEmails: string[] = [];
  if (emailsRes && emailsRes.ok) {
    try {
      const emailRows = (await emailsRes.json()) as Array<{
        email?: unknown;
        verified?: unknown;
      }>;
      if (Array.isArray(emailRows)) {
        for (const row of emailRows) {
          if (row?.verified === true && typeof row.email === 'string') {
            verifiedEmails.push(row.email.trim().toLowerCase());
          }
        }
      }
    } catch {
      // ignore email parse errors
    }
  }

  const allowlist = parseAllowlist(env.EDUCATOR_EMAIL_ALLOWLIST);
  const educatorEmail =
    verifiedEmails.find((e) => isVerifiedEducatorEmail(e, allowlist)) ?? null;

  const verified: VerifiedGitHubUser = {
    githubId: userData.id,
    githubLogin: userData.login,
    displayName: typeof userData.name === 'string' ? userData.name : null,
    verifiedEmails,
    isVerifiedEducator: educatorEmail !== null,
    educatorEmail,
  };

  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) {
    const oldestKey = authCache.keys().next().value;
    if (oldestKey !== undefined) {
      authCache.delete(oldestKey);
    }
  }
  authCache.set(cacheKey, { expiresAt: Date.now() + AUTH_CACHE_TTL_MS, user: verified });
  return verified;
}

async function ensureLearnerRow(db: D1DatabaseLike, user: VerifiedGitHubUser): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO learners (github_id, github_login, display_name, contribute_benchmarks, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(github_id) DO UPDATE SET
         github_login = excluded.github_login,
         display_name = COALESCE(learners.display_name, excluded.display_name),
         updated_at = excluded.updated_at`,
    )
    .bind(user.githubId, user.githubLogin, user.displayName, now)
    .run();
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function scoreBucketKey(scorePct: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(scorePct)));
  const start = Math.min(90, Math.floor(clamped / 10) * 10);
  return `${start}-${start + 10}`;
}

async function recordBenchmarksForCompletedAttempt(
  db: D1DatabaseLike,
  attemptId: string,
  body: AttemptUpsertBody,
): Promise<void> {
  // Atomically claim benchmark recording so concurrent PUTs cannot double-count.
  const claim = await db
    .prepare(`UPDATE learner_attempts SET benchmark_recorded = 1 WHERE id = ? AND benchmark_recorded = 0`)
    .bind(attemptId)
    .run();
  if ((claim.meta?.changes ?? 1) === 0) {
    return;
  }

  const now = new Date().toISOString();
  const rawItems = Array.isArray(body.items)
    ? body.items
    : Array.isArray(body.payload?.items)
      ? (body.payload.items as AttemptItemPayload[])
      : [];
  const disciplineScores = new Map<string, { correct: number; total: number }>();

  for (const item of rawItems) {
    if (!item?.questionId || !item.selectedOption) continue;
    // Never pollute global benchmarks with educator-local remixed question IDs.
    if (item.questionId.startsWith('remix_') || item.questionId.startsWith('rmx_')) continue;
    const existing = await db
      .prepare(
        `SELECT attempt_count, correct_count, total_time_ms, option_counts_json
         FROM global_question_stats WHERE question_id = ?`,
      )
      .bind(item.questionId)
      .first<{
        attempt_count: number;
        correct_count: number;
        total_time_ms: number;
        option_counts_json: string;
      }>();

    const optCounts = safeParseJson<Record<string, number>>(existing?.option_counts_json, {});
    optCounts[item.selectedOption] = (optCounts[item.selectedOption] ?? 0) + 1;
    const correctInc = item.isCorrect === true ? 1 : 0;
    const timeInc = Math.max(0, Math.round(item.timeSpentMs ?? 0));

    if (existing) {
      await db
        .prepare(
          `UPDATE global_question_stats
           SET attempt_count = attempt_count + 1,
               correct_count = correct_count + ?,
               total_time_ms = total_time_ms + ?,
               option_counts_json = ?,
               updated_at = ?
           WHERE question_id = ?`,
        )
        .bind(correctInc, timeInc, JSON.stringify(optCounts), now, item.questionId)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO global_question_stats
             (question_id, discipline_code, topic_code, attempt_count, correct_count, total_time_ms, option_counts_json, updated_at)
           VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .bind(
          item.questionId,
          item.disciplineCode || 'UNKNOWN',
          item.topicCode || 'UNKNOWN',
          correctInc,
          timeInc,
          JSON.stringify(optCounts),
          now,
        )
        .run();
    }

    const disc = item.disciplineCode || 'UNKNOWN';
    const dEntry = disciplineScores.get(disc) ?? { correct: 0, total: 0 };
    dEntry.total += 1;
    dEntry.correct += correctInc;
    disciplineScores.set(disc, dEntry);
  }

  const updateBucket = async (bucketKey: string, bucketType: string, scorePct: number) => {
    const existing = await db
      .prepare(
        `SELECT attempt_count, score_sum, histogram_json FROM global_bucket_stats WHERE bucket_key = ?`,
      )
      .bind(bucketKey)
      .first<{ attempt_count: number; score_sum: number; histogram_json: string }>();
    const histogram = safeParseJson<Record<string, number>>(existing?.histogram_json, {});
    const bKey = scoreBucketKey(scorePct);
    histogram[bKey] = (histogram[bKey] ?? 0) + 1;
    if (existing) {
      await db
        .prepare(
          `UPDATE global_bucket_stats
           SET attempt_count = attempt_count + 1,
               score_sum = score_sum + ?,
               histogram_json = ?,
               updated_at = ?
           WHERE bucket_key = ?`,
        )
        .bind(scorePct, JSON.stringify(histogram), now, bucketKey)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO global_bucket_stats
             (bucket_key, bucket_type, attempt_count, score_sum, histogram_json, updated_at)
           VALUES (?, ?, 1, ?, ?, ?)`,
        )
        .bind(bucketKey, bucketType, scorePct, JSON.stringify(histogram), now)
        .run();
    }
  };

  const overallScore =
    typeof body.scorePct === 'number' && Number.isFinite(body.scorePct)
      ? body.scorePct
      : body.totalQuestions > 0
        ? (body.correctCount / body.totalQuestions) * 100
        : null;

  if (overallScore !== null) {
    if (body.kind === 'adaptive' && body.sourceId) {
      const adaptivePct =
        typeof body.adaptiveScore === 'number' && Number.isFinite(body.adaptiveScore)
          ? Number(Math.max(0, Math.min(100, (body.adaptiveScore / 999) * 100)).toFixed(2))
          : overallScore;
      await updateBucket(`adaptive:${body.sourceId}`, 'adaptive', adaptivePct);
    } else if (body.sourceType === 'prebuilt' && body.sourceId) {
      await updateBucket(`prebuilt:${body.sourceId}`, 'prebuilt', overallScore);
    }
  }

  for (const [disc, counts] of disciplineScores.entries()) {
    if (counts.total > 0) {
      await updateBucket(`discipline:${disc}`, 'discipline', (counts.correct / counts.total) * 100);
    }
  }
}

async function upsertAttemptRecord(
  db: D1DatabaseLike,
  user: VerifiedGitHubUser,
  attemptId: string,
  body: AttemptUpsertBody,
): Promise<{ ok: true; autoSharedCourseIds: string[] } | { ok: false; error: string; status: number }> {
  const now = new Date().toISOString();
  const updatedAt = body.updatedAt ?? now;

  const existing = await db
    .prepare(
      `SELECT learner_github_id, status, benchmark_recorded FROM learner_attempts WHERE id = ?`,
    )
    .bind(attemptId)
    .first<{ learner_github_id: number; status: string; benchmark_recorded: number }>();

  if (existing && existing.learner_github_id !== user.githubId) {
    return { ok: false, error: 'forbidden', status: 403 };
  }

  // Enforce server-side max_attempts for assigned quizzes when starting or completing.
  if (body.assignmentId && (!existing || (existing.status !== 'completed' && body.status === 'completed'))) {
    const asg = await db
      .prepare(`SELECT max_attempts FROM assignments WHERE id = ?`)
      .bind(body.assignmentId)
      .first<{ max_attempts: number | null }>();
    if (asg && typeof asg.max_attempts === 'number' && asg.max_attempts > 0) {
      const countRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM learner_attempts
           WHERE assignment_id = ? AND learner_github_id = ? AND status = 'completed' AND id != ?`,
        )
        .bind(body.assignmentId, user.githubId, attemptId)
        .first<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) >= asg.max_attempts) {
        return { ok: false, error: 'max_attempts_reached', status: 409 };
      }
    }
  }

  const scorePct =
    body.status === 'in_progress'
      ? null
      : typeof body.scorePct === 'number'
        ? body.scorePct
        : body.totalQuestions > 0
          ? Number(((body.correctCount / body.totalQuestions) * 100).toFixed(2))
          : null;

  const payloadJson = JSON.stringify(body.payload ?? {});

  await db
    .prepare(
      `INSERT INTO learner_attempts
         (id, learner_github_id, kind, source_type, source_id, assignment_id, title, mode, status,
          total_questions, correct_count, score_pct, adaptive_score, adaptive_theta, elapsed_seconds,
          benchmark_recorded, started_at, completed_at, updated_at, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         source_type = excluded.source_type,
         source_id = excluded.source_id,
         assignment_id = excluded.assignment_id,
         title = excluded.title,
         mode = excluded.mode,
         status = excluded.status,
         total_questions = excluded.total_questions,
         correct_count = excluded.correct_count,
         score_pct = excluded.score_pct,
         adaptive_score = excluded.adaptive_score,
         adaptive_theta = excluded.adaptive_theta,
         elapsed_seconds = excluded.elapsed_seconds,
         started_at = excluded.started_at,
         completed_at = excluded.completed_at,
         updated_at = excluded.updated_at,
         payload_json = excluded.payload_json
       WHERE learner_attempts.learner_github_id = excluded.learner_github_id`,
    )
    .bind(
      attemptId,
      user.githubId,
      body.kind,
      body.sourceType,
      body.sourceId ?? null,
      body.assignmentId ?? null,
      body.title,
      body.mode,
      body.status,
      body.totalQuestions,
      body.correctCount,
      scorePct,
      body.adaptiveScore ?? null,
      body.adaptiveTheta ?? null,
      Math.max(0, Math.round(body.elapsedSeconds ?? 0)),
      body.startedAt,
      body.completedAt ?? null,
      updatedAt,
      payloadJson,
    )
    .run();

  const autoSharedCourseIds: string[] = [];

  if (body.status === 'completed') {
    // Auto-share assigned quiz attempts if learner is actively enrolled in that assignment's course.
    if (body.assignmentId) {
      const assignmentRow = await db
        .prepare(
          `SELECT a.id, a.course_id
           FROM assignments a
           JOIN enrollments e ON e.course_id = a.course_id
           WHERE a.id = ? AND e.learner_github_id = ? AND e.status = 'active'`,
        )
        .bind(body.assignmentId, user.githubId)
        .first<{ id: string; course_id: string }>();
      if (assignmentRow) {
        const shareId = randomId('shr');
        await db
          .prepare(
            `INSERT INTO shared_attempts (id, attempt_id, course_id, learner_github_id, assignment_id, shared_at, share_source)
             VALUES (?, ?, ?, ?, ?, ?, 'assignment')
             ON CONFLICT(attempt_id, course_id) DO NOTHING`,
          )
          .bind(shareId, attemptId, assignmentRow.course_id, user.githubId, assignmentRow.id, now)
          .run();
        autoSharedCourseIds.push(assignmentRow.course_id);
      }
    }

    // Record anonymous global benchmarks if opted in (default) and not yet recorded.
    const alreadyRecorded = existing?.benchmark_recorded === 1;
    if (!alreadyRecorded) {
      const learnerPref = await db
        .prepare(`SELECT contribute_benchmarks FROM learners WHERE github_id = ?`)
        .bind(user.githubId)
        .first<{ contribute_benchmarks: number }>();
      const optedIn = (learnerPref?.contribute_benchmarks ?? 1) === 1;
      if (optedIn) {
        await recordBenchmarksForCompletedAttempt(db, attemptId, body);
      }
    }
  }

  return { ok: true, autoSharedCourseIds };
}

function isValidAttemptBody(body: AttemptUpsertBody | null): body is AttemptUpsertBody {
  if (!body || typeof body !== 'object') return false;
  if (body.kind !== 'fixed' && body.kind !== 'adaptive') return false;
  if (!['assigned', 'prebuilt', 'custom', 'adaptive'].includes(body.sourceType)) return false;
  if (body.mode !== 'tutor' && body.mode !== 'exam') return false;
  if (body.status !== 'in_progress' && body.status !== 'completed') return false;
  if (typeof body.title !== 'string' || !body.title.trim()) return false;
  if (typeof body.totalQuestions !== 'number' || !Number.isFinite(body.totalQuestions) || body.totalQuestions < 0) return false;
  if (typeof body.correctCount !== 'number' || !Number.isFinite(body.correctCount) || body.correctCount < 0) return false;
  if (typeof body.startedAt !== 'string' || !body.startedAt.trim()) return false;
  return true;
}

function redactAssignmentPayloadIfNeeded(
  rawPayload: Record<string, unknown>,
  feedbackPolicy: unknown,
  dueAt: unknown,
): Record<string, unknown> {
  const isScoreOnly = feedbackPolicy === 'score_only';
  const isBeforeDueDate =
    feedbackPolicy === 'after_due_date' &&
    (typeof dueAt !== 'string' || !dueAt.trim() || !Number.isFinite(Date.parse(dueAt)) || Date.now() < Date.parse(dueAt));
  if (!isScoreOnly && !isBeforeDueDate) return rawPayload;
  const overrides = rawPayload.questionOverrides;
  if (!overrides || typeof overrides !== 'object') return rawPayload;
  const redactedOverrides: Record<string, unknown> = {};
  for (const [qid, rec] of Object.entries(overrides as Record<string, unknown>)) {
    if (!rec || typeof rec !== 'object') continue;
    const q = rec as Record<string, unknown>;
    const options = Array.isArray(q.options)
      ? q.options.map((opt) =>
          opt && typeof opt === 'object'
            ? { ...(opt as Record<string, unknown>), weight: 0, feedback: '' }
            : opt,
        )
      : q.options;
    redactedOverrides[qid] = { ...q, hint: '', options };
  }
  return { ...rawPayload, questionOverrides: redactedOverrides };
}

function isUniqueInviteCollision(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('invite_code');
}

export async function handleLearnerApiRequest(
  request: Request,
  env: LearnerApiEnv,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const corsHeaders = resolveCorsHeaders(request, env);

  if (request.method === 'GET' && path === '/health') {
    if (request.headers.get('Origin') && !corsHeaders) {
      return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return json(
      { ok: true, service: 'oer-learner-api' },
      200,
      corsHeaders ?? { 'Access-Control-Allow-Origin': '*' },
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

  try {

  // --- Public / edge-cacheable Anonymous Global Benchmarks ---
  if (request.method === 'POST' && path === '/api/benchmarks/questions') {
    const body = (await request.json().catch(() => null)) as { questionIds?: unknown } | null;
    const rawIds = Array.isArray(body?.questionIds) ? body.questionIds : [];
    const questionIds = Array.from(
      new Set(rawIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)),
    ).slice(0, 250);
    const minSample = getMinBenchmarkSample(env);
    const results: Record<
      string,
      {
        insufficientSample: boolean;
        attemptCount: number;
        correctPct?: number;
        avgTimeMs?: number;
        optionPcts?: Record<string, number>;
      }
    > = {};

    const rowMap = new Map<
      string,
      {
        question_id: string;
        attempt_count: number;
        correct_count: number;
        total_time_ms: number;
        option_counts_json: string;
      }
    >();
    const chunkSize = 100;
    for (let i = 0; i < questionIds.length; i += chunkSize) {
      const chunk = questionIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const { results: rows } = await env.DB.prepare(
        `SELECT question_id, attempt_count, correct_count, total_time_ms, option_counts_json
         FROM global_question_stats WHERE question_id IN (${placeholders})`,
      )
        .bind(...chunk)
        .all<{
          question_id: string;
          attempt_count: number;
          correct_count: number;
          total_time_ms: number;
          option_counts_json: string;
        }>();
      for (const r of rows) {
        rowMap.set(r.question_id, r);
      }
    }

    for (const qId of questionIds) {
      const row = rowMap.get(qId);
      if (!row || row.attempt_count < minSample) {
        results[qId] = {
          insufficientSample: true,
          attemptCount: row?.attempt_count ?? 0,
        };
      } else {
        const optionCounts = safeParseJson<Record<string, number>>(row.option_counts_json, {});
        const optionPcts: Record<string, number> = {};
        for (const [opt, count] of Object.entries(optionCounts)) {
          optionPcts[opt] = Number(((count / row.attempt_count) * 100).toFixed(1));
        }
        results[qId] = {
          insufficientSample: false,
          attemptCount: row.attempt_count,
          correctPct: Number(((row.correct_count / row.attempt_count) * 100).toFixed(1)),
          avgTimeMs: Math.round(row.total_time_ms / row.attempt_count),
          optionPcts,
        };
      }
    }

    return json(
      { minSample, questions: results },
      200,
      corsHeaders,
      { 'Cache-Control': 'public, max-age=600' },
    );
  }

  if (request.method === 'GET' && path === '/api/benchmarks/summary') {
    const minSample = getMinBenchmarkSample(env);
    const { results: rows } = await env.DB.prepare(
      `SELECT bucket_key, bucket_type, attempt_count, score_sum, histogram_json FROM global_bucket_stats`,
    ).all<{
      bucket_key: string;
      bucket_type: string;
      attempt_count: number;
      score_sum: number;
      histogram_json: string;
    }>();

    const disciplines: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};
    const prebuilts: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};
    const adaptives: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};

    for (const row of rows) {
      if (row.attempt_count < minSample) continue;
      const entry = {
        attemptCount: row.attempt_count,
        meanPct: Number((row.score_sum / row.attempt_count).toFixed(1)),
        histogram: safeParseJson<Record<string, number>>(row.histogram_json, {}),
      };
      if (row.bucket_type === 'discipline') {
        disciplines[row.bucket_key.replace(/^discipline:/, '')] = entry;
      } else if (row.bucket_type === 'prebuilt') {
        prebuilts[row.bucket_key.replace(/^prebuilt:/, '')] = entry;
      } else if (row.bucket_type === 'adaptive') {
        adaptives[row.bucket_key.replace(/^adaptive:/, '')] = entry;
      }
    }

    return json(
      { minSample, disciplines, prebuilts, adaptives },
      200,
      corsHeaders,
      { 'Cache-Control': 'public, max-age=600' },
    );
  }

  // --- Authenticated Routes ---
  const user = await authenticateGitHub(request, env, fetchFn);
  if (!user) {
    return json({ error: 'unauthorized' }, 401, corsHeaders);
  }
  await ensureLearnerRow(env.DB, user);

  // GET /api/me
  if (request.method === 'GET' && path === '/api/me') {
    const profile = await env.DB.prepare(
      `SELECT github_id, github_login, display_name, contribute_benchmarks, daily_goal_json, updated_at
       FROM learners WHERE github_id = ?`,
    )
      .bind(user.githubId)
      .first<{
        github_id: number;
        github_login: string;
        display_name: string | null;
        contribute_benchmarks: number;
        daily_goal_json: string | null;
        updated_at: string;
      }>();

    return json(
      {
        githubId: user.githubId,
        githubLogin: user.githubLogin,
        displayName: profile?.display_name ?? user.displayName,
        contributeBenchmarks: (profile?.contribute_benchmarks ?? 1) === 1,
        dailyGoal: safeParseJson(profile?.daily_goal_json, { questionsPerDay: 20 }),
        isVerifiedEducator: user.isVerifiedEducator,
        educatorEmail: user.educatorEmail,
      },
      200,
      corsHeaders,
    );
  }

  // PATCH /api/me/settings
  if (request.method === 'PATCH' && path === '/api/me/settings') {
    const body = (await request.json().catch(() => ({}))) as {
      contributeBenchmarks?: boolean;
      displayName?: string | null;
      dailyGoal?: Record<string, unknown>;
    };
    const now = new Date().toISOString();
    const current = await env.DB.prepare(
      `SELECT contribute_benchmarks, display_name, daily_goal_json FROM learners WHERE github_id = ?`,
    )
      .bind(user.githubId)
      .first<{
        contribute_benchmarks: number;
        display_name: string | null;
        daily_goal_json: string | null;
      }>();

    const nextContribute =
      typeof body.contributeBenchmarks === 'boolean'
        ? body.contributeBenchmarks
          ? 1
          : 0
        : (current?.contribute_benchmarks ?? 1);
    const nextDisplayName =
      body.displayName !== undefined ? body.displayName : (current?.display_name ?? null);
    const nextGoal =
      body.dailyGoal !== undefined
        ? JSON.stringify(body.dailyGoal)
        : (current?.daily_goal_json ?? null);

    await env.DB.prepare(
      `UPDATE learners
       SET contribute_benchmarks = ?, display_name = ?, daily_goal_json = ?, updated_at = ?
       WHERE github_id = ?`,
    )
      .bind(nextContribute, nextDisplayName, nextGoal, now, user.githubId)
      .run();

    return json(
      {
        contributeBenchmarks: nextContribute === 1,
        displayName: nextDisplayName,
        dailyGoal: safeParseJson(nextGoal, { questionsPerDay: 20 }),
      },
      200,
      corsHeaders,
    );
  }

  // GET /api/attempts
  if (request.method === 'GET' && path === '/api/attempts') {
    const { results } = await env.DB.prepare(
      `SELECT id, kind, source_type, source_id, assignment_id, title, mode, status,
              total_questions, correct_count, score_pct, adaptive_score, adaptive_theta,
              elapsed_seconds, started_at, completed_at, updated_at, payload_json
       FROM learner_attempts
       WHERE learner_github_id = ?
       ORDER BY updated_at DESC
       LIMIT 500`,
    )
      .bind(user.githubId)
      .all<Record<string, unknown>>();

    const { results: shareRows } = await env.DB.prepare(
      `SELECT s.id, s.attempt_id, s.course_id, s.assignment_id, s.shared_at, s.share_source, c.title AS course_title
       FROM shared_attempts s
       JOIN courses c ON c.id = s.course_id
       WHERE s.learner_github_id = ?`,
    )
      .bind(user.githubId)
      .all<{
        id: string;
        attempt_id: string;
        course_id: string;
        assignment_id: string | null;
        shared_at: string;
        share_source: string;
        course_title: string;
      }>();

    const sharesByAttempt = new Map<string, typeof shareRows>();
    for (const s of shareRows) {
      const list = sharesByAttempt.get(s.attempt_id) ?? [];
      list.push(s);
      sharesByAttempt.set(s.attempt_id, list);
    }

    const attempts = results.map((row) => ({
      id: row.id,
      kind: row.kind,
      sourceType: row.source_type,
      sourceId: row.source_id,
      assignmentId: row.assignment_id,
      title: row.title,
      mode: row.mode,
      status: row.status,
      totalQuestions: row.total_questions,
      correctCount: row.correct_count,
      scorePct: row.score_pct,
      adaptiveScore: row.adaptive_score,
      adaptiveTheta: row.adaptive_theta,
      elapsedSeconds: row.elapsed_seconds,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      updatedAt: row.updated_at,
      payload: safeParseJson(row.payload_json, {}),
      shares: (sharesByAttempt.get(row.id as string) ?? []).map((s) => ({
        shareId: s.id,
        courseId: s.course_id,
        courseTitle: s.course_title,
        assignmentId: s.assignment_id,
        sharedAt: s.shared_at,
        shareSource: s.share_source,
      })),
    }));

    return json({ attempts }, 200, corsHeaders);
  }

  // PUT /api/attempts/:id
  const attemptMatch = path.match(/^\/api\/attempts\/([^/]+)$/);
  if (attemptMatch && request.method === 'PUT') {
    const attemptId = decodeURIComponent(attemptMatch[1]);
    const body = (await request.json().catch(() => null)) as AttemptUpsertBody | null;
    if (!isValidAttemptBody(body)) {
      return json({ error: 'invalid_attempt_payload' }, 400, corsHeaders);
    }
    const result = await upsertAttemptRecord(env.DB, user, attemptId, body);
    if (!result.ok) {
      return json({ error: result.error }, result.status, corsHeaders);
    }
    return json({ ok: true, id: attemptId, autoSharedCourseIds: result.autoSharedCourseIds }, 200, corsHeaders);
  }

  // DELETE /api/attempts/:id
  if (attemptMatch && request.method === 'DELETE') {
    const attemptId = decodeURIComponent(attemptMatch[1]);
    const row = await env.DB.prepare(
      `SELECT learner_github_id, assignment_id FROM learner_attempts WHERE id = ?`,
    )
      .bind(attemptId)
      .first<{ learner_github_id: number; assignment_id: string | null }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) {
      return json({ error: 'forbidden' }, 403, corsHeaders);
    }
    if (row.assignment_id) {
      return json({ error: 'cannot_delete_assigned_submission' }, 409, corsHeaders);
    }
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM shared_attempts WHERE attempt_id = ?`).bind(attemptId),
      env.DB.prepare(`DELETE FROM learner_attempts WHERE id = ?`).bind(attemptId),
    ]);
    return json({ ok: true }, 200, corsHeaders);
  }

  // POST /api/attempts/bulk-import
  if (request.method === 'POST' && path === '/api/attempts/bulk-import') {
    const body = (await request.json().catch(() => null)) as { attempts?: AttemptUpsertBody[] } | null;
    const list = Array.isArray(body?.attempts) ? body.attempts : [];
    let imported = 0;
    for (const item of list.slice(0, 100)) {
      if (!item?.id || !isValidAttemptBody(item)) continue;
      const res = await upsertAttemptRecord(env.DB, user, item.id, item);
      if (res.ok) imported += 1;
    }
    return json({ ok: true, imported }, 200, corsHeaders);
  }

  // POST /api/enrollments/join
  if (request.method === 'POST' && path === '/api/enrollments/join') {
    const body = (await request.json().catch(() => null)) as {
      inviteCode?: string;
      courseDisplayName?: string;
      studentIdentifier?: string;
    } | null;
    const code = (body?.inviteCode ?? '').trim().toUpperCase();
    if (!code) return json({ error: 'missing_invite_code' }, 400, corsHeaders);

    const course = await env.DB.prepare(
      `SELECT id, title, term, educator_login, archived FROM courses WHERE invite_code = ?`,
    )
      .bind(code)
      .first<{ id: string; title: string; term: string | null; educator_login: string; archived: number }>();
    if (!course || course.archived === 1) {
      return json({ error: 'course_not_found' }, 404, corsHeaders);
    }

    const now = new Date().toISOString();
    const id = randomId('enr');
    await env.DB.prepare(
      `INSERT INTO enrollments (id, course_id, learner_github_id, course_display_name, student_identifier, status, joined_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)
       ON CONFLICT(course_id, learner_github_id) DO UPDATE SET
         status = 'active',
         course_display_name = COALESCE(excluded.course_display_name, enrollments.course_display_name),
         student_identifier = COALESCE(excluded.student_identifier, enrollments.student_identifier)`,
    )
      .bind(
        id,
        course.id,
        user.githubId,
        body?.courseDisplayName?.trim() || null,
        body?.studentIdentifier?.trim() || null,
        now,
      )
      .run();

    return json(
      {
        ok: true,
        course: {
          id: course.id,
          title: course.title,
          term: course.term,
          educatorLogin: course.educator_login,
        },
      },
      200,
      corsHeaders,
    );
  }

  // GET /api/enrollments
  if (request.method === 'GET' && path === '/api/enrollments') {
    const { results: enrollments } = await env.DB.prepare(
      `SELECT e.id AS enrollment_id, e.course_id, e.course_display_name, e.student_identifier,
              e.status, e.joined_at, c.title AS course_title, c.term, c.educator_login, c.invite_code
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.learner_github_id = ? AND e.status = 'active' AND c.archived = 0
       ORDER BY e.joined_at DESC`,
    )
      .bind(user.githubId)
      .all<Record<string, unknown>>();

    const enriched = [];
    for (const enr of enrollments) {
      const { results: assignments } = await env.DB.prepare(
        `SELECT id, course_id, title, description, mode, time_limit_seconds, max_attempts,
                due_at, feedback_policy, payload_json, created_at
         FROM assignments WHERE course_id = ? ORDER BY created_at DESC`,
      )
        .bind(enr.course_id)
        .all<Record<string, unknown>>();

      const { results: shared } = await env.DB.prepare(
        `SELECT s.id AS share_id, s.attempt_id, s.assignment_id, s.shared_at, s.share_source,
                a.title, a.score_pct, a.correct_count, a.total_questions, a.completed_at, a.status
         FROM shared_attempts s
         JOIN learner_attempts a ON a.id = s.attempt_id
         WHERE s.course_id = ? AND s.learner_github_id = ?
         ORDER BY s.shared_at DESC`,
      )
        .bind(enr.course_id, user.githubId)
        .all<Record<string, unknown>>();

      enriched.push({
        enrollmentId: enr.enrollment_id,
        courseId: enr.course_id,
        courseTitle: enr.course_title,
        term: enr.term,
        educatorLogin: enr.educator_login,
        courseDisplayName: enr.course_display_name,
        studentIdentifier: enr.student_identifier,
        joinedAt: enr.joined_at,
        assignments: assignments.map((a) => ({
          id: a.id,
          courseId: a.course_id,
          title: a.title,
          description: a.description,
          mode: a.mode,
          timeLimitSeconds: a.time_limit_seconds,
          maxAttempts: a.max_attempts,
          dueAt: a.due_at,
          feedbackPolicy: a.feedback_policy,
          payload: redactAssignmentPayloadIfNeeded(
            safeParseJson<Record<string, unknown>>(a.payload_json, {}),
            a.feedback_policy,
            a.due_at,
          ),
          createdAt: a.created_at,
        })),
        sharedAttempts: shared.map((s) => ({
          shareId: s.share_id,
          attemptId: s.attempt_id,
          assignmentId: s.assignment_id,
          sharedAt: s.shared_at,
          shareSource: s.share_source,
          title: s.title,
          scorePct: s.score_pct,
          correctCount: s.correct_count,
          totalQuestions: s.total_questions,
          completedAt: s.completed_at,
          status: s.status,
        })),
      });
    }

    return json({ enrollments: enriched }, 200, corsHeaders);
  }

  // PATCH / DELETE /api/enrollments/:id
  const enrollmentMatch = path.match(/^\/api\/enrollments\/([^/]+)$/);
  if (enrollmentMatch && request.method === 'PATCH') {
    const enrollmentId = decodeURIComponent(enrollmentMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      courseDisplayName?: string | null;
      studentIdentifier?: string | null;
    };
    const row = await env.DB.prepare(
      `SELECT learner_github_id FROM enrollments WHERE id = ?`,
    )
      .bind(enrollmentId)
      .first<{ learner_github_id: number }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) return json({ error: 'forbidden' }, 403, corsHeaders);

    await env.DB.prepare(
      `UPDATE enrollments SET course_display_name = ?, student_identifier = ? WHERE id = ?`,
    )
      .bind(body.courseDisplayName ?? null, body.studentIdentifier ?? null, enrollmentId)
      .run();
    return json({ ok: true }, 200, corsHeaders);
  }

  if (enrollmentMatch && request.method === 'DELETE') {
    const enrollmentId = decodeURIComponent(enrollmentMatch[1]);
    const revokeShares = url.searchParams.get('revokeShares') === '1';
    const row = await env.DB.prepare(
      `SELECT learner_github_id, course_id FROM enrollments WHERE id = ?`,
    )
      .bind(enrollmentId)
      .first<{ learner_github_id: number; course_id: string }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) return json({ error: 'forbidden' }, 403, corsHeaders);

    await env.DB.batch([
      env.DB.prepare(`UPDATE enrollments SET status = 'unlinked' WHERE id = ?`).bind(enrollmentId),
      ...(revokeShares
        ? [
            env.DB.prepare(
              `DELETE FROM shared_attempts
               WHERE course_id = ? AND learner_github_id = ? AND share_source = 'manual'`,
            ).bind(row.course_id, user.githubId),
          ]
        : []),
    ]);
    return json({ ok: true }, 200, corsHeaders);
  }

  // POST /api/shares
  if (request.method === 'POST' && path === '/api/shares') {
    const body = (await request.json().catch(() => null)) as {
      attemptIds?: string[];
      courseIds?: string[];
    } | null;
    const attemptIds = Array.isArray(body?.attemptIds) ? body.attemptIds : [];
    const courseIds = Array.isArray(body?.courseIds) ? body.courseIds : [];
    if (attemptIds.length === 0 || courseIds.length === 0) {
      return json({ error: 'missing_ids' }, 400, corsHeaders);
    }

    const now = new Date().toISOString();
    let created = 0;

    for (const attemptId of attemptIds) {
      const attempt = await env.DB.prepare(
        `SELECT id, learner_github_id, assignment_id, status FROM learner_attempts WHERE id = ?`,
      )
        .bind(attemptId)
        .first<{ id: string; learner_github_id: number; assignment_id: string | null; status: string }>();
      if (!attempt || attempt.learner_github_id !== user.githubId || attempt.status !== 'completed') continue;

      for (const courseId of courseIds) {
        const enrolled = await env.DB.prepare(
          `SELECT id FROM enrollments WHERE course_id = ? AND learner_github_id = ? AND status = 'active'`,
        )
          .bind(courseId, user.githubId)
          .first<{ id: string }>();
        if (!enrolled) continue;

        const ins = await env.DB.prepare(
          `INSERT INTO shared_attempts (id, attempt_id, course_id, learner_github_id, assignment_id, shared_at, share_source)
           VALUES (?, ?, ?, ?, ?, ?, 'manual')
           ON CONFLICT(attempt_id, course_id) DO NOTHING`,
        )
          .bind(randomId('shr'), attempt.id, courseId, user.githubId, attempt.assignment_id, now)
          .run();
        if ((ins.meta?.changes ?? 0) > 0) {
          created += 1;
        }
      }
    }

    return json({ ok: true, created }, 200, corsHeaders);
  }

  // DELETE /api/shares/:shareId
  const shareMatch = path.match(/^\/api\/shares\/([^/]+)$/);
  if (shareMatch && request.method === 'DELETE') {
    const shareId = decodeURIComponent(shareMatch[1]);
    const row = await env.DB.prepare(
      `SELECT learner_github_id, share_source FROM shared_attempts WHERE id = ?`,
    )
      .bind(shareId)
      .first<{ learner_github_id: number; share_source: string }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) return json({ error: 'forbidden' }, 403, corsHeaders);
    if (row.share_source === 'assignment') {
      return json({ error: 'cannot_unshare_assigned_attempt' }, 409, corsHeaders);
    }
    await env.DB.prepare(`DELETE FROM shared_attempts WHERE id = ?`).bind(shareId).run();
    return json({ ok: true }, 200, corsHeaders);
  }

  // --- Educator Course & Assignment Routes (server-side *.edu / allowlist gate) ---
  if (path.startsWith('/api/educator/')) {
    if (!user.isVerifiedEducator || !user.educatorEmail) {
      return json(
        {
          error: 'educator_verification_required',
          message:
            'Course creation and management require a verified .edu or allowlisted GitHub email address.',
        },
        403,
        corsHeaders,
      );
    }

    // GET /api/educator/courses
    if (request.method === 'GET' && path === '/api/educator/courses') {
      const { results } = await env.DB.prepare(
        `SELECT c.id, c.title, c.term, c.invite_code, c.archived, c.created_at,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS learner_count,
                (SELECT COUNT(*) FROM assignments a WHERE a.course_id = c.id) AS assignment_count,
                (SELECT COUNT(*) FROM shared_attempts s WHERE s.course_id = c.id) AS shared_attempt_count
         FROM courses c
         WHERE c.educator_github_id = ?
         ORDER BY c.archived ASC, c.created_at DESC`,
      )
        .bind(user.githubId)
        .all<Record<string, unknown>>();

      return json(
        {
          courses: results.map((c) => ({
            id: c.id,
            title: c.title,
            term: c.term,
            inviteCode: c.invite_code,
            archived: c.archived === 1,
            createdAt: c.created_at,
            learnerCount: c.learner_count ?? 0,
            assignmentCount: c.assignment_count ?? 0,
            sharedAttemptCount: c.shared_attempt_count ?? 0,
          })),
        },
        200,
        corsHeaders,
      );
    }

    // POST /api/educator/courses
    if (request.method === 'POST' && path === '/api/educator/courses') {
      const body = (await request.json().catch(() => null)) as {
        title?: string;
        term?: string | null;
      } | null;
      const title = (body?.title ?? '').trim();
      if (!title) return json({ error: 'missing_title' }, 400, corsHeaders);

      const id = randomId('crs');
      const now = new Date().toISOString();
      let inviteCode = '';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        inviteCode = generateInviteCode(title);
        try {
          await env.DB.prepare(
            `INSERT INTO courses (id, educator_github_id, educator_login, educator_email, title, term, invite_code, archived, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          )
            .bind(
              id,
              user.githubId,
              user.githubLogin,
              user.educatorEmail,
              title,
              body?.term?.trim() || null,
              inviteCode,
              now,
            )
            .run();
          break;
        } catch (err) {
          if (attempt === 4 || !isUniqueInviteCollision(err)) {
            throw err;
          }
        }
      }

      return json(
        {
          course: {
            id,
            title,
            term: body?.term?.trim() || null,
            inviteCode,
            archived: false,
            createdAt: now,
            learnerCount: 0,
            assignmentCount: 0,
            sharedAttemptCount: 0,
          },
        },
        201,
        corsHeaders,
      );
    }

    // PATCH /api/educator/courses/:id
    const courseMatch = path.match(/^\/api\/educator\/courses\/([^/]+)$/);
    if (courseMatch && request.method === 'PATCH') {
      const courseId = decodeURIComponent(courseMatch[1]);
      const course = await env.DB.prepare(
        `SELECT id, educator_github_id, title, term, invite_code, archived FROM courses WHERE id = ?`,
      )
        .bind(courseId)
        .first<{
          id: string;
          educator_github_id: number;
          title: string;
          term: string | null;
          invite_code: string;
          archived: number;
        }>();
      if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
      if (course.educator_github_id !== user.githubId) {
        return json({ error: 'forbidden' }, 403, corsHeaders);
      }
      const body = (await request.json().catch(() => ({}))) as {
        title?: string;
        term?: string | null;
        archived?: boolean;
        rotateInviteCode?: boolean;
      };
      const nextTitle = body.title?.trim() || course.title;
      const nextTerm = body.term !== undefined ? body.term : course.term;
      const nextArchived =
        typeof body.archived === 'boolean' ? (body.archived ? 1 : 0) : course.archived;
      let nextInvite = course.invite_code;
      if (body.rotateInviteCode) {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          nextInvite = generateInviteCode(nextTitle);
          try {
            await env.DB.prepare(
              `UPDATE courses SET title = ?, term = ?, invite_code = ?, archived = ? WHERE id = ?`,
            )
              .bind(nextTitle, nextTerm, nextInvite, nextArchived, courseId)
              .run();
            break;
          } catch (err) {
            if (attempt === 4 || !isUniqueInviteCollision(err)) {
              throw err;
            }
          }
        }
      } else {
        await env.DB.prepare(
          `UPDATE courses SET title = ?, term = ?, invite_code = ?, archived = ? WHERE id = ?`,
        )
          .bind(nextTitle, nextTerm, nextInvite, nextArchived, courseId)
          .run();
      }

      return json(
        {
          id: courseId,
          title: nextTitle,
          term: nextTerm,
          inviteCode: nextInvite,
          archived: nextArchived === 1,
        },
        200,
        corsHeaders,
      );
    }

    // GET /api/educator/courses/:id/roster
    const rosterMatch = path.match(/^\/api\/educator\/courses\/([^/]+)\/roster$/);
    if (rosterMatch && request.method === 'GET') {
      const courseId = decodeURIComponent(rosterMatch[1]);
      const course = await env.DB.prepare(
        `SELECT educator_github_id, archived FROM courses WHERE id = ?`,
      )
        .bind(courseId)
        .first<{ educator_github_id: number; archived: number }>();
      if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
      if (course.educator_github_id !== user.githubId) {
        return json({ error: 'forbidden' }, 403, corsHeaders);
      }
      if (course.archived === 1) {
        return json({ error: 'course_archived' }, 409, corsHeaders);
      }

      const { results: learners } = await env.DB.prepare(
        `SELECT e.id AS enrollment_id, e.learner_github_id, e.course_display_name, e.student_identifier,
                e.joined_at, l.github_login, l.display_name
         FROM enrollments e
         JOIN learners l ON l.github_id = e.learner_github_id
         WHERE e.course_id = ? AND e.status = 'active'
         ORDER BY COALESCE(e.course_display_name, l.github_login) ASC`,
      )
        .bind(courseId)
        .all<Record<string, unknown>>();

      const { results: assignments } = await env.DB.prepare(
        `SELECT id, course_id, title, description, mode, time_limit_seconds, max_attempts,
                due_at, feedback_policy, payload_json, created_at
         FROM assignments WHERE course_id = ? ORDER BY created_at DESC`,
      )
        .bind(courseId)
        .all<Record<string, unknown>>();

      return json(
        {
          learners: learners.map((l) => ({
            enrollmentId: l.enrollment_id,
            githubId: l.learner_github_id,
            githubLogin: l.github_login,
            courseDisplayName: l.course_display_name || l.display_name || l.github_login,
            studentIdentifier: l.student_identifier || '',
            joinedAt: l.joined_at,
          })),
          assignments: assignments.map((a) => ({
            id: a.id,
            courseId: a.course_id,
            title: a.title,
            description: a.description,
            mode: a.mode,
            timeLimitSeconds: a.time_limit_seconds,
            maxAttempts: a.max_attempts,
            dueAt: a.due_at,
            feedbackPolicy: a.feedback_policy,
            payload: redactAssignmentPayloadIfNeeded(
            safeParseJson<Record<string, unknown>>(a.payload_json, {}),
            a.feedback_policy,
            a.due_at,
          ),
            createdAt: a.created_at,
          })),
        },
        200,
        corsHeaders,
      );
    }

    // POST /api/educator/courses/:id/assignments
    const assignMatch = path.match(/^\/api\/educator\/courses\/([^/]+)\/assignments$/);
    if (assignMatch && request.method === 'POST') {
      const courseId = decodeURIComponent(assignMatch[1]);
      const course = await env.DB.prepare(
        `SELECT educator_github_id, archived FROM courses WHERE id = ?`,
      )
        .bind(courseId)
        .first<{ educator_github_id: number; archived: number }>();
      if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
      if (course.educator_github_id !== user.githubId) {
        return json({ error: 'forbidden' }, 403, corsHeaders);
      }
      if (course.archived === 1) {
        return json({ error: 'course_archived' }, 409, corsHeaders);
      }
      const body = (await request.json().catch(() => null)) as {
        title?: string;
        description?: string;
        mode?: 'tutor' | 'exam';
        timeLimitSeconds?: number | null;
        maxAttempts?: number | null;
        dueAt?: string | null;
        feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
        payload?: Record<string, unknown>;
      } | null;
      if (!body?.title?.trim()) return json({ error: 'missing_title' }, 400, corsHeaders);

      const id = randomId('asg');
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO assignments
           (id, course_id, title, description, mode, time_limit_seconds, max_attempts, due_at, feedback_policy, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          courseId,
          body.title.trim(),
          body.description?.trim() || null,
          body.mode === 'tutor' ? 'tutor' : 'exam',
          body.timeLimitSeconds ?? null,
          body.maxAttempts ?? null,
          body.dueAt ?? null,
          body.feedbackPolicy ?? 'immediate',
          JSON.stringify(body.payload ?? {}),
          now,
        )
        .run();

      return json(
        {
          assignment: {
            id,
            courseId,
            title: body.title.trim(),
            description: body.description?.trim() || null,
            mode: body.mode === 'tutor' ? 'tutor' : 'exam',
            timeLimitSeconds: body.timeLimitSeconds ?? null,
            maxAttempts: body.maxAttempts ?? null,
            dueAt: body.dueAt ?? null,
            feedbackPolicy: body.feedbackPolicy ?? 'immediate',
            payload: body.payload ?? {},
            createdAt: now,
          },
        },
        201,
        corsHeaders,
      );
    }

    // PATCH / DELETE /api/educator/assignments/:id
    const singleAssignMatch = path.match(/^\/api\/educator\/assignments\/([^/]+)$/);
    if (singleAssignMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
      const assignmentId = decodeURIComponent(singleAssignMatch[1]);
      const row = await env.DB.prepare(
        `SELECT a.id, c.educator_github_id
         FROM assignments a JOIN courses c ON c.id = a.course_id
         WHERE a.id = ?`,
      )
        .bind(assignmentId)
        .first<{ id: string; educator_github_id: number }>();
      if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
      if (row.educator_github_id !== user.githubId) {
        return json({ error: 'forbidden' }, 403, corsHeaders);
      }
      if (request.method === 'DELETE') {
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM shared_attempts WHERE assignment_id = ?`).bind(assignmentId),
          env.DB.prepare(`UPDATE learner_attempts SET assignment_id = NULL WHERE assignment_id = ?`).bind(assignmentId),
          env.DB.prepare(`DELETE FROM assignments WHERE id = ?`).bind(assignmentId),
        ]);
        return json({ ok: true }, 200, corsHeaders);
      }
      const body = (await request.json().catch(() => ({}))) as {
        title?: string;
        dueAt?: string | null;
        maxAttempts?: number | null;
        feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
      };
      if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
        return json({ error: 'missing_title' }, 400, corsHeaders);
      }
      const current = await env.DB.prepare(
        `SELECT title, due_at, max_attempts, feedback_policy FROM assignments WHERE id = ?`,
      )
        .bind(assignmentId)
        .first<{
          title: string;
          due_at: string | null;
          max_attempts: number | null;
          feedback_policy: string;
        }>();
      if (!current) return json({ error: 'not_found' }, 404, corsHeaders);
      const nextTitle = body.title !== undefined ? body.title.trim() : current.title;
      const nextDueAt = Object.prototype.hasOwnProperty.call(body, 'dueAt')
        ? (body.dueAt ?? null)
        : current.due_at;
      const nextMaxAttempts = Object.prototype.hasOwnProperty.call(body, 'maxAttempts')
        ? (body.maxAttempts ?? null)
        : current.max_attempts;
      const nextFeedbackPolicy = body.feedbackPolicy ?? current.feedback_policy;

      await env.DB.prepare(
        `UPDATE assignments
         SET title = ?, due_at = ?, max_attempts = ?, feedback_policy = ?
         WHERE id = ?`,
      )
        .bind(nextTitle, nextDueAt, nextMaxAttempts, nextFeedbackPolicy, assignmentId)
        .run();
      return json(
        {
          ok: true,
          assignment: {
            id: assignmentId,
            title: nextTitle,
            dueAt: nextDueAt,
            maxAttempts: nextMaxAttempts,
            feedbackPolicy: nextFeedbackPolicy,
          },
        },
        200,
        corsHeaders,
      );
    }

    // GET /api/educator/courses/:id/attempts (STRICTLY ONLY shared_attempts for this course)
    const courseAttemptsMatch = path.match(/^\/api\/educator\/courses\/([^/]+)\/attempts$/);
    if (courseAttemptsMatch && request.method === 'GET') {
      const courseId = decodeURIComponent(courseAttemptsMatch[1]);
      const course = await env.DB.prepare(
        `SELECT educator_github_id, archived FROM courses WHERE id = ?`,
      )
        .bind(courseId)
        .first<{ educator_github_id: number; archived: number }>();
      if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
      if (course.educator_github_id !== user.githubId) {
        return json({ error: 'forbidden' }, 403, corsHeaders);
      }
      if (course.archived === 1) {
        return json({ error: 'course_archived' }, 409, corsHeaders);
      }

      const { results } = await env.DB.prepare(
        `SELECT s.id AS share_id, s.share_source, s.shared_at, s.assignment_id,
                a.id AS attempt_id, a.learner_github_id, a.kind, a.source_type, a.title, a.mode,
                a.status, a.total_questions, a.correct_count, a.score_pct, a.adaptive_score,
                a.elapsed_seconds, a.completed_at, a.payload_json,
                l.github_login, l.display_name, e.course_display_name, e.student_identifier, e.status AS enrollment_status
         FROM shared_attempts s
         JOIN learner_attempts a ON a.id = s.attempt_id
         JOIN learners l ON l.github_id = a.learner_github_id
         LEFT JOIN enrollments e ON e.course_id = s.course_id AND e.learner_github_id = a.learner_github_id
         WHERE s.course_id = ?
           AND (s.share_source = 'assignment' OR e.status = 'active')
         ORDER BY s.shared_at DESC`,
      )
        .bind(courseId)
        .all<Record<string, unknown>>();

      return json(
        {
          attempts: results.map((r) => ({
            shareId: r.share_id,
            shareSource: r.share_source,
            sharedAt: r.shared_at,
            assignmentId: r.assignment_id,
            attemptId: r.attempt_id,
            learnerGithubId: r.learner_github_id,
            githubLogin: r.github_login,
            courseDisplayName: r.course_display_name || r.display_name || r.github_login,
            studentIdentifier: r.student_identifier || '',
            kind: r.kind,
            sourceType: r.source_type,
            title: r.title,
            mode: r.mode,
            status: r.status,
            totalQuestions: r.total_questions,
            correctCount: r.correct_count,
            scorePct: r.score_pct,
            adaptiveScore: r.adaptive_score,
            elapsedSeconds: r.elapsed_seconds,
            completedAt: r.completed_at,
            payload: safeParseJson(r.payload_json, {}),
          })),
        },
        200,
        corsHeaders,
      );
    }
  }

  return json({ error: 'not_found' }, 404, corsHeaders);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'unhandled_error',
        path,
        method: request.method,
        message: err instanceof Error ? err.message : String(err),
      }),
    );
    return json({ error: 'internal_error' }, 500, corsHeaders);
  }
}

export default {
  async fetch(request: Request, env: LearnerApiEnv): Promise<Response> {
    return handleLearnerApiRequest(request, env);
  },
};

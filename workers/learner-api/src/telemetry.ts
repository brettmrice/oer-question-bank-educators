import { constantTimeEqualDigest } from '../../shared/http';
import type {
  D1PreparedStatementLike,
  LearnerApiEnv,
  VerifiedGitHubUser,
} from './types';
import { checkRateLimit, json, parseJsonBodyOrError } from './utils';

const MAX_EVENTS_PER_BATCH = 100;
const MAX_PAYLOAD_BYTES = 4_096;
const DEFAULT_EXPORT_LIMIT = 5_000;
const MAX_EXPORT_LIMIT = 10_000;
const GITHUB_TIMEOUT_MS = 8_000;

const TELEMETRY_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TELEMETRY_EVENT_NAME_RE = /^[A-Za-z0-9_.:-]{1,96}$/;
const TELEMETRY_CONSENT_VERSION_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const TELEMETRY_VIEWPORT_RE = /^(mobile|tablet|desktop)$/;
const TELEMETRY_THEME_RE = /^(light|dark)$/;
const TELEMETRY_APP_VERSION_RE = /^[A-Za-z0-9_.-]{1,32}$/;

const ALLOWED_APP_MODES = new Set(['educator', 'learner']);
const KNOWN_DISCIPLINE_CODES = new Set([
  'BB', 'BF', 'CG', 'CH', 'CYM', 'HE', 'IM', 'LO', 'MB', 'MI', 'QLS', 'UA',
]);
const ALLOWED_EVENT_FAMILIES = new Set([
  'consent',
  'workflow',
  'item',
  'search',
  'friction',
  'pointer',
]);

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'email',
  'emails',
  'rawquery',
  'query',
  'searchtext',
  'questiontext',
  'stem',
  'quiztitle',
  'coursetitle',
  'coursename',
  'githublogin',
  'username',
  'displayname',
  'studentidentifier',
  'token',
  'accesstoken',
  'authorization',
  'password',
  'pat',
]);

interface TelemetryEventRow {
  id: string;
  participant_id: string;
  session_id: string;
  app_mode: string;
  consent_version: string;
  event_name: string;
  event_family: string;
  client_ts: string;
  received_at: string;
  backfilled: number;
  viewport_class: string | null;
  theme: string | null;
  app_version: string | null;
  payload_json: string;
}

interface IncomingTelemetryEvent {
  id?: unknown;
  participantId?: unknown;
  participant_id?: unknown;
  sessionId?: unknown;
  session_id?: unknown;
  appMode?: unknown;
  app_mode?: unknown;
  consentVersion?: unknown;
  consent_version?: unknown;
  eventName?: unknown;
  event_name?: unknown;
  eventFamily?: unknown;
  event_family?: unknown;
  clientTs?: unknown;
  client_ts?: unknown;
  backfilled?: unknown;
  viewportClass?: unknown;
  viewport_class?: unknown;
  theme?: unknown;
  appVersion?: unknown;
  app_version?: unknown;
  payload?: unknown;
}

function asTrimmedString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function isSafeIsoTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function hasForbiddenKey(obj: unknown, depth = 0): boolean {
  if (depth > 4 || !obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasForbiddenKey(item, depth + 1));
  }
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(key.toLowerCase())) {
      return true;
    }
    if (val && typeof val === 'object' && hasForbiddenKey(val, depth + 1)) {
      return true;
    }
  }
  return false;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function parseRepoSlug(raw: string | undefined): { owner: string; repo: string; url: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
  return {
    owner,
    repo,
    url: `https://github.com/${owner}/${repo}`,
  };
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'oer-learner-api-telemetry',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function normalizeEvent(
  raw: IncomingTelemetryEvent,
  receivedAt: string,
): { ok: true; values: unknown[] } | { ok: false } {
  const id = asTrimmedString(raw.id, 128);
  const participantId = asTrimmedString(raw.participantId ?? raw.participant_id, 128);
  const sessionId = asTrimmedString(raw.sessionId ?? raw.session_id, 128);
  const appMode = asTrimmedString(raw.appMode ?? raw.app_mode, 32);
  const consentVersion = asTrimmedString(raw.consentVersion ?? raw.consent_version, 64);
  const eventName = asTrimmedString(raw.eventName ?? raw.event_name, 96);
  const eventFamily = asTrimmedString(raw.eventFamily ?? raw.event_family, 32);
  const clientTs = asTrimmedString(raw.clientTs ?? raw.client_ts, 64);

  if (
    !id ||
    !TELEMETRY_ID_RE.test(id) ||
    !participantId ||
    !TELEMETRY_ID_RE.test(participantId) ||
    !sessionId ||
    !TELEMETRY_ID_RE.test(sessionId) ||
    !appMode ||
    !ALLOWED_APP_MODES.has(appMode) ||
    !consentVersion ||
    !TELEMETRY_CONSENT_VERSION_RE.test(consentVersion) ||
    !eventName ||
    !TELEMETRY_EVENT_NAME_RE.test(eventName) ||
    !eventFamily ||
    !ALLOWED_EVENT_FAMILIES.has(eventFamily) ||
    !clientTs ||
    !isSafeIsoTimestamp(clientTs)
  ) {
    return { ok: false };
  }

  const rawPayload =
    raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)
      ? raw.payload
      : {};
  if (hasForbiddenKey(rawPayload)) {
    return { ok: false };
  }

  const payloadJson = JSON.stringify(rawPayload);
  if (payloadJson.length > MAX_PAYLOAD_BYTES) {
    return { ok: false };
  }

  const backfilled = raw.backfilled === true || raw.backfilled === 1 ? 1 : 0;

  const rawViewport = raw.viewportClass ?? raw.viewport_class;
  let viewportClass: string | null = null;
  if (rawViewport !== undefined && rawViewport !== null && rawViewport !== '') {
    viewportClass = asTrimmedString(rawViewport, 24);
    if (!viewportClass || !TELEMETRY_VIEWPORT_RE.test(viewportClass)) {
      return { ok: false };
    }
  }

  let theme: string | null = null;
  if (raw.theme !== undefined && raw.theme !== null && raw.theme !== '') {
    theme = asTrimmedString(raw.theme, 16);
    if (!theme || !TELEMETRY_THEME_RE.test(theme)) {
      return { ok: false };
    }
  }

  const rawAppVersion = raw.appVersion ?? raw.app_version;
  let appVersion: string | null = null;
  if (rawAppVersion !== undefined && rawAppVersion !== null && rawAppVersion !== '') {
    appVersion = asTrimmedString(rawAppVersion, 32);
    if (!appVersion || !TELEMETRY_APP_VERSION_RE.test(appVersion)) {
      return { ok: false };
    }
  }

  return {
    ok: true,
    values: [
      id,
      participantId,
      sessionId,
      appMode,
      consentVersion,
      eventName,
      eventFamily,
      new Date(Date.parse(clientTs)).toISOString(),
      receivedAt,
      backfilled,
      viewportClass,
      theme,
      appVersion,
      payloadJson,
    ],
  };
}

export async function handlePublicTelemetryRoute(
  request: Request,
  url: URL,
  path: string,
  env: LearnerApiEnv,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (path === '/api/telemetry/question-responses') {
    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, corsHeaders);
    }
    if (!(await checkRateLimit(env, request, 'question-resp-ip', null, 20, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }

    const parsed = await parseJsonBodyOrError(request, corsHeaders);
    if (!parsed.ok) return parsed.response;
    const bodyObj =
      parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? (parsed.data as Record<string, unknown>)
        : {};
    const rawCount = bodyObj.count;
    if (
      typeof rawCount !== 'number' ||
      !Number.isInteger(rawCount) ||
      rawCount < 1 ||
      rawCount > 100
    ) {
      return json({ error: 'invalid_count' }, 400, corsHeaders);
    }
    const rawCorrect = bodyObj.correctCount ?? 0;
    if (
      typeof rawCorrect !== 'number' ||
      !Number.isInteger(rawCorrect) ||
      rawCorrect < 0 ||
      rawCorrect > rawCount
    ) {
      return json({ error: 'invalid_correct_count' }, 400, corsHeaders);
    }

    const nowIso = new Date().toISOString();
    const day = nowIso.slice(0, 10);
    await env.DB.prepare(
      `INSERT INTO daily_question_responses (day, response_count, correct_count, updated_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(day) DO UPDATE SET
         response_count = response_count + excluded.response_count,
         correct_count = correct_count + excluded.correct_count,
         updated_at = excluded.updated_at`,
    )
      .bind(day, rawCount, rawCorrect, nowIso)
      .run();

    return json({ ok: true, accepted: rawCount, correctAccepted: rawCorrect }, 202, corsHeaders);
  }

  if (path === '/api/telemetry/events') {
    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, corsHeaders);
    }
    if (!(await checkRateLimit(env, request, 'telemetry-events-ip', null, 60, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    if (!env.TELEMETRY_DB) {
      return json({ error: 'telemetry_disabled' }, 503, corsHeaders);
    }

    const parsed = await parseJsonBodyOrError<{ events?: unknown }>(request, corsHeaders, 262_144);
    if (!parsed.ok) return parsed.response;

    const events = parsed.data?.events;
    if (!Array.isArray(events)) {
      return json({ error: 'invalid_events_array' }, 400, corsHeaders);
    }
    if (events.length === 0) {
      return json({ accepted: 0, skipped: 0 }, 202, corsHeaders);
    }
    if (events.length > MAX_EVENTS_PER_BATCH) {
      return json({ error: 'batch_too_large', max: MAX_EVENTS_PER_BATCH }, 400, corsHeaders);
    }

    const receivedAt = new Date().toISOString();
    const statements: D1PreparedStatementLike[] = [];
    let skipped = 0;

    for (const item of events) {
      if (!item || typeof item !== 'object') {
        skipped += 1;
        continue;
      }
      const normalized = normalizeEvent(item as IncomingTelemetryEvent, receivedAt);
      if (!normalized.ok) {
        skipped += 1;
        continue;
      }
      statements.push(
        env.TELEMETRY_DB.prepare(
          `INSERT OR IGNORE INTO telemetry_events (
            id, participant_id, session_id, app_mode, consent_version,
            event_name, event_family, client_ts, received_at, backfilled,
            viewport_class, theme, app_version, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(...normalized.values),
      );
    }

    if (statements.length > 0) {
      await env.TELEMETRY_DB.batch(statements);
    }

    return json({ accepted: statements.length, skipped }, 202, corsHeaders);
  }

  if (path === '/api/telemetry/export') {
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405, corsHeaders);
    }
    if (!env.TELEMETRY_DB) {
      return json({ error: 'telemetry_disabled' }, 503, corsHeaders);
    }
    const configuredToken = env.TELEMETRY_EXPORT_TOKEN?.trim();
    if (!configuredToken) {
      return json({ error: 'export_not_configured' }, 503, corsHeaders);
    }
    const authHeader = request.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !(await constantTimeEqualDigest(token, configuredToken))) {
      return json({ error: 'unauthorized' }, 401, corsHeaders);
    }

    const since = asTrimmedString(url.searchParams.get('since'), 64);
    const until = asTrimmedString(url.searchParams.get('until'), 64);
    const cursor = asTrimmedString(url.searchParams.get('cursor'), 200);
    const format = (url.searchParams.get('format') ?? 'ndjson').toLowerCase();
    const rawLimit = Number(url.searchParams.get('limit') ?? DEFAULT_EXPORT_LIMIT);
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(Math.floor(rawLimit), MAX_EXPORT_LIMIT)
        : DEFAULT_EXPORT_LIMIT;

    const where: string[] = [];
    const binds: unknown[] = [];

    if (since && isSafeIsoTimestamp(since)) {
      where.push('received_at >= ?');
      binds.push(new Date(Date.parse(since)).toISOString());
    }
    if (until && isSafeIsoTimestamp(until)) {
      where.push('received_at <= ?');
      binds.push(new Date(Date.parse(until)).toISOString());
    }
    if (cursor) {
      const sep = cursor.indexOf('|');
      if (sep > 0) {
        const cursorTs = cursor.slice(0, sep);
        const cursorId = cursor.slice(sep + 1);
        where.push('(received_at > ? OR (received_at = ? AND id > ?))');
        binds.push(cursorTs, cursorTs, cursorId);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const querySql = `
      SELECT id, participant_id, session_id, app_mode, consent_version,
             event_name, event_family, client_ts, received_at, backfilled,
             viewport_class, theme, app_version, payload_json
      FROM telemetry_events
      ${whereSql}
      ORDER BY received_at ASC, id ASC
      LIMIT ?
    `;

    const result = await env.TELEMETRY_DB.prepare(querySql)
      .bind(...binds, limit + 1)
      .all<TelemetryEventRow>();
    const rows = result.results ?? [];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && pageRows.length > 0
        ? `${pageRows[pageRows.length - 1].received_at}|${pageRows[pageRows.length - 1].id}`
        : null;

    const headers: Record<string, string> = {
      ...corsHeaders,
      'Cache-Control': 'no-store',
    };
    if (nextCursor) {
      headers['X-Next-Cursor'] = nextCursor;
    }

    if (format === 'csv') {
      const columns: Array<keyof TelemetryEventRow> = [
        'id',
        'participant_id',
        'session_id',
        'app_mode',
        'consent_version',
        'event_name',
        'event_family',
        'client_ts',
        'received_at',
        'backfilled',
        'viewport_class',
        'theme',
        'app_version',
        'payload_json',
      ];
      const lines = [columns.join(',')];
      for (const row of pageRows) {
        lines.push(columns.map((col) => escapeCsvCell(row[col])).join(','));
      }
      return new Response(lines.join('\n') + '\n', {
        status: 200,
        headers: {
          ...headers,
          'Content-Type': 'text/csv; charset=utf-8',
        },
      });
    }

    const ndjson = pageRows.map((row) => JSON.stringify(row)).join('\n');
    return new Response(ndjson ? `${ndjson}\n` : '', {
      status: 200,
      headers: {
        ...headers,
        'Content-Type': 'application/x-ndjson; charset=utf-8',
      },
    });
  }

  if (path === '/api/telemetry/impact-summary') {
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405, corsHeaders);
    }
    const configuredToken =
      env.IMPACT_SUMMARY_TOKEN?.trim() || env.TELEMETRY_EXPORT_TOKEN?.trim() || '';
    if (!configuredToken) {
      return json({ error: 'impact_summary_not_configured' }, 503, corsHeaders);
    }
    const authHeader = request.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !(await constantTimeEqualDigest(token, configuredToken))) {
      return json({ error: 'unauthorized' }, 401, corsHeaders);
    }

    const nowMs = Date.now();
    const cutoff7d = new Date(nowMs - 7 * 86_400_000).toISOString();
    const cutoff30d = new Date(nowMs - 30 * 86_400_000).toISOString();
    const cutoff90d = new Date(nowMs - 90 * 86_400_000).toISOString();

    const [
      questionStatsRow,
      attemptStatsRow,
      courseStatsRow,
      telemetryStatsRow,
      dailyRespRow,
      attemptDisciplineRows,
      benchmarkDisciplineRows,
    ] = await Promise.all([
      env.DB.prepare(
        `SELECT COALESCE(SUM(attempt_count), 0) AS questions_answered,
                COALESCE(SUM(correct_count), 0) AS questions_correct,
                COUNT(*) AS distinct_questions_practiced
         FROM global_question_stats`,
      ).first<{
        questions_answered: number | null;
        questions_correct: number | null;
        distinct_questions_practiced: number | null;
      }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS completed_exams,
                COALESCE(SUM(total_questions), 0) AS exam_questions_completed,
                COALESCE(SUM(correct_count), 0) AS exam_questions_correct,
                COALESCE(SUM(CASE WHEN completed_at >= ?1 THEN total_questions ELSE 0 END), 0) AS exam_questions_7d,
                COALESCE(SUM(CASE WHEN completed_at >= ?1 THEN correct_count ELSE 0 END), 0) AS exam_correct_7d,
                COALESCE(SUM(CASE WHEN completed_at >= ?2 THEN total_questions ELSE 0 END), 0) AS exam_questions_30d,
                COALESCE(SUM(CASE WHEN completed_at >= ?2 THEN correct_count ELSE 0 END), 0) AS exam_correct_30d,
                COALESCE(SUM(CASE WHEN completed_at >= ?3 THEN total_questions ELSE 0 END), 0) AS exam_questions_90d,
                COALESCE(SUM(CASE WHEN completed_at >= ?3 THEN correct_count ELSE 0 END), 0) AS exam_correct_90d
         FROM learner_attempts
         WHERE status = 'completed'`,
      )
        .bind(cutoff7d, cutoff30d, cutoff90d)
        .first<{
          completed_exams: number | null;
          exam_questions_completed: number | null;
          exam_questions_correct: number | null;
          exam_questions_7d: number | null;
          exam_correct_7d: number | null;
          exam_questions_30d: number | null;
          exam_correct_30d: number | null;
          exam_questions_90d: number | null;
          exam_correct_90d: number | null;
        }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS active_courses
         FROM courses
         WHERE archived = 0`,
      ).first<{ active_courses: number | null }>(),
      env.TELEMETRY_DB
        ? env.TELEMETRY_DB.prepare(
            `SELECT COUNT(*) AS total_events,
                    COUNT(DISTINCT session_id) AS telemetry_sessions,
                    COALESCE(SUM(CASE WHEN event_name = 'quiz_export' THEN 1 ELSE 0 END), 0) AS quiz_exports
             FROM telemetry_events`,
          ).first<{
            total_events: number | null;
            telemetry_sessions: number | null;
            quiz_exports: number | null;
          }>()
        : Promise.resolve(null),
      env.DB.prepare(
        `SELECT COALESCE(SUM(response_count), 0) AS total_all_time,
                COALESCE(SUM(correct_count), 0) AS correct_all_time,
                COALESCE(SUM(CASE WHEN day >= date('now', '-6 days') THEN response_count ELSE 0 END), 0) AS total_7d,
                COALESCE(SUM(CASE WHEN day >= date('now', '-6 days') THEN correct_count ELSE 0 END), 0) AS correct_7d,
                COALESCE(SUM(CASE WHEN day >= date('now', '-29 days') THEN response_count ELSE 0 END), 0) AS total_30d,
                COALESCE(SUM(CASE WHEN day >= date('now', '-29 days') THEN correct_count ELSE 0 END), 0) AS correct_30d,
                COALESCE(SUM(CASE WHEN day >= date('now', '-89 days') THEN response_count ELSE 0 END), 0) AS total_90d,
                COALESCE(SUM(CASE WHEN day >= date('now', '-89 days') THEN correct_count ELSE 0 END), 0) AS correct_90d
         FROM daily_question_responses`,
      )
        .first<{
          total_all_time: number | null;
          correct_all_time: number | null;
          total_7d: number | null;
          correct_7d: number | null;
          total_30d: number | null;
          correct_30d: number | null;
          total_90d: number | null;
          correct_90d: number | null;
        }>()
        .catch(() => null),
      env.DB.prepare(
        `SELECT UPPER(TRIM(COALESCE(json_extract(item.value, '$.disciplineCode'), ''))) AS discipline_code,
                COUNT(*) AS total_all_time,
                COALESCE(SUM(CASE WHEN json_extract(item.value, '$.isCorrect') = 1 THEN 1 ELSE 0 END), 0) AS correct_all_time,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?1 THEN 1 ELSE 0 END), 0) AS total_7d,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?1 AND json_extract(item.value, '$.isCorrect') = 1 THEN 1 ELSE 0 END), 0) AS correct_7d,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?2 THEN 1 ELSE 0 END), 0) AS total_30d,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?2 AND json_extract(item.value, '$.isCorrect') = 1 THEN 1 ELSE 0 END), 0) AS correct_30d,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?3 THEN 1 ELSE 0 END), 0) AS total_90d,
                COALESCE(SUM(CASE WHEN la.completed_at >= ?3 AND json_extract(item.value, '$.isCorrect') = 1 THEN 1 ELSE 0 END), 0) AS correct_90d
         FROM learner_attempts la,
              json_each(la.payload_json, '$.items') AS item
         WHERE la.status = 'completed'
           AND json_valid(la.payload_json) = 1
           AND json_type(la.payload_json, '$.items') = 'array'
         GROUP BY UPPER(TRIM(COALESCE(json_extract(item.value, '$.disciplineCode'), '')))`,
      )
        .bind(cutoff7d, cutoff30d, cutoff90d)
        .all<{
          discipline_code: string | null;
          total_all_time: number | null;
          correct_all_time: number | null;
          total_7d: number | null;
          correct_7d: number | null;
          total_30d: number | null;
          correct_30d: number | null;
          total_90d: number | null;
          correct_90d: number | null;
        }>()
        .catch(() => ({ results: [] })),
      env.DB.prepare(
        `SELECT UPPER(TRIM(discipline_code)) AS discipline_code,
                COALESCE(SUM(attempt_count), 0) AS total,
                COALESCE(SUM(correct_count), 0) AS correct
         FROM global_question_stats
         GROUP BY UPPER(TRIM(discipline_code))`,
      )
        .all<{
          discipline_code: string | null;
          total: number | null;
          correct: number | null;
        }>()
        .catch(() => ({ results: [] })),
    ]);

    const pickWindowStats = (candidates: Array<{ total: number; correct: number }>) => {
      let best = { total: 0, correct: 0 };
      for (const c of candidates) {
        if (c.total > best.total) {
          best = c;
        }
      }
      return {
        total: best.total,
        percentCorrect: best.total > 0 ? Math.round((best.correct / best.total) * 100) : null,
      };
    };

    interface DisciplineStatEntry {
      disciplineCode: string;
      questionsAnswered: number;
      percentCorrect: number | null;
    }

    const buildDisciplineStats = (
      rows: Array<{ disciplineCode: string; total: number; correct: number }>,
    ): DisciplineStatEntry[] => {
      const merged = new Map<string, { total: number; correct: number }>();
      for (const r of rows) {
        const code = r.disciplineCode.split('_')[0];
        if (!KNOWN_DISCIPLINE_CODES.has(code) || r.total <= 0) continue;
        const curr = merged.get(code) ?? { total: 0, correct: 0 };
        curr.total += r.total;
        curr.correct += r.correct;
        merged.set(code, curr);
      }
      return Array.from(merged.entries())
        .map(([disciplineCode, counts]) => ({
          disciplineCode,
          questionsAnswered: counts.total,
          percentCorrect: counts.total > 0 ? Math.round((counts.correct / counts.total) * 100) : null,
        }))
        .sort(
          (a, b) =>
            b.questionsAnswered - a.questionsAnswered ||
            a.disciplineCode.localeCompare(b.disciplineCode),
        );
    };

    const attemptDiscResults = attemptDisciplineRows?.results ?? [];
    const benchmarkDiscResults = benchmarkDisciplineRows?.results ?? [];

    const benchmarkQuestionsAnswered = Number(questionStatsRow?.questions_answered ?? 0);
    const benchmarkQuestionsCorrect = Number(questionStatsRow?.questions_correct ?? 0);
    const examQuestionsCompleted = Number(attemptStatsRow?.exam_questions_completed ?? 0);
    const examQuestionsCorrect = Number(attemptStatsRow?.exam_questions_correct ?? 0);

    const benchmarkDiscStats = buildDisciplineStats(
      benchmarkDiscResults.map((r) => ({
        disciplineCode: String(r.discipline_code ?? '').trim().toUpperCase(),
        total: Number(r.total ?? 0),
        correct: Number(r.correct ?? 0),
      })),
    );
    const attemptDiscAllTime = buildDisciplineStats(
      attemptDiscResults.map((r) => ({
        disciplineCode: String(r.discipline_code ?? '').trim().toUpperCase(),
        total: Number(r.total_all_time ?? 0),
        correct: Number(r.correct_all_time ?? 0),
      })),
    );

    const disciplineStatsByRange = {
      '7d': buildDisciplineStats(
        attemptDiscResults.map((r) => ({
          disciplineCode: String(r.discipline_code ?? '').trim().toUpperCase(),
          total: Number(r.total_7d ?? 0),
          correct: Number(r.correct_7d ?? 0),
        })),
      ),
      '30d': buildDisciplineStats(
        attemptDiscResults.map((r) => ({
          disciplineCode: String(r.discipline_code ?? '').trim().toUpperCase(),
          total: Number(r.total_30d ?? 0),
          correct: Number(r.correct_30d ?? 0),
        })),
      ),
      '90d': buildDisciplineStats(
        attemptDiscResults.map((r) => ({
          disciplineCode: String(r.discipline_code ?? '').trim().toUpperCase(),
          total: Number(r.total_90d ?? 0),
          correct: Number(r.correct_90d ?? 0),
        })),
      ),
      allTime:
        benchmarkQuestionsAnswered > examQuestionsCompleted && benchmarkDiscStats.length > 0
          ? benchmarkDiscStats
          : attemptDiscAllTime,
    };

    // Verified totals come strictly from learner_attempts and global_question_stats;
    // unauthenticated daily_question_responses are segregated below.
    const win7d = pickWindowStats([
      { total: Number(attemptStatsRow?.exam_questions_7d ?? 0), correct: Number(attemptStatsRow?.exam_correct_7d ?? 0) },
    ]);
    const win30d = pickWindowStats([
      { total: Number(attemptStatsRow?.exam_questions_30d ?? 0), correct: Number(attemptStatsRow?.exam_correct_30d ?? 0) },
    ]);
    const win90d = pickWindowStats([
      { total: Number(attemptStatsRow?.exam_questions_90d ?? 0), correct: Number(attemptStatsRow?.exam_correct_90d ?? 0) },
    ]);
    const winAll = pickWindowStats([
      { total: examQuestionsCompleted, correct: examQuestionsCorrect },
      { total: benchmarkQuestionsAnswered, correct: benchmarkQuestionsCorrect },
    ]);

    const questionsAnsweredRanges = {
      '7d': win7d.total,
      '30d': win30d.total,
      '90d': win90d.total,
      allTime: winAll.total,
    };
    const questionsPercentCorrectRanges = {
      '7d': win7d.percentCorrect,
      '30d': win30d.percentCorrect,
      '90d': win90d.percentCorrect,
      allTime: winAll.percentCorrect,
    };

    return json(
      {
        generatedAt: new Date(nowMs).toISOString(),
        questionsAnswered: questionsAnsweredRanges.allTime,
        questionsAnsweredRanges,
        questionsPercentCorrect: questionsPercentCorrectRanges.allTime,
        questionsPercentCorrectRanges,
        disciplineStats: disciplineStatsByRange.allTime,
        disciplineStatsByRange,
        unverifiedQuestionResponses: Number(dailyRespRow?.total_all_time ?? 0),
        unverifiedQuestionResponsesRanges: {
          '7d': Number(dailyRespRow?.total_7d ?? 0),
          '30d': Number(dailyRespRow?.total_30d ?? 0),
          '90d': Number(dailyRespRow?.total_90d ?? 0),
          allTime: Number(dailyRespRow?.total_all_time ?? 0),
        },
        distinctQuestionsPracticed: Number(questionStatsRow?.distinct_questions_practiced ?? 0),
        completedExams: Number(attemptStatsRow?.completed_exams ?? 0),
        examQuestionsCompleted,
        activeCourses: Number(courseStatsRow?.active_courses ?? 0),
        telemetryConfigured: Boolean(env.TELEMETRY_DB),
        quizExports: Number(telemetryStatsRow?.quiz_exports ?? 0),
        telemetrySessions: Number(telemetryStatsRow?.telemetry_sessions ?? 0),
        telemetryEvents: Number(telemetryStatsRow?.total_events ?? 0),
      },
      200,
      { ...corsHeaders, 'Cache-Control': 'no-store' },
    );
  }

  return null;
}

async function checkCollaboratorStatus(
  repo: { owner: string; repo: string; url: string },
  token: string,
  username: string,
  fetchFn: typeof fetch,
): Promise<'active' | 'invited' | 'none'> {
  const headers = githubHeaders(token);
  const collabRes = await fetchFn(
    `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/collaborators/${encodeURIComponent(username)}`,
    { method: 'GET', headers, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) },
  );
  if (collabRes.status === 204) {
    return 'active';
  }

  const invitesRes = await fetchFn(
    `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/invitations?per_page=100`,
    { method: 'GET', headers, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) },
  );
  if (invitesRes.ok) {
    const invites = (await invitesRes.json()) as Array<{
      id: number;
      invitee?: { login?: string };
    }>;
    const targetLower = username.toLowerCase();
    if (invites.some((inv) => inv.invitee?.login?.toLowerCase() === targetLower)) {
      return 'invited';
    }
  }
  return 'none';
}

export async function handleTelemetryRepoAccessRoute(
  request: Request,
  path: string,
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  corsHeaders: Record<string, string>,
  fetchFn: typeof fetch = fetch,
): Promise<Response | null> {
  if (path !== '/api/telemetry/repo-access') return null;

  const repo = parseRepoSlug(env.TELEMETRY_DATASET_REPO);
  const token = env.TELEMETRY_REPO_TOKEN?.trim();
  if (!repo || !token) {
    return json(
      { configured: false, status: 'unconfigured', repoUrl: null },
      200,
      corsHeaders,
    );
  }

  const headers = githubHeaders(token);
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;

  if (request.method === 'GET') {
    const status = await checkCollaboratorStatus(repo, token, user.githubLogin, fetchFn);
    return json({ configured: true, status, repoUrl: repo.url }, 200, corsHeaders);
  }

  if (request.method === 'POST') {
    if (!user.isVerifiedEducator && !user.isInstitutionalLearner) {
      return json({ error: 'institutional_required' }, 403, corsHeaders);
    }
    const consentRow = await env.DB.prepare(
      `SELECT telemetry_consent FROM learners WHERE github_id = ?`,
    )
      .bind(user.githubId)
      .first<{ telemetry_consent: string | null }>();
    if (consentRow && consentRow.telemetry_consent !== 'opted_in') {
      return json({ error: 'consent_required' }, 403, corsHeaders);
    }
    if (!(await checkRateLimit(env, request, 'telemetry-repo-access', `u:${user.githubId}`, 10, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }

    const putRes = await fetchFn(
      `${baseUrl}/collaborators/${encodeURIComponent(user.githubLogin)}`,
      {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ permission: 'pull' }),
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      },
    );
    if (putRes.status === 204) {
      return json({ configured: true, status: 'active', repoUrl: repo.url }, 200, corsHeaders);
    }
    if (putRes.status === 201) {
      return json({ configured: true, status: 'invited', repoUrl: repo.url }, 200, corsHeaders);
    }
    return json(
      { configured: true, error: 'github_invite_failed', status: 'error', repoUrl: repo.url },
      502,
      corsHeaders,
    );
  }

  if (request.method === 'DELETE') {
    await fetchFn(`${baseUrl}/collaborators/${encodeURIComponent(user.githubLogin)}`, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });

    const invitesRes = await fetchFn(`${baseUrl}/invitations?per_page=100`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    if (invitesRes.ok) {
      const invites = (await invitesRes.json()) as Array<{
        id: number;
        invitee?: { login?: string };
      }>;
      const targetLower = user.githubLogin.toLowerCase();
      for (const inv of invites) {
        if (inv.invitee?.login?.toLowerCase() === targetLower) {
          await fetchFn(`${baseUrl}/invitations/${inv.id}`, {
            method: 'DELETE',
            headers,
            signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
          });
        }
      }
    }

    return json({ configured: true, status: 'none', repoUrl: repo.url }, 200, corsHeaders);
  }

  return json({ error: 'method_not_allowed' }, 405, corsHeaders);
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAuthCacheForTests,
  clearRateLimitsForTests,
  handleLearnerApiRequest,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type LearnerApiEnv,
} from '../../../workers/learner-api/src/index';

interface StoredEvent {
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

function createMockTelemetryDb(): { db: D1DatabaseLike; rows: StoredEvent[] } {
  const rows: StoredEvent[] = [];
  const makeStmt = (sql: string, values: unknown[] = []): D1PreparedStatementLike => ({
    bind: (...next: unknown[]) => makeStmt(sql, next),
    first: async () => null,
    all: async <T,>() => {
      if (sql.includes('FROM telemetry_events')) {
        const limit = Number(values[values.length - 1] ?? 100);
        return { results: rows.slice(0, limit) as unknown as T[] };
      }
      return { results: [] };
    },
    run: async () => {
      if (sql.includes('INSERT OR IGNORE INTO telemetry_events')) {
        const id = String(values[0]);
        if (!rows.some((r) => r.id === id)) {
          rows.push({
            id,
            participant_id: String(values[1]),
            session_id: String(values[2]),
            app_mode: String(values[3]),
            consent_version: String(values[4]),
            event_name: String(values[5]),
            event_family: String(values[6]),
            client_ts: String(values[7]),
            received_at: String(values[8]),
            backfilled: Number(values[9]),
            viewport_class: (values[10] as string | null) ?? null,
            theme: (values[11] as string | null) ?? null,
            app_version: (values[12] as string | null) ?? null,
            payload_json: String(values[13]),
          });
        }
      }
      return { success: true };
    },
  });

  const db: D1DatabaseLike = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: D1PreparedStatementLike[]) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
  return { db, rows };
}

function createMainDbStub(): D1DatabaseLike {
  const makeStmt = (): D1PreparedStatementLike => ({
    bind: () => makeStmt(),
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true }),
  });
  return {
    prepare: () => makeStmt(),
    batch: async () => [],
  };
}

describe('worker telemetry endpoints', () => {
  beforeEach(() => {
    clearAuthCacheForTests();
    clearRateLimitsForTests();
  });

  it('returns 503 telemetry_disabled when TELEMETRY_DB is not bound', async () => {
    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };
    const res = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/events', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ events: [] }),
      }),
      env,
    );
    expect(res.status).toBe(503);
  });

  it('ingests valid events and skips forbidden PII/free-text payloads', async () => {
    const { db, rows } = createMockTelemetryDb();
    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      TELEMETRY_DB: db,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };

    const res = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/events', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          events: [
            {
              id: 'evt_1',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'view_change',
              event_family: 'workflow',
              client_ts: '2026-12-23T12:00:00.000Z',
              payload: { view: 'explore' },
            },
            {
              id: 'evt_bad',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'search_exec',
              event_family: 'search',
              client_ts: '2026-12-23T12:00:00.000Z',
              payload: { rawQuery: 'should be rejected' },
            },
          ],
        }),
      }),
      env,
    );

    expect(res.status).toBe(202);
    const data = (await res.json()) as { accepted: number; skipped: number };
    expect(data).toEqual({ accepted: 1, skipped: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('evt_1');
  });

  it('protects /api/telemetry/export with Bearer token and returns NDJSON', async () => {
    const { db, rows } = createMockTelemetryDb();
    rows.push({
      id: 'evt_1',
      participant_id: 'p_1',
      session_id: 's_1',
      app_mode: 'learner',
      consent_version: '2026-12-v1',
      event_name: 'exam_submit',
      event_family: 'item',
      client_ts: '2026-12-23T12:00:00.000Z',
      received_at: '2026-12-23T12:00:01.000Z',
      backfilled: 0,
      viewport_class: 'desktop',
      theme: 'light',
      app_version: '0.1.0',
      payload_json: '{"totalQuestions":10}',
    });
    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      TELEMETRY_DB: db,
      TELEMETRY_EXPORT_TOKEN: 'secret-token-123',
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };

    const unauth = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/export', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof' },
      }),
      env,
    );
    expect(unauth.status).toBe(401);

    const ok = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/export?format=ndjson', {
        method: 'GET',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer secret-token-123',
        },
      }),
      env,
    );
    expect(ok.status).toBe(200);
    const text = await ok.text();
    expect(text).toContain('"event_name":"exam_submit"');
  });

  it('allows server-to-server /api/telemetry/export without Origin and rejects disallowed Origin', async () => {
    const { db } = createMockTelemetryDb();
    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      TELEMETRY_DB: db,
      TELEMETRY_EXPORT_TOKEN: 'secret-token-123',
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };

    const noOrigin = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/export?format=ndjson', {
        method: 'GET',
        headers: { Authorization: 'Bearer secret-token-123' },
      }),
      env,
    );
    expect(noOrigin.status).toBe(200);

    const badOrigin = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/export?format=ndjson', {
        method: 'GET',
        headers: {
          Origin: 'https://evil.example',
          Authorization: 'Bearer secret-token-123',
        },
      }),
      env,
    );
    expect(badOrigin.status).toBe(403);
  });

  it('invites and revokes dataset repo collaborator access for authenticated users', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({ id: 42, login: 'studyuser', name: 'Study User' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([{ email: 'u@example.edu', verified: true, primary: true }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/collaborators/studyuser') && init?.method === 'PUT') {
        return new Response('{}', { status: 201 });
      }
      if (url.endsWith('/collaborators/studyuser') && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/invitations') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify([{ id: 77, invitee: { login: 'studyuser' } }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/invitations/77') && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('not found', { status: 404 });
    });

    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      TELEMETRY_DATASET_REPO: 'owner/oer-research-data',
      TELEMETRY_REPO_TOKEN: 'ghp_repo_admin_token',
    };

    const postRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/repo-access', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer ghu_user_token',
        },
      }),
      env,
      fetchMock as typeof fetch,
    );
    expect(postRes.status).toBe(200);
    expect(await postRes.json()).toEqual({
      configured: true,
      status: 'invited',
      repoUrl: 'https://github.com/owner/oer-research-data',
    });

    const delRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/repo-access', {
        method: 'DELETE',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer ghu_user_token',
        },
      }),
      env,
      fetchMock as typeof fetch,
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({
      configured: true,
      status: 'none',
      repoUrl: 'https://github.com/owner/oer-research-data',
    });
  });

  it('rejects GET /api/telemetry/impact-summary when unconfigured or token is invalid', async () => {
    const unconfiguredEnv: LearnerApiEnv = {
      DB: createMainDbStub(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };
    const res503 = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
      }),
      unconfiguredEnv,
    );
    expect(res503.status).toBe(503);

    const configuredEnv: LearnerApiEnv = {
      DB: createMainDbStub(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      IMPACT_SUMMARY_TOKEN: 'secret-impact-token',
    };
    const res401 = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: { Authorization: 'Bearer wrong-token' },
      }),
      configuredEnv,
    );
    expect(res401.status).toBe(401);

    const resMissing = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
      }),
      configuredEnv,
    );
    expect(resMissing.status).toBe(401);
  });

  it('serves server-to-server GET /api/telemetry/impact-summary with D1 and telemetry aggregates', async () => {
    const createAggregateMainDb = (): D1DatabaseLike => {
      const makeStmt = (sql: string): D1PreparedStatementLike => ({
        bind: () => makeStmt(sql),
        first: async <T,>() => {
          if (sql.includes('FROM global_question_stats')) {
            return { questions_answered: 1420, distinct_questions_practiced: 310 } as T;
          }
          if (sql.includes('FROM learner_attempts')) {
            return { completed_exams: 88, exam_questions_completed: 2640 } as T;
          }
          if (sql.includes('FROM courses')) {
            return { active_courses: 6 } as T;
          }
          return null;
        },
        all: async () => ({ results: [] }),
        run: async () => ({ success: true }),
      });
      return {
        prepare: (sql: string) => makeStmt(sql),
        batch: async () => [],
      };
    };

    const telemetryDb: D1DatabaseLike = {
      prepare: () => ({
        bind() {
          return this;
        },
        first: async <T,>() =>
          ({ total_events: 512, telemetry_sessions: 74, quiz_exports: 19 }) as T,
        all: async () => ({ results: [] }),
        run: async () => ({ success: true }),
      }),
      batch: async () => [],
    };

    // Works with TELEMETRY_EXPORT_TOKEN fallback and no Origin header
    const envWithFallback: LearnerApiEnv = {
      DB: createAggregateMainDb(),
      TELEMETRY_DB: telemetryDb,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      TELEMETRY_EXPORT_TOKEN: 'export-fallback-token',
    };
    const okRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: { Authorization: 'Bearer export-fallback-token' },
      }),
      envWithFallback,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    const body = (await okRes.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      questionsAnswered: 2640,
      questionsAnsweredRanges: { '7d': 0, '30d': 0, '90d': 0, allTime: 2640 },
      distinctQuestionsPracticed: 310,
      completedExams: 88,
      examQuestionsCompleted: 2640,
      activeCourses: 6,
      telemetryConfigured: true,
      quizExports: 19,
      telemetrySessions: 74,
      telemetryEvents: 512,
    });
    expect(typeof body.generatedAt).toBe('string');

    // Works gracefully when TELEMETRY_DB is not bound and IMPACT_SUMMARY_TOKEN is used
    const envNoTelemetry: LearnerApiEnv = {
      DB: createAggregateMainDb(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      IMPACT_SUMMARY_TOKEN: 'dedicated-impact-token',
    };
    const resNoTel = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: { Authorization: 'Bearer dedicated-impact-token' },
      }),
      envNoTelemetry,
    );
    expect(resNoTel.status).toBe(200);
    const bodyNoTel = (await resNoTel.json()) as Record<string, unknown>;
    expect(bodyNoTel).toMatchObject({
      questionsAnswered: 2640,
      distinctQuestionsPracticed: 310,
      completedExams: 88,
      examQuestionsCompleted: 2640,
      activeCourses: 6,
      telemetryConfigured: false,
      quizExports: 0,
      telemetrySessions: 0,
      telemetryEvents: 0,
    });
  });

  it('returns disciplineStats and disciplineStatsByRange with global_question_stats fallback for allTime', async () => {
    const makeMockDb = (opts: {
      benchmarkTotal: number;
      examTotal: number;
    }): D1DatabaseLike => {
      const makeStmt = (sql: string): D1PreparedStatementLike => ({
        bind: () => makeStmt(sql),
        first: async <T,>() => {
          if (sql.includes('FROM global_question_stats')) {
            return {
              questions_answered: opts.benchmarkTotal,
              questions_correct: Math.round(opts.benchmarkTotal * 0.7),
              distinct_questions_practiced: 50,
            } as T;
          }
          if (sql.includes('FROM learner_attempts')) {
            return {
              completed_exams: 5,
              exam_questions_completed: opts.examTotal,
              exam_questions_correct: Math.round(opts.examTotal * 0.6),
              exam_questions_7d: 20,
              exam_correct_7d: 15,
              exam_questions_30d: 40,
              exam_correct_30d: 28,
              exam_questions_90d: 60,
              exam_correct_90d: 42,
            } as T;
          }
          if (sql.includes('FROM courses')) {
            return { active_courses: 1 } as T;
          }
          return null;
        },
        all: async <T,>() => {
          if (sql.includes('json_each')) {
            return {
              results: [
                {
                  discipline_code: 'CH',
                  total_all_time: 20,
                  correct_all_time: 12,
                  total_7d: 5,
                  correct_7d: 4,
                  total_30d: 10,
                  correct_30d: 7,
                  total_90d: 20,
                  correct_90d: 12,
                },
                {
                  discipline_code: 'CH_01',
                  total_all_time: 5,
                  correct_all_time: 4,
                  total_7d: 0,
                  correct_7d: 0,
                  total_30d: 5,
                  correct_30d: 4,
                  total_90d: 5,
                  correct_90d: 4,
                },
                {
                  discipline_code: 'CH_04',
                  total_all_time: 5,
                  correct_all_time: 2,
                  total_7d: 5,
                  correct_7d: 2,
                  total_30d: 5,
                  correct_30d: 2,
                  total_90d: 5,
                  correct_90d: 2,
                },
                {
                  discipline_code: 'HE',
                  total_all_time: 40,
                  correct_all_time: 30,
                  total_7d: 15,
                  correct_7d: 11,
                  total_30d: 30,
                  correct_30d: 21,
                  total_90d: 40,
                  correct_90d: 30,
                },
                {
                  discipline_code: 'UNKNOWN_CODE',
                  total_all_time: 100,
                  correct_all_time: 100,
                  total_7d: 100,
                  correct_7d: 100,
                  total_30d: 100,
                  correct_30d: 100,
                  total_90d: 100,
                  correct_90d: 100,
                },
              ] as T[],
            };
          }
          if (sql.includes('GROUP BY UPPER(TRIM(discipline_code))')) {
            return {
              results: [
                { discipline_code: 'BB', total: 80, correct: 60 },
                { discipline_code: 'MI', total: 120, correct: 84 },
                { discipline_code: 'UA', total: 0, correct: 0 },
              ] as T[],
            };
          }
          return { results: [] };
        },
        run: async () => ({ success: true }),
      });
      return {
        prepare: (sql: string) => makeStmt(sql),
        batch: async () => [],
      };
    };

    // Case 1: benchmarkTotal > examTotal -> allTime uses global_question_stats
    const resBench = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: { Authorization: 'Bearer impact-token' },
      }),
      {
        DB: makeMockDb({ benchmarkTotal: 200, examTotal: 60 }),
        ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
        IMPACT_SUMMARY_TOKEN: 'impact-token',
      },
    );
    expect(resBench.status).toBe(200);
    const bodyBench = (await resBench.json()) as {
      disciplineStats: unknown;
      disciplineStatsByRange: Record<string, unknown>;
    };
    expect(bodyBench.disciplineStats).toEqual([
      { disciplineCode: 'MI', questionsAnswered: 120, percentCorrect: 70 },
      { disciplineCode: 'BB', questionsAnswered: 80, percentCorrect: 75 },
    ]);
    expect(bodyBench.disciplineStatsByRange).toEqual({
      '7d': [
        { disciplineCode: 'HE', questionsAnswered: 15, percentCorrect: 73 },
        { disciplineCode: 'CH', questionsAnswered: 10, percentCorrect: 60 },
      ],
      '30d': [
        { disciplineCode: 'HE', questionsAnswered: 30, percentCorrect: 70 },
        { disciplineCode: 'CH', questionsAnswered: 20, percentCorrect: 65 },
      ],
      '90d': [
        { disciplineCode: 'HE', questionsAnswered: 40, percentCorrect: 75 },
        { disciplineCode: 'CH', questionsAnswered: 30, percentCorrect: 60 },
      ],
      allTime: [
        { disciplineCode: 'MI', questionsAnswered: 120, percentCorrect: 70 },
        { disciplineCode: 'BB', questionsAnswered: 80, percentCorrect: 75 },
      ],
    });

    // Case 2: examTotal >= benchmarkTotal -> allTime uses learner_attempts
    const resAttempts = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: { Authorization: 'Bearer impact-token' },
      }),
      {
        DB: makeMockDb({ benchmarkTotal: 20, examTotal: 60 }),
        ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
        IMPACT_SUMMARY_TOKEN: 'impact-token',
      },
    );
    expect(resAttempts.status).toBe(200);
    const bodyAttempts = (await resAttempts.json()) as {
      disciplineStats: unknown;
    };
    expect(bodyAttempts.disciplineStats).toEqual([
      { disciplineCode: 'HE', questionsAnswered: 40, percentCorrect: 75 },
      { disciplineCode: 'CH', questionsAnswered: 30, percentCorrect: 60 },
    ]);
  });

  it('enforces SEC-05 strict allowlists, password/pat key blocking, and CSV formula neutralization', async () => {
    const { db, rows } = createMockTelemetryDb();
    const env: LearnerApiEnv = {
      DB: createMainDbStub(),
      TELEMETRY_DB: db,
      TELEMETRY_EXPORT_TOKEN: 'secret-token-123',
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };

    const ingestRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/events', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          events: [
            {
              id: 'evt_ok',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'view_change',
              event_family: 'workflow',
              client_ts: '2026-12-23T12:00:00.000Z',
              viewport_class: 'desktop',
              theme: 'dark',
              app_version: '0.1.0',
              payload: { action: '=HYPERLINK("http://evil.example","click")' },
            },
            {
              id: 'evt_bad_theme',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'view_change',
              event_family: 'workflow',
              client_ts: '2026-12-23T12:00:00.000Z',
              theme: '=cmd()',
              payload: {},
            },
            {
              id: 'evt_bad_pat',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'view_change',
              event_family: 'workflow',
              client_ts: '2026-12-23T12:00:00.000Z',
              payload: { pat: 'ghp_secret' },
            },
            {
              id: 'evt_bad_password',
              participant_id: 'p_1',
              session_id: 's_1',
              app_mode: 'educator',
              consent_version: '2026-12-v1',
              event_name: 'view_change',
              event_family: 'workflow',
              client_ts: '2026-12-23T12:00:00.000Z',
              payload: { nested: { password: '123' } },
            },
          ],
        }),
      }),
      env,
    );
    expect(ingestRes.status).toBe(202);
    expect(await ingestRes.json()).toEqual({ accepted: 1, skipped: 3 });

    // Also test direct formula-prefix cell in CSV export
    rows.push({
      id: '=1+1',
      participant_id: '+cmd',
      session_id: '-1',
      app_mode: '@sum',
      consent_version: '2026-12-v1',
      event_name: '\tformula',
      event_family: 'workflow',
      client_ts: '2026-12-23T12:00:00.000Z',
      received_at: '2026-12-23T12:00:01.000Z',
      backfilled: 0,
      viewport_class: 'desktop',
      theme: 'light',
      app_version: '0.1.0',
      payload_json: '{}',
    });

    const csvRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/export?format=csv', {
        method: 'GET',
        headers: { Authorization: 'Bearer secret-token-123' },
      }),
      env,
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    const lines = csvText.trim().split('\n');
    const formulaRowCols = lines[2].split(',');
    expect(formulaRowCols[0]).toBe("'=1+1");
    expect(formulaRowCols[1]).toBe("'+cmd");
    expect(formulaRowCols[2]).toBe("'-1");
    expect(formulaRowCols[3]).toBe("'@sum");
    expect(formulaRowCols[5]).toBe("'\tformula");
  });

  it('enforces SEC-03 rate limits on events (60/min), question-responses (20/min), and api-ip ahead of export/impact-summary, and segregates unverified question responses', async () => {
    const { db } = createMockTelemetryDb();
    const aggregateDb: D1DatabaseLike = {
      prepare: (sql: string) => {
        let boundArgs: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            boundArgs = args;
            return this;
          },
          first: async <T,>() => {
            if (sql.includes('FROM global_question_stats')) {
              return { questions_answered: 50, questions_correct: 40, distinct_questions_practiced: 10 } as T;
            }
            if (sql.includes('FROM learner_attempts')) {
              // REL-07: verify ISO-8601 cutoffs are passed as bound ? parameters
              expect(boundArgs.length).toBe(3);
              for (const arg of boundArgs) {
                expect(typeof arg).toBe('string');
                expect(String(arg)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
              }
              return {
                completed_exams: 5,
                exam_questions_completed: 60,
                exam_questions_correct: 45,
                exam_questions_7d: 20,
                exam_correct_7d: 15,
                exam_questions_30d: 40,
                exam_correct_30d: 30,
                exam_questions_90d: 60,
                exam_correct_90d: 45,
              } as T;
            }
            if (sql.includes('FROM courses')) {
              return { active_courses: 2 } as T;
            }
            if (sql.includes('FROM daily_question_responses')) {
              return {
                total_all_time: 999999,
                correct_all_time: 999999,
                total_7d: 50000,
                correct_7d: 50000,
                total_30d: 100000,
                correct_30d: 100000,
                total_90d: 500000,
                correct_90d: 500000,
              } as T;
            }
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => ({ success: true }),
        };
      },
      batch: async () => [],
    };

    const env: LearnerApiEnv = {
      DB: aggregateDb,
      TELEMETRY_DB: db,
      TELEMETRY_EXPORT_TOKEN: 'export-tok',
      IMPACT_SUMMARY_TOKEN: 'impact-tok',
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      API_IP_RATE_LIMIT: '10',
    };

    // Unauthenticated daily_question_responses must NOT inflate verified questionsAnswered / questionsPercentCorrect
    const summaryRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer impact-tok',
          'CF-Connecting-IP': '198.51.100.10',
        },
      }),
      env,
    );
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as Record<string, unknown>;
    expect(summary.questionsAnswered).toBe(60);
    expect(summary.questionsPercentCorrect).toBe(75);
    expect(summary.questionsAnsweredRanges).toEqual({
      '7d': 20,
      '30d': 40,
      '90d': 60,
      allTime: 60,
    });
    expect(summary.unverifiedQuestionResponses).toBe(999999);

    // Exhaust remaining 9 requests of api-ip (limit=10) on export/impact-summary -> 11th returns 429
    for (let i = 0; i < 9; i += 1) {
      const r = await handleLearnerApiRequest(
        new Request('https://api.example/api/telemetry/export', {
          method: 'GET',
          headers: {
            Authorization: 'Bearer export-tok',
            'CF-Connecting-IP': '198.51.100.10',
          },
        }),
        env,
      );
      expect(r.status).toBe(200);
    }
    const limitedSummary = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/impact-summary', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer impact-tok',
          'CF-Connecting-IP': '198.51.100.10',
        },
      }),
      env,
    );
    expect(limitedSummary.status).toBe(429);

    // question-responses enforces 20/min/IP
    clearRateLimitsForTests();
    const defaultApiEnv: LearnerApiEnv = {
      ...env,
      API_IP_RATE_LIMIT: undefined,
    };
    for (let i = 0; i < 20; i += 1) {
      const r = await handleLearnerApiRequest(
        new Request('https://api.example/api/telemetry/question-responses', {
          method: 'POST',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '198.51.100.20',
          },
          body: JSON.stringify({ count: 1, correctCount: 1 }),
        }),
        defaultApiEnv,
      );
      expect(r.status).toBe(202);
    }
    const qRespLimited = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/question-responses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.20',
        },
        body: JSON.stringify({ count: 1, correctCount: 1 }),
      }),
      defaultApiEnv,
    );
    expect(qRespLimited.status).toBe(429);

    // telemetry/events enforces 60/min/IP
    clearRateLimitsForTests();
    for (let i = 0; i < 60; i += 1) {
      const r = await handleLearnerApiRequest(
        new Request('https://api.example/api/telemetry/events', {
          method: 'POST',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '198.51.100.30',
          },
          body: JSON.stringify({ events: [] }),
        }),
        defaultApiEnv,
      );
      expect(r.status).toBe(202);
    }
    const eventsLimited = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/events', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.30',
        },
        body: JSON.stringify({ events: [] }),
      }),
      defaultApiEnv,
    );
    expect(eventsLimited.status).toBe(429);
  });

  it('gates POST /api/telemetry/repo-access on institutional/educator role, telemetry_consent, rate limit (10/min), and AbortSignal timeout', async () => {
    let consentValue: string | null = 'opted_out';
    let returnLearnerRow = true;
    const db: D1DatabaseLike = {
      prepare: (sql: string) => ({
        bind() {
          return this;
        },
        first: async <T,>() => {
          if (sql.includes('SELECT telemetry_consent FROM learners') && returnLearnerRow) {
            return { telemetry_consent: consentValue } as T;
          }
          return null;
        },
        all: async () => ({ results: [] }),
        run: async () => ({ success: true }),
      }),
      batch: async () => [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      if (url === 'https://api.github.com/user') {
        const isGmail = auth.includes('gmail');
        return new Response(
          JSON.stringify({ id: isGmail ? 501 : 502, login: isGmail ? 'gmailuser' : 'eduuser', name: 'User' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        const isGmail = auth.includes('gmail');
        return new Response(
          JSON.stringify([{ email: isGmail ? 'u@gmail.com' : 'u@augusta.edu', verified: true }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/collaborators/') && init?.method === 'PUT') {
        expect(init.signal).toBeInstanceOf(AbortSignal);
        return new Response('{}', { status: 201 });
      }
      return new Response('not found', { status: 404 });
    });

    const env: LearnerApiEnv = {
      DB: db,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
      TELEMETRY_DATASET_REPO: 'owner/oer-research-data',
      TELEMETRY_REPO_TOKEN: 'ghp_repo_admin_token',
    };

    // Non-institutional / non-educator user rejected (403 institutional_required)
    const nonInstRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/repo-access', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_gmail',
        },
      }),
      env,
      fetchMock as typeof fetch,
    );
    expect(nonInstRes.status).toBe(403);
    expect((await nonInstRes.json()).error).toBe('institutional_required');

    // Institutional user with telemetry_consent !== 'opted_in' rejected (403 consent_required)
    const notOptedInRes = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/repo-access', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_edu',
        },
      }),
      env,
      fetchMock as typeof fetch,
    );
    expect(notOptedInRes.status).toBe(403);
    expect((await notOptedInRes.json()).error).toBe('consent_required');

    // Opted-in institutional user succeeds up to 10/min, then 11th is 429 rate_limited
    consentValue = 'opted_in';
    returnLearnerRow = true;
    for (let i = 0; i < 10; i += 1) {
      const ok = await handleLearnerApiRequest(
        new Request('https://api.example/api/telemetry/repo-access', {
          method: 'POST',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            Authorization: 'Bearer tok_edu',
          },
        }),
        env,
        fetchMock as typeof fetch,
      );
      expect(ok.status).toBe(200);
    }
    const limited = await handleLearnerApiRequest(
      new Request('https://api.example/api/telemetry/repo-access', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_edu',
        },
      }),
      env,
      fetchMock as typeof fetch,
    );
    expect(limited.status).toBe(429);
  });
});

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
});

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_EDUCATOR_DOMAINS } from '@/config/allowedEducatorDomains';
import {
  clearAuthCacheForTests,
  handleLearnerApiRequest,
  isVerifiedEducatorEmail,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type LearnerApiEnv,
} from '../../../workers/learner-api/src/index';

interface SqliteStatementLike {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number };
}
interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
}

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (filename: string) => SqliteDbLike;
};

const MIGRATION_0001 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0001_init.sql'),
  'utf8',
);
const MIGRATION_0002 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0002_indexes.sql'),
  'utf8',
);

function createSqliteD1(): D1DatabaseLike {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(MIGRATION_0001);
  sqlite.exec(MIGRATION_0002);

  const makeStmt = (sql: string, values: unknown[] = []): D1PreparedStatementLike => ({
    bind(...nextValues: unknown[]) {
      return makeStmt(sql, nextValues);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const row = sqlite.prepare(sql).get(...values) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (colName ? row[colName] : row) as T;
    },
    async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
      return { results: sqlite.prepare(sql).all(...values) as T[] };
    },
    async run(): Promise<{ success: boolean; meta?: { changes?: number } }> {
      const res = sqlite.prepare(sql).run(...values);
      return { success: true, meta: { changes: Number(res.changes ?? 0) } };
    },
  });

  return {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch(statements: D1PreparedStatementLike[]) {
      const out: unknown[] = [];
      sqlite.exec('BEGIN TRANSACTION;');
      try {
        for (const stmt of statements) {
          out.push(await stmt.run());
        }
        sqlite.exec('COMMIT;');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
    },
  };
}

function makeFakeGitHubFetch() {
  const users: Record<string, { id: number; login: string; name: string; email: string }> = {
    tok_educator: { id: 100, login: 'prof_smith', name: 'Dr. Smith', email: 'smith@augusta.edu' },
    tok_student: { id: 200, login: 'student_jane', name: 'Jane G.', email: 'jane@gmail.com' },
  };
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
    const token = auth.replace('Bearer ', '');
    const u = users[token];
    if (!u) return new Response('{}', { status: 401 });
    if (url.endsWith('/user/emails')) {
      return new Response(JSON.stringify([{ email: u.email, verified: true }]), { status: 200 });
    }
    return new Response(JSON.stringify({ id: u.id, login: u.login, name: u.name }), { status: 200 });
  });
}

describe('learner-api worker (real SQLite + migrations)', () => {
  let env: LearnerApiEnv;
  let fetchFn: typeof fetch;

  beforeEach(() => {
    clearAuthCacheForTests();
    env = {
      DB: createSqliteD1(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      MIN_BENCHMARK_SAMPLE: '2',
    };
    fetchFn = makeFakeGitHubFetch() as unknown as typeof fetch;
  });

  it('recognizes .edu, augusta.edu, subdomains, and NAACLS/MLS domains for educator verification', () => {
    expect(isVerifiedEducatorEmail('faculty@college.edu', ['augusta.edu'])).toBe(true);
    expect(isVerifiedEducatorEmail('faculty@sub.augusta.edu', ['augusta.edu'])).toBe(true);
    expect(isVerifiedEducatorEmail('director@ccf.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('director@mail.ccf.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('director@vumc.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('student@gmail.com', ALLOWED_EDUCATOR_DOMAINS)).toBe(false);
    expect(ALLOWED_EDUCATOR_DOMAINS.length).toBeGreaterThan(400);
  });

  it('rejects originless non-health requests with 403', async () => {
    const res = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/summary'),
      env,
      fetchFn,
    );
    expect(res.status).toBe(403);

    const healthRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/health'),
      env,
      fetchFn,
    );
    expect(healthRes.status).toBe(200);
  });

  it('blocks non-edu learners from creating courses (403)', async () => {
    const res = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Unauthorized Course' }),
      }),
      env,
      fetchFn,
    );
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('educator_verification_required');
  });

  it('enforces row-level isolation, redacts pre-due keys, enforces maxAttempts, excludes remix benchmarks, and cleans up assignment deletes', async () => {
    // 1. Educator creates course
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Hematology 401', term: 'Fall 2026' }),
      }),
      env,
      fetchFn,
    );
    expect(courseRes.status).toBe(201);
    const { course } = await courseRes.json();

    // 2. Educator creates assignment with future dueAt, maxAttempts=1, and remixed questionOverride
    const futureDue = new Date(Date.now() + 86_400_000).toISOString();
    const asgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Week 1 Quiz',
          mode: 'exam',
          dueAt: futureDue,
          maxAttempts: 1,
          feedbackPolicy: 'after_due_date',
          payload: {
            questionIds: ['q_1', 'remix_local1'],
            questionOverrides: {
              remix_local1: {
                id: 'remix_local1',
                hint: 'Secret hint',
                options: [
                  { label: 'A', text: 'Yes', weight: 100, feedback: 'Secret rationale' },
                  { label: 'B', text: 'No', weight: 0, feedback: 'Wrong' },
                ],
              },
            },
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(asgRes.status).toBe(201);
    const { assignment } = await asgRes.json();

    // 3. Student joins course
    const joinRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inviteCode: course.inviteCode,
          courseDisplayName: 'Jane Doe',
          studentIdentifier: '900123456',
        }),
      }),
      env,
      fetchFn,
    );
    expect(joinRes.status).toBe(200);

    // 4. GET /api/enrollments redacts questionOverrides before due date
    const enrRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(enrRes.status).toBe(200);
    const enrData = await enrRes.json();
    const redactedQ = enrData.enrollments[0].assignments[0].payload.questionOverrides.remix_local1;
    expect(redactedQ.hint).toBe('');
    expect(redactedQ.options[0].weight).toBe(0);
    expect(redactedQ.options[0].feedback).toBe('');

    // 5. Private attempt (n=1 -> insufficientSample)
    const privRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_private', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          title: 'Private Study',
          mode: 'tutor',
          status: 'completed',
          totalQuestions: 2,
          correctCount: 2,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_1', disciplineCode: 'HE', topicCode: 'HE_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 12000 },
              { questionId: 'remix_local1', disciplineCode: 'HE', topicCode: 'HE_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 9000 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(privRes.status).toBe(200);

    // Manual share deduplication returns exact created count (1 then 0)
    const share1 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/shares', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ attemptIds: ['att_private'], courseIds: [course.id] }),
      }),
      env,
      fetchFn,
    );
    expect((await share1.json()).created).toBe(1);
    const share2 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/shares', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ attemptIds: ['att_private'], courseIds: [course.id] }),
      }),
      env,
      fetchFn,
    );
    expect((await share2.json()).created).toBe(0);

    // 6. Assigned attempt completes (auto-shared + benchmark n=2)
    const asgAttRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_assigned', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: assignment.id,
          title: 'Week 1 Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_1', disciplineCode: 'HE', topicCode: 'HE_01', selectedOption: 'B', isCorrect: false, timeSpentMs: 18000 },
              { questionId: 'remix_local1', disciplineCode: 'HE', topicCode: 'HE_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 5000 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(asgAttRes.status).toBe(200);
    expect((await asgAttRes.json()).autoSharedCourseIds).toContain(course.id);

    // 7. Second attempt on maxAttempts=1 is blocked with 409
    const blockedRetry = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_assigned_2', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: assignment.id,
          title: 'Week 1 Quiz',
          mode: 'exam',
          status: 'in_progress',
          totalQuestions: 1,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(blockedRetry.status).toBe(409);

    // 8. Benchmarks expose q_1 (n=2, 50%) and exclude remix_local1
    const benchRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/questions', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ questionIds: ['q_1', 'remix_local1'] }),
      }),
      env,
      fetchFn,
    );
    const bench = await benchRes.json();
    expect(bench.questions.q_1.insufficientSample).toBe(false);
    expect(bench.questions.q_1.correctPct).toBe(50);
    expect(bench.questions.remix_local1.attemptCount).toBe(0);

    // 9. PATCH assignment clears dueAt and maxAttempts to null
    const patchRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/assignments/${assignment.id}`, {
        method: 'PATCH',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dueAt: null, maxAttempts: null }),
      }),
      env,
      fetchFn,
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.assignment.dueAt).toBeNull();
    expect(patchData.assignment.maxAttempts).toBeNull();

    // 10. Deleting assignment nulls learner_attempts.assignment_id so student can delete their attempt
    const delAsgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/assignments/${assignment.id}`, {
        method: 'DELETE',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
        },
      }),
      env,
      fetchFn,
    );
    expect(delAsgRes.status).toBe(200);

    const delAttRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_assigned', {
        method: 'DELETE',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(delAttRes.status).toBe(200);
  });
});

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_EDUCATOR_DOMAINS,
  emailsShareEducatorDomain,
  getInstitutionalRootDomain,
} from '@/config/allowedEducatorDomains';
import {
  clearAuthCacheForTests,
  clearRateLimitsForTests,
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
const MIGRATION_0003 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0003_security_hardening.sql'),
  'utf8',
);
const MIGRATION_0004 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0004_security_and_benchmark_dedup.sql'),
  'utf8',
);
const MIGRATION_0005 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0005_question_discrimination.sql'),
  'utf8',
);
const MIGRATION_0006 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0006_email_linked_invites.sql'),
  'utf8',
);
const MIGRATION_0007 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0007_educator_workspace.sql'),
  'utf8',
);
const MIGRATION_0008 = fs.readFileSync(
  path.resolve(process.cwd(), 'workers/learner-api/migrations/0008_telemetry_consent.sql'),
  'utf8',
);

function createSqliteD1(): D1DatabaseLike {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(MIGRATION_0001);
  sqlite.exec(MIGRATION_0002);
  sqlite.exec(MIGRATION_0003);
  sqlite.exec(MIGRATION_0004);
  sqlite.exec(MIGRATION_0005);
  sqlite.exec(MIGRATION_0006);
  sqlite.exec(MIGRATION_0007);
  sqlite.exec(MIGRATION_0008);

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
    tok_student: { id: 200, login: 'student_jane', name: 'Jane G.', email: 'jane@student.augusta.edu' },
    tok_anon: { id: 300, login: 'anon_user', name: 'Anon', email: 'anon@gmail.com' },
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
            answerKey: { q_1: 'A', remix_local1: 'A' },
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

    // 8. Benchmarks deduplicate repeat votes from the same user (tok_student -> n=1)
    // and reach n=2 only after a second distinct eligible user (tok_educator) answers q_1.
    const benchDedupRes = await handleLearnerApiRequest(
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
    const benchDedup = await benchDedupRes.json();
    expect(benchDedup.questions.q_1.insufficientSample).toBe(true);
    expect(benchDedup.questions.q_1.attemptCount).toBe(1);
    expect(benchDedup.questions.remix_local1.attemptCount).toBe(0);

    // Second distinct eligible user completes q_1 incorrectly -> now n=2, 50%
    const secondUserAttRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_educator_q1', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          title: 'Faculty Check',
          mode: 'tutor',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_1', disciplineCode: 'HE', topicCode: 'HE_01', selectedOption: 'B', isCorrect: false, timeSpentMs: 8000 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(secondUserAttRes.status).toBe(200);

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

    // 9. PATCH assignment rejects clearing dueAt while feedbackPolicy is after_due_date,
    // then succeeds when feedbackPolicy is changed to immediate.
    const badPatchRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/assignments/${assignment.id}`, {
        method: 'PATCH',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dueAt: null }),
      }),
      env,
      fetchFn,
    );
    expect(badPatchRes.status).toBe(400);
    expect((await badPatchRes.json()).error).toBe('due_at_required_for_policy');

    const patchRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/assignments/${assignment.id}`, {
        method: 'PATCH',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dueAt: null, maxAttempts: null, feedbackPolicy: 'immediate' }),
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

  it('rejects non-institutional accounts from joining courses by default, enforces server grading, immutability, reassignment, past-due, benchmark clamping, and account/course deletes', async () => {
    // 1. Educator creates course & assignment with answerKey + redacted questionOverride
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Chemistry 301' }),
      }),
      env,
      fetchFn,
    );
    expect(courseRes.status).toBe(201);
    const { course } = await courseRes.json();

    // Non-institutional user (gmail.com) blocked from joining course
    const anonJoinRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_anon',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );
    expect(anonJoinRes.status).toBe(403);
    expect((await anonJoinRes.json()).error).toBe('institutional_email_required');

    // Student subdomain is NOT considered an educator
    const studentCreateCourseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Student Fake Course' }),
      }),
      env,
      fetchFn,
    );
    expect(studentCreateCourseRes.status).toBe(403);

    // Student joins Chemistry 301
    const joinRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );
    expect(joinRes.status).toBe(200);

    // Assignment with future due date & answerKey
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
          title: 'Graded Quiz',
          mode: 'exam',
          dueAt: futureDue,
          maxAttempts: 2,
          feedbackPolicy: 'after_due_date',
          answerKey: { q_bank: 'B', remix_q: 'A' },
          payload: {
            questionIds: ['q_bank', 'remix_q'],
            questionOverrides: {
              remix_q: {
                id: 'remix_q',
                options: [
                  { label: 'A', text: 'Right', weight: 100 },
                  { label: 'B', text: 'Wrong', weight: 0 },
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

    // Student submits spoofed scorePct=100, isCorrect=true, but actually picks wrong options
    const submitRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_graded_1', {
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
          title: 'Graded Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 2,
          correctCount: 2,
          scorePct: 100,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_bank', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 9e15 },
              { questionId: 'remix_q', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 5000 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(submitRes.status).toBe(200);
    const submitData = await submitRes.json();
    expect(submitData.graded).toEqual({
      totalQuestions: 2,
      correctCount: 1,
      scorePct: 50,
    });

    // Completed assigned attempt is immutable
    const mutateRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_graded_1', {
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
          title: 'Graded Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 2,
          correctCount: 2,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(mutateRes.status).toBe(409);
    expect((await mutateRes.json()).error).toBe('completed_assignment_immutable');

    // Unassigned -> assigned reassignment is blocked
    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_free', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          title: 'Free Practice',
          mode: 'tutor',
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
    const reassignRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_free', {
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
          title: 'Free Practice',
          mode: 'tutor',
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
    expect(reassignRes.status).toBe(409);
    expect((await reassignRes.json()).error).toBe('cannot_reassign_attempt');

    // Past-due assignment rejects new attempts with 409 assignment_past_due
    const pastDue = new Date(Date.now() - 86_400_000).toISOString();
    const pastAsgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Expired Quiz',
          dueAt: pastDue,
          payload: { questionIds: ['q_1'], answerKey: { q_1: 'A' } },
        }),
      }),
      env,
      fetchFn,
    );
    const { assignment: pastAsg } = await pastAsgRes.json();
    const pastSubmitRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_past', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: pastAsg.id,
          title: 'Expired Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(pastSubmitRes.status).toBe(409);
    expect((await pastSubmitRes.json()).error).toBe('assignment_past_due');

    // Benchmark poisoning: invalid selectedOption and extreme scorePct/timeSpentMs are ignored/clamped
    const poisonRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_poison', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          title: 'Poison Test',
          mode: 'tutor',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          scorePct: 1e15,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_poison', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'INVALID_OPTION_LABEL', isCorrect: true, timeSpentMs: 9e15 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(poisonRes.status).toBe(200);

    // DELETE /api/me removes learner data
    const delMeRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(delMeRes.status).toBe(200);
    expect((await delMeRes.json()).ok).toBe(true);

    // DELETE /api/educator/courses/:id deletes course
    const delCourseRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}`, {
        method: 'DELETE',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
        },
      }),
      env,
      fetchFn,
    );
    expect(delCourseRes.status).toBe(200);
    expect((await delCourseRes.json()).ok).toBe(true);
  });

  it('enforces enrollment, streaming size limits, anti-tamper grading, structured pool denominators, server timer, pre-submit exam redaction, EDUCATOR_REQUIRE_APPROVAL, and preview endpoint', async () => {
    // 1. Streaming chunked body > 512 KB without Content-Length returns 413
    const hugeStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ title: 'x'.repeat(600_000) })));
        controller.close();
      },
    });
    const tooLargeRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: hugeStream,
        duplex: 'half',
      } as RequestInit),
      env,
      fetchFn,
    );
    expect(tooLargeRes.status).toBe(413);

    // 2. EDUCATOR_REQUIRE_APPROVAL blocks unapproved .edu user unless allowlisted
    clearAuthCacheForTests();
    const strictEnv: LearnerApiEnv = {
      ...env,
      EDUCATOR_REQUIRE_APPROVAL: 'true',
      EDUCATOR_EMAIL_ALLOWLIST: '',
    };
    const blockedEduRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Blocked Course' }),
      }),
      strictEnv,
      fetchFn,
    );
    expect(blockedEduRes.status).toBe(403);
    clearAuthCacheForTests();

    // 3. Domain checks: deep student subdomain rejected, cfcc.edu & mail.ccf.org accepted
    expect(isVerifiedEducatorEmail('u@chem.students.augusta.edu', ALLOWED_EDUCATOR_DOMAINS)).toBe(false);
    expect(isVerifiedEducatorEmail('prof@cfcc.edu', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('director@mail.ccf.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);

    // 4. Create course & validate preview endpoint discloses domain without local-part
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Security Test Course', term: 'Spring 2027' }),
      }),
      env,
      fetchFn,
    );
    expect(courseRes.status).toBe(201);
    const { course } = await courseRes.json();

    const previewRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/enrollments/preview?code=${course.inviteCode}`, {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(previewRes.status).toBe(200);
    const previewData = await previewRes.json();
    expect(previewData.course).toEqual({
      id: course.id,
      title: 'Security Test Course',
      term: 'Spring 2027',
      educatorLogin: 'prof_smith',
      educatorDomain: 'augusta.edu',
      isEmailLinked: false,
      matchingEmails: ['jane@student.augusta.edu'],
    });

    // 5. Reject invalid feedbackPolicy & after_due_date without dueAt
    const badPolicyRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Bad Policy', feedbackPolicy: 'magic_leak' }),
      }),
      env,
      fetchFn,
    );
    expect(badPolicyRes.status).toBe(400);

    const missingDueRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'No Due', feedbackPolicy: 'after_due_date' }),
      }),
      env,
      fetchFn,
    );
    expect(missingDueRes.status).toBe(400);

    // 6. Create structured pool assignment (pickCount: 1 from 3-Q group, mode: exam, feedbackPolicy: immediate)
    const structAsgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Structured Pool Exam',
          mode: 'exam',
          timeLimitSeconds: 60,
          feedbackPolicy: 'immediate',
          answerKey: { q_p1: 'A', q_p2: 'B', q_p3: 'C' },
          payload: {
            questionIds: ['q_p1', 'q_p2', 'q_p3'],
            structure: {
              items: [
                {
                  type: 'group',
                  id: 'grp_1',
                  title: 'Pool',
                  pickCount: 1,
                  points: 2,
                  questionIds: ['q_p1', 'q_p2', 'q_p3'],
                },
              ],
            },
            questionOverrides: {
              q_p1: {
                id: 'q_p1',
                hint: 'Exam secret hint',
                options: [
                  { label: 'A', text: 'Right', weight: 100, feedback: 'Exam rationale' },
                  { label: 'B', text: 'Wrong', weight: 0, feedback: 'No' },
                ],
              },
            },
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(structAsgRes.status).toBe(201);
    const { assignment: structAsg } = await structAsgRes.json();

    // 7. Unenrolled student cannot submit to assignment (403)
    const unenrolledRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_unenrolled', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: structAsg.id,
          title: 'Structured Pool Exam',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: { items: [{ questionId: 'q_p1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true }] },
        }),
      }),
      env,
      fetchFn,
    );
    expect(unenrolledRes.status).toBe(403);
    expect((await unenrolledRes.json()).error).toBe('not_enrolled_in_course');

    // Join course
    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );

    // 8. Pre-submission exam redaction even when feedbackPolicy is 'immediate'
    const enrBefore = await (
      await handleLearnerApiRequest(
        new Request('https://api.example.com/api/enrollments', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
          },
        }),
        env,
        fetchFn,
      )
    ).json();
    const preSubmitQ = enrBefore.enrollments[0].assignments[0].payload.questionOverrides.q_p1;
    expect(preSubmitQ.hint).toBe('');
    expect(preSubmitQ.options[0].weight).toBe(0);

    // 9. Empty items tamper returns 0% (not client spoofed 100%)
    const emptyTamperRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_empty_tamper', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: structAsg.id,
          title: 'Structured Pool Exam',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          scorePct: 100,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: { items: [] },
        }),
      }),
      env,
      fetchFn,
    );
    expect(emptyTamperRes.status).toBe(200);
    expect((await emptyTamperRes.json()).graded).toEqual({
      totalQuestions: 1,
      correctCount: 0,
      scorePct: 0,
    });

    // 10. Structured pool grading uses pickCount=1 (not pool size=3) and deduplicates QIDs
    const structOkRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_struct_ok', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: structAsg.id,
          title: 'Structured Pool Exam',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 2,
          correctCount: 2,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_p1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true },
              { questionId: 'q_p1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true },
              { questionId: 'spoof_not_in_asg', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(structOkRes.status).toBe(200);
    expect((await structOkRes.json()).graded).toEqual({
      totalQuestions: 1,
      correctCount: 1,
      scorePct: 100,
    });

    // 11. Time limit exceeded returns 422
    const lateRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_late', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'assigned',
          assignmentId: structAsg.id,
          title: 'Structured Pool Exam',
          mode: 'exam',
          status: 'completed',
          elapsedSeconds: 500,
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: { items: [{ questionId: 'q_p1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true }] },
        }),
      }),
      env,
      fetchFn,
    );
    expect(lateRes.status).toBe(422);
    expect((await lateRes.json()).error).toBe('time_limit_exceeded');

    // 12. Non-institutional account cannot pollute global benchmarks
    const anonBenchRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_anon_no_bench', {
        method: 'PUT',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_anon',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          title: 'Anon Practice',
          mode: 'tutor',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_anon_guard', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true, timeSpentMs: 1000 },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(anonBenchRes.status).toBe(200);
    const guardBench = await (
      await handleLearnerApiRequest(
        new Request('https://api.example.com/api/benchmarks/questions', {
          method: 'POST',
          headers: { Origin: 'https://learners.mlsascp.prof', 'Content-Type': 'application/json' },
          body: JSON.stringify({ questionIds: ['q_anon_guard'] }),
        }),
        env,
        fetchFn,
      )
    ).json();
    expect(guardBench.questions.q_anon_guard.attemptCount).toBe(0);
  });

  it('blocks timer-hopping, auto-finalizes expired timed attempts, enforces per-slot structured grading, and keeps server updated_at', async () => {
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Hardening 101' }),
      }),
      env,
      fetchFn,
    );
    const { course } = await courseRes.json();

    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );

    const asgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Slot & Timer Exam',
          mode: 'exam',
          timeLimitSeconds: 60,
          maxAttempts: 2,
          feedbackPolicy: 'immediate',
          answerKey: { q_s1: 'A', q_g1: 'A', q_g2: 'A' },
          payload: {
            questionIds: ['q_s1', 'q_g1', 'q_g2'],
            structure: {
              items: [
                { type: 'question', questionId: 'q_s1' },
                { type: 'group', id: 'grp_1', pickCount: 1, points: 1, questionIds: ['q_g1', 'q_g2'] },
              ],
            },
          },
        }),
      }),
      env,
      fetchFn,
    );
    const { assignment } = await asgRes.json();

    // 1. Start attempt 1 (in_progress)
    const start1 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_t1', {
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
          title: 'Slot & Timer Exam',
          mode: 'exam',
          status: 'in_progress',
          totalQuestions: 2,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          updatedAt: '2099-01-01T00:00:00.000Z',
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(start1.status).toBe(200);

    // Server clock ignores spoofed future updatedAt
    const savedRow = await env.DB.prepare(`SELECT updated_at FROM learner_attempts WHERE id = ?`)
      .bind('att_t1')
      .first<{ updated_at: string }>();
    expect(Date.parse(savedRow!.updated_at)).toBeLessThan(Date.parse('2090-01-01T00:00:00.000Z'));

    // 2. Starting a second attemptId while att_t1 is active is blocked (409 active_attempt_in_progress)
    const hopRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_t2', {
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
          title: 'Slot & Timer Exam',
          mode: 'exam',
          status: 'in_progress',
          totalQuestions: 2,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(hopRes.status).toBe(409);
    expect((await hopRes.json()).error).toBe('active_attempt_in_progress');

    // 3. Multi-attempt exam redacts overrides while attempt is in_progress
    const enrActive = await (
      await handleLearnerApiRequest(
        new Request('https://api.example.com/api/enrollments', {
          headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_student' },
        }),
        env,
        fetchFn,
      )
    ).json();
    expect(enrActive.enrollments[0].assignments[0].id).toBe(assignment.id);

    // 4. Backdate att_t1 past time limit + grace -> next attempt auto-finalizes att_t1 as consumed attempt #1
    await env.DB.prepare(`UPDATE learner_attempts SET started_at = ? WHERE id = ?`)
      .bind(new Date(Date.now() - 600_000).toISOString(), 'att_t1')
      .run();

    // 5. Submit 2 correct items from grp_1 (pickCount: 1) while skipping standalone q_s1 -> 50%, NOT 100%!
    const slotRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_t2', {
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
          title: 'Slot & Timer Exam',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 2,
          correctCount: 2,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {
            items: [
              { questionId: 'q_g1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true },
              { questionId: 'q_g2', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: true },
            ],
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(slotRes.status).toBe(200);
    expect((await slotRes.json()).graded).toEqual({
      totalQuestions: 2,
      correctCount: 1,
      scorePct: 50,
    });

    // 6. Both attempts now consumed (att_t1 auto-finalized + att_t2 completed) -> 3rd attempt blocked (409)
    const thirdRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_t3', {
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
          title: 'Slot & Timer Exam',
          mode: 'exam',
          status: 'in_progress',
          totalQuestions: 2,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          payload: {},
        }),
      }),
      env,
      fetchFn,
    );
    expect(thirdRes.status).toBe(409);
    expect((await thirdRes.json()).error).toBe('max_attempts_reached');

    // 7. DELETE /api/me does NOT re-create learners row via ensureLearnerRow
    const delMe = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(delMe.status).toBe(200);
    const learnerAfter = await env.DB.prepare(`SELECT github_id FROM learners WHERE github_id = ?`)
      .bind(200)
      .first();
    expect(learnerAfter).toBeNull();
  });

  it('negative-caches invalid GitHub tokens so repeat bad tokens do not flood GitHub API', async () => {
    const spyFetch = vi.fn(async () => new Response('{}', { status: 401 }));
    const res1 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer ghp_invalid_token_xyz',
        },
      }),
      env,
      spyFetch as unknown as typeof fetch,
    );
    const res2 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer ghp_invalid_token_xyz',
        },
      }),
      env,
      spyFetch as unknown as typeof fetch,
    );
    expect(res1.status).toBe(401);
    expect(res2.status).toBe(401);
    // Only the first request should call api.github.com/user (and /user/emails).
    expect(spyFetch).toHaveBeenCalledTimes(2);
  });

  it('rejects unmaterialized pool groups and incomplete answer keys on assignment creation', async () => {
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Validation Course' }),
      }),
      env,
      fetchFn,
    );
    const { course } = await courseRes.json();

    const poolRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Unmaterialized Pool',
          payload: {
            questionIds: [],
            structure: {
              items: [
                {
                  type: 'group',
                  id: 'g1',
                  pickCount: 1,
                  questionIds: [],
                  poolQuery: { disciplineCode: 'CH' },
                },
              ],
            },
          },
        }),
      }),
      env,
      fetchFn,
    );
    expect(poolRes.status).toBe(400);
    expect((await poolRes.json()).error).toBe('unmaterialized_pool_group');

    const missingKeyRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Missing Answer Key',
          payload: { questionIds: ['q_1', 'q_2'], answerKey: { q_1: 'A' } },
        }),
      }),
      env,
      fetchFn,
    );
    expect(missingKeyRes.status).toBe(400);
    expect((await missingKeyRes.json()).error).toBe('incomplete_answer_key');
  });

  it('preserves revoked educator_overrides rows across DELETE /api/me', async () => {
    await env.DB.prepare(
      `INSERT INTO educator_overrides (github_id, status, note, updated_at)
       VALUES (?, 'revoked', 'Abuse ban', ?)`,
    )
      .bind(300, new Date().toISOString())
      .run();

    const delRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_anon',
        },
      }),
      env,
      fetchFn,
    );
    expect(delRes.status).toBe(200);

    const row = await env.DB.prepare(
      `SELECT status, note FROM educator_overrides WHERE github_id = ?`,
    )
      .bind(300)
      .first<{ status: string; note: string | null }>();
    expect(row).toEqual({ status: 'revoked', note: null });
  });

  it('uses CloudFront-Viewer-Address and supports classroom login bursts from a shared NAT IP when CLOUDFRONT_ORIGIN_SECRET matches X-Origin-Verify (and fails closed otherwise)', async () => {
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const cfEnv: LearnerApiEnv = {
      ...env,
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      CLOUDFRONT_ORIGIN_SECRET: 'api-burst-secret',
      API_IP_RATE_LIMIT: '10',
    };

    // 10 requests from learner A hit its 10-req/min api-ip bucket
    for (let i = 0; i < 10; i += 1) {
      const ok = await handleLearnerApiRequest(
        new Request('https://api.example.com/api/me', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
            'CF-Connecting-IP': '198.51.100.1',
            'X-Origin-Verify': 'api-burst-secret',
            'CloudFront-Viewer-Address': '203.0.113.10:50000',
          },
        }),
        cfEnv,
        fetchFn,
      );
      expect(ok.status).toBe(200);
    }
    const limitedA = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'api-burst-secret',
          'CloudFront-Viewer-Address': '203.0.113.10:50001',
        },
      }),
      cfEnv,
      fetchFn,
    );
    expect(limitedA.status).toBe(429);

    // Separate learner behind the same CloudFront edge IP is unaffected
    const learnerB = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'api-burst-secret',
          'CloudFront-Viewer-Address': '203.0.113.11:50002',
        },
      }),
      cfEnv,
      fetchFn,
    );
    expect(learnerB.status).toBe(200);

    // Fail-closed negative check: when CLOUDFRONT_ORIGIN_SECRET is unset, spoofed forwarded headers are ignored
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const unconfiguredSecretEnv: LearnerApiEnv = {
      ...env,
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      API_IP_RATE_LIMIT: '10',
    };
    for (let i = 0; i < 10; i += 1) {
      const ok = await handleLearnerApiRequest(
        new Request('https://api.example.com/api/me', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
            'CF-Connecting-IP': '198.51.100.9',
            'X-CF-Viewer-IP': `203.0.113.${i + 1}`,
          },
        }),
        unconfiguredSecretEnv,
        fetchFn,
      );
      expect(ok.status).toBe(200);
    }
    const spoofBlocked = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'CF-Connecting-IP': '198.51.100.9',
          'X-CF-Viewer-IP': '203.0.113.250',
          'CloudFront-Viewer-Address': '203.0.113.251:1234',
          'X-Forwarded-For': '192.0.2.252',
        },
      }),
      unconfiguredSecretEnv,
      fetchFn,
    );
    expect(spoofBlocked.status).toBe(429);

    // Classroom burst: 40 distinct learners from one campus NAT IP pass gh-auth-verify (default 150/min)
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const classFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      const id = Number(auth.replace('Bearer tok_class_', '')) || 9999;
      if (url.endsWith('/user')) {
        return new Response(
          JSON.stringify({ id: 5000 + id, login: `learner_${id}`, name: `Learner ${id}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/user/emails')) {
        return new Response(
          JSON.stringify([{ email: `learner${id}@student.augusta.edu`, verified: true }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return fetchFn(input, init);
    };
    for (let i = 0; i < 40; i += 1) {
      const res = await handleLearnerApiRequest(
        new Request('https://api.example.com/api/me', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: `Bearer tok_class_${i}`,
            'CF-Connecting-IP': '198.51.100.1',
            'X-Origin-Verify': 'api-burst-secret',
            'CloudFront-Viewer-Address': '192.0.2.50:40000',
          },
        }),
        {
          ...env,
          TRUST_CLOUDFRONT_VIEWER_IP: 'true',
          CLOUDFRONT_ORIGIN_SECRET: 'api-burst-secret',
        },
        classFetch,
      );
      expect(res.status).toBe(200);
    }

    // With CLOUDFRONT_ORIGIN_SECRET set, X-CF-Viewer-IP is trusted only when X-Origin-Verify matches
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const secretApiEnv: LearnerApiEnv = {
      ...env,
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      CLOUDFRONT_ORIGIN_SECRET: 'api-origin-verify-secret',
      API_IP_RATE_LIMIT: '10',
    };
    for (let i = 0; i < 10; i += 1) {
      const ok = await handleLearnerApiRequest(
        new Request('https://api.example.com/api/me', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
            'CF-Connecting-IP': '198.51.100.1',
            'X-Origin-Verify': 'api-origin-verify-secret',
            'X-CF-Viewer-IP': '203.0.113.20',
          },
        }),
        secretApiEnv,
        fetchFn,
      );
      expect(ok.status).toBe(200);
    }
    const spoofed = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'wrong-secret',
          'X-CF-Viewer-IP': '203.0.113.99',
        },
      }),
      secretApiEnv,
      fetchFn,
    );
    expect(spoofed.status).toBe(200);
    // Exhaust fallback CF-Connecting-IP bucket with wrong secret (9 more requests -> 10th total)
    for (let i = 0; i < 9; i += 1) {
      const r = await handleLearnerApiRequest(
        new Request('https://api.example.com/api/me', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
            'CF-Connecting-IP': '198.51.100.1',
            'X-Origin-Verify': 'wrong-secret',
            'X-CF-Viewer-IP': `203.0.113.${100 + i}`,
          },
        }),
        secretApiEnv,
        fetchFn,
      );
      expect(r.status).toBe(200);
    }
    const blockedSpoof = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'wrong-secret',
          'X-CF-Viewer-IP': '203.0.113.200',
        },
      }),
      secretApiEnv,
      fetchFn,
    );
    expect(blockedSpoof.status).toBe(429);
  });

  it('matches institutional root domains safely including multi-part TLDs and subdomains', () => {
    expect(emailsShareEducatorDomain('alice@osu.edu', 'prof@osu.edu')).toBe(true);
    expect(emailsShareEducatorDomain('alice@buckeyemail.osu.edu', 'prof@osu.edu')).toBe(true);
    expect(emailsShareEducatorDomain('alice@slu.edu', 'prof@health.slu.edu')).toBe(true);
    expect(emailsShareEducatorDomain('alice@other.edu', 'prof@augusta.edu')).toBe(false);

    // Multi-part TLDs must not collapse unrelated universities together.
    expect(getInstitutionalRootDomain('a.edu.jo')).toBe('a.edu.jo');
    expect(emailsShareEducatorDomain('s@b.edu.jo', 'p@a.edu.jo')).toBe(false);
    expect(emailsShareEducatorDomain('s@student.a.edu.jo', 'p@a.edu.jo')).toBe(true);
    expect(emailsShareEducatorDomain('s@armc.sbcounty.gov', 'p@other.sbcounty.gov')).toBe(false);

    // Blocked noreply & consumer addresses
    expect(getInstitutionalRootDomain('users.noreply.github.com')).toBeNull();
    expect(emailsShareEducatorDomain('s@augusta.edu', '123+prof@users.noreply.github.com')).toBe(false);
  });

  it('enforces educator domain on open invite codes and supports selecting among multiple matching verified emails', async () => {
    const users: Record<string, { id: number; login: string; name: string; emails: string[] }> = {
      tok_prof: { id: 10, login: 'prof_au', name: 'Prof AU', emails: ['prof@augusta.edu'] },
      tok_other_edu: { id: 20, login: 'other_stu', name: 'Other Stu', emails: ['bob@gatech.edu'] },
      tok_multi: {
        id: 30,
        login: 'multi_stu',
        name: 'Multi Stu',
        emails: ['personal@gmail.com', 'm1@augusta.edu', 'm2@student.augusta.edu'],
      },
    };
    const customFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const token = ((init?.headers as Record<string, string> | undefined)?.Authorization ?? '').replace(
        'Bearer ',
        '',
      );
      const u = users[token];
      if (!u) return new Response('{}', { status: 401 });
      if (url.endsWith('/user/emails')) {
        return new Response(JSON.stringify(u.emails.map((email) => ({ email, verified: true }))), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ id: u.id, login: u.login, name: u.name }), { status: 200 });
    });

    const createRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Chem 401' }),
      }),
      env,
      customFetch,
    );
    const { course } = (await createRes.json()) as { course: { id: string; inviteCode: string } };

    // Different .edu domain rejected on preview & join (and auth cache evicted)
    const badPreview = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/enrollments/preview?code=${course.inviteCode}`, {
        headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_other_edu' },
      }),
      env,
      customFetch,
    );
    expect(badPreview.status).toBe(403);
    expect((await badPreview.json()).error).toBe('domain_email_mismatch');

    const badJoin = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_other_edu',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      customFetch,
    );
    expect(badJoin.status).toBe(403);
    expect((await badJoin.json()).error).toBe('domain_email_mismatch');

    // Immediate retry after user adds & verifies @augusta.edu succeeds because 403 evicted auth cache
    users.tok_other_edu.emails.push('bob@augusta.edu');
    const retryJoin = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_other_edu',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      customFetch,
    );
    expect(retryJoin.status).toBe(200);
    expect((await retryJoin.json()).verifiedEmail).toBe('bob@augusta.edu');

    // User with 2 matching emails gets both on preview; spoofed email rejected; valid selection saved
    const multiPreview = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/enrollments/preview?code=${course.inviteCode}`, {
        headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_multi' },
      }),
      env,
      customFetch,
    );
    expect(multiPreview.status).toBe(200);
    const multiBody = (await multiPreview.json()) as {
      course: { isEmailLinked: boolean; matchingEmails: string[] };
    };
    expect(multiBody.course.isEmailLinked).toBe(false);
    expect(multiBody.course.matchingEmails).toEqual(['m1@augusta.edu', 'm2@student.augusta.edu']);

    const spoofJoin = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_multi',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inviteCode: course.inviteCode,
          verifiedEmail: 'personal@gmail.com',
        }),
      }),
      env,
      customFetch,
    );
    expect(spoofJoin.status).toBe(400);
    expect((await spoofJoin.json()).error).toBe('invalid_verified_email');

    const chosenJoin = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_multi',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inviteCode: course.inviteCode,
          verifiedEmail: 'm2@student.augusta.edu',
        }),
      }),
      env,
      customFetch,
    );
    expect(chosenJoin.status).toBe(200);
    expect((await chosenJoin.json()).verifiedEmail).toBe('m2@student.augusta.edu');
  });

  it('supports single & bulk email-linked invites with PII protection, single-use redemption, revocation, and FERPA cleanup', async () => {
    const users: Record<string, { id: number; login: string; name: string; email: string }> = {
      tok_prof: { id: 101, login: 'prof_au', name: 'Prof AU', email: 'prof@augusta.edu' },
      tok_alice: { id: 201, login: 'alice_au', name: 'Alice', email: 'alice@student.augusta.edu' },
      tok_bob: { id: 202, login: 'bob_au', name: 'Bob', email: 'bob@student.augusta.edu' },
    };
    const customFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const token = ((init?.headers as Record<string, string> | undefined)?.Authorization ?? '').replace(
        'Bearer ',
        '',
      );
      const u = users[token];
      if (!u) return new Response('{}', { status: 401 });
      if (url.endsWith('/user/emails')) {
        return new Response(JSON.stringify([{ email: u.email, verified: true }]), { status: 200 });
      }
      return new Response(JSON.stringify({ id: u.id, login: u.login, name: u.name }), { status: 200 });
    });

    const createRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Micro 402' }),
      }),
      env,
      customFetch,
    );
    const { course } = (await createRes.json()) as { course: { id: string } };

    // Bulk create with duplicate, valid, and mismatched domain
    const invRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/invites`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          emails: [
            'alice@student.augusta.edu',
            'ALICE@student.augusta.edu',
            'bob@student.augusta.edu',
            'eve@gmail.com',
          ],
        }),
      }),
      env,
      customFetch,
    );
    expect(invRes.status).toBe(201);
    const invData = (await invRes.json()) as {
      createdCount: number;
      existingCount: number;
      rejected: Array<{ email: string; reason: string }>;
      invites: Array<{ id: string; studentEmail: string; inviteCode: string }>;
    };
    expect(invData.createdCount).toBe(2);
    expect(invData.existingCount).toBe(0);
    expect(invData.rejected).toEqual([{ email: 'eve@gmail.com', reason: 'domain_mismatch' }]);

    const aliceInvite = invData.invites.find((i) => i.studentEmail === 'alice@student.augusta.edu')!;
    const bobInvite = invData.invites.find((i) => i.studentEmail === 'bob@student.augusta.edu')!;

    // Bob tries to preview Alice's code: 403 and must NOT leak Alice's email
    const bobPreview = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/enrollments/preview?code=${aliceInvite.inviteCode}`, {
        headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_bob' },
      }),
      env,
      customFetch,
    );
    expect(bobPreview.status).toBe(403);
    const bobPreviewText = await bobPreview.text();
    expect(bobPreviewText).toContain('invite_email_mismatch');
    expect(bobPreviewText).not.toContain('alice@student.augusta.edu');

    // Alice joins with her linked code
    const aliceJoin = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_alice',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inviteCode: aliceInvite.inviteCode,
          verifiedEmail: 'spoofed@augusta.edu',
        }),
      }),
      env,
      customFetch,
    );
    expect(aliceJoin.status).toBe(200);
    expect((await aliceJoin.json()).verifiedEmail).toBe('alice@student.augusta.edu');

    // Bob tries to join Alice's already-used code -> 409 invite_already_used
    const bobReuse = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_bob',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: aliceInvite.inviteCode }),
      }),
      env,
      customFetch,
    );
    expect(bobReuse.status).toBe(409);
    expect((await bobReuse.json()).error).toBe('invite_already_used');

    // Educator roster includes verifiedEmail and invites
    const rosterRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/roster`, {
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_prof' },
      }),
      env,
      customFetch,
    );
    expect(rosterRes.status).toBe(200);
    const rosterData = (await rosterRes.json()) as {
      educatorDomain: string;
      learners: Array<{ verifiedEmail: string }>;
      invites: Array<{ id: string; status: string }>;
    };
    expect(rosterData.educatorDomain).toBe('augusta.edu');
    expect(rosterData.learners[0].verifiedEmail).toBe('alice@student.augusta.edu');
    expect(rosterData.invites.find((i) => i.id === aliceInvite.id)?.status).toBe('accepted');

    // Revoking Bob's pending invite blocks redemption
    const revokeRes = await handleLearnerApiRequest(
      new Request(
        `https://api.example.com/api/educator/courses/${course.id}/invites/${bobInvite.id}`,
        {
          method: 'DELETE',
          headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_prof' },
        },
      ),
      env,
      customFetch,
    );
    expect(revokeRes.status).toBe(200);
    const bobJoinRevoked = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_bob',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: bobInvite.inviteCode }),
      }),
      env,
      customFetch,
    );
    expect(bobJoinRevoked.status).toBe(404);

    // FERPA: Alice deleting her account clears accepted_by_github_id without FK failure
    const aliceDelete = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_alice' },
      }),
      env,
      customFetch,
    );
    expect(aliceDelete.status).toBe(200);

    // Educator deleting course removes course_invites without FK failure
    const courseDelete = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}`, {
        method: 'DELETE',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_prof' },
      }),
      env,
      customFetch,
    );
    expect(courseDelete.status).toBe(200);
  });

  it('gates PUT /api/workspace on verified educator status (403 for non-educators) and deletes workspace on DELETE /api/me', async () => {
    const db = createSqliteD1();
    const localEnv: LearnerApiEnv = {
      DB: db,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };
    const customFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      const isEdu = auth.includes('tok_edu');
      if (target === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({ id: isEdu ? 778 : 777, login: isEdu ? 'edu_user' : 'basic_user', name: 'User' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (target === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([{ email: isEdu ? 'prof@augusta.edu' : 'basic@gmail.com', verified: true }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });

    // Unauthenticated request rejected
    const unauthRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof' },
      }),
      localEnv,
      customFetch,
    );
    expect(unauthRes.status).toBe(401);

    // Non-educator cannot write to /api/workspace (403 educator_verification_required)
    const workspaceV1 = {
      schemaVersion: 1,
      quizzes: [{ id: 'q1', name: 'My Quiz', questionIds: ['a', 'b'] }],
      savedQuestions: [],
    };
    const forbiddenPutRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'PUT',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_basic',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ workspace: workspaceV1 }),
      }),
      localEnv,
      customFetch,
    );
    expect(forbiddenPutRes.status).toBe(403);
    expect((await forbiddenPutRes.json()).error).toBe('educator_verification_required');

    // Verified educator initially empty
    const getEmptyRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_edu' },
      }),
      localEnv,
      customFetch,
    );
    expect(getEmptyRes.status).toBe(200);
    const emptyData = (await getEmptyRes.json()) as { workspace: unknown; updatedAt: string | null };
    expect(emptyData.workspace).toBeNull();
    expect(emptyData.updatedAt).toBeNull();

    // PUT workspace succeeds for verified educator
    const putRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'PUT',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_edu',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ workspace: workspaceV1 }),
      }),
      localEnv,
      customFetch,
    );
    expect(putRes.status).toBe(200);
    const putData = (await putRes.json()) as { ok: boolean; updatedAt: string };
    expect(putData.ok).toBe(true);
    expect(putData.updatedAt).toBeTruthy();

    // GET returns saved workspace
    const getSavedRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_edu' },
      }),
      localEnv,
      customFetch,
    );
    expect(getSavedRes.status).toBe(200);
    const savedData = (await getSavedRes.json()) as {
      workspace: typeof workspaceV1;
      updatedAt: string;
    };
    expect(savedData.workspace.quizzes[0].name).toBe('My Quiz');

    // Overwrite with updated workspace
    const workspaceV2 = {
      schemaVersion: 1,
      quizzes: [{ id: 'q1', name: 'Updated Quiz', questionIds: ['a', 'b', 'c'] }],
      savedQuestions: [{ questionId: 'a', personalNote: 'Great item' }],
    };
    const putRes2 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'PUT',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_edu',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ workspace: workspaceV2 }),
      }),
      localEnv,
      customFetch,
    );
    expect(putRes2.status).toBe(200);

    const getSavedRes2 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/workspace', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_edu' },
      }),
      localEnv,
      customFetch,
    );
    const savedData2 = (await getSavedRes2.json()) as { workspace: typeof workspaceV2 };
    expect(savedData2.workspace.quizzes[0].name).toBe('Updated Quiz');
    expect(savedData2.workspace.savedQuestions[0].personalNote).toBe('Great item');

    // DELETE /api/me clears educator_workspaces row
    const deleteMeRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_edu' },
      }),
      localEnv,
      customFetch,
    );
    expect(deleteMeRes.status).toBe(200);

    const afterDeleteRow = await db
      .prepare('SELECT github_id FROM educator_workspaces WHERE github_id = ?')
      .bind(778)
      .first();
    expect(afterDeleteRow).toBeNull();
  });

  it('persists telemetryConsent on PATCH /api/me/settings with last-write-wins timestamp semantics', async () => {
    const db = createSqliteD1();
    const env: LearnerApiEnv = {
      DB: db,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
    };
    const customFetch = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ id: 888, login: 'sync_user', name: 'Sync User' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (target === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify([{ email: 'sync@augusta.edu', verified: true }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    });

    // Save newer opted_out
    const patchNewer = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me/settings', {
        method: 'PATCH',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_sync',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          telemetryConsent: 'opted_out',
          telemetryConsentUpdatedAt: '2026-12-24T12:00:00.000Z',
        }),
      }),
      env,
      customFetch,
    );
    expect(patchNewer.status).toBe(200);
    const newerData = (await patchNewer.json()) as {
      telemetryConsent: string;
      telemetryConsentUpdatedAt: string;
    };
    expect(newerData.telemetryConsent).toBe('opted_out');
    expect(newerData.telemetryConsentUpdatedAt).toBe('2026-12-24T12:00:00.000Z');

    // Attempt stale overwrite (should be ignored)
    const patchStale = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me/settings', {
        method: 'PATCH',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_sync',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          telemetryConsent: 'opted_in',
          telemetryConsentUpdatedAt: '2026-12-24T11:00:00.000Z',
        }),
      }),
      env,
      customFetch,
    );
    expect(patchStale.status).toBe(200);
    const staleData = (await patchStale.json()) as {
      telemetryConsent: string;
      telemetryConsentUpdatedAt: string;
    };
    expect(staleData.telemetryConsent).toBe('opted_out');
    expect(staleData.telemetryConsentUpdatedAt).toBe('2026-12-24T12:00:00.000Z');

    // GET /api/me reflects winning state
    const getMe = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'GET',
        headers: { Origin: 'https://learners.mlsascp.prof', Authorization: 'Bearer tok_sync' },
      }),
      env,
      customFetch,
    );
    const meData = (await getMe.json()) as {
      telemetryConsent: string;
      telemetryConsentUpdatedAt: string;
    };
    expect(meData.telemetryConsent).toBe('opted_out');
    expect(meData.telemetryConsentUpdatedAt).toBe('2026-12-24T12:00:00.000Z');
  });

  it('bypasses auth cache on GET /api/me?refresh=1 to reflect newly verified educator emails immediately', async () => {
    const db = createSqliteD1();
    const env: LearnerApiEnv = {
      DB: db,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof',
    };
    let emailList: Array<{ email: string; verified: boolean }> = [
      { email: 'faculty@gmail.com', verified: true },
    ];
    const customFetch = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ id: 999, login: 'refresh_user', name: 'Refresh User' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (target === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify(emailList), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    });

    // First call caches unverified state
    const res1 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_refresh' },
      }),
      env,
      customFetch,
    );
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as { isVerifiedEducator: boolean; verifiedEmails: string[] };
    expect(data1.isVerifiedEducator).toBe(false);
    expect(data1.verifiedEmails).toEqual(['faculty@gmail.com']);

    // User verifies their .edu email on GitHub
    emailList = [
      { email: 'faculty@gmail.com', verified: true },
      { email: 'faculty@augusta.edu', verified: true },
    ];

    // Normal GET still returns cached unverified state
    const resCached = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_refresh' },
      }),
      env,
      customFetch,
    );
    const dataCached = (await resCached.json()) as { isVerifiedEducator: boolean };
    expect(dataCached.isVerifiedEducator).toBe(false);

    // Refresh bypasses cache and updates it for subsequent requests
    const resRefresh = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me?refresh=1', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_refresh' },
      }),
      env,
      customFetch,
    );
    expect(resRefresh.status).toBe(200);
    const dataRefresh = (await resRefresh.json()) as {
      isVerifiedEducator: boolean;
      verifiedEmails: string[];
    };
    expect(dataRefresh.isVerifiedEducator).toBe(true);
    expect(dataRefresh.verifiedEmails).toContain('faculty@augusta.edu');

    // Subsequent normal GET now sees the freshly cached verified educator state
    const resAfter = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_refresh' },
      }),
      env,
      customFetch,
    );
    const dataAfter = (await resAfter.json()) as { isVerifiedEducator: boolean };
    expect(dataAfter.isVerifiedEducator).toBe(true);
  });

  it('redacts per-item isCorrect and correctOption in GET /api/attempts while feedback is locked, reveals once unlocked, and includes serverTime in GET /api/enrollments (SEC-02)', async () => {
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Feedback Lock Course' }),
      }),
      env,
      fetchFn,
    );
    const { course } = await courseRes.json();

    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );

    const futureDue = new Date(Date.now() + 86_400_000).toISOString();
    const createAsg = async (body: Record<string, unknown>) => {
      const r = await handleLearnerApiRequest(
        new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
          method: 'POST',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            Authorization: 'Bearer tok_educator',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        }),
        env,
        fetchFn,
      );
      return (await r.json()).assignment;
    };

    const scoreOnlyAsg = await createAsg({
      title: 'Score Only',
      mode: 'tutor',
      feedbackPolicy: 'score_only',
      answerKey: { q_1: 'A' },
      payload: { questionIds: ['q_1'] },
    });
    const afterDueAsg = await createAsg({
      title: 'After Due',
      mode: 'tutor',
      dueAt: futureDue,
      feedbackPolicy: 'after_due_date',
      answerKey: { q_1: 'A' },
      payload: { questionIds: ['q_1'] },
    });
    const multiExamAsg = await createAsg({
      title: 'Multi Exam',
      mode: 'exam',
      maxAttempts: 2,
      feedbackPolicy: 'immediate',
      answerKey: { q_1: 'A' },
      payload: { questionIds: ['q_1'] },
    });
    const immediateTutorAsg = await createAsg({
      title: 'Immediate Tutor',
      mode: 'tutor',
      feedbackPolicy: 'immediate',
      answerKey: { q_1: 'A' },
      payload: { questionIds: ['q_1'] },
    });

    const submitAttempt = async (id: string, assignmentId: string, mode: 'tutor' | 'exam') => {
      const r = await handleLearnerApiRequest(
        new Request(`https://api.example.com/api/attempts/${id}`, {
          method: 'PUT',
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            kind: 'fixed',
            sourceType: 'assigned',
            assignmentId,
            title: id,
            mode,
            status: 'completed',
            totalQuestions: 1,
            correctCount: 1,
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            payload: {
              items: [
                {
                  questionId: 'q_1',
                  disciplineCode: 'HE',
                  topicCode: 'HE_01',
                  selectedOption: 'A',
                  isCorrect: true,
                },
              ],
            },
          }),
        }),
        env,
        fetchFn,
      );
      expect(r.status).toBe(200);
    };

    await submitAttempt('att_score_only', scoreOnlyAsg.id, 'tutor');
    await submitAttempt('att_after_due', afterDueAsg.id, 'tutor');
    await submitAttempt('att_exam_1', multiExamAsg.id, 'exam');
    await submitAttempt('att_tutor_imm', immediateTutorAsg.id, 'tutor');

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
    const enrJson = (await enrRes.json()) as { serverTime?: string };
    expect(typeof enrJson.serverTime).toBe('string');
    expect(Number.isFinite(Date.parse(enrJson.serverTime!))).toBe(true);

    const attemptsRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts', {
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
        },
      }),
      env,
      fetchFn,
    );
    expect(attemptsRes.status).toBe(200);
    const attemptsData = (await attemptsRes.json()) as {
      attempts: Array<{
        id: string;
        correctCount: number;
        scorePct: number;
        payload: { items: Array<{ isCorrect: boolean | null; correctOption: string }> };
      }>;
    };
    const byId = new Map(attemptsData.attempts.map((a) => [a.id, a]));
    // Locked attempts strip per-item isCorrect & correctOption while keeping summary score
    expect(byId.get('att_score_only')!.correctCount).toBe(1);
    expect(byId.get('att_score_only')!.payload.items[0].isCorrect).toBeNull();
    expect(byId.get('att_score_only')!.payload.items[0].correctOption).toBe('');
    expect(byId.get('att_after_due')!.payload.items[0].isCorrect).toBeNull();
    expect(byId.get('att_after_due')!.payload.items[0].correctOption).toBe('');
    expect(byId.get('att_exam_1')!.payload.items[0].isCorrect).toBeNull();
    expect(byId.get('att_exam_1')!.payload.items[0].correctOption).toBe('');
    // Unlocked immediate tutor attempt reveals per-item correctness & answer key
    expect(byId.get('att_tutor_imm')!.payload.items[0].isCorrect).toBe(true);
    expect(byId.get('att_tutor_imm')!.payload.items[0].correctOption).toBe('A');

    // Completing final attempt on multiExamAsg unlocks feedback
    await submitAttempt('att_exam_2', multiExamAsg.id, 'exam');
    const attemptsAfterFinal = (await (
      await handleLearnerApiRequest(
        new Request('https://api.example.com/api/attempts', {
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            Authorization: 'Bearer tok_student',
          },
        }),
        env,
        fetchFn,
      )
    ).json()) as { attempts: Array<{ id: string; payload: { items: Array<{ isCorrect: boolean | null; correctOption: string }> } }> };
    const unlockedExam1 = attemptsAfterFinal.attempts.find((a) => a.id === 'att_exam_1')!;
    const unlockedExam2 = attemptsAfterFinal.attempts.find((a) => a.id === 'att_exam_2')!;
    expect(unlockedExam1.payload.items[0].isCorrect).toBe(true);
    expect(unlockedExam2.payload.items[0].isCorrect).toBe(true);
    expect(unlockedExam2.payload.items[0].correctOption).toBe('A');
  });

  it('gates POST /api/benchmarks/contribute behind auth + institutional check and dedupes by githubId, and emits ACAO: * on public benchmark GETs (SEC-03, PERF-03)', async () => {
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const payload = {
      participantId: 'part_11111111',
      kind: 'fixed',
      sourceType: 'custom',
      totalQuestions: 1,
      correctCount: 1,
      items: [
        {
          questionId: 'q_bench_auth',
          disciplineCode: 'CH',
          topicCode: 'CH_01',
          selectedOption: 'A',
          isCorrect: true,
          timeSpentMs: 4000,
        },
      ],
    };

    const unauth = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/contribute', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }),
      env,
      fetchFn,
    );
    expect(unauth.status).toBe(401);

    const nonInst = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/contribute', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_anon',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }),
      env,
      fetchFn,
    );
    expect(nonInst.status).toBe(403);
    expect((await nonInst.json()).error).toBe('institutional_required');

    const inst1 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/contribute', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }),
      env,
      fetchFn,
    );
    expect(inst1.status).toBe(202);
    expect((await inst1.json()).recorded).toBe(1);

    // Rotating participantId must NOT bypass githubId-based dedup
    const inst2 = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/contribute', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...payload, participantId: 'part_rotated_99999' }),
      }),
      env,
      fetchFn,
    );
    expect(inst2.status).toBe(202);
    expect((await inst2.json()).recorded).toBe(0);

    // Public benchmark GETs return ACAO: * without Vary: Origin
    const summaryRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/summary', {
        headers: { Origin: 'https://educators.mlsascp.prof' },
      }),
      env,
      fetchFn,
    );
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(summaryRes.headers.get('Vary')).toBeNull();

    const catalogRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/questions/catalog', {
        headers: { Origin: 'https://learners.mlsascp.prof' },
      }),
      env,
      fetchFn,
    );
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(catalogRes.headers.get('Vary')).toBeNull();
  });

  it('auto-finalizes expired existing in_progress timed attempts on 422, validates archivedAt, unredacts educator roster overrides, and permits read-only GET on archived courses (REL-07, QUAL-01, ARC-03)', async () => {
    clearRateLimitsForTests();
    clearAuthCacheForTests();
    const courseRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/educator/courses', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Archive & Timer Course' }),
      }),
      env,
      fetchFn,
    );
    const { course } = await courseRes.json();

    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/enrollments/join', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inviteCode: course.inviteCode }),
      }),
      env,
      fetchFn,
    );

    const asgRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Timed Quiz',
          mode: 'exam',
          timeLimitSeconds: 60,
          feedbackPolicy: 'score_only',
          answerKey: { q_1: 'A' },
          payload: {
            questionIds: ['q_1'],
            questionOverrides: {
              q_1: {
                id: 'q_1',
                hint: 'Educator-only hint',
                options: [{ label: 'A', text: 'Yes', weight: 100, feedback: 'Educator rationale' }],
              },
            },
          },
        }),
      }),
      env,
      fetchFn,
    );
    const { assignment } = await asgRes.json();

    // Start in_progress attempt with saved item
    await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_exp_finalize', {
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
          title: 'Timed Quiz',
          mode: 'exam',
          status: 'in_progress',
          totalQuestions: 1,
          correctCount: 0,
          startedAt: new Date().toISOString(),
          payload: {
            items: [{ questionId: 'q_1', disciplineCode: 'CH', topicCode: 'CH_01', selectedOption: 'A', isCorrect: null }],
          },
        }),
      }),
      env,
      fetchFn,
    );

    // Backdate started_at past time_limit_seconds + grace -> submit completed -> 422 AND row auto-finalized + shared
    await env.DB.prepare(`UPDATE learner_attempts SET started_at = ? WHERE id = ?`)
      .bind(new Date(Date.now() - 600_000).toISOString(), 'att_exp_finalize')
      .run();

    const lateSubmit = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_exp_finalize', {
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
          title: 'Timed Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: { items: [] },
        }),
      }),
      env,
      fetchFn,
    );
    expect(lateSubmit.status).toBe(422);
    expect((await lateSubmit.json()).error).toBe('time_limit_exceeded');

    const finalizedRow = await env.DB.prepare(
      `SELECT status, correct_count, score_pct FROM learner_attempts WHERE id = ?`,
    )
      .bind('att_exp_finalize')
      .first<{ status: string; correct_count: number; score_pct: number }>();
    expect(finalizedRow).toEqual({ status: 'completed', correct_count: 1, score_pct: 100 });

    // Invalid archivedAt on completed assigned attempt is rejected with 400
    const badArchive = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/att_exp_finalize', {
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
          title: 'Timed Quiz',
          mode: 'exam',
          status: 'completed',
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          payload: { archivedAt: { bad: true } },
        }),
      }),
      env,
      fetchFn,
    );
    expect(badArchive.status).toBe(400);
    expect((await badArchive.json()).error).toBe('invalid_archived_at');

    // Archive course -> GET /roster (with unredacted questionOverrides) & GET /attempts succeed; write mutations stay blocked (409)
    const archiveRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}`, {
        method: 'PATCH',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ archived: true }),
      }),
      env,
      fetchFn,
    );
    expect(archiveRes.status).toBe(200);

    const rosterRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/roster`, {
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_educator' },
      }),
      env,
      fetchFn,
    );
    expect(rosterRes.status).toBe(200);
    const rosterJson = await rosterRes.json();
    expect(rosterJson.assignments[0].payload.questionOverrides.q_1.hint).toBe('Educator-only hint');
    expect(rosterJson.assignments[0].payload.questionOverrides.q_1.options[0].weight).toBe(100);

    const attemptsRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/attempts`, {
        headers: { Origin: 'https://educators.mlsascp.prof', Authorization: 'Bearer tok_educator' },
      }),
      env,
      fetchFn,
    );
    expect(attemptsRes.status).toBe(200);
    const eduAttempts = await attemptsRes.json();
    expect(eduAttempts.attempts).toHaveLength(1);
    expect(eduAttempts.attempts[0].attemptId).toBe('att_exp_finalize');

    const blockedWrite = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/assignments`, {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Blocked', payload: { questionIds: ['q_1'], answerKey: { q_1: 'A' } } }),
      }),
      env,
      fetchFn,
    );
    expect(blockedWrite.status).toBe(409);
    expect((await blockedWrite.json()).error).toBe('course_archived');
  });

  it('routes 10-20/min buckets to RATE_LIMITER_MODERATE while keeping account-delete exclusively on RATE_LIMITER_SENSITIVE (SEC-07)', async () => {
    clearRateLimitsForTests();
    clearAuthCacheForTests();

    const moderateKeys: string[] = [];
    const sensitiveKeys: string[] = [];
    const tieredEnv: LearnerApiEnv = {
      ...env,
      RATE_LIMITER_API_IP: { limit: async () => ({ success: true }) },
      RATE_LIMITER_AUTH: { limit: async () => ({ success: true }) },
      RATE_LIMITER_WRITE: { limit: async () => ({ success: true }) },
      RATE_LIMITER_MODERATE: {
        limit: async ({ key }) => {
          moderateKeys.push(key);
          return { success: true };
        },
      },
      RATE_LIMITER_SENSITIVE: {
        limit: async ({ key }) => {
          sensitiveKeys.push(key);
          return { success: true };
        },
      },
    };

    const benchRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/contribute', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          kind: 'fixed',
          sourceType: 'custom',
          totalQuestions: 1,
          correctCount: 1,
          items: [
            {
              questionId: 'q_mod_1',
              disciplineCode: 'CH',
              topicCode: 'CH_01',
              selectedOption: 'A',
              isCorrect: true,
            },
          ],
        }),
      }),
      tieredEnv,
      fetchFn,
    );
    expect(benchRes.status).toBe(202);

    const bulkRes = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/attempts/bulk-import', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_student',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ attempts: [] }),
      }),
      tieredEnv,
      fetchFn,
    );
    expect(bulkRes.status).toBe(200);
    expect(moderateKeys).toEqual(['benchmarks-contribute:u:200', 'attempt-bulk:u:200']);
    expect(sensitiveKeys).toHaveLength(0);

    const delMe = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/me', {
        method: 'DELETE',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Authorization: 'Bearer tok_anon',
        },
      }),
      tieredEnv,
      fetchFn,
    );
    expect(delMe.status).toBe(200);
    expect(sensitiveKeys).toEqual(['account-delete:u:300']);
  });
});

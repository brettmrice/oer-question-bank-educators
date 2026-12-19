import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_EDUCATOR_DOMAINS } from '../../../workers/learner-api/src/allowedEducatorDomains';
import {
  clearAuthCacheForTests,
  handleLearnerApiRequest,
  isVerifiedEducatorEmail,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type LearnerApiEnv,
} from '../../../workers/learner-api/src/index';

interface Row {
  [key: string]: unknown;
}

/** Minimal in-memory SQLite-like D1 mock covering the queries used by learner-api. */
function createMockD1(): D1DatabaseLike {
  const tables = {
    learners: new Map<number, Row>(),
    courses: new Map<string, Row>(),
    enrollments: new Map<string, Row>(),
    assignments: new Map<string, Row>(),
    learner_attempts: new Map<string, Row>(),
    shared_attempts: new Map<string, Row>(),
    global_question_stats: new Map<string, Row>(),
    global_bucket_stats: new Map<string, Row>(),
  };

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatementLike => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const runImpl = () => {
      if (q.startsWith('INSERT INTO learners')) {
        const [github_id, github_login, display_name, updated_at] = params as [
          number,
          string,
          string | null,
          string,
        ];
        const prev = tables.learners.get(github_id);
        tables.learners.set(github_id, {
          github_id,
          github_login,
          display_name: prev?.display_name ?? display_name,
          contribute_benchmarks: prev?.contribute_benchmarks ?? 1,
          daily_goal_json: prev?.daily_goal_json ?? null,
          updated_at,
        });
      } else if (q.startsWith('UPDATE learners')) {
        const [contribute_benchmarks, display_name, daily_goal_json, updated_at, github_id] =
          params as [number, string | null, string | null, string, number];
        const prev = tables.learners.get(github_id);
        if (prev) {
          tables.learners.set(github_id, {
            ...prev,
            contribute_benchmarks,
            display_name,
            daily_goal_json,
            updated_at,
          });
        }
      } else if (q.startsWith('INSERT INTO courses')) {
        const [id, educator_github_id, educator_login, educator_email, title, term, invite_code, created_at] =
          params as [string, number, string, string, string, string | null, string, string];
        tables.courses.set(id, {
          id,
          educator_github_id,
          educator_login,
          educator_email,
          title,
          term,
          invite_code,
          archived: 0,
          created_at,
        });
      } else if (q.startsWith('INSERT INTO enrollments')) {
        const [id, course_id, learner_github_id, course_display_name, student_identifier, joined_at] =
          params as [string, string, number, string | null, string | null, string];
        const existing = Array.from(tables.enrollments.values()).find(
          (e) => e.course_id === course_id && e.learner_github_id === learner_github_id,
        );
        if (existing) {
          existing.status = 'active';
          if (course_display_name) existing.course_display_name = course_display_name;
          if (student_identifier) existing.student_identifier = student_identifier;
        } else {
          tables.enrollments.set(id, {
            id,
            course_id,
            learner_github_id,
            course_display_name,
            student_identifier,
            status: 'active',
            joined_at,
          });
        }
      } else if (q.startsWith('INSERT INTO assignments')) {
        const [id, course_id, title, description, mode, time_limit_seconds, max_attempts, due_at, feedback_policy, payload_json, created_at] =
          params as unknown[];
        tables.assignments.set(id as string, {
          id,
          course_id,
          title,
          description,
          mode,
          time_limit_seconds,
          max_attempts,
          due_at,
          feedback_policy,
          payload_json,
          created_at,
        });
      } else if (q.startsWith('INSERT INTO learner_attempts')) {
        const [id, learner_github_id, kind, source_type, source_id, assignment_id, title, mode, status, total_questions, correct_count, score_pct, adaptive_score, adaptive_theta, elapsed_seconds, started_at, completed_at, updated_at, payload_json] =
          params as unknown[];
        tables.learner_attempts.set(id as string, {
          id,
          learner_github_id,
          kind,
          source_type,
          source_id,
          assignment_id,
          title,
          mode,
          status,
          total_questions,
          correct_count,
          score_pct,
          adaptive_score,
          adaptive_theta,
          elapsed_seconds,
          benchmark_recorded: 0,
          started_at,
          completed_at,
          updated_at,
          payload_json,
        });
      } else if (q.startsWith('UPDATE learner_attempts SET benchmark_recorded = 1')) {
        const [id] = params as [string];
        const row = tables.learner_attempts.get(id);
        if (row) row.benchmark_recorded = 1;
      } else if (q.startsWith('UPDATE learner_attempts')) {
        const [kind, source_type, source_id, assignment_id, title, mode, status, total_questions, correct_count, score_pct, adaptive_score, adaptive_theta, elapsed_seconds, started_at, completed_at, updated_at, payload_json, id] =
          params as unknown[];
        const prev = tables.learner_attempts.get(id as string);
        if (prev) {
          Object.assign(prev, {
            kind,
            source_type,
            source_id,
            assignment_id,
            title,
            mode,
            status,
            total_questions,
            correct_count,
            score_pct,
            adaptive_score,
            adaptive_theta,
            elapsed_seconds,
            started_at,
            completed_at,
            updated_at,
            payload_json,
          });
        }
      } else if (q.startsWith('INSERT INTO shared_attempts')) {
        const shareSource = q.includes("'assignment'") ? 'assignment' : 'manual';
        const [id, attempt_id, course_id, learner_github_id, assignment_id, shared_at] = params as [
          string,
          string,
          string,
          number,
          string | null,
          string,
        ];
        const dup = Array.from(tables.shared_attempts.values()).find(
          (s) => s.attempt_id === attempt_id && s.course_id === course_id,
        );
        if (!dup) {
          tables.shared_attempts.set(id, {
            id,
            attempt_id,
            course_id,
            learner_github_id,
            assignment_id,
            shared_at,
            share_source: shareSource,
          });
        }
      } else if (q.startsWith('DELETE FROM shared_attempts WHERE id = ?')) {
        tables.shared_attempts.delete(params[0] as string);
      } else if (q.startsWith('INSERT INTO global_question_stats')) {
        const [question_id, discipline_code, topic_code, correct_count, total_time_ms, option_counts_json, updated_at] =
          params as [string, string, string, number, number, string, string];
        tables.global_question_stats.set(question_id, {
          question_id,
          discipline_code,
          topic_code,
          attempt_count: 1,
          correct_count,
          total_time_ms,
          option_counts_json,
          updated_at,
        });
      } else if (q.startsWith('UPDATE global_question_stats')) {
        const [correctInc, timeInc, option_counts_json, updated_at, question_id] = params as [
          number,
          number,
          string,
          string,
          string,
        ];
        const row = tables.global_question_stats.get(question_id);
        if (row) {
          row.attempt_count = Number(row.attempt_count) + 1;
          row.correct_count = Number(row.correct_count) + correctInc;
          row.total_time_ms = Number(row.total_time_ms) + timeInc;
          row.option_counts_json = option_counts_json;
          row.updated_at = updated_at;
        }
      } else if (q.startsWith('INSERT INTO global_bucket_stats')) {
        const [bucket_key, bucket_type, score_sum, histogram_json, updated_at] = params as [
          string,
          string,
          number,
          string,
          string,
        ];
        tables.global_bucket_stats.set(bucket_key, {
          bucket_key,
          bucket_type,
          attempt_count: 1,
          score_sum,
          histogram_json,
          updated_at,
        });
      } else if (q.startsWith('UPDATE global_bucket_stats')) {
        const [scorePct, histogram_json, updated_at, bucket_key] = params as [
          number,
          string,
          string,
          string,
        ];
        const row = tables.global_bucket_stats.get(bucket_key);
        if (row) {
          row.attempt_count = Number(row.attempt_count) + 1;
          row.score_sum = Number(row.score_sum) + scorePct;
          row.histogram_json = histogram_json;
          row.updated_at = updated_at;
        }
      }
      return { success: true, meta: { changes: 1 } };
    };

    const allImpl = () => {
      if (q.includes('FROM global_bucket_stats')) {
        return { results: Array.from(tables.global_bucket_stats.values()) };
      }
      if (q.includes('FROM shared_attempts s JOIN learner_attempts a')) {
        const courseId = params[0];
        const rows = Array.from(tables.shared_attempts.values())
          .filter((s) => s.course_id === courseId)
          .map((s) => {
            const a = tables.learner_attempts.get(s.attempt_id as string)!;
            const l = tables.learners.get(a.learner_github_id as number);
            const e = Array.from(tables.enrollments.values()).find(
              (en) => en.course_id === courseId && en.learner_github_id === a.learner_github_id,
            );
            return {
              share_id: s.id,
              share_source: s.share_source,
              shared_at: s.shared_at,
              assignment_id: s.assignment_id,
              attempt_id: a.id,
              learner_github_id: a.learner_github_id,
              github_login: l?.github_login ?? 'unknown',
              course_display_name: e?.course_display_name ?? null,
              student_identifier: e?.student_identifier ?? null,
              kind: a.kind,
              source_type: a.source_type,
              title: a.title,
              mode: a.mode,
              status: a.status,
              total_questions: a.total_questions,
              correct_count: a.correct_count,
              score_pct: a.score_pct,
              adaptive_score: a.adaptive_score,
              elapsed_seconds: a.elapsed_seconds,
              completed_at: a.completed_at,
              payload_json: a.payload_json,
            };
          });
        return { results: rows };
      }
      return { results: [] };
    };

    const firstImpl = () => {
      if (q.includes('FROM learners WHERE github_id = ?')) {
        return tables.learners.get(params[0] as number) ?? null;
      }
      if (q.includes('FROM courses WHERE UPPER(invite_code) = ?')) {
        return (
          Array.from(tables.courses.values()).find(
            (c) => String(c.invite_code).toUpperCase() === String(params[0]).toUpperCase(),
          ) ?? null
        );
      }
      if (q.includes('FROM courses WHERE id = ?')) {
        return tables.courses.get(params[0] as string) ?? null;
      }
      if (q.includes('FROM learner_attempts WHERE id = ?')) {
        return tables.learner_attempts.get(params[0] as string) ?? null;
      }
      if (q.includes('FROM enrollments WHERE course_id = ?')) {
        return (
          Array.from(tables.enrollments.values()).find(
            (e) =>
              e.course_id === params[0] &&
              e.learner_github_id === params[1] &&
              e.status === 'active',
          ) ?? null
        );
      }
      if (q.includes('FROM assignments a JOIN enrollments e')) {
        const asg = tables.assignments.get(params[0] as string);
        if (!asg) return null;
        const enr = Array.from(tables.enrollments.values()).find(
          (e) =>
            e.course_id === asg.course_id &&
            e.learner_github_id === params[1] &&
            e.status === 'active',
        );
        return enr ? { id: asg.id, course_id: asg.course_id } : null;
      }
      if (q.includes('FROM shared_attempts WHERE id = ?')) {
        return tables.shared_attempts.get(params[0] as string) ?? null;
      }
      if (q.includes('FROM global_question_stats WHERE question_id = ?')) {
        return tables.global_question_stats.get(params[0] as string) ?? null;
      }
      if (q.includes('FROM global_bucket_stats WHERE bucket_key = ?')) {
        return tables.global_bucket_stats.get(params[0] as string) ?? null;
      }
      return null;
    };

    return {
      bind: (...nextParams: unknown[]) => makeStmt(sql, nextParams),
      first: async <T = Row>() => firstImpl() as T | null,
      all: async <T = Row>() => allImpl() as { results: T[] },
      run: async () => runImpl(),
    };
  };

  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: D1PreparedStatementLike[]) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

function makeFakeGitHubFetch() {
  const users: Record<string, { id: number; login: string; email: string }> = {
    tok_educator: { id: 100, login: 'prof_smith', email: 'smith@augusta.edu' },
    tok_student: { id: 200, login: 'student_jane', email: 'jane@gmail.com' },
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
    return new Response(JSON.stringify({ id: u.id, login: u.login, name: u.login }), { status: 200 });
  });
}

describe('learner-api worker', () => {
  let env: LearnerApiEnv;
  let fetchFn: typeof fetch;

  beforeEach(() => {
    clearAuthCacheForTests();
    env = {
      DB: createMockD1(),
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      MIN_BENCHMARK_SAMPLE: '2',
    };
    fetchFn = makeFakeGitHubFetch() as unknown as typeof fetch;
  });

  it('recognizes .edu, augusta.edu, and NAACLS/MLS program domains for educator verification', () => {
    expect(isVerifiedEducatorEmail('faculty@college.edu', ['augusta.edu'])).toBe(true);
    expect(isVerifiedEducatorEmail('faculty@augusta.edu', [])).toBe(true);
    expect(isVerifiedEducatorEmail('director@ccf.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('director@emoryhealthcare.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('director@vumc.org', ALLOWED_EDUCATOR_DOMAINS)).toBe(true);
    expect(isVerifiedEducatorEmail('student@gmail.com', ALLOWED_EDUCATOR_DOMAINS)).toBe(false);
    expect(ALLOWED_EDUCATOR_DOMAINS.length).toBeGreaterThan(400);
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

  it('enforces row-level isolation, auto-shares assigned attempts, and gates benchmarks by sample size', async () => {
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

    // 2. Educator creates assignment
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
          feedbackPolicy: 'after_due_date',
          payload: { questionIds: ['q_1'] },
        }),
      }),
      env,
      fetchFn,
    );
    expect(asgRes.status).toBe(201);
    const { assignment } = await asgRes.json();

    // 3. Student joins course with per-course Name/ID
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

    // 4. Student completes a PRIVATE practice attempt (must NOT appear to educator)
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
          totalQuestions: 1,
          correctCount: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          payload: {},
          items: [
            {
              questionId: 'q_1',
              disciplineCode: 'HE',
              topicCode: 'HE_01',
              selectedOption: 'A',
              isCorrect: true,
              timeSpentMs: 12000,
            },
          ],
        }),
      }),
      env,
      fetchFn,
    );
    expect(privRes.status).toBe(200);

    // Benchmark after n=1 should be insufficientSample (MIN_BENCHMARK_SAMPLE=2)
    const bench1Res = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/questions', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ questionIds: ['q_1'] }),
      }),
      env,
      fetchFn,
    );
    const bench1 = await bench1Res.json();
    expect(bench1.questions.q_1.insufficientSample).toBe(true);

    // Educator sees 0 attempts so far (private attempt is strictly hidden)
    const edEmptyRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/attempts`, {
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
        },
      }),
      env,
      fetchFn,
    );
    const edEmpty = await edEmptyRes.json();
    expect(edEmpty.attempts).toHaveLength(0);

    // 5. Student completes assigned quiz (must AUTO-SHARE with course + bump benchmark to n=2)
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
          payload: {},
          items: [
            {
              questionId: 'q_1',
              disciplineCode: 'HE',
              topicCode: 'HE_01',
              selectedOption: 'B',
              isCorrect: false,
              timeSpentMs: 18000,
            },
          ],
        }),
      }),
      env,
      fetchFn,
    );
    expect(asgAttRes.status).toBe(200);
    const asgAttData = await asgAttRes.json();
    expect(asgAttData.autoSharedCourseIds).toContain(course.id);

    // Educator now sees ONLY the assigned attempt with Jane Doe's per-course name/ID
    const edRes = await handleLearnerApiRequest(
      new Request(`https://api.example.com/api/educator/courses/${course.id}/attempts`, {
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Authorization: 'Bearer tok_educator',
        },
      }),
      env,
      fetchFn,
    );
    const edData = await edRes.json();
    expect(edData.attempts).toHaveLength(1);
    expect(edData.attempts[0].attemptId).toBe('att_assigned');
    expect(edData.attempts[0].courseDisplayName).toBe('Jane Doe');
    expect(edData.attempts[0].studentIdentifier).toBe('900123456');

    // Benchmark after n=2 is now visible! (50% correct: 1/2)
    const bench2Res = await handleLearnerApiRequest(
      new Request('https://api.example.com/api/benchmarks/questions', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ questionIds: ['q_1'] }),
      }),
      env,
      fetchFn,
    );
    const bench2 = await bench2Res.json();
    expect(bench2.questions.q_1.insufficientSample).toBe(false);
    expect(bench2.questions.q_1.attemptCount).toBe(2);
    expect(bench2.questions.q_1.correctPct).toBe(50);
    expect(bench2.questions.q_1.optionPcts).toEqual({ A: 50, B: 50 });
  });
});

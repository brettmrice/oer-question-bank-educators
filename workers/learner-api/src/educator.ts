import { emailsShareEducatorDomain, normalizeEmailAddress } from './allowedEducatorDomains';
import type {
  AssignmentAnswerKeyMap,
  D1PreparedStatementLike,
  LearnerApiEnv,
  VerifiedGitHubUser,
} from './types';
import {
  checkRateLimit,
  extractEmailDomain,
  generateInviteCode,
  isUniqueInviteCollision,
  json,
  parseJsonBodyOrError,
  randomId,
  redactAssignmentPayloadIfNeeded,
  safeParseJson,
  trimBounded,
} from './utils';

const MAX_COURSE_TITLE_LEN = 160;
const MAX_COURSE_TERM_LEN = 80;
const MAX_ASSIGNMENT_TITLE_LEN = 160;
const MAX_ASSIGNMENT_DESC_LEN = 1_000;
const MAX_ASSIGNMENT_PAYLOAD_BYTES = 262_144;
const MAX_ANSWER_KEY_BYTES = 131_072;
const MAX_INVITES_PER_REQUEST = 200;
const MAX_INVITES_PER_COURSE = 500;
const VALID_FEEDBACK_POLICIES = new Set(['immediate', 'after_due_date', 'score_only']);

function isValidIsoDateString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0 && Number.isFinite(Date.parse(val));
}

function isValidTimeLimit(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 86_400;
}

function isValidMaxAttempts(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 100;
}

const ANSWER_KEY_VALUE_RE = /^[A-H](?:,[A-H])*$/i;

function normalizeAnswerKeyLabel(raw: string): string | null {
  const parts = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((p) => !/^[A-H]$/.test(p))) return null;
  return Array.from(new Set(parts)).sort().join(',');
}

function extractAnswerKey(
  explicitKey: unknown,
  payload: Record<string, unknown>,
): AssignmentAnswerKeyMap {
  const answerKey: AssignmentAnswerKeyMap = {};
  const overrides = payload.questionOverrides;
  if (overrides && typeof overrides === 'object') {
    for (const [qid, rec] of Object.entries(overrides as Record<string, unknown>)) {
      if (!rec || typeof rec !== 'object') continue;
      const options = (rec as { options?: unknown }).options;
      if (!Array.isArray(options)) continue;
      const correctLabels = options
        .filter(
          (opt): opt is { label: string; weight: number } =>
            Boolean(
              opt &&
                typeof opt === 'object' &&
                typeof (opt as { label?: unknown }).label === 'string' &&
                typeof (opt as { weight?: unknown }).weight === 'number' &&
                (opt as { weight: number }).weight > 0,
            ),
        )
        .map((opt) => opt.label.trim().toUpperCase())
        .filter((lbl) => /^[A-H]$/.test(lbl));
      if (correctLabels.length > 0) {
        answerKey[qid] = Array.from(new Set(correctLabels)).sort().join(',');
      }
    }
  }
  if (explicitKey && typeof explicitKey === 'object') {
    for (const [qid, label] of Object.entries(explicitKey as Record<string, unknown>)) {
      if (typeof label === 'string' && ANSWER_KEY_VALUE_RE.test(label.trim())) {
        const normalized = normalizeAnswerKeyLabel(label);
        if (normalized) {
          answerKey[qid] = normalized;
        }
      }
    }
  }
  return answerKey;
}

function inspectAssignmentStructure(payload: Record<string, unknown>): {
  hasUnmaterializedPool: boolean;
  deliverableQids: Set<string>;
} {
  const deliverableQids = new Set<string>();
  let hasUnmaterializedPool = false;

  if (Array.isArray(payload.questionIds)) {
    for (const q of payload.questionIds) {
      if (typeof q === 'string' && q.trim()) deliverableQids.add(q.trim());
    }
  }

  const visitGroup = (node: Record<string, unknown>) => {
    const gIds = Array.isArray(node.questionIds)
      ? node.questionIds.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      : [];
    if (node.poolQuery || gIds.length === 0) {
      hasUnmaterializedPool = true;
      return;
    }
    for (const q of gIds) deliverableQids.add(q.trim());
  };

  const structure = payload.structure;
  if (structure && typeof structure === 'object' && Array.isArray((structure as Record<string, unknown>).items)) {
    for (const rawNode of (structure as { items: unknown[] }).items) {
      if (!rawNode || typeof rawNode !== 'object') continue;
      const node = rawNode as Record<string, unknown>;
      if (node.type === 'question' && typeof node.questionId === 'string' && node.questionId.trim()) {
        deliverableQids.add(node.questionId.trim());
      } else if (node.type === 'group') {
        visitGroup(node);
      } else if (node.type === 'section' && Array.isArray(node.items)) {
        for (const rawChild of node.items) {
          if (!rawChild || typeof rawChild !== 'object') continue;
          const child = rawChild as Record<string, unknown>;
          if (child.type === 'question' && typeof child.questionId === 'string' && child.questionId.trim()) {
            deliverableQids.add(child.questionId.trim());
          } else if (child.type === 'group') {
            visitGroup(child);
          }
        }
      }
    }
  }

  return { hasUnmaterializedPool, deliverableQids };
}

export async function handleEducatorRoute(
  request: Request,
  path: string,
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (!path.startsWith('/api/educator/')) return null;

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

  if (
    request.method !== 'GET' &&
    !(await checkRateLimit(env, request, 'educator-write', `u:${user.githubId}`, 60, 60_000))
  ) {
    return json({ error: 'rate_limited' }, 429, corsHeaders);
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
    const parsed = await parseJsonBodyOrError<{
      title?: string;
      term?: string | null;
    } | null>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const title = trimBounded(body?.title, MAX_COURSE_TITLE_LEN);
    if (!title) return json({ error: 'missing_title' }, 400, corsHeaders);
    const term = trimBounded(body?.term, MAX_COURSE_TERM_LEN);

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
          .bind(id, user.githubId, user.githubLogin, user.educatorEmail, title, term, inviteCode, now)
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
          term,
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

  // PATCH / DELETE /api/educator/courses/:id
  const courseMatch = path.match(/^\/api\/educator\/courses\/([^/]+)$/);
  if (courseMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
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

    if (request.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM shared_attempts WHERE course_id = ?`).bind(courseId),
        env.DB.prepare(
          `UPDATE learner_attempts SET assignment_id = NULL
           WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ?)`,
        ).bind(courseId),
        env.DB.prepare(`DELETE FROM course_invites WHERE course_id = ?`).bind(courseId),
        env.DB.prepare(`DELETE FROM assignments WHERE course_id = ?`).bind(courseId),
        env.DB.prepare(`DELETE FROM enrollments WHERE course_id = ?`).bind(courseId),
        env.DB.prepare(`DELETE FROM courses WHERE id = ?`).bind(courseId),
      ]);
      return json({ ok: true }, 200, corsHeaders);
    }

    const parsed = await parseJsonBodyOrError<{
      title?: string;
      term?: string | null;
      archived?: boolean;
      rotateInviteCode?: boolean;
    }>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data ?? {};
    const nextTitle = trimBounded(body.title, MAX_COURSE_TITLE_LEN) ?? course.title;
    const nextTerm =
      body.term !== undefined ? trimBounded(body.term, MAX_COURSE_TERM_LEN) : course.term;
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
      `SELECT educator_github_id, educator_email, archived FROM courses WHERE id = ?`,
    )
      .bind(courseId)
      .first<{ educator_github_id: number; educator_email: string; archived: number }>();
    if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
    if (course.educator_github_id !== user.githubId) {
      return json({ error: 'forbidden' }, 403, corsHeaders);
    }
    if (course.archived === 1) {
      return json({ error: 'course_archived' }, 409, corsHeaders);
    }

    const [{ results: learners }, { results: assignments }, { results: invites }] =
      await Promise.all([
        env.DB.prepare(
          `SELECT e.id AS enrollment_id, e.learner_github_id, e.course_display_name, e.student_identifier,
                  e.verified_email, e.joined_at, l.github_login, l.display_name
           FROM enrollments e
           JOIN learners l ON l.github_id = e.learner_github_id
           WHERE e.course_id = ? AND e.status = 'active'
           ORDER BY COALESCE(e.course_display_name, l.github_login) ASC`,
        )
          .bind(courseId)
          .all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT id, course_id, title, description, mode, time_limit_seconds, max_attempts,
                  due_at, feedback_policy, payload_json, created_at
           FROM assignments WHERE course_id = ? ORDER BY created_at DESC`,
        )
          .bind(courseId)
          .all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT id, course_id, student_email, invite_code, status, created_at,
                  accepted_by_github_id, accepted_at
           FROM course_invites
           WHERE course_id = ? AND status != 'revoked'
           ORDER BY created_at DESC`,
        )
          .bind(courseId)
          .all<Record<string, unknown>>(),
      ]);

    return json(
      {
        educatorDomain: extractEmailDomain(course.educator_email),
        learners: learners.map((l) => ({
          enrollmentId: l.enrollment_id,
          githubId: l.learner_github_id,
          githubLogin: l.github_login,
          courseDisplayName: l.course_display_name || l.github_login,
          studentIdentifier: l.student_identifier || '',
          verifiedEmail: l.verified_email || '',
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
        invites: invites.map((inv) => ({
          id: inv.id,
          courseId: inv.course_id,
          studentEmail: inv.student_email,
          inviteCode: inv.invite_code,
          status: inv.status,
          createdAt: inv.created_at,
          acceptedByGithubId: inv.accepted_by_github_id ?? null,
          acceptedAt: inv.accepted_at ?? null,
        })),
      },
      200,
      corsHeaders,
    );
  }

  // POST /api/educator/courses/:id/invites
  const invitesCreateMatch = path.match(/^\/api\/educator\/courses\/([^/]+)\/invites$/);
  if (invitesCreateMatch && request.method === 'POST') {
    const courseId = decodeURIComponent(invitesCreateMatch[1]);
    const course = await env.DB.prepare(
      `SELECT id, educator_github_id, educator_email, title, archived FROM courses WHERE id = ?`,
    )
      .bind(courseId)
      .first<{
        id: string;
        educator_github_id: number;
        educator_email: string;
        title: string;
        archived: number;
      }>();
    if (!course) return json({ error: 'not_found' }, 404, corsHeaders);
    if (course.educator_github_id !== user.githubId) {
      return json({ error: 'forbidden' }, 403, corsHeaders);
    }
    if (course.archived === 1) {
      return json({ error: 'course_archived' }, 409, corsHeaders);
    }

    const parsed = await parseJsonBodyOrError<{
      email?: string;
      emails?: string[];
    } | null>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const rawInputs: string[] = [];
    if (Array.isArray(body?.emails)) {
      for (const entry of body.emails) {
        if (typeof entry === 'string') rawInputs.push(entry);
      }
    }
    if (typeof body?.email === 'string') {
      rawInputs.push(body.email);
    }

    const rawTokens = rawInputs
      .flatMap((s) => s.split(/[\r\n,;]+/))
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawTokens.length === 0) {
      return json({ error: 'missing_emails' }, 400, corsHeaders);
    }
    if (rawTokens.length > MAX_INVITES_PER_REQUEST) {
      return json({ error: 'too_many_emails', max: MAX_INVITES_PER_REQUEST }, 400, corsHeaders);
    }

    const requiredDomain = extractEmailDomain(course.educator_email);
    const seen = new Set<string>();
    const validEmails: string[] = [];
    const rejected: Array<{ email: string; reason: string }> = [];

    for (const raw of rawTokens) {
      const normalized = normalizeEmailAddress(raw);
      if (!normalized) {
        rejected.push({ email: raw.slice(0, 254), reason: 'invalid_email' });
        continue;
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      if (!emailsShareEducatorDomain(normalized, course.educator_email)) {
        rejected.push({ email: normalized, reason: 'domain_mismatch' });
        continue;
      }
      validEmails.push(normalized);
    }

    if (validEmails.length === 0) {
      return json(
        {
          error: 'invalid_student_emails',
          requiredDomain,
          rejected,
        },
        400,
        corsHeaders,
      );
    }

    const { results: existingRows } = await env.DB.prepare(
      `SELECT id, course_id, student_email, invite_code, status, created_at,
              accepted_by_github_id, accepted_at
       FROM course_invites
       WHERE course_id = ?`,
    )
      .bind(courseId)
      .all<{
        id: string;
        course_id: string;
        student_email: string;
        invite_code: string;
        status: string;
        created_at: string;
        accepted_by_github_id: number | null;
        accepted_at: string | null;
      }>();

    const pendingByEmail = new Map<string, (typeof existingRows)[number]>();
    const usedCodes = new Set<string>();
    for (const row of existingRows) {
      usedCodes.add(row.invite_code);
      if (row.status === 'pending') {
        pendingByEmail.set(row.student_email, row);
      }
    }

    const toInsert: Array<{
      id: string;
      courseId: string;
      studentEmail: string;
      inviteCode: string;
      status: 'pending';
      createdAt: string;
      acceptedByGithubId: null;
      acceptedAt: null;
    }> = [];
    const resultInvites: Array<{
      id: string;
      courseId: string;
      studentEmail: string;
      inviteCode: string;
      status: string;
      createdAt: string;
      acceptedByGithubId: number | null;
      acceptedAt: string | null;
    }> = [];
    let existingCount = 0;
    const now = new Date().toISOString();

    for (const email of validEmails) {
      const existing = pendingByEmail.get(email);
      if (existing) {
        existingCount += 1;
        resultInvites.push({
          id: existing.id,
          courseId: existing.course_id,
          studentEmail: existing.student_email,
          inviteCode: existing.invite_code,
          status: existing.status,
          createdAt: existing.created_at,
          acceptedByGithubId: existing.accepted_by_github_id ?? null,
          acceptedAt: existing.accepted_at ?? null,
        });
        continue;
      }

      if (existingRows.length + toInsert.length >= MAX_INVITES_PER_COURSE) {
        rejected.push({ email, reason: 'course_invite_limit_reached' });
        continue;
      }

      let code = generateInviteCode(course.title);
      while (usedCodes.has(code)) {
        code = generateInviteCode(course.title);
      }
      usedCodes.add(code);
      const record = {
        id: randomId('inv'),
        courseId,
        studentEmail: email,
        inviteCode: code,
        status: 'pending' as const,
        createdAt: now,
        acceptedByGithubId: null,
        acceptedAt: null,
      };
      toInsert.push(record);
      resultInvites.push(record);
    }

    const chunkSize = 50;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const chunk = toInsert.slice(i, i + chunkSize);
      const stmts: D1PreparedStatementLike[] = chunk.map((inv) =>
        env.DB.prepare(
          `INSERT INTO course_invites (id, course_id, student_email, invite_code, status, created_at)
           VALUES (?, ?, ?, ?, 'pending', ?)`,
        ).bind(inv.id, inv.courseId, inv.studentEmail, inv.inviteCode, inv.createdAt),
      );
      try {
        await env.DB.batch(stmts);
      } catch (err) {
        if (!isUniqueInviteCollision(err)) throw err;
        for (const inv of chunk) {
          for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
              await env.DB.prepare(
                `INSERT INTO course_invites (id, course_id, student_email, invite_code, status, created_at)
                 VALUES (?, ?, ?, ?, 'pending', ?)`,
              )
                .bind(inv.id, inv.courseId, inv.studentEmail, inv.inviteCode, inv.createdAt)
                .run();
              break;
            } catch (retryErr) {
              if (attempt === 4 || !isUniqueInviteCollision(retryErr)) throw retryErr;
              inv.inviteCode = generateInviteCode(course.title);
            }
          }
        }
      }
    }

    return json(
      {
        invites: resultInvites,
        createdCount: toInsert.length,
        existingCount,
        rejected,
      },
      201,
      corsHeaders,
    );
  }

  // DELETE /api/educator/courses/:id/invites/:inviteId
  const inviteDeleteMatch = path.match(/^\/api\/educator\/courses\/([^/]+)\/invites\/([^/]+)$/);
  if (inviteDeleteMatch && request.method === 'DELETE') {
    const courseId = decodeURIComponent(inviteDeleteMatch[1]);
    const inviteId = decodeURIComponent(inviteDeleteMatch[2]);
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

    const inv = await env.DB.prepare(
      `SELECT id, status FROM course_invites WHERE id = ? AND course_id = ?`,
    )
      .bind(inviteId, courseId)
      .first<{ id: string; status: string }>();
    if (!inv) return json({ error: 'not_found' }, 404, corsHeaders);
    if (inv.status === 'accepted') {
      return json({ error: 'cannot_revoke_accepted_invite' }, 409, corsHeaders);
    }
    await env.DB.prepare(
      `UPDATE course_invites SET status = 'revoked' WHERE id = ? AND course_id = ? AND status = 'pending'`,
    )
      .bind(inviteId, courseId)
      .run();
    return json({ ok: true }, 200, corsHeaders);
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
    const parsed = await parseJsonBodyOrError<{
      title?: string;
      description?: string;
      mode?: 'tutor' | 'exam';
      timeLimitSeconds?: number | null;
      maxAttempts?: number | null;
      dueAt?: string | null;
      feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
      answerKey?: Record<string, string>;
      payload?: Record<string, unknown>;
    } | null>(request, corsHeaders);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const title = trimBounded(body?.title, MAX_ASSIGNMENT_TITLE_LEN);
    if (!title) return json({ error: 'missing_title' }, 400, corsHeaders);
    const description = trimBounded(body?.description, MAX_ASSIGNMENT_DESC_LEN);

    const feedbackPolicy = body?.feedbackPolicy ?? 'immediate';
    if (!VALID_FEEDBACK_POLICIES.has(feedbackPolicy)) {
      return json({ error: 'invalid_feedback_policy' }, 400, corsHeaders);
    }

    const dueAt = body?.dueAt ?? null;
    if (dueAt !== null && !isValidIsoDateString(dueAt)) {
      return json({ error: 'invalid_due_at' }, 400, corsHeaders);
    }
    if (feedbackPolicy === 'after_due_date' && !dueAt) {
      return json({ error: 'due_at_required_for_policy' }, 400, corsHeaders);
    }

    const timeLimitSeconds = body?.timeLimitSeconds ?? null;
    if (timeLimitSeconds !== null && !isValidTimeLimit(timeLimitSeconds)) {
      return json({ error: 'invalid_time_limit' }, 400, corsHeaders);
    }

    const maxAttempts = body?.maxAttempts ?? null;
    if (maxAttempts !== null && !isValidMaxAttempts(maxAttempts)) {
      return json({ error: 'invalid_max_attempts' }, 400, corsHeaders);
    }

    const payload: Record<string, unknown> = { ...body?.payload };
    const { hasUnmaterializedPool, deliverableQids } = inspectAssignmentStructure(payload);
    if (hasUnmaterializedPool) {
      return json({ error: 'unmaterialized_pool_group' }, 400, corsHeaders);
    }
    const answerKey = extractAnswerKey(body?.answerKey ?? payload.answerKey, payload);
    delete payload.answerKey;
    if (deliverableQids.size === 0) {
      return json({ error: 'empty_assignment_questions' }, 400, corsHeaders);
    }
    for (const qid of deliverableQids) {
      if (!Object.prototype.hasOwnProperty.call(answerKey, qid)) {
        return json({ error: 'incomplete_answer_key' }, 400, corsHeaders);
      }
    }

    const payloadJson = JSON.stringify(payload);
    if (payloadJson.length > MAX_ASSIGNMENT_PAYLOAD_BYTES) {
      return json({ error: 'payload_too_large' }, 413, corsHeaders);
    }
    const answerKeyJson = Object.keys(answerKey).length > 0 ? JSON.stringify(answerKey) : null;
    if (answerKeyJson && answerKeyJson.length > MAX_ANSWER_KEY_BYTES) {
      return json({ error: 'payload_too_large' }, 413, corsHeaders);
    }

    const id = randomId('asg');
    const now = new Date().toISOString();
    const mode = body?.mode === 'tutor' ? 'tutor' : 'exam';

    await env.DB.prepare(
      `INSERT INTO assignments
         (id, course_id, title, description, mode, time_limit_seconds, max_attempts, due_at, feedback_policy, payload_json, answer_key_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        courseId,
        title,
        description,
        mode,
        timeLimitSeconds,
        maxAttempts,
        dueAt,
        feedbackPolicy,
        payloadJson,
        answerKeyJson,
        now,
      )
      .run();

    return json(
      {
        assignment: {
          id,
          courseId,
          title,
          description,
          mode,
          timeLimitSeconds,
          maxAttempts,
          dueAt,
          feedbackPolicy,
          payload,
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
      `SELECT a.id, c.educator_github_id, c.archived
       FROM assignments a JOIN courses c ON c.id = a.course_id
       WHERE a.id = ?`,
    )
      .bind(assignmentId)
      .first<{ id: string; educator_github_id: number; archived: number }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.educator_github_id !== user.githubId) {
      return json({ error: 'forbidden' }, 403, corsHeaders);
    }
    if (row.archived === 1) {
      return json({ error: 'course_archived' }, 409, corsHeaders);
    }
    if (request.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM shared_attempts WHERE assignment_id = ?`).bind(assignmentId),
        env.DB.prepare(`UPDATE learner_attempts SET assignment_id = NULL WHERE assignment_id = ?`).bind(assignmentId),
        env.DB.prepare(`DELETE FROM assignments WHERE id = ?`).bind(assignmentId),
      ]);
      return json({ ok: true }, 200, corsHeaders);
    }
    const parsed = await parseJsonBodyOrError<{
      title?: string;
      dueAt?: string | null;
      maxAttempts?: number | null;
      feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
    }>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data ?? {};
    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
      return json({ error: 'missing_title' }, 400, corsHeaders);
    }
    if (body.feedbackPolicy !== undefined && !VALID_FEEDBACK_POLICIES.has(body.feedbackPolicy)) {
      return json({ error: 'invalid_feedback_policy' }, 400, corsHeaders);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'dueAt') && body.dueAt !== null && !isValidIsoDateString(body.dueAt)) {
      return json({ error: 'invalid_due_at' }, 400, corsHeaders);
    }
    if (
      Object.prototype.hasOwnProperty.call(body, 'maxAttempts') &&
      body.maxAttempts !== null &&
      !isValidMaxAttempts(body.maxAttempts)
    ) {
      return json({ error: 'invalid_max_attempts' }, 400, corsHeaders);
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
    const nextTitle =
      body.title !== undefined
        ? (trimBounded(body.title, MAX_ASSIGNMENT_TITLE_LEN) ?? current.title)
        : current.title;
    const nextDueAt = Object.prototype.hasOwnProperty.call(body, 'dueAt')
      ? (body.dueAt ?? null)
      : current.due_at;
    const nextMaxAttempts = Object.prototype.hasOwnProperty.call(body, 'maxAttempts')
      ? (body.maxAttempts ?? null)
      : current.max_attempts;
    const nextFeedbackPolicy = body.feedbackPolicy ?? current.feedback_policy;

    if (nextFeedbackPolicy === 'after_due_date' && !nextDueAt) {
      return json({ error: 'due_at_required_for_policy' }, 400, corsHeaders);
    }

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
       ORDER BY s.shared_at DESC
       LIMIT 500`,
    )
      .bind(courseId)
      .all<Record<string, unknown>>();

    return json(
      {
        attempts: results.map((r) => {
          const parsedPayload = safeParseJson<Record<string, unknown>>(r.payload_json, {});
          const compactItems = Array.isArray(parsedPayload.items)
            ? parsedPayload.items
                .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
                .slice(0, 250)
                .map((it) => ({
                  questionId: it.questionId,
                  selectedOption: it.selectedOption,
                  isCorrect: it.isCorrect,
                  timeSpentMs: it.timeSpentMs,
                }))
            : [];
          return {
            shareId: r.share_id,
            shareSource: r.share_source,
            sharedAt: r.shared_at,
            assignmentId: r.assignment_id,
            attemptId: r.attempt_id,
            learnerGithubId: r.learner_github_id,
            githubLogin: r.github_login,
            courseDisplayName: r.course_display_name || r.github_login,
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
            payload: { items: compactItems },
          };
        }),
      },
      200,
      corsHeaders,
    );
  }

  return null;
}

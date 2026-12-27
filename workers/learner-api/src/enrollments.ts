import { emailsShareEducatorDomain, normalizeEmailAddress } from './allowedEducatorDomains';
import { evictUserFromAuthCache } from './auth';
import type {
  D1DatabaseLike,
  D1PreparedStatementLike,
  LearnerApiEnv,
  VerifiedGitHubUser,
} from './types';
import {
  D1_IN_CHUNK_SIZE,
  DUE_DATE_GRACE_MS,
  checkRateLimit,
  extractEmailDomain,
  json,
  parseJsonBodyOrError,
  randomId,
  redactAssignmentPayloadIfNeeded,
  safeParseJson,
  trimBounded,
} from './utils';

const MAX_DISPLAY_NAME_LEN = 120;
const MAX_STUDENT_ID_LEN = 64;
const MAX_SHARE_ATTEMPTS = 50;
const MAX_SHARE_COURSES = 20;

interface InviteCourseRow {
  id: string;
  title: string;
  term: string | null;
  educator_login: string;
  educator_email: string | null;
  archived: number;
}

interface LinkedInviteRow {
  id: string;
  course_id: string;
  student_email: string;
  status: string;
  accepted_by_github_id: number | null;
  title: string;
  term: string | null;
  educator_login: string;
  educator_email: string | null;
  archived: number;
}

type InviteTarget =
  | { kind: 'open'; course: InviteCourseRow }
  | { kind: 'linked'; invite: LinkedInviteRow; course: InviteCourseRow };

async function resolveInviteTarget(db: D1DatabaseLike, code: string): Promise<InviteTarget | null> {
  const [openCourse, linkedInvite] = await Promise.all([
    db
      .prepare(
        `SELECT id, title, term, educator_login, educator_email, archived FROM courses WHERE invite_code = ?`,
      )
      .bind(code)
      .first<InviteCourseRow>(),
    db
      .prepare(
        `SELECT ci.id, ci.course_id, ci.student_email, ci.status, ci.accepted_by_github_id,
                c.title, c.term, c.educator_login, c.educator_email, c.archived
         FROM course_invites ci
         JOIN courses c ON c.id = ci.course_id
         WHERE ci.invite_code = ?`,
      )
      .bind(code)
      .first<LinkedInviteRow>(),
  ]);

  if (linkedInvite) {
    return {
      kind: 'linked',
      invite: linkedInvite,
      course: {
        id: linkedInvite.course_id,
        title: linkedInvite.title,
        term: linkedInvite.term,
        educator_login: linkedInvite.educator_login,
        educator_email: linkedInvite.educator_email,
        archived: linkedInvite.archived,
      },
    };
  }
  if (openCourse) {
    return { kind: 'open', course: openCourse };
  }
  return null;
}

function sanitizeDailyGoal(raw: unknown): { ok: true; value: string } | { ok: false } {
  if (raw === null) return { ok: true, value: JSON.stringify({ questionsPerDay: 20 }) };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const obj = raw as Record<string, unknown>;
  const rawQ = Number(obj.questionsPerDay);
  const questionsPerDay = Number.isFinite(rawQ)
    ? Math.max(1, Math.min(500, Math.round(rawQ)))
    : 20;
  const sanitized: Record<string, unknown> = { questionsPerDay };
  if (typeof obj.enabled === 'boolean') {
    sanitized.enabled = obj.enabled;
  }
  return { ok: true, value: JSON.stringify(sanitized) };
}

export async function handleEnrollmentsAndProfileRoute(
  request: Request,
  url: URL,
  path: string,
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  // GET /api/me
  if (request.method === 'GET' && path === '/api/me') {
    const profile = await env.DB.prepare(
      `SELECT github_id, github_login, display_name, contribute_benchmarks, daily_goal_json,
              telemetry_consent, telemetry_consent_updated_at, updated_at
       FROM learners WHERE github_id = ?`,
    )
      .bind(user.githubId)
      .first<{
        github_id: number;
        github_login: string;
        display_name: string | null;
        contribute_benchmarks: number;
        daily_goal_json: string | null;
        telemetry_consent: string | null;
        telemetry_consent_updated_at: string | null;
        updated_at: string;
      }>();

    const telemetryConsent =
      profile?.telemetry_consent === 'opted_in' || profile?.telemetry_consent === 'opted_out'
        ? profile.telemetry_consent
        : null;

    return json(
      {
        githubId: user.githubId,
        githubLogin: user.githubLogin,
        displayName: profile?.display_name ?? user.displayName,
        contributeBenchmarks: (profile?.contribute_benchmarks ?? 1) === 1,
        dailyGoal: safeParseJson(profile?.daily_goal_json, { questionsPerDay: 20 }),
        telemetryConsent,
        telemetryConsentUpdatedAt: profile?.telemetry_consent_updated_at ?? null,
        isInstitutionalLearner: user.isInstitutionalLearner,
        isVerifiedEducator: user.isVerifiedEducator,
        educatorEmail: user.educatorEmail,
        verifiedEmails: user.verifiedEmails,
      },
      200,
      corsHeaders,
    );
  }

  // DELETE /api/me (FERPA self-service account & PII erasure)
  if (request.method === 'DELETE' && path === '/api/me') {
    if (!(await checkRateLimit(env, request, 'account-delete', `u:${user.githubId}`, 5, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const ownedSubquery = `SELECT id FROM courses WHERE educator_github_id = ?`;
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM shared_attempts WHERE course_id IN (${ownedSubquery})`).bind(user.githubId),
      env.DB.prepare(
        `UPDATE learner_attempts SET assignment_id = NULL
         WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id IN (${ownedSubquery}))`,
      ).bind(user.githubId),
      env.DB.prepare(`DELETE FROM course_invites WHERE course_id IN (${ownedSubquery})`).bind(user.githubId),
      env.DB.prepare(
        `UPDATE course_invites SET accepted_by_github_id = NULL WHERE accepted_by_github_id = ?`,
      ).bind(user.githubId),
      env.DB.prepare(`DELETE FROM assignments WHERE course_id IN (${ownedSubquery})`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM enrollments WHERE course_id IN (${ownedSubquery})`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM courses WHERE educator_github_id = ?`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM shared_attempts WHERE learner_github_id = ?`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM learner_attempts WHERE learner_github_id = ?`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM enrollments WHERE learner_github_id = ?`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM educator_workspaces WHERE github_id = ?`).bind(user.githubId),
      env.DB.prepare(`DELETE FROM learners WHERE github_id = ?`).bind(user.githubId),
    ]);

    // Preserve administrative 'revoked' bans (clearing optional note) so DELETE /api/me cannot evade revocation.
    // benchmark_voter_dedup stores non-PII keyed hashes and is intentionally retained to prevent repeat-vote poisoning.
    try {
      await env.DB.prepare(
        `DELETE FROM educator_overrides WHERE github_id = ? AND status != 'revoked'`,
      )
        .bind(user.githubId)
        .run();
      await env.DB.prepare(
        `UPDATE educator_overrides SET note = NULL WHERE github_id = ? AND status = 'revoked'`,
      )
        .bind(user.githubId)
        .run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no such table/i.test(msg)) {
        throw err;
      }
    }
    evictUserFromAuthCache(user.githubId);

    return json({ ok: true }, 200, corsHeaders);
  }

  // PATCH /api/me/settings
  if (request.method === 'PATCH' && path === '/api/me/settings') {
    const parsed = await parseJsonBodyOrError<{
      contributeBenchmarks?: boolean;
      displayName?: string | null;
      dailyGoal?: Record<string, unknown> | null;
      telemetryConsent?: 'opted_in' | 'opted_out' | 'undecided';
      telemetryConsentUpdatedAt?: string | null;
    }>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data ?? {};
    const now = new Date().toISOString();
    const current = await env.DB.prepare(
      `SELECT contribute_benchmarks, display_name, daily_goal_json,
              telemetry_consent, telemetry_consent_updated_at
       FROM learners WHERE github_id = ?`,
    )
      .bind(user.githubId)
      .first<{
        contribute_benchmarks: number;
        display_name: string | null;
        daily_goal_json: string | null;
        telemetry_consent: string | null;
        telemetry_consent_updated_at: string | null;
      }>();

    const nextContribute =
      typeof body.contributeBenchmarks === 'boolean'
        ? body.contributeBenchmarks
          ? 1
          : 0
        : (current?.contribute_benchmarks ?? 1);
    const nextDisplayName =
      body.displayName !== undefined
        ? trimBounded(body.displayName, MAX_DISPLAY_NAME_LEN)
        : (current?.display_name ?? null);
    let nextGoal = current?.daily_goal_json ?? null;
    if (body.dailyGoal !== undefined) {
      const cleanGoal = sanitizeDailyGoal(body.dailyGoal);
      if (!cleanGoal.ok) {
        return json({ error: 'invalid_daily_goal' }, 400, corsHeaders);
      }
      nextGoal = cleanGoal.value;
    }

    let nextTelemetryConsent = current?.telemetry_consent ?? null;
    let nextTelemetryUpdatedAt = current?.telemetry_consent_updated_at ?? null;
    if (body.telemetryConsent !== undefined) {
      if (
        body.telemetryConsent !== 'opted_in' &&
        body.telemetryConsent !== 'opted_out' &&
        body.telemetryConsent !== 'undecided'
      ) {
        return json({ error: 'invalid_telemetry_consent' }, 400, corsHeaders);
      }
      const incomingTsRaw =
        typeof body.telemetryConsentUpdatedAt === 'string' ? body.telemetryConsentUpdatedAt : now;
      const incomingMs = Date.parse(incomingTsRaw);
      if (!Number.isFinite(incomingMs)) {
        return json({ error: 'invalid_telemetry_consent_timestamp' }, 400, corsHeaders);
      }
      const currentMs = nextTelemetryUpdatedAt ? Date.parse(nextTelemetryUpdatedAt) : NaN;
      if (!Number.isFinite(currentMs) || incomingMs >= currentMs) {
        nextTelemetryConsent =
          body.telemetryConsent === 'undecided' ? null : body.telemetryConsent;
        nextTelemetryUpdatedAt = new Date(incomingMs).toISOString();
      }
    }

    await env.DB.prepare(
      `UPDATE learners
       SET contribute_benchmarks = ?, display_name = ?, daily_goal_json = ?,
           telemetry_consent = ?, telemetry_consent_updated_at = ?, updated_at = ?
       WHERE github_id = ?`,
    )
      .bind(
        nextContribute,
        nextDisplayName,
        nextGoal,
        nextTelemetryConsent,
        nextTelemetryUpdatedAt,
        now,
        user.githubId,
      )
      .run();

    return json(
      {
        contributeBenchmarks: nextContribute === 1,
        displayName: nextDisplayName,
        dailyGoal: safeParseJson(nextGoal, { questionsPerDay: 20 }),
        telemetryConsent:
          nextTelemetryConsent === 'opted_in' || nextTelemetryConsent === 'opted_out'
            ? nextTelemetryConsent
            : null,
        telemetryConsentUpdatedAt: nextTelemetryUpdatedAt,
      },
      200,
      corsHeaders,
    );
  }

  // GET /api/enrollments/preview?code=...
  if (request.method === 'GET' && path === '/api/enrollments/preview') {
    if (!(await checkRateLimit(env, request, 'preview', `u:${user.githubId}`, 20, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    if (
      env.ALLOW_NON_INSTITUTIONAL_LEARNERS !== 'true' &&
      !user.isInstitutionalLearner &&
      !user.isVerifiedEducator
    ) {
      evictUserFromAuthCache(user.githubId);
      return json(
        {
          error: 'institutional_email_required',
          message:
            'Course enrollment requires a verified institutional email on your GitHub account. Add and verify your email at https://github.com/settings/emails, then try again.',
        },
        403,
        corsHeaders,
      );
    }
    const code = (url.searchParams.get('code') ?? '').trim().toUpperCase().slice(0, 32);
    if (!code) return json({ error: 'missing_invite_code' }, 400, corsHeaders);
    const target = await resolveInviteTarget(env.DB, code);
    if (
      !target ||
      target.course.archived === 1 ||
      (target.kind === 'linked' && target.invite.status === 'revoked')
    ) {
      return json({ error: 'course_not_found' }, 404, corsHeaders);
    }
    const course = target.course;
    const educatorDomain = extractEmailDomain(course.educator_email);

    if (target.kind === 'linked') {
      if (
        target.invite.status === 'accepted' &&
        target.invite.accepted_by_github_id !== user.githubId
      ) {
        return json({ error: 'invite_already_used' }, 409, corsHeaders);
      }
      if (!user.verifiedEmails.includes(target.invite.student_email)) {
        evictUserFromAuthCache(user.githubId);
        return json(
          {
            error: 'invite_email_mismatch',
            requiredDomain: educatorDomain,
            message: `This invite code is linked to a specific ${educatorDomain ? `@${educatorDomain} ` : ''}email address not verified on your GitHub account. Add and verify it at https://github.com/settings/emails, then try again.`,
          },
          403,
          corsHeaders,
        );
      }
      return json(
        {
          course: {
            id: course.id,
            title: course.title,
            term: course.term,
            educatorLogin: course.educator_login,
            educatorDomain,
            isEmailLinked: true,
            matchingEmails: [target.invite.student_email],
          },
        },
        200,
        corsHeaders,
      );
    }

    const matchingEmails = course.educator_email
      ? user.verifiedEmails.filter((e) => emailsShareEducatorDomain(e, course.educator_email!))
      : user.verifiedEmails;
    if (course.educator_email && matchingEmails.length === 0) {
      evictUserFromAuthCache(user.githubId);
      return json(
        {
          error: 'domain_email_mismatch',
          requiredDomain: educatorDomain,
          message: `Joining this course requires a verified @${educatorDomain} email on your GitHub account. Add and verify it at https://github.com/settings/emails, then try again.`,
        },
        403,
        corsHeaders,
      );
    }

    return json(
      {
        course: {
          id: course.id,
          title: course.title,
          term: course.term,
          educatorLogin: course.educator_login,
          educatorDomain,
          isEmailLinked: false,
          matchingEmails,
        },
      },
      200,
      corsHeaders,
    );
  }

  // POST /api/enrollments/join
  if (request.method === 'POST' && path === '/api/enrollments/join') {
    if (!(await checkRateLimit(env, request, 'join', `u:${user.githubId}`, 20, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    if (
      env.ALLOW_NON_INSTITUTIONAL_LEARNERS !== 'true' &&
      !user.isInstitutionalLearner &&
      !user.isVerifiedEducator
    ) {
      evictUserFromAuthCache(user.githubId);
      return json(
        {
          error: 'institutional_email_required',
          message:
            'Course enrollment requires a verified institutional email on your GitHub account. Add and verify your email at https://github.com/settings/emails, then try again.',
        },
        403,
        corsHeaders,
      );
    }
    const parsed = await parseJsonBodyOrError<{
      inviteCode?: string;
      courseDisplayName?: string;
      studentIdentifier?: string;
      verifiedEmail?: string;
    } | null>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const code = (body?.inviteCode ?? '').trim().toUpperCase().slice(0, 32);
    if (!code) return json({ error: 'missing_invite_code' }, 400, corsHeaders);

    const target = await resolveInviteTarget(env.DB, code);
    if (
      !target ||
      target.course.archived === 1 ||
      (target.kind === 'linked' && target.invite.status === 'revoked')
    ) {
      return json({ error: 'course_not_found' }, 404, corsHeaders);
    }
    const course = target.course;
    const educatorDomain = extractEmailDomain(course.educator_email);
    const now = new Date().toISOString();
    let associatedEmail: string | null = null;

    if (target.kind === 'linked') {
      if (
        target.invite.status === 'accepted' &&
        target.invite.accepted_by_github_id !== user.githubId
      ) {
        return json({ error: 'invite_already_used' }, 409, corsHeaders);
      }
      if (!user.verifiedEmails.includes(target.invite.student_email)) {
        evictUserFromAuthCache(user.githubId);
        return json(
          {
            error: 'invite_email_mismatch',
            requiredDomain: educatorDomain,
            message: `This invite code is linked to a specific ${educatorDomain ? `@${educatorDomain} ` : ''}email address not verified on your GitHub account. Add and verify it at https://github.com/settings/emails, then try again.`,
          },
          403,
          corsHeaders,
        );
      }
      if (target.invite.status === 'pending') {
        const claimRes = await env.DB.prepare(
          `UPDATE course_invites
           SET status = 'accepted', accepted_by_github_id = ?, accepted_at = ?
           WHERE id = ? AND status = 'pending'`,
        )
          .bind(user.githubId, now, target.invite.id)
          .run();
        if ((claimRes.meta?.changes ?? 0) !== 1) {
          return json({ error: 'invite_already_used' }, 409, corsHeaders);
        }
      }
      associatedEmail = target.invite.student_email;
    } else {
      const matchingEmails = course.educator_email
        ? user.verifiedEmails.filter((e) => emailsShareEducatorDomain(e, course.educator_email!))
        : user.verifiedEmails;
      if (course.educator_email && matchingEmails.length === 0) {
        evictUserFromAuthCache(user.githubId);
        return json(
          {
            error: 'domain_email_mismatch',
            requiredDomain: educatorDomain,
            message: `Joining this course requires a verified @${educatorDomain} email on your GitHub account. Add and verify it at https://github.com/settings/emails, then try again.`,
          },
          403,
          corsHeaders,
        );
      }
      if (body?.verifiedEmail !== undefined && body.verifiedEmail !== null && String(body.verifiedEmail).trim() !== '') {
        const requested = normalizeEmailAddress(body.verifiedEmail);
        if (!requested || !matchingEmails.includes(requested)) {
          return json({ error: 'invalid_verified_email' }, 400, corsHeaders);
        }
        associatedEmail = requested;
      } else {
        associatedEmail = matchingEmails[0] ?? null;
      }
    }

    const id = randomId('enr');
    await env.DB.prepare(
      `INSERT INTO enrollments (id, course_id, learner_github_id, course_display_name, student_identifier, verified_email, status, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
       ON CONFLICT(course_id, learner_github_id) DO UPDATE SET
         status = 'active',
         course_display_name = COALESCE(excluded.course_display_name, enrollments.course_display_name),
         student_identifier = COALESCE(excluded.student_identifier, enrollments.student_identifier),
         verified_email = COALESCE(excluded.verified_email, enrollments.verified_email)`,
    )
      .bind(
        id,
        course.id,
        user.githubId,
        trimBounded(body?.courseDisplayName, MAX_DISPLAY_NAME_LEN),
        trimBounded(body?.studentIdentifier, MAX_STUDENT_ID_LEN),
        associatedEmail,
        now,
      )
      .run();

    return json(
      {
        ok: true,
        verifiedEmail: associatedEmail,
        course: {
          id: course.id,
          title: course.title,
          term: course.term,
          educatorLogin: course.educator_login,
          educatorDomain,
        },
      },
      200,
      corsHeaders,
    );
  }

  // GET /api/enrollments (batched to avoid N+1 D1 queries)
  if (request.method === 'GET' && path === '/api/enrollments') {
    const [{ results: enrollments }, { results: attemptStateRows }] = await Promise.all([
      env.DB.prepare(
        `SELECT e.id AS enrollment_id, e.course_id, e.course_display_name, e.student_identifier,
                e.verified_email, e.status, e.joined_at, c.title AS course_title, c.term,
                c.educator_login, c.educator_email, c.invite_code
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.learner_github_id = ? AND e.status = 'active' AND c.archived = 0
         ORDER BY e.joined_at DESC`,
      )
        .bind(user.githubId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT assignment_id, status, COUNT(*) AS cnt FROM learner_attempts
         WHERE learner_github_id = ? AND assignment_id IS NOT NULL
         GROUP BY assignment_id, status`,
      )
        .bind(user.githubId)
        .all<{ assignment_id: string; status: string; cnt: number }>(),
    ]);
    const completedCountByAsg = new Map<string, number>();
    const activeInProgressAsgIds = new Set<string>();
    for (const row of attemptStateRows) {
      const aid = String(row.assignment_id);
      if (row.status === 'completed') {
        completedCountByAsg.set(aid, Number(row.cnt ?? 0));
      } else if (row.status === 'in_progress' && Number(row.cnt ?? 0) > 0) {
        activeInProgressAsgIds.add(aid);
      }
    }

    const courseIds = Array.from(
      new Set(enrollments.map((e) => String(e.course_id)).filter(Boolean)),
    );
    const assignmentsByCourse = new Map<string, Record<string, unknown>[]>();
    const sharedByCourse = new Map<string, Record<string, unknown>[]>();

    for (let i = 0; i < courseIds.length; i += D1_IN_CHUNK_SIZE) {
      const chunk = courseIds.slice(i, i + D1_IN_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');

      const [asgRes, shareRes] = await Promise.all([
        env.DB.prepare(
          `SELECT id, course_id, title, description, mode, time_limit_seconds, max_attempts,
                  due_at, feedback_policy, payload_json, created_at
           FROM assignments WHERE course_id IN (${placeholders}) ORDER BY created_at DESC`,
        )
          .bind(...chunk)
          .all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT s.id AS share_id, s.course_id, s.attempt_id, s.assignment_id, s.shared_at, s.share_source,
                  a.title, a.score_pct, a.correct_count, a.total_questions, a.completed_at, a.status
           FROM shared_attempts s
           JOIN learner_attempts a ON a.id = s.attempt_id
           WHERE s.course_id IN (${placeholders}) AND s.learner_github_id = ?
           ORDER BY s.shared_at DESC`,
        )
          .bind(...chunk, user.githubId)
          .all<Record<string, unknown>>(),
      ]);

      for (const a of asgRes.results) {
        const cid = String(a.course_id);
        const list = assignmentsByCourse.get(cid) ?? [];
        list.push(a);
        assignmentsByCourse.set(cid, list);
      }
      for (const s of shareRes.results) {
        const cid = String(s.course_id);
        const list = sharedByCourse.get(cid) ?? [];
        list.push(s);
        sharedByCourse.set(cid, list);
      }
    }

    const enriched = enrollments.map((enr) => {
      const cid = String(enr.course_id);
      const assignments = assignmentsByCourse.get(cid) ?? [];
      const shared = sharedByCourse.get(cid) ?? [];
      return {
        enrollmentId: enr.enrollment_id,
        courseId: enr.course_id,
        courseTitle: enr.course_title,
        term: enr.term,
        educatorLogin: enr.educator_login,
        educatorDomain: extractEmailDomain(enr.educator_email),
        courseDisplayName: enr.course_display_name,
        studentIdentifier: enr.student_identifier,
        verifiedEmail: enr.verified_email ?? null,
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
            (() => {
              const completedCount = completedCountByAsg.get(String(a.id)) ?? 0;
              const maxAtt =
                typeof a.max_attempts === 'number' && a.max_attempts > 0 ? a.max_attempts : null;
              const duePassed =
                typeof a.due_at === 'string' &&
                Number.isFinite(Date.parse(a.due_at)) &&
                Date.now() > Date.parse(a.due_at) + DUE_DATE_GRACE_MS;
              return {
                mode: a.mode,
                hasCompletedAttempt: completedCount > 0,
                hasActiveAttempt: activeInProgressAsgIds.has(String(a.id)),
                hasRemainingAttempts: !duePassed && maxAtt !== null && completedCount < maxAtt,
              };
            })(),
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
      };
    });

    return json({ enrollments: enriched, serverTime: new Date().toISOString() }, 200, corsHeaders);
  }

  // PATCH / DELETE /api/enrollments/:id
  const enrollmentMatch = path.match(/^\/api\/enrollments\/([^/]+)$/);
  if (enrollmentMatch && request.method === 'PATCH') {
    const enrollmentId = decodeURIComponent(enrollmentMatch[1]);
    const parsed = await parseJsonBodyOrError<{
      courseDisplayName?: string | null;
      studentIdentifier?: string | null;
    }>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data ?? {};
    const row = await env.DB.prepare(
      `SELECT e.learner_github_id, e.status, c.archived
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.id = ?`,
    )
      .bind(enrollmentId)
      .first<{ learner_github_id: number; status: string; archived: number }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) return json({ error: 'forbidden' }, 403, corsHeaders);
    if (row.archived === 1) return json({ error: 'course_archived' }, 409, corsHeaders);
    if (row.status !== 'active') return json({ error: 'enrollment_inactive' }, 409, corsHeaders);

    await env.DB.prepare(
      `UPDATE enrollments SET course_display_name = ?, student_identifier = ? WHERE id = ?`,
    )
      .bind(
        trimBounded(body.courseDisplayName, MAX_DISPLAY_NAME_LEN),
        trimBounded(body.studentIdentifier, MAX_STUDENT_ID_LEN),
        enrollmentId,
      )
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

  // POST /api/shares (batched to avoid N+1 D1 queries)
  if (request.method === 'POST' && path === '/api/shares') {
    if (!(await checkRateLimit(env, request, 'shares', `u:${user.githubId}`, 30, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const parsed = await parseJsonBodyOrError<{
      attemptIds?: string[];
      courseIds?: string[];
    } | null>(request, corsHeaders, 65_536);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const attemptIds = Array.from(
      new Set((Array.isArray(body?.attemptIds) ? body.attemptIds : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0)),
    ).slice(0, MAX_SHARE_ATTEMPTS);
    const courseIds = Array.from(
      new Set((Array.isArray(body?.courseIds) ? body.courseIds : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0)),
    ).slice(0, MAX_SHARE_COURSES);
    if (attemptIds.length === 0 || courseIds.length === 0) {
      return json({ error: 'missing_ids' }, 400, corsHeaders);
    }

    const attPlaceholders = attemptIds.map(() => '?').join(', ');
    const crsPlaceholders = courseIds.map(() => '?').join(', ');
    const [attRes, enrRes] = await Promise.all([
      env.DB.prepare(
        `SELECT id, assignment_id FROM learner_attempts
         WHERE id IN (${attPlaceholders}) AND learner_github_id = ? AND status = 'completed'`,
      )
        .bind(...attemptIds, user.githubId)
        .all<{ id: string; assignment_id: string | null }>(),
      env.DB.prepare(
        `SELECT e.course_id FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.course_id IN (${crsPlaceholders}) AND e.learner_github_id = ? AND e.status = 'active' AND c.archived = 0`,
      )
        .bind(...courseIds, user.githubId)
        .all<{ course_id: string }>(),
    ]);

    const now = new Date().toISOString();
    const statements: D1PreparedStatementLike[] = [];
    for (const attempt of attRes.results) {
      for (const enr of enrRes.results) {
        statements.push(
          env.DB.prepare(
            `INSERT INTO shared_attempts (id, attempt_id, course_id, learner_github_id, assignment_id, shared_at, share_source)
             VALUES (?, ?, ?, ?, NULL, ?, 'manual')
             ON CONFLICT(attempt_id, course_id) DO NOTHING`,
          ).bind(randomId('shr'), attempt.id, enr.course_id, user.githubId, now),
        );
      }
    }

    let created = 0;
    for (let i = 0; i < statements.length; i += 50) {
      const batchResults = (await env.DB.batch(
        statements.slice(i, i + 50),
      )) as Array<{ meta?: { changes?: number } }>;
      for (const r of batchResults) {
        created += r?.meta?.changes ?? 0;
      }
    }

    return json({ ok: true, created }, 200, corsHeaders);
  }

  // DELETE /api/shares/:shareId
  const shareMatch = path.match(/^\/api\/shares\/([^/]+)$/);
  if (shareMatch && request.method === 'DELETE') {
    if (!(await checkRateLimit(env, request, 'shares', `u:${user.githubId}`, 30, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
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

  return null;
}

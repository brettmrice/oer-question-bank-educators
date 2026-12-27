import { recordBenchmarksForCompletedAttempt } from './benchmarks';
import type {
  AssignmentAnswerKeyMap,
  AttemptItemPayload,
  AttemptUpsertBody,
  ExecutionContextLike,
  GradedSummary,
  LearnerApiEnv,
  VerifiedGitHubUser,
} from './types';
import {
  D1_IN_CHUNK_SIZE,
  DUE_DATE_GRACE_MS,
  canRevealFeedback,
  checkRateLimit,
  json,
  parseJsonBodyOrError,
  randomId,
  safeParseJson,
} from './utils';

const ATTEMPT_ID_RE = /^[A-Za-z0-9_.:-]{3,96}$/;
const MAX_ATTEMPT_ITEMS = 250;
const MAX_PAYLOAD_JSON_BYTES = 262_144;
const MAX_TOTAL_QUESTIONS = 500;
const MAX_TITLE_LENGTH = 200;
const MAX_BULK_BENCHMARKS = 5;
const TIME_LIMIT_GRACE_SECONDS = 120;

interface GroupExpectation {
  id: string;
  pickCount: number;
  pointsPerQuestion: number;
  questionIds: Set<string>;
}

interface AssignmentDeliveryExpectation {
  hasStructuredContent: boolean;
  allowedQuestionIds: Set<string>;
  standaloneQuestionIds: Set<string>;
  groups: GroupExpectation[];
  pointWeights: Map<string, number>;
  expectedDeliveredCount: number;
  expectedMaxPoints: number;
}

function toPositivePoints(val: unknown, fallback = 1): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 1000
    ? val
    : fallback;
}

function computeAssignmentDeliveryExpectation(
  asgPayload: Record<string, unknown>,
  answerKey: AssignmentAnswerKeyMap,
  overrides: Record<string, unknown>,
): AssignmentDeliveryExpectation {
  const allowedQuestionIds = new Set<string>();
  const pointWeights = new Map<string, number>();

  const customPointsRaw = asgPayload.customPoints;
  const customPoints: Record<string, number> = {};
  if (customPointsRaw && typeof customPointsRaw === 'object') {
    for (const [k, v] of Object.entries(customPointsRaw as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000) {
        customPoints[k] = v;
      }
    }
  }

  const addQid = (q: unknown) => {
    if (typeof q === 'string' && q.trim()) {
      allowedQuestionIds.add(q.trim());
    }
  };

  if (Array.isArray(asgPayload.questionIds)) {
    for (const q of asgPayload.questionIds) addQid(q);
  }
  for (const q of Object.keys(answerKey)) addQid(q);
  for (const q of Object.keys(overrides)) addQid(q);

  const structure = asgPayload.structure as Record<string, unknown> | undefined;
  let hasStructuredContent = false;
  let expectedDeliveredCount = 0;
  let expectedMaxPoints = 0;
  const seenStandalone = new Set<string>();
  const seenStructuredQids = new Set<string>();
  const groupExpectations: GroupExpectation[] = [];
  let syntheticGroupSeq = 0;

  const processStandalone = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const rawQ of list) {
      if (typeof rawQ !== 'string' || !rawQ.trim()) continue;
      const qid = rawQ.trim();
      allowedQuestionIds.add(qid);
      if (!seenStructuredQids.has(qid)) {
        seenStructuredQids.add(qid);
        seenStandalone.add(qid);
        const pts = toPositivePoints(customPoints[qid], 1);
        pointWeights.set(qid, pts);
        expectedDeliveredCount += 1;
        expectedMaxPoints += pts;
      }
    }
  };

  const processGroups = (groups: unknown) => {
    if (!Array.isArray(groups)) return;
    for (const rawG of groups) {
      if (!rawG || typeof rawG !== 'object') continue;
      const g = rawG as Record<string, unknown>;
      const rawGIds = Array.isArray(g.questionIds)
        ? g.questionIds
            .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
            .map((q) => q.trim())
        : [];
      const gIds: string[] = [];
      for (const qid of rawGIds) {
        allowedQuestionIds.add(qid);
        if (!seenStructuredQids.has(qid)) {
          seenStructuredQids.add(qid);
          gIds.push(qid);
        }
      }
      // Match frontend getQuestionEffectivePoints: group.points always overrides customPoints[qid].
      const ptsPerQ = toPositivePoints(g.points, 1);
      for (const qid of gIds) {
        pointWeights.set(qid, ptsPerQ);
      }
      if (gIds.length > 0) {
        hasStructuredContent = true;
        const pickRaw = typeof g.pickCount === 'number' && Number.isFinite(g.pickCount) ? Math.floor(g.pickCount) : 1;
        const pick = Math.max(0, Math.min(gIds.length, pickRaw));
        const grpId =
          typeof g.id === 'string' && g.id.trim()
            ? g.id.trim()
            : `grp_idx_${syntheticGroupSeq++}`;
        groupExpectations.push({
          id: grpId,
          pickCount: pick,
          pointsPerQuestion: ptsPerQ,
          questionIds: new Set(gIds),
        });
        expectedDeliveredCount += pick;
        expectedMaxPoints += pick * ptsPerQ;
      }
    }
  };

  if (structure && typeof structure === 'object') {
    const rootItems = Array.isArray(structure.items) ? structure.items : [];
    const sections = Array.isArray(structure.sections) ? structure.sections : [];
    const topGroups = Array.isArray(structure.questionGroups) ? structure.questionGroups : [];

    if (rootItems.length > 0) {
      for (const rawNode of rootItems) {
        if (!rawNode || typeof rawNode !== 'object') continue;
        const node = rawNode as Record<string, unknown>;
        if (node.type === 'question') {
          hasStructuredContent = true;
          processStandalone([node.questionId]);
        } else if (node.type === 'group') {
          processGroups([node]);
        } else if (node.type === 'section') {
          hasStructuredContent = true;
          const children = Array.isArray(node.items) ? node.items : [];
          for (const rawChild of children) {
            if (!rawChild || typeof rawChild !== 'object') continue;
            const child = rawChild as Record<string, unknown>;
            if (child.type === 'question') {
              processStandalone([child.questionId]);
            } else if (child.type === 'group') {
              processGroups([child]);
            }
          }
        }
      }
    } else if (sections.length > 0 || topGroups.length > 0) {
      processStandalone(structure.standaloneQuestionIds);
      processGroups(topGroups);
      for (const rawSec of sections) {
        if (!rawSec || typeof rawSec !== 'object') continue;
        const sec = rawSec as Record<string, unknown>;
        hasStructuredContent = true;
        processStandalone(sec.standaloneQuestionIds);
        processGroups(sec.questionGroups);
      }
    }
  }

  if (!hasStructuredContent) {
    const flatIds = Array.isArray(asgPayload.questionIds)
      ? Array.from(
          new Set(
            asgPayload.questionIds
              .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
              .map((q) => q.trim()),
          ),
        )
      : Array.from(allowedQuestionIds);
    expectedDeliveredCount = flatIds.length;
    expectedMaxPoints = 0;
    for (const qid of flatIds) {
      const pts = toPositivePoints(customPoints[qid], 1);
      pointWeights.set(qid, pts);
      expectedMaxPoints += pts;
    }
  } else {
    for (const qid of allowedQuestionIds) {
      if (!pointWeights.has(qid)) {
        pointWeights.set(qid, toPositivePoints(customPoints[qid], 1));
      }
    }
  }

  return {
    hasStructuredContent,
    allowedQuestionIds,
    standaloneQuestionIds: seenStandalone,
    groups: groupExpectations,
    pointWeights,
    expectedDeliveredCount,
    expectedMaxPoints,
  };
}

export function isValidAttemptBody(body: AttemptUpsertBody | null): body is AttemptUpsertBody {
  if (!body || typeof body !== 'object') return false;
  if (body.kind !== 'fixed' && body.kind !== 'adaptive') return false;
  if (!['assigned', 'prebuilt', 'custom', 'adaptive'].includes(body.sourceType)) return false;
  if (body.mode !== 'tutor' && body.mode !== 'exam') return false;
  if (body.status !== 'in_progress' && body.status !== 'completed') return false;
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > MAX_TITLE_LENGTH) {
    return false;
  }
  if (
    typeof body.totalQuestions !== 'number' ||
    !Number.isFinite(body.totalQuestions) ||
    body.totalQuestions < 0 ||
    body.totalQuestions > MAX_TOTAL_QUESTIONS
  ) {
    return false;
  }
  if (
    typeof body.correctCount !== 'number' ||
    !Number.isFinite(body.correctCount) ||
    body.correctCount < 0 ||
    body.correctCount > body.totalQuestions
  ) {
    return false;
  }
  if (typeof body.startedAt !== 'string' || !body.startedAt.trim() || body.startedAt.length > 64) {
    return false;
  }
  if (
    body.completedAt !== undefined &&
    body.completedAt !== null &&
    (typeof body.completedAt !== 'string' || body.completedAt.length > 64)
  ) {
    return false;
  }
  if (
    body.sourceId !== undefined &&
    body.sourceId !== null &&
    (typeof body.sourceId !== 'string' || body.sourceId.length > 120)
  ) {
    return false;
  }
  if (
    body.assignmentId !== undefined &&
    body.assignmentId !== null &&
    (typeof body.assignmentId !== 'string' || body.assignmentId.length > 120)
  ) {
    return false;
  }
  if (
    body.elapsedSeconds !== undefined &&
    (typeof body.elapsedSeconds !== 'number' ||
      !Number.isFinite(body.elapsedSeconds) ||
      body.elapsedSeconds < 0 ||
      body.elapsedSeconds > 864_000)
  ) {
    return false;
  }
  if (
    body.adaptiveScore !== undefined &&
    body.adaptiveScore !== null &&
    (typeof body.adaptiveScore !== 'number' || !Number.isFinite(body.adaptiveScore))
  ) {
    return false;
  }
  if (
    body.adaptiveTheta !== undefined &&
    body.adaptiveTheta !== null &&
    (typeof body.adaptiveTheta !== 'number' || !Number.isFinite(body.adaptiveTheta))
  ) {
    return false;
  }
  if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) {
    return false;
  }
  if (Array.isArray(body.items) && body.items.length > MAX_ATTEMPT_ITEMS) return false;
  if (Array.isArray(body.payload?.items) && body.payload.items.length > MAX_ATTEMPT_ITEMS) {
    return false;
  }
  return true;
}

function normalizeSelectedOption(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-H]$/.test(s));
  if (parts.length === 0) return null;
  return Array.from(new Set(parts)).sort().join(',');
}

function extractAnswerKeyFromOverrides(rawPayload: Record<string, unknown>): AssignmentAnswerKeyMap {
  const key: AssignmentAnswerKeyMap = {};
  const overrides = rawPayload.questionOverrides;
  if (!overrides || typeof overrides !== 'object') return key;
  for (const [qid, rec] of Object.entries(overrides as Record<string, unknown>)) {
    if (!rec || typeof rec !== 'object') continue;
    const options = (rec as { options?: unknown }).options;
    if (!Array.isArray(options)) continue;
    const labels = options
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
    if (labels.length > 0) {
      key[qid] = Array.from(new Set(labels)).sort().join(',');
    }
  }
  return key;
}

function gradeSubmittedItems(
  submittedItems: AttemptItemPayload[],
  answerKey: AssignmentAnswerKeyMap,
  hasExplicitAnswerKey: boolean,
  expectation: AssignmentDeliveryExpectation,
  revealKey: boolean,
): {
  gradedItems: AttemptItemPayload[];
  effectiveTotal: number;
  effectiveCorrect: number;
  effectiveScorePct: number;
} {
  const seenQids = new Set<string>();
  const groupPickedCounts = new Map<string, number>();
  const gradedItems: AttemptItemPayload[] = [];
  let gradedCorrect = 0;
  let earnedPoints = 0;
  let submittedMaxPoints = 0;

  for (const item of submittedItems) {
    if (!item || typeof item.questionId !== 'string') continue;
    const qid = item.questionId.trim();
    if (!qid || seenQids.has(qid)) continue;
    if (expectation.allowedQuestionIds.size > 0 && !expectation.allowedQuestionIds.has(qid)) {
      continue;
    }

    let weight = expectation.pointWeights.get(qid) ?? 1;
    if (expectation.hasStructuredContent) {
      if (!expectation.standaloneQuestionIds.has(qid)) {
        const matchedGroup = expectation.groups.find(
          (grp) =>
            grp.questionIds.has(qid) &&
            (groupPickedCounts.get(grp.id) ?? 0) < grp.pickCount,
        );
        if (!matchedGroup) {
          continue;
        }
        groupPickedCounts.set(
          matchedGroup.id,
          (groupPickedCounts.get(matchedGroup.id) ?? 0) + 1,
        );
        // Match frontend getQuestionEffectivePoints: group.points always overrides customPoints[qid].
        weight = matchedGroup.pointsPerQuestion;
      }
    }

    seenQids.add(qid);

    const selected = normalizeSelectedOption(item.selectedOption);
    const expected = answerKey[qid];
    let isCorrect: boolean;
    if (expected) {
      const normExpected = normalizeSelectedOption(expected) ?? expected.trim().toUpperCase();
      isCorrect = selected !== null && selected === normExpected;
    } else if (hasExplicitAnswerKey) {
      isCorrect = false;
    } else {
      // Legacy pre-0003 assignment without answer_key_json and without override for this QID.
      isCorrect = Boolean(item.isCorrect === true && selected !== null);
    }

    submittedMaxPoints += weight;
    if (isCorrect) {
      gradedCorrect += 1;
      earnedPoints += weight;
    }

    gradedItems.push({
      ...item,
      questionId: qid,
      selectedOption: selected,
      isCorrect,
      correctOption: revealKey && expected ? expected : '',
    });
  }

  const effectiveTotal =
    expectation.expectedDeliveredCount > 0
      ? expectation.expectedDeliveredCount
      : gradedItems.length;
  const denomPoints =
    expectation.expectedMaxPoints > 0
      ? expectation.expectedMaxPoints
      : submittedMaxPoints;
  const effectiveCorrect = Math.min(gradedCorrect, effectiveTotal);
  const effectiveScorePct =
    effectiveTotal > 0 && denomPoints > 0
      ? Math.max(0, Math.min(100, Number(((earnedPoints / denomPoints) * 100).toFixed(2))))
      : 0;

  return { gradedItems, effectiveTotal, effectiveCorrect, effectiveScorePct };
}

function isValidArchivedAtValue(val: unknown): val is string | null {
  if (val === null) return true;
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length > 0 && trimmed.length <= 64 && Number.isFinite(Date.parse(trimmed));
}

export async function upsertAttemptRecord(
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  attemptId: string,
  body: AttemptUpsertBody,
  ctx?: ExecutionContextLike,
  options?: { deferBenchmark?: boolean },
): Promise<
  | { ok: true; autoSharedCourseIds: string[]; graded: GradedSummary; benchmarkTask?: AttemptUpsertBody }
  | { ok: false; error: string; status: number }
> {
  const db = env.DB;
  const now = new Date().toISOString();
  const nowMs = Date.parse(now);
  const updatedAt = now;
  const targetAssignmentId = body.assignmentId ?? null;
  const safeTitle = body.title.trim().slice(0, MAX_TITLE_LENGTH);
  let asgMaxAttempts: number | null = null;

  const existing = await db
    .prepare(
      `SELECT learner_github_id, assignment_id, status, benchmark_recorded, started_at, completed_at,
              total_questions, correct_count, score_pct, payload_json
       FROM learner_attempts WHERE id = ?`,
    )
    .bind(attemptId)
    .first<{
      learner_github_id: number;
      assignment_id: string | null;
      status: string;
      benchmark_recorded: number;
      started_at: string;
      completed_at: string | null;
      total_questions: number;
      correct_count: number;
      score_pct: number | null;
      payload_json: string;
    }>();

  if (existing && existing.learner_github_id !== user.githubId) {
    return { ok: false, error: 'forbidden', status: 403 };
  }

  // Prevent reassigning an existing attempt row (blocks unassigned -> assigned max_attempts bypass).
  if (existing && existing.assignment_id !== targetAssignmentId) {
    return { ok: false, error: 'cannot_reassign_attempt', status: 409 };
  }

  // Completed assigned submissions are immutable (only allow toggling archivedAt metadata).
  if (existing && existing.status === 'completed' && existing.assignment_id !== null) {
    const incomingPayload = (body.payload ?? {}) as Record<string, unknown>;
    const existingPayload = safeParseJson<Record<string, unknown>>(existing.payload_json, {});
    const hasArchivedAtProp = Object.prototype.hasOwnProperty.call(incomingPayload, 'archivedAt');
    if (
      body.status === 'completed' &&
      hasArchivedAtProp &&
      body.totalQuestions === existing.total_questions &&
      body.correctCount === existing.correct_count
    ) {
      if (!isValidArchivedAtValue(incomingPayload.archivedAt)) {
        return { ok: false, error: 'invalid_archived_at', status: 400 };
      }
      if (incomingPayload.archivedAt !== existingPayload.archivedAt) {
        const mergedPayload = { ...existingPayload, archivedAt: incomingPayload.archivedAt ?? null };
        await db
          .prepare(`UPDATE learner_attempts SET payload_json = ?, updated_at = ? WHERE id = ?`)
          .bind(JSON.stringify(mergedPayload), updatedAt, attemptId)
          .run();
        return {
          ok: true,
          autoSharedCourseIds: [],
          graded: {
            totalQuestions: existing.total_questions,
            correctCount: existing.correct_count,
            scorePct: existing.score_pct,
          },
        };
      }
    }
    return { ok: false, error: 'completed_assignment_immutable', status: 409 };
  }

  let effectiveTotal = body.totalQuestions;
  let effectiveCorrect =
    targetAssignmentId && body.status === 'in_progress' ? 0 : body.correctCount;
  let effectiveScorePct: number | null =
    body.status === 'in_progress'
      ? null
      : typeof body.scorePct === 'number' && Number.isFinite(body.scorePct)
        ? Math.max(0, Math.min(100, body.scorePct))
        : effectiveTotal > 0
          ? Number(((effectiveCorrect / effectiveTotal) * 100).toFixed(2))
          : null;
  const effectiveCompletedAt =
    body.status === 'completed'
      ? existing?.status === 'completed' && existing.completed_at
        ? existing.completed_at
        : now
      : null;
  const parsedClientStart = Date.parse(body.startedAt);
  let effectiveStartedAt = existing?.started_at
    ? existing.started_at
    : targetAssignmentId && body.status === 'in_progress'
      ? now
      : Number.isFinite(parsedClientStart) && parsedClientStart <= nowMs
        ? body.startedAt
        : now;
  let effectiveElapsed = Math.max(0, Math.round(body.elapsedSeconds ?? 0));
  const payloadCopy: Record<string, unknown> = { ...body.payload };
  let effectiveItems: AttemptItemPayload[] | undefined = Array.isArray(body.items)
    ? body.items.map((item) => ({ ...item }))
    : Array.isArray(payloadCopy.items)
      ? (payloadCopy.items as AttemptItemPayload[]).map((item) => ({ ...item }))
      : undefined;

  // Enforce enrollment, deadlines, attempt limits, server-anchored timers, and authoritative grading.
  if (targetAssignmentId) {
    const asg = await db
      .prepare(
        `SELECT a.id, a.course_id, a.max_attempts, a.due_at, a.time_limit_seconds,
                a.feedback_policy, a.mode, a.answer_key_json, a.payload_json,
                c.educator_github_id, c.archived
         FROM assignments a
         JOIN courses c ON c.id = a.course_id
         WHERE a.id = ?`,
      )
      .bind(targetAssignmentId)
      .first<{
        id: string;
        course_id: string;
        max_attempts: number | null;
        due_at: string | null;
        time_limit_seconds: number | null;
        feedback_policy: string;
        mode: string;
        answer_key_json: string | null;
        payload_json: string;
        educator_github_id: number;
        archived: number;
      }>();
    if (!asg) {
      return { ok: false, error: 'assignment_not_found', status: 404 };
    }
    if (asg.archived === 1) {
      return { ok: false, error: 'course_archived', status: 409 };
    }

    if (asg.educator_github_id !== user.githubId) {
      const enrollmentRow = await db
        .prepare(
          `SELECT id FROM enrollments
           WHERE course_id = ? AND learner_github_id = ? AND status = 'active'`,
        )
        .bind(asg.course_id, user.githubId)
        .first<{ id: string }>();
      if (!enrollmentRow) {
        return { ok: false, error: 'not_enrolled_in_course', status: 403 };
      }
    }

    asgMaxAttempts = typeof asg.max_attempts === 'number' && asg.max_attempts > 0 ? asg.max_attempts : null;

    // Prevent timer-hopping across attempt IDs and auto-finalize expired timed in_progress attempts.
    const { results: otherActiveRows } = await db
      .prepare(
        `SELECT id, started_at FROM learner_attempts
         WHERE assignment_id = ? AND learner_github_id = ? AND status = 'in_progress' AND id != ?`,
      )
      .bind(targetAssignmentId, user.githubId, attemptId)
      .all<{ id: string; started_at: string }>();

    for (const other of otherActiveRows) {
      const otherStartMs = Date.parse(other.started_at);
      const otherElapsed = Number.isFinite(otherStartMs)
        ? Math.max(0, Math.floor((nowMs - otherStartMs) / 1000))
        : 0;
      const isExpiredTimed =
        typeof asg.time_limit_seconds === 'number' &&
        asg.time_limit_seconds > 0 &&
        otherElapsed > asg.time_limit_seconds + TIME_LIMIT_GRACE_SECONDS;
      if (isExpiredTimed) {
        await db.batch([
          db
            .prepare(
              `UPDATE learner_attempts
               SET status = 'completed', correct_count = 0, score_pct = 0,
                   elapsed_seconds = ?, completed_at = ?, updated_at = ?
               WHERE id = ? AND status = 'in_progress'`,
            )
            .bind(otherElapsed, now, now, other.id),
          db
            .prepare(
              `INSERT INTO shared_attempts (id, attempt_id, course_id, learner_github_id, assignment_id, shared_at, share_source)
               VALUES (?, ?, ?, ?, ?, ?, 'assignment')
               ON CONFLICT(attempt_id, course_id) DO NOTHING`,
            )
            .bind(randomId('shr'), other.id, asg.course_id, user.githubId, asg.id, now),
        ]);
      } else {
        return { ok: false, error: 'active_attempt_in_progress', status: 409 };
      }
    }

    const completedCountRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM learner_attempts
         WHERE assignment_id = ? AND learner_github_id = ? AND status = 'completed' AND id != ?`,
      )
      .bind(targetAssignmentId, user.githubId, attemptId)
      .first<{ cnt: number }>();
    const completedCountBeforeThis = completedCountRow?.cnt ?? 0;

    if (asgMaxAttempts !== null && completedCountBeforeThis >= asgMaxAttempts) {
      return { ok: false, error: 'max_attempts_reached', status: 409 };
    }

    if (asg.due_at && Number.isFinite(Date.parse(asg.due_at))) {
      if (nowMs > Date.parse(asg.due_at) + DUE_DATE_GRACE_MS) {
        return { ok: false, error: 'assignment_past_due', status: 409 };
      }
    }

    if (
      env.REQUIRE_TIMED_ATTEMPT_START === 'true' &&
      !existing &&
      body.status === 'completed' &&
      typeof asg.time_limit_seconds === 'number' &&
      asg.time_limit_seconds > 0
    ) {
      return { ok: false, error: 'timed_attempt_not_started', status: 409 };
    }

    if (body.status === 'completed') {
      if (existing?.started_at) {
        const startedMs = Date.parse(existing.started_at);
        if (Number.isFinite(startedMs)) {
          const wallClockElapsed = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
          effectiveElapsed = Math.max(effectiveElapsed, wallClockElapsed);
        }
      } else if (Number.isFinite(parsedClientStart) && parsedClientStart <= nowMs) {
        const clientStartElapsed = Math.max(0, Math.floor((nowMs - parsedClientStart) / 1000));
        effectiveElapsed = Math.max(effectiveElapsed, clientStartElapsed);
      }
    }

    const isTimedOverLimit =
      body.status === 'completed' &&
      typeof asg.time_limit_seconds === 'number' &&
      asg.time_limit_seconds > 0 &&
      effectiveElapsed > asg.time_limit_seconds + TIME_LIMIT_GRACE_SECONDS;

    // Authoritative server-side grading using stored answer_key_json + override weights fallback.
    // Runs on every completed assigned attempt — including empty items arrays — and deduplicates QIDs.
    if (body.status === 'completed') {
      const asgPayload = safeParseJson<Record<string, unknown>>(asg.payload_json, {});
      const explicitAnswerKey = safeParseJson<AssignmentAnswerKeyMap>(asg.answer_key_json, {});
      const overrideMap =
        asgPayload.questionOverrides && typeof asgPayload.questionOverrides === 'object'
          ? (asgPayload.questionOverrides as Record<string, unknown>)
          : {};
      const answerKey: AssignmentAnswerKeyMap = {
        ...extractAnswerKeyFromOverrides(asgPayload),
        ...explicitAnswerKey,
      };
      const hasExplicitAnswerKey = Object.keys(explicitAnswerKey).length > 0;
      const expectation = computeAssignmentDeliveryExpectation(asgPayload, answerKey, overrideMap);
      const hasAnyGradingKey =
        hasExplicitAnswerKey ||
        Object.keys(overrideMap).length > 0 ||
        expectation.allowedQuestionIds.size > 0;

      const duePassed =
        asg.due_at !== null &&
        Number.isFinite(Date.parse(asg.due_at)) &&
        nowMs > Date.parse(asg.due_at) + DUE_DATE_GRACE_MS;
      const hasMoreExamAttempts =
        asg.mode === 'exam' &&
        !duePassed &&
        asgMaxAttempts !== null &&
        completedCountBeforeThis + 1 < asgMaxAttempts;
      const revealKey =
        canRevealFeedback(asg.feedback_policy, asg.due_at, nowMs) && !hasMoreExamAttempts;

      if (isTimedOverLimit) {
        if (existing && existing.status === 'in_progress') {
          const existingPayload = safeParseJson<Record<string, unknown>>(existing.payload_json, {});
          const existingSavedItems = Array.isArray(existingPayload.items)
            ? (existingPayload.items as AttemptItemPayload[]).map((item) => ({ ...item }))
            : [];
          let finalTotal = existing.total_questions;
          let finalCorrect = 0;
          let finalScorePct: number | null = 0;
          const finalizedPayload: Record<string, unknown> = { ...existingPayload };
          if (hasAnyGradingKey) {
            const graded = gradeSubmittedItems(
              existingSavedItems,
              answerKey,
              hasExplicitAnswerKey,
              expectation,
              revealKey,
            );
            finalizedPayload.items = graded.gradedItems;
            finalTotal = graded.effectiveTotal;
            finalCorrect = graded.effectiveCorrect;
            finalScorePct = graded.effectiveScorePct;
          }
          await db.batch([
            db
              .prepare(
                `UPDATE learner_attempts
                 SET status = 'completed', total_questions = ?, correct_count = ?, score_pct = ?,
                     elapsed_seconds = ?, completed_at = ?, updated_at = ?, payload_json = ?
                 WHERE id = ? AND status = 'in_progress'`,
              )
              .bind(
                finalTotal,
                finalCorrect,
                finalScorePct,
                effectiveElapsed,
                now,
                now,
                JSON.stringify(finalizedPayload),
                attemptId,
              ),
            db
              .prepare(
                `INSERT INTO shared_attempts (id, attempt_id, course_id, learner_github_id, assignment_id, shared_at, share_source)
                 VALUES (?, ?, ?, ?, ?, ?, 'assignment')
                 ON CONFLICT(attempt_id, course_id) DO NOTHING`,
              )
              .bind(randomId('shr'), attemptId, asg.course_id, user.githubId, asg.id, now),
          ]);
        }
        return { ok: false, error: 'time_limit_exceeded', status: 422 };
      }

      if (hasAnyGradingKey) {
        const graded = gradeSubmittedItems(
          effectiveItems ?? [],
          answerKey,
          hasExplicitAnswerKey,
          expectation,
          revealKey,
        );
        effectiveItems = graded.gradedItems;
        payloadCopy.items = graded.gradedItems;
        effectiveTotal = graded.effectiveTotal;
        effectiveCorrect = graded.effectiveCorrect;
        effectiveScorePct = graded.effectiveScorePct;
      }
    }
  }

  const payloadJson = JSON.stringify(payloadCopy);
  if (payloadJson.length > MAX_PAYLOAD_JSON_BYTES) {
    return { ok: false, error: 'payload_too_large', status: 413 };
  }

  try {
    if (!existing && targetAssignmentId && asgMaxAttempts !== null) {
      const insertRes = await db
        .prepare(
          `INSERT INTO learner_attempts
             (id, learner_github_id, kind, source_type, source_id, assignment_id, title, mode, status,
              total_questions, correct_count, score_pct, adaptive_score, adaptive_theta, elapsed_seconds,
              benchmark_recorded, started_at, completed_at, updated_at, payload_json)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?
           WHERE (
             SELECT COUNT(*) FROM learner_attempts
             WHERE assignment_id = ? AND learner_github_id = ? AND status = 'completed' AND id != ?
           ) < ?`,
        )
        .bind(
          attemptId,
          user.githubId,
          body.kind,
          body.sourceType,
          body.sourceId ?? null,
          targetAssignmentId,
          safeTitle,
          body.mode,
          body.status,
          effectiveTotal,
          effectiveCorrect,
          effectiveScorePct,
          body.adaptiveScore ?? null,
          body.adaptiveTheta ?? null,
          effectiveElapsed,
          effectiveStartedAt,
          effectiveCompletedAt,
          updatedAt,
          payloadJson,
          targetAssignmentId,
          user.githubId,
          attemptId,
          asgMaxAttempts,
        )
        .run();
      if ((insertRes.meta?.changes ?? 0) === 0) {
        return { ok: false, error: 'max_attempts_reached', status: 409 };
      }
    } else {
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
             assignment_id = COALESCE(learner_attempts.assignment_id, excluded.assignment_id),
             title = excluded.title,
             mode = excluded.mode,
             status = excluded.status,
             total_questions = excluded.total_questions,
             correct_count = excluded.correct_count,
             score_pct = excluded.score_pct,
             adaptive_score = excluded.adaptive_score,
             adaptive_theta = excluded.adaptive_theta,
             elapsed_seconds = excluded.elapsed_seconds,
             started_at = learner_attempts.started_at,
             completed_at = excluded.completed_at,
             updated_at = excluded.updated_at,
             payload_json = excluded.payload_json
           WHERE learner_attempts.learner_github_id = excluded.learner_github_id
             AND (learner_attempts.assignment_id IS NULL OR learner_attempts.status != 'completed')`,
        )
        .bind(
          attemptId,
          user.githubId,
          body.kind,
          body.sourceType,
          body.sourceId ?? null,
          targetAssignmentId,
          safeTitle,
          body.mode,
          body.status,
          effectiveTotal,
          effectiveCorrect,
          effectiveScorePct,
          body.adaptiveScore ?? null,
          body.adaptiveTheta ?? null,
          effectiveElapsed,
          effectiveStartedAt,
          effectiveCompletedAt,
          updatedAt,
          payloadJson,
        )
        .run();
    }
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (msg.includes('unique') && (msg.includes('idx_one_active_assigned_attempt') || msg.includes('assignment_id'))) {
      return { ok: false, error: 'active_attempt_in_progress', status: 409 };
    }
    throw err;
  }

  const autoSharedCourseIds: string[] = [];

  if (body.status === 'completed') {
    if (targetAssignmentId) {
      const assignmentRow = await db
        .prepare(
          `SELECT a.id, a.course_id
           FROM assignments a
           JOIN enrollments e ON e.course_id = a.course_id
           WHERE a.id = ? AND e.learner_github_id = ? AND e.status = 'active'`,
        )
        .bind(targetAssignmentId, user.githubId)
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

    const canContributeBenchmarks =
      user.isInstitutionalLearner ||
      user.isVerifiedEducator ||
      env.ALLOW_NON_INSTITUTIONAL_LEARNERS === 'true';
    const alreadyRecorded = existing?.benchmark_recorded === 1;
    if (!alreadyRecorded && canContributeBenchmarks) {
      const learnerPref = await db
        .prepare(`SELECT contribute_benchmarks FROM learners WHERE github_id = ?`)
        .bind(user.githubId)
        .first<{ contribute_benchmarks: number }>();
      const optedIn = (learnerPref?.contribute_benchmarks ?? 1) === 1;
      if (optedIn) {
        const benchmarkBody: AttemptUpsertBody = {
          ...body,
          totalQuestions: effectiveTotal,
          correctCount: effectiveCorrect,
          scorePct: effectiveScorePct,
          items: effectiveItems,
          payload: payloadCopy,
        };
        if (options?.deferBenchmark) {
          return {
            ok: true,
            autoSharedCourseIds,
            graded: {
              totalQuestions: effectiveTotal,
              correctCount: effectiveCorrect,
              scorePct: effectiveScorePct,
            },
            benchmarkTask: benchmarkBody,
          };
        }
        const task = recordBenchmarksForCompletedAttempt(
          db,
          attemptId,
          benchmarkBody,
          user.githubId,
          env.BENCHMARK_DEDUP_SALT,
        );
        if (ctx?.waitUntil) {
          ctx.waitUntil(task);
        } else {
          await task;
        }
      }
    }
  }

  return {
    ok: true,
    autoSharedCourseIds,
    graded: {
      totalQuestions: effectiveTotal,
      correctCount: effectiveCorrect,
      scorePct: effectiveScorePct,
    },
  };
}

export async function handleAttemptsRoute(
  request: Request,
  path: string,
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike,
): Promise<Response | null> {
  const db = env.DB;
  // GET /api/attempts
  if (request.method === 'GET' && path === '/api/attempts') {
    const { results } = await db
      .prepare(
        `SELECT id, kind, source_type, source_id, assignment_id, title, mode, status,
                total_questions, correct_count, score_pct, adaptive_score, adaptive_theta,
                elapsed_seconds, started_at, completed_at, updated_at, payload_json
         FROM learner_attempts
         WHERE learner_github_id = ?
         ORDER BY updated_at DESC
         LIMIT 200`,
      )
      .bind(user.githubId)
      .all<Record<string, unknown>>();

    const { results: shareRows } = await db
      .prepare(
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

    const assignmentIds = Array.from(
      new Set(
        results
          .map((r) => (typeof r.assignment_id === 'string' && r.assignment_id ? r.assignment_id : null))
          .filter((x): x is string => x !== null),
      ),
    );
    const assignmentMetaById = new Map<
      string,
      {
        id: string;
        feedback_policy: string;
        due_at: string | null;
        mode: string;
        max_attempts: number | null;
      }
    >();
    const completedCountByAsg = new Map<string, number>();
    const activeInProgressAsgIds = new Set<string>();

    if (assignmentIds.length > 0) {
      for (let i = 0; i < assignmentIds.length; i += D1_IN_CHUNK_SIZE) {
        const chunk = assignmentIds.slice(i, i + D1_IN_CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        const { results: asgRows } = await db
          .prepare(
            `SELECT id, feedback_policy, due_at, mode, max_attempts
             FROM assignments WHERE id IN (${placeholders})`,
          )
          .bind(...chunk)
          .all<{
            id: string;
            feedback_policy: string;
            due_at: string | null;
            mode: string;
            max_attempts: number | null;
          }>();
        for (const a of asgRows) {
          assignmentMetaById.set(String(a.id), a);
        }
      }

      const { results: attemptStateRows } = await db
        .prepare(
          `SELECT assignment_id, status, COUNT(*) AS cnt FROM learner_attempts
           WHERE learner_github_id = ? AND assignment_id IS NOT NULL
           GROUP BY assignment_id, status`,
        )
        .bind(user.githubId)
        .all<{ assignment_id: string; status: string; cnt: number }>();
      for (const stateRow of attemptStateRows) {
        const aid = String(stateRow.assignment_id);
        if (stateRow.status === 'completed') {
          completedCountByAsg.set(aid, Number(stateRow.cnt ?? 0));
        } else if (stateRow.status === 'in_progress' && Number(stateRow.cnt ?? 0) > 0) {
          activeInProgressAsgIds.add(aid);
        }
      }
    }

    const nowMs = Date.now();
    const attempts = results.map((row) => {
      let parsedPayload = safeParseJson<Record<string, unknown>>(row.payload_json, {});
      if (typeof row.assignment_id === 'string' && row.assignment_id) {
        const aid = row.assignment_id;
        const asgMeta = assignmentMetaById.get(aid);
        let shouldRedact = true;
        if (asgMeta) {
          const completedCount = completedCountByAsg.get(aid) ?? 0;
          const hasActiveAttempt = activeInProgressAsgIds.has(aid);
          const maxAtt =
            typeof asgMeta.max_attempts === 'number' && asgMeta.max_attempts > 0
              ? asgMeta.max_attempts
              : null;
          const duePassed =
            typeof asgMeta.due_at === 'string' &&
            Number.isFinite(Date.parse(asgMeta.due_at)) &&
            nowMs > Date.parse(asgMeta.due_at) + DUE_DATE_GRACE_MS;
          const hasRemainingAttempts = !duePassed && maxAtt !== null && completedCount < maxAtt;
          const hideForExam =
            asgMeta.mode === 'exam' &&
            (completedCount === 0 || hasActiveAttempt || hasRemainingAttempts);
          shouldRedact =
            !canRevealFeedback(asgMeta.feedback_policy, asgMeta.due_at, nowMs) || hideForExam;
        }
        if (shouldRedact && Array.isArray(parsedPayload.items)) {
          parsedPayload = {
            ...parsedPayload,
            items: parsedPayload.items.map((it) =>
              it && typeof it === 'object'
                ? { ...(it as Record<string, unknown>), isCorrect: null, correctOption: '' }
                : it,
            ),
          };
        }
      }

      return {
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
        payload: parsedPayload,
        shares: (sharesByAttempt.get(row.id as string) ?? []).map((s) => ({
          shareId: s.id,
          courseId: s.course_id,
          courseTitle: s.course_title,
          assignmentId: s.assignment_id,
          sharedAt: s.shared_at,
          shareSource: s.share_source,
        })),
      };
    });

    return json({ attempts }, 200, corsHeaders);
  }

  // PUT /api/attempts/:id
  const attemptMatch = path.match(/^\/api\/attempts\/([^/]+)$/);
  if (attemptMatch && request.method === 'PUT') {
    if (!(await checkRateLimit(env, request, 'attempt-write', `u:${user.githubId}`, 120, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const attemptId = decodeURIComponent(attemptMatch[1]);
    if (!ATTEMPT_ID_RE.test(attemptId)) {
      return json({ error: 'invalid_attempt_id' }, 400, corsHeaders);
    }
    const parsed = await parseJsonBodyOrError<AttemptUpsertBody | null>(request, corsHeaders);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    if (!isValidAttemptBody(body)) {
      return json({ error: 'invalid_attempt_payload' }, 400, corsHeaders);
    }
    const result = await upsertAttemptRecord(env, user, attemptId, body, ctx);
    if (!result.ok) {
      return json({ error: result.error }, result.status, corsHeaders);
    }
    return json(
      {
        ok: true,
        id: attemptId,
        autoSharedCourseIds: result.autoSharedCourseIds,
        graded: result.graded,
      },
      200,
      corsHeaders,
    );
  }

  // DELETE /api/attempts/:id
  if (attemptMatch && request.method === 'DELETE') {
    const attemptId = decodeURIComponent(attemptMatch[1]);
    if (!ATTEMPT_ID_RE.test(attemptId)) {
      return json({ error: 'invalid_attempt_id' }, 400, corsHeaders);
    }
    const row = await db
      .prepare(`SELECT learner_github_id, assignment_id FROM learner_attempts WHERE id = ?`)
      .bind(attemptId)
      .first<{ learner_github_id: number; assignment_id: string | null }>();
    if (!row) return json({ error: 'not_found' }, 404, corsHeaders);
    if (row.learner_github_id !== user.githubId) {
      return json({ error: 'forbidden' }, 403, corsHeaders);
    }
    if (row.assignment_id) {
      return json({ error: 'cannot_delete_assigned_submission' }, 409, corsHeaders);
    }
    await db.batch([
      db.prepare(`DELETE FROM shared_attempts WHERE attempt_id = ?`).bind(attemptId),
      db.prepare(`DELETE FROM learner_attempts WHERE id = ?`).bind(attemptId),
    ]);
    return json({ ok: true }, 200, corsHeaders);
  }

  // POST /api/attempts/bulk-import
  if (request.method === 'POST' && path === '/api/attempts/bulk-import') {
    if (!(await checkRateLimit(env, request, 'attempt-bulk', `u:${user.githubId}`, 10, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const parsed = await parseJsonBodyOrError<{ attempts?: AttemptUpsertBody[] } | null>(
      request,
      corsHeaders,
    );
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const list = Array.isArray(body?.attempts) ? body.attempts : [];
    let imported = 0;
    const benchmarkQueue: Array<{ attemptId: string; body: AttemptUpsertBody }> = [];
    for (const item of list.slice(0, 100)) {
      if (!item?.id || !ATTEMPT_ID_RE.test(item.id) || !isValidAttemptBody(item)) continue;
      const res = await upsertAttemptRecord(env, user, item.id, item, ctx, { deferBenchmark: true });
      if (res.ok) {
        imported += 1;
        if (res.benchmarkTask && benchmarkQueue.length < MAX_BULK_BENCHMARKS) {
          benchmarkQueue.push({ attemptId: item.id, body: res.benchmarkTask });
        }
      }
    }
    if (benchmarkQueue.length > 0) {
      const runBatch = async () => {
        for (const job of benchmarkQueue) {
          await recordBenchmarksForCompletedAttempt(
            db,
            job.attemptId,
            job.body,
            user.githubId,
            env.BENCHMARK_DEDUP_SALT,
          );
        }
      };
      if (ctx?.waitUntil) {
        ctx.waitUntil(runBatch());
      } else {
        await runBatch();
      }
    }
    return json({ ok: true, imported }, 200, corsHeaders);
  }

  return null;
}

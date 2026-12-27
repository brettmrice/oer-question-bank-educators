import { getLearnerApiBaseUrl } from '@/config/appMode';
import { db, type LearnerAttemptRecord, type LearnerAttemptShareRef } from './db';
import type { WorkspaceBackupPayload } from './quizStore';

export interface LearnerProfileResponse {
  githubId: number;
  githubLogin: string;
  displayName: string | null;
  contributeBenchmarks: boolean;
  dailyGoal: { questionsPerDay: number };
  telemetryConsent?: 'opted_in' | 'opted_out' | 'undecided' | null;
  telemetryConsentUpdatedAt?: string | null;
  isInstitutionalLearner?: boolean;
  isVerifiedEducator: boolean;
  educatorEmail: string | null;
  verifiedEmails?: string[];
}

export interface RemoteAssignment {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  mode: 'tutor' | 'exam';
  timeLimitSeconds: number | null;
  maxAttempts: number | null;
  dueAt: string | null;
  feedbackPolicy: 'immediate' | 'after_due_date' | 'score_only';
  payload: {
    questionIds?: string[];
    customPoints?: Record<string, number>;
    structure?: unknown;
    questionOverrides?: Record<string, unknown>;
  };
  createdAt: string;
}

export interface RemoteSharedAttemptSummary {
  shareId: string;
  attemptId: string;
  assignmentId: string | null;
  sharedAt: string;
  shareSource: 'assignment' | 'manual';
  title: string;
  scorePct: number | null;
  correctCount: number;
  totalQuestions: number;
  completedAt: string | null;
  status: string;
}

export interface LearnerEnrollment {
  enrollmentId: string;
  courseId: string;
  courseTitle: string;
  term: string | null;
  educatorLogin: string;
  educatorDomain?: string | null;
  courseDisplayName: string | null;
  studentIdentifier: string | null;
  verifiedEmail?: string | null;
  joinedAt: string;
  assignments: RemoteAssignment[];
  sharedAttempts: RemoteSharedAttemptSummary[];
}

export interface CoursePreview {
  course: {
    id: string;
    title: string;
    term: string | null;
    educatorLogin: string;
    educatorDomain: string | null;
    isEmailLinked?: boolean;
    matchingEmails?: string[];
  };
}

export class LearnerApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'LearnerApiError';
    this.status = status;
    this.code = code ?? message;
  }
}

export function isRetryableSyncError(err: unknown): boolean {
  if (err instanceof LearnerApiError) {
    return (
      err.status === 401 ||
      err.status === 408 ||
      err.status === 425 ||
      err.status === 429 ||
      err.status >= 500
    );
  }
  return true;
}

export interface QuestionBenchmark {
  insufficientSample: boolean;
  attemptCount: number;
  correctPct?: number;
  avgTimeMs?: number;
  optionPcts?: Record<string, number>;
  discrimination?: number | null;
  discN?: number;
}

export interface QuestionBenchmarkCatalogEntry {
  attemptCount: number;
  correctPct: number;
  avgTimeMs: number;
  discrimination: number | null;
  discN: number;
}

export interface QuestionBenchmarkCatalogResponse {
  minSample: number;
  minDiscSample: number;
  questions: Record<string, QuestionBenchmarkCatalogEntry>;
}

export interface BucketBenchmark {
  attemptCount: number;
  meanPct: number;
  histogram: Record<string, number>;
}

export interface GlobalBenchmarkSummary {
  minSample: number;
  disciplines: Record<string, BucketBenchmark>;
  prebuilts: Record<string, BucketBenchmark>;
  adaptives: Record<string, BucketBenchmark>;
}

export interface EducatorCourseSummary {
  id: string;
  title: string;
  term: string | null;
  inviteCode: string;
  archived: boolean;
  createdAt: string;
  learnerCount: number;
  assignmentCount: number;
  sharedAttemptCount: number;
}

export interface EducatorRosterLearner {
  enrollmentId: string;
  githubId: number;
  githubLogin: string;
  courseDisplayName: string;
  studentIdentifier: string;
  verifiedEmail?: string;
  joinedAt: string;
}

export interface EducatorCourseInvite {
  id: string;
  courseId: string;
  studentEmail: string;
  inviteCode: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt: string;
  acceptedByGithubId: number | null;
  acceptedAt: string | null;
}

export interface EducatorSharedAttempt {
  shareId: string;
  shareSource: 'assignment' | 'manual';
  sharedAt: string;
  assignmentId: string | null;
  attemptId: string;
  learnerGithubId: number;
  githubLogin: string;
  courseDisplayName: string;
  studentIdentifier: string;
  kind: 'fixed' | 'adaptive';
  sourceType: string;
  title: string;
  mode: 'tutor' | 'exam';
  status: 'in_progress' | 'completed';
  totalQuestions: number;
  correctCount: number;
  scorePct: number | null;
  adaptiveScore: number | null;
  elapsedSeconds: number;
  completedAt: string | null;
  payload: Record<string, unknown>;
}

export function isLearnerApiConfigured(): boolean {
  return Boolean(getLearnerApiBaseUrl());
}

async function apiFetch<T>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const base = getLearnerApiBaseUrl();
  if (!base) {
    throw new Error('Learner API URL (VITE_LEARNER_API_URL) is not configured.');
  }
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${base}${endpoint}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) {
    let message = `API error (${res.status})`;
    let code = message;
    try {
      const err = (await res.json()) as { error?: string; message?: string };
      if (err.error) code = err.error;
      if (err.message) message = err.message;
      else if (err.error) message = err.error;
    } catch {
      // ignore non-json error
    }
    throw new LearnerApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export async function enqueueSyncMutation(
  endpoint: string,
  method: 'PUT' | 'POST' | 'PATCH' | 'DELETE',
  body: unknown,
): Promise<void> {
  const bodyJson = JSON.stringify(body ?? {});
  const now = new Date().toISOString();
  await db.transaction('rw', db.learnerSyncQueue, async () => {
    const existing = await db.learnerSyncQueue
      .filter((item) => item.endpoint === endpoint && item.method === method)
      .toArray();
    if (existing.length > 0) {
      const [keep, ...dups] = existing;
      if (dups.length > 0) {
        await db.learnerSyncQueue.bulkDelete(dups.map((d) => d.id));
      }
      await db.learnerSyncQueue.put({
        ...keep,
        bodyJson,
        createdAt: now,
      });
      return;
    }
    const id = `sq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await db.learnerSyncQueue.put({
      id,
      endpoint,
      method,
      bodyJson,
      createdAt: now,
    });
  });
}

let activeSyncFlushPromise: Promise<{ flushed: number; remaining: number }> | null = null;
let syncFlushRerunRequested = false;
let syncFlushLatestToken: string | null = null;

export async function flushSyncQueue(token: string): Promise<{ flushed: number; remaining: number }> {
  if (!isLearnerApiConfigured()) return { flushed: 0, remaining: 0 };
  syncFlushLatestToken = token;
  if (activeSyncFlushPromise) {
    syncFlushRerunRequested = true;
    return activeSyncFlushPromise;
  }

  const run = async (): Promise<{ flushed: number; remaining: number }> => {
    let flushed = 0;
    try {
      let stoppedByRetryableError = false;
      do {
        syncFlushRerunRequested = false;
        const activeToken = syncFlushLatestToken ?? token;
        const items = await db.learnerSyncQueue.orderBy('createdAt').toArray();
        for (const item of items) {
          try {
            await apiFetch(item.endpoint, {
              method: item.method,
              token: activeToken,
              body: item.method === 'DELETE' ? undefined : JSON.parse(item.bodyJson),
            });
            await db.learnerSyncQueue.delete(item.id);
            flushed += 1;
          } catch (err) {
            if (!isRetryableSyncError(err)) {
              // Drop permanently rejected client mutations (400/403/404/409/413/422) so the queue cannot wedge.
              await db.learnerSyncQueue.delete(item.id);
              continue;
            }
            // Stop on first transient network/auth/5xx error to preserve ordering.
            stoppedByRetryableError = true;
            break;
          }
        }
      } while (syncFlushRerunRequested && !stoppedByRetryableError);
    } finally {
      activeSyncFlushPromise = null;
      syncFlushRerunRequested = false;
      syncFlushLatestToken = null;
    }
    const remaining = await db.learnerSyncQueue.count();
    return { flushed, remaining };
  };

  activeSyncFlushPromise = run();
  return activeSyncFlushPromise;
}

export function serializeAttemptForApi(attempt: LearnerAttemptRecord) {
  return {
    id: attempt.id,
    kind: attempt.kind,
    sourceType: attempt.sourceType,
    sourceId: attempt.sourceId ?? null,
    assignmentId: attempt.assignmentId ?? null,
    title: attempt.title,
    mode: attempt.mode,
    status: attempt.status,
    totalQuestions: attempt.totalQuestions,
    correctCount: attempt.correctCount,
    scorePct: attempt.scorePct,
    adaptiveScore: attempt.adaptiveScore ?? null,
    adaptiveTheta: attempt.adaptiveTheta ?? null,
    elapsedSeconds: attempt.elapsedSeconds,
    startedAt: attempt.startedAt,
    completedAt: attempt.completedAt ?? null,
    updatedAt: attempt.updatedAt,
    payload: {
      items: attempt.items,
      timeLimitSeconds: attempt.timeLimitSeconds,
      remainingSeconds: attempt.remainingSeconds,
      currentIndex: attempt.currentIndex,
      courseId: attempt.courseId ?? null,
      courseTitle: attempt.courseTitle ?? null,
      feedbackPolicy: attempt.feedbackPolicy ?? null,
      dueAt: attempt.dueAt ?? null,
      archivedAt: attempt.archivedAt ?? null,
      builderMeta: attempt.builderMeta ?? null,
    },
  };
}

export async function fetchLearnerProfile(
  token: string,
  options?: { refresh?: boolean },
): Promise<LearnerProfileResponse> {
  const path = options?.refresh ? '/api/me?refresh=1' : '/api/me';
  return apiFetch<LearnerProfileResponse>(path, { token });
}

export async function updateLearnerSettings(
  token: string,
  settings: {
    contributeBenchmarks?: boolean;
    displayName?: string | null;
    dailyGoal?: { questionsPerDay: number };
    telemetryConsent?: 'opted_in' | 'opted_out' | 'undecided';
    telemetryConsentUpdatedAt?: string | null;
  },
): Promise<{
  contributeBenchmarks: boolean;
  displayName: string | null;
  dailyGoal: { questionsPerDay: number };
  telemetryConsent?: 'opted_in' | 'opted_out' | null;
  telemetryConsentUpdatedAt?: string | null;
}> {
  return apiFetch('/api/me/settings', { method: 'PATCH', token, body: settings });
}

export async function fetchRemoteAttempts(
  token: string,
): Promise<{ attempts: Array<Record<string, unknown> & { shares?: LearnerAttemptShareRef[] }> }> {
  return apiFetch('/api/attempts', { token });
}

export async function deleteLearnerAccount(token: string): Promise<{ ok: boolean }> {
  return apiFetch('/api/me', { method: 'DELETE', token });
}

export async function upsertRemoteAttempt(
  token: string,
  attempt: LearnerAttemptRecord,
): Promise<{
  ok: boolean;
  id: string;
  autoSharedCourseIds: string[];
  graded?: { totalQuestions: number; correctCount: number; scorePct: number | null };
}> {
  return apiFetch(`/api/attempts/${encodeURIComponent(attempt.id)}`, {
    method: 'PUT',
    token,
    body: serializeAttemptForApi(attempt),
  });
}

export async function deleteRemoteAttempt(
  token: string,
  attemptId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/attempts/${encodeURIComponent(attemptId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function bulkImportRemoteAttempts(
  token: string,
  attempts: LearnerAttemptRecord[],
): Promise<{ ok: boolean; imported: number }> {
  let imported = 0;
  const chunkSize = 100;
  for (let i = 0; i < attempts.length; i += chunkSize) {
    const chunk = attempts.slice(i, i + chunkSize).map(serializeAttemptForApi);
    const res = await apiFetch<{ ok: boolean; imported: number }>('/api/attempts/bulk-import', {
      method: 'POST',
      token,
      body: { attempts: chunk },
    });
    imported += res.imported ?? 0;
  }
  return { ok: true, imported };
}

export async function previewCourseByInviteCode(
  token: string,
  inviteCode: string,
): Promise<CoursePreview> {
  return apiFetch<CoursePreview>(
    `/api/enrollments/preview?code=${encodeURIComponent(inviteCode.trim().toUpperCase())}`,
    { token },
  );
}

export async function joinCourseByInviteCode(
  token: string,
  input: {
    inviteCode: string;
    courseDisplayName?: string;
    studentIdentifier?: string;
    verifiedEmail?: string;
  },
): Promise<{
  ok: boolean;
  verifiedEmail?: string | null;
  course: {
    id: string;
    title: string;
    term: string | null;
    educatorLogin: string;
    educatorDomain?: string | null;
  };
}> {
  return apiFetch('/api/enrollments/join', { method: 'POST', token, body: input });
}

export async function fetchEnrollments(
  token: string,
): Promise<{ enrollments: LearnerEnrollment[]; serverTime?: string }> {
  return apiFetch('/api/enrollments', { token });
}

export async function updateEnrollmentIdentity(
  token: string,
  enrollmentId: string,
  input: { courseDisplayName?: string | null; studentIdentifier?: string | null },
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/enrollments/${encodeURIComponent(enrollmentId)}`, {
    method: 'PATCH',
    token,
    body: input,
  });
}

export async function unlinkEnrollment(
  token: string,
  enrollmentId: string,
  revokeShares = false,
): Promise<{ ok: boolean }> {
  const qs = revokeShares ? '?revokeShares=1' : '';
  return apiFetch(`/api/enrollments/${encodeURIComponent(enrollmentId)}${qs}`, {
    method: 'DELETE',
    token,
  });
}

export async function shareAttemptsWithCourses(
  token: string,
  attemptIds: string[],
  courseIds: string[],
): Promise<{ ok: boolean; created: number }> {
  return apiFetch('/api/shares', { method: 'POST', token, body: { attemptIds, courseIds } });
}

export async function revokeSharedAttempt(token: string, shareId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE', token });
}

export async function fetchQuestionBenchmarks(
  questionIds: string[],
): Promise<{ minSample: number; questions: Record<string, QuestionBenchmark> }> {
  if (!isLearnerApiConfigured() || questionIds.length === 0) {
    return { minSample: 10, questions: {} };
  }
  return apiFetch('/api/benchmarks/questions', {
    method: 'POST',
    body: { questionIds: Array.from(new Set(questionIds)).slice(0, 250) },
  });
}

export async function fetchBenchmarkSummary(): Promise<GlobalBenchmarkSummary> {
  if (!isLearnerApiConfigured()) {
    return { minSample: 10, disciplines: {}, prebuilts: {}, adaptives: {} };
  }
  return apiFetch('/api/benchmarks/summary');
}

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
let catalogCache: { data: QuestionBenchmarkCatalogResponse; fetchedAt: number } | null = null;
let catalogInFlight: Promise<QuestionBenchmarkCatalogResponse> | null = null;

export function clearQuestionBenchmarkCatalogCache(): void {
  catalogCache = null;
  catalogInFlight = null;
}

export async function fetchQuestionBenchmarkCatalog(): Promise<QuestionBenchmarkCatalogResponse> {
  if (!isLearnerApiConfigured()) {
    return { minSample: 10, minDiscSample: 20, questions: {} };
  }
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache.data;
  }
  if (catalogInFlight) {
    return catalogInFlight;
  }
  catalogInFlight = apiFetch<QuestionBenchmarkCatalogResponse>('/api/benchmarks/questions/catalog')
    .then((data) => {
      catalogCache = { data, fetchedAt: Date.now() };
      return data;
    })
    .finally(() => {
      catalogInFlight = null;
    });
  return catalogInFlight;
}

export async function contributeGuestBenchmarks(
  participantId: string,
  attempt: LearnerAttemptRecord,
  token?: string | null,
): Promise<{ ok: boolean; recorded: number }> {
  if (!isLearnerApiConfigured() || !token) {
    return { ok: false, recorded: 0 };
  }
  return apiFetch('/api/benchmarks/contribute', {
    method: 'POST',
    token,
    body: {
      participantId,
      kind: attempt.kind,
      sourceType: attempt.sourceType,
      sourceId: attempt.sourceId ?? null,
      totalQuestions: attempt.totalQuestions,
      correctCount: attempt.correctCount,
      scorePct: attempt.scorePct,
      adaptiveScore: attempt.adaptiveScore ?? null,
      items: attempt.items.map((item) => ({
        questionId: item.questionId,
        disciplineCode: item.disciplineCode,
        topicCode: item.topicCode,
        selectedOption: item.selectedOption,
        isCorrect: item.isCorrect,
        timeSpentMs: item.timeSpentMs,
      })),
    },
  });
}

// --- Educator API helpers ---
export async function fetchEducatorCourses(token: string): Promise<{ courses: EducatorCourseSummary[] }> {
  return apiFetch('/api/educator/courses', { token });
}

export async function createEducatorCourse(
  token: string,
  input: { title: string; term?: string },
): Promise<{ course: EducatorCourseSummary }> {
  return apiFetch('/api/educator/courses', { method: 'POST', token, body: input });
}

export async function updateEducatorCourse(
  token: string,
  courseId: string,
  input: { title?: string; term?: string | null; archived?: boolean; rotateInviteCode?: boolean },
): Promise<{ id: string; title: string; term: string | null; inviteCode: string; archived: boolean }> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}`, {
    method: 'PATCH',
    token,
    body: input,
  });
}

export async function fetchCourseRoster(
  token: string,
  courseId: string,
): Promise<{
  educatorDomain?: string | null;
  learners: EducatorRosterLearner[];
  assignments: RemoteAssignment[];
  invites?: EducatorCourseInvite[];
}> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}/roster`, { token });
}

export async function createCourseInvites(
  token: string,
  courseId: string,
  emails: string[],
): Promise<{
  invites: EducatorCourseInvite[];
  createdCount: number;
  existingCount: number;
  rejected: Array<{ email: string; reason: string }>;
}> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}/invites`, {
    method: 'POST',
    token,
    body: { emails },
  });
}

export async function revokeCourseInvite(
  token: string,
  courseId: string,
  inviteId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(
    `/api/educator/courses/${encodeURIComponent(courseId)}/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE', token },
  );
}

export async function deleteEducatorCourse(
  token: string,
  courseId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function createCourseAssignment(
  token: string,
  courseId: string,
  input: {
    title: string;
    description?: string;
    mode: 'tutor' | 'exam';
    timeLimitSeconds?: number | null;
    maxAttempts?: number | null;
    dueAt?: string | null;
    feedbackPolicy: 'immediate' | 'after_due_date' | 'score_only';
    answerKey?: Record<string, string>;
    payload: Record<string, unknown>;
  },
): Promise<{ assignment: RemoteAssignment }> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}/assignments`, {
    method: 'POST',
    token,
    body: input,
  });
}

export async function updateCourseAssignment(
  token: string,
  assignmentId: string,
  input: {
    title?: string;
    dueAt?: string | null;
    maxAttempts?: number | null;
    feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
  },
): Promise<{
  ok: boolean;
  assignment: {
    id: string;
    title: string;
    dueAt: string | null;
    maxAttempts: number | null;
    feedbackPolicy: 'immediate' | 'after_due_date' | 'score_only';
  };
}> {
  return apiFetch(`/api/educator/assignments/${encodeURIComponent(assignmentId)}`, {
    method: 'PATCH',
    token,
    body: input,
  });
}

export async function deleteCourseAssignment(
  token: string,
  assignmentId: string,
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/educator/assignments/${encodeURIComponent(assignmentId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function fetchCourseSharedAttempts(
  token: string,
  courseId: string,
): Promise<{ attempts: EducatorSharedAttempt[] }> {
  return apiFetch(`/api/educator/courses/${encodeURIComponent(courseId)}/attempts`, { token });
}

export interface EducatorWorkspaceResponse {
  workspace: Partial<WorkspaceBackupPayload> | null;
  updatedAt: string | null;
}

export async function fetchEducatorWorkspace(token: string): Promise<EducatorWorkspaceResponse> {
  return apiFetch<EducatorWorkspaceResponse>('/api/workspace', { token });
}

export async function saveEducatorWorkspace(
  token: string,
  workspace: WorkspaceBackupPayload,
): Promise<{ ok: boolean; updatedAt: string }> {
  return apiFetch<{ ok: boolean; updatedAt: string }>('/api/workspace', {
    method: 'PUT',
    token,
    body: { workspace },
  });
}

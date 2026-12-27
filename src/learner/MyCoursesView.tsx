import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  GraduationCap,
  Link2,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { CoursesHubLayout } from '@/components/courses/CoursesHubLayout';
import { PrebuiltCourseDetailView } from '@/components/courses/PrebuiltCourseDetailView';
import { PrebuiltCoursesCatalog } from '@/components/courses/PrebuiltCoursesCatalog';
import { Badge, Button, Card, Input, ModalDialog } from '@/components/ui/primitives';
import { formatQuizQuestionCount, type QuizStructure } from '@/lib/quizStructure';
import type { LearnerAttemptRecord } from '@/lib/db';
import { LearnerApiError, type LearnerEnrollment, type RemoteAssignment } from '@/lib/learnerApi';
import {
  buildPrebuiltCourseCatalog,
  computeCourseProgress,
  type CourseAssessmentNode,
  type CourseProgressSummary,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import type { AdaptiveMode, ManifestData, PreBuiltQuizSummary } from '@/types/question';

const EMAIL_VERIFICATION_ERROR_CODES = new Set([
  'institutional_email_required',
  'domain_email_mismatch',
  'invite_email_mismatch',
]);

const GITHUB_EMAIL_DOCS_URL =
  'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account';
const GITHUB_EMAIL_SETTINGS_URL = 'https://github.com/settings/emails';

export type MyCoursesSubTab = 'my-courses' | 'prebuilts';

export interface MyCoursesViewProps {
  isSignedIn: boolean;
  canJoinEducatorCourses?: boolean;
  hasBottomBanner?: boolean;
  manifest?: ManifestData | null;
  prebuilts?: PreBuiltQuizSummary[];
  joinedPrebuiltCourseIds?: string[];
  enrollments: LearnerEnrollment[];
  attempts?: LearnerAttemptRecord[];
  initialInviteCode?: string;
  onGitHubLogin: () => void;
  onPreviewCourse?: (inviteCode: string) => Promise<{
    id: string;
    title: string;
    term: string | null;
    educatorLogin: string;
    educatorDomain: string | null;
    isEmailLinked?: boolean;
    matchingEmails?: string[];
  }>;
  onJoinCourse: (input: {
    inviteCode: string;
    courseDisplayName?: string;
    studentIdentifier?: string;
    verifiedEmail?: string;
  }) => Promise<void>;
  onUpdateIdentity: (
    enrollmentId: string,
    input: { courseDisplayName?: string | null; studentIdentifier?: string | null },
  ) => Promise<void>;
  onUnlinkCourse: (enrollmentId: string, revokeShares: boolean) => Promise<void>;
  onUnshareAttempt: (shareId: string) => Promise<void>;
  onStartAssignment?: (enrollment: LearnerEnrollment, assignment: RemoteAssignment) => void;
  onResumeAttempt?: (attempt: LearnerAttemptRecord) => void;
  onReviewAttempt?: (attempt: LearnerAttemptRecord) => void;
  onDeleteAccount?: () => Promise<void>;
  onJoinPrebuiltCourse?: (courseId: string) => void | Promise<void>;
  onLeavePrebuiltCourse?: (courseId: string) => void | Promise<void>;
  onStartPrebuiltCourseNode?: (
    course: PrebuiltCourseDefinition,
    node: CourseAssessmentNode,
    options?: { mode: AdaptiveMode; questionCount: number; endless: boolean },
  ) => void;
  onSubTabChange?: (subTab: MyCoursesSubTab) => void;
}

export function MyCoursesView({
  isSignedIn,
  canJoinEducatorCourses = isSignedIn,
  hasBottomBanner = false,
  manifest = null,
  prebuilts = [],
  joinedPrebuiltCourseIds = [],
  enrollments,
  attempts = [],
  initialInviteCode = '',
  onGitHubLogin,
  onPreviewCourse,
  onJoinCourse,
  onUpdateIdentity,
  onUnlinkCourse,
  onUnshareAttempt,
  onStartAssignment,
  onResumeAttempt,
  onReviewAttempt,
  onDeleteAccount,
  onJoinPrebuiltCourse,
  onLeavePrebuiltCourse,
  onStartPrebuiltCourseNode,
  onSubTabChange,
}: MyCoursesViewProps): React.ReactElement {
  const [subTab, setSubTab] = useState<MyCoursesSubTab>('my-courses');
  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [displayName, setDisplayName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [coursePreview, setCoursePreview] = useState<{
    id: string;
    title: string;
    term: string | null;
    educatorLogin: string;
    educatorDomain: string | null;
    isEmailLinked?: boolean;
    matchingEmails?: string[];
  } | null>(null);
  const [selectedVerifiedEmail, setSelectedVerifiedEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [revokeOnUnlink, setRevokeOnUnlink] = useState(false);
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editingEnrollment, setEditingEnrollment] = useState<LearnerEnrollment | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editStudentId, setEditStudentId] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const courseCatalog = useMemo(
    () => (manifest ? buildPrebuiltCourseCatalog(manifest, prebuilts) : []),
    [manifest, prebuilts],
  );

  const joinedSet = useMemo(() => new Set(joinedPrebuiltCourseIds), [joinedPrebuiltCourseIds]);

  const progressByCourseId = useMemo(() => {
    const map: Record<string, CourseProgressSummary> = {};
    for (const course of courseCatalog) {
      map[course.id] = computeCourseProgress(course, attempts);
    }
    return map;
  }, [courseCatalog, attempts]);

  const joinedPrebuiltCourses = useMemo(
    () => courseCatalog.filter((c) => joinedSet.has(c.id)),
    [courseCatalog, joinedSet],
  );

  const selectedCourse = useMemo(
    () =>
      selectedCourseId ? (courseCatalog.find((c) => c.id === selectedCourseId) ?? null) : null,
    [courseCatalog, selectedCourseId],
  );

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setSuccess(null);
    if (!inviteCode.trim()) return;
    setBusy(true);
    try {
      await onJoinCourse({
        inviteCode: inviteCode.trim().toUpperCase(),
        courseDisplayName: displayName.trim() || undefined,
        studentIdentifier: studentId.trim() || undefined,
        verifiedEmail: selectedVerifiedEmail.trim() || undefined,
      });
      setSuccess('Linked to course successfully.');
      setInviteCode('');
      setDisplayName('');
      setStudentId('');
      setSelectedVerifiedEmail('');
      setCoursePreview(null);
    } catch (err) {
      setErrorCode(err instanceof LearnerApiError ? err.code : null);
      setError(err instanceof Error ? err.message : 'Unable to join course.');
    } finally {
      setBusy(false);
    }
  };

  const emptyProgress = (courseId: string): CourseProgressSummary => ({
    courseId,
    byNodeId: {},
    attemptedCount: 0,
    totalCount: 0,
    pct: 0,
  });

  const detailView =
    selectedCourse && manifest ? (
      <PrebuiltCourseDetailView
        manifest={manifest}
        course={selectedCourse}
        isJoined={joinedSet.has(selectedCourse.id)}
        progress={progressByCourseId[selectedCourse.id] ?? emptyProgress(selectedCourse.id)}
        mode="learner"
        onBack={() => setSelectedCourseId(null)}
        onJoinCourse={(courseId) => onJoinPrebuiltCourse?.(courseId)}
        onLeaveCourse={(courseId) => onLeavePrebuiltCourse?.(courseId)}
        onStartNodeAdaptive={(course, node, options) =>
          onStartPrebuiltCourseNode?.(course, node, options)
        }
      />
    ) : undefined;

  const myCoursesContent = (
    <div className="space-y-6">
      <div className="space-y-2.5 text-center">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          My Courses
        </h2>
        <hr className="border-[var(--border-color)]" />
      </div>

      {/* Joined Pre-Built Courses */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Pre-Built Courses ({joinedPrebuiltCourses.length})
          </h3>
        </div>

        {joinedPrebuiltCourses.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 text-sm text-[var(--text-secondary)]">
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>You haven&apos;t joined any pre-built certification courses yet.</span>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {joinedPrebuiltCourses.map((course) => {
              const prog = progressByCourseId[course.id];
              const attempted = prog?.attemptedCount ?? 0;
              const total = prog?.totalCount ?? course.topicCount;
              const pct = prog?.pct ?? 0;
              return (
                <Card key={course.id} className="flex flex-col justify-between space-y-4 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">
                      {course.title}
                    </h4>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Joined
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>
                          {attempted} / {total} topics attempted
                        </span>
                        <span className="font-mono font-semibold">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1 gap-1 text-xs"
                        onClick={() => setSelectedCourseId(course.id)}
                      >
                        Open Course
                      </Button>
                      {onLeavePrebuiltCourse && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Leave ${course.title}`}
                          className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                          onClick={() => void onLeavePrebuiltCourse(course.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Linked Educator Courses */}
      {enrollments.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Educator Courses ({enrollments.length})
          </h3>
          {enrollments.map((enr) => (
            <Card key={enr.enrollmentId} className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-base font-bold text-[var(--text-primary)]">
                      {enr.courseTitle}
                    </h4>
                    {enr.term && <Badge variant="outline">{enr.term}</Badge>}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Educator: @{enr.educatorLogin}
                    {enr.educatorDomain ? ` (${enr.educatorDomain})` : ''} • Your roster label:{' '}
                    <strong>{enr.courseDisplayName || 'GitHub handle'}</strong>
                    {enr.studentIdentifier ? ` (${enr.studentIdentifier})` : ''}
                    {enr.verifiedEmail ? (
                      <>
                        {' '}• Verified email: <strong className="font-mono">{enr.verifiedEmail}</strong>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingEnrollment(enr);
                      setEditDisplayName(enr.courseDisplayName ?? '');
                      setEditStudentId(enr.studentIdentifier ?? '');
                    }}
                  >
                    Edit Name/ID
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRevokeOnUnlink(false);
                      setConfirmUnlinkId(
                        confirmUnlinkId === enr.enrollmentId ? null : enr.enrollmentId,
                      );
                    }}
                    className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                    aria-label={`Unlink ${enr.courseTitle}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              {confirmUnlinkId === enr.enrollmentId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs dark:border-rose-900/60 dark:bg-rose-950/30">
                  <label className="flex items-center gap-2 text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={revokeOnUnlink}
                      onChange={(e) => setRevokeOnUnlink(e.target.checked)}
                      className="rounded border-[var(--border-color)]"
                    />
                    Also revoke manually shared practice attempts
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setConfirmUnlinkId(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-rose-300 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300"
                      onClick={() => {
                        const revoke = revokeOnUnlink;
                        setConfirmUnlinkId(null);
                        void onUnlinkCourse(enr.enrollmentId, revoke);
                      }}
                    >
                      Confirm Unlink
                    </Button>
                  </div>
                </div>
              )}

              {/* Assigned Quizzes */}
              {enr.assignments.length > 0 && (
                <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                    <ClipboardCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    Assigned Quizzes ({enr.assignments.length})
                  </div>
                  <div className="space-y-2">
                    {enr.assignments.map((asg) => {
                      const asgAttempts = attempts.filter((a) => a.assignmentId === asg.id);
                      const completedAttempts = asgAttempts.filter((a) => a.status === 'completed');
                      const inProgressAttempt = asgAttempts.find((a) => a.status === 'in_progress');
                      const latestCompleted = completedAttempts[0];
                      const maxAttempts = asg.maxAttempts;
                      const limitReached =
                        typeof maxAttempts === 'number' &&
                        maxAttempts > 0 &&
                        completedAttempts.length >= maxAttempts;
                      const dueMs = asg.dueAt ? Date.parse(asg.dueAt) : NaN;
                      const isPastDue = Number.isFinite(dueMs) && Date.now() > dueMs;
                      const qIds = Array.isArray(asg.payload?.questionIds)
                        ? asg.payload.questionIds.filter((x): x is string => typeof x === 'string')
                        : [];
                      const questionCountLabel = asg.payload?.structure
                        ? formatQuizQuestionCount({
                            questionIds: qIds,
                            structure: asg.payload.structure as QuizStructure,
                          })
                        : qIds.length > 0
                          ? `${qIds.length} Qs`
                          : '';

                      return (
                        <div
                          key={asg.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {asg.title}
                              </span>
                              <Badge variant="outline" className="text-[10px]">
                                {asg.mode === 'exam' ? 'Exam' : 'Tutor'}
                              </Badge>
                              {isPastDue && (
                                <Badge variant="outline" className="border-rose-300 text-[10px] text-rose-700 dark:border-rose-800 dark:text-rose-300">
                                  Past Due
                                </Badge>
                              )}
                            </div>
                            {asg.description && (
                              <p className="text-[11px] text-[var(--text-secondary)]">{asg.description}</p>
                            )}
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              {questionCountLabel ? `${questionCountLabel} • ` : ''}
                              {asg.timeLimitSeconds ? `${Math.round(asg.timeLimitSeconds / 60)} min • ` : ''}
                              {asg.dueAt ? `Due ${new Date(asg.dueAt).toLocaleString()} • ` : ''}
                              Attempts: {completedAttempts.length}
                              {maxAttempts ? ` / ${maxAttempts}` : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {inProgressAttempt && onResumeAttempt && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => onResumeAttempt(inProgressAttempt)}
                                className="h-7 gap-1 text-xs"
                              >
                                <Play className="h-3 w-3" /> Resume
                              </Button>
                            )}
                            {!inProgressAttempt && !limitReached && !isPastDue && onStartAssignment && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => onStartAssignment(enr, asg)}
                                className="h-7 gap-1 text-xs"
                              >
                                {completedAttempts.length > 0 ? (
                                  <>
                                    <RotateCcw className="h-3 w-3" /> Retake
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3" /> Start Assignment
                                  </>
                                )}
                              </Button>
                            )}
                            {latestCompleted && onReviewAttempt && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onReviewAttempt(latestCompleted)}
                                className="h-7 text-xs"
                              >
                                Review Submission
                                {latestCompleted.scorePct !== null
                                  ? ` (${Math.round(latestCompleted.scorePct)}%)`
                                  : ''}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {enr.sharedAttempts.length > 0 && (
                <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
                  <div className="text-xs font-semibold text-[var(--text-secondary)]">
                    Shared Attempts ({enr.sharedAttempts.length})
                  </div>
                  <div className="space-y-1.5">
                    {enr.sharedAttempts.map((s) => (
                      <div
                        key={s.shareId}
                        className="flex items-center justify-between rounded-lg bg-[var(--bg-primary)] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-[var(--text-primary)]">{s.title}</span>{' '}
                          <span className="text-[var(--text-secondary)]">
                            • {s.scorePct !== null ? `${Math.round(s.scorePct)}%` : 'In progress'} ({s.shareSource})
                          </span>
                        </div>
                        {s.shareSource === 'manual' && (
                          <button
                            type="button"
                            onClick={() => onUnshareAttempt(s.shareId)}
                            className="inline-flex items-center gap-1 text-rose-600 hover:underline dark:text-rose-400"
                          >
                            <X className="h-3 w-3" /> Unshare
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <hr className="border-[var(--border-color)]" />

      {/* Join a Course (Invite Code) */}
      {isSignedIn && canJoinEducatorCourses ? (
        <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 sm:p-5">
          <form onSubmit={handleJoin} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Link2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Join a Course
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="flex gap-2">
                <Input
                  value={inviteCode}
                  onChange={(e) => {
                    setInviteCode(e.target.value);
                    if (coursePreview) {
                      setCoursePreview(null);
                      setSelectedVerifiedEmail('');
                    }
                  }}
                  placeholder="Invite code (e.g., HEM-401-X9K2)"
                  required
                />
                {onPreviewCourse && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={previewBusy || !inviteCode.trim()}
                    onClick={async () => {
                      setError(null);
                      setErrorCode(null);
                      setPreviewBusy(true);
                      try {
                        const info = await onPreviewCourse(inviteCode.trim().toUpperCase());
                        setCoursePreview(info);
                        setSelectedVerifiedEmail(info.matchingEmails?.[0] ?? '');
                      } catch (err) {
                        setCoursePreview(null);
                        setSelectedVerifiedEmail('');
                        setErrorCode(err instanceof LearnerApiError ? err.code : null);
                        setError(err instanceof Error ? err.message : 'Unable to verify invite code.');
                      } finally {
                        setPreviewBusy(false);
                      }
                    }}
                  >
                    {previewBusy ? 'Checking...' : 'Verify'}
                  </Button>
                )}
              </div>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display name for this course (optional)"
              />
              <Input
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="Student ID for gradebook (optional)"
              />
            </div>
            {coursePreview && (
              <div className="space-y-2 rounded-lg border border-emerald-300/80 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-200">
                <div>
                  <div className="font-semibold">
                    {coursePreview.title}
                    {coursePreview.term ? ` (${coursePreview.term})` : ''}
                  </div>
                  <div className="text-[11px] opacity-90">
                    Educator: @{coursePreview.educatorLogin}
                    {coursePreview.educatorDomain ? ` • Verified domain: ${coursePreview.educatorDomain}` : ''}
                  </div>
                </div>
                {coursePreview.matchingEmails && coursePreview.matchingEmails.length === 1 && (
                  <div className="text-[11px]">
                    Verified email to associate: <strong className="font-mono">{coursePreview.matchingEmails[0]}</strong>
                    {coursePreview.isEmailLinked ? ' (linked invite)' : ''}
                  </div>
                )}
                {coursePreview.matchingEmails &&
                  coursePreview.matchingEmails.length >= 2 &&
                  !coursePreview.isEmailLinked && (
                    <label className="block space-y-1 text-[11px]">
                      <span className="font-medium">Choose verified email to associate:</span>
                      <select
                        value={selectedVerifiedEmail || coursePreview.matchingEmails[0]}
                        onChange={(e) => setSelectedVerifiedEmail(e.target.value)}
                        className="block w-full max-w-sm rounded-md border border-emerald-400/70 bg-white px-2 py-1 text-xs text-slate-900 dark:border-emerald-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {coursePreview.matchingEmails.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
              </div>
            )}
            <p className="text-[11px] text-[var(--text-secondary)]">
              Privacy note: Enter only the course alias or student identifier requested by your educator. Never enter sensitive government IDs (e.g., SSNs).
            </p>
            {error && (
              <div className="space-y-1 text-xs text-rose-600 dark:text-rose-400">
                <p>{error}</p>
                {errorCode && EMAIL_VERIFICATION_ERROR_CODES.has(errorCode) && (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <a
                      href={GITHUB_EMAIL_SETTINGS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline font-medium hover:opacity-80"
                    >
                      Add and verify your institutional email in GitHub Settings
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={GITHUB_EMAIL_DOCS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline font-medium hover:opacity-80"
                    >
                      GitHub email verification guide
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </p>
                )}
              </div>
            )}
            {success && <p className="text-xs text-emerald-600 dark:text-emerald-400">{success}</p>}
            <Button type="submit" disabled={busy || !inviteCode.trim()}>
              {busy ? 'Linking...' : 'Join Course'}
            </Button>
          </form>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Join a Course with an Invite Code
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {isSignedIn
                  ? 'Joining an educator-managed course requires a verified institutional email (.edu or allowlisted domain) on GitHub. After verifying your email in GitHub Settings, refresh the page or sign out and sign back in.'
                  : 'Sign in with GitHub using a verified institutional email to join an educator\u2019s course, receive assigned quizzes, and share attempts.'}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
                <a
                  href={GITHUB_EMAIL_DOCS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Learn how to add and verify an email on GitHub
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={GITHUB_EMAIL_SETTINGS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Open GitHub Email Settings
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
          {!isSignedIn && (
            <Button size="sm" onClick={onGitHubLogin}>
              Sign in with GitHub
            </Button>
          )}
        </div>
      )}

      {isSignedIn && onDeleteAccount && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200/80 p-4 dark:border-rose-900/60">
          <div className="text-xs text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">Cloud Sync Data &amp; Privacy</div>
            <div>Permanently erase your synced attempts, enrollments, and profile from the Learner API database.</div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
            onClick={() => setDeleteAccountModalOpen(true)}
          >
            Delete Cloud Sync Account
          </Button>
        </div>
      )}
    </div>
  );

  const prebuiltsContent = (
    <PrebuiltCoursesCatalog
      courses={courseCatalog}
      joinedCourseIds={joinedSet}
      progressByCourseId={progressByCourseId}
      onSelectCourse={(course) => setSelectedCourseId(course.id)}
    />
  );

  return (
    <>
      <CoursesHubLayout
        activeTab={subTab}
        onSelectTab={(next) => {
          setSubTab(next);
          setSelectedCourseId(null);
        }}
        ariaLabel="Courses View Switcher"
        variant="learner"
        hasBottomBanner={hasBottomBanner}
        detailView={detailView}
        myCoursesContent={myCoursesContent}
        prebuiltsContent={prebuiltsContent}
      />

      {/* Edit Course Roster Identity Modal */}
      <ModalDialog
        open={Boolean(editingEnrollment)}
        onClose={() => {
          if (!savingIdentity) setEditingEnrollment(null);
        }}
        ariaLabelledBy="edit-identity-modal-title"
        panelClassName="max-w-md p-6"
      >
        {editingEnrollment && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingIdentity(true);
              try {
                await onUpdateIdentity(editingEnrollment.enrollmentId, {
                  courseDisplayName: editDisplayName.trim() || null,
                  studentIdentifier: editStudentId.trim() || null,
                });
                setEditingEnrollment(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to update course identity.');
              } finally {
                setSavingIdentity(false);
              }
            }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="edit-identity-modal-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                Edit Roster Name / Student ID
              </h3>
              <button
                type="button"
                disabled={savingIdentity}
                onClick={() => setEditingEnrollment(null)}
                aria-label="Close modal"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Update how you appear on the roster for <strong>{editingEnrollment.courseTitle}</strong>.
            </p>
            <div className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="edit-course-display-name"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Display name for this course
                </label>
                <Input
                  id="edit-course-display-name"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  placeholder="Display name"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="edit-course-student-id"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Student ID for gradebook (optional)
                </label>
                <Input
                  id="edit-course-student-id"
                  value={editStudentId}
                  onChange={(e) => setEditStudentId(e.target.value)}
                  placeholder="Student ID"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingIdentity}
                onClick={() => setEditingEnrollment(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingIdentity}>
                {savingIdentity ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Delete Cloud Sync Account Confirmation Modal */}
      <ModalDialog
        open={deleteAccountModalOpen}
        onClose={() => {
          if (!deletingAccount) setDeleteAccountModalOpen(false);
        }}
        ariaLabelledBy="delete-cloud-account-modal-title"
        panelClassName="max-w-md space-y-4 p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <h3
            id="delete-cloud-account-modal-title"
            className="text-base font-bold text-[var(--text-primary)]"
          >
            Delete Cloud Sync Account?
          </h3>
          <button
            type="button"
            disabled={deletingAccount}
            onClick={() => setDeleteAccountModalOpen(false)}
            aria-label="Close modal"
            className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Permanently delete your cloud sync account, enrollments, and synced attempts from the
          Learner API database? This cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={deletingAccount}
            onClick={() => setDeleteAccountModalOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={deletingAccount}
            className="border-rose-300 bg-rose-600 text-white hover:bg-rose-700 dark:border-rose-800"
            onClick={async () => {
              if (!onDeleteAccount) return;
              setDeletingAccount(true);
              try {
                await onDeleteAccount();
                setDeleteAccountModalOpen(false);
              } finally {
                setDeletingAccount(false);
              }
            }}
          >
            {deletingAccount ? 'Deleting...' : 'Confirm Delete Account'}
          </Button>
        </div>
      </ModalDialog>
    </>
  );
}

import React, { useState } from 'react';
import { ClipboardCheck, GraduationCap, Link2, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { formatQuizQuestionCount, type QuizStructure } from '@/lib/quizStructure';
import type { LearnerAttemptRecord } from '@/lib/db';
import { LearnerApiError, type LearnerEnrollment, type RemoteAssignment } from '@/lib/learnerApi';

const EMAIL_VERIFICATION_ERROR_CODES = new Set([
  'institutional_email_required',
  'domain_email_mismatch',
  'invite_email_mismatch',
]);

export interface MyEducatorsViewProps {
  isSignedIn: boolean;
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
}

export function MyEducatorsView({
  isSignedIn,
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
}: MyEducatorsViewProps): React.ReactElement {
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

  if (!isSignedIn) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 p-8 text-center">
        <GraduationCap className="mx-auto h-10 w-10 text-indigo-600 dark:text-indigo-400" />
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Link with Your Educators</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Sign in with GitHub to join an educator&apos;s course with an invite code, receive assigned quizzes, and selectively share your practice attempts.
        </p>
        <Button onClick={onGitHubLogin}>Sign in with GitHub</Button>
      </Card>
    );
  }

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          My Educators &amp; Courses
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Join one or more courses with an invite code. Your private practice history always stays hidden unless you explicitly share an attempt.
        </p>
      </div>

      {/* Join Course Form */}
      <Card className="p-6">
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
                  Instructor: @{coursePreview.educatorLogin}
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
            Privacy note: Enter only the course alias or student identifier requested by your instructor. Never enter sensitive government IDs (e.g., SSNs).
          </p>
          {error && (
            <div className="space-y-1 text-xs text-rose-600 dark:text-rose-400">
              <p>{error}</p>
              {errorCode && EMAIL_VERIFICATION_ERROR_CODES.has(errorCode) && (
                <p>
                  <a
                    href="https://github.com/settings/emails"
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-medium hover:opacity-80"
                  >
                    Add and verify your institutional email in GitHub Settings →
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
      </Card>

      {/* Linked Courses */}
      <div className="space-y-4">
        {enrollments.length === 0 ? (
          <Card className="p-6 text-sm text-[var(--text-secondary)]">
            You aren&apos;t linked to any educator courses yet.
          </Card>
        ) : (
          enrollments.map((enr) => (
            <Card key={enr.enrollmentId} className="space-y-4 p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      {enr.courseTitle}
                    </h2>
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
                      const nextName = window.prompt(
                        'Display name for this course:',
                        enr.courseDisplayName ?? '',
                      );
                      if (nextName === null) return;
                      const nextId = window.prompt(
                        'Student ID for gradebook (optional):',
                        enr.studentIdentifier ?? '',
                      );
                      if (nextId === null) return;
                      void onUpdateIdentity(enr.enrollmentId, {
                        courseDisplayName: nextName.trim() || null,
                        studentIdentifier: nextId.trim() || null,
                      });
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
          ))
        )}
      </div>

      {onDeleteAccount && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-rose-200/80 p-4 dark:border-rose-900/60">
          <div className="text-xs text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">Cloud Sync Data &amp; Privacy</div>
            <div>Permanently erase your synced attempts, enrollments, and profile from the Learner API database.</div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
            onClick={() => {
              if (
                window.confirm(
                  'Permanently delete your cloud sync account, enrollments, and synced attempts? This cannot be undone.',
                )
              ) {
                void onDeleteAccount();
              }
            }}
          >
            Delete Cloud Sync Account
          </Button>
        </Card>
      )}
    </div>
  );
}

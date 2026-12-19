import React, { useState } from 'react';
import { GraduationCap, Link2, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { LearnerEnrollment } from '@/lib/learnerApi';

export interface MyEducatorsViewProps {
  isSignedIn: boolean;
  enrollments: LearnerEnrollment[];
  initialInviteCode?: string;
  onGitHubLogin: () => void;
  onJoinCourse: (input: {
    inviteCode: string;
    courseDisplayName?: string;
    studentIdentifier?: string;
  }) => Promise<void>;
  onUpdateIdentity: (
    enrollmentId: string,
    input: { courseDisplayName?: string | null; studentIdentifier?: string | null },
  ) => Promise<void>;
  onUnlinkCourse: (enrollmentId: string, revokeShares: boolean) => Promise<void>;
  onUnshareAttempt: (shareId: string) => Promise<void>;
}

export function MyEducatorsView({
  isSignedIn,
  enrollments,
  initialInviteCode = '',
  onGitHubLogin,
  onJoinCourse,
  onUpdateIdentity,
  onUnlinkCourse,
  onUnshareAttempt,
}: MyEducatorsViewProps): React.ReactElement {
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [displayName, setDisplayName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    setSuccess(null);
    if (!inviteCode.trim()) return;
    setBusy(true);
    try {
      await onJoinCourse({
        inviteCode: inviteCode.trim().toUpperCase(),
        courseDisplayName: displayName.trim() || undefined,
        studentIdentifier: studentId.trim() || undefined,
      });
      setSuccess('Linked to course successfully.');
      setInviteCode('');
      setDisplayName('');
      setStudentId('');
    } catch (err) {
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
            <Input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="Invite code (e.g., HEM-401-X9K2)"
              required
            />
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
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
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
                    Educator: @{enr.educatorLogin} • Your roster label:{' '}
                    <strong>{enr.courseDisplayName || 'GitHub handle'}</strong>
                    {enr.studentIdentifier ? ` (${enr.studentIdentifier})` : ''}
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
                    onClick={() => onUnlinkCourse(enr.enrollmentId, false)}
                    className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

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
    </div>
  );
}

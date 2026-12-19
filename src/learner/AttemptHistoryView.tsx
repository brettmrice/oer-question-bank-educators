import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Lock,
  RotateCcw,
  Share2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { LearnerAttemptRecord } from '@/lib/db';
import type { LearnerEnrollment } from '@/lib/learnerApi';
import { cn, formatDisciplineName } from '@/lib/utils';

export interface AttemptHistoryViewProps {
  attempts: LearnerAttemptRecord[];
  enrollments: LearnerEnrollment[];
  isSignedIn: boolean;
  onShareAttempts: (attemptIds: string[], courseIds: string[]) => Promise<void>;
  onUnshareAttempt: (shareId: string) => Promise<void>;
  onRetakeAttempt: (attempt: LearnerAttemptRecord, missedOnly: boolean) => void;
}

type HistoryFilter = 'all' | 'private' | 'shared' | 'assigned' | 'adaptive' | 'prebuilt' | 'custom';

export function AttemptHistoryView({
  attempts,
  enrollments,
  isSignedIn,
  onShareAttempts,
  onUnshareAttempt,
  onRetakeAttempt,
}: AttemptHistoryViewProps): React.ReactElement {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [targetCourseIds, setTargetCourseIds] = useState<string[]>([]);
  const [reviewAttempt, setReviewAttempt] = useState<LearnerAttemptRecord | null>(null);
  const [sharing, setSharing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attempts.filter((a) => {
      const isShared = Boolean(a.assignmentId || (a.shares && a.shares.length > 0));
      if (filter === 'private' && isShared) return false;
      if (filter === 'shared' && !isShared) return false;
      if (filter === 'assigned' && a.sourceType !== 'assigned') return false;
      if (filter === 'adaptive' && a.sourceType !== 'adaptive') return false;
      if (filter === 'prebuilt' && a.sourceType !== 'prebuilt') return false;
      if (filter === 'custom' && a.sourceType !== 'custom') return false;
      if (q && !a.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [attempts, filter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmShare = async () => {
    if (selectedIds.length === 0 || targetCourseIds.length === 0) return;
    setSharing(true);
    try {
      await onShareAttempts(selectedIds, targetCourseIds);
      setShareModalOpen(false);
      setSelectedIds([]);
      setTargetCourseIds([]);
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Attempt History
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Every private and shared assessment attempt you&apos;ve taken. Select attempts to share with linked educators.
          </p>
        </div>

        {isSignedIn && enrollments.length > 0 && selectedIds.length > 0 && (
          <Button onClick={() => setShareModalOpen(true)} className="gap-1.5">
            <Share2 className="h-4 w-4" />
            Share {selectedIds.length} Selected
          </Button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'private', 'shared', 'assigned', 'prebuilt', 'custom', 'adaptive'] as HistoryFilter[]).map(
            (f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  'rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition-colors',
                  filter === f
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {f}
              </button>
            ),
          )}
        </div>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search attempts..."
          className="h-8 w-56 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          No attempts match this filter yet.
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((a) => {
            const shares = a.shares ?? [];
            const isShared = Boolean(a.assignmentId || shares.length > 0);
            const missedCount = a.items.filter((i) => i.isCorrect === false).length;

            return (
              <Card key={a.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex items-start gap-3">
                  {isSignedIn && enrollments.length > 0 && a.status === 'completed' && (
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(a.id)}
                      onChange={() => toggleSelect(a.id)}
                      className="mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  )}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {a.title}
                      </span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {a.sourceType}
                      </Badge>
                      <Badge variant="accent" className="text-[10px] capitalize">
                        {a.mode}
                      </Badge>
                      {isShared ? (
                        <Badge className="gap-1 bg-indigo-600 text-[10px] text-white">
                          <Unlock className="h-2.5 w-2.5" />
                          Shared
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="gap-1 text-[10px]">
                          <Lock className="h-2.5 w-2.5" />
                          Private
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {new Date(a.completedAt ?? a.updatedAt).toLocaleString()} •{' '}
                      {a.correctCount}/{a.totalQuestions} correct
                      {a.adaptiveScore ? ` • Scaled: ${Math.round(a.adaptiveScore)}` : ''}
                    </div>
                    {shares.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {shares.map((s) => (
                          <span
                            key={s.shareId}
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200"
                          >
                            {s.courseTitle}
                            {s.shareSource === 'manual' && (
                              <button
                                type="button"
                                title="Unshare from this course"
                                onClick={() => onUnshareAttempt(s.shareId)}
                                className="ml-0.5 hover:text-rose-600"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="mr-2 text-right">
                    <div className="text-lg font-bold text-[var(--text-primary)]">
                      {a.scorePct !== null ? `${Math.round(a.scorePct)}%` : '—'}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setReviewAttempt(a)}
                    className="gap-1"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Review
                  </Button>
                  {a.kind === 'fixed' && !a.assignmentId && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onRetakeAttempt(a, false)}
                      className="gap-1"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retake
                    </Button>
                  )}
                  {a.kind === 'fixed' && !a.assignmentId && missedCount > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRetakeAttempt(a, true)}
                      className="text-xs text-rose-600 dark:text-rose-400"
                    >
                      Missed ({missedCount})
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Share Modal */}
      {shareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <Card className="w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Share {selectedIds.length} Attempt(s)
              </h3>
              <button type="button" onClick={() => setShareModalOpen(false)}>
                <X className="h-4 w-4 text-[var(--text-secondary)]" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Choose which linked educator course(s) should receive these attempts. You can revoke manual shares anytime.
            </p>
            <div className="space-y-2">
              {enrollments.map((enr) => (
                <label
                  key={enr.courseId}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--border-color)] p-3 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={targetCourseIds.includes(enr.courseId)}
                    onChange={() =>
                      setTargetCourseIds((prev) =>
                        prev.includes(enr.courseId)
                          ? prev.filter((x) => x !== enr.courseId)
                          : [...prev, enr.courseId],
                      )
                    }
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">{enr.courseTitle}</div>
                    <div className="text-xs text-[var(--text-secondary)]">@{enr.educatorLogin}</div>
                  </div>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShareModalOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={sharing || targetCourseIds.length === 0}
                onClick={handleConfirmShare}
              >
                {sharing ? 'Sharing...' : 'Share Selected'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Attempt Review Modal */}
      {reviewAttempt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <Card className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] p-4">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {reviewAttempt.title}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {reviewAttempt.correctCount} / {reviewAttempt.totalQuestions} correct (
                  {Math.round(reviewAttempt.scorePct ?? 0)}%)
                </p>
              </div>
              <button type="button" onClick={() => setReviewAttempt(null)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>
            <div className="space-y-2 overflow-y-auto p-4">
              {reviewAttempt.feedbackPolicy === 'score_only' ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                  Your educator set this assignment to score-only feedback. Question-level answers are hidden.
                </div>
              ) : (
                reviewAttempt.items.map((item) => (
                  <div
                    key={`${item.questionId}-${item.index}`}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      {item.isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600" />
                      )}
                      <span className="font-semibold">Q{item.index + 1}</span>
                      <span className="text-[var(--text-secondary)]">
                        {formatDisciplineName(item.disciplineCode)} • {item.topicCode}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                      Picked: {item.selectedOption ?? '—'} | Key: {item.correctOption} |{' '}
                      {Math.round((item.timeSpentMs ?? 0) / 1000)}s
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

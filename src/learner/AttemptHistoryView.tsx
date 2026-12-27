import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Eye,
  Link2Off,
  Play,
  RotateCcw,
  Share2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Button, ModalDialog } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import type { LearnerAttemptRecord } from '@/lib/db';
import type { LearnerEnrollment } from '@/lib/learnerApi';
import { canRevealAttemptFeedback } from '@/lib/learnerAttemptStore';
import { cn, formatDisciplineName } from '@/lib/utils';

export interface AttemptHistoryViewProps {
  attempts: LearnerAttemptRecord[];
  enrollments: LearnerEnrollment[];
  isSignedIn: boolean;
  hideLoginBanner?: boolean;
  hasBottomBanner?: boolean;
  githubAuthBusy?: boolean;
  onOpenSignIn?: () => void;
  onShareAttempts: (attemptIds: string[], courseIds: string[]) => Promise<void>;
  onUnshareAttempt: (shareId: string) => Promise<void>;
  onRetakeAttempt: (attempt: LearnerAttemptRecord, missedOnly: boolean) => void;
  onReviewAttempt?: (attempt: LearnerAttemptRecord) => void;
  onResumeAttempt?: (attempt: LearnerAttemptRecord) => void;
  onDiscardAttempt?: (attempt: LearnerAttemptRecord) => Promise<void> | void;
  onArchiveAttempt?: (attempt: LearnerAttemptRecord, archived: boolean) => Promise<void> | void;
}

type HistoryTab = 'in_progress' | 'complete' | 'archived' | 'shared';

const HISTORY_PAGE_SIZE = 100;

const ACTION_ICON_BTN =
  'inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-[var(--text-secondary)] transition-colors hover:border-[var(--border-color)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-600 cursor-pointer';

export function formatRelativeTimeCompact(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, (nowMs - ts) / 1000);
  if (diffSec < 60) return '<1m';
  const diffMin = diffSec / 60;
  if (diffMin < 60) return `${Math.floor(diffMin)}m`;
  const diffHr = diffMin / 60;
  if (diffHr < 24) return `${Math.floor(diffHr)}h`;
  const diffDay = diffHr / 24;
  if (diffDay < 7) return `${Math.floor(diffDay)}d`;
  if (diffDay < 30) return `${Math.floor(diffDay / 7)}w`;
  if (diffDay < 365) return `${Math.floor(diffDay / 30)}mo`;
  return `${Math.floor(diffDay / 365)}y`;
}

export function AttemptHistoryView({
  attempts,
  enrollments,
  isSignedIn,
  hideLoginBanner = false,
  hasBottomBanner,
  githubAuthBusy = false,
  onOpenSignIn,
  onShareAttempts,
  onUnshareAttempt,
  onRetakeAttempt,
  onReviewAttempt,
  onResumeAttempt,
  onDiscardAttempt,
  onArchiveAttempt,
}: AttemptHistoryViewProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<HistoryTab>(() =>
    attempts.some((a) => a.status === 'in_progress') ? 'in_progress' : 'complete',
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [shareAttempt, setShareAttempt] = useState<LearnerAttemptRecord | null>(null);
  const [targetCourseIds, setTargetCourseIds] = useState<string[]>([]);
  const [reviewAttempt, setReviewAttempt] = useState<LearnerAttemptRecord | null>(null);
  const [sharing, setSharing] = useState(false);
  const [pageByTab, setPageByTab] = useState<Record<HistoryTab, number>>({
    in_progress: 0,
    complete: 0,
    archived: 0,
    shared: 0,
  });

  const canShare = isSignedIn && enrollments.length > 0;

  const inProgressAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'in_progress'),
    [attempts],
  );
  const completeAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'completed' && !a.archivedAt),
    [attempts],
  );
  const archivedAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'completed' && Boolean(a.archivedAt)),
    [attempts],
  );
  const sharedAttempts = useMemo(
    () => attempts.filter((a) => Boolean(a.assignmentId || (a.shares && a.shares.length > 0))),
    [attempts],
  );

  const visibleTabs = useMemo(() => {
    const tabs: Array<{ id: HistoryTab; label: string }> = [
      { id: 'in_progress', label: 'In-Progress' },
      { id: 'complete', label: 'Complete' },
    ];
    if (archivedAttempts.length > 0) {
      tabs.push({ id: 'archived', label: 'Archived' });
    }
    if (canShare) {
      tabs.push({ id: 'shared', label: 'Shared' });
    }
    return tabs;
  }, [archivedAttempts.length, canShare]);

  useEffect(() => {
    if (activeTab === 'archived' && archivedAttempts.length === 0) {
      setActiveTab('complete');
    } else if (activeTab === 'shared' && !canShare) {
      setActiveTab('complete');
    }
  }, [activeTab, archivedAttempts.length, canShare]);

  const tabSignature = visibleTabs.map((t) => t.id).join(',');
  const tabSlider = useSlidingIndicator(activeTab, [tabSignature]);
  const activeTabIndex = Math.max(
    0,
    visibleTabs.findIndex((t) => t.id === activeTab),
  );

  const getRowsForTab = (tab: HistoryTab): LearnerAttemptRecord[] => {
    switch (tab) {
      case 'in_progress':
        return inProgressAttempts;
      case 'complete':
        return completeAttempts;
      case 'archived':
        return archivedAttempts;
      case 'shared':
        return sharedAttempts;
    }
  };

  const handleSelectTab = (tab: HistoryTab) => {
    setActiveTab(tab);
    setConfirmDeleteId(null);
  };

  const handleOpenShare = (attempt: LearnerAttemptRecord) => {
    setShareAttempt(attempt);
    setTargetCourseIds([]);
  };

  const handleConfirmShare = async () => {
    if (!shareAttempt || targetCourseIds.length === 0) return;
    setSharing(true);
    try {
      await onShareAttempts([shareAttempt.id], targetCourseIds);
      setShareAttempt(null);
      setTargetCourseIds([]);
    } finally {
      setSharing(false);
    }
  };

  const handleConfirmDelete = async (attempt: LearnerAttemptRecord) => {
    if (!onDiscardAttempt) return;
    await onDiscardAttempt(attempt);
    setConfirmDeleteId((prev) => (prev === attempt.id ? null : prev));
  };

  const handleUnshareManual = async (attempt: LearnerAttemptRecord) => {
    const manualShares = (attempt.shares ?? []).filter((s) => s.shareSource === 'manual');
    for (const share of manualShares) {
      await onUnshareAttempt(share.shareId);
    }
  };

  const handleTriggerReview = (attempt: LearnerAttemptRecord) => {
    if (onReviewAttempt) {
      onReviewAttempt(attempt);
    } else {
      setReviewAttempt(attempt);
    }
  };

  const handleRowClick = (attempt: LearnerAttemptRecord, tab: HistoryTab) => {
    if (confirmDeleteId === attempt.id) return;
    if (tab === 'in_progress') {
      onResumeAttempt?.(attempt);
    } else {
      handleTriggerReview(attempt);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center">
      {/* Pinned top segmented pill switcher matching AssessmentsHubView */}
      <div className="sticky top-[61px] z-20 flex w-full justify-center py-2.5">
        <div
          ref={tabSlider.containerRef}
          role="tablist"
          aria-label="History View"
          data-tour-id="learner-history-tabs"
          className="relative inline-flex items-center gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface-blur)] p-1 shadow-xs backdrop-blur-md"
        >
          <SlidingPillIndicator
            style={tabSlider.indicatorStyle}
            animated={tabSlider.isAnimated}
            className="rounded-xl bg-[var(--cream-icon-surface)] shadow-xs"
          />
          {visibleTabs.map(({ id, label }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                ref={tabSlider.setItemRef(id)}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectTab(id)}
                className={cn(
                  'relative z-10 rounded-xl px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
                  isActive
                    ? cn(
                        'text-[var(--cream-text)]',
                        !tabSlider.hasIndicator && 'bg-[var(--cream-icon-surface)] shadow-xs',
                      )
                    : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Viewport-fitted centered card matching AssessmentsHubView */}
      <div
        className={cn(
          'relative mt-1 flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-sm',
          (hasBottomBanner ?? (!isSignedIn && !hideLoginBanner))
            ? 'h-[calc(100dvh-16.5rem)] min-h-[480px]'
            : 'h-[calc(100dvh-13.5rem)] min-h-[520px]',
        )}
      >
        <div
          className="flex h-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${visibleTabs.length * 100}%`,
            transform: `translateX(-${(activeTabIndex * 100) / visibleTabs.length}%)`,
          }}
        >
          {visibleTabs.map(({ id: tabId }) => {
            const tabRows = getRowsForTab(tabId);
            const totalPages = Math.max(1, Math.ceil(tabRows.length / HISTORY_PAGE_SIZE));
            const currentPage = Math.min(pageByTab[tabId] ?? 0, totalPages - 1);
            const pagedRows =
              tabRows.length > HISTORY_PAGE_SIZE
                ? tabRows.slice(
                    currentPage * HISTORY_PAGE_SIZE,
                    (currentPage + 1) * HISTORY_PAGE_SIZE,
                  )
                : tabRows;
            const isTabActive = activeTab === tabId;
            const dateColumnLabel =
              tabId === 'in_progress'
                ? 'Accessed'
                : tabId === 'shared'
                  ? 'Shared'
                  : 'Completed';
            const thirdColumnLabel = tabId === 'in_progress' ? 'Progress' : 'Score';
            const emptyMessage =
              tabId === 'in_progress'
                ? 'No in-progress assessments.'
                : tabId === 'complete'
                  ? 'No completed assessments yet.'
                  : tabId === 'archived'
                    ? 'No archived assessments.'
                    : 'No shared assessments yet.';
            const actionsColWidth = tabId === 'complete' ? 'w-36' : 'w-28';

            return (
              <div
                key={tabId}
                data-testid={`history-panel-${tabId}`}
                aria-hidden={!isTabActive}
                inert={!isTabActive}
                style={{ width: `${100 / visibleTabs.length}%` }}
                className={cn(
                  'flex h-full shrink-0 flex-col px-6 py-4 sm:px-8',
                  !isTabActive && 'pointer-events-none',
                )}
              >
                <div className="flex min-h-0 flex-1 flex-col">
                  {tabRows.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-secondary)]">
                      {emptyMessage}
                    </div>
                  ) : (
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <table className="w-full table-fixed border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            <th scope="col" className="w-20 pb-1.5 pr-2 text-left font-semibold">
                              {dateColumnLabel}
                            </th>
                            <th scope="col" className="pb-1.5 px-2 text-left font-semibold">
                              Assessment
                            </th>
                            <th scope="col" className="w-20 pb-1.5 px-2 text-right font-semibold">
                              {thirdColumnLabel}
                            </th>
                            <th scope="col" className={cn(actionsColWidth, 'pb-1.5 pl-2 text-right font-semibold')}>
                              <span className="sr-only">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)]/60">
                          {pagedRows.map((a) => {
                            const shares = a.shares ?? [];
                            const manualShares = shares.filter((s) => s.shareSource === 'manual');
                            const answeredCount = a.items.filter((i) => i.selectedOption !== null).length;
                            const isConfirmingDelete = confirmDeleteId === a.id;

                            const timestampIso =
                              tabId === 'in_progress'
                                ? a.updatedAt
                                : tabId === 'shared'
                                  ? (shares[0]?.sharedAt ?? a.completedAt ?? a.updatedAt)
                                  : (a.completedAt ?? a.updatedAt);

                            const fullTimestamp = Number.isFinite(Date.parse(timestampIso))
                              ? new Date(timestampIso).toLocaleString()
                              : undefined;

                            const sharedCourseLabel =
                              tabId === 'shared'
                                ? a.courseTitle ||
                                  shares
                                    .map((s) => s.courseTitle)
                                    .filter(Boolean)
                                    .join(', ')
                                : '';

                            return (
                              <tr
                                key={a.id}
                                onClick={() => handleRowClick(a, tabId)}
                                className={cn(
                                  'transition-colors hover:bg-[var(--cream-surface-soft)]',
                                  !isConfirmingDelete && 'cursor-pointer',
                                )}
                              >
                                <td
                                  title={fullTimestamp}
                                  className="py-2 pr-2 text-left font-mono text-xs tabular-nums text-[var(--text-secondary)]"
                                >
                                  {formatRelativeTimeCompact(timestampIso)}
                                </td>
                                <td className="py-2 px-2 text-left">
                                  <div
                                    title={a.title}
                                    className="truncate font-medium text-[var(--text-primary)]"
                                  >
                                    {a.title}
                                  </div>
                                  {sharedCourseLabel && (
                                    <div
                                      title={sharedCourseLabel}
                                      className="truncate text-[11px] text-[var(--text-secondary)]"
                                    >
                                      {sharedCourseLabel}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={cn(
                                    'py-2 px-2 text-right font-mono text-xs tabular-nums',
                                    tabId === 'in_progress'
                                      ? 'text-[var(--text-secondary)]'
                                      : 'font-semibold text-[var(--text-primary)]',
                                  )}
                                >
                                  {tabId === 'in_progress'
                                    ? `${answeredCount}/${a.totalQuestions}`
                                    : a.scorePct !== null
                                      ? `${Math.round(a.scorePct)}%`
                                      : '—'}
                                </td>
                                <td className="py-2 pl-2 text-right">
                                  {isConfirmingDelete ? (
                                    <div
                                      className="inline-flex items-center justify-end gap-1"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        aria-label="Confirm delete"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleConfirmDelete(a);
                                        }}
                                        className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-rose-700 cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="Cancel delete"
                                        title="Cancel"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setConfirmDeleteId(null);
                                        }}
                                        className={ACTION_ICON_BTN}
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : tabId === 'in_progress' ? (
                                    <div className="inline-flex items-center justify-end gap-0.5">
                                      {onResumeAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Resume ${a.title}`}
                                          title="Resume"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onResumeAttempt(a);
                                          }}
                                          className={ACTION_ICON_BTN}
                                        >
                                          <Play className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {onDiscardAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Delete ${a.title}`}
                                          title="Delete"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setConfirmDeleteId(a.id);
                                          }}
                                          className={cn(
                                            ACTION_ICON_BTN,
                                            'hover:text-rose-600 dark:hover:text-rose-400',
                                          )}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ) : tabId === 'complete' ? (
                                    <div className="inline-flex items-center justify-end gap-0.5">
                                      <button
                                        type="button"
                                        aria-label={`Review ${a.title}`}
                                        title="Review"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleTriggerReview(a);
                                        }}
                                        className={ACTION_ICON_BTN}
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                      </button>
                                      {a.kind === 'fixed' && !a.assignmentId && (
                                        <button
                                          type="button"
                                          aria-label={`Retake ${a.title}`}
                                          title="Retake"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onRetakeAttempt(a, false);
                                          }}
                                          className={ACTION_ICON_BTN}
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {canShare && (
                                        <button
                                          type="button"
                                          aria-label={`Share ${a.title}`}
                                          title="Share"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenShare(a);
                                          }}
                                          className={ACTION_ICON_BTN}
                                        >
                                          <Share2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {onArchiveAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Archive ${a.title}`}
                                          title="Archive"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void onArchiveAttempt(a, true);
                                          }}
                                          className={ACTION_ICON_BTN}
                                        >
                                          <Archive className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {onDiscardAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Delete ${a.title}`}
                                          title="Delete"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setConfirmDeleteId(a.id);
                                          }}
                                          className={cn(
                                            ACTION_ICON_BTN,
                                            'hover:text-rose-600 dark:hover:text-rose-400',
                                          )}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ) : tabId === 'archived' ? (
                                    <div className="inline-flex items-center justify-end gap-0.5">
                                      <button
                                        type="button"
                                        aria-label={`Review ${a.title}`}
                                        title="Review"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleTriggerReview(a);
                                        }}
                                        className={ACTION_ICON_BTN}
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                      </button>
                                      {onArchiveAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Unarchive ${a.title}`}
                                          title="Unarchive"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void onArchiveAttempt(a, false);
                                          }}
                                          className={ACTION_ICON_BTN}
                                        >
                                          <ArchiveRestore className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {onDiscardAttempt && (
                                        <button
                                          type="button"
                                          aria-label={`Delete ${a.title}`}
                                          title="Delete"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setConfirmDeleteId(a.id);
                                          }}
                                          className={cn(
                                            ACTION_ICON_BTN,
                                            'hover:text-rose-600 dark:hover:text-rose-400',
                                          )}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center justify-end gap-0.5">
                                      <button
                                        type="button"
                                        aria-label={`Review ${a.title}`}
                                        title="Review"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleTriggerReview(a);
                                        }}
                                        className={ACTION_ICON_BTN}
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                      </button>
                                      {manualShares.length > 0 && (
                                        <button
                                          type="button"
                                          aria-label={`Unshare ${a.title}`}
                                          title="Unshare"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleUnshareManual(a);
                                          }}
                                          className={cn(
                                            ACTION_ICON_BTN,
                                            'hover:text-rose-600 dark:hover:text-rose-400',
                                          )}
                                        >
                                          <Link2Off className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {tabRows.length > HISTORY_PAGE_SIZE && (
                    <div className="mt-2 flex shrink-0 items-center justify-between border-t border-[var(--border-color)] pt-2 text-xs text-[var(--text-secondary)]">
                      <span>
                        Showing {currentPage * HISTORY_PAGE_SIZE + 1}–
                        {Math.min((currentPage + 1) * HISTORY_PAGE_SIZE, tabRows.length)} of{' '}
                        {tabRows.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={currentPage <= 0}
                          onClick={() =>
                            setPageByTab((prev) => ({
                              ...prev,
                              [tabId]: Math.max(0, currentPage - 1),
                            }))
                          }
                        >
                          Previous
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={currentPage >= totalPages - 1}
                          onClick={() =>
                            setPageByTab((prev) => ({
                              ...prev,
                              [tabId]: Math.min(totalPages - 1, currentPage + 1),
                            }))
                          }
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Login banner matching AssessmentsHubView */}
      {!isSignedIn && !hideLoginBanner && (
        <div className="mt-3 inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 shadow-xs dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <span>Not signed in — sign in to sync progress and track trends in Stats.</span>
          <LocalOnlyGitHubButton
            onClick={onOpenSignIn}
            githubAuthBusy={githubAuthBusy}
          />
        </div>
      )}

      {/* Share Modal */}
      <ModalDialog
        open={Boolean(shareAttempt)}
        onClose={() => setShareAttempt(null)}
        ariaLabelledBy="history-share-modal-title"
        panelClassName="max-w-md space-y-4 p-6"
      >
        {shareAttempt && (
          <>
            <div className="flex items-center justify-between">
              <h3
                id="history-share-modal-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                Share &ldquo;{shareAttempt.title}&rdquo;
              </h3>
              <button
                type="button"
                onClick={() => setShareAttempt(null)}
                aria-label="Close share modal"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Choose which linked educator course(s) should receive this attempt. You can revoke manual shares anytime.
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
              <Button variant="outline" size="sm" onClick={() => setShareAttempt(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={sharing || targetCourseIds.length === 0}
                onClick={() => void handleConfirmShare()}
              >
                {sharing ? 'Sharing...' : 'Share'}
              </Button>
            </div>
          </>
        )}
      </ModalDialog>

      {/* Attempt Review Modal */}
      <ModalDialog
        open={Boolean(reviewAttempt)}
        onClose={() => setReviewAttempt(null)}
        ariaLabelledBy="history-review-modal-title"
        panelClassName="max-h-[85vh] max-w-2xl"
      >
        {reviewAttempt && (
          <>
            <div className="flex items-center justify-between border-b border-[var(--border-color)] p-4">
              <div>
                <h3
                  id="history-review-modal-title"
                  className="text-base font-bold text-[var(--text-primary)]"
                >
                  {reviewAttempt.title}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {reviewAttempt.correctCount} / {reviewAttempt.totalQuestions} correct (
                  {Math.round(reviewAttempt.scorePct ?? 0)}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewAttempt(null)}
                aria-label="Close review modal"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 overflow-y-auto p-4">
              {!canRevealAttemptFeedback(reviewAttempt.feedbackPolicy, reviewAttempt.dueAt) ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                  {reviewAttempt.feedbackPolicy === 'score_only'
                    ? 'Your educator set this assignment to score-only feedback. Question-level answers are hidden.'
                    : `Detailed answer keys will unlock after the due date (${reviewAttempt.dueAt ? new Date(reviewAttempt.dueAt).toLocaleString() : 'TBD'}).`}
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
          </>
        )}
      </ModalDialog>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronsRight,
  ClipboardList,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { MyQuizzesClipboardIcon } from '@/components/MyQuizzesClipboardIcon';
import { PrebuiltsLayersIcon } from '@/components/PrebuiltsLayersIcon';
import { QuizActiveMorphIcon } from '@/components/QuizActiveMorphIcon';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  DuplicateQuizNameError,
  hasDuplicateQuizName,
  importWorkspaceBackupJson,
} from '@/lib/quizStore';
import {
  formatQuizQuestionCount,
  getQuizDeliveredAndPoolCounts,
} from '@/lib/quizStructure';
import {
  formatCreatedTimestamp,
  formatFullTimestamp,
  formatRelativeUpdated,
  parseTimestampMs,
} from '@/lib/quizTimestamp';
import { cn } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';
import { PrebuiltsListPanel } from './PrebuiltsListPanel';
import {
  type QuizSidebarMode,
  type QuizSidebarView,
  type QuizSortKey,
  type QuizSortState,
} from './types';
import { useTimeSortMenu } from './useTimeSortMenu';

interface QuizListViewProps {
  manifest: ManifestData | null;
  quizzes: QuizWorkspaceRecord[];
  activeQuizId: string | null;
  unsyncedCount: number;
  quizCountMetaById: Map<
    string,
    { counts: ReturnType<typeof getQuizDeliveredAndPoolCounts>; label: string }
  >;
  prebuiltCatalog: PreBuiltQuizSummary[];
  catalogLoading: boolean;
  effectiveManagedPrebuilt: PreBuiltQuizSummary | null;
  activeMode: QuizSidebarMode;
  sidebarView: QuizSidebarView;
  isViewTransitioning: boolean;
  isTransitioning: boolean;
  transitionSlid: boolean;
  showMyQuizzesPanel: boolean;
  showPrebuiltsPanel: boolean;
  trackMode: QuizSidebarMode;
  myQuizzesScrollRef: React.RefObject<HTMLDivElement | null>;
  prebuiltsScrollRef: React.RefObject<HTMLDivElement | null>;
  onModeChange: (mode: QuizSidebarMode) => void;
  clearTransitionTimers: () => void;
  onEndTransition: () => void;
  onCollapse?: () => void;
  onSelectActiveQuiz: (quizId: string | null) => void | Promise<void>;
  onCreateQuiz: (name: string) => void | Promise<void>;
  onDeleteQuiz?: (quizId: string) => void | Promise<void>;
  onRequestDeleteQuiz: (quiz: QuizWorkspaceRecord) => void;
  onOpenInlineManage: (quizId: string) => void;
  onOpenPrebuiltManage: (item: PreBuiltQuizSummary) => void;
  onNotice?: (msg: string) => void;
  onWorkspaceChanged?: () => void | Promise<void>;
}

export function QuizListView({
  manifest,
  quizzes,
  activeQuizId,
  unsyncedCount,
  quizCountMetaById,
  prebuiltCatalog,
  catalogLoading,
  effectiveManagedPrebuilt,
  activeMode,
  sidebarView,
  isViewTransitioning,
  isTransitioning,
  transitionSlid,
  showMyQuizzesPanel,
  showPrebuiltsPanel,
  trackMode,
  myQuizzesScrollRef,
  prebuiltsScrollRef,
  onModeChange,
  clearTransitionTimers,
  onEndTransition,
  onCollapse,
  onSelectActiveQuiz,
  onCreateQuiz,
  onDeleteQuiz,
  onRequestDeleteQuiz,
  onOpenInlineManage,
  onOpenPrebuiltManage,
  onNotice,
  onWorkspaceChanged,
}: QuizListViewProps): React.ReactElement {
  const importQuizFileInputRef = useRef<HTMLInputElement | null>(null);
  const newQuizInputRef = useRef<HTMLInputElement | null>(null);

  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [newQuizName, setNewQuizName] = useState('');
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [quizSort, setQuizSort] = useState<QuizSortState>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [myQuizzesHovered, setMyQuizzesHovered] = useState(false);
  const [prebuiltsHovered, setPrebuiltsHovered] = useState(false);

  const {
    timeSortMode,
    timeSortMenuOpen,
    timeSortMenuPos,
    timeSortTriggerRef,
    timeSortMenuRef,
    timeSortMenuId,
    handleTimeSortMouseEnter,
    handleTimeSortMouseLeave,
    handleTimeSortTriggerClick,
    handleSelectTimeSort,
    handleTimeSortTriggerKeyDown,
    handleTimeSortMenuKeyDown,
  } = useTimeSortMenu(activeMode, sidebarView, () => setQuizSort(null));

  const handleToggleQuizSort = (key: QuizSortKey) => {
    setQuizSort((prev) => {
      if (key === 'name') {
        if (prev?.key !== 'name') return { key: 'name', direction: 'asc' };
        if (prev.direction === 'asc') return { key: 'name', direction: 'desc' };
        return null;
      }
      if (prev?.key !== 'questionCount') return { key: 'questionCount', direction: 'desc' };
      if (prev.direction === 'desc') return { key: 'questionCount', direction: 'asc' };
      return null;
    });
  };

  const sortedQuizzes = useMemo(() => {
    if (!quizSort) {
      const field = timeSortMode === 'updated' ? 'updatedAt' : 'createdAt';
      return [...quizzes].sort((a, b) => parseTimestampMs(b[field]) - parseTimestampMs(a[field]));
    }
    const factor = quizSort.direction === 'asc' ? 1 : -1;
    return [...quizzes].sort((a, b) => {
      if (quizSort.key === 'name') {
        return (
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) * factor
        );
      }
      return (
        ((quizCountMetaById.get(a.id)?.counts.deliveredCount ??
          getQuizDeliveredAndPoolCounts(a, manifest).deliveredCount) -
          (quizCountMetaById.get(b.id)?.counts.deliveredCount ??
            getQuizDeliveredAndPoolCounts(b, manifest).deliveredCount)) *
        factor
      );
    });
  }, [quizzes, quizSort, timeSortMode, quizCountMetaById, manifest]);

  const isDuplicateNewQuizName = useMemo(
    () => hasDuplicateQuizName(quizzes, newQuizName),
    [quizzes, newQuizName],
  );
  const newQuizError = isDuplicateNewQuizName
    ? 'A quiz with this name already exists.'
    : createError;

  useEffect(() => {
    if (!creatingQuiz) return;
    newQuizInputRef.current?.focus();
  }, [creatingQuiz]);

  useEffect(() => {
    if (!showMyQuizzesPanel || quizzes.length === 0) return;
    setNowMs((prev) => {
      const now = Date.now();
      return now - prev >= 1000 ? now : prev;
    });
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, [showMyQuizzesPanel, quizzes.length]);

  const handleCancelCreate = () => {
    setNewQuizName('');
    setCreateError(null);
    setCreatingQuiz(false);
  };

  const handleImportQuizJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCreatingBusy(true);
    setCreateError(null);
    try {
      const text = await file.text();
      const res = await importWorkspaceBackupJson(text, 'merge');
      await onWorkspaceChanged?.();
      handleCancelCreate();
      if (activeMode !== 'myQuizzes') {
        onModeChange('myQuizzes');
      }
      onNotice?.(
        res.importedBookmarks > 0
          ? `Imported ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s).`
          : `Imported ${res.importedQuizzes} quiz(zes).`,
      );
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to import JSON file.');
    } finally {
      setCreatingBusy(false);
    }
  };

  const handleCreateQuizSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuizName.trim();
    if (!trimmed || isDuplicateNewQuizName || creatingBusy) return;
    setCreatingBusy(true);
    setCreateError(null);
    try {
      await onCreateQuiz(trimmed);
      setNewQuizName('');
      setCreatingQuiz(false);
      if (activeMode !== 'myQuizzes') {
        onModeChange('myQuizzes');
      }
    } catch (err) {
      if (err instanceof DuplicateQuizNameError) {
        setCreateError(err.message);
        return;
      }
      throw err;
    } finally {
      setCreatingBusy(false);
    }
  };

  const nowDate = new Date(nowMs);

  return (
    <div
      inert={sidebarView !== 'list'}
      className={cn(
        'min-h-0 flex flex-col gap-3 px-1.5 h-full',
        isViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
        sidebarView !== 'list' && 'pointer-events-none',
      )}
    >
      {/* Quiz Builder Title Card */}
      <Card
        onClick={onCollapse}
        role={onCollapse ? 'button' : undefined}
        tabIndex={onCollapse ? 0 : undefined}
        onKeyDown={
          onCollapse
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onCollapse();
                }
              }
            : undefined
        }
        aria-label={onCollapse ? 'Collapse Quiz Builder sidebar' : undefined}
        title={onCollapse ? 'Collapse Quiz Builder' : undefined}
        className={`relative shrink-0 p-4 flex items-center justify-center gap-2.5${
          onCollapse
            ? ' group cursor-pointer transition-colors hover:bg-[var(--cream-surface-soft)]'
            : ''
        }`}
      >
        <ClipboardList
          className="h-6 w-6 shrink-0 text-[var(--text-secondary)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <h2 className="text-center text-sm font-semibold uppercase tracking-wide text-[var(--text-primary)]">
          Quiz Builder
        </h2>
        {onCollapse && (
          <span
            aria-hidden="true"
            className="absolute right-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
          >
            <ChevronsRight className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </Card>

      {/* Mode Toggle Buttons */}
      <div className="grid w-full shrink-0 grid-cols-2 gap-3" role="tablist" aria-label="Quiz Builder mode">
        <div data-tour-id="quiz-tab-my-quizzes" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'myQuizzes'}
            onMouseEnter={() => setMyQuizzesHovered(true)}
            onMouseLeave={() => setMyQuizzesHovered(false)}
            onClick={() => onModeChange('myQuizzes')}
            className={cn(
              'relative inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'myQuizzes' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <MyQuizzesClipboardIcon
              hovered={myQuizzesHovered}
              isSelected={activeMode === 'myQuizzes'}
              active={sidebarView === 'list'}
              className="h-4 w-4 shrink-0"
            />
            <span className="truncate">My Quizzes</span>
            {unsyncedCount > 0 && (
              <span
                title={`${unsyncedCount} unsaved change(s) since last backup`}
                aria-label={`${unsyncedCount} unsaved changes`}
                className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500"
              />
            )}
          </button>
        </div>
        <div data-tour-id="quiz-tab-prebuilts" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'prebuilts'}
            onMouseEnter={() => setPrebuiltsHovered(true)}
            onMouseLeave={() => setPrebuiltsHovered(false)}
            onClick={() => onModeChange('prebuilts')}
            className={cn(
              'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'prebuilts' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <PrebuiltsLayersIcon
              hovered={prebuiltsHovered}
              isSelected={activeMode === 'prebuilts'}
              active={sidebarView === 'list'}
              className="h-4 w-4 shrink-0"
            />
            <span className="truncate">Pre-Builts</span>
          </button>
        </div>
      </div>

      {/* Vertical-Filling Cards with Horizontal Sliding Track */}
      <div className="min-h-0 flex-1 -mx-1.5 overflow-x-hidden">
        <div
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              e.propertyName === 'transform' &&
              transitionSlid
            ) {
              clearTransitionTimers();
              onEndTransition();
            }
          }}
          className={cn(
            'flex h-full min-h-0 items-stretch',
            transitionSlid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isTransitioning ? 'w-[200%]' : 'w-full',
            isTransitioning && trackMode === 'prebuilts' ? '-translate-x-1/2' : 'translate-x-0',
          )}
        >
          {showMyQuizzesPanel && (
            <div
              inert={activeMode !== 'myQuizzes'}
              className={cn(
                'relative flex h-full min-h-0 px-1.5',
                isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                activeMode !== 'myQuizzes' && 'pointer-events-none',
              )}
            >
              <Card
                role="tabpanel"
                aria-label="My Quizzes"
                className="flex h-full min-h-0 w-full flex-col overflow-hidden"
              >
                <div
                  data-tour-id="quiz-my-list"
                  className="relative z-20 shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-primary)]/30 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <div className="flex w-9 shrink-0 items-center justify-center">
                      <button
                        ref={timeSortTriggerRef}
                        type="button"
                        aria-label="Sort quizzes by date"
                        aria-haspopup="menu"
                        aria-expanded={timeSortMenuOpen}
                        aria-controls={timeSortMenuOpen ? timeSortMenuId : undefined}
                        title={
                          timeSortMenuOpen
                            ? undefined
                            : quizSort === null
                              ? timeSortMode === 'updated'
                                ? 'Sorted by Updated (newest first)'
                                : 'Sorted by Created (newest first)'
                              : 'Sort by Updated or Created'
                        }
                        onMouseEnter={handleTimeSortMouseEnter}
                        onMouseLeave={handleTimeSortMouseLeave}
                        onClick={handleTimeSortTriggerClick}
                        onKeyDown={handleTimeSortTriggerKeyDown}
                        className={cn(
                          'inline-flex h-5 w-7 items-center justify-center rounded transition-colors cursor-pointer',
                          quizSort === null
                            ? 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]'
                            : 'text-[var(--text-secondary)] opacity-60 hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                        )}
                      >
                        <ArrowUpDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-1 px-px">
                      <div className="flex min-w-0 flex-1 items-center pl-2.5">
                        <button
                          type="button"
                          onClick={() => handleToggleQuizSort('name')}
                          aria-pressed={quizSort?.key === 'name'}
                          title={
                            quizSort?.key === 'name'
                              ? quizSort.direction === 'asc'
                                ? 'Sorted by Quiz name (A–Z). Click for Z–A.'
                                : 'Sorted by Quiz name (Z–A). Click to reset order.'
                              : 'Sort by Quiz name (A–Z)'
                          }
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer',
                            quizSort?.key === 'name'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>Quiz</span>
                          {quizSort?.key === 'name' ? (
                            quizSort.direction === 'asc' ? (
                              <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <div className="flex w-12 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => handleToggleQuizSort('questionCount')}
                          aria-pressed={quizSort?.key === 'questionCount'}
                          title={
                            quizSort?.key === 'questionCount'
                              ? quizSort.direction === 'desc'
                                ? 'Sorted by #Qs (high–low). Click for low–high.'
                                : 'Sorted by #Qs (low–high). Click to reset order.'
                              : 'Sort by #Qs (high–low)'
                          }
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer',
                            quizSort?.key === 'questionCount'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>#Qs</span>
                          {quizSort?.key === 'questionCount' ? (
                            quizSort.direction === 'desc' ? (
                              <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <div className="w-12 shrink-0 text-center text-[11px] font-semibold text-[var(--text-secondary)]">
                        Manage
                      </div>
                    </div>
                  </div>
                </div>
                <OverflowBlurScrollArea
                  scrollRef={myQuizzesScrollRef}
                  fadeSurface="surface"
                  className="min-h-0 flex-1"
                  contentClassName="p-2.5 space-y-1.5"
                  onScrollAreaClick={(e) => {
                    if (activeQuizId === null) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest('[data-quiz-row], button, a, input, [role="button"]')) return;
                    if (e.target === e.currentTarget) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (
                        e.currentTarget.clientWidth > 0 &&
                        e.clientX >= rect.left + e.currentTarget.clientWidth
                      ) {
                        return;
                      }
                    }
                    void onSelectActiveQuiz(null);
                  }}
                >
                  {quizzes.length === 0 ? (
                    <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
                      No quizzes yet. Click <strong>New Quiz</strong> below to start building one.
                    </div>
                  ) : (
                    sortedQuizzes.map((quiz) => {
                      const isActive = quiz.id === activeQuizId;
                      const timestampIso =
                        timeSortMode === 'updated' ? quiz.updatedAt : quiz.createdAt;
                      const timeLabel =
                        timeSortMode === 'updated'
                          ? formatRelativeUpdated(timestampIso, nowMs)
                          : formatCreatedTimestamp(timestampIso, nowDate);
                      const fullTooltip = formatFullTimestamp(timestampIso);
                      return (
                        <div key={quiz.id} data-quiz-row="true" className="group/row flex items-center">
                          <span
                            title={
                              fullTooltip
                                ? `${timeSortMode === 'updated' ? 'Updated' : 'Created'} ${fullTooltip}`
                                : undefined
                            }
                            className="mr-1.5 w-9 shrink-0 select-none text-center text-[10px] tabular-nums text-[var(--text-secondary)]"
                          >
                            {timeLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (isActive) {
                                onOpenInlineManage(quiz.id);
                              } else {
                                void onSelectActiveQuiz(quiz.id);
                              }
                            }}
                            aria-current={isActive ? 'true' : undefined}
                            title={quiz.name}
                            className={cn(
                              'group flex min-w-0 flex-1 items-center gap-1 rounded-lg border bg-[var(--bg-primary)]/40 py-2 pl-2.5 pr-0 text-left transition-[box-shadow,border-color,background-color] duration-200 hover:bg-[var(--cream-surface-soft)] cursor-pointer',
                              isActive
                                ? 'border-indigo-400 dark:border-indigo-400/80 ring-2 ring-indigo-500/25 dark:ring-indigo-400/25'
                                : 'border-[var(--border-color)]',
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                              {quiz.name}
                            </span>
                            <span className="flex w-12 shrink-0 justify-center">
                              {(() => {
                                const meta = quizCountMetaById.get(quiz.id);
                                const counts =
                                  meta?.counts ?? getQuizDeliveredAndPoolCounts(quiz, manifest);
                                const compactPool =
                                  counts.poolCount >= 1000
                                    ? `${Math.round(counts.poolCount / 1000)}k`
                                    : String(counts.poolCount);
                                const badgeText =
                                  counts.hasGroups && counts.deliveredCount !== counts.poolCount
                                    ? `${counts.deliveredCount}/${compactPool}`
                                    : String(counts.deliveredCount);
                                return (
                                  <Badge
                                    variant="outline"
                                    title={meta?.label ?? formatQuizQuestionCount(quiz, manifest)}
                                    className="text-[10px] shrink-0 tabular-nums"
                                  >
                                    {badgeText}
                                  </Badge>
                                );
                              })()}
                            </span>
                            <span
                              aria-hidden="true"
                              className="flex w-12 shrink-0 items-center justify-center"
                            >
                              <span
                                className={cn(
                                  'flex items-center justify-center rounded-md px-1 transition-[color,transform] duration-150',
                                  isActive
                                    ? 'text-[var(--text-primary)] group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5'
                                    : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] group-focus-visible:text-[var(--text-primary)]',
                                )}
                              >
                                <QuizActiveMorphIcon isActive={isActive} />
                              </span>
                            </span>
                          </button>
                          {onDeleteQuiz && (
                            <button
                              type="button"
                              onClick={() => onRequestDeleteQuiz(quiz)}
                              aria-label={`Delete quiz ${quiz.name}`}
                              title={`Delete ${quiz.name}`}
                              className="ml-0 flex h-7 w-0 shrink-0 translate-x-2 items-center justify-center overflow-hidden rounded-md text-[var(--text-secondary)] opacity-0 transition-all duration-150 group-hover/row:ml-1.5 group-hover/row:w-7 group-hover/row:translate-x-0 group-hover/row:opacity-100 group-focus-within/row:ml-1.5 group-focus-within/row:w-7 group-focus-within/row:translate-x-0 group-focus-within/row:opacity-100 hover:bg-rose-50 hover:text-rose-600 focus-visible:bg-rose-50 focus-visible:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 dark:focus-visible:bg-rose-950/40 dark:focus-visible:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </OverflowBlurScrollArea>
              </Card>
            </div>
          )}

          {showPrebuiltsPanel && (
            <PrebuiltsListPanel
              manifest={manifest}
              prebuiltCatalog={prebuiltCatalog}
              catalogLoading={catalogLoading}
              effectiveManagedPrebuilt={effectiveManagedPrebuilt}
              activeMode={activeMode}
              isTransitioning={isTransitioning}
              prebuiltsScrollRef={prebuiltsScrollRef}
              onOpenPrebuiltManage={onOpenPrebuiltManage}
            />
          )}
        </div>
      </div>

      {/* Bottom Persistent Static Card: New Quiz */}
      {!creatingQuiz ? (
        <div data-tour-id="quiz-new-button" className="relative shrink-0">
          <button
            type="button"
            onClick={() => setCreatingQuiz(true)}
            className="inline-flex h-[58px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <Plus className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
            New Quiz
          </button>
        </div>
      ) : (
        <Card className="shrink-0 p-3">
          <form onSubmit={handleCreateQuizSubmit} className="space-y-2">
            <Input
              ref={newQuizInputRef}
              aria-label="New quiz name"
              aria-invalid={Boolean(newQuizError)}
              aria-describedby={newQuizError ? 'sidebar-new-quiz-error' : undefined}
              value={newQuizName}
              onChange={(e) => {
                setNewQuizName(e.target.value);
                if (createError) setCreateError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  handleCancelCreate();
                }
              }}
              placeholder="New quiz name..."
              disabled={creatingBusy}
              className={cn(
                'h-8 text-xs',
                newQuizError && 'border-rose-400 focus-visible:ring-rose-500',
              )}
            />
            {newQuizError && (
              <p id="sidebar-new-quiz-error" role="alert" className="text-[11px] text-rose-600">
                {newQuizError}
              </p>
            )}
            <div className="flex items-center justify-between gap-1.5">
              <input
                ref={importQuizFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportQuizJsonFile(e)}
                className="hidden"
                aria-label="Import quiz or workspace backup JSON file"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={creatingBusy}
                onClick={() => importQuizFileInputRef.current?.click()}
                className="h-7 text-xs"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Import JSON
              </Button>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={creatingBusy}
                  onClick={handleCancelCreate}
                  className="h-7 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!newQuizName.trim() || isDuplicateNewQuizName || creatingBusy}
                  className="h-7 text-xs"
                >
                  {creatingBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Plus className="h-3 w-3" />
                  )}
                  Create
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      {timeSortMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ top: timeSortMenuPos.top, left: timeSortMenuPos.left }}
            onMouseEnter={handleTimeSortMouseEnter}
            onMouseLeave={handleTimeSortMouseLeave}
            className="fixed z-50 pt-1"
          >
            <div
              ref={timeSortMenuRef}
              id={timeSortMenuId}
              role="menu"
              aria-label="Sort quizzes by date"
              onKeyDown={handleTimeSortMenuKeyDown}
              className="w-36 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-lg"
            >
              {(
                [
                  { value: 'updated', label: 'Updated (newest)' },
                  { value: 'created', label: 'Created (newest)' },
                ] as const
              ).map((option) => {
                const selected = timeSortMode === option.value && quizSort === null;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => handleSelectTimeSort(option.value)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                      selected
                        ? 'bg-[var(--cream-surface)] text-[var(--cream-text)] font-medium'
                        : 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                    )}
                  >
                    <span>{option.label}</span>
                    {selected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import { PreviewEyeIcon } from '@/components/PreviewEyeIcon';
import { QuizSidebarExportPanel } from '@/components/QuizSidebarExportPanel';
import { ReturnChevronsIcon, ReturnFinishLine } from '@/components/ReturnChevronsIcon';
import { ShareRocketIcon } from '@/components/ShareRocketIcon';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Button, Card, Input, Skeleton } from '@/components/ui/primitives';
import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type { GitHubSession } from '@/lib/githubAuth';
import type { BackupStatus } from '@/lib/quizStore';
import {
  hasPoolBackedGroups,
  type QuizNumberingMap,
  type QuizStructure,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';
import {
  AdaptiveBlueprintOutline,
  FlatOutlineList,
  StaticPrebuiltOutline,
} from './FlatOutlineList';
import type { OutlineHoverInsertStore } from './stores';
import { StructuredOutlineList } from './StructuredOutlineList';
import type {
  ActiveRowEntry,
  ManagePane,
  OutlineDragPayload,
  OutlineDropTarget,
  OutlineTargetEntry,
  QuestionSortKey,
  QuestionSortState,
  QuizSidebarView,
} from './types';

interface InlineQuizManagerProps {
  manifest: ManifestData | null;
  quizzes: QuizWorkspaceRecord[];
  managedQuiz: QuizWorkspaceRecord | null;
  renderedManagedPrebuilt: PreBuiltQuizSummary | null;
  isManagedPrebuiltAdaptive: boolean;
  adaptiveExportQuiz: QuizWorkspaceRecord | null;
  adaptiveTargetCount: number | undefined;
  prebuiltAdaptiveQuotas: Record<string, number>;
  managedQuestions: QuestionRecord[];
  questionsLoading: boolean;
  indexedManagedQuestions: Array<{
    question: QuestionRecord;
    originalIndex: number;
    categoryCode: string;
    leafLabel: string;
  }>;
  normalizedManagedStructure: QuizStructure | null;
  managedNumbering: QuizNumberingMap | null;
  managedFlatIndexById: Map<string, number>;
  managedQuestionsById: Map<string, QuestionRecord>;
  showStructuredOutline: boolean;
  sidebarView: QuizSidebarView;
  isViewTransitioning: boolean;
  managePane: ManagePane;
  isManagePaneTransitioning: boolean;
  managePaneTransitionSlid: boolean;
  managePaneTrack: ManagePane;
  showManageQuestionsCard: boolean;
  showManageExportCard: boolean;
  manageScrollbarWidth: number;
  inlineManagerRef: React.RefObject<HTMLDivElement | null>;
  manageScrollRef: React.RefObject<HTMLDivElement | null>;
  flatListRef: React.RefObject<HTMLDivElement | null>;
  outlineListRef: React.RefObject<HTMLDivElement | null>;
  questionRowRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  questionRowElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  containerHeaderElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  activeRowTargetByIdRef: React.MutableRefObject<Map<string, ActiveRowEntry>>;
  outlineTargetRefs: React.MutableRefObject<Map<string, OutlineTargetEntry>>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  outlineHoverInsertStore: OutlineHoverInsertStore;
  activeQuizQuestionId: string | null;
  activeQuizQuestionStore: ActiveQuestionStore | null;
  activeAdaptiveDisciplineCode: string | null;
  activeQuizGroupId: string | null;
  showReturnButton: boolean;
  githubSession: GitHubSession | null;
  githubAuthBusy: boolean;
  backupStatus: BackupStatus | null;
  editingQuizName: boolean;
  renameDraft: string;
  setRenameDraft: React.Dispatch<React.SetStateAction<string>>;
  renameBusy: boolean;
  activeRenameError: string | null;
  isDuplicateRename: boolean;
  renameError: string | null;
  setRenameError: React.Dispatch<React.SetStateAction<string | null>>;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  renameCardRef: React.RefObject<HTMLDivElement | null>;
  onStartRename: () => void;
  onCancelRename: () => void;
  onRenameSubmit: (e: React.FormEvent) => void;
  questionSort: QuestionSortState;
  onToggleQuestionSort: (key: QuestionSortKey) => void;
  collapsedOutlineIds: Set<string>;
  onToggleOutlineCollapsed: (id: string) => void;
  draggedIndex: number | null;
  visibleDropSlot: number | null;
  isDraggingAny: boolean;
  canDragList: boolean;
  canDragStructured: boolean;
  isOutlineDragging: boolean;
  draggedOutlineKey: string | null;
  outlineDropIndicator: OutlineDropTarget | null;
  startFlatPointerDrag: (
    e: React.PointerEvent<HTMLDivElement>,
    originalIndex: number,
    previewInfo: {
      label: string;
      slotLabel: string;
      bloomShort: string;
      difficulty: number;
    },
  ) => void;
  startOutlinePointerDrag: (
    e: React.PointerEvent<HTMLDivElement>,
    payload: OutlineDragPayload,
    anchorKey: string,
    previewInfo: {
      label: string;
      slotLabel?: string;
      bloomShort?: string;
      difficulty?: number;
    },
  ) => void;
  clearManagePaneTimers: () => void;
  onEndManagePaneTransition: () => void;
  onManagePaneChange: (pane: ManagePane) => void;
  onReturnToList: () => void;
  previewBusy: boolean;
  onPreviewClick: () => void;
  onOpenLocalOnlyModal?: () => void;
  onClonePrebuilt?: (
    item: PreBuiltQuizSummary,
    overrideQuestionCount?: number,
  ) => void | Promise<void>;
  onCloneQuiz?: (quiz: QuizWorkspaceRecord) => void | Promise<void>;
  onInspectAdaptiveDiscipline?: (disciplineCode: string) => void;
  onRenameQuiz?: (quizId: string, name: string) => void | Promise<void>;
  onAddQuizSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddQuizGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onRemoveQuestionFromQuiz?: (quizId: string, questionId: string) => void | Promise<void>;
  onInspectQuestion?: (quizId: string, question: QuestionRecord, index: number) => void;
  onNotice?: (msg: string) => void;
}

export function InlineQuizManager({
  manifest,
  managedQuiz,
  renderedManagedPrebuilt,
  isManagedPrebuiltAdaptive,
  adaptiveExportQuiz,
  adaptiveTargetCount,
  prebuiltAdaptiveQuotas,
  managedQuestions,
  questionsLoading,
  indexedManagedQuestions,
  normalizedManagedStructure,
  managedNumbering,
  managedFlatIndexById,
  managedQuestionsById,
  showStructuredOutline,
  sidebarView,
  isViewTransitioning,
  managePane,
  isManagePaneTransitioning,
  managePaneTransitionSlid,
  managePaneTrack,
  showManageQuestionsCard,
  showManageExportCard,
  manageScrollbarWidth,
  inlineManagerRef,
  manageScrollRef,
  flatListRef,
  outlineListRef,
  questionRowRefs,
  questionRowElByIdRef,
  containerHeaderElByIdRef,
  activeRowTargetByIdRef,
  outlineTargetRefs,
  suppressNextClickRef,
  outlineHoverInsertStore,
  activeQuizQuestionId,
  activeAdaptiveDisciplineCode,
  activeQuizGroupId,
  showReturnButton,
  githubSession,
  githubAuthBusy,
  backupStatus,
  editingQuizName,
  renameDraft,
  setRenameDraft,
  renameBusy,
  activeRenameError,
  isDuplicateRename,
  renameError,
  setRenameError,
  renameInputRef,
  renameCardRef,
  onStartRename,
  onCancelRename,
  onRenameSubmit,
  questionSort,
  onToggleQuestionSort,
  collapsedOutlineIds,
  onToggleOutlineCollapsed,
  draggedIndex,
  visibleDropSlot,
  isDraggingAny,
  canDragList,
  canDragStructured,
  isOutlineDragging,
  draggedOutlineKey,
  outlineDropIndicator,
  startFlatPointerDrag,
  startOutlinePointerDrag,
  clearManagePaneTimers,
  onEndManagePaneTransition,
  onManagePaneChange,
  onReturnToList,
  previewBusy,
  onPreviewClick,
  onOpenLocalOnlyModal,
  onClonePrebuilt,
  onCloneQuiz,
  onInspectAdaptiveDiscipline,
  onRenameQuiz,
  onAddQuizSection,
  onAddQuizGroup,
  onRemoveQuestionFromQuiz,
  onInspectQuestion,
  onNotice,
}: InlineQuizManagerProps): React.ReactElement {
  const [previewHovered, setPreviewHovered] = useState(false);
  const [shareHovered, setShareHovered] = useState(false);
  const [returnHovered, setReturnHovered] = useState(false);
  const [returnRacing, setReturnRacing] = useState(false);
  const [outlineHovered, setOutlineHovered] = useState(false);
  const [outlineRacing, setOutlineRacing] = useState(false);
  const prevBusyRef = useRef(previewBusy);
  useEffect(() => {
    prevBusyRef.current = previewBusy;
  }, [previewBusy]);

  const managedHasPoolGroups = hasPoolBackedGroups(managedQuiz?.structure);
  const isPreviewDisabled = renderedManagedPrebuilt
    ? (!isManagedPrebuiltAdaptive &&
        (renderedManagedPrebuilt.questionIds.length === 0 || questionsLoading)) ||
      previewBusy
    : !managedQuiz ||
      (managedQuiz.questionIds.length === 0 && !managedHasPoolGroups) ||
      questionsLoading ||
      previewBusy;
  const isShareDisabled = renderedManagedPrebuilt
    ? !isManagedPrebuiltAdaptive &&
      (renderedManagedPrebuilt.questionIds.length === 0 || questionsLoading)
    : !managedQuiz ||
      (managedQuiz.questionIds.length === 0 && !managedHasPoolGroups) ||
      questionsLoading;
  const canRenameQuizCard = Boolean(
    !renderedManagedPrebuilt && !editingQuizName && managedQuiz && onRenameQuiz,
  );

  const exportQuizProp = useMemo(() => {
    if (renderedManagedPrebuilt) {
      if (isManagedPrebuiltAdaptive) return adaptiveExportQuiz;
      return {
        id: renderedManagedPrebuilt.id,
        name: renderedManagedPrebuilt.title,
        description: renderedManagedPrebuilt.description,
        questionIds: renderedManagedPrebuilt.questionIds,
        customPoints: renderedManagedPrebuilt.customPoints ?? {},
        ...(renderedManagedPrebuilt.structure &&
        typeof renderedManagedPrebuilt.structure === 'object' &&
        Array.isArray((renderedManagedPrebuilt.structure as QuizStructure).items)
          ? { structure: renderedManagedPrebuilt.structure as QuizStructure }
          : {}),
        tags: renderedManagedPrebuilt.tags,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    return managedQuiz;
  }, [renderedManagedPrebuilt, isManagedPrebuiltAdaptive, adaptiveExportQuiz, managedQuiz]);

  return (
    <div
      ref={inlineManagerRef}
      inert={sidebarView !== 'manage'}
      aria-label="Inline Quiz Manager"
      className={cn(
        'min-h-0 flex flex-col gap-3 px-1.5 h-full',
        isViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
        sidebarView !== 'manage' && 'pointer-events-none',
      )}
    >
      {/* Top Card: Quiz Name + Rename (or Read-Only Pre-Built Title) */}
      <Card
        ref={renameCardRef}
        data-tour-id="quiz-manage-name-card"
        onClick={canRenameQuizCard ? onStartRename : undefined}
        role={canRenameQuizCard ? 'button' : undefined}
        tabIndex={canRenameQuizCard ? 0 : undefined}
        onKeyDown={
          canRenameQuizCard
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onStartRename();
                }
              }
            : undefined
        }
        aria-label={canRenameQuizCard ? 'Rename quiz' : undefined}
        title={canRenameQuizCard ? 'Rename quiz' : undefined}
        className={cn(
          'shrink-0 p-3',
          canRenameQuizCard &&
            'group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
        )}
      >
        {renderedManagedPrebuilt ? (
          <div className="flex h-8 items-center">
            <div
              title={renderedManagedPrebuilt.title}
              className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-[var(--text-primary)]"
            >
              {renderedManagedPrebuilt.title}
            </div>
          </div>
        ) : !editingQuizName ? (
          <div className="relative flex h-8 items-center justify-center">
            <span
              title={managedQuiz?.name ?? ''}
              className={cn(
                'min-w-0 flex-1 truncate text-center text-sm font-semibold text-[var(--text-primary)]',
                managedQuiz && onRenameQuiz && 'px-8',
              )}
            >
              {managedQuiz?.name ?? 'Quiz'}
            </span>
            {managedQuiz && onRenameQuiz && (
              <span
                aria-hidden="true"
                className="absolute right-0 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        ) : (
          <form onSubmit={onRenameSubmit} className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Input
                ref={renameInputRef}
                aria-label="Edit quiz name"
                aria-invalid={Boolean(activeRenameError)}
                aria-describedby={activeRenameError ? 'inline-rename-quiz-error' : undefined}
                value={renameDraft}
                onChange={(e) => {
                  setRenameDraft(e.target.value);
                  if (renameError) setRenameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onCancelRename();
                  }
                }}
                disabled={renameBusy}
                className={cn(
                  'h-8 min-w-0 flex-1 text-sm',
                  activeRenameError && 'border-rose-400 focus-visible:ring-rose-500',
                )}
              />
              <Button
                type="submit"
                variant="primary"
                size="icon"
                disabled={!renameDraft.trim() || isDuplicateRename || renameBusy}
                aria-label="Save quiz name"
                title="Save quiz name"
                className="h-8 w-8 shrink-0"
              >
                {renameBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={renameBusy}
                onClick={onCancelRename}
                aria-label="Cancel rename"
                title="Cancel rename"
                className="h-8 w-8 shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            {activeRenameError && (
              <p
                id="inline-rename-quiz-error"
                role="alert"
                className="text-[11px] text-rose-600"
              >
                {activeRenameError}
              </p>
            )}
          </form>
        )}
      </Card>

      {/* Middle Card Track: Quiz Questions (Left) <-> Export Options (Right) */}
      <div className="min-h-0 flex-1 -mx-1.5 overflow-x-hidden">
        <div
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              e.propertyName === 'transform' &&
              managePaneTransitionSlid
            ) {
              clearManagePaneTimers();
              onEndManagePaneTransition();
            }
          }}
          className={cn(
            'flex h-full min-h-0 items-stretch',
            managePaneTransitionSlid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isManagePaneTransitioning ? 'w-[200%]' : 'w-full',
            isManagePaneTransitioning && managePaneTrack === 'export'
              ? '-translate-x-1/2'
              : 'translate-x-0',
          )}
        >
          {showManageQuestionsCard && (
            <div
              inert={managePane !== 'questions'}
              className={cn(
                'flex h-full min-h-0 px-1.5',
                isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                managePane !== 'questions' && 'pointer-events-none',
              )}
            >
              <Card
                aria-label="Quiz Questions"
                className="flex h-full min-h-0 w-full flex-col overflow-hidden"
              >
                <div
                  data-tour-id="quiz-manage-list-card"
                  className="relative z-20 shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-primary)]/30 px-2 py-1.5"
                  style={
                    manageScrollbarWidth > 0
                      ? { paddingRight: 8 + manageScrollbarWidth }
                      : undefined
                  }
                >
                  {renderedManagedPrebuilt && isManagedPrebuiltAdaptive ? (
                    <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                      <span className="min-w-0 flex-1 truncate">Outline</span>
                      <span className="w-10 shrink-0 text-right">%</span>
                      <span className="w-12 shrink-0 text-right">Pull</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-[5px]">
                      <div className="flex w-7 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => onToggleQuestionSort('order')}
                          aria-pressed={questionSort?.key === 'order'}
                          title="Sort by question #"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'order'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>#</span>
                          {questionSort?.key === 'order' &&
                            (questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                      <div className="flex min-w-0 flex-1 items-center pl-0.5">
                        <button
                          type="button"
                          onClick={() => onToggleQuestionSort('topic')}
                          aria-pressed={questionSort?.key === 'topic'}
                          title="Sort by Category | Leaf Topic"
                          className={cn(
                            'inline-flex items-center gap-0.5 truncate text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'topic'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span className="truncate">Topic</span>
                          {questionSort?.key === 'topic' ? (
                            questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown
                              className="h-2.5 w-2.5 shrink-0 opacity-60"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </div>
                      <div className="flex w-11 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => onToggleQuestionSort('bloom')}
                          aria-pressed={questionSort?.key === 'bloom'}
                          title="Sort by Bloom level"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'bloom'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>Bloom</span>
                          {questionSort?.key === 'bloom' &&
                            (questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                      <div className="flex w-9 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => onToggleQuestionSort('difficulty')}
                          aria-pressed={questionSort?.key === 'difficulty'}
                          title="Sort by Difficulty"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'difficulty'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>Diff</span>
                          {questionSort?.key === 'difficulty' &&
                            (questionSort.direction === 'desc' ? (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <OverflowBlurScrollArea
                  scrollRef={manageScrollRef}
                  fadeSurface="surface"
                  className="min-h-0 flex-1"
                  contentClassName="min-h-full flex flex-col"
                >
                  {renderedManagedPrebuilt &&
                  isManagedPrebuiltAdaptive &&
                  renderedManagedPrebuilt.adaptiveConfig ? (
                    <AdaptiveBlueprintOutline
                      prebuilt={renderedManagedPrebuilt}
                      manifest={manifest}
                      prebuiltAdaptiveQuotas={prebuiltAdaptiveQuotas}
                      activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
                      onInspectAdaptiveDiscipline={onInspectAdaptiveDiscipline}
                    />
                  ) : renderedManagedPrebuilt ? (
                    questionsLoading ? (
                      <div className="p-2.5 space-y-1.5">
                        <Skeleton className="h-9 w-full" />
                        <Skeleton className="h-9 w-full" />
                        <Skeleton className="h-9 w-full" />
                      </div>
                    ) : managedQuestions.length === 0 ? (
                      <div className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
                        No questions in this pre-built quiz.
                      </div>
                    ) : (
                      <StaticPrebuiltOutline
                        questions={managedQuestions}
                        activeQuizQuestionId={activeQuizQuestionId}
                        questionRowElByIdRef={questionRowElByIdRef}
                        activeRowTargetByIdRef={activeRowTargetByIdRef}
                      />
                    )
                  ) : !managedQuiz ||
                    (managedQuiz.questionIds.length === 0 && !showStructuredOutline) ? (
                    <div className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
                      No questions in this quiz yet. Use <strong>+ Add to Quiz</strong> on any
                      question card to add items.
                    </div>
                  ) : questionsLoading && indexedManagedQuestions.length === 0 ? (
                    <div className="space-y-1.5 p-2.5">
                      <Skeleton className="h-9 w-full" />
                      <Skeleton className="h-9 w-full" />
                      <Skeleton className="h-9 w-full" />
                    </div>
                  ) : showStructuredOutline && normalizedManagedStructure ? (
                    <StructuredOutlineList
                      managedQuiz={managedQuiz}
                      normalizedManagedStructure={normalizedManagedStructure}
                      managedNumbering={managedNumbering}
                      managedQuestionsById={managedQuestionsById}
                      managedFlatIndexById={managedFlatIndexById}
                      outlineListRef={outlineListRef}
                      outlineTargetRefs={outlineTargetRefs}
                      questionRowElByIdRef={questionRowElByIdRef}
                      containerHeaderElByIdRef={containerHeaderElByIdRef}
                      activeRowTargetByIdRef={activeRowTargetByIdRef}
                      suppressNextClickRef={suppressNextClickRef}
                      outlineHoverInsertStore={outlineHoverInsertStore}
                      outlineDropIndicator={outlineDropIndicator}
                      isOutlineDragging={isOutlineDragging}
                      draggedOutlineKey={draggedOutlineKey}
                      questionSort={questionSort}
                      canDragStructured={canDragStructured}
                      activeQuizQuestionId={activeQuizQuestionId}
                      activeQuizGroupId={activeQuizGroupId}
                      collapsedOutlineIds={collapsedOutlineIds}
                      onToggleOutlineCollapsed={onToggleOutlineCollapsed}
                      startOutlinePointerDrag={startOutlinePointerDrag}
                      onInspectQuestion={onInspectQuestion}
                      onAddQuizSection={onAddQuizSection}
                      onAddQuizGroup={onAddQuizGroup}
                      onRemoveQuestionFromQuiz={onRemoveQuestionFromQuiz}
                    />
                  ) : (
                    <FlatOutlineList
                      managedQuiz={managedQuiz}
                      indexedManagedQuestions={indexedManagedQuestions}
                      flatListRef={flatListRef}
                      questionRowRefs={questionRowRefs}
                      questionRowElByIdRef={questionRowElByIdRef}
                      activeRowTargetByIdRef={activeRowTargetByIdRef}
                      suppressNextClickRef={suppressNextClickRef}
                      outlineHoverInsertStore={outlineHoverInsertStore}
                      draggedIndex={draggedIndex}
                      visibleDropSlot={visibleDropSlot}
                      isDraggingAny={isDraggingAny}
                      questionSort={questionSort}
                      canDragList={canDragList}
                      activeQuizQuestionId={activeQuizQuestionId}
                      startFlatPointerDrag={startFlatPointerDrag}
                      onInspectQuestion={onInspectQuestion}
                      onAddQuizSection={onAddQuizSection}
                      onAddQuizGroup={onAddQuizGroup}
                      onRemoveQuestionFromQuiz={onRemoveQuestionFromQuiz}
                    />
                  )}
                </OverflowBlurScrollArea>
                {managedQuiz && (onAddQuizSection || onAddQuizGroup) && (
                  <div
                    className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-2"
                    aria-label="Add quiz section or group"
                  >
                    {onAddQuizSection && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-tour-id="quiz-manage-add-section"
                        onClick={() => void onAddQuizSection(managedQuiz.id)}
                        className="w-full text-xs"
                      >
                        <FolderPlus className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>+ Section</span>
                      </Button>
                    )}
                    {onAddQuizGroup && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-tour-id="quiz-manage-add-group"
                        onClick={() => void onAddQuizGroup(managedQuiz.id, null)}
                        className="w-full text-xs"
                      >
                        <Layers className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>+ Group</span>
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            </div>
          )}

          {showManageExportCard && (
            <div
              inert={managePane !== 'export'}
              className={cn(
                'flex h-full min-h-0 px-1.5',
                isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                managePane !== 'export' && 'pointer-events-none',
              )}
            >
              <QuizSidebarExportPanel
                quiz={exportQuizProp}
                questions={managedQuestions}
                manifest={manifest}
                activeGroupId={activeQuizGroupId}
                loading={questionsLoading}
                githubSession={githubSession}
                githubAuthBusy={githubAuthBusy}
                backupStatus={backupStatus}
                onOpenLocalOnlyModal={onOpenLocalOnlyModal}
                onCloneToMyQuizzes={
                  renderedManagedPrebuilt && onClonePrebuilt
                    ? () =>
                        onClonePrebuilt(
                          renderedManagedPrebuilt,
                          isManagedPrebuiltAdaptive ? adaptiveTargetCount : undefined,
                        )
                    : managedQuiz && onCloneQuiz
                      ? () => onCloneQuiz(managedQuiz)
                      : undefined
                }
                onBack={() => onManagePaneChange('questions')}
                onNotice={onNotice}
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Card Track: Return/Preview/Export (Left) <-> Outline Return (Right) */}
      <div className="shrink-0 -mx-1.5 overflow-x-hidden">
        <div
          className={cn(
            'flex items-stretch',
            managePaneTransitionSlid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isManagePaneTransitioning ? 'w-[200%]' : 'w-full',
            isManagePaneTransitioning && managePaneTrack === 'export'
              ? '-translate-x-1/2'
              : 'translate-x-0',
          )}
        >
          {showManageQuestionsCard && (
            <div
              inert={managePane !== 'questions'}
              className={cn(
                'flex px-1.5',
                isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                managePane !== 'questions' && 'pointer-events-none',
              )}
            >
              <div
                className={cn(
                  'grid w-full',
                  showReturnButton ? 'grid-cols-3 gap-2' : 'grid-cols-2 gap-3',
                )}
              >
                {showReturnButton && (
                  <button
                    type="button"
                    onMouseEnter={() => setReturnHovered(true)}
                    onMouseLeave={() => setReturnHovered(false)}
                    onClick={onReturnToList}
                    className="inline-flex min-h-[58px] w-full items-center justify-center gap-1 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card"
                  >
                    <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
                      <ReturnChevronsIcon
                        hovered={returnHovered}
                        active={sidebarView === 'manage' && managePane === 'questions'}
                        onRacingChange={setReturnRacing}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                    </span>
                    <span className="relative inline-flex items-center">
                      Return
                      <ReturnFinishLine visible={returnRacing} />
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  data-tour-id="quiz-manage-preview"
                  disabled={isPreviewDisabled}
                  onMouseEnter={() => setPreviewHovered(true)}
                  onMouseLeave={() => setPreviewHovered(false)}
                  onClick={onPreviewClick}
                  className={cn(
                    'inline-flex min-h-[58px] w-full items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)]',
                    showReturnButton ? 'gap-1 px-2 text-xs' : 'gap-1.5 px-3 text-sm',
                  )}
                >
                  Preview
                  {previewBusy ? (
                    <Loader2
                      className={cn(
                        'shrink-0 animate-spin',
                        showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                      )}
                      aria-hidden="true"
                    />
                  ) : (
                    <PreviewEyeIcon
                      hovered={previewHovered}
                      disabled={isPreviewDisabled}
                      active={sidebarView === 'manage' && managePane === 'questions'}
                      className={cn(
                        'shrink-0',
                        showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                      )}
                    />
                  )}
                </button>
                <button
                  type="button"
                  data-tour-id="quiz-manage-share"
                  aria-pressed={managePane === 'export'}
                  disabled={isShareDisabled}
                  onMouseEnter={() => setShareHovered(true)}
                  onMouseLeave={() => setShareHovered(false)}
                  onClick={() =>
                    onManagePaneChange(managePane === 'export' ? 'questions' : 'export')
                  }
                  className={cn(
                    'inline-flex min-h-[58px] w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)]',
                    showReturnButton ? 'gap-1 px-2 text-xs' : 'gap-1.5 px-3 text-sm',
                    managePane === 'export' &&
                      'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
                  )}
                >
                  Share
                  <ShareRocketIcon
                    hovered={shareHovered}
                    disabled={isShareDisabled}
                    active={sidebarView === 'manage' && managePane === 'questions'}
                    className={cn(
                      'shrink-0',
                      showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                    )}
                  />
                </button>
              </div>
            </div>
          )}

          {showManageExportCard && (
            <div
              inert={managePane !== 'export'}
              className={cn(
                'flex px-1.5',
                isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                managePane !== 'export' && 'pointer-events-none',
              )}
            >
              <button
                type="button"
                onMouseEnter={() => setOutlineHovered(true)}
                onMouseLeave={() => setOutlineHovered(false)}
                onClick={() => onManagePaneChange('questions')}
                className="inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card"
              >
                <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
                  <ReturnChevronsIcon
                    hovered={outlineHovered}
                    active={sidebarView === 'manage' && managePane === 'export'}
                    onRacingChange={setOutlineRacing}
                    className="h-4 w-4 shrink-0"
                  />
                </span>
                <span className="relative inline-flex items-center">
                  Outline
                  <ReturnFinishLine visible={outlineRacing} />
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

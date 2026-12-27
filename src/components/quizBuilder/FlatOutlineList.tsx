import React from 'react';
import { GripVertical, Layers, Trash2 } from 'lucide-react';
import { DropIndicatorLine } from '@/components/QuizStructureControls';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { BLOOM_META, cn, formatAscpBreadcrumb, formatDisciplineName } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';
import { SubscribedOutlineHoverInsert, type OutlineHoverInsertStore } from './stores';
import {
  getCategoryCode,
  type ActiveRowEntry,
  type QuestionSortState,
} from './types';

interface AdaptiveBlueprintOutlineProps {
  prebuilt: PreBuiltQuizSummary;
  manifest: ManifestData | null;
  prebuiltAdaptiveQuotas: Record<string, number>;
  activeAdaptiveDisciplineCode: string | null;
  onInspectAdaptiveDiscipline?: (disciplineCode: string) => void;
}

export function AdaptiveBlueprintOutline({
  prebuilt,
  manifest,
  prebuiltAdaptiveQuotas,
  activeAdaptiveDisciplineCode,
  onInspectAdaptiveDiscipline,
}: AdaptiveBlueprintOutlineProps): React.ReactElement | null {
  if (!prebuilt.adaptiveConfig) return null;
  return (
    <div className="p-2 space-y-1">
      {prebuilt.adaptiveConfig.disciplineWeights.map((w) => {
        const discName =
          w.label ??
          formatDisciplineName(
            manifest?.disciplines?.[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
          );
        const quota = prebuiltAdaptiveQuotas[w.disciplineCode] ?? 0;
        const isViewed = activeAdaptiveDisciplineCode === w.disciplineCode;
        return (
          <button
            key={w.disciplineCode}
            type="button"
            aria-current={isViewed ? 'true' : undefined}
            data-active-group={isViewed ? 'true' : undefined}
            onClick={() => onInspectAdaptiveDiscipline?.(w.disciplineCode)}
            title={`Jump to ${discName} pull-group`}
            className={cn(
              'flex w-full items-center gap-1.5 rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer',
              isViewed
                ? 'border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-2xs ring-1 ring-indigo-500/20'
                : 'border-[var(--border-color)] border-l-[3px] border-l-indigo-400/75 dark:border-l-indigo-400/70 bg-[var(--bg-surface)] hover:bg-[var(--bg-primary)]/70',
            )}
          >
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
              <Layers className="h-3 w-3" aria-hidden="true" />
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-[11px]',
                isViewed
                  ? 'font-semibold text-[var(--text-primary)]'
                  : 'font-medium text-[var(--text-primary)]',
              )}
            >
              {discName}
            </span>
            <span className="w-10 shrink-0 text-right text-[11px] text-[var(--text-secondary)] tabular-nums">
              {w.targetPct}%
            </span>
            <span className="w-12 shrink-0 text-right text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
              {quota} Qs
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface StaticPrebuiltOutlineProps {
  questions: QuestionRecord[];
  activeQuizQuestionId: string | null;
  questionRowElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  activeRowTargetByIdRef: React.MutableRefObject<Map<string, ActiveRowEntry>>;
}

export function StaticPrebuiltOutline({
  questions,
  activeQuizQuestionId,
  questionRowElByIdRef,
  activeRowTargetByIdRef,
}: StaticPrebuiltOutlineProps): React.ReactElement {
  return (
    <div className="p-1.5 space-y-1">
      {questions.map((question, idx) => {
        const isActiveQuestion = activeQuizQuestionId === question.id;
        return (
          <div
            key={question.id}
            ref={(el) => {
              if (el) {
                questionRowElByIdRef.current.set(question.id, el);
                activeRowTargetByIdRef.current.set(question.id, {
                  el,
                  variant: 'prebuilt',
                  isDragged: false,
                });
              } else {
                questionRowElByIdRef.current.delete(question.id);
                activeRowTargetByIdRef.current.delete(question.id);
              }
            }}
            aria-current={isActiveQuestion ? 'true' : undefined}
            data-active-question={isActiveQuestion ? 'true' : undefined}
            className={cn(
              'flex items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] transition-colors',
              isActiveQuestion
                ? 'border-[var(--cream-border)] bg-[var(--cream-surface-soft)]'
                : 'border-transparent hover:bg-[var(--cream-surface-soft)]',
            )}
          >
            <span className="w-7 shrink-0 text-center font-mono text-[var(--text-secondary)] tabular-nums">
              {idx + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
              {getCategoryCode(question)} |{' '}
              {question.leafTopic || question.ascpSubtopic || question.topicName}
            </span>
            <span className="w-11 shrink-0 text-center text-[var(--text-secondary)]">
              {question.bloomLevel}
            </span>
            <span className="w-9 shrink-0 pr-1 text-right font-medium text-[var(--text-primary)] tabular-nums">
              {question.difficulty}
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface FlatOutlineListProps {
  managedQuiz: QuizWorkspaceRecord;
  indexedManagedQuestions: Array<{
    question: QuestionRecord;
    originalIndex: number;
    categoryCode: string;
    leafLabel: string;
  }>;
  flatListRef: React.RefObject<HTMLDivElement | null>;
  questionRowRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  questionRowElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  activeRowTargetByIdRef: React.MutableRefObject<Map<string, ActiveRowEntry>>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  outlineHoverInsertStore: OutlineHoverInsertStore;
  draggedIndex: number | null;
  visibleDropSlot: number | null;
  isDraggingAny: boolean;
  questionSort: QuestionSortState;
  canDragList: boolean;
  activeQuizQuestionId: string | null;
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
  onInspectQuestion?: (quizId: string, question: QuestionRecord, index: number) => void;
  onAddQuizSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddQuizGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onRemoveQuestionFromQuiz?: (quizId: string, questionId: string) => void | Promise<void>;
}

export function FlatOutlineList({
  managedQuiz,
  indexedManagedQuestions,
  flatListRef,
  questionRowRefs,
  questionRowElByIdRef,
  activeRowTargetByIdRef,
  suppressNextClickRef,
  outlineHoverInsertStore,
  draggedIndex,
  visibleDropSlot,
  isDraggingAny,
  questionSort,
  canDragList,
  activeQuizQuestionId,
  startFlatPointerDrag,
  onInspectQuestion,
  onAddQuizSection,
  onAddQuizGroup,
  onRemoveQuestionFromQuiz,
}: FlatOutlineListProps): React.ReactElement {
  return (
    <div ref={flatListRef} className="relative flex-1 px-2 py-4 space-y-1.5">
      {indexedManagedQuestions.map(({ question, originalIndex, categoryCode, leafLabel }) => {
        const bloomMeta = BLOOM_META[question.bloomLevel] ?? {
          label: question.bloomLevel,
          short: question.bloomLevel,
        };
        const isDraggedRow = draggedIndex === originalIndex;
        const isActiveQuestion = activeQuizQuestionId === question.id;
        const showTopIndicator = visibleDropSlot === originalIndex;
        const showBottomIndicator =
          visibleDropSlot === indexedManagedQuestions.length &&
          originalIndex === indexedManagedQuestions.length - 1;
        const squishDirection: 'up' | 'down' | null =
          visibleDropSlot !== null
            ? originalIndex === visibleDropSlot - 1
              ? 'up'
              : originalIndex === visibleDropSlot
                ? 'down'
                : null
            : null;
        const fullBreadcrumb = formatAscpBreadcrumb(question.ascpPath);

        return (
          <div
            key={question.id}
            ref={(el) => {
              if (el) {
                questionRowRefs.current.set(originalIndex, el);
                questionRowElByIdRef.current.set(question.id, el);
              } else {
                questionRowRefs.current.delete(originalIndex);
                questionRowElByIdRef.current.delete(question.id);
              }
            }}
            onMouseMove={(e) => {
              if (isDraggingAny || questionSort !== null) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const pos: 'above' | 'below' =
                rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
              outlineHoverInsertStore.set(`flat:${question.id}`, pos);
            }}
            onMouseLeave={() => {
              outlineHoverInsertStore.clearIfKey(`flat:${question.id}`);
            }}
            className="group/insert-root relative"
          >
            <SubscribedOutlineHoverInsert
              store={outlineHoverInsertStore}
              insertKey={`flat:${question.id}`}
              position="above"
              allowSection={Boolean(onAddQuizSection)}
              allowGroup={Boolean(onAddQuizGroup)}
              onInsertSection={
                onAddQuizSection
                  ? () => void onAddQuizSection(managedQuiz.id, originalIndex)
                  : undefined
              }
              onInsertGroup={
                onAddQuizGroup
                  ? () => void onAddQuizGroup(managedQuiz.id, null, originalIndex)
                  : undefined
              }
              hoverGroup="root"
              hidden={isDraggingAny || questionSort !== null}
              ariaLabel={`Insert section or group before question #${originalIndex + 1}`}
            />
            <SubscribedOutlineHoverInsert
              store={outlineHoverInsertStore}
              insertKey={`flat:${question.id}`}
              position="below"
              allowSection={Boolean(onAddQuizSection)}
              allowGroup={Boolean(onAddQuizGroup)}
              onInsertSection={
                onAddQuizSection
                  ? () => void onAddQuizSection(managedQuiz.id, originalIndex + 1)
                  : undefined
              }
              onInsertGroup={
                onAddQuizGroup
                  ? () => void onAddQuizGroup(managedQuiz.id, null, originalIndex + 1)
                  : undefined
              }
              hoverGroup="root"
              hidden={isDraggingAny || questionSort !== null}
              ariaLabel={`Insert section or group after question #${originalIndex + 1}`}
            />
            {showTopIndicator && <DropIndicatorLine position="before" compact />}
            {showBottomIndicator && <DropIndicatorLine position="after" compact />}

            <div
              ref={(el) => {
                if (el) {
                  activeRowTargetByIdRef.current.set(question.id, {
                    el,
                    variant: 'editable',
                    isDragged: isDraggedRow,
                  });
                } else {
                  activeRowTargetByIdRef.current.delete(question.id);
                }
              }}
              role="button"
              tabIndex={0}
              data-draggable={canDragList ? 'true' : 'false'}
              data-drop-squish={squishDirection ?? undefined}
              aria-current={isActiveQuestion ? 'true' : undefined}
              data-active-question={isActiveQuestion ? 'true' : undefined}
              aria-label={`Question ${originalIndex + 1}: ${categoryCode} | ${leafLabel}`}
              title={
                canDragList
                  ? `${fullBreadcrumb} — Click to inspect, drag to reorder`
                  : `${fullBreadcrumb} — Click to inspect`
              }
              onPointerDown={(e) => {
                startFlatPointerDrag(e, originalIndex, {
                  slotLabel: String(originalIndex + 1),
                  label: `${categoryCode} | ${leafLabel}`,
                  bloomShort: bloomMeta.short,
                  difficulty: question.difficulty,
                });
              }}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                onInspectQuestion?.(managedQuiz.id, question, originalIndex);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onInspectQuestion?.(managedQuiz.id, question, originalIndex);
                }
              }}
              className={cn(
                'group relative flex items-center gap-1 rounded-lg border px-1 py-1.5 text-left transition-[transform,background-color,border-color,opacity] duration-[260ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none',
                canDragList
                  ? isDraggingAny
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : 'cursor-pointer',
                isActiveQuestion && !isDraggedRow
                  ? 'border-[var(--cream-border)] bg-[var(--cream-surface-soft)] shadow-2xs'
                  : 'border-[var(--border-color)] bg-[var(--bg-primary)]/40',
                !isDraggingAny && 'hover:bg-[var(--cream-surface-soft)]',
                isDraggedRow && 'opacity-40 border-dashed',
                squishDirection === 'up' && 'origin-top scale-y-[0.88] motion-reduce:transform-none',
                squishDirection === 'down' &&
                  'origin-bottom scale-y-[0.88] motion-reduce:transform-none',
              )}
            >
              <div className="flex w-7 shrink-0 items-center justify-center gap-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                {canDragList && (
                  <GripVertical
                    className={cn(
                      'hidden h-3 w-3 shrink-0 opacity-60',
                      isDraggedRow ? 'block' : !isDraggingAny && 'group-hover:block',
                    )}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={cn(
                    isDraggedRow && 'hidden',
                    canDragList && !isDraggingAny && 'group-hover:hidden',
                  )}
                >
                  {originalIndex + 1}
                </span>
              </div>

              <div className="flex min-w-0 flex-1 items-center gap-1">
                <span className="shrink-0 text-[11px] font-medium text-[var(--text-primary)]">
                  {categoryCode}
                </span>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-[10px] text-[var(--text-secondary)]/50"
                >
                  |
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {leafLabel}
                </span>
              </div>

              <div className="flex w-11 shrink-0 items-center justify-center">
                <span
                  title={bloomMeta.label}
                  className="text-center text-[11px] font-medium text-[var(--text-primary)]"
                >
                  {bloomMeta.short}
                </span>
              </div>

              <div className="w-9 shrink-0 pr-1 text-right text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                {question.difficulty}
              </div>

              {onRemoveQuestionFromQuiz && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onRemoveQuestionFromQuiz(managedQuiz.id, question.id);
                  }}
                  aria-label={`Remove question ${originalIndex + 1}`}
                  title="Remove from quiz"
                  className={cn(
                    'absolute right-1 top-1/2 -translate-y-1/2 flex h-6 w-7 items-center justify-center rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] text-rose-600 shadow-xs opacity-0 transition-opacity hover:bg-rose-50 hover:text-rose-700 focus-visible:opacity-100 dark:text-rose-400 dark:hover:bg-rose-950/60 cursor-pointer',
                    isDraggingAny ? 'pointer-events-none' : 'group-hover:opacity-100',
                  )}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

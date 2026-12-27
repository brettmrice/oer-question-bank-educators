import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  Layers,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { DropIndicatorLine } from '@/components/QuizStructureControls';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type {
  QuizGroupNode,
  QuizNumberingMap,
  QuizSectionNode,
  QuizStructure,
} from '@/lib/quizStructure';
import { BLOOM_META, cn, formatAscpBreadcrumb } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';
import { SubscribedOutlineHoverInsert, type OutlineHoverInsertStore } from './stores';
import {
  getCategoryCode,
  type ActiveRowEntry,
  type OutlineDragPayload,
  type OutlineDropTarget,
  type OutlineTargetEntry,
  type QuestionSortState,
} from './types';

interface StructuredOutlineListProps {
  managedQuiz: QuizWorkspaceRecord;
  normalizedManagedStructure: QuizStructure;
  managedNumbering: QuizNumberingMap | null;
  managedQuestionsById: Map<string, QuestionRecord>;
  managedFlatIndexById: Map<string, number>;
  outlineListRef: React.RefObject<HTMLDivElement | null>;
  outlineTargetRefs: React.MutableRefObject<Map<string, OutlineTargetEntry>>;
  questionRowElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  containerHeaderElByIdRef: React.MutableRefObject<Map<string, HTMLElement>>;
  activeRowTargetByIdRef: React.MutableRefObject<Map<string, ActiveRowEntry>>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  outlineHoverInsertStore: OutlineHoverInsertStore;
  outlineDropIndicator: OutlineDropTarget | null;
  isOutlineDragging: boolean;
  draggedOutlineKey: string | null;
  questionSort: QuestionSortState;
  canDragStructured: boolean;
  activeQuizQuestionId: string | null;
  activeQuizGroupId: string | null;
  collapsedOutlineIds: Set<string>;
  onToggleOutlineCollapsed: (id: string) => void;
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
  onInspectQuestion?: (quizId: string, question: QuestionRecord, index: number) => void;
  onAddQuizSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddQuizGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onRemoveQuestionFromQuiz?: (quizId: string, questionId: string) => void | Promise<void>;
}

export function StructuredOutlineList({
  managedQuiz,
  normalizedManagedStructure,
  managedNumbering,
  managedQuestionsById,
  managedFlatIndexById,
  outlineListRef,
  outlineTargetRefs,
  questionRowElByIdRef,
  containerHeaderElByIdRef,
  activeRowTargetByIdRef,
  suppressNextClickRef,
  outlineHoverInsertStore,
  outlineDropIndicator,
  isOutlineDragging,
  draggedOutlineKey,
  questionSort,
  canDragStructured,
  activeQuizQuestionId,
  activeQuizGroupId,
  collapsedOutlineIds,
  onToggleOutlineCollapsed,
  startOutlinePointerDrag,
  onInspectQuestion,
  onAddQuizSection,
  onAddQuizGroup,
  onRemoveQuestionFromQuiz,
}: StructuredOutlineListProps): React.ReactElement {
  const renderOutlineQuestionRow = (
    q: QuestionRecord,
    sectionId: string | null,
    groupId: string | null,
    cIdx: number,
    nestedIndent: number,
  ) => {
    const flatIndex = managedFlatIndexById.get(q.id) ?? -1;
    const categoryCode = getCategoryCode(q);
    const leafLabel = q.leafTopic || q.ascpSubtopic || q.topicName;
    const bloomMeta = BLOOM_META[q.bloomLevel] ?? {
      label: q.bloomLevel,
      short: q.bloomLevel,
    };
    const slotLabel = managedNumbering?.byQuestionId[q.id]?.label ?? String(flatIndex + 1);
    const rowDropKey = `oq:${q.id}`;
    const activeDrop =
      outlineDropIndicator?.anchorKey === rowDropKey ? outlineDropIndicator : null;
    const isTopLevelQuestion = sectionId === null && groupId === null;
    const isSectionChildQuestion = sectionId !== null && groupId === null;
    const qInsertKey = `oq:${q.id}`;
    const isDraggedOutlineRow = draggedOutlineKey === rowDropKey;
    const isActiveQuestion = activeQuizQuestionId === q.id;
    const squishDirection: 'up' | 'down' | null =
      outlineDropIndicator &&
      (outlineDropIndicator.position === 'before' || outlineDropIndicator.position === 'after') &&
      outlineDropIndicator.slotIndex !== undefined &&
      outlineDropIndicator.sectionId === sectionId &&
      outlineDropIndicator.groupId === groupId
        ? cIdx === outlineDropIndicator.slotIndex - 1
          ? 'up'
          : cIdx === outlineDropIndicator.slotIndex
            ? 'down'
            : null
        : null;

    return (
      <div
        key={q.id}
        ref={(el) => {
          if (el) {
            outlineTargetRefs.current.set(rowDropKey, {
              el,
              kind: 'question',
              anchorKey: rowDropKey,
              sectionId,
              groupId,
              index: cIdx,
            });
            questionRowElByIdRef.current.set(q.id, el);
          } else {
            outlineTargetRefs.current.delete(rowDropKey);
            questionRowElByIdRef.current.delete(q.id);
          }
        }}
        onMouseMove={(e) => {
          if (isOutlineDragging || questionSort !== null) return;
          if (!isTopLevelQuestion && !isSectionChildQuestion) return;
          if (isSectionChildQuestion) e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'above' | 'below' =
            rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
          outlineHoverInsertStore.set(qInsertKey, pos);
        }}
        onMouseLeave={() => {
          outlineHoverInsertStore.clearIfKey(qInsertKey);
        }}
        style={nestedIndent > 0 ? { marginLeft: nestedIndent * 10 } : undefined}
        className={cn(
          'relative',
          isTopLevelQuestion && 'group/insert-root',
          isSectionChildQuestion && 'group/insert-sec',
        )}
      >
        {(isTopLevelQuestion || isSectionChildQuestion) && (
          <>
            <SubscribedOutlineHoverInsert
              store={outlineHoverInsertStore}
              insertKey={qInsertKey}
              position="above"
              allowSection={isTopLevelQuestion && Boolean(onAddQuizSection)}
              allowGroup={Boolean(onAddQuizGroup)}
              onInsertSection={
                isTopLevelQuestion && onAddQuizSection
                  ? () => void onAddQuizSection(managedQuiz.id, cIdx)
                  : undefined
              }
              onInsertGroup={
                onAddQuizGroup
                  ? () => void onAddQuizGroup(managedQuiz.id, sectionId, cIdx)
                  : undefined
              }
              hoverGroup={isTopLevelQuestion ? 'root' : 'sec'}
              hidden={isOutlineDragging || questionSort !== null}
              ariaLabel={`Insert ${isTopLevelQuestion ? 'section or group' : 'group'} before question #${slotLabel}`}
            />
            <SubscribedOutlineHoverInsert
              store={outlineHoverInsertStore}
              insertKey={qInsertKey}
              position="below"
              allowSection={isTopLevelQuestion && Boolean(onAddQuizSection)}
              allowGroup={Boolean(onAddQuizGroup)}
              onInsertSection={
                isTopLevelQuestion && onAddQuizSection
                  ? () => void onAddQuizSection(managedQuiz.id, cIdx + 1)
                  : undefined
              }
              onInsertGroup={
                onAddQuizGroup
                  ? () => void onAddQuizGroup(managedQuiz.id, sectionId, cIdx + 1)
                  : undefined
              }
              hoverGroup={isTopLevelQuestion ? 'root' : 'sec'}
              hidden={isOutlineDragging || questionSort !== null}
              ariaLabel={`Insert ${isTopLevelQuestion ? 'section or group' : 'group'} after question #${slotLabel}`}
            />
          </>
        )}
        {activeDrop && <DropIndicatorLine position={activeDrop.position} compact />}
        <div
          ref={(el) => {
            if (el) {
              activeRowTargetByIdRef.current.set(q.id, {
                el,
                variant: 'editable',
                isDragged: isDraggedOutlineRow,
              });
            } else {
              activeRowTargetByIdRef.current.delete(q.id);
            }
          }}
          role="button"
          tabIndex={0}
          data-draggable={canDragStructured ? 'true' : 'false'}
          data-drop-squish={squishDirection ?? undefined}
          aria-current={isActiveQuestion ? 'true' : undefined}
          data-active-question={isActiveQuestion ? 'true' : undefined}
          aria-label={`Question ${slotLabel}: ${categoryCode} | ${leafLabel}`}
          title={`${formatAscpBreadcrumb(q.ascpPath)} — Click to inspect`}
          onPointerDown={(e) => {
            startOutlinePointerDrag(
              e,
              {
                kind: 'question',
                questionId: q.id,
                sectionId,
                groupId,
                index: cIdx,
              },
              rowDropKey,
              {
                slotLabel,
                label: `${categoryCode} | ${leafLabel}`,
                bloomShort: bloomMeta.short,
                difficulty: q.difficulty,
              },
            );
          }}
          onClick={() => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              return;
            }
            onInspectQuestion?.(managedQuiz.id, q, flatIndex);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onInspectQuestion?.(managedQuiz.id, q, flatIndex);
            }
          }}
          className={cn(
            'group relative flex items-center gap-1 rounded-lg border px-1 py-1.5 text-left transition-[transform,background-color,border-color,opacity] duration-[260ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none',
            canDragStructured
              ? isOutlineDragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : 'cursor-pointer',
            isActiveQuestion && !isDraggedOutlineRow
              ? 'border-[var(--cream-border)] bg-[var(--cream-surface-soft)] shadow-2xs'
              : 'border-[var(--border-color)] bg-[var(--bg-primary)]/40',
            !isOutlineDragging && 'hover:bg-[var(--cream-surface-soft)]',
            isDraggedOutlineRow && 'opacity-40 border-dashed',
            squishDirection === 'up' && 'origin-top scale-y-[0.88] motion-reduce:transform-none',
            squishDirection === 'down' &&
              'origin-bottom scale-y-[0.88] motion-reduce:transform-none',
          )}
        >
          <div className="flex w-7 shrink-0 items-center justify-center text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
            {canDragStructured && (
              <GripVertical
                className={cn(
                  'hidden h-3 w-3 shrink-0 opacity-60',
                  isDraggedOutlineRow ? 'block' : !isOutlineDragging && 'group-hover:block',
                )}
                aria-hidden="true"
              />
            )}
            <span
              className={cn(
                isDraggedOutlineRow && 'hidden',
                canDragStructured && !isOutlineDragging && 'group-hover:hidden',
              )}
            >
              {slotLabel}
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
            {q.difficulty}
          </div>
          {onRemoveQuestionFromQuiz && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onRemoveQuestionFromQuiz(managedQuiz.id, q.id);
              }}
              aria-label={`Remove question ${slotLabel}`}
              title="Remove from quiz"
              className={cn(
                'absolute right-1 top-1/2 -translate-y-1/2 flex h-6 w-7 items-center justify-center rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] text-rose-600 shadow-xs opacity-0 transition-opacity hover:bg-rose-50 hover:text-rose-700 focus-visible:opacity-100 cursor-pointer',
                isOutlineDragging ? 'pointer-events-none' : 'group-hover:opacity-100',
              )}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderOutlineGroup = (
    group: QuizGroupNode,
    sectionId: string | null,
    cIdx: number,
    nestedIndent: number,
  ) => {
    const isCollapsed = collapsedOutlineIds.has(group.id);
    const gNum = managedNumbering?.byGroupId[group.id];
    const slot = gNum?.slotLabel ?? '—';
    const grpDropKey = `og:${group.id}`;
    const activeDrop =
      outlineDropIndicator?.anchorKey === grpDropKey ? outlineDropIndicator : null;
    const isTopLevelGroup = sectionId === null;
    const grpInsertKey = `og:${group.id}`;

    return (
      <div
        key={group.id}
        onMouseMove={(e) => {
          if (isOutlineDragging || questionSort !== null) return;
          if (!isTopLevelGroup) e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'above' | 'below' =
            rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
          outlineHoverInsertStore.set(grpInsertKey, pos);
        }}
        onMouseLeave={() => {
          outlineHoverInsertStore.clearIfKey(grpInsertKey);
        }}
        className={cn(
          'relative flex flex-col gap-1.5',
          isTopLevelGroup ? 'group/insert-root' : 'group/insert-sec',
        )}
      >
        <SubscribedOutlineHoverInsert
          store={outlineHoverInsertStore}
          insertKey={grpInsertKey}
          position="above"
          allowSection={isTopLevelGroup && Boolean(onAddQuizSection)}
          allowGroup={Boolean(onAddQuizGroup)}
          onInsertSection={
            isTopLevelGroup && onAddQuizSection
              ? () => void onAddQuizSection(managedQuiz.id, cIdx)
              : undefined
          }
          onInsertGroup={
            onAddQuizGroup
              ? () => void onAddQuizGroup(managedQuiz.id, sectionId, cIdx)
              : undefined
          }
          hoverGroup={isTopLevelGroup ? 'root' : 'sec'}
          hidden={isOutlineDragging || questionSort !== null}
          ariaLabel={`Insert ${isTopLevelGroup ? 'section or group' : 'group'} before group #${slot}`}
        />
        <SubscribedOutlineHoverInsert
          store={outlineHoverInsertStore}
          insertKey={grpInsertKey}
          position="below"
          allowSection={isTopLevelGroup && Boolean(onAddQuizSection)}
          allowGroup={Boolean(onAddQuizGroup)}
          onInsertSection={
            isTopLevelGroup && onAddQuizSection
              ? () => void onAddQuizSection(managedQuiz.id, cIdx + 1)
              : undefined
          }
          onInsertGroup={
            onAddQuizGroup
              ? () => void onAddQuizGroup(managedQuiz.id, sectionId, cIdx + 1)
              : undefined
          }
          hoverGroup={isTopLevelGroup ? 'root' : 'sec'}
          hidden={isOutlineDragging || questionSort !== null}
          ariaLabel={`Insert ${isTopLevelGroup ? 'section or group' : 'group'} after group #${slot}`}
        />
        <div
          ref={(el) => {
            if (el) {
              outlineTargetRefs.current.set(grpDropKey, {
                el,
                kind: 'group',
                anchorKey: grpDropKey,
                sectionId,
                groupId: group.id,
                index: cIdx,
                isCollapsed,
              });
              containerHeaderElByIdRef.current.set(group.id, el);
            } else {
              outlineTargetRefs.current.delete(grpDropKey);
              containerHeaderElByIdRef.current.delete(group.id);
            }
          }}
          aria-current={activeQuizGroupId === group.id ? 'true' : undefined}
          data-active-group={activeQuizGroupId === group.id ? 'true' : undefined}
          onPointerDown={(e) => {
            startOutlinePointerDrag(
              e,
              {
                kind: 'group',
                groupId: group.id,
                sectionId,
                index: cIdx,
              },
              grpDropKey,
              {
                slotLabel: `#${slot}`,
                label: group.title || 'Group',
              },
            );
          }}
          style={nestedIndent > 0 ? { marginLeft: nestedIndent * 10 } : undefined}
          className={cn(
            'relative flex items-center gap-1 rounded-md border px-1.5 py-1.5 text-[11px] transition-colors',
            activeQuizGroupId === group.id
              ? 'border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-2xs ring-1 ring-indigo-500/25'
              : 'border-[var(--border-color)] border-l-[3px] border-l-indigo-400/75 dark:border-l-indigo-400/70 bg-[var(--bg-surface)] hover:bg-[var(--bg-primary)]/70',
            canDragStructured && (isOutlineDragging ? 'cursor-grabbing' : 'cursor-grab'),
            draggedOutlineKey === grpDropKey && 'opacity-40 border-dashed',
            activeDrop?.position === 'inside' && 'bg-indigo-100/75 dark:bg-indigo-900/50',
          )}
        >
          {(activeDrop?.position === 'before' || activeDrop?.position === 'after') && (
            <DropIndicatorLine position={activeDrop.position} compact />
          )}
          {group.questionIds.length > 0 && (
            <button
              type="button"
              onClick={() => onToggleOutlineCollapsed(group.id)}
              aria-expanded={!isCollapsed}
              aria-label={`Toggle group ${group.title || `#${slot}`}`}
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <Layers className="h-3 w-3" aria-hidden="true" />
          </span>
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              activeQuizGroupId === group.id
                ? 'font-semibold text-[var(--text-primary)]'
                : 'font-medium text-[var(--text-primary)]',
            )}
          >
            {group.title || 'Group'}
          </span>
          <span className="font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
            #{slot}
          </span>
        </div>
        {activeDrop?.position === 'inside' && (
          <div style={nestedIndent >= 0 ? { marginLeft: (nestedIndent + 1) * 10 } : undefined}>
            <DropIndicatorLine position="inside" compact />
          </div>
        )}
        {!isCollapsed &&
          group.questionIds.map((qid, gIdx) => {
            const q = managedQuestionsById.get(qid);
            return q
              ? renderOutlineQuestionRow(q, sectionId, group.id, gIdx, nestedIndent + 1)
              : null;
          })}
      </div>
    );
  };

  const renderOutlineSection = (section: QuizSectionNode, rootIdx: number) => {
    const isCollapsed = collapsedOutlineIds.has(section.id);
    const secDropKey = `os:${section.id}`;
    const activeDrop =
      outlineDropIndicator?.anchorKey === secDropKey ? outlineDropIndicator : null;
    const secInsertKey = `os:${section.id}`;

    return (
      <div
        key={section.id}
        onMouseMove={(e) => {
          if (isOutlineDragging || questionSort !== null || isCollapsed) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.height > 0 && e.clientY >= rect.bottom - 10) {
            outlineHoverInsertStore.set(secInsertKey, 'below');
          } else {
            outlineHoverInsertStore.clearIfKey(secInsertKey);
          }
        }}
        onMouseLeave={() => {
          outlineHoverInsertStore.clearIfKey(secInsertKey);
        }}
        className="relative flex flex-col gap-1.5"
      >
        <SubscribedOutlineHoverInsert
          store={outlineHoverInsertStore}
          insertKey={secInsertKey}
          position="above"
          allowSection={Boolean(onAddQuizSection)}
          allowGroup={Boolean(onAddQuizGroup)}
          onInsertSection={
            onAddQuizSection ? () => void onAddQuizSection(managedQuiz.id, rootIdx) : undefined
          }
          onInsertGroup={
            onAddQuizGroup ? () => void onAddQuizGroup(managedQuiz.id, null, rootIdx) : undefined
          }
          hoverGroup="root"
          hidden={isOutlineDragging || questionSort !== null}
          ariaLabel={`Insert section or group before section ${section.title}`}
        />
        <SubscribedOutlineHoverInsert
          store={outlineHoverInsertStore}
          insertKey={secInsertKey}
          position="below"
          allowSection={Boolean(onAddQuizSection)}
          allowGroup={Boolean(onAddQuizGroup)}
          onInsertSection={
            onAddQuizSection ? () => void onAddQuizSection(managedQuiz.id, rootIdx + 1) : undefined
          }
          onInsertGroup={
            onAddQuizGroup
              ? () => void onAddQuizGroup(managedQuiz.id, null, rootIdx + 1)
              : undefined
          }
          hoverGroup="root"
          hidden={isOutlineDragging || questionSort !== null}
          ariaLabel={`Insert section or group after section ${section.title}`}
        />
        <div
          className="group/insert-root relative"
          onMouseMove={(e) => {
            if (isOutlineDragging || questionSort !== null) return;
            e.stopPropagation();
            if (isCollapsed) {
              const rect = e.currentTarget.getBoundingClientRect();
              const pos: 'above' | 'below' =
                rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
              outlineHoverInsertStore.set(secInsertKey, pos);
            } else {
              outlineHoverInsertStore.set(secInsertKey, 'above');
            }
          }}
        >
          <div
            ref={(el) => {
              if (el) {
                outlineTargetRefs.current.set(secDropKey, {
                  el,
                  kind: 'section',
                  anchorKey: secDropKey,
                  sectionId: section.id,
                  groupId: null,
                  index: rootIdx,
                  isCollapsed,
                });
                containerHeaderElByIdRef.current.set(section.id, el);
              } else {
                outlineTargetRefs.current.delete(secDropKey);
                containerHeaderElByIdRef.current.delete(section.id);
              }
            }}
            onPointerDown={(e) => {
              startOutlinePointerDrag(
                e,
                {
                  kind: 'section',
                  sectionId: section.id,
                  index: rootIdx,
                },
                secDropKey,
                {
                  label: section.title,
                },
              );
            }}
            className={cn(
              'relative flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] font-semibold',
              canDragStructured && (isOutlineDragging ? 'cursor-grabbing' : 'cursor-grab'),
              draggedOutlineKey === secDropKey && 'opacity-40 border-dashed',
              activeDrop?.position === 'inside' && 'bg-indigo-50/75 dark:bg-indigo-950/40',
            )}
          >
            {(activeDrop?.position === 'before' || activeDrop?.position === 'after') && (
              <DropIndicatorLine position={activeDrop.position} compact />
            )}
            <button
              type="button"
              onClick={() => onToggleOutlineCollapsed(section.id)}
              aria-expanded={!isCollapsed}
              aria-label={`Toggle section ${section.title}`}
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
            <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
              {section.title}
            </span>
            {section.shuffle && (
              <Shuffle
                className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400"
                aria-label="Shuffled"
              />
            )}
          </div>
        </div>
        {activeDrop?.position === 'inside' && (
          <div style={{ marginLeft: 10 }}>
            <DropIndicatorLine position="inside" compact />
          </div>
        )}
        {!isCollapsed &&
          section.items.map((child, cIdx) => {
            if (child.type === 'group') {
              return renderOutlineGroup(child, section.id, cIdx, 1);
            }
            const q = managedQuestionsById.get(child.questionId);
            return q ? renderOutlineQuestionRow(q, section.id, null, cIdx, 1) : null;
          })}
      </div>
    );
  };

  return (
    <div ref={outlineListRef} className="relative flex flex-1 flex-col gap-1.5 px-2 py-4">
      {normalizedManagedStructure.items.map((item, rootIdx) => {
        if (item.type === 'section') {
          return renderOutlineSection(item, rootIdx);
        }
        if (item.type === 'group') {
          return renderOutlineGroup(item, null, rootIdx, 0);
        }
        const q = managedQuestionsById.get(item.questionId);
        return q ? renderOutlineQuestionRow(q, null, null, rootIdx, 0) : null;
      })}
    </div>
  );
}

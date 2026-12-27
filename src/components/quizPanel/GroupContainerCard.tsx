import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GripVertical,
  Layers,
  Loader2,
  Pencil,
  Shuffle,
  X,
} from 'lucide-react';
import { QuestionCard, type QuestionCardProps } from '@/components/QuestionCard';
import {
  ContainerDeleteMenu,
  GroupSimilarVariantsPicker,
  QuizMoveTargetMenu,
} from '@/components/QuizStructureControls';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { Badge, Button, Input } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  isPoolBackedGroup,
  resolveGroupPoolSize,
  type QuizContainerRef,
  type QuizGroupNode,
  type QuizNumberingMap,
  type QuizSectionNode,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';
import { SubscribedDropIndicator, SubscribedQuizInsertLine } from './stores';
import type {
  DragPayload,
  HoveredInsertStore,
  ManagedQuestionContainerInfo,
  PanelDropIndicatorStore,
  PanelTargetEntry,
} from './types';

export interface GroupContainerCardProps {
  quiz: QuizWorkspaceRecord;
  group: QuizGroupNode;
  sectionId: string | null;
  containerIndex: number;
  containerTotal: number;
  numbering: QuizNumberingMap | null;
  manifest: ManifestData | null;
  questionCardProps: Omit<
    QuestionCardProps,
    | 'question'
    | 'isFocused'
    | 'quizPosition'
    | 'isHighlighted'
    | 'highlightFadeMs'
    | 'collapsed'
    | 'onToggleCollapsed'
  >;
  questionsById: Map<string, QuestionRecord>;
  quizFlatIndexById: Map<string, number>;
  sectionsList: QuizSectionNode[];
  activeTopicFilter: QuizTopicFilter | null;
  matchesTopic: (q: QuestionRecord) => boolean;
  canDrag: boolean;
  isCollapsed: boolean;
  isEditingTitle: boolean;
  groupTitleDraft: string;
  setGroupTitleDraft: React.Dispatch<React.SetStateAction<string>>;
  setEditingGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  commitGroupTitle: (grp: QuizGroupNode) => void;
  variantsPickerGroupId: string | null;
  setVariantsPickerGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  convertPickerGroupId: string | null;
  setConvertPickerGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  convertingGroupId: string | null;
  poolSamples: QuestionRecord[];
  poolLoading: boolean;
  poolErr?: string;
  onToggleContainerCollapsed: (id: string) => void;
  onTogglePoolGroupExpanded: (group: QuizGroupNode) => void;
  onLoadPoolGroupSample: (group: QuizGroupNode) => Promise<void>;
  onConvertPoolClick: (groupId: string, multiplier: 1 | 2 | 3) => Promise<void>;
  onAddSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onUpdateGroup?: (
    quizId: string,
    groupId: string,
    patch: { title?: string; pickCount?: number; points?: number },
  ) => void | Promise<void>;
  onDeleteGroup?: (
    quizId: string,
    groupId: string,
    mode: 'keep_items' | 'delete_items',
  ) => void | Promise<void>;
  onMoveGroup?: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => void | Promise<void>;
  onReorderContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onAddVariantsToGroup?: (
    quizId: string,
    groupId: string,
    variantIds: string[],
  ) => void | Promise<void>;
  onConvertPoolGroupToFixed?: (
    quizId: string,
    groupId: string,
    multiplier: 1 | 2 | 3,
  ) => void | Promise<void>;
  panelTargetRefs: React.MutableRefObject<Map<string, PanelTargetEntry>>;
  isDraggingAnyRef: React.MutableRefObject<boolean>;
  hoveredInsertStore: HoveredInsertStore;
  dropIndicatorStore: PanelDropIndicatorStore;
  startPanelPointerDrag: (
    e: React.PointerEvent<HTMLElement>,
    payload: DragPayload,
    draggedKey: string,
    previewLabel: string,
  ) => void;
  renderManagedQuestion: (
    question: QuestionRecord,
    containerInfo: ManagedQuestionContainerInfo,
  ) => React.ReactElement;
}

export function GroupContainerCard({
  quiz,
  group,
  sectionId,
  containerIndex,
  containerTotal,
  numbering,
  manifest,
  questionCardProps,
  questionsById,
  quizFlatIndexById,
  sectionsList,
  activeTopicFilter,
  matchesTopic,
  canDrag,
  isCollapsed,
  isEditingTitle,
  groupTitleDraft,
  setGroupTitleDraft,
  setEditingGroupId,
  commitGroupTitle,
  variantsPickerGroupId,
  setVariantsPickerGroupId,
  convertPickerGroupId,
  setConvertPickerGroupId,
  convertingGroupId,
  poolSamples,
  poolLoading,
  poolErr,
  onToggleContainerCollapsed,
  onTogglePoolGroupExpanded,
  onLoadPoolGroupSample,
  onConvertPoolClick,
  onAddSection,
  onAddGroup,
  onUpdateGroup,
  onDeleteGroup,
  onMoveGroup,
  onReorderContainerItem,
  onAddVariantsToGroup,
  onConvertPoolGroupToFixed,
  panelTargetRefs,
  isDraggingAnyRef,
  hoveredInsertStore,
  dropIndicatorStore,
  startPanelPointerDrag,
  renderManagedQuestion,
}: GroupContainerCardProps): React.ReactElement | null {
  const isPoolBacked = isPoolBackedGroup(group);
  const groupNum = numbering?.byGroupId[group.id];
  const resolvedQuestions = group.questionIds
    .map((id) => questionsById.get(id))
    .filter((q): q is QuestionRecord => Boolean(q));
  const visibleGroupQuestions = resolvedQuestions.filter(matchesTopic);

  if (activeTopicFilter) {
    if (isPoolBacked) {
      const targetDisc = activeTopicFilter.key.startsWith('disc:')
        ? activeTopicFilter.key.slice('disc:'.length)
        : null;
      if (targetDisc && group.poolQuery?.disciplineCode !== targetDisc) {
        return null;
      }
    } else if (visibleGroupQuestions.length === 0) {
      return null;
    }
  }

  const slotLabel = groupNum?.slotLabel ?? '—';
  const poolSize = resolveGroupPoolSize(group, manifest ?? questionCardProps.manifest);
  const pickerOpen = !isPoolBacked && variantsPickerGroupId === group.id;
  const convertOpen = isPoolBacked && convertPickerGroupId === group.id;
  const isConverting = convertingGroupId === group.id;
  const anchorKey = `grp:${group.id}`;
  const isTopLevelGroup = sectionId === null;
  const grpInsertKey = `grp:${group.id}`;

  return (
    <div
      data-quiz-group-id={group.id}
      data-draggable={canDrag ? 'true' : 'false'}
      ref={(el) => {
        if (el) {
          panelTargetRefs.current.set(anchorKey, {
            el,
            kind: 'group',
            anchorKey,
            sectionId,
            groupId: group.id,
            index: containerIndex,
            isCollapsed,
            isPoolBacked,
          });
        } else {
          panelTargetRefs.current.delete(anchorKey);
        }
      }}
      onMouseMove={(e) => {
        if (isDraggingAnyRef.current || activeTopicFilter) return;
        if (!isTopLevelGroup) e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const pos: 'above' | 'below' =
          rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
        hoveredInsertStore.set({ key: grpInsertKey, position: pos });
      }}
      onMouseLeave={() => {
        hoveredInsertStore.clearKey(grpInsertKey);
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement | null)?.closest('[data-quiz-question-id]')) return;
        startPanelPointerDrag(
          e,
          {
            kind: 'group',
            groupId: group.id,
            sectionId,
            index: containerIndex,
          },
          anchorKey,
          group.title || `Group #${slotLabel}`,
        );
      }}
      className={cn(
        'relative rounded-xl border border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-xs transition-[colors,shadow,opacity] data-[dragged-item=true]:opacity-40 data-[drop-inside=true]:bg-indigo-50/80 dark:data-[drop-inside=true]:bg-indigo-950/40 data-[drop-inside=true]:ring-2 data-[drop-inside=true]:ring-indigo-400/70 dark:data-[drop-inside=true]:ring-indigo-500/60',
        isTopLevelGroup ? 'group/insert-root' : 'group/insert-sec',
      )}
    >
      <SubscribedQuizInsertLine
        insertKey={grpInsertKey}
        store={hoveredInsertStore}
        position="above"
        allowSection={isTopLevelGroup && Boolean(onAddSection)}
        allowGroup={Boolean(onAddGroup)}
        onInsertSection={
          isTopLevelGroup && onAddSection
            ? () => void onAddSection(quiz.id, containerIndex)
            : undefined
        }
        onInsertGroup={
          onAddGroup ? () => void onAddGroup(quiz.id, sectionId, containerIndex) : undefined
        }
        hoverGroup={isTopLevelGroup ? 'root' : 'sec'}
        hidden={Boolean(activeTopicFilter)}
        ariaLabel={`Insert ${isTopLevelGroup ? 'section or group' : 'group'} before ${group.title || `group #${slotLabel}`}`}
      />
      <SubscribedQuizInsertLine
        insertKey={grpInsertKey}
        store={hoveredInsertStore}
        position="below"
        allowSection={isTopLevelGroup && Boolean(onAddSection)}
        allowGroup={Boolean(onAddGroup)}
        onInsertSection={
          isTopLevelGroup && onAddSection
            ? () => void onAddSection(quiz.id, containerIndex + 1)
            : undefined
        }
        onInsertGroup={
          onAddGroup ? () => void onAddGroup(quiz.id, sectionId, containerIndex + 1) : undefined
        }
        hoverGroup={isTopLevelGroup ? 'root' : 'sec'}
        hidden={Boolean(activeTopicFilter)}
        ariaLabel={`Insert ${isTopLevelGroup ? 'section or group' : 'group'} after ${group.title || `group #${slotLabel}`}`}
      />
      <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="edge" />
      <div
        className={cn(
          (!isCollapsed || pickerOpen) &&
            'sticky top-0 z-20 -ml-[3px] -mr-[1px] -mt-[1px] bg-[var(--bg-primary)]',
        )}
      >
        <div
          className={cn(
            'flex flex-col gap-2 bg-[var(--bg-surface)] px-3 py-2.5',
            !isCollapsed || pickerOpen
              ? 'rounded-t-xl border border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 shadow-xs'
              : 'rounded-tr-[11px] rounded-br-[11px]',
            canDrag && 'cursor-grab group-data-[panel-dragging=true]/quiz-panel:cursor-grabbing',
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {canDrag && (
              <GripVertical
                className="h-3.5 w-3.5 shrink-0 text-indigo-500/70 cursor-grab"
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              onClick={() =>
                isPoolBacked
                  ? onTogglePoolGroupExpanded(group)
                  : onToggleContainerCollapsed(group.id)
              }
              aria-expanded={!isCollapsed}
              aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} group ${group.title || `#${slotLabel}`}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <Badge variant="accent" className="shrink-0 font-mono text-[11px] tabular-nums">
              #{slotLabel}
            </Badge>
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            </span>

            {isEditingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitGroupTitle(group);
                }}
                className="flex min-w-0 flex-1 items-center gap-1"
              >
                <Input
                  autoFocus
                  aria-label="Group title"
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  onBlur={() => commitGroupTitle(group)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditingGroupId(null);
                    }
                  }}
                  placeholder="Random Group title (optional)..."
                  className="h-7 min-w-[140px] flex-1 text-xs"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label="Save group title"
                >
                  <Check className="h-3.5 w-3.5" />
                </Button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setGroupTitleDraft(group.title ?? '');
                  setEditingGroupId(group.id);
                }}
                title="Click to rename group"
                className="group/title inline-flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-0.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                <span className="truncate">{group.title || 'Random Question Group'}</span>
                <Pencil
                  className="h-3 w-3 shrink-0 opacity-0 group-hover/title:opacity-70"
                  aria-hidden="true"
                />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-color)]/60 pt-2 pl-6">
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/70 px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                <span>Pick</span>
                <input
                  type="number"
                  min={1}
                  value={group.pickCount}
                  aria-label={`Questions to pick from ${group.title || `group #${slotLabel}`}`}
                  onChange={(e) => {
                    const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                    void onUpdateGroup?.(quiz.id, group.id, { pickCount: val });
                  }}
                  className="w-10 bg-transparent text-center font-mono font-semibold text-[var(--text-primary)] focus:outline-none"
                />
                <span className="tabular-nums">of {poolSize.toLocaleString()}</span>
              </label>

              <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/70 px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                <span>Pts</span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={group.points ?? 1}
                  aria-label={`Points per drawn question for ${group.title || `group #${slotLabel}`}`}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    if (Number.isFinite(raw) && raw > 0) {
                      void onUpdateGroup?.(quiz.id, group.id, { points: raw });
                    }
                  }}
                  className="w-11 bg-transparent text-center font-mono font-semibold text-[var(--text-primary)] focus:outline-none"
                />
              </label>

              {isPoolBacked &&
              onConvertPoolGroupToFixed &&
              (manifest || questionCardProps.manifest) ? (
                <div className="inline-flex items-center gap-1">
                  {convertOpen ? (
                    <div className="inline-flex items-center gap-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-1.5 py-0.5 text-[11px]">
                      <span className="text-[10px] font-medium text-[var(--text-secondary)]">
                        Fix:
                      </span>
                      {([1, 2, 3] as const).map((mult) => (
                        <button
                          key={mult}
                          type="button"
                          disabled={isConverting}
                          onClick={() => void onConvertPoolClick(group.id, mult)}
                          className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 cursor-pointer"
                        >
                          {isConverting ? '...' : `${mult}×`}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={isConverting}
                        onClick={() => setConvertPickerGroupId(null)}
                        aria-label="Cancel convert to fixed pool"
                        className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isConverting}
                      onClick={() => setConvertPickerGroupId(group.id)}
                      title="Sample and freeze this dynamic bank pool into an editable fixed list of questions"
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      {isConverting ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-indigo-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <GitBranch
                          className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                          aria-hidden="true"
                        />
                      )}
                      <span>Convert to fixed pool</span>
                    </Button>
                  )}
                </div>
              ) : (
                !isPoolBacked &&
                onAddVariantsToGroup && (
                  <Button
                    type="button"
                    variant={pickerOpen ? 'secondary' : 'outline'}
                    size="sm"
                    aria-expanded={pickerOpen}
                    onClick={() =>
                      setVariantsPickerGroupId((prev) => (prev === group.id ? null : group.id))
                    }
                    title="Pull similar sibling variants from the Question Bank into this pool"
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <GitBranch
                      className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span>+ Similar</span>
                  </Button>
                )
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {onMoveGroup && (
                <QuizMoveTargetMenu
                  kind="group"
                  sections={sectionsList}
                  currentSectionId={sectionId}
                  ariaLabel={`Move group ${group.title || `#${slotLabel}`}`}
                  isAtQuizTop={isTopLevelGroup && containerIndex <= 0}
                  isAtQuizBottom={isTopLevelGroup && containerIndex >= containerTotal - 1}
                  onMoveToTop={() => void onMoveGroup(quiz.id, group.id, null, 0)}
                  onMoveToBottom={() => void onMoveGroup(quiz.id, group.id, null)}
                  onMoveToTarget={(target) => {
                    void onMoveGroup(quiz.id, group.id, target.sectionId, target.index);
                  }}
                />
              )}

              {onReorderContainerItem && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={containerIndex <= 0}
                    aria-label={`Move group ${group.title || `#${slotLabel}`} up`}
                    onClick={() => {
                      const ref: QuizContainerRef = sectionId
                        ? { type: 'section', sectionId }
                        : { type: 'root' };
                      void onReorderContainerItem(
                        quiz.id,
                        ref,
                        containerIndex,
                        containerIndex - 1,
                      );
                    }}
                    className="h-7 w-7"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={containerIndex >= containerTotal - 1}
                    aria-label={`Move group ${group.title || `#${slotLabel}`} down`}
                    onClick={() => {
                      const ref: QuizContainerRef = sectionId
                        ? { type: 'section', sectionId }
                        : { type: 'root' };
                      void onReorderContainerItem(
                        quiz.id,
                        ref,
                        containerIndex,
                        containerIndex + 1,
                      );
                    }}
                    className="h-7 w-7"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </>
              )}

              {onDeleteGroup && (
                <ContainerDeleteMenu
                  kind="group"
                  itemCount={poolSize}
                  onDeleteKeepItems={() => void onDeleteGroup(quiz.id, group.id, 'keep_items')}
                  onDeleteWithItems={() => void onDeleteGroup(quiz.id, group.id, 'delete_items')}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {(!isCollapsed || pickerOpen) && (
        <div className="rounded-br-[11px] bg-[var(--bg-primary)]/60 p-3 space-y-3">
          {pickerOpen && onAddVariantsToGroup && (
            <GroupSimilarVariantsPicker
              manifest={questionCardProps.manifest ?? null}
              groupId={group.id}
              groupQuestions={resolvedQuestions}
              quizQuestionIds={quiz.questionIds}
              open={pickerOpen}
              onClose={() => setVariantsPickerGroupId(null)}
              onAddVariantsToGroup={(gid, variantIds) =>
                onAddVariantsToGroup(quiz.id, gid, variantIds)
              }
            />
          )}

          {!isCollapsed && isPoolBacked && (
            <div className="space-y-3 pl-2.5 border-l-2 border-indigo-300/70 dark:border-indigo-500/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  {poolLoading
                    ? `Sampling questions from ${poolSize.toLocaleString()} eligible items...`
                    : `Showing ${poolSamples.length} sample questions from ${poolSize.toLocaleString()} eligible (dynamic draw on Practice / Export)`}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={poolLoading || !(manifest ?? questionCardProps.manifest)}
                  onClick={() => void onLoadPoolGroupSample(group)}
                  className="h-7 px-2.5 text-xs gap-1.5"
                >
                  {poolLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Shuffle sample
                </Button>
              </div>

              {poolLoading && poolSamples.length === 0 ? (
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]/80 px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
                  Loading sample questions...
                </div>
              ) : poolErr ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                  {poolErr}
                </div>
              ) : poolSamples.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-color)] bg-[var(--bg-surface)]/80 px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
                  No sample questions available for this pool.
                </div>
              ) : (
                <div className="space-y-3">
                  {poolSamples.map((q) => (
                    <QuestionCard
                      key={q.id}
                      question={q}
                      manifest={manifest ?? questionCardProps.manifest}
                      globalReveal={questionCardProps.globalReveal}
                      onToggleGlobalReveal={questionCardProps.onToggleGlobalReveal}
                      mark={questionCardProps.getMark?.(q.id) ?? null}
                      getMark={questionCardProps.getMark}
                      onUpdateMark={questionCardProps.onUpdateMark}
                      onLoadVariants={questionCardProps.onLoadVariants}
                      onSuggestCorrection={questionCardProps.onSuggestCorrection}
                      disableQuizAndVariantActions
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {!isCollapsed && !isPoolBacked && (
            <div className="space-y-3 pl-2.5 border-l-2 border-indigo-300/70 dark:border-indigo-500/50">
              {visibleGroupQuestions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-color)] bg-[var(--bg-surface)]/80 px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
                  Empty group — drag questions here, click <strong>+ Similar</strong>, or use{' '}
                  <strong>Move</strong> on any question card.
                </div>
              ) : (() => {
                const groupIndexById = new Map(group.questionIds.map((id, idx) => [id, idx]));
                return visibleGroupQuestions.map((q) => {
                  const cIdx = groupIndexById.get(q.id) ?? -1;
                  const flatIdx = quizFlatIndexById.get(q.id) ?? -1;
                  return renderManagedQuestion(q, {
                    sectionId,
                    groupId: group.id,
                    containerIndex: cIdx,
                    containerTotal: group.questionIds.length,
                    flatIndex: flatIdx,
                    flatTotal: quiz.questionIds.length,
                  });
                });
              })()}
              <SubscribedDropIndicator
                anchorKey={anchorKey}
                store={dropIndicatorStore}
                mode="inside"
              />
            </div>
          )}
        </div>
      )}
      {isCollapsed && (
        <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="inside" />
      )}
    </div>
  );
}

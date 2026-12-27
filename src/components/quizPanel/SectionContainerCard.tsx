import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  GripVertical,
  Layers,
  Pencil,
  Shuffle,
} from 'lucide-react';
import { ContainerDeleteMenu } from '@/components/QuizStructureControls';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  isPoolBackedGroup,
  type QuizGroupNode,
  type QuizNumberingMap,
  type QuizSectionNode,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';
import { SubscribedDropIndicator, SubscribedQuizInsertLine } from './stores';
import type {
  DragPayload,
  HoveredInsertStore,
  ManagedQuestionContainerInfo,
  PanelDropIndicatorStore,
  PanelTargetEntry,
} from './types';

export interface SectionContainerCardProps {
  quiz: QuizWorkspaceRecord;
  section: QuizSectionNode;
  rootIndex: number;
  rootTotal: number;
  numbering: QuizNumberingMap | null;
  hasGroups: boolean;
  questionsById: Map<string, QuestionRecord>;
  quizFlatIndexById: Map<string, number>;
  activeTopicFilter: QuizTopicFilter | null;
  matchesTopic: (q: QuestionRecord) => boolean;
  canDrag: boolean;
  isCollapsed: boolean;
  isEditingTitle: boolean;
  sectionTitleDraft: string;
  setSectionTitleDraft: React.Dispatch<React.SetStateAction<string>>;
  setEditingSectionId: React.Dispatch<React.SetStateAction<string | null>>;
  commitSectionTitle: (sec: QuizSectionNode) => void;
  descOpen: boolean;
  setOpenDescriptionSectionIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  descriptionDraft: string;
  setDescriptionDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  commitSectionDescription: (sec: QuizSectionNode) => void;
  onToggleContainerCollapsed: (id: string) => void;
  onAddSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onUpdateSection?: (
    quizId: string,
    sectionId: string,
    patch: { title?: string; description?: string; shuffle?: boolean },
  ) => void | Promise<void>;
  onDeleteSection?: (
    quizId: string,
    sectionId: string,
    mode: 'keep_items' | 'delete_items',
  ) => void | Promise<void>;
  onAddGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onMoveSection?: (quizId: string, sectionId: string, toIndex: number) => void | Promise<void>;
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
  renderGroup: (
    group: QuizGroupNode,
    sectionId: string | null,
    containerIndex: number,
    containerTotal: number,
  ) => React.ReactElement | null;
  renderManagedQuestion: (
    question: QuestionRecord,
    containerInfo: ManagedQuestionContainerInfo,
  ) => React.ReactElement;
}

export function SectionContainerCard({
  quiz,
  section,
  rootIndex,
  rootTotal,
  numbering,
  hasGroups,
  questionsById,
  quizFlatIndexById,
  activeTopicFilter,
  matchesTopic,
  canDrag,
  isCollapsed,
  isEditingTitle,
  sectionTitleDraft,
  setSectionTitleDraft,
  setEditingSectionId,
  commitSectionTitle,
  descOpen,
  setOpenDescriptionSectionIds,
  descriptionDraft,
  setDescriptionDrafts,
  commitSectionDescription,
  onToggleContainerCollapsed,
  onAddSection,
  onUpdateSection,
  onDeleteSection,
  onAddGroup,
  onMoveSection,
  panelTargetRefs,
  isDraggingAnyRef,
  hoveredInsertStore,
  dropIndicatorStore,
  startPanelPointerDrag,
  renderGroup,
  renderManagedQuestion,
}: SectionContainerCardProps): React.ReactElement | null {
  const secNum = numbering?.bySectionId[section.id];
  const anchorKey = `sec:${section.id}`;

  const visibleChildren = section.items.filter((child) => {
    if (!activeTopicFilter) return true;
    if (child.type === 'question') {
      const q = questionsById.get(child.questionId);
      return Boolean(q && matchesTopic(q));
    }
    if (isPoolBackedGroup(child)) {
      const targetDisc = activeTopicFilter.key.startsWith('disc:')
        ? activeTopicFilter.key.slice('disc:'.length)
        : null;
      return !targetDisc || child.poolQuery?.disciplineCode === targetDisc;
    }
    return child.questionIds.some((id) => {
      const q = questionsById.get(id);
      return Boolean(q && matchesTopic(q));
    });
  });

  if (activeTopicFilter && visibleChildren.length === 0) {
    return null;
  }

  const secCountBadge =
    secNum && hasGroups && secNum.deliveredCount !== secNum.poolCount
      ? `${secNum.deliveredCount} Qs (${secNum.poolCount} pool)`
      : `${secNum?.poolCount ?? 0} Qs`;

  const secInsertKey = `sec:${section.id}`;

  return (
    <Card
      data-quiz-section-id={section.id}
      data-draggable={canDrag ? 'true' : 'false'}
      ref={(el) => {
        if (el) {
          panelTargetRefs.current.set(anchorKey, {
            el,
            kind: 'section',
            anchorKey,
            sectionId: section.id,
            groupId: null,
            index: rootIndex,
            isCollapsed,
          });
        } else {
          panelTargetRefs.current.delete(anchorKey);
        }
      }}
      onMouseMove={(e) => {
        if (isDraggingAnyRef.current || activeTopicFilter) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (isCollapsed) {
          const pos: 'above' | 'below' =
            rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
          hoveredInsertStore.set({ key: secInsertKey, position: pos });
          return;
        }
        if (rect.height > 0 && e.clientY >= rect.bottom - 28) {
          hoveredInsertStore.set({ key: secInsertKey, position: 'below' });
        } else {
          hoveredInsertStore.clearKey(secInsertKey);
        }
      }}
      onMouseLeave={() => {
        hoveredInsertStore.clearKey(secInsertKey);
      }}
      onPointerDown={(e) => {
        if (
          (e.target as HTMLElement | null)?.closest('[data-quiz-question-id], [data-quiz-group-id]')
        ) {
          return;
        }
        startPanelPointerDrag(
          e,
          {
            kind: 'section',
            sectionId: section.id,
            index: rootIndex,
          },
          anchorKey,
          section.title,
        );
      }}
      className={cn(
        'relative p-3.5 space-y-3 border-[var(--border-color)] bg-[var(--bg-primary)]/40 transition-[colors,opacity] data-[dragged-item=true]:opacity-40 data-[drop-inside=true]:bg-indigo-50/40 dark:data-[drop-inside=true]:bg-indigo-950/25',
      )}
    >
      <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="edge" />
      <SubscribedQuizInsertLine
        insertKey={secInsertKey}
        store={hoveredInsertStore}
        position="above"
        allowSection={Boolean(onAddSection)}
        allowGroup={Boolean(onAddGroup)}
        onInsertSection={onAddSection ? () => void onAddSection(quiz.id, rootIndex) : undefined}
        onInsertGroup={onAddGroup ? () => void onAddGroup(quiz.id, null, rootIndex) : undefined}
        hoverGroup="root"
        hidden={Boolean(activeTopicFilter)}
        ariaLabel={`Insert section or group before section ${section.title}`}
      />
      <SubscribedQuizInsertLine
        insertKey={secInsertKey}
        store={hoveredInsertStore}
        position="below"
        allowSection={Boolean(onAddSection)}
        allowGroup={Boolean(onAddGroup)}
        onInsertSection={
          onAddSection ? () => void onAddSection(quiz.id, rootIndex + 1) : undefined
        }
        onInsertGroup={
          onAddGroup ? () => void onAddGroup(quiz.id, null, rootIndex + 1) : undefined
        }
        hoverGroup="root"
        hidden={Boolean(activeTopicFilter)}
        ariaLabel={`Insert section or group after section ${section.title}`}
      />
      <div
        className="group/insert-root space-y-2"
        onMouseMove={(e) => {
          if (isDraggingAnyRef.current || activeTopicFilter || isCollapsed) return;
          e.stopPropagation();
          hoveredInsertStore.set({ key: secInsertKey, position: 'above' });
        }}
      >
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2',
            canDrag && 'cursor-grab group-data-[panel-dragging=true]/quiz-panel:cursor-grabbing',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {canDrag && (
              <GripVertical
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] opacity-70 cursor-grab"
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              onClick={() => onToggleContainerCollapsed(section.id)}
              aria-expanded={!isCollapsed}
              aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} section ${section.title}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {isEditingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitSectionTitle(section);
                }}
                className="flex min-w-0 flex-1 items-center gap-1"
              >
                <Input
                  autoFocus
                  aria-label="Section title"
                  value={sectionTitleDraft}
                  onChange={(e) => setSectionTitleDraft(e.target.value)}
                  onBlur={() => commitSectionTitle(section)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditingSectionId(null);
                    }
                  }}
                  className="h-7 min-w-[140px] flex-1 text-xs font-semibold"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label="Save section title"
                >
                  <Check className="h-3.5 w-3.5" />
                </Button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSectionTitleDraft(section.title);
                  setEditingSectionId(section.id);
                }}
                title="Click to rename section"
                className="group/sec inline-flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                <span className="truncate">{section.title}</span>
                <Pencil
                  className="h-3 w-3 shrink-0 opacity-0 group-hover/sec:opacity-70"
                  aria-hidden="true"
                />
              </button>
            )}

            <Badge variant="outline" className="shrink-0 text-[10px] tabular-nums">
              {secCountBadge}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {onUpdateSection && (
              <>
                <Button
                  type="button"
                  variant={section.shuffle ? 'secondary' : 'outline'}
                  size="sm"
                  aria-pressed={Boolean(section.shuffle)}
                  onClick={() =>
                    void onUpdateSection(quiz.id, section.id, {
                      shuffle: !section.shuffle,
                    })
                  }
                  title="Shuffle order of items inside this section on delivery"
                  className={cn(
                    'h-7 gap-1 px-2 text-xs',
                    section.shuffle &&
                      'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200',
                  )}
                >
                  <Shuffle className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Shuffle</span>
                </Button>
                <Button
                  type="button"
                  variant={descOpen ? 'secondary' : 'outline'}
                  size="icon"
                  aria-pressed={descOpen}
                  aria-label={`Toggle instructions for ${section.title}`}
                  title="Section description / instructions"
                  onClick={() =>
                    setOpenDescriptionSectionIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(section.id)) next.delete(section.id);
                      else next.add(section.id);
                      return next;
                    })
                  }
                  className="h-7 w-7"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            )}

            {onAddGroup && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void onAddGroup(quiz.id, section.id)}
                title="Add a randomized question group inside this section"
                className="h-7 gap-1 px-2 text-xs"
              >
                <Layers
                  className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>+ Group</span>
              </Button>
            )}

            {onMoveSection && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={rootIndex <= 0}
                  aria-label={`Move section ${section.title} up`}
                  onClick={() => void onMoveSection(quiz.id, section.id, rootIndex - 1)}
                  className="h-7 w-7"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={rootIndex >= rootTotal - 1}
                  aria-label={`Move section ${section.title} down`}
                  onClick={() => void onMoveSection(quiz.id, section.id, rootIndex + 1)}
                  className="h-7 w-7"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            )}

            {onDeleteSection && (
              <ContainerDeleteMenu
                kind="section"
                itemCount={secNum?.poolCount ?? 0}
                onDeleteKeepItems={() => void onDeleteSection(quiz.id, section.id, 'keep_items')}
                onDeleteWithItems={() =>
                  void onDeleteSection(quiz.id, section.id, 'delete_items')
                }
              />
            )}
          </div>
        </div>

        {descOpen && onUpdateSection && (
          <Input
            aria-label={`Instructions for ${section.title}`}
            value={descriptionDraft}
            onChange={(e) =>
              setDescriptionDrafts((prev) => ({ ...prev, [section.id]: e.target.value }))
            }
            onBlur={() => commitSectionDescription(section)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            placeholder="Optional section description or student instructions..."
            className="h-7 text-xs bg-[var(--bg-surface)]"
          />
        )}
      </div>

      {!isCollapsed && (
        <div className="space-y-3">
          {visibleChildren.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-color)] bg-[var(--bg-surface)]/70 px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
              Empty section — drag questions or groups here, or click <strong>+ Group</strong>.
            </div>
          ) : (
            visibleChildren.map((child) => {
              const cIdx = section.items.indexOf(child);
              if (child.type === 'group') {
                return renderGroup(child, section.id, cIdx, section.items.length);
              }
              const q = questionsById.get(child.questionId);
              if (!q) return null;
              const flatIdx = quizFlatIndexById.get(q.id) ?? -1;
              return renderManagedQuestion(q, {
                sectionId: section.id,
                groupId: null,
                containerIndex: cIdx,
                containerTotal: section.items.length,
                flatIndex: flatIdx,
                flatTotal: quiz.questionIds.length,
              });
            })
          )}
          <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="inside" />
        </div>
      )}
      {isCollapsed && (
        <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="inside" />
      )}
    </Card>
  );
}

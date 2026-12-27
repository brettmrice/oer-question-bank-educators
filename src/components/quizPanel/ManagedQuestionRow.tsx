import React from 'react';
import { Ungroup } from 'lucide-react';
import { QuestionCard, type QuestionCardProps } from '@/components/QuestionCard';
import { QuizMoveTargetMenu } from '@/components/QuizStructureControls';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { Button } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord, RemixedQuestionRecord } from '@/lib/db';
import type {
  QuizContainerRef,
  QuizGroupNode,
  QuizNumberingMap,
  QuizSectionNode,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';
import { SubscribedDropIndicator, SubscribedQuizInsertLine } from './stores';
import type {
  DragPayload,
  HoveredInsertStore,
  JumpHighlightState,
  ManagedQuestionContainerInfo,
  PanelDropIndicatorStore,
  PanelTargetEntry,
} from './types';

export interface ManagedQuestionRowProps {
  quiz: QuizWorkspaceRecord | null;
  question: QuestionRecord;
  containerInfo: ManagedQuestionContainerInfo;
  hasContainerStructure: boolean;
  numbering: QuizNumberingMap | null;
  sectionsList: QuizSectionNode[];
  explicitGroupsList: Array<{
    group: QuizGroupNode;
    sectionId: string | null;
    sectionTitle: string | null;
  }>;
  isReadOnlyPrebuilt: boolean;
  authoringEnabled: boolean;
  canDrag: boolean;
  activeTopicFilter: QuizTopicFilter | null;
  remixesByParent?: Record<string, RemixedQuestionRecord[]>;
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
  highlightState: JumpHighlightState | null;
  isExpanded: boolean;
  isSelected: boolean;
  onToggleCollapsed: (questionId: string) => void;
  onToggleSelected: (questionId: string, options?: { shiftKey?: boolean }) => void;
  onReorderQuestion: (quizId: string, fromIndex: number, toIndex: number) => void | Promise<void>;
  onReorderContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onMoveQuestion?: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => void | Promise<void>;
  onBulkGroupQuestions?: (quizId: string, questionIds: string[]) => void | Promise<void>;
  onAddSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  cardRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
  panelTargetRefs: React.MutableRefObject<Map<string, PanelTargetEntry>>;
  isDraggingAnyRef: React.MutableRefObject<boolean>;
  jumpTargetLockRef: React.MutableRefObject<{ questionId: string; expiresAt: number } | null>;
  hoveredQuestionIdRef: React.MutableRefObject<string | null>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  syncEffectiveFocusedQuestion: () => void;
  hoveredInsertStore: HoveredInsertStore;
  dropIndicatorStore: PanelDropIndicatorStore;
  startPanelPointerDrag: (
    e: React.PointerEvent<HTMLElement>,
    payload: DragPayload,
    draggedKey: string,
    previewLabel: string,
  ) => void;
}

export function ManagedQuestionRow({
  quiz,
  question,
  containerInfo,
  hasContainerStructure,
  numbering,
  sectionsList,
  explicitGroupsList,
  isReadOnlyPrebuilt,
  authoringEnabled,
  canDrag,
  activeTopicFilter,
  remixesByParent,
  questionCardProps,
  highlightState,
  isExpanded,
  isSelected,
  onToggleCollapsed,
  onToggleSelected,
  onReorderQuestion,
  onReorderContainerItem,
  onMoveQuestion,
  onBulkGroupQuestions,
  onAddSection,
  onAddGroup,
  cardRefs,
  panelTargetRefs,
  isDraggingAnyRef,
  jumpTargetLockRef,
  hoveredQuestionIdRef,
  suppressNextClickRef,
  syncEffectiveFocusedQuestion,
  hoveredInsertStore,
  dropIndicatorStore,
  startPanelPointerDrag,
}: ManagedQuestionRowProps): React.ReactElement {
  const qNum = numbering?.byQuestionId[question.id];
  const displayLabel = hasContainerStructure ? qNum?.label : undefined;

  const handleMoveUp = () => {
    if (!quiz) return;
    if (hasContainerStructure && onReorderContainerItem) {
      const ref: QuizContainerRef = containerInfo.groupId
        ? { type: 'group', groupId: containerInfo.groupId }
        : containerInfo.sectionId
          ? { type: 'section', sectionId: containerInfo.sectionId }
          : { type: 'root' };
      void onReorderContainerItem(
        quiz.id,
        ref,
        containerInfo.containerIndex,
        containerInfo.containerIndex - 1,
      );
    } else {
      void onReorderQuestion(quiz.id, containerInfo.flatIndex, containerInfo.flatIndex - 1);
    }
  };

  const handleMoveDown = () => {
    if (!quiz) return;
    if (hasContainerStructure && onReorderContainerItem) {
      const ref: QuizContainerRef = containerInfo.groupId
        ? { type: 'group', groupId: containerInfo.groupId }
        : containerInfo.sectionId
          ? { type: 'section', sectionId: containerInfo.sectionId }
          : { type: 'root' };
      void onReorderContainerItem(
        quiz.id,
        ref,
        containerInfo.containerIndex,
        containerInfo.containerIndex + 1,
      );
    } else {
      void onReorderQuestion(quiz.id, containerInfo.flatIndex, containerInfo.flatIndex + 1);
    }
  };

  const moveIdx = hasContainerStructure ? containerInfo.containerIndex : containerInfo.flatIndex;
  const moveTotal = hasContainerStructure ? containerInfo.containerTotal : containerInfo.flatTotal;
  const isTopLevelQuestion = containerInfo.sectionId === null && containerInfo.groupId === null;
  const isSectionChildQuestion = containerInfo.sectionId !== null && containerInfo.groupId === null;
  const isAtQuizTop = isTopLevelQuestion && moveIdx <= 0;
  const isAtQuizBottom = isTopLevelQuestion && moveIdx >= moveTotal - 1;
  const canMoveToQuizBoundary = Boolean(onMoveQuestion || !hasContainerStructure);
  const handleMoveToTop = () => {
    if (!quiz) return;
    if (onMoveQuestion) {
      void onMoveQuestion(quiz.id, question.id, {
        sectionId: null,
        groupId: null,
        index: 0,
      });
    } else if (!hasContainerStructure) {
      void onReorderQuestion(quiz.id, containerInfo.flatIndex, 0);
    }
  };
  const handleMoveToBottom = () => {
    if (!quiz) return;
    if (onMoveQuestion) {
      void onMoveQuestion(quiz.id, question.id, {
        sectionId: null,
        groupId: null,
      });
    } else if (!hasContainerStructure) {
      void onReorderQuestion(quiz.id, containerInfo.flatIndex, containerInfo.flatTotal - 1);
    }
  };
  const anchorKey = `q:${question.id}`;

  const extraActions =
    quiz && (onMoveQuestion || onAddGroup) ? (
      <div data-no-card-toggle="true" className="inline-flex items-center gap-1">
        {containerInfo.groupId && onMoveQuestion && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove question #${displayLabel ?? moveIdx + 1} from group`}
            title="Remove from group"
            onClick={(e) => {
              e.stopPropagation();
              void onMoveQuestion(quiz.id, question.id, {
                sectionId: containerInfo.sectionId,
                groupId: null,
              });
            }}
            className="h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Ungroup className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
        <QuizMoveTargetMenu
          kind="question"
          sections={sectionsList}
          groups={explicitGroupsList}
          currentSectionId={containerInfo.sectionId}
          currentGroupId={containerInfo.groupId}
          ariaLabel={`Move question #${displayLabel ?? moveIdx + 1}`}
          isAtQuizTop={isAtQuizTop}
          isAtQuizBottom={isAtQuizBottom}
          onMoveToTop={canMoveToQuizBoundary ? handleMoveToTop : undefined}
          onMoveToBottom={canMoveToQuizBoundary ? handleMoveToBottom : undefined}
          onMoveToTarget={(target) => {
            void onMoveQuestion?.(quiz.id, question.id, target);
          }}
          onWrapInNewGroup={
            onBulkGroupQuestions
              ? () => void onBulkGroupQuestions(quiz.id, [question.id])
              : undefined
          }
        />
      </div>
    ) : undefined;

  const insertKey = `q:${question.id}`;

  return (
    <div
      data-quiz-question-id={question.id}
      data-draggable={canDrag ? 'true' : 'false'}
      onMouseEnter={() => {
        if (isDraggingAnyRef.current) return;
        jumpTargetLockRef.current = null;
        if (hoveredQuestionIdRef.current !== question.id) {
          hoveredQuestionIdRef.current = question.id;
          syncEffectiveFocusedQuestion();
        }
      }}
      onMouseMove={(e) => {
        if (isDraggingAnyRef.current || activeTopicFilter) return;
        if (!isTopLevelQuestion && !isSectionChildQuestion) return;
        if (isSectionChildQuestion) e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const pos: 'above' | 'below' =
          rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'below' : 'above';
        hoveredInsertStore.set({ key: insertKey, position: pos });
      }}
      onMouseLeave={() => {
        hoveredInsertStore.clearKey(insertKey);
        if (hoveredQuestionIdRef.current === question.id) {
          hoveredQuestionIdRef.current = null;
          syncEffectiveFocusedQuestion();
        }
      }}
      onPointerDown={(e) => {
        startPanelPointerDrag(
          e,
          {
            kind: 'question',
            questionId: question.id,
            sectionId: containerInfo.sectionId,
            groupId: containerInfo.groupId,
            index: containerInfo.containerIndex,
          },
          anchorKey,
          `#${displayLabel ?? moveIdx + 1} ${question.questionText}`,
        );
      }}
      onClickCapture={(e) => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      ref={(el) => {
        if (el) {
          cardRefs.current.set(question.id, el);
          panelTargetRefs.current.set(anchorKey, {
            el,
            kind: 'question',
            anchorKey,
            sectionId: containerInfo.sectionId,
            groupId: containerInfo.groupId,
            index: containerInfo.containerIndex,
          });
        } else {
          cardRefs.current.delete(question.id);
          panelTargetRefs.current.delete(anchorKey);
        }
      }}
      className={cn(
        'relative transition-opacity data-[dragged-item=true]:opacity-40',
        containerInfo.groupId && 'scroll-mt-14',
        isTopLevelQuestion && 'group/insert-root',
        isSectionChildQuestion && 'group/insert-sec',
      )}
    >
      {quiz && (isTopLevelQuestion || isSectionChildQuestion) && (
        <>
          <SubscribedQuizInsertLine
            insertKey={insertKey}
            store={hoveredInsertStore}
            position="above"
            allowSection={isTopLevelQuestion && Boolean(onAddSection)}
            allowGroup={Boolean(onAddGroup)}
            onInsertSection={
              isTopLevelQuestion && onAddSection
                ? () => void onAddSection(quiz.id, containerInfo.containerIndex)
                : undefined
            }
            onInsertGroup={
              onAddGroup
                ? () =>
                    void onAddGroup(
                      quiz.id,
                      containerInfo.sectionId,
                      containerInfo.containerIndex,
                    )
                : undefined
            }
            hoverGroup={isTopLevelQuestion ? 'root' : 'sec'}
            hidden={Boolean(activeTopicFilter)}
            ariaLabel={`Insert ${isTopLevelQuestion ? 'section or group' : 'group'} before question #${displayLabel ?? moveIdx + 1}`}
          />
          <SubscribedQuizInsertLine
            insertKey={insertKey}
            store={hoveredInsertStore}
            position="below"
            allowSection={isTopLevelQuestion && Boolean(onAddSection)}
            allowGroup={Boolean(onAddGroup)}
            onInsertSection={
              isTopLevelQuestion && onAddSection
                ? () => void onAddSection(quiz.id, containerInfo.containerIndex + 1)
                : undefined
            }
            onInsertGroup={
              onAddGroup
                ? () =>
                    void onAddGroup(
                      quiz.id,
                      containerInfo.sectionId,
                      containerInfo.containerIndex + 1,
                    )
                : undefined
            }
            hoverGroup={isTopLevelQuestion ? 'root' : 'sec'}
            hidden={Boolean(activeTopicFilter)}
            ariaLabel={`Insert ${isTopLevelQuestion ? 'section or group' : 'group'} after question #${displayLabel ?? moveIdx + 1}`}
          />
        </>
      )}
      <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} />
      <QuestionCard
        {...questionCardProps}
        disableQuizAndVariantActions={isReadOnlyPrebuilt}
        localRemixes={
          remixesByParent?.[question.id] ?? questionCardProps.localRemixes ?? []
        }
        question={question}
        isHighlighted={
          highlightState?.questionId === question.id && highlightState.phase === 'active'
        }
        highlightFadeMs={
          highlightState?.questionId === question.id && highlightState.phase === 'fading'
            ? highlightState.fadeMs
            : undefined
        }
        collapsed={!isExpanded}
        onToggleCollapsed={() => onToggleCollapsed(question.id)}
        quizPosition={{
          index: moveIdx,
          total: moveTotal,
          label: displayLabel,
          selected: authoringEnabled ? isSelected : undefined,
          onToggleSelected: authoringEnabled
            ? (options) => onToggleSelected(question.id, options)
            : undefined,
          dragHandle: canDrag,
          extraHeaderActions: extraActions,
          onMoveUp: quiz ? handleMoveUp : undefined,
          onMoveDown: quiz ? handleMoveDown : undefined,
        }}
      />
    </div>
  );
}

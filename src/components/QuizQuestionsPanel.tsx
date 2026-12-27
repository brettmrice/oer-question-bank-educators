import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsLeft, GitBranch, Info } from 'lucide-react';
import { QuestionCardListLayoutProvider } from '@/components/QuestionCard';
import { questionMatchesTopicFilter } from '@/components/QuizTopicBreakdown';
import { SearchingPlaceholderList } from '@/components/SearchingPlaceholderList';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Button, Card } from '@/components/ui/primitives';
import {
  computeQuizNumbering,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  isPoolBackedGroup,
  listQuizGroups,
  listQuizSections,
  normalizeQuizStructure,
  type QuizGroupNode,
  type QuizRootItem,
  type QuizSectionNode,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';
import { GroupContainerCard } from './quizPanel/GroupContainerCard';
import { ManagedQuestionRow } from './quizPanel/ManagedQuestionRow';
import { QuizPanelFooterBars } from './quizPanel/QuizPanelFooterBars';
import { SectionContainerCard } from './quizPanel/SectionContainerCard';
import {
  createFocusedQuestionStore,
  createHoveredInsertStore,
  createPanelDragPreviewStore,
  createPanelDropIndicatorStore,
  PanelDragPreviewPortal,
  SubscribedDropIndicator,
} from './quizPanel/stores';
import type {
  ManagedQuestionContainerInfo,
  PanelTargetEntry,
  QuizQuestionsPanelProps,
} from './quizPanel/types';
import { usePanelFocusTracking } from './quizPanel/usePanelFocusTracking';
import { usePanelPointerDrag } from './quizPanel/usePanelPointerDrag';
import { usePoolGroupSamples } from './quizPanel/usePoolGroupSamples';
import {
  QUIZ_PANEL_VIRTUALIZATION_THRESHOLD,
  VirtualizedFlatQuestionList,
  VirtualizedStructuredQuestionList,
} from './quizPanel/VirtualizedQuestionList';

export type { QuizQuestionsPanelProps };

/**
 * Main center-column panel displaying the questions, sections, and randomized
 * question groups belonging to the currently managed quiz.
 */
export const QuizQuestionsPanel = React.memo(function QuizQuestionsPanel({
  quiz,
  questions,
  loading,
  activeTopicFilter,
  onClearTopicFilter,
  onReturnToBank,
  onReorderQuestion,
  scrollToQuestionRequest,
  onActiveGroupChange,
  onFocusedQuestionChange,
  remixesByParent,
  onAddSection,
  onUpdateSection,
  onDeleteSection,
  onAddGroup,
  onUpdateGroup,
  onDeleteGroup,
  onMoveQuestion,
  onMoveGroup,
  onMoveSection,
  onReorderContainerItem,
  onBulkGroupQuestions,
  onBulkMoveQuestionsToSection,
  onAddVariantsToGroup,
  manifest = null,
  onConvertPoolGroupToFixed,
  readOnlyPrebuilt = null,
  questionCardProps,
}: QuizQuestionsPanelProps): React.ReactElement {
  const panelRootRef = useRef<HTMLDivElement>(null);
  const quizListRef = useRef<HTMLDivElement>(null);
  const rootListRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressNextClickRef = useRef(false);
  const panelTargetRefs = useRef<Map<string, PanelTargetEntry>>(new Map());
  const isDraggingAnyRef = useRef(false);
  const virtualScrollToQuestionRef = useRef<((questionId: string) => void) | null>(null);

  const dragPreviewStore = useMemo(() => createPanelDragPreviewStore(), []);
  const dropIndicatorStore = useMemo(() => createPanelDropIndicatorStore(), []);
  const hoveredInsertStore = useMemo(() => createHoveredInsertStore(), []);

  const effectiveFocusedQuestionIdRef = useRef<string | null>(null);
  const focusedQuestionStore = useMemo(
    () => createFocusedQuestionStore(() => effectiveFocusedQuestionIdRef.current),
    [],
  );

  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Set<string>>(() => new Set());
  const [collapsedContainerIds, setCollapsedContainerIds] = useState<Set<string>>(() => new Set());
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<Set<string>>(() => new Set());
  const lastSelectedAnchorIdRef = useRef<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionTitleDraft, setSectionTitleDraft] = useState('');
  const [openDescriptionSectionIds, setOpenDescriptionSectionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [descriptionDrafts, setDescriptionDrafts] = useState<Record<string, string>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [variantsPickerGroupId, setVariantsPickerGroupId] = useState<string | null>(null);

  const quizId = quiz?.id ?? null;

  const {
    expandedPoolGroupIds,
    poolSamplesByGroupId,
    poolLoadingGroupIds,
    poolErrorByGroupId,
    convertPickerGroupId,
    setConvertPickerGroupId,
    convertingGroupId,
    loadPoolGroupSample,
    togglePoolGroupExpanded,
    handleConvertPoolClick,
  } = usePoolGroupSamples(
    quizId,
    manifest ?? questionCardProps.manifest,
    onConvertPoolGroupToFixed,
  );

  const quizFlatIndexById = useMemo(
    () => new Map((quiz?.questionIds ?? []).map((id, idx) => [id, idx])),
    [quiz?.questionIds],
  );

  const normalizedStructure = useMemo(
    () => (quiz ? normalizeQuizStructure(quiz.questionIds, quiz.structure) : null),
    [quiz],
  );

  const numbering = useMemo(
    () => (normalizedStructure ? computeQuizNumbering(normalizedStructure, manifest) : null),
    [normalizedStructure, manifest],
  );

  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(normalizedStructure);
  const hasContainerStructure = hasSections || hasGroups;
  const isReadOnlyPrebuilt = Boolean(readOnlyPrebuilt);
  const authoringEnabled =
    !isReadOnlyPrebuilt &&
    Boolean(onAddSection || onAddGroup || onBulkGroupQuestions || onMoveQuestion);
  const sectionsList = useMemo(
    () => (normalizedStructure ? listQuizSections(normalizedStructure) : []),
    [normalizedStructure],
  );
  const groupsList = useMemo(
    () => (normalizedStructure ? listQuizGroups(normalizedStructure) : []),
    [normalizedStructure],
  );
  const explicitGroupsList = useMemo(
    () => groupsList.filter(({ group }) => !isPoolBackedGroup(group)),
    [groupsList],
  );

  const questionsById = useMemo(() => {
    const map = new Map<string, QuestionRecord>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const indexedQuestions = useMemo(
    () => questions.map((question, originalIndex) => ({ question, originalIndex })),
    [questions],
  );

  const matchesTopic = (q: QuestionRecord) =>
    !activeTopicFilter || questionMatchesTopicFilter(q, activeTopicFilter.key);

  const visibleItems = useMemo(() => {
    if (!activeTopicFilter) return indexedQuestions;
    return indexedQuestions.filter(({ question }) =>
      questionMatchesTopicFilter(question, activeTopicFilter.key),
    );
  }, [indexedQuestions, activeTopicFilter]);

  const {
    jumpTargetLockRef,
    hoveredQuestionIdRef,
    highlightState,
    syncEffectiveFocusedQuestion,
  } = usePanelFocusTracking({
    quizId,
    visibleItems,
    hasGroups,
    hasContainerStructure,
    normalizedStructure,
    expandedQuestionIds,
    collapsedContainerIds,
    setCollapsedContainerIds,
    activeTopicFilter,
    scrollToQuestionRequest,
    onActiveGroupChange,
    onFocusedQuestionChange,
    quizListRef,
    cardRefs,
    panelTargetRefs,
    isDraggingAnyRef,
    effectiveFocusedQuestionIdRef,
    focusedQuestionStore,
    virtualScrollToQuestionRef,
  });

  useEffect(() => {
    setExpandedQuestionIds(new Set());
    setCollapsedContainerIds(new Set());
    setSelectedQuestionIds(new Set());
    lastSelectedAnchorIdRef.current = null;
    setEditingSectionId(null);
    setEditingGroupId(null);
    setVariantsPickerGroupId(null);
    setOpenDescriptionSectionIds(new Set());
    setDescriptionDrafts({});
    hoveredInsertStore.set(null);
  }, [quizId, hoveredInsertStore]);

  // Prune stale selections when quiz questions change
  useEffect(() => {
    if (!quiz) return;
    const validSet = new Set(quiz.questionIds);
    setSelectedQuestionIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [quiz]);

  const allVisibleExpanded =
    visibleItems.length > 0 &&
    visibleItems.every(({ question }) => expandedQuestionIds.has(question.id));

  const handleToggleAllCollapsed = () => {
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (allVisibleExpanded) {
        for (const { question } of visibleItems) {
          next.delete(question.id);
        }
      } else {
        for (const { question } of visibleItems) {
          next.add(question.id);
        }
      }
      return next;
    });
  };

  const handleToggleQuestionCollapsed = (questionId: string) => {
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  const toggleContainerCollapsed = (id: string) => {
    setCollapsedContainerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderedSelectableIds = useMemo(() => {
    if (!quiz) return [] as string[];
    if (!hasContainerStructure || !normalizedStructure) {
      return visibleItems.map(({ question }) => question.id);
    }

    const ids: string[] = [];
    const matches = (q: QuestionRecord) =>
      !activeTopicFilter || questionMatchesTopicFilter(q, activeTopicFilter.key);

    for (const rootItem of normalizedStructure.items) {
      if (rootItem.type === 'question') {
        const q = questionsById.get(rootItem.questionId);
        if (q && matches(q)) ids.push(q.id);
      } else if (rootItem.type === 'group') {
        if (collapsedContainerIds.has(rootItem.id)) continue;
        for (const qId of rootItem.questionIds) {
          const q = questionsById.get(qId);
          if (q && matches(q)) ids.push(q.id);
        }
      } else if (rootItem.type === 'section') {
        if (collapsedContainerIds.has(rootItem.id)) continue;
        for (const child of rootItem.items) {
          if (child.type === 'question') {
            const q = questionsById.get(child.questionId);
            if (q && matches(q)) ids.push(q.id);
          } else if (child.type === 'group') {
            if (collapsedContainerIds.has(child.id)) continue;
            for (const qId of child.questionIds) {
              const q = questionsById.get(qId);
              if (q && matches(q)) ids.push(q.id);
            }
          }
        }
      }
    }
    return ids;
  }, [
    quiz,
    hasContainerStructure,
    normalizedStructure,
    visibleItems,
    activeTopicFilter,
    questionsById,
    collapsedContainerIds,
  ]);

  const toggleQuestionSelected = (questionId: string, options?: { shiftKey?: boolean }) => {
    const anchorId = lastSelectedAnchorIdRef.current;
    if (options?.shiftKey && anchorId) {
      const anchorIdx = renderedSelectableIds.indexOf(anchorId);
      const targetIdx = renderedSelectableIds.indexOf(questionId);
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        setSelectedQuestionIds((prev) => {
          const targetChecked = !prev.has(questionId);
          const next = new Set(prev);
          for (let i = start; i <= end; i += 1) {
            const id = renderedSelectableIds[i];
            if (targetChecked) next.add(id);
            else next.delete(id);
          }
          return next;
        });
        lastSelectedAnchorIdRef.current = questionId;
        return;
      }
    }

    setSelectedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
    lastSelectedAnchorIdRef.current = questionId;
  };

  useEffect(() => {
    if (!authoringEnabled || !quiz) return;

    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type.toLowerCase();
        return type !== 'checkbox' && type !== 'button' && type !== 'radio' && type !== 'submit';
      }
      return false;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return;

      const isSelectAll =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'a';

      if (isSelectAll) {
        event.preventDefault();
        if (renderedSelectableIds.length === 0) return;
        setSelectedQuestionIds((prev) => {
          const allSelected = renderedSelectableIds.every((id) => prev.has(id));
          if (allSelected) {
            lastSelectedAnchorIdRef.current = null;
            return new Set();
          }
          lastSelectedAnchorIdRef.current =
            renderedSelectableIds[renderedSelectableIds.length - 1] ?? null;
          return new Set(renderedSelectableIds);
        });
        return;
      }

      if (event.key === 'Escape' && selectedQuestionIds.size > 0) {
        event.preventDefault();
        lastSelectedAnchorIdRef.current = null;
        setSelectedQuestionIds(new Set());
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [authoringEnabled, quiz, renderedSelectableIds, selectedQuestionIds.size]);

  const commitSectionTitle = (sec: QuizSectionNode) => {
    const trimmed = sectionTitleDraft.trim();
    setEditingSectionId(null);
    if (!quiz || !onUpdateSection || !trimmed || trimmed === sec.title) return;
    void onUpdateSection(quiz.id, sec.id, { title: trimmed });
  };

  const commitSectionDescription = (sec: QuizSectionNode) => {
    if (!quiz || !onUpdateSection) return;
    const draft = descriptionDrafts[sec.id] ?? sec.description ?? '';
    const trimmed = draft.trim();
    if (trimmed !== (sec.description ?? '')) {
      void onUpdateSection(quiz.id, sec.id, { description: trimmed });
    }
  };

  const commitGroupTitle = (grp: QuizGroupNode) => {
    const trimmed = groupTitleDraft.trim();
    setEditingGroupId(null);
    if (!quiz || !onUpdateGroup || trimmed === (grp.title ?? '')) return;
    void onUpdateGroup(quiz.id, grp.id, { title: trimmed });
  };

  const canDrag =
    !isReadOnlyPrebuilt &&
    !activeTopicFilter &&
    Boolean(onMoveQuestion || onReorderContainerItem || onReorderQuestion);

  const { startPanelPointerDrag } = usePanelPointerDrag({
    quizId,
    canDrag,
    hasContainerStructure,
    panelRootRef,
    quizListRef,
    rootListRef,
    panelTargetRefs,
    isDraggingAnyRef,
    suppressNextClickRef,
    hoveredInsertStore,
    dropIndicatorStore,
    dragPreviewStore,
    syncEffectiveFocusedQuestion,
    onReorderQuestion,
    onMoveQuestion,
    onMoveGroup,
    onMoveSection,
    onReorderContainerItem,
  });

  const renderManagedQuestionCard = (
    question: QuestionRecord,
    containerInfo: ManagedQuestionContainerInfo,
  ) => (
    <ManagedQuestionRow
      key={question.id}
      quiz={quiz}
      question={question}
      containerInfo={containerInfo}
      hasContainerStructure={hasContainerStructure}
      numbering={numbering}
      sectionsList={sectionsList}
      explicitGroupsList={explicitGroupsList}
      isReadOnlyPrebuilt={isReadOnlyPrebuilt}
      authoringEnabled={authoringEnabled}
      canDrag={canDrag}
      activeTopicFilter={activeTopicFilter}
      remixesByParent={remixesByParent}
      questionCardProps={questionCardProps}
      highlightState={highlightState}
      isExpanded={expandedQuestionIds.has(question.id)}
      isSelected={selectedQuestionIds.has(question.id)}
      onToggleCollapsed={handleToggleQuestionCollapsed}
      onToggleSelected={toggleQuestionSelected}
      onReorderQuestion={onReorderQuestion}
      onReorderContainerItem={onReorderContainerItem}
      onMoveQuestion={onMoveQuestion}
      onBulkGroupQuestions={onBulkGroupQuestions}
      onAddSection={onAddSection}
      onAddGroup={onAddGroup}
      cardRefs={cardRefs}
      panelTargetRefs={panelTargetRefs}
      isDraggingAnyRef={isDraggingAnyRef}
      jumpTargetLockRef={jumpTargetLockRef}
      hoveredQuestionIdRef={hoveredQuestionIdRef}
      suppressNextClickRef={suppressNextClickRef}
      syncEffectiveFocusedQuestion={syncEffectiveFocusedQuestion}
      hoveredInsertStore={hoveredInsertStore}
      dropIndicatorStore={dropIndicatorStore}
      startPanelPointerDrag={startPanelPointerDrag}
    />
  );

  const renderGroupContainer = (
    group: QuizGroupNode,
    sectionId: string | null,
    containerIndex: number,
    containerTotal: number,
  ) => {
    if (!quiz) return null;
    const isPoolBacked = isPoolBackedGroup(group);
    const isCollapsed = isPoolBacked
      ? !expandedPoolGroupIds.has(group.id)
      : collapsedContainerIds.has(group.id);
    return (
      <GroupContainerCard
        key={group.id}
        quiz={quiz}
        group={group}
        sectionId={sectionId}
        containerIndex={containerIndex}
        containerTotal={containerTotal}
        numbering={numbering}
        manifest={manifest}
        questionCardProps={questionCardProps}
        questionsById={questionsById}
        quizFlatIndexById={quizFlatIndexById}
        sectionsList={sectionsList}
        activeTopicFilter={activeTopicFilter}
        matchesTopic={matchesTopic}
        canDrag={canDrag}
        isCollapsed={isCollapsed}
        isEditingTitle={editingGroupId === group.id}
        groupTitleDraft={groupTitleDraft}
        setGroupTitleDraft={setGroupTitleDraft}
        setEditingGroupId={setEditingGroupId}
        commitGroupTitle={commitGroupTitle}
        variantsPickerGroupId={variantsPickerGroupId}
        setVariantsPickerGroupId={setVariantsPickerGroupId}
        convertPickerGroupId={convertPickerGroupId}
        setConvertPickerGroupId={setConvertPickerGroupId}
        convertingGroupId={convertingGroupId}
        poolSamples={poolSamplesByGroupId[group.id] ?? []}
        poolLoading={poolLoadingGroupIds.has(group.id)}
        poolErr={poolErrorByGroupId[group.id]}
        onToggleContainerCollapsed={toggleContainerCollapsed}
        onTogglePoolGroupExpanded={togglePoolGroupExpanded}
        onLoadPoolGroupSample={loadPoolGroupSample}
        onConvertPoolClick={handleConvertPoolClick}
        onAddSection={onAddSection}
        onAddGroup={onAddGroup}
        onUpdateGroup={onUpdateGroup}
        onDeleteGroup={onDeleteGroup}
        onMoveGroup={onMoveGroup}
        onReorderContainerItem={onReorderContainerItem}
        onAddVariantsToGroup={onAddVariantsToGroup}
        onConvertPoolGroupToFixed={onConvertPoolGroupToFixed}
        panelTargetRefs={panelTargetRefs}
        isDraggingAnyRef={isDraggingAnyRef}
        hoveredInsertStore={hoveredInsertStore}
        dropIndicatorStore={dropIndicatorStore}
        startPanelPointerDrag={startPanelPointerDrag}
        renderManagedQuestion={renderManagedQuestionCard}
      />
    );
  };

  const renderSectionContainer = (
    section: QuizSectionNode,
    rootIndex: number,
    rootTotal: number,
  ) => {
    if (!quiz) return null;
    const isCollapsed = collapsedContainerIds.has(section.id);
    const descOpen =
      openDescriptionSectionIds.has(section.id) || Boolean(section.description);
    return (
      <SectionContainerCard
        key={section.id}
        quiz={quiz}
        section={section}
        rootIndex={rootIndex}
        rootTotal={rootTotal}
        numbering={numbering}
        hasGroups={hasGroups}
        questionsById={questionsById}
        quizFlatIndexById={quizFlatIndexById}
        activeTopicFilter={activeTopicFilter}
        matchesTopic={matchesTopic}
        canDrag={canDrag}
        isCollapsed={isCollapsed}
        isEditingTitle={editingSectionId === section.id}
        sectionTitleDraft={sectionTitleDraft}
        setSectionTitleDraft={setSectionTitleDraft}
        setEditingSectionId={setEditingSectionId}
        commitSectionTitle={commitSectionTitle}
        descOpen={descOpen}
        setOpenDescriptionSectionIds={setOpenDescriptionSectionIds}
        descriptionDraft={descriptionDrafts[section.id] ?? section.description ?? ''}
        setDescriptionDrafts={setDescriptionDrafts}
        commitSectionDescription={commitSectionDescription}
        onToggleContainerCollapsed={toggleContainerCollapsed}
        onAddSection={onAddSection}
        onUpdateSection={onUpdateSection}
        onDeleteSection={onDeleteSection}
        onAddGroup={onAddGroup}
        onMoveSection={onMoveSection}
        panelTargetRefs={panelTargetRefs}
        isDraggingAnyRef={isDraggingAnyRef}
        hoveredInsertStore={hoveredInsertStore}
        dropIndicatorStore={dropIndicatorStore}
        startPanelPointerDrag={startPanelPointerDrag}
        renderGroup={renderGroupContainer}
        renderManagedQuestion={renderManagedQuestionCard}
      />
    );
  };

  const renderRootStructuredItem = (item: QuizRootItem, rootIdx: number) => {
    if (!quiz || !normalizedStructure) return null;
    if (item.type === 'section') {
      return renderSectionContainer(item, rootIdx, normalizedStructure.items.length);
    }
    if (item.type === 'group') {
      return renderGroupContainer(item, null, rootIdx, normalizedStructure.items.length);
    }
    const q = questionsById.get(item.questionId);
    if (!q || !matchesTopic(q)) return null;
    const flatIdx = quizFlatIndexById.get(q.id) ?? -1;
    return renderManagedQuestionCard(q, {
      sectionId: null,
      groupId: null,
      containerIndex: rootIdx,
      containerTotal: normalizedStructure.items.length,
      flatIndex: flatIdx,
      flatTotal: quiz.questionIds.length,
    });
  };

  return (
    <div
      ref={panelRootRef}
      className="group/quiz-panel flex h-full min-h-0 flex-col gap-4 [&[data-panel-dragging=true]_[data-insert-line=true]]:hidden"
    >
      {/* Mobile-only header with Return action */}
      <Card className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 lg:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onReturnToBank}
          className="h-8 shrink-0 gap-1 px-2.5 text-xs"
        >
          <ChevronsLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Return
        </Button>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <span
            title={quiz?.name ?? 'Quiz'}
            className="min-w-0 truncate text-xs font-semibold text-[var(--text-primary)]"
          >
            {quiz?.name ?? 'Quiz'}
          </span>
          {quiz && (
            <Badge variant="accent" className="shrink-0 px-1.5 py-0 text-[10px] tabular-nums">
              {numbering ? numbering.deliveredCount : quiz.questionIds.length}
            </Badge>
          )}
        </div>
      </Card>

      {readOnlyPrebuilt && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Info className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>
              <strong>Pre-Built Quiz (Read-Only):</strong> Pre-Built quizzes cannot be modified
              directly. Clone this quiz into <strong>My Quizzes</strong> to create an editable quiz
            </span>
          </div>
          {readOnlyPrebuilt.onClone && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void readOnlyPrebuilt.onClone?.()}
              className="h-7 px-2.5 text-[11px] bg-[var(--bg-surface)] shrink-0"
            >
              <GitBranch className="h-3 w-3" aria-hidden="true" />
              Clone into My Quizzes
            </Button>
          )}
        </div>
      )}

      {/* Main Quiz Questions List */}
      {loading && questions.length === 0 ? (
        <OverflowBlurScrollArea
          className="min-h-0 flex-1"
          scrollClassName="px-1 pt-1"
          contentClassName="space-y-4 min-h-[200%]"
        >
          <SearchingPlaceholderList />
        </OverflowBlurScrollArea>
      ) : !quiz || (quiz.questionIds.length === 0 && !hasContainerStructure) ? (
        <Card className="shrink-0 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No questions in this quiz yet.
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Return to the Question Bank and use <strong>+ Add to Quiz</strong> on any question
            card to start building this quiz.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onReturnToBank}>
            Return to Question Bank
          </Button>
        </Card>
      ) : visibleItems.length === 0 &&
        activeTopicFilter &&
        !hasPoolBackedGroups(normalizedStructure) ? (
        <Card className="shrink-0 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No quiz questions match &ldquo;{activeTopicFilter.label}&rdquo;.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onClearTopicFilter}>
            Show All Quiz Questions
          </Button>
        </Card>
      ) : !hasContainerStructure || !normalizedStructure ? (
        <OverflowBlurScrollArea
          scrollRef={quizListRef}
          aria-busy={loading}
          className="min-h-0 flex-1"
          scrollClassName="px-1 pt-6"
          contentClassName="space-y-4 pb-6"
          fadeClassName="h-16"
        >
          <QuestionCardListLayoutProvider>
            {visibleItems.length > QUIZ_PANEL_VIRTUALIZATION_THRESHOLD ? (
              <VirtualizedFlatQuestionList
                visibleItems={visibleItems}
                totalQuestions={questions.length}
                scrollContainerRef={quizListRef}
                rootListRef={rootListRef}
                virtualScrollToQuestionRef={virtualScrollToQuestionRef}
                renderManagedQuestion={renderManagedQuestionCard}
              />
            ) : (
              <div ref={rootListRef} className="space-y-4 min-h-full">
                {visibleItems.map(({ question, originalIndex }) =>
                  renderManagedQuestionCard(question, {
                    sectionId: null,
                    groupId: null,
                    containerIndex: originalIndex,
                    containerTotal: questions.length,
                    flatIndex: originalIndex,
                    flatTotal: questions.length,
                  }),
                )}
              </div>
            )}
          </QuestionCardListLayoutProvider>
        </OverflowBlurScrollArea>
      ) : (
        <OverflowBlurScrollArea
          scrollRef={quizListRef}
          aria-busy={loading}
          className="min-h-0 flex-1"
          scrollClassName="px-1 pt-6"
          contentClassName="space-y-4 pb-6"
          fadeClassName="h-16"
        >
          <QuestionCardListLayoutProvider>
            {normalizedStructure.items.length > QUIZ_PANEL_VIRTUALIZATION_THRESHOLD ? (
              <VirtualizedStructuredQuestionList
                items={normalizedStructure.items}
                scrollContainerRef={quizListRef}
                rootListRef={rootListRef}
                dropIndicatorStore={dropIndicatorStore}
                renderRootItem={renderRootStructuredItem}
              />
            ) : (
              <div ref={rootListRef} className="space-y-4 min-h-full">
                {normalizedStructure.items.map((item, rootIdx) =>
                  renderRootStructuredItem(item, rootIdx),
                )}
                <SubscribedDropIndicator anchorKey="root" store={dropIndicatorStore} mode="inside" />
              </div>
            )}
          </QuestionCardListLayoutProvider>
        </OverflowBlurScrollArea>
      )}

      <QuizPanelFooterBars
        quiz={quiz}
        authoringEnabled={authoringEnabled}
        selectedQuestionIds={selectedQuestionIds}
        onClearSelection={() => {
          lastSelectedAnchorIdRef.current = null;
          setSelectedQuestionIds(new Set());
        }}
        onBulkGroupQuestions={onBulkGroupQuestions}
        onBulkMoveQuestionsToSection={onBulkMoveQuestionsToSection}
        sectionsList={sectionsList}
        visibleItems={visibleItems}
        totalQuestionsCount={questions.length}
        loading={loading}
        allVisibleExpanded={allVisibleExpanded}
        onToggleAllCollapsed={handleToggleAllCollapsed}
        activeTopicFilter={activeTopicFilter}
        onClearTopicFilter={onClearTopicFilter}
        focusedQuestionStore={focusedQuestionStore}
        normalizedStructure={normalizedStructure}
      />

      <PanelDragPreviewPortal store={dragPreviewStore} />
    </div>
  );
});

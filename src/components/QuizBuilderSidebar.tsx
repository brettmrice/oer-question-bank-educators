import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import { fetchPrebuiltCatalog } from '@/lib/manifest';
import { buildStructureFromAdaptivePrebuilt } from '@/lib/poolGroupSampler';
import { DuplicateQuizNameError, hasDuplicateQuizName } from '@/lib/quizStore';
import {
  computeQuizNumbering,
  formatQuizQuestionCount,
  getQuizDeliveredAndPoolCounts,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
} from '@/lib/quizStructure';
import { BLOOM_META, cn } from '@/lib/utils';
import type { PreBuiltQuizSummary, QuestionRecord } from '@/types/question';
import { DeleteQuizModal } from './quizBuilder/DeleteQuizModal';
import { InlineQuizManager } from './quizBuilder/InlineQuizManager';
import { QuizListView } from './quizBuilder/QuizListView';
import {
  createOutlineHoverInsertStore,
  createSidebarDragPreviewStore,
  SidebarDragPreviewPortal,
} from './quizBuilder/stores';
import {
  getCategoryCode,
  type ActiveRowEntry,
  type OutlineTargetEntry,
  type QuestionSortKey,
  type QuestionSortState,
  type QuizBuilderSidebarProps,
  type QuizSidebarMode,
  type QuizSidebarView,
} from './quizBuilder/types';
import { useOutlineActiveScroll } from './quizBuilder/useOutlineActiveScroll';
import { useSidebarPointerDrag } from './quizBuilder/useSidebarPointerDrag';
import { useSidebarTransitions } from './quizBuilder/useSidebarTransitions';

export type { QuizBuilderSidebarProps, QuizSidebarMode, QuizSidebarView };

export function QuizBuilderSidebar({
  manifest,
  quizzes,
  activeQuizId,
  backupStatus,
  onSelectActiveQuiz,
  onCreateQuiz,
  onPreviewPrebuilt,
  onClonePrebuilt,
  onCloneQuiz,
  onInspectAdaptiveDiscipline,
  onRenameQuiz,
  onDeleteQuiz,
  onReorderQuizQuestion,
  onMoveQuizQuestion,
  onMoveQuizGroup,
  onMoveQuizSection,
  onReorderQuizContainerItem,
  onAddQuizSection,
  onAddQuizGroup,
  onRemoveQuestionFromQuiz,
  onPreviewQuiz,
  onInspectQuestion,
  onCollapse,
  managedQuizId: managedQuizIdProp,
  onManageQuizChange,
  managedPrebuilt: managedPrebuiltProp,
  onManagePrebuiltChange,
  adaptivePresetId = 'full',
  activeAdaptiveDisciplineCode = null,
  activeQuizGroupId = null,
  activeQuizQuestionId: activeQuizQuestionIdProp = null,
  activeQuizQuestionStore = null,
  managedQuestions: managedQuestionsProp,
  managedQuestionsLoading: managedQuestionsLoadingProp,
  showReturnButton = true,
  githubSession = null,
  githubAuthBusy = false,
  onOpenLocalOnlyModal,
  onNotice,
  onWorkspaceChanged,
  onModeChange,
}: QuizBuilderSidebarProps): React.ReactElement {
  const activeQuizQuestionId = activeQuizQuestionStore
    ? activeQuizQuestionStore.get()
    : activeQuizQuestionIdProp;
  const activeRowTargetByIdRef = useRef<Map<string, ActiveRowEntry>>(new Map());
  const appliedActiveQuestionIdRef = useRef<string | null>(activeQuizQuestionId);
  const activeScrollRafRef = useRef<number | null>(null);

  const myQuizzesScrollRef = useRef<HTMLDivElement | null>(null);
  const prebuiltsScrollRef = useRef<HTMLDivElement | null>(null);
  const manageScrollRef = useRef<HTMLDivElement | null>(null);
  const inlineManagerRef = useRef<HTMLDivElement | null>(null);
  const flatListRef = useRef<HTMLDivElement | null>(null);
  const outlineListRef = useRef<HTMLDivElement | null>(null);
  const questionRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const questionRowElByIdRef = useRef<Map<string, HTMLElement>>(new Map());
  const containerHeaderElByIdRef = useRef<Map<string, HTMLElement>>(new Map());
  const outlineTargetRefs = useRef<Map<string, OutlineTargetEntry>>(new Map());
  const isPointerOverManageListRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  const dragPreviewStore = useMemo(() => createSidebarDragPreviewStore(), []);
  const outlineHoverInsertStore = useMemo(() => createOutlineHoverInsertStore(), []);

  const [prebuiltCatalog, setPrebuiltCatalog] = useState<PreBuiltQuizSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [quizToDelete, setQuizToDelete] = useState<QuizWorkspaceRecord | null>(null);
  const [deletingQuiz, setDeletingQuiz] = useState(false);

  const hasControlledQuestions = managedQuestionsProp !== undefined;
  const [internalManagedQuestions, setInternalManagedQuestions] = useState<QuestionRecord[]>([]);
  const [internalQuestionsLoading, setInternalQuestionsLoading] = useState(false);
  const managedQuestions = hasControlledQuestions
    ? managedQuestionsProp
    : internalManagedQuestions;
  const questionsLoading = hasControlledQuestions
    ? (managedQuestionsLoadingProp ?? false)
    : internalQuestionsLoading;

  const [questionSort, setQuestionSort] = useState<QuestionSortState>(null);
  const [manageScrollbarWidth, setManageScrollbarWidth] = useState(0);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [collapsedOutlineIds, setCollapsedOutlineIds] = useState<Set<string>>(() => new Set());

  const [editingQuizName, setEditingQuizName] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameCardRef = useRef<HTMLDivElement | null>(null);

  const isManagedControlled = managedQuizIdProp !== undefined;
  const isManagedPrebuiltControlled = managedPrebuiltProp !== undefined;

  const resetFlatDragCallbackRef = useRef<() => void>(() => {});
  const onManageResetState = useCallback(() => {
    setEditingQuizName(false);
    setRenameError(null);
    resetFlatDragCallbackRef.current();
  }, []);

  const {
    activeMode,
    transitionState,
    setTransitionState,
    clearTransitionTimers,
    handleModeChange,
    sidebarView,
    viewTransition,
    setViewTransition,
    clearViewTransitionTimers,
    startViewTransition,
    handleViewChange,
    prevSidebarViewRef,
    exitingManagedQuizIdRef,
    exitingManagedPrebuiltRef,
    effectiveManagedQuizId,
    effectiveManagedPrebuilt,
    internalSidebarView,
    setInternalSidebarView,
    internalManagedQuizId,
    setInternalManagedQuizId,
    setInternalManagedPrebuilt,
    manageQuestionsScrollTopRef,
    managePane,
    managePaneTransition,
    setManagePaneTransition,
    clearManagePaneTimers,
    resetManagePane,
    handleManagePaneChange,
    isTransitioning,
    showMyQuizzesPanel,
    showPrebuiltsPanel,
    trackMode,
    isViewTransitioning,
    showListView,
    showManageView,
    outerTrackView,
    isManagePaneTransitioning,
    showManageQuestionsCard,
    showManageExportCard,
    managePaneTrack,
  } = useSidebarTransitions({
    isManagedControlled,
    isManagedPrebuiltControlled,
    managedQuizIdProp,
    managedPrebuiltProp,
    myQuizzesScrollRef,
    prebuiltsScrollRef,
    manageScrollRef,
    inlineManagerRef,
    onModeChange,
    onManageResetState,
  });

  useLayoutEffect(() => {
    if (isManagedControlled && sidebarView === 'manage') {
      setQuestionSort(null);
    }
  }, [isManagedControlled, sidebarView]);

  const renderedManagedQuizId =
    effectiveManagedQuizId ?? (viewTransition ? exitingManagedQuizIdRef.current : null);
  const managedQuiz = useMemo(
    () =>
      renderedManagedQuizId ? quizzes.find((q) => q.id === renderedManagedQuizId) ?? null : null,
    [quizzes, renderedManagedQuizId],
  );
  const managedFlatIndexById = useMemo(
    () => new Map((managedQuiz?.questionIds ?? []).map((id, idx) => [id, idx])),
    [managedQuiz?.questionIds],
  );
  const quizCountMetaById = useMemo(() => {
    const map = new Map<
      string,
      { counts: ReturnType<typeof getQuizDeliveredAndPoolCounts>; label: string }
    >();
    for (const q of quizzes) {
      map.set(q.id, {
        counts: getQuizDeliveredAndPoolCounts(q, manifest),
        label: formatQuizQuestionCount(q, manifest),
      });
    }
    return map;
  }, [quizzes, manifest]);

  const renderedManagedPrebuilt =
    effectiveManagedPrebuilt ?? (viewTransition ? exitingManagedPrebuiltRef.current : null);
  const isManagedPrebuiltAdaptive = isAdaptivePrebuilt(renderedManagedPrebuilt);
  const adaptiveExportQuiz = useMemo<QuizWorkspaceRecord | null>(() => {
    if (!renderedManagedPrebuilt || !isManagedPrebuiltAdaptive) return null;
    const builtStructure = manifest
      ? buildStructureFromAdaptivePrebuilt(renderedManagedPrebuilt, manifest, adaptivePresetId)
          .structure
      : undefined;
    return {
      id: renderedManagedPrebuilt.id,
      name: renderedManagedPrebuilt.title,
      description: renderedManagedPrebuilt.description,
      questionIds: [],
      customPoints: renderedManagedPrebuilt.customPoints ?? {},
      ...(builtStructure ? { structure: builtStructure } : {}),
      tags: renderedManagedPrebuilt.tags,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [renderedManagedPrebuilt, isManagedPrebuiltAdaptive, manifest, adaptivePresetId]);

  const adaptiveTargetCount = useMemo(() => {
    const cfg = renderedManagedPrebuilt?.adaptiveConfig;
    if (!cfg) return undefined;
    const activePreset =
      cfg.presets.find((p) => p.id === adaptivePresetId) ??
      cfg.presets.find((p) => p.id === cfg.defaultPresetId) ??
      cfg.presets[0];
    return activePreset?.questionCount;
  }, [renderedManagedPrebuilt, adaptivePresetId]);

  const prebuiltAdaptiveQuotas = useMemo(() => {
    const cfg = renderedManagedPrebuilt?.adaptiveConfig;
    if (!cfg) return {};
    const activePreset =
      cfg.presets.find((p) => p.id === adaptivePresetId) ??
      cfg.presets.find((p) => p.id === cfg.defaultPresetId) ??
      cfg.presets[0];
    return allocateDisciplineQuotas(
      activePreset.questionCount,
      cfg.disciplineWeights,
      new Set(cfg.disciplineWeights.map((w) => w.disciplineCode)),
      () => 0,
    );
  }, [renderedManagedPrebuilt, adaptivePresetId]);

  useEffect(() => {
    outlineHoverInsertStore.clear();
  }, [renderedManagedQuizId, outlineHoverInsertStore]);

  const indexedManagedQuestions = useMemo(() => {
    const items = managedQuestions.map((question, originalIndex) => ({
      question,
      originalIndex,
      categoryCode: getCategoryCode(question),
      leafLabel: question.leafTopic || question.ascpSubtopic || question.topicName,
    }));
    if (!questionSort) return items;

    const factor = questionSort.direction === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      if (questionSort.key === 'order') {
        return (a.originalIndex - b.originalIndex) * factor;
      }
      if (questionSort.key === 'topic') {
        const labelA = `${a.categoryCode} | ${a.leafLabel}`;
        const labelB = `${b.categoryCode} | ${b.leafLabel}`;
        return (
          labelA.localeCompare(labelB, undefined, { sensitivity: 'base', numeric: true }) * factor
        );
      }
      if (questionSort.key === 'bloom') {
        const orderA = BLOOM_META[a.question.bloomLevel]?.order ?? 99;
        const orderB = BLOOM_META[b.question.bloomLevel]?.order ?? 99;
        if (orderA !== orderB) return (orderA - orderB) * factor;
        return a.originalIndex - b.originalIndex;
      }
      if (a.question.difficulty !== b.question.difficulty) {
        return (a.question.difficulty - b.question.difficulty) * factor;
      }
      return a.originalIndex - b.originalIndex;
    });
  }, [managedQuestions, questionSort]);

  const canDragList = questionSort === null && Boolean(onReorderQuizQuestion);
  const canDragStructured = Boolean(
    onMoveQuizQuestion || onReorderQuizContainerItem || onMoveQuizGroup || onMoveQuizSection,
  );

  const {
    draggedIndex,
    dragDropSlot,
    isOutlineDragging,
    draggedOutlineKey,
    outlineDropIndicator,
    resetFlatDragRefsAndState,
    startFlatPointerDrag,
    startOutlinePointerDrag,
  } = useSidebarPointerDrag({
    managedQuiz,
    canDragList,
    canDragStructured,
    managedQuestionCount: indexedManagedQuestions.length,
    manageScrollRef,
    flatListRef,
    outlineListRef,
    questionRowRefs,
    outlineTargetRefs,
    suppressNextClickRef,
    dragPreviewStore,
    outlineHoverInsertStore,
    onReorderQuizQuestion,
    onMoveQuizQuestion,
    onMoveQuizGroup,
    onMoveQuizSection,
    onReorderQuizContainerItem,
  });

  resetFlatDragCallbackRef.current = resetFlatDragRefsAndState;
  const isDraggingAny = draggedIndex !== null;

  const handleConfirmDeleteQuiz = async () => {
    if (!quizToDelete || !onDeleteQuiz || deletingQuiz) return;
    setDeletingQuiz(true);
    try {
      await onDeleteQuiz(quizToDelete.id);
      setQuizToDelete(null);
    } finally {
      setDeletingQuiz(false);
    }
  };

  const handleOpenInlineManage = (quizId: string) => {
    if (quizId !== activeQuizId) {
      void onSelectActiveQuiz(quizId);
    }
    manageQuestionsScrollTopRef.current = 0;
    resetManagePane();
    setQuestionSort(null);
    setEditingQuizName(false);
    setRenameError(null);
    resetFlatDragRefsAndState();
    if (isManagedControlled) {
      if (sidebarView !== 'manage') {
        prevSidebarViewRef.current = 'manage';
        startViewTransition(sidebarView, 'manage');
      }
      onManageQuizChange?.(quizId);
      return;
    }
    setInternalManagedQuizId(quizId);
    handleViewChange('manage');
  };

  const handleOpenPrebuiltManage = (item: PreBuiltQuizSummary) => {
    manageQuestionsScrollTopRef.current = 0;
    resetManagePane();
    setQuestionSort(null);
    setEditingQuizName(false);
    setRenameError(null);
    resetFlatDragRefsAndState();
    if (isManagedPrebuiltControlled) {
      if (sidebarView !== 'manage') {
        prevSidebarViewRef.current = 'manage';
        startViewTransition(sidebarView, 'manage');
      }
      onManagePrebuiltChange?.(item);
      return;
    }
    setInternalManagedQuizId(null);
    setInternalManagedPrebuilt(item);
    handleViewChange('manage');
  };

  const handleReturnToList = () => {
    resetManagePane();
    setEditingQuizName(false);
    setRenameError(null);
    resetFlatDragRefsAndState();
    if (isManagedControlled || isManagedPrebuiltControlled) {
      if (sidebarView !== 'list') {
        prevSidebarViewRef.current = 'list';
        startViewTransition(sidebarView, 'list');
      }
      onManageQuizChange?.(null);
      onManagePrebuiltChange?.(null);
      return;
    }
    setInternalManagedPrebuilt(null);
    handleViewChange('list');
  };

  useEffect(() => {
    if (
      !renderedManagedPrebuilt &&
      managedQuiz &&
      managedQuiz.questionIds.length === 0 &&
      !hasPoolBackedGroups(managedQuiz.structure) &&
      managePane === 'export'
    ) {
      resetManagePane();
    }
  }, [renderedManagedPrebuilt, managedQuiz, managePane, resetManagePane]);

  useEffect(() => {
    if (isManagedControlled) return;
    if (internalSidebarView === 'manage' && internalManagedQuizId && !managedQuiz) {
      clearViewTransitionTimers();
      exitingManagedQuizIdRef.current = null;
      setViewTransition(null);
      prevSidebarViewRef.current = 'list';
      setInternalSidebarView('list');
      setInternalManagedQuizId(null);
      setEditingQuizName(false);
      setRenameError(null);
    }
  }, [
    isManagedControlled,
    internalSidebarView,
    internalManagedQuizId,
    managedQuiz,
    clearViewTransitionTimers,
    exitingManagedQuizIdRef,
    prevSidebarViewRef,
    setInternalSidebarView,
    setInternalManagedQuizId,
  ]);

  const managedQuestionIdsKey = managedQuiz?.questionIds.join('|') ?? '';
  useEffect(() => {
    if (hasControlledQuestions) return;
    if (!manifest || !managedQuiz || managedQuiz.questionIds.length === 0) {
      setInternalManagedQuestions([]);
      setInternalQuestionsLoading(false);
      return;
    }
    let cancelled = false;
    setInternalQuestionsLoading(true);
    fetchQuestionsByIds(manifest, managedQuiz.questionIds)
      .then((res) => {
        if (!cancelled) {
          const byId = new Map(res.map((q) => [q.id, q]));
          const ordered = managedQuiz.questionIds
            .map((id) => byId.get(id))
            .filter((q): q is QuestionRecord => q !== undefined);
          setInternalManagedQuestions(ordered);
          setInternalQuestionsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInternalManagedQuestions([]);
          setInternalQuestionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasControlledQuestions, manifest, managedQuiz, managedQuestionIdsKey]);

  useEffect(() => {
    if (!editingQuizName) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [editingQuizName]);

  useEffect(() => {
    if (!editingQuizName || renameBusy) return;

    const handleOutsideInteraction = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      const card = renameCardRef.current;
      if (!card || card.contains(event.target)) return;
      setEditingQuizName(false);
      setRenameError(null);
    };

    document.addEventListener('pointerdown', handleOutsideInteraction, true);
    document.addEventListener('mousedown', handleOutsideInteraction, true);
    document.addEventListener('focusin', handleOutsideInteraction, true);
    document.addEventListener('wheel', handleOutsideInteraction, { capture: true, passive: true });
    document.addEventListener('scroll', handleOutsideInteraction, { capture: true, passive: true });

    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction, true);
      document.removeEventListener('mousedown', handleOutsideInteraction, true);
      document.removeEventListener('focusin', handleOutsideInteraction, true);
      document.removeEventListener('wheel', handleOutsideInteraction, true);
      document.removeEventListener('scroll', handleOutsideInteraction, true);
    };
  }, [editingQuizName, renameBusy]);

  const isDuplicateRename = useMemo(
    () => (managedQuiz ? hasDuplicateQuizName(quizzes, renameDraft, managedQuiz.id) : false),
    [quizzes, renameDraft, managedQuiz],
  );
  const activeRenameError = isDuplicateRename
    ? 'A quiz with this name already exists.'
    : renameError;

  const handleStartRename = () => {
    if (!managedQuiz) return;
    setRenameDraft(managedQuiz.name);
    setRenameError(null);
    setEditingQuizName(true);
  };

  const handleCancelRename = () => {
    setEditingQuizName(false);
    setRenameError(null);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managedQuiz || !onRenameQuiz) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || isDuplicateRename || renameBusy) return;
    if (trimmed === managedQuiz.name) {
      setEditingQuizName(false);
      return;
    }
    setRenameBusy(true);
    setRenameError(null);
    try {
      await onRenameQuiz(managedQuiz.id, trimmed);
      setEditingQuizName(false);
    } catch (err) {
      if (err instanceof DuplicateQuizNameError) {
        setRenameError(err.message);
        return;
      }
      throw err;
    } finally {
      setRenameBusy(false);
    }
  };

  const handleToggleQuestionSort = (key: QuestionSortKey) => {
    resetFlatDragRefsAndState();
    setQuestionSort((prev) => {
      if (key === 'difficulty') {
        if (prev?.key !== 'difficulty') return { key: 'difficulty', direction: 'desc' };
        if (prev.direction === 'desc') return { key: 'difficulty', direction: 'asc' };
        return null;
      }
      if (prev?.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return null;
    });
  };

  const normalizedManagedStructure = useMemo(
    () =>
      managedQuiz ? normalizeQuizStructure(managedQuiz.questionIds, managedQuiz.structure) : null,
    [managedQuiz],
  );
  const managedNumbering = useMemo(
    () =>
      normalizedManagedStructure
        ? computeQuizNumbering(normalizedManagedStructure, manifest)
        : null,
    [normalizedManagedStructure, manifest],
  );
  const managedStructureFlags = hasQuizSectionsOrGroups(normalizedManagedStructure);
  const showStructuredOutline =
    questionSort === null &&
    Boolean(normalizedManagedStructure) &&
    (managedStructureFlags.hasSections || managedStructureFlags.hasGroups);
  const managedQuestionsById = useMemo(
    () => new Map(managedQuestions.map((q) => [q.id, q])),
    [managedQuestions],
  );
  const toggleOutlineCollapsed = (id: string) => {
    setCollapsedOutlineIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePreviewClick = async () => {
    if (previewBusy) return;
    if (renderedManagedPrebuilt && onPreviewPrebuilt) {
      setPreviewBusy(true);
      try {
        await onPreviewPrebuilt(renderedManagedPrebuilt);
      } finally {
        setPreviewBusy(false);
      }
      return;
    }
    if (
      !managedQuiz ||
      !onPreviewQuiz ||
      (managedQuiz.questionIds.length === 0 && !hasPoolBackedGroups(managedQuiz.structure))
    ) {
      return;
    }
    setPreviewBusy(true);
    try {
      await onPreviewQuiz(managedQuiz, managedQuestions);
    } finally {
      setPreviewBusy(false);
    }
  };

  useEffect(() => {
    if (!manifest) {
      setPrebuiltCatalog([]);
      setCatalogLoading(false);
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    fetchPrebuiltCatalog(manifest)
      .then((items) => {
        if (!cancelled) {
          setPrebuiltCatalog(items);
          setCatalogLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPrebuiltCatalog([]);
          setCatalogLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [manifest]);

  useLayoutEffect(() => {
    if (!showManageView || !showManageQuestionsCard) return;
    const el = manageScrollRef.current;
    if (!el) return;

    const updateScrollbarWidth = () => {
      const width = Math.max(0, el.offsetWidth - el.clientWidth);
      setManageScrollbarWidth((prev) => (prev === width ? prev : width));
    };

    updateScrollbarWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateScrollbarWidth);
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateScrollbarWidth);
    return () => window.removeEventListener('resize', updateScrollbarWidth);
  }, [
    showManageView,
    showManageQuestionsCard,
    indexedManagedQuestions.length,
    questionsLoading,
    showStructuredOutline,
  ]);

  useOutlineActiveScroll({
    sidebarView,
    managePane,
    renderedManagedQuizId,
    renderedManagedPrebuiltId: renderedManagedPrebuilt?.id ?? null,
    showManageView,
    showManageQuestionsCard,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
    activeQuizQuestionIdProp,
    activeQuizQuestionStore,
    manageScrollRef,
    isPointerOverManageListRef,
    questionRowElByIdRef,
    containerHeaderElByIdRef,
    activeRowTargetByIdRef,
    appliedActiveQuestionIdRef,
    activeScrollRafRef,
  });

  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);

  return (
    <>
      {/* Outer Horizontal Track: Quiz List (Left) <-> Inline Quiz Manager (Right) */}
      <div className="min-h-0 flex-1 -mx-1.5 overflow-x-hidden">
        <div
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              e.propertyName === 'transform' &&
              viewTransition?.slid
            ) {
              clearViewTransitionTimers();
              if (viewTransition.to === 'list') {
                exitingManagedQuizIdRef.current = null;
              }
              setViewTransition(null);
            }
          }}
          className={cn(
            'flex h-full min-h-0 items-stretch',
            viewTransition?.slid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isViewTransitioning ? 'w-[200%]' : 'w-full',
            isViewTransitioning && outerTrackView === 'manage'
              ? '-translate-x-1/2'
              : 'translate-x-0',
          )}
        >
          {showListView && (
            <QuizListView
              manifest={manifest}
              quizzes={quizzes}
              activeQuizId={activeQuizId}
              unsyncedCount={unsyncedCount}
              quizCountMetaById={quizCountMetaById}
              prebuiltCatalog={prebuiltCatalog}
              catalogLoading={catalogLoading}
              effectiveManagedPrebuilt={effectiveManagedPrebuilt}
              activeMode={activeMode}
              sidebarView={sidebarView}
              isViewTransitioning={isViewTransitioning}
              isTransitioning={isTransitioning}
              transitionSlid={Boolean(transitionState?.slid)}
              showMyQuizzesPanel={showMyQuizzesPanel}
              showPrebuiltsPanel={showPrebuiltsPanel}
              trackMode={trackMode}
              myQuizzesScrollRef={myQuizzesScrollRef}
              prebuiltsScrollRef={prebuiltsScrollRef}
              onModeChange={handleModeChange}
              clearTransitionTimers={clearTransitionTimers}
              onEndTransition={() => setTransitionState(null)}
              onCollapse={onCollapse}
              onSelectActiveQuiz={onSelectActiveQuiz}
              onCreateQuiz={onCreateQuiz}
              onDeleteQuiz={onDeleteQuiz}
              onRequestDeleteQuiz={setQuizToDelete}
              onOpenInlineManage={handleOpenInlineManage}
              onOpenPrebuiltManage={handleOpenPrebuiltManage}
              onNotice={onNotice}
              onWorkspaceChanged={onWorkspaceChanged}
            />
          )}

          {showManageView && (
            <InlineQuizManager
              manifest={manifest}
              quizzes={quizzes}
              managedQuiz={managedQuiz}
              renderedManagedPrebuilt={renderedManagedPrebuilt}
              isManagedPrebuiltAdaptive={isManagedPrebuiltAdaptive}
              adaptiveExportQuiz={adaptiveExportQuiz}
              adaptiveTargetCount={adaptiveTargetCount}
              prebuiltAdaptiveQuotas={prebuiltAdaptiveQuotas}
              managedQuestions={managedQuestions}
              questionsLoading={questionsLoading}
              indexedManagedQuestions={indexedManagedQuestions}
              normalizedManagedStructure={normalizedManagedStructure}
              managedNumbering={managedNumbering}
              managedFlatIndexById={managedFlatIndexById}
              managedQuestionsById={managedQuestionsById}
              showStructuredOutline={showStructuredOutline}
              sidebarView={sidebarView}
              isViewTransitioning={isViewTransitioning}
              managePane={managePane}
              isManagePaneTransitioning={isManagePaneTransitioning}
              managePaneTransitionSlid={Boolean(managePaneTransition?.slid)}
              managePaneTrack={managePaneTrack}
              showManageQuestionsCard={showManageQuestionsCard}
              showManageExportCard={showManageExportCard}
              manageScrollbarWidth={manageScrollbarWidth}
              inlineManagerRef={inlineManagerRef}
              manageScrollRef={manageScrollRef}
              flatListRef={flatListRef}
              outlineListRef={outlineListRef}
              questionRowRefs={questionRowRefs}
              questionRowElByIdRef={questionRowElByIdRef}
              containerHeaderElByIdRef={containerHeaderElByIdRef}
              activeRowTargetByIdRef={activeRowTargetByIdRef}
              outlineTargetRefs={outlineTargetRefs}
              suppressNextClickRef={suppressNextClickRef}
              outlineHoverInsertStore={outlineHoverInsertStore}
              activeQuizQuestionId={activeQuizQuestionId}
              activeQuizQuestionStore={activeQuizQuestionStore}
              activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
              activeQuizGroupId={activeQuizGroupId}
              showReturnButton={showReturnButton}
              githubSession={githubSession}
              githubAuthBusy={githubAuthBusy}
              backupStatus={backupStatus}
              editingQuizName={editingQuizName}
              renameDraft={renameDraft}
              setRenameDraft={setRenameDraft}
              renameBusy={renameBusy}
              activeRenameError={activeRenameError}
              isDuplicateRename={isDuplicateRename}
              renameError={renameError}
              setRenameError={setRenameError}
              renameInputRef={renameInputRef}
              renameCardRef={renameCardRef}
              onStartRename={handleStartRename}
              onCancelRename={handleCancelRename}
              onRenameSubmit={handleRenameSubmit}
              questionSort={questionSort}
              onToggleQuestionSort={handleToggleQuestionSort}
              collapsedOutlineIds={collapsedOutlineIds}
              onToggleOutlineCollapsed={toggleOutlineCollapsed}
              draggedIndex={draggedIndex}
              visibleDropSlot={dragDropSlot}
              isDraggingAny={isDraggingAny}
              canDragList={canDragList}
              canDragStructured={canDragStructured}
              isOutlineDragging={isOutlineDragging}
              draggedOutlineKey={draggedOutlineKey}
              outlineDropIndicator={outlineDropIndicator}
              startFlatPointerDrag={startFlatPointerDrag}
              startOutlinePointerDrag={startOutlinePointerDrag}
              clearManagePaneTimers={clearManagePaneTimers}
              onEndManagePaneTransition={() => setManagePaneTransition(null)}
              onManagePaneChange={handleManagePaneChange}
              onReturnToList={handleReturnToList}
              previewBusy={previewBusy}
              onPreviewClick={() => void handlePreviewClick()}
              onOpenLocalOnlyModal={onOpenLocalOnlyModal}
              onClonePrebuilt={onClonePrebuilt}
              onCloneQuiz={onCloneQuiz}
              onInspectAdaptiveDiscipline={onInspectAdaptiveDiscipline}
              onRenameQuiz={onRenameQuiz}
              onAddQuizSection={onAddQuizSection}
              onAddQuizGroup={onAddQuizGroup}
              onRemoveQuestionFromQuiz={onRemoveQuestionFromQuiz}
              onInspectQuestion={onInspectQuestion}
              onNotice={onNotice}
            />
          )}
        </div>
      </div>

      <SidebarDragPreviewPortal store={dragPreviewStore} />

      <DeleteQuizModal
        quizToDelete={quizToDelete}
        deletingQuiz={deletingQuiz}
        deliveredCount={
          quizToDelete ? (quizCountMetaById.get(quizToDelete.id)?.counts.deliveredCount ?? null) : null
        }
        manifest={manifest}
        onCancel={() => setQuizToDelete(null)}
        onConfirm={handleConfirmDeleteQuiz}
      />
    </>
  );
}

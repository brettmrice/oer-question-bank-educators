import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bookmark,
  Check,
  Eye,
  EyeOff,
  FileWarning,
  GitBranch,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { QuestionCardBody } from '@/components/questionCard/QuestionCardBody';
import {
  buildQuizDropdownMenu,
  getPreparedQuizDropdownMeta,
  isCardSurfaceToggleTarget,
  LAZY_QUIZ_MENU_PLACEHOLDER,
  QuestionCardListLayoutProvider,
  SLIDE_DURATION_MS,
  type QuizMenuAction,
} from '@/components/questionCard/QuestionCardHeader';
import {
  QuestionMarkPanel,
  QuestionVariantsBar,
} from '@/components/questionCard/QuestionCardPanels';
import { QuestionCardPositionBar } from '@/components/questionCard/QuestionCardPositionBar';
import {
  CardMenuContext,
  type CardMenuCloseReason,
} from '@/components/ui/cardMenuContext';
import { Select, type SelectCloseReason, type SelectOption } from '@/components/ui/Select';
import { Button, Card } from '@/components/ui/primitives';
import type {
  QuestionRating,
  QuizWorkspaceRecord,
  RemixedQuestionRecord,
  SavedQuestionRecord,
} from '@/lib/db';
import { NOTE_MAX_LENGTH, isQuestionMarked } from '@/lib/quizStore';
import {
  findMatchingPoolGroupIds,
  type QuizAddTarget,
} from '@/lib/quizStructure';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import type { QuestionBenchmark } from '@/lib/learnerApi';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export { QuestionCardListLayoutProvider };

export interface QuestionCardProps {
  question: QuestionRecord;
  manifest?: ManifestData | null;
  globalReveal: boolean;
  onToggleGlobalReveal?: () => void;
  semanticMatch?: {
    semanticScore: number | null;
    keywordMatched: boolean;
  };
  quizzes?: QuizWorkspaceRecord[];
  activeQuizId?: string | null;
  mark?: SavedQuestionRecord | null;
  getMark?: (questionId: string) => SavedQuestionRecord | null;
  onUpdateMark?: (
    questionId: string,
    patch: { rating?: QuestionRating | null; personalNote?: string },
  ) => void;
  onLoadVariants?: (question: QuestionRecord) => Promise<QuestionRecord[]>;
  onAddToQuiz?: (quizId: string, questionId: string, target?: QuizAddTarget) => void;
  onRemoveFromQuiz?: (quizId: string, questionId: string) => void;
  onQuickCreateAndAdd?: (questionId: string) => void;
  onSuggestCorrection?: (question: QuestionRecord) => void;
  localRemixes?: RemixedQuestionRecord[];
  onOpenRemix?: (
    sourceQuestion: QuestionRecord,
    parentQuestionId: string,
    editingRemix?: RemixedQuestionRecord,
  ) => void;
  onDeleteRemix?: (remixId: string) => void;
  onDeferredAction?: (message: string) => void;
  /** In-selection variant IDs to display; defaults to question.similarIds when omitted. */
  selectedVariantIds?: string[];
  /** Whether this card is the most visible item in its scroll viewport. */
  isFocused?: boolean;
  /** Optional quiz-order header bar shown when rendered inside the quiz management view. */
  quizPosition?: {
    index: number;
    total: number;
    label?: string;
    selected?: boolean;
    onToggleSelected?: (options?: { shiftKey?: boolean }) => void;
    dragHandle?: boolean;
    isDragging?: boolean;
    extraHeaderActions?: React.ReactNode;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
  };
  /** Brief visual emphasis when jumped to from the Inline Quiz Manager sidebar. */
  isHighlighted?: boolean;
  /** Duration in ms to smoothly fade out the jump-highlight border back to neutral. */
  highlightFadeMs?: number;
  /** When true, hides options, info box, action footer, and status pills below the stem. */
  collapsed?: boolean;
  /** Optional handler to toggle collapsed/expanded state from the quiz header bar. */
  onToggleCollapsed?: () => void;
  /** When true (e.g. in Pre-Built Quiz Manager), disables Add to Quiz and Variants/Remix buttons. */
  disableQuizAndVariantActions?: boolean;
  /** Tooltip shown on Add to Quiz and Variants/Remix when disableQuizAndVariantActions is true. */
  disabledQuizAndVariantTooltip?: string;
  /** Optional anonymous global performance benchmark (hidden when insufficientSample is true). */
  benchmark?: QuestionBenchmark;
}

export const QuestionCard = React.memo(function QuestionCard({
  question,
  manifest = null,
  globalReveal,
  onToggleGlobalReveal,
  quizzes = [],
  activeQuizId = null,
  mark = null,
  getMark,
  onUpdateMark,
  onLoadVariants,
  onAddToQuiz,
  onRemoveFromQuiz,
  onQuickCreateAndAdd,
  onSuggestCorrection,
  localRemixes = [],
  onOpenRemix,
  onDeleteRemix,
  onDeferredAction,
  selectedVariantIds,
  isFocused,
  quizPosition,
  isHighlighted = false,
  highlightFadeMs,
  collapsed = false,
  onToggleCollapsed,
  disableQuizAndVariantActions = false,
  disabledQuizAndVariantTooltip = 'Clone this Pre-Built quiz into My Quizzes to add questions or view variants.',
  benchmark,
}: QuestionCardProps): React.ReactElement {
  const [distractorsOpen, setDistractorsOpen] = useState(false);
  const [variantsOpen, setVariantsOpen] = useState(false);
  const [markOpen, setMarkOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(mark?.personalNote ?? '');
  const [localReveal, setLocalReveal] = useState<boolean>(globalReveal);
  const [variants, setVariants] = useState<QuestionRecord[]>([question]);
  const [variantsLoaded, setVariantsLoaded] = useState(false);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [activeVariantIndex, setActiveVariantIndex] = useState(0);
  const [exitingQuestion, setExitingQuestion] = useState<QuestionRecord | null>(null);
  const [slideDirection, setSlideDirection] = useState<'left' | 'right' | null>(null);
  const [isSurfaceHovered, setIsSurfaceHovered] = useState(false);
  const [hasOpenCardMenu, setHasOpenCardMenu] = useState(false);
  const [quizMenuOpen, setQuizMenuOpen] = useState(false);
  const [expandedQuizIds, setExpandedQuizIds] = useState<Set<string>>(() => new Set());
  const exitTimerRef = useRef<number | null>(null);
  const footerSectionRef = useRef<HTMLDivElement | null>(null);
  const addSplitGroupRef = useRef<HTMLDivElement | null>(null);
  const quizSelectTriggerRef = useRef<HTMLButtonElement | null>(null);
  const openMenuIdsRef = useRef<Set<string>>(new Set());
  const suppressNextCardClickRef = useRef(false);
  const clearSuppressCleanupRef = useRef<(() => void) | null>(null);
  const isCardToggleable = Boolean(onToggleCollapsed);

  const clearSuppressClickListeners = useCallback(() => {
    clearSuppressCleanupRef.current?.();
    clearSuppressCleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearSuppressClickListeners();
    };
  }, [clearSuppressClickListeners]);

  useEffect(() => {
    if (!isCardToggleable) {
      setIsSurfaceHovered(false);
    }
  }, [isCardToggleable]);

  useEffect(() => {
    if (collapsed && openMenuIdsRef.current.delete('quiz-select')) {
      setHasOpenCardMenu(openMenuIdsRef.current.size > 0);
      clearSuppressClickListeners();
      suppressNextCardClickRef.current = false;
    }
  }, [collapsed, clearSuppressClickListeners]);

  const handleCardMenuOpenChange = useCallback(
    (menuId: string, nextOpen: boolean, reason?: CardMenuCloseReason) => {
      if (nextOpen) {
        openMenuIdsRef.current.add(menuId);
        setHasOpenCardMenu(true);
        setIsSurfaceHovered(false);
        clearSuppressClickListeners();
        suppressNextCardClickRef.current = false;
        return;
      }

      openMenuIdsRef.current.delete(menuId);
      setHasOpenCardMenu(openMenuIdsRef.current.size > 0);

      if (reason === 'outside') {
        suppressNextCardClickRef.current = true;
        clearSuppressClickListeners();
        let timeoutId: number | null = null;
        const scheduleReset = () => {
          timeoutId = window.setTimeout(() => {
            suppressNextCardClickRef.current = false;
            clearSuppressCleanupRef.current = null;
          }, 0);
        };
        window.addEventListener('mouseup', scheduleReset, { once: true });
        window.addEventListener('pointercancel', scheduleReset, { once: true });
        clearSuppressCleanupRef.current = () => {
          window.removeEventListener('mouseup', scheduleReset);
          window.removeEventListener('pointercancel', scheduleReset);
          if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
            timeoutId = null;
          }
        };
      }
    },
    [clearSuppressClickListeners],
  );

  const handleQuizMenuOpenChange = (nextOpen: boolean, reason?: SelectCloseReason) => {
    setQuizMenuOpen(nextOpen);
    if (!nextOpen) {
      setExpandedQuizIds(new Set());
    }
    handleCardMenuOpenChange('quiz-select', nextOpen, reason);
  };

  const handleCardPointerHover = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onToggleCollapsed || hasOpenCardMenu) {
      setIsSurfaceHovered(false);
      return;
    }
    const nextHovered = isCardSurfaceToggleTarget(
      e.target,
      e.currentTarget,
      footerSectionRef.current,
      e.clientY,
    );
    setIsSurfaceHovered((prev) => (prev === nextHovered ? prev : nextHovered));
  };

  const handleCardMouseLeave = () => {
    setIsSurfaceHovered(false);
  };

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextCardClickRef.current) {
      suppressNextCardClickRef.current = false;
      clearSuppressClickListeners();
      return;
    }
    if (hasOpenCardMenu || !onToggleCollapsed || e.defaultPrevented) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    if (
      !isCardSurfaceToggleTarget(
        e.target,
        e.currentTarget,
        footerSectionRef.current,
        e.clientY,
      )
    ) {
      return;
    }
    setIsSurfaceHovered(false);
    onToggleCollapsed();
  };

  const clearExitTimer = () => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  };

  useEffect(() => {
    setLocalReveal(globalReveal);
  }, [globalReveal]);

  const effectiveSimilarIds = selectedVariantIds ?? question.similarIds;
  const effectiveSimilarKey = effectiveSimilarIds.join(',');

  useEffect(() => {
    clearExitTimer();
    setVariants([question]);
    setVariantsLoaded(false);
    setVariantsLoading(false);
    setActiveVariantIndex(0);
    setExitingQuestion(null);
    setSlideDirection(null);
    setVariantsOpen(false);
    setMarkOpen(false);
    setNotesOpen(false);
    setExpandedQuizIds(new Set());
    openMenuIdsRef.current.clear();
    setHasOpenCardMenu(false);
    clearSuppressClickListeners();
    suppressNextCardClickRef.current = false;
    return clearExitTimer;
    // Only reset card UI state when the underlying question ID changes, not on re-query object identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  useEffect(() => {
    setVariants((prev) => {
      if (prev.length <= 1) return prev;
      const allowed = new Set(effectiveSimilarIds);
      const filtered = prev.filter((item, idx) => idx === 0 || allowed.has(item.id));
      return filtered.length === prev.length ? prev : filtered;
    });
    setVariantsLoaded(false);
    // Reset loaded variants when the active filter changes the in-selection variant set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveSimilarKey]);

  const totalVariants = 1 + effectiveSimilarIds.length;
  const totalCount = totalVariants + localRemixes.length;
  const remixStartIndex = totalVariants;

  const getQuestionAtSlot = (idx: number): QuestionRecord | undefined => {
    if (idx < totalVariants) {
      return variants[idx];
    }
    return localRemixes[idx - remixStartIndex]?.question;
  };

  const activeQuestion = getQuestionAtSlot(activeVariantIndex) ?? question;
  const activeRemix =
    activeVariantIndex >= remixStartIndex
      ? localRemixes[activeVariantIndex - remixStartIndex] ?? null
      : null;

  const activeMark = getMark ? getMark(activeQuestion.id) : mark;
  const isMarked = isQuestionMarked(activeMark);
  const savedNote = activeMark?.personalNote ?? '';

  useEffect(() => {
    setNoteDraft(savedNote);
    if (savedNote.trim().length > 0) {
      setNotesOpen(true);
    }
  }, [activeQuestion.id, savedNote]);

  const commitNoteDraft = () => {
    if (!onUpdateMark) return;
    const trimmed = noteDraft.slice(0, NOTE_MAX_LENGTH);
    if (trimmed !== savedNote) {
      onUpdateMark(activeQuestion.id, { personalNote: trimmed });
    }
  };

  useEffect(() => {
    if (activeVariantIndex >= totalCount) {
      setActiveVariantIndex(0);
    }
  }, [activeVariantIndex, totalCount]);

  const activeQuiz = activeQuizId ? (quizzes.find((qz) => qz.id === activeQuizId) ?? null) : null;
  const activeQuizMeta = activeQuiz ? getPreparedQuizDropdownMeta(activeQuiz) : null;
  const inActiveQuizExplicit = Boolean(activeQuizMeta?.questionIdSet.has(activeQuestion.id));
  const inActiveQuizPool = Boolean(
    !inActiveQuizExplicit &&
      activeQuiz?.structure &&
      findMatchingPoolGroupIds(activeQuiz.structure, activeQuestion).size > 0,
  );
  const inActiveQuiz = inActiveQuizExplicit;

  const explicitQuizNames = !activeQuiz
    ? quizzes
        .filter((qz) => getPreparedQuizDropdownMeta(qz).questionIdSet.has(activeQuestion.id))
        .map((qz) => qz.name)
    : [];
  const inAnyQuizExplicit = !activeQuiz && explicitQuizNames.length > 0;
  const poolQuizNames =
    !activeQuiz && !inAnyQuizExplicit
      ? quizzes
          .filter((qz) =>
            Boolean(qz.structure && findMatchingPoolGroupIds(qz.structure, activeQuestion).size > 0),
          )
          .map((qz) => qz.name)
      : [];
  const inAnyQuizPool = !activeQuiz && !inAnyQuizExplicit && poolQuizNames.length > 0;

  const showInUse = inActiveQuiz || inAnyQuizExplicit;
  const showInPool = !showInUse && (inActiveQuizPool || inAnyQuizPool);
  const canDirectRemove = inActiveQuiz && Boolean(onRemoveFromQuiz);

  const anyQuizHasStructure = quizzes.some((qz) => getPreparedQuizDropdownMeta(qz).hasStructure);
  const showAddDropdown =
    !disableQuizAndVariantActions &&
    Boolean(onAddToQuiz) &&
    (quizzes.length > 1 || anyQuizHasStructure || (!activeQuiz && quizzes.length > 0));

  const { options: addDropdownOptions, actions: addDropdownActions } = useMemo(() => {
    const emptyActions = new Map<string, QuizMenuAction>();
    if (collapsed || !showAddDropdown) {
      return { options: [] as SelectOption<string>[], actions: emptyActions };
    }
    if (!quizMenuOpen) {
      return { options: LAZY_QUIZ_MENU_PLACEHOLDER, actions: emptyActions };
    }
    return buildQuizDropdownMenu({
      quizzes,
      activeQuestion,
      expandedQuizIds,
      hasRemoveHandler: Boolean(onRemoveFromQuiz),
    });
  }, [
    collapsed,
    showAddDropdown,
    quizMenuOpen,
    quizzes,
    activeQuestion,
    expandedQuizIds,
    onRemoveFromQuiz,
  ]);

  const handlePrimaryAdd = () => {
    if (disableQuizAndVariantActions) return;
    if (activeQuiz && onAddToQuiz) {
      onAddToQuiz(activeQuiz.id, activeQuestion.id);
    } else if (showAddDropdown && quizSelectTriggerRef.current) {
      quizSelectTriggerRef.current.click();
    } else if (onQuickCreateAndAdd) {
      onQuickCreateAndAdd(activeQuestion.id);
    } else {
      onDeferredAction?.('Open My Quizzes to create a quiz first.');
    }
  };

  const latestQuestionIdRef = useRef(question.id);
  latestQuestionIdRef.current = question.id;

  const loadSiblingVariants = async () => {
    if (variantsLoaded || variantsLoading || effectiveSimilarIds.length === 0) return;
    const targetId = question.id;
    setVariantsLoading(true);
    try {
      let siblings: QuestionRecord[] = [];
      if (onLoadVariants) {
        siblings = await onLoadVariants(question);
      } else if (manifest) {
        const sameTopicShards = manifest.shards.filter(
          (s) => s.topicCode === question.topicCode,
        );
        siblings = await fetchQuestionsByIds(manifest, effectiveSimilarIds, sameTopicShards);
      }
      if (latestQuestionIdRef.current !== targetId) return;
      const byId = new Map(siblings.map((s) => [s.id, s]));
      const orderedSiblings = effectiveSimilarIds
        .map((id) => byId.get(id))
        .filter((item): item is QuestionRecord => Boolean(item));
      setVariants([question, ...orderedSiblings]);
      setVariantsLoaded(true);
    } catch {
      if (latestQuestionIdRef.current === targetId) {
        setVariantsLoaded(true);
      }
    } finally {
      if (latestQuestionIdRef.current === targetId) {
        setVariantsLoading(false);
      }
    }
  };

  const transitionToVariant = (nextIndex: number) => {
    if (nextIndex === activeVariantIndex || !getQuestionAtSlot(nextIndex)) return;
    clearExitTimer();
    setExitingQuestion(activeQuestion);
    setSlideDirection(nextIndex > activeVariantIndex ? 'right' : 'left');
    setActiveVariantIndex(nextIndex);
    exitTimerRef.current = window.setTimeout(() => {
      setExitingQuestion(null);
      exitTimerRef.current = null;
    }, SLIDE_DURATION_MS);
  };

  const handleToggleVariants = () => {
    if (disableQuizAndVariantActions) return;
    const nextOpen = !variantsOpen;
    setVariantsOpen(nextOpen);
    if (nextOpen) {
      void loadSiblingVariants();
    } else if (activeVariantIndex !== 0) {
      transitionToVariant(0);
    }
  };

  const slideInClass =
    slideDirection === 'right'
      ? 'animate-slide-in-right'
      : slideDirection === 'left'
        ? 'animate-slide-in-left'
        : '';

  const slideOutClass =
    slideDirection === 'right' ? 'animate-slide-out-left' : 'animate-slide-out-right';

  return (
    <CardMenuContext.Provider value={handleCardMenuOpenChange}>
      <Card
        data-focused={isFocused === undefined ? undefined : String(isFocused)}
        data-highlighted={isHighlighted ? 'true' : undefined}
        data-highlight-fading={highlightFadeMs ? 'true' : undefined}
        data-collapsed={collapsed ? 'true' : undefined}
        data-surface-hovered={isSurfaceHovered ? 'true' : undefined}
        onClick={isCardToggleable ? handleCardClick : undefined}
        onMouseOver={isCardToggleable ? handleCardPointerHover : undefined}
        onMouseMove={isCardToggleable && !collapsed ? handleCardPointerHover : undefined}
        onMouseLeave={isCardToggleable ? handleCardMouseLeave : undefined}
        style={highlightFadeMs ? { transitionDuration: `${highlightFadeMs}ms` } : undefined}
        className={cn(
          collapsed ? 'px-5 py-3.5' : 'p-5',
          'transition-[opacity,box-shadow,border-color,background-color] duration-200',
          quizPosition?.isDragging ? 'cursor-grabbing' : isSurfaceHovered && 'cursor-pointer',
          isHighlighted
            ? 'border-indigo-500 dark:border-indigo-400 opacity-100 shadow-lg ring-[3px] ring-indigo-500/40 dark:ring-indigo-400/40'
            : highlightFadeMs
              ? 'border-[var(--border-color)] shadow-2xs ring-[3px] ring-indigo-500/0 dark:ring-indigo-400/0 ease-out'
              : isFocused === true &&
                  'border-indigo-400 dark:border-indigo-400/80 opacity-100 shadow-md ring-[3px] ring-indigo-500/25 dark:ring-indigo-400/25',
          !isHighlighted &&
            !highlightFadeMs &&
            isFocused !== true &&
            'hover:border-indigo-400 dark:hover:border-indigo-400/80 hover:shadow-md hover:ring-[3px] hover:ring-indigo-500/25 dark:hover:ring-indigo-400/25',
          !isHighlighted &&
            !highlightFadeMs &&
            isFocused === false &&
            !collapsed &&
            'opacity-65 hover:opacity-100 focus-within:opacity-100',
        )}
      >
        {quizPosition && (
          <QuestionCardPositionBar
            quizPosition={quizPosition}
            collapsed={collapsed}
            isSurfaceHovered={isSurfaceHovered}
            onToggleCollapsed={onToggleCollapsed}
          />
        )}
        <div className="overflow-hidden">
          <div className="relative overflow-hidden">
            {exitingQuestion && (
              <div
                key={`exit-${exitingQuestion.id}`}
                aria-hidden="true"
                className={cn('pointer-events-none absolute inset-x-0 top-0', slideOutClass)}
              >
                <QuestionCardBody
                  q={exitingQuestion}
                  rootQuestionId={question.id}
                  collapsed={collapsed}
                  localReveal={localReveal}
                  benchmark={benchmark}
                  distractorsOpen={distractorsOpen}
                  onToggleDistractors={() => setDistractorsOpen((prev) => !prev)}
                />
              </div>
            )}
            <div key={activeQuestion.id} className={slideInClass}>
              <QuestionCardBody
                q={activeQuestion}
                rootQuestionId={question.id}
                collapsed={collapsed}
                localReveal={localReveal}
                benchmark={benchmark}
                distractorsOpen={distractorsOpen}
                onToggleDistractors={() => setDistractorsOpen((prev) => !prev)}
              />
            </div>
          </div>

          {!collapsed && (
            <div ref={footerSectionRef} data-no-card-toggle="true">
              {/* Action Footer */}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--border-color)] pt-3">
                <div className="mr-auto flex items-center gap-1.5">
                  <Button
                    variant={localReveal ? 'secondary' : 'outline'}
                    size="sm"
                    aria-pressed={localReveal}
                    aria-label={localReveal ? 'Hide feedback' : 'Show feedback'}
                    onClick={() => setLocalReveal((prev) => !prev)}
                  >
                    {localReveal ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    Feedback
                  </Button>

                  {localReveal && onToggleGlobalReveal && (
                    <Button
                      variant={globalReveal ? 'primary' : 'outline'}
                      size="sm"
                      aria-pressed={globalReveal}
                      aria-label={
                        globalReveal
                          ? 'Hide feedback for all questions'
                          : 'Reveal feedback for all questions'
                      }
                      onClick={onToggleGlobalReveal}
                    >
                      {globalReveal ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Hide All
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Reveal All
                        </>
                      )}
                    </Button>
                  )}
                </div>

                {onUpdateMark && (
                  <Button
                    variant={isMarked ? 'secondary' : 'outline'}
                    size="sm"
                    aria-expanded={markOpen}
                    aria-label={isMarked ? 'Edit question marks' : 'Mark question'}
                    onClick={() => setMarkOpen((prev) => !prev)}
                    className={cn(
                      isMarked &&
                        'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/80 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60',
                    )}
                  >
                    <Bookmark className={cn('h-3.5 w-3.5', isMarked && 'fill-current')} />
                    {isMarked ? 'Marked' : 'Mark'}
                  </Button>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (onSuggestCorrection) {
                      onSuggestCorrection(activeQuestion);
                    } else {
                      onDeferredAction?.('Connect question errata handler to submit corrections.');
                    }
                  }}
                >
                  <FileWarning className="h-3.5 w-3.5" />
                  Suggest/Discuss
                </Button>

                <div ref={addSplitGroupRef} className="inline-flex items-center">
                  <Button
                    variant={showInUse || showInPool ? 'secondary' : 'outline'}
                    size="sm"
                    disabled={disableQuizAndVariantActions || (inActiveQuiz && !onRemoveFromQuiz)}
                    onClick={
                      disableQuizAndVariantActions
                        ? undefined
                        : inActiveQuiz
                          ? () => activeQuiz && onRemoveFromQuiz?.(activeQuiz.id, activeQuestion.id)
                          : inAnyQuizExplicit || inActiveQuizPool || inAnyQuizPool
                            ? () => quizSelectTriggerRef.current?.click()
                            : handlePrimaryAdd
                    }
                    aria-label={
                      inActiveQuizPool
                        ? `${activeQuestion.displayId} is in a dynamic pool in ${activeQuiz?.name ?? 'quiz'}`
                        : inAnyQuizPool
                          ? `${activeQuestion.displayId} is in a dynamic pool in: ${poolQuizNames.join(', ')}`
                          : inActiveQuiz && onRemoveFromQuiz
                            ? `Remove ${activeQuestion.displayId} from ${activeQuiz?.name ?? 'quiz'}`
                            : inAnyQuizExplicit
                              ? `${activeQuestion.displayId} is used in: ${explicitQuizNames.join(', ')}`
                              : undefined
                    }
                    title={
                      disableQuizAndVariantActions
                        ? disabledQuizAndVariantTooltip
                        : inActiveQuizPool
                          ? `Included in a dynamic pool in ${activeQuiz?.name ?? 'quiz'}`
                          : inAnyQuizPool
                            ? `Included in a dynamic pool in: ${poolQuizNames.join(', ')}`
                            : inActiveQuiz && onRemoveFromQuiz
                              ? `Remove from ${activeQuiz?.name ?? 'quiz'}`
                              : inAnyQuizExplicit
                                ? `Used in: ${explicitQuizNames.join(', ')}`
                                : undefined
                    }
                    className={cn(
                      inActiveQuiz &&
                        'group border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100',
                      (inAnyQuizExplicit || showInPool) &&
                        'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/70',
                      showAddDropdown && 'rounded-r-none border-r-0',
                    )}
                  >
                    {showInUse ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>In Use</span>
                        {canDirectRemove && (
                          <span
                            aria-hidden="true"
                            className="ml-0.5 inline-flex items-center justify-center rounded border border-emerald-200 bg-white/80 p-0.5 text-slate-500 shadow-2xs transition-colors group-hover:border-rose-200 group-hover:bg-rose-50 group-hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </span>
                        )}
                      </>
                    ) : showInPool ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>In Pool</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        Add to Quiz
                      </>
                    )}
                  </Button>

                  {showAddDropdown && onAddToQuiz && (
                    <Select
                      triggerRef={quizSelectTriggerRef}
                      ignoreOutsideClickRef={addSplitGroupRef}
                      variant="splitButton"
                      align="end"
                      showCheckmark={false}
                      highlightSelected={false}
                      aria-label={`Add ${activeQuestion.displayId} to another quiz`}
                      value=""
                      onOpenChange={handleQuizMenuOpenChange}
                      onChange={(selectedKey) => {
                        if (selectedKey.startsWith('toggle:')) {
                          const quizId = selectedKey.slice('toggle:'.length);
                          setExpandedQuizIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(quizId)) {
                              next.delete(quizId);
                            } else {
                              next.add(quizId);
                            }
                            return next;
                          });
                          return;
                        }
                        const action = addDropdownActions.get(selectedKey);
                        if (action) {
                          if (action.remove) {
                            onRemoveFromQuiz?.(action.quizId, activeQuestion.id);
                          } else {
                            onAddToQuiz(action.quizId, activeQuestion.id, action.target);
                          }
                        }
                      }}
                      menuClassName="min-w-[220px]"
                      options={addDropdownOptions}
                    />
                  )}
                </div>

                <Button
                  variant={variantsOpen ? 'secondary' : 'outline'}
                  size="sm"
                  disabled={disableQuizAndVariantActions}
                  aria-expanded={variantsOpen}
                  title={disableQuizAndVariantActions ? disabledQuizAndVariantTooltip : undefined}
                  onClick={handleToggleVariants}
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  Variants/Remix ({totalCount})
                </Button>
              </div>

              {!markOpen && savedNote.trim().length > 0 && (
                <div className="mt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMarkOpen(true);
                      setNotesOpen(true);
                    }}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1 text-xs text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 cursor-pointer"
                    title="Click to edit note"
                  >
                    <StickyNote className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="truncate">{savedNote}</span>
                  </button>
                </div>
              )}

              {markOpen && onUpdateMark && (
                <QuestionMarkPanel
                  activeQuestionId={activeQuestion.id}
                  activeMark={activeMark}
                  notesOpen={notesOpen}
                  noteDraft={noteDraft}
                  savedNote={savedNote}
                  onToggleNotesOpen={() => setNotesOpen((prev) => !prev)}
                  onNoteDraftChange={setNoteDraft}
                  onCommitNoteDraft={commitNoteDraft}
                  onUpdateMark={onUpdateMark}
                />
              )}

              {variantsOpen && (
                <QuestionVariantsBar
                  rootQuestionId={question.id}
                  activeQuestion={activeQuestion}
                  totalVariants={totalVariants}
                  loadedVariantsCount={variants.length}
                  activeVariantIndex={activeVariantIndex}
                  remixStartIndex={remixStartIndex}
                  localRemixes={localRemixes}
                  activeRemix={activeRemix}
                  variantsLoading={variantsLoading}
                  onSelectVariant={transitionToVariant}
                  onOpenRemix={onOpenRemix}
                  onDeleteRemix={onDeleteRemix}
                  onDeferredAction={onDeferredAction}
                />
              )}
            </div>
          )}
        </div>
      </Card>
    </CardMenuContext.Provider>
  );
});

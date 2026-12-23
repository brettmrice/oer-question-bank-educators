import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  FileWarning,
  GitBranch,
  GitFork,
  GripVertical,
  Lightbulb,
  Pencil,
  Plus,
  StickyNote,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { sanitizeGitHubUrl } from '@/lib/urlSafety';
import {
  CardMenuContext,
  type CardMenuCloseReason,
} from '@/components/ui/cardMenuContext';
import { Select, type SelectCloseReason, type SelectOption } from '@/components/ui/Select';
import { Button, Card, Checkbox } from '@/components/ui/primitives';
import type {
  QuestionRating,
  QuizWorkspaceRecord,
  RemixedQuestionRecord,
  SavedQuestionRecord,
} from '@/lib/db';
import { NOTE_MAX_LENGTH, isQuestionMarked } from '@/lib/quizStore';
import {
  computeQuizNumbering,
  findMatchingPoolGroupIds,
  findQuestionLocation,
  hasQuizSectionsOrGroups,
  isPoolBackedGroup,
  normalizeQuizStructure,
  type QuizAddTarget,
} from '@/lib/quizStructure';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import type { QuestionBenchmark } from '@/lib/learnerApi';
import {
  formatAvgSeconds,
  getDiscriminationBand,
  getDiscriminationLabel,
  getEmpiricalDifficultyLabel,
  getEmpiricalDifficultyTier,
} from '@/lib/psychometrics';
import {
  BLOOM_META,
  buildCompactHeaderSteps,
  cn,
  formatAscpBreadcrumb,
  selectCompactHeaderStep,
} from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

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

const SLIDE_DURATION_MS = 450;

const NON_TOGGLE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [data-no-card-toggle="true"]';

function isCardSurfaceToggleTarget(
  target: EventTarget | null,
  cardElement: HTMLElement,
  footerElement?: HTMLElement | null,
  clientY?: number,
): boolean {
  if (!(target instanceof Element)) return false;
  if (!cardElement.contains(target)) return false;
  if (target.closest(NON_TOGGLE_SELECTOR)) return false;
  if (footerElement && typeof clientY === 'number') {
    const footerRect = footerElement.getBoundingClientRect();
    if (footerRect.height > 0 && clientY >= footerRect.top) {
      return false;
    }
  }
  return true;
}

interface HeaderLayoutSnapshot {
  width: number;
  breadcrumbFont: string;
  metaFont: string;
}

interface QuestionCardListLayoutStore {
  getSnapshot: () => HeaderLayoutSnapshot | null;
  subscribe: (listener: () => void) => () => void;
  registerRow: (
    row: HTMLDivElement,
    breadcrumbEl: HTMLSpanElement | null,
    metaEl: HTMLSpanElement | null,
  ) => () => void;
}

const QuestionCardListLayoutContext = createContext<QuestionCardListLayoutStore | null>(null);

/**
 * Shares a single ResizeObserver and CSS font probe across all QuestionCardHeader
 * instances in a list so scrolling never spawns N ResizeObservers or double-renders.
 */
export function QuestionCardListLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const store = useMemo<QuestionCardListLayoutStore>(() => {
    let snapshot: HeaderLayoutSnapshot | null = null;
    const listeners = new Set<() => void>();
    const entries = new Map<
      HTMLDivElement,
      { breadcrumbEl: HTMLSpanElement | null; metaEl: HTMLSpanElement | null }
    >();
    let observedRow: HTMLDivElement | null = null;
    let observer: ResizeObserver | null = null;

    const notify = () => {
      for (const listener of listeners) {
        listener();
      }
    };

    const measureRow = (row: HTMLDivElement, measuredWidth?: number) => {
      const meta = entries.get(row);
      const nextWidth = measuredWidth ?? row.getBoundingClientRect().width;
      if (nextWidth <= 0) return;
      const breadcrumbFont =
        (meta?.breadcrumbEl && getComputedStyle(meta.breadcrumbEl).font) ||
        snapshot?.breadcrumbFont ||
        '500 12px system-ui, sans-serif';
      const metaFont =
        (meta?.metaEl && getComputedStyle(meta.metaEl).font) ||
        snapshot?.metaFont ||
        '600 11px ui-monospace, monospace';
      if (
        snapshot &&
        snapshot.width === nextWidth &&
        snapshot.breadcrumbFont === breadcrumbFont &&
        snapshot.metaFont === metaFont
      ) {
        return;
      }
      snapshot = { width: nextWidth, breadcrumbFont, metaFont };
      notify();
    };

    const attachObserverTo = (row: HTMLDivElement | null) => {
      if (observedRow === row) return;
      if (observer && observedRow) {
        observer.unobserve(observedRow);
      }
      observedRow = row;
      if (!row) return;
      if (!observer && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver((roEntries) => {
          const target = observedRow;
          if (!target) return;
          const width = roEntries[0]?.contentRect.width ?? target.getBoundingClientRect().width;
          measureRow(target, width);
        });
      }
      if (observer) {
        observer.observe(row);
      }
      measureRow(row);
    };

    return {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      registerRow: (row, breadcrumbEl, metaEl) => {
        entries.set(row, { breadcrumbEl, metaEl });
        if (!observedRow) {
          attachObserverTo(row);
        } else if (!snapshot) {
          measureRow(row);
        }
        return () => {
          entries.delete(row);
          if (observedRow === row) {
            const nextRow = entries.keys().next().value ?? null;
            attachObserverTo(nextRow);
          }
          if (entries.size === 0 && observer) {
            observer.disconnect();
            observer = null;
          }
        };
      },
    };
  }, []);

  return (
    <QuestionCardListLayoutContext.Provider value={store}>
      {children}
    </QuestionCardListLayoutContext.Provider>
  );
}

interface PreparedQuizDropdownMeta {
  questionIdSet: Set<string>;
  hasStructure: boolean;
  normItems: ReturnType<typeof normalizeQuizStructure>['items'] | null;
  numbering: ReturnType<typeof computeQuizNumbering> | null;
  groupQuestionSets: Map<string, Set<string>>;
}

const quizDropdownMetaCache = new WeakMap<QuizWorkspaceRecord, PreparedQuizDropdownMeta>();

function getPreparedQuizDropdownMeta(qz: QuizWorkspaceRecord): PreparedQuizDropdownMeta {
  const cached = quizDropdownMetaCache.get(qz);
  if (cached) return cached;

  const questionIdSet = new Set(qz.questionIds);
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(qz.structure);
  const hasStructure = Boolean(qz.structure && (hasSections || hasGroups));
  let normItems: ReturnType<typeof normalizeQuizStructure>['items'] | null = null;
  let numbering: ReturnType<typeof computeQuizNumbering> | null = null;
  const groupQuestionSets = new Map<string, Set<string>>();

  if (hasStructure && qz.structure) {
    const norm = normalizeQuizStructure(qz.questionIds, qz.structure);
    normItems = norm.items;
    numbering = computeQuizNumbering(norm);
    for (const item of norm.items) {
      if (item.type === 'group') {
        groupQuestionSets.set(item.id, new Set(item.questionIds));
      } else if (item.type === 'section') {
        for (const child of item.items) {
          if (child.type === 'group') {
            groupQuestionSets.set(child.id, new Set(child.questionIds));
          }
        }
      }
    }
  }

  const meta: PreparedQuizDropdownMeta = {
    questionIdSet,
    hasStructure,
    normItems,
    numbering,
    groupQuestionSets,
  };
  quizDropdownMetaCache.set(qz, meta);
  return meta;
}

const LAZY_QUIZ_MENU_PLACEHOLDER: SelectOption<string>[] = [
  { value: '__loading__', label: 'Loading quizzes…', disabled: true },
];

const QuestionCardHeader = React.memo(function QuestionCardHeader({
  q,
}: {
  q: QuestionRecord;
}): React.ReactElement {
  const listLayoutStore = useContext(QuestionCardListLayoutContext);
  const sharedLayout = useSyncExternalStore(
    listLayoutStore ? listLayoutStore.subscribe : () => () => {},
    listLayoutStore ? listLayoutStore.getSnapshot : () => null,
  );

  const qBloom = BLOOM_META[q.bloomLevel] ?? {
    label: q.bloomLevel,
    short: q.bloomLevel,
    className: 'bg-[var(--bg-primary)] text-[var(--text-primary)] border-[var(--border-color)]',
  };
  const steps = useMemo(
    () =>
      buildCompactHeaderSteps(
        q.ascpPath,
        q.disciplineCode,
        qBloom.label,
        qBloom.short,
        q.difficulty,
      ),
    [q.ascpPath, q.disciplineCode, qBloom.label, qBloom.short, q.difficulty],
  );
  const [localHeaderLayout, setLocalHeaderLayout] = useState<HeaderLayoutSnapshot | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const breadcrumbRef = useRef<HTMLSpanElement | null>(null);
  const metaRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    if (listLayoutStore) {
      return listLayoutStore.registerRow(row, breadcrumbRef.current, metaRef.current);
    }
    const updateWidth = (measuredWidth?: number) => {
      const nextWidth = measuredWidth ?? row.getBoundingClientRect().width;
      if (nextWidth <= 0) return;
      const breadcrumbFont =
        (breadcrumbRef.current && getComputedStyle(breadcrumbRef.current).font) ||
        '500 12px system-ui, sans-serif';
      const metaFont =
        (metaRef.current && getComputedStyle(metaRef.current).font) ||
        '600 11px ui-monospace, monospace';
      setLocalHeaderLayout((prev) =>
        prev &&
        prev.width === nextWidth &&
        prev.breadcrumbFont === breadcrumbFont &&
        prev.metaFont === metaFont
          ? prev
          : { width: nextWidth, breadcrumbFont, metaFont },
      );
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? row.getBoundingClientRect().width;
      updateWidth(width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [listLayoutStore]);

  const headerLayout = listLayoutStore ? sharedLayout : localHeaderLayout;

  const { stepIndex, wraps } = useMemo(() => {
    if (!headerLayout || headerLayout.width <= 0) {
      return { stepIndex: 0, wraps: false };
    }
    return selectCompactHeaderStep(
      steps,
      headerLayout.width,
      headerLayout.breadcrumbFont,
      headerLayout.metaFont,
    );
  }, [steps, headerLayout]);

  const activeStep = steps[stepIndex];

  return (
    <div
      ref={rowRef}
      className={cn(
        'flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]',
        wraps ? 'flex-wrap' : 'flex-nowrap',
      )}
    >
      <span
        ref={breadcrumbRef}
        title={formatAscpBreadcrumb(q.ascpPath)}
        className={cn(
          'min-w-0 font-medium text-[var(--text-secondary)]',
          !wraps && 'truncate',
        )}
      >
        {activeStep.breadcrumb}
      </span>
      <span
        ref={metaRef}
        title={`BLOOM: ${qBloom.label} | DIFFICULTY: ${q.difficulty} / 10`}
        className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
      >
        {activeStep.meta}
      </span>
    </div>
  );
});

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
  const lastCheckboxShiftKeyRef = useRef(false);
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
    const actions = new Map<string, { quizId: string; target?: QuizAddTarget; remove?: boolean }>();
    if (collapsed || !showAddDropdown) {
      return { options: [] as SelectOption<string>[], actions };
    }
    if (!quizMenuOpen) {
      return { options: LAZY_QUIZ_MENU_PLACEHOLDER, actions };
    }
    const options: SelectOption<string>[] = [];
    for (const qz of quizzes) {
      const meta = getPreparedQuizDropdownMeta(qz);
      const inQuizExplicit = meta.questionIdSet.has(activeQuestion.id);
      const matchingPoolIds = qz.structure
        ? findMatchingPoolGroupIds(qz.structure, activeQuestion)
        : new Set<string>();
      const inQuizPool = matchingPoolIds.size > 0;
      const inQuiz = inQuizExplicit || inQuizPool;

      if (!meta.hasStructure || !meta.normItems || !meta.numbering) {
        const quizKey = `quiz:${qz.id}`;
        actions.set(
          quizKey,
          inQuizExplicit && onRemoveFromQuiz
            ? { quizId: qz.id, remove: true }
            : { quizId: qz.id },
        );
        options.push({
          value: quizKey,
          label: qz.name,
          selected: inQuiz,
          renderLabel: (
            <span className="flex items-center gap-2 truncate font-medium">
              {inQuiz ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="truncate">{qz.name}</span>
            </span>
          ),
        });
        continue;
      }

      const isExpanded = expandedQuizIds.has(qz.id);
      options.push({
        value: `toggle:${qz.id}`,
        label: qz.name,
        selected: inQuiz,
        keepOpen: true,
        renderLabel: (
          <span className="flex w-full items-center justify-between gap-2 truncate font-medium">
            <span className="flex min-w-0 items-center gap-2 truncate">
              {inQuiz ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="truncate">{qz.name}</span>
            </span>
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            )}
          </span>
        ),
      });

      if (!isExpanded) continue;

      if (inQuizPool) {
        for (const item of meta.normItems) {
          if (item.type === 'group') {
            const slot = meta.numbering.byGroupId[item.id]?.slotLabel ?? '—';
            const gLabel = item.title || `Pick ${item.pickCount}/${item.questionIds.length}`;
            const matched = matchingPoolIds.has(item.id);
            options.push({
              value: `grp:${qz.id}:${item.id}`,
              label: `${qz.name} — ${gLabel}`,
              disabled: true,
              selected: matched,
              title: matched ? 'Already included in this dynamic pool' : 'Dynamic bank pool',
              renderLabel: (
                <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
                  {matched ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <span className="text-[var(--text-secondary)]">↳</span>
                  )}
                  <span className="truncate">
                    Pool #{slot}: {gLabel}
                  </span>
                </span>
              ),
            });
          } else if (item.type === 'section') {
            options.push({
              value: `sec:${qz.id}:${item.id}`,
              label: `${qz.name} — ${item.title}`,
              disabled: true,
              renderLabel: (
                <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
                  <span className="text-[var(--text-secondary)]">↳</span>
                  <span className="truncate font-medium">Section: {item.title}</span>
                </span>
              ),
            });
            for (const child of item.items) {
              if (child.type === 'group') {
                const slot = meta.numbering.byGroupId[child.id]?.slotLabel ?? '—';
                const gLabel = child.title || `Pick ${child.pickCount}/${child.questionIds.length}`;
                const matched = matchingPoolIds.has(child.id);
                options.push({
                  value: `grp:${qz.id}:${child.id}`,
                  label: `${qz.name} — ${item.title} — Pool #${slot}`,
                  disabled: true,
                  selected: matched,
                  title: matched ? 'Already included in this dynamic pool' : 'Dynamic bank pool',
                  renderLabel: (
                    <span className="flex items-center gap-1.5 pl-7 text-[11px] truncate">
                      {matched ? (
                        <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <span className="text-[var(--text-secondary)]">↳</span>
                      )}
                      <span className="truncate">
                        Pool #{slot}: {gLabel}
                      </span>
                    </span>
                  ),
                });
              }
            }
          }
        }
        continue;
      }

      const explicitLoc = inQuizExplicit
        ? findQuestionLocation({ items: meta.normItems }, activeQuestion.id)
        : null;
      const isAtTop = Boolean(
        explicitLoc && explicitLoc.container.type === 'root' && explicitLoc.index === 0,
      );
      const isAtBottom = Boolean(
        explicitLoc &&
          explicitLoc.container.type === 'root' &&
          explicitLoc.index > 0 &&
          explicitLoc.index === meta.normItems.length - 1,
      );

      const topKey = `top:${qz.id}`;
      actions.set(
        topKey,
        isAtTop && onRemoveFromQuiz
          ? { quizId: qz.id, remove: true }
          : { quizId: qz.id, target: { index: 0 } },
      );
      options.push({
        value: topKey,
        label: `${qz.name} — Top of Quiz`,
        selected: isAtTop,
        renderLabel: (
          <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
            {isAtTop ? (
              <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <span className="text-[var(--text-secondary)]">↳</span>
            )}
            <span className="truncate font-medium">Top of Quiz</span>
          </span>
        ),
      });

      for (const item of meta.normItems) {
        if (item.type === 'group') {
          const isDynamicPool = isPoolBackedGroup(item);
          const slot = meta.numbering.byGroupId[item.id]?.slotLabel ?? '—';
          const gName = item.title || `Group #${slot}`;
          const key = `grp:${qz.id}:${item.id}`;
          const inThisGroup =
            !isDynamicPool && Boolean(meta.groupQuestionSets.get(item.id)?.has(activeQuestion.id));
          if (!isDynamicPool) {
            actions.set(
              key,
              inThisGroup && onRemoveFromQuiz
                ? { quizId: qz.id, remove: true }
                : { quizId: qz.id, target: { groupId: item.id } },
            );
          }
          options.push({
            value: key,
            label: `${qz.name} — ${gName}`,
            disabled: isDynamicPool,
            selected: inThisGroup,
            title: isDynamicPool ? 'Dynamic bank pool' : undefined,
            renderLabel: (
              <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
                {inThisGroup ? (
                  <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <span className="text-[var(--text-secondary)]">↳</span>
                )}
                <span className="truncate">
                  Pool #{slot}: {item.title || `Pick ${item.pickCount}/${item.questionIds.length}`}
                </span>
              </span>
            ),
          });
        } else if (item.type === 'section') {
          const secKey = `sec:${qz.id}:${item.id}`;
          const inThisSection = Boolean(
            explicitLoc &&
              explicitLoc.container.type === 'section' &&
              explicitLoc.sectionId === item.id,
          );
          actions.set(
            secKey,
            inThisSection && onRemoveFromQuiz
              ? { quizId: qz.id, remove: true }
              : { quizId: qz.id, target: { sectionId: item.id } },
          );
          options.push({
            value: secKey,
            label: `${qz.name} — ${item.title}`,
            selected: inThisSection,
            renderLabel: (
              <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
                {inThisSection ? (
                  <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <span className="text-[var(--text-secondary)]">↳</span>
                )}
                <span className="truncate font-medium">Section: {item.title}</span>
              </span>
            ),
          });
          for (const child of item.items) {
            if (child.type === 'group') {
              const isDynamicPool = isPoolBackedGroup(child);
              const slot = meta.numbering.byGroupId[child.id]?.slotLabel ?? '—';
              const key = `grp:${qz.id}:${child.id}`;
              const inThisGroup =
                !isDynamicPool &&
                Boolean(meta.groupQuestionSets.get(child.id)?.has(activeQuestion.id));
              if (!isDynamicPool) {
                actions.set(
                  key,
                  inThisGroup && onRemoveFromQuiz
                    ? { quizId: qz.id, remove: true }
                    : {
                        quizId: qz.id,
                        target: { sectionId: item.id, groupId: child.id },
                      },
                );
              }
              options.push({
                value: key,
                label: `${qz.name} — ${item.title} — Pool #${slot}`,
                disabled: isDynamicPool,
                selected: inThisGroup,
                title: isDynamicPool ? 'Dynamic bank pool' : undefined,
                renderLabel: (
                  <span className="flex items-center gap-1.5 pl-7 text-[11px] truncate">
                    {inThisGroup ? (
                      <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <span className="text-[var(--text-secondary)]">↳</span>
                    )}
                    <span className="truncate">
                      Pool #{slot}:{' '}
                      {child.title || `Pick ${child.pickCount}/${child.questionIds.length}`}
                    </span>
                  </span>
                ),
              });
            }
          }
        }
      }

      const bottomKey = `bottom:${qz.id}`;
      actions.set(
        bottomKey,
        isAtBottom && onRemoveFromQuiz
          ? { quizId: qz.id, remove: true }
          : { quizId: qz.id, target: { index: Number.MAX_SAFE_INTEGER } },
      );
      options.push({
        value: bottomKey,
        label: `${qz.name} — Bottom of Quiz`,
        selected: isAtBottom,
        renderLabel: (
          <span className="flex items-center gap-1.5 pl-4 text-[11px] truncate">
            {isAtBottom ? (
              <Check className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <span className="text-[var(--text-secondary)]">↳</span>
            )}
            <span className="truncate font-medium">Bottom of Quiz</span>
          </span>
        ),
      });
    }
    return { options, actions };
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

  const renderQuestionContent = (q: QuestionRecord) => {
    const showInfoBox =
      localReveal && Boolean(q.objective || q.hint || q.difficultyRationale);
    const hasBenchmark = Boolean(
      q.id === question.id && benchmark && !benchmark.insufficientSample && typeof benchmark.correctPct === 'number',
    );
    const optionPctEntries =
      hasBenchmark && benchmark?.optionPcts
        ? Object.entries(benchmark.optionPcts).sort(([a], [b]) => a.localeCompare(b))
        : [];
    const diffTier =
      hasBenchmark && typeof benchmark?.correctPct === 'number'
        ? getEmpiricalDifficultyTier(benchmark.correctPct)
        : null;
    const discBand =
      hasBenchmark && typeof benchmark?.discrimination === 'number'
        ? getDiscriminationBand(benchmark.discrimination)
        : null;

    return (
      <>
        {/* Top Row: ASCP Path (left) & Bloom / Difficulty (right) */}
        <QuestionCardHeader
          key={`${q.id}-${q.ascpPath}-${q.bloomLevel}-${q.difficulty}`}
          q={q}
        />

        {hasBenchmark && benchmark && diffTier && (
          <div
            data-no-card-toggle="true"
            className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]"
          >
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium tabular-nums',
                diffTier === 'hard'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300'
                  : diffTier === 'easy'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300',
              )}
              title={`Global accuracy across n=${benchmark.attemptCount} learners`}
            >
              Global: {benchmark.correctPct}% ({getEmpiricalDifficultyLabel(diffTier)})
            </span>
            <span className="inline-flex items-center rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-0.5 text-[var(--text-secondary)] tabular-nums">
              Avg {formatAvgSeconds(benchmark.avgTimeMs)}
            </span>
            <span className="inline-flex items-center rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-0.5 text-[var(--text-secondary)] tabular-nums">
              n={benchmark.attemptCount}
            </span>
            {discBand && typeof benchmark.discrimination === 'number' && (
              <span
                className={cn(
                  'inline-flex items-center rounded-md border px-2 py-0.5 font-medium tabular-nums',
                  discBand === 'good'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : discBand === 'fair'
                      ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300'
                      : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300',
                )}
                title={`Point-biserial discrimination (n=${benchmark.discN ?? 0} attempts with >=5 items)`}
              >
                r_pb {benchmark.discrimination >= 0 ? `+${benchmark.discrimination.toFixed(2)}` : benchmark.discrimination.toFixed(2)} ({getDiscriminationLabel(discBand)})
              </span>
            )}
            {optionPctEntries.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDistractorsOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Distractors
                {distractorsOpen ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        )}

        {hasBenchmark && distractorsOpen && optionPctEntries.length > 0 && (
          <div
            data-no-card-toggle="true"
            className="mt-2 max-w-md space-y-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-2.5 text-[11px]"
          >
            <div className="font-semibold text-[var(--text-secondary)]">
              Global Option Selection Breakdown
            </div>
            {optionPctEntries.map(([label, pct]) => {
              const optMatch = q.options.find((o) => o.label === label);
              const isCorrectOpt = optMatch?.weight === 100;
              return (
                <div key={label} className="flex items-center gap-2">
                  <span
                    className={cn(
                      'w-5 font-mono font-bold',
                      isCorrectOpt
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[var(--text-secondary)]',
                    )}
                  >
                    {label}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        isCorrectOpt ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500',
                      )}
                      style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                    />
                  </div>
                  <span className="w-11 text-right font-mono tabular-nums text-[var(--text-primary)]">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Question Text */}
        <p className="mt-2.5 text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
          <FormattedText text={q.questionText} />
        </p>

        {!collapsed && (
          <>
            {/* Options */}
            <div className="mt-3 w-fit max-w-full space-y-2">
              {q.options.map((opt) => {
                const isCorrect = opt.weight === 100;
                const highlightCorrect = isCorrect;
                return (
                  <div
                    key={opt.label}
                    className={cn(
                      'flex items-stretch overflow-hidden rounded-lg border text-sm transition-colors',
                      highlightCorrect
                        ? 'border-emerald-300 dark:border-emerald-700/80 bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
                    )}
                  >
                    <div
                      className={cn(
                        'flex w-10 shrink-0 items-center justify-center border-r',
                        highlightCorrect
                          ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                          : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]',
                      )}
                    >
                      {highlightCorrect ? (
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                          aria-label="Correct answer"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 rounded-full border-2 border-[var(--border-color)] bg-[var(--bg-surface)]"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 px-3 py-2">
                      <div className="leading-snug">
                        <FormattedText text={opt.text} />
                      </div>
                      {localReveal && opt.feedback && (
                        <p
                          className={cn(
                            'mt-1.5 text-xs leading-relaxed',
                            isCorrect
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-[var(--text-secondary)]',
                          )}
                        >
                          <FormattedText text={opt.feedback} />
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Objective, Hint & Difficulty Rationale */}
            {showInfoBox && (
              <div className="mt-3 flex w-fit max-w-full items-stretch overflow-hidden rounded-lg border border-amber-200/80 dark:border-amber-800/60 bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]">
                <div className="flex w-10 shrink-0 items-center justify-center border-r border-amber-200/80 dark:border-amber-800/60 bg-amber-100/75 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
                  <Lightbulb className="h-4 w-4 shrink-0" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 p-3">
                  {q.objective && (
                    <p className="text-[var(--text-primary)]">
                      <strong className="font-semibold text-[var(--text-primary)]">Objective:</strong>{' '}
                      <FormattedText text={q.objective} />
                    </p>
                  )}
                  {localReveal && q.hint && (
                    <p>
                      <strong className="font-semibold text-[var(--text-primary)]">Hint:</strong>{' '}
                      <FormattedText text={q.hint} />
                    </p>
                  )}
                  {localReveal && q.difficultyRationale && (
                    <p className="text-[var(--text-secondary)]">
                      <strong className="font-semibold text-[var(--text-primary)]">Difficulty Rationale:</strong>{' '}
                      <FormattedText text={q.difficultyRationale} />
                    </p>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </>
    );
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
        <div
          className={cn(
            'rounded-t-xl',
            collapsed ? '-mx-5 -mt-3.5 px-5 pt-3.5 mb-2.5' : '-mx-5 -mt-5 px-5 pt-5 mb-3',
            quizPosition.dragHandle &&
              (quizPosition.isDragging ? 'cursor-grabbing' : 'cursor-grab'),
          )}
        >
          <div
            className={cn(
              'flex items-center justify-between gap-2 border-b border-[var(--border-color)]',
              collapsed ? 'pb-2' : 'pb-2.5',
            )}
          >
          <div className="flex items-center gap-2 min-w-0">
            {quizPosition.onToggleSelected && (
              <span
                data-no-card-toggle="true"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center"
              >
                <Checkbox
                  checked={Boolean(quizPosition.selected)}
                  onClick={(e) => {
                    lastCheckboxShiftKeyRef.current = e.shiftKey;
                  }}
                  onChange={(e) => {
                    const shiftKey =
                      lastCheckboxShiftKeyRef.current ||
                      Boolean((e.nativeEvent as MouseEvent | undefined)?.shiftKey);
                    lastCheckboxShiftKeyRef.current = false;
                    quizPosition.onToggleSelected?.({ shiftKey });
                  }}
                  ariaLabel={`Select question #${quizPosition.label ?? quizPosition.index + 1}`}
                />
              </span>
            )}
            {quizPosition.dragHandle && (
              <GripVertical
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] opacity-70 cursor-grab active:cursor-grabbing"
                aria-hidden="true"
              />
            )}
            <span className="tabular-nums text-base font-semibold leading-none text-[var(--text-primary)]">
              {quizPosition.label ?? quizPosition.index + 1}
            </span>
          </div>
          {(quizPosition.onMoveUp ||
            quizPosition.onMoveDown ||
            quizPosition.extraHeaderActions ||
            onToggleCollapsed) && (
            <div className="flex items-center gap-1">
              {quizPosition.extraHeaderActions}
              {quizPosition.onMoveUp && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={quizPosition.index <= 0}
                  onClick={quizPosition.onMoveUp}
                  aria-label={`Move question #${quizPosition.index + 1} up`}
                  title="Move question up"
                  className="h-7 w-7"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
              {quizPosition.onMoveDown && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={quizPosition.index >= quizPosition.total - 1}
                  onClick={quizPosition.onMoveDown}
                  aria-label={`Move question #${quizPosition.index + 1} down`}
                  title="Move question down"
                  className="h-7 w-7"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
              {onToggleCollapsed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onToggleCollapsed}
                  aria-expanded={!collapsed}
                  aria-label={
                    collapsed
                      ? `Expand question #${quizPosition.index + 1}`
                      : `Collapse question #${quizPosition.index + 1}`
                  }
                  title={collapsed ? 'Expand question' : 'Collapse question'}
                  className={cn(
                    'h-7 gap-1 px-2 text-xs',
                    isSurfaceHovered &&
                      'border-[var(--cream-border)] bg-[var(--cream-surface-soft)] text-[var(--text-primary)]',
                  )}
                >
                  {collapsed ? (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Expand</span>
                    </>
                  ) : (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Collapse</span>
                    </>
                  )}
                </Button>
              )}
            </div>
          )}
          </div>
        </div>
      )}
      <div className="overflow-hidden">
        <div className="relative overflow-hidden">
          {exitingQuestion && (
            <div
              key={`exit-${exitingQuestion.id}`}
              aria-hidden="true"
              className={cn('pointer-events-none absolute inset-x-0 top-0', slideOutClass)}
            >
              {renderQuestionContent(exitingQuestion)}
            </div>
          )}
          <div key={activeQuestion.id} className={slideInClass}>
            {renderQuestionContent(activeQuestion)}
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

        {/* Mark Options Pop-in Panel */}
        {markOpen && onUpdateMark && (
          <div
            data-no-card-toggle="true"
            className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2.5"
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant={activeMark?.rating === 'good' ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={activeMark?.rating === 'good'}
                onClick={() =>
                  onUpdateMark(activeQuestion.id, {
                    rating: activeMark?.rating === 'good' ? null : 'good',
                  })
                }
                className={cn(
                  'h-8 px-3 text-xs',
                  activeMark?.rating === 'good' &&
                    'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-700/70 dark:bg-emerald-950/40 dark:text-emerald-300',
                )}
              >
                <ThumbsUp className="h-3.5 w-3.5" />
                Good
              </Button>

              <Button
                type="button"
                variant={activeMark?.rating === 'bad' ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={activeMark?.rating === 'bad'}
                onClick={() =>
                  onUpdateMark(activeQuestion.id, {
                    rating: activeMark?.rating === 'bad' ? null : 'bad',
                  })
                }
                className={cn(
                  'h-8 px-3 text-xs',
                  activeMark?.rating === 'bad' &&
                    'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100/80 dark:border-rose-700/70 dark:bg-rose-950/40 dark:text-rose-300',
                )}
              >
                <ThumbsDown className="h-3.5 w-3.5" />
                Bad
              </Button>

              <Button
                type="button"
                variant={notesOpen || savedNote.trim().length > 0 ? 'secondary' : 'outline'}
                size="sm"
                aria-expanded={notesOpen}
                onClick={() => setNotesOpen((prev) => !prev)}
                className={cn(
                  'h-8 px-3 text-xs',
                  savedNote.trim().length > 0 &&
                    'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/80 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-300',
                )}
              >
                <StickyNote className="h-3.5 w-3.5" />
                Notes
              </Button>
            </div>

            {notesOpen && (
              <div className="flex flex-col gap-1.5 border-t border-[var(--border-color)] pt-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Question note"
                    maxLength={NOTE_MAX_LENGTH}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value.slice(0, NOTE_MAX_LENGTH))}
                    onBlur={commitNoteDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitNoteDraft();
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder="Add a short note for this question..."
                    className="h-8 min-w-0 flex-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-amber-400 focus:outline-none"
                  />
                  {(noteDraft.length > 0 || savedNote.length > 0) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="Clear note"
                      onClick={() => {
                        setNoteDraft('');
                        onUpdateMark(activeQuestion.id, { personalNote: '' });
                      }}
                      className="h-8 px-2 text-xs text-[var(--text-secondary)] hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                      Clear
                    </Button>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Saved locally to this browser (auto-saves on Enter or blur).</span>
                  <span className="font-mono tabular-nums">
                    {noteDraft.length}/{NOTE_MAX_LENGTH}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Variant Switcher Bar */}
        {variantsOpen && (
          <div
            data-no-card-toggle="true"
            className="mt-3 flex flex-col items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2"
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              {Array.from({ length: totalVariants }).map((_, idx) => {
                const isLoaded = idx < variants.length;
                const isActive = idx === activeVariantIndex;
                return (
                  <Button
                    key={`variant-${idx + 1}`}
                    variant="outline"
                    size="sm"
                    disabled={!isLoaded}
                    onClick={() => transitionToVariant(idx)}
                    className={cn(
                      'h-8 min-w-16 px-4 text-xs font-mono',
                      isActive &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] hover:bg-[var(--cream-surface-hover)] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    V{idx + 1}
                  </Button>
                );
              })}

              {localRemixes.map((remix, rIdx) => {
                const slotIdx = remixStartIndex + rIdx;
                const isActive = slotIdx === activeVariantIndex;
                return (
                  <Button
                    key={remix.id}
                    variant="outline"
                    size="sm"
                    onClick={() => transitionToVariant(slotIdx)}
                    title={`Local remix (${remix.question.displayId})`}
                    className={cn(
                      'h-8 min-w-16 px-3 text-xs font-mono',
                      isActive &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] hover:bg-[var(--cream-surface-hover)] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                      !isActive && 'border-teal-300 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70',
                    )}
                  >
                    R{rIdx + 1}
                  </Button>
                );
              })}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (onOpenRemix) {
                    onOpenRemix(activeQuestion, question.id);
                  } else {
                    onDeferredAction?.('Connect remix handler to create question variants.');
                  }
                }}
                className="h-8 border-dashed border-teal-400 dark:border-teal-600 bg-[var(--bg-surface)] px-3 text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
              >
                <GitFork className="h-3.5 w-3.5" />
                + Remix
              </Button>
            </div>

            {activeRemix && (onOpenRemix || onDeleteRemix) && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5 text-[11px] text-[var(--text-secondary)]">
                <span>Local remix</span>
                {activeRemix.submittedIssueNumber && sanitizeGitHubUrl(activeRemix.submittedIssueUrl) && (
                  <a
                    href={sanitizeGitHubUrl(activeRemix.submittedIssueUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-teal-700 dark:text-teal-300 underline"
                  >
                    Issue #{activeRemix.submittedIssueNumber}
                  </a>
                )}
                {onOpenRemix && (
                  <button
                    type="button"
                    onClick={() => onOpenRemix(activeRemix.question, question.id, activeRemix)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                )}
                {onDeleteRemix && (
                  <button
                    type="button"
                    onClick={() => {
                      transitionToVariant(0);
                      onDeleteRemix(activeRemix.id);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-100/70 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                )}
              </div>
            )}

            {variantsLoading && (
              <span className="text-[11px] text-[var(--text-secondary)]">Loading variants…</span>
            )}
          </div>
        )}
          </div>
        )}
      </div>
    </Card>
    </CardMenuContext.Provider>
  );
});

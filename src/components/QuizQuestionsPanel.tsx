import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsLeft,
  ChevronsUpDown,
  FileText,
  GitBranch,
  GripVertical,
  Info,
  Layers,
  Loader2,
  Pencil,
  Shuffle,
  Ungroup,
  X,
} from 'lucide-react';
import { QuestionCard, QuestionCardListLayoutProvider, type QuestionCardProps } from '@/components/QuestionCard';
import {
  ContainerDeleteMenu,
  DropIndicatorLine,
  GroupSimilarVariantsPicker,
  QuizInsertLine,
  QuizMoveTargetMenu,
} from '@/components/QuizStructureControls';
import {
  questionMatchesTopicFilter,
  type QuizTopicFilter,
} from '@/components/QuizTopicBreakdown';
import { SearchingPlaceholderList } from '@/components/SearchingPlaceholderList';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import type { QuizWorkspaceRecord, RemixedQuestionRecord } from '@/lib/db';
import { sampleDisciplineQuestions } from '@/lib/duckdb';
import {
  computeQuizNumbering,
  findQuestionLocation,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  isPoolBackedGroup,
  listQuizGroups,
  listQuizSections,
  normalizeQuizStructure,
  resolveGroupPoolSize,
  type QuizContainerRef,
  type QuizGroupNode,
  type QuizSectionNode,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface QuizQuestionsPanelProps {
  quiz: QuizWorkspaceRecord | null;
  questions: QuestionRecord[];
  loading: boolean;
  activeTopicFilter: QuizTopicFilter | null;
  onClearTopicFilter: () => void;
  onReturnToBank: () => void;
  onOpenQuizManager?: (quizId: string) => void;
  onReorderQuestion: (quizId: string, fromIndex: number, toIndex: number) => void | Promise<void>;
  scrollToQuestionRequest: { questionId: string; seq: number } | null;
  onActiveGroupChange?: (groupId: string | null) => void;
  onFocusedQuestionChange?: (questionId: string | null) => void;
  remixesByParent?: Record<string, RemixedQuestionRecord[]>;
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
  onMoveQuestion?: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => void | Promise<void>;
  onMoveGroup?: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => void | Promise<void>;
  onMoveSection?: (quizId: string, sectionId: string, toIndex: number) => void | Promise<void>;
  onReorderContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onBulkGroupQuestions?: (quizId: string, questionIds: string[]) => void | Promise<void>;
  onBulkMoveQuestionsToSection?: (
    quizId: string,
    questionIds: string[],
    targetSectionId: string | null,
  ) => void | Promise<void>;
  onAddVariantsToGroup?: (
    quizId: string,
    groupId: string,
    variantIds: string[],
  ) => void | Promise<void>;
  manifest?: ManifestData | null;
  onConvertPoolGroupToFixed?: (
    quizId: string,
    groupId: string,
    multiplier: 1 | 2 | 3,
  ) => void | Promise<void>;
  readOnlyPrebuilt?: {
    title: string;
    tags: string[];
    onClone?: () => void | Promise<void>;
  } | null;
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
}

const JUMP_HIGHLIGHT_STEPS = [
  { holdMs: 1000, fadeMs: 800 },
  { holdMs: 700, fadeMs: 650 },
  { holdMs: 450, fadeMs: 550 },
] as const;

interface JumpHighlightState {
  questionId: string;
  phase: 'active' | 'fading';
  fadeMs: number;
}

type DragPayload =
  | { kind: 'question'; questionId: string; sectionId: string | null; groupId: string | null; index: number }
  | { kind: 'group'; groupId: string; sectionId: string | null; index: number }
  | { kind: 'section'; sectionId: string; index: number };

type HoveredInsertTarget = { key: string; position: 'above' | 'below' } | null;

interface HoveredInsertStore {
  getForKey: (key: string) => 'above' | 'below' | null;
  set: (next: HoveredInsertTarget) => void;
  clearKey: (key: string) => void;
  subscribe: (key: string, listener: () => void) => () => void;
}

function createHoveredInsertStore(): HoveredInsertStore {
  let current: HoveredInsertTarget = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) {
      listener();
    }
  };

  const set = (next: HoveredInsertTarget) => {
    if (
      current === next ||
      (current && next && current.key === next.key && current.position === next.position)
    ) {
      return;
    }
    const prevKey = current?.key;
    current = next;
    notifyKey(prevKey);
    if (next?.key && next.key !== prevKey) {
      notifyKey(next.key);
    }
  };

  return {
    getForKey: (key: string) => (current && current.key === key ? current.position : null),
    set,
    clearKey: (key: string) => {
      if (current?.key === key) {
        set(null);
      }
    },
    subscribe: (key: string, listener: () => void) => {
      let listeners = listenersByKey.get(key);
      if (!listeners) {
        listeners = new Set();
        listenersByKey.set(key, listeners);
      }
      listeners.add(listener);
      return () => {
        const setForKey = listenersByKey.get(key);
        if (!setForKey) return;
        setForKey.delete(listener);
        if (setForKey.size === 0) {
          listenersByKey.delete(key);
        }
      };
    },
  };
}

interface FocusedQuestionStore {
  get: () => string | null;
  subscribe: (listener: () => void) => () => void;
  notify: () => void;
}

function createFocusedQuestionStore(getValue: () => string | null): FocusedQuestionStore {
  const listeners = new Set<() => void>();
  return {
    get: getValue,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

type PanelDropIndicatorState = {
  anchorKey: string;
  position: 'before' | 'after' | 'inside';
  sectionId: string | null;
  groupId: string | null;
  slotIndex?: number;
};

interface PanelDropIndicatorStore {
  get: () => PanelDropIndicatorState | null;
  getForKey: (anchorKey: string) => 'before' | 'after' | 'inside' | null;
  set: (next: PanelDropIndicatorState | null) => void;
  subscribe: (anchorKey: string, listener: () => void) => () => void;
}

function createPanelDropIndicatorStore(): PanelDropIndicatorStore {
  let current: PanelDropIndicatorState | null = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) {
      listener();
    }
  };

  const set = (next: PanelDropIndicatorState | null) => {
    if (
      current === next ||
      (current &&
        next &&
        current.anchorKey === next.anchorKey &&
        current.position === next.position &&
        current.sectionId === next.sectionId &&
        current.groupId === next.groupId &&
        current.slotIndex === next.slotIndex)
    ) {
      return;
    }
    const prevKey = current?.anchorKey;
    current = next;
    notifyKey(prevKey);
    if (next?.anchorKey && next.anchorKey !== prevKey) {
      notifyKey(next.anchorKey);
    }
  };

  return {
    get: () => current,
    getForKey: (anchorKey: string) =>
      current && current.anchorKey === anchorKey ? current.position : null,
    set,
    subscribe: (anchorKey: string, listener: () => void) => {
      let listeners = listenersByKey.get(anchorKey);
      if (!listeners) {
        listeners = new Set();
        listenersByKey.set(anchorKey, listeners);
      }
      listeners.add(listener);
      return () => {
        const setForKey = listenersByKey.get(anchorKey);
        if (!setForKey) return;
        setForKey.delete(listener);
        if (setForKey.size === 0) {
          listenersByKey.delete(anchorKey);
        }
      };
    },
  };
}

interface PanelDragPreviewState {
  left: number;
  top: number;
  width: number;
  label: string;
  outOfBounds?: boolean;
}

interface PanelDragPreviewStore {
  get: () => PanelDragPreviewState | null;
  set: (next: PanelDragPreviewState | null) => void;
  updateTop: (top: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createPanelDragPreviewStore(): PanelDragPreviewStore {
  let current: PanelDragPreviewState | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    get: () => current,
    set: (next) => {
      if (
        current === next ||
        (current &&
          next &&
          current.left === next.left &&
          current.top === next.top &&
          current.width === next.width &&
          current.label === next.label &&
          Boolean(current.outOfBounds) === Boolean(next.outOfBounds))
      ) {
        return;
      }
      current = next;
      notify();
    },
    updateTop: (top) => {
      if (!current || current.outOfBounds || current.top === top) return;
      current = { ...current, top };
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

interface PanelTargetEntry {
  el: HTMLElement;
  kind: 'question' | 'group' | 'section';
  anchorKey: string;
  sectionId: string | null;
  groupId: string | null;
  index: number;
  isCollapsed?: boolean;
  isPoolBacked?: boolean;
}

interface CachedPanelTarget {
  entry: PanelTargetEntry;
  top: number;
  bottom: number;
  height: number;
}

interface PanelDragSnapshot {
  startScrollTop: number;
  listRectUsesRoot: boolean;
  listRect: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null;
  rootRect: { bottom: number; height: number } | null;
  targets: CachedPanelTarget[];
  byKey: Map<string, CachedPanelTarget>;
}

const SubscribedDropIndicator = React.memo(function SubscribedDropIndicator({
  anchorKey,
  store,
  mode = 'any',
}: {
  anchorKey: string;
  store: PanelDropIndicatorStore;
  mode?: 'any' | 'edge' | 'inside';
}) {
  const pos = useSyncExternalStore(
    useCallback((cb) => store.subscribe(anchorKey, cb), [store, anchorKey]),
    () => store.getForKey(anchorKey),
  );
  if (!pos) return null;
  if (mode === 'edge' && pos === 'inside') return null;
  if (mode === 'inside' && pos !== 'inside') return null;
  return <DropIndicatorLine position={pos} />;
});

const PanelDragPreviewPortal = React.memo(function PanelDragPreviewPortal({
  store,
}: {
  store: PanelDragPreviewStore;
}) {
  const preview = useSyncExternalStore(store.subscribe, store.get);
  if (!preview || typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-drag-preview="true"
      data-out-of-bounds={preview.outOfBounds ? 'true' : undefined}
      aria-hidden="true"
      style={{
        left: preview.left,
        top: preview.top,
        width: preview.width,
      }}
      className={cn(
        'pointer-events-none fixed z-[100] -translate-y-1/2 transition-[top,opacity] duration-100 ease-out motion-reduce:transition-none',
        preview.outOfBounds && 'opacity-50',
      )}
    >
      <div className="flex origin-center animate-drag-preview-squeeze items-center gap-2 rounded-xl border border-indigo-400/70 bg-[var(--bg-surface)]/85 px-3 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-indigo-500/20 backdrop-blur-[1px]">
        <GripVertical className="h-3.5 w-3.5 shrink-0 text-indigo-500/80" />
        <span className="min-w-0 flex-1 truncate opacity-75">{preview.label}</span>
      </div>
    </div>,
    document.body,
  );
});

const SubscribedQuizInsertLine = React.memo(function SubscribedQuizInsertLine({
  insertKey,
  position = 'above',
  store,
  ...rest
}: Omit<React.ComponentProps<typeof QuizInsertLine>, 'visible'> & {
  insertKey: string;
  store: HoveredInsertStore;
}) {
  const visible = useSyncExternalStore(
    useCallback((cb) => store.subscribe(insertKey, cb), [store, insertKey]),
    () => store.getForKey(insertKey) === position,
  );
  return <QuizInsertLine position={position} visible={visible} {...rest} />;
});

const FocusedQuestionCounter = React.memo(function FocusedQuestionCounter({
  visibleItems,
  store,
}: {
  visibleItems: Array<{ question: QuestionRecord }>;
  store: FocusedQuestionStore;
}) {
  const effectiveFocusedId = useSyncExternalStore(store.subscribe, store.get);
  const visibleIndex = effectiveFocusedId
    ? visibleItems.findIndex(({ question }) => question.id === effectiveFocusedId)
    : 0;
  const focusedDisplayIndex =
    visibleItems.length === 0 ? '—' : String(Math.max(1, visibleIndex + 1));

  return (
    <span className="shrink-0 text-center text-xs text-[var(--text-secondary)]">
      Question <strong className="text-[var(--text-primary)]">{focusedDisplayIndex}</strong>{' '}
      of <strong className="text-[var(--text-primary)]">{visibleItems.length}</strong>
    </span>
  );
});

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
  onOpenQuizManager: _onOpenQuizManager,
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
  const highlightTimerRef = useRef<number | null>(null);
  const jumpCountRef = useRef(0);
  const dragPayloadRef = useRef<DragPayload | null>(null);
  const suppressNextClickRef = useRef(false);
  const panelDragCleanupRef = useRef<(() => void) | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollVelocityRef = useRef(0);
  const lastDragClientYRef = useRef<number | null>(null);
  const lastActiveGroupRef = useRef<string | null>(null);
  const lastFocusedQuestionRef = useRef<string | null>(null);
  const jumpTargetLockRef = useRef<{ questionId: string; expiresAt: number } | null>(null);
  const panelTargetRefs = useRef<Map<string, PanelTargetEntry>>(new Map());
  const dropIndicatorRef = useRef<PanelDropIndicatorState | null>(null);
  const draggedPanelKeyRef = useRef<string | null>(null);
  const dropInsideKeyRef = useRef<string | null>(null);
  const dragPreviewStore = useMemo(() => createPanelDragPreviewStore(), []);
  const dropIndicatorStore = useMemo(() => createPanelDropIndicatorStore(), []);

  const focusedQuestionIdRef = useRef<string | null>(null);
  const hoveredQuestionIdRef = useRef<string | null>(null);
  const effectiveFocusedQuestionIdRef = useRef<string | null>(null);
  const focusedQuestionStore = useMemo(
    () => createFocusedQuestionStore(() => effectiveFocusedQuestionIdRef.current),
    [],
  );
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const [highlightState, setHighlightState] = useState<JumpHighlightState | null>(null);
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
  const [expandedPoolGroupIds, setExpandedPoolGroupIds] = useState<Set<string>>(() => new Set());
  const [poolSamplesByGroupId, setPoolSamplesByGroupId] = useState<Record<string, QuestionRecord[]>>({});
  const [poolLoadingGroupIds, setPoolLoadingGroupIds] = useState<Set<string>>(() => new Set());
  const [poolErrorByGroupId, setPoolErrorByGroupId] = useState<Record<string, string>>({});
  const [convertPickerGroupId, setConvertPickerGroupId] = useState<string | null>(null);
  const [convertingGroupId, setConvertingGroupId] = useState<string | null>(null);
  const hoveredInsertStore = useMemo(() => createHoveredInsertStore(), []);

  const clearHighlightTimer = () => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  };

  const quizId = quiz?.id ?? null;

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

  const visibleItemsRef = useRef(visibleItems);
  visibleItemsRef.current = visibleItems;
  const isDraggingAnyRef = useRef(false);
  const onFocusedQuestionChangeRef = useRef(onFocusedQuestionChange);
  onFocusedQuestionChangeRef.current = onFocusedQuestionChange;
  const computeActiveGroupRef = useRef<(() => void) | null>(null);

  const syncEffectiveFocusedQuestion = useCallback(() => {
    const hovered = hoveredQuestionIdRef.current;
    const items = visibleItemsRef.current;
    const next =
      !isDraggingAnyRef.current &&
      hovered &&
      items.some(({ question }) => question.id === hovered)
        ? hovered
        : focusedQuestionIdRef.current;

    if (next !== effectiveFocusedQuestionIdRef.current) {
      effectiveFocusedQuestionIdRef.current = next;
      focusedQuestionStore.notify();
      if (onFocusedQuestionChangeRef.current && lastFocusedQuestionRef.current !== next) {
        lastFocusedQuestionRef.current = next;
        onFocusedQuestionChangeRef.current(next);
      }
      computeActiveGroupRef.current?.();
    }
  }, [focusedQuestionStore]);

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
    hoveredQuestionIdRef.current = null;
    syncEffectiveFocusedQuestion();
    pointerPosRef.current = null;
    clearHighlightTimer();
    jumpTargetLockRef.current = null;
    setHighlightState(null);
    jumpCountRef.current = 0;
  }, [quizId, hoveredInsertStore, syncEffectiveFocusedQuestion]);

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
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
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

  useEffect(() => {
    setExpandedPoolGroupIds(new Set());
    setPoolSamplesByGroupId({});
    setPoolLoadingGroupIds(new Set());
    setPoolErrorByGroupId({});
    setConvertPickerGroupId(null);
    setConvertingGroupId(null);
  }, [quizId]);

  const loadPoolGroupSample = useCallback(
    async (group: QuizGroupNode) => {
      const pq = group.poolQuery;
      const effectiveManifest = manifest ?? questionCardProps.manifest;
      if (!pq || !effectiveManifest) return;
      setPoolLoadingGroupIds((prev) => {
        const next = new Set(prev);
        next.add(group.id);
        return next;
      });
      setPoolErrorByGroupId((prev) => {
        if (!prev[group.id]) return prev;
        const next = { ...prev };
        delete next[group.id];
        return next;
      });
      try {
        const sampled = await sampleDisciplineQuestions(
          effectiveManifest,
          pq.disciplineCode,
          8,
          {
            guidelineCode: pq.guidelineCode,
            topicCodes: pq.topicCodes,
          },
        );
        setPoolSamplesByGroupId((prev) => ({
          ...prev,
          [group.id]: sampled,
        }));
      } catch (err) {
        setPoolErrorByGroupId((prev) => ({
          ...prev,
          [group.id]:
            err instanceof Error ? err.message : 'Failed to load sample questions.',
        }));
      } finally {
        setPoolLoadingGroupIds((prev) => {
          const next = new Set(prev);
          next.delete(group.id);
          return next;
        });
      }
    },
    [manifest, questionCardProps.manifest],
  );

  const togglePoolGroupExpanded = useCallback(
    (group: QuizGroupNode) => {
      const willExpand = !expandedPoolGroupIds.has(group.id);
      setExpandedPoolGroupIds((prev) => {
        const next = new Set(prev);
        if (next.has(group.id)) next.delete(group.id);
        else next.add(group.id);
        return next;
      });
      if (
        willExpand &&
        !poolSamplesByGroupId[group.id] &&
        !poolLoadingGroupIds.has(group.id)
      ) {
        void loadPoolGroupSample(group);
      }
    },
    [expandedPoolGroupIds, poolSamplesByGroupId, poolLoadingGroupIds, loadPoolGroupSample],
  );

  const handleConvertPoolClick = useCallback(
    async (groupId: string, multiplier: 1 | 2 | 3) => {
      if (!quizId || !onConvertPoolGroupToFixed || convertingGroupId) return;
      setConvertingGroupId(groupId);
      try {
        await onConvertPoolGroupToFixed(quizId, groupId, multiplier);
        setConvertPickerGroupId(null);
      } finally {
        setConvertingGroupId(null);
      }
    },
    [quizId, onConvertPoolGroupToFixed, convertingGroupId],
  );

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

  useEffect(() => {
    if (visibleItems.length === 0) {
      focusedQuestionIdRef.current = null;
      syncEffectiveFocusedQuestion();
      return;
    }
    if (visibleItems.length === 1) {
      focusedQuestionIdRef.current = visibleItems[0].question.id;
      syncEffectiveFocusedQuestion();
      return;
    }

    const container = quizListRef.current;
    if (!container) {
      focusedQuestionIdRef.current = visibleItems[0].question.id;
      syncEffectiveFocusedQuestion();
      return;
    }

    const computeFocusedQuestion = () => {
      const containerRect = container.getBoundingClientRect();

      const computeBestId = (): string => {
        const { scrollTop, clientHeight, scrollHeight } = container;
        if (scrollHeight <= clientHeight || scrollTop <= 2) {
          return visibleItems[0].question.id;
        }
        if (scrollTop + clientHeight >= scrollHeight - 2) {
          return visibleItems[visibleItems.length - 1].question.id;
        }

        const containerCenter = (containerRect.top + containerRect.bottom) / 2;

        let bestId = visibleItems[0].question.id;
        let bestFullyVisible = false;
        let bestVisible = -1;
        let bestDistance = Number.POSITIVE_INFINITY;

        for (const { question } of visibleItems) {
          const el = cardRefs.current.get(question.id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          const visibleHeight = Math.max(
            0,
            Math.min(rect.bottom, containerRect.bottom) - Math.max(rect.top, containerRect.top),
          );
          const isFullyVisible = rect.height > 0 && visibleHeight >= rect.height - 1;
          const centerDistance = Math.abs((rect.top + rect.bottom) / 2 - containerCenter);

          const beatsBest =
            isFullyVisible !== bestFullyVisible
              ? isFullyVisible
              : isFullyVisible
                ? centerDistance < bestDistance
                : visibleHeight > bestVisible + 1 ||
                  (Math.abs(visibleHeight - bestVisible) <= 1 && centerDistance < bestDistance);

          if (beatsBest) {
            bestId = question.id;
            bestFullyVisible = isFullyVisible;
            bestVisible = visibleHeight;
            bestDistance = centerDistance;
          }
        }

        return bestId;
      };

      const bestId = computeBestId();
      const lock = jumpTargetLockRef.current;
      if (lock) {
        if (Date.now() >= lock.expiresAt || bestId === lock.questionId) {
          jumpTargetLockRef.current = null;
        } else {
          focusedQuestionIdRef.current = lock.questionId;
          syncEffectiveFocusedQuestion();
          return;
        }
      }

      focusedQuestionIdRef.current = bestId;

      const pointerPos = pointerPosRef.current;
      if (pointerPos) {
        const { x, y } = pointerPos;
        let hitId: string | null = null;
        if (
          x >= containerRect.left &&
          x <= containerRect.right &&
          y >= containerRect.top &&
          y <= containerRect.bottom
        ) {
          for (const { question } of visibleItems) {
            const el = cardRefs.current.get(question.id);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
              hitId = question.id;
              break;
            }
          }
        }
        hoveredQuestionIdRef.current = hitId;
      }

      syncEffectiveFocusedQuestion();
    };

    const clearJumpLock = () => {
      jumpTargetLockRef.current = null;
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointerPosRef.current = { x: e.clientX, y: e.clientY };
    };

    const handleMouseLeave = () => {
      pointerPosRef.current = null;
      hoveredQuestionIdRef.current = null;
      syncEffectiveFocusedQuestion();
    };

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeFocusedQuestion();
      });
    };

    computeFocusedQuestion();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });
    container.addEventListener('wheel', clearJumpLock, { passive: true });
    container.addEventListener('touchstart', clearJumpLock, { passive: true });
    container.addEventListener('pointerdown', clearJumpLock, { passive: true });
    container.addEventListener('mousemove', handleMouseMove, { passive: true });
    container.addEventListener('mouseleave', handleMouseLeave);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', scheduleUpdate);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', scheduleUpdate);
      container.removeEventListener('wheel', clearJumpLock);
      container.removeEventListener('touchstart', clearJumpLock);
      container.removeEventListener('pointerdown', clearJumpLock);
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mouseleave', handleMouseLeave);
      pointerPosRef.current = null;
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [visibleItems, expandedQuestionIds, collapsedContainerIds, syncEffectiveFocusedQuestion]);

  useEffect(() => {
    syncEffectiveFocusedQuestion();
    if (
      onFocusedQuestionChange &&
      lastFocusedQuestionRef.current !== effectiveFocusedQuestionIdRef.current
    ) {
      lastFocusedQuestionRef.current = effectiveFocusedQuestionIdRef.current;
      onFocusedQuestionChange(effectiveFocusedQuestionIdRef.current);
    }
  }, [visibleItems, onFocusedQuestionChange, syncEffectiveFocusedQuestion]);

  useEffect(() => {
    if (!onActiveGroupChange) return;

    const emitActiveGroup = (groupId: string | null) => {
      if (lastActiveGroupRef.current !== groupId) {
        lastActiveGroupRef.current = groupId;
        onActiveGroupChange(groupId);
      }
    };

    if (!hasGroups || !normalizedStructure) {
      emitActiveGroup(null);
      return;
    }

    const container = quizListRef.current;
    const computeActiveGroup = () => {
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const anchorY = containerRect.top + 32;
        for (const entry of panelTargetRefs.current.values()) {
          if (entry.kind !== 'group' || !entry.groupId) continue;
          const rect = entry.el.getBoundingClientRect();
          if (rect.top <= anchorY && rect.bottom > anchorY) {
            emitActiveGroup(entry.groupId);
            return;
          }
        }
      }

      const currentFocusedId = effectiveFocusedQuestionIdRef.current;
      if (currentFocusedId) {
        const loc = findQuestionLocation(normalizedStructure, currentFocusedId);
        if (loc?.groupId) {
          emitActiveGroup(loc.groupId);
          return;
        }
      }

      emitActiveGroup(null);
    };

    computeActiveGroupRef.current = computeActiveGroup;

    if (!container) {
      computeActiveGroup();
      return () => {
        computeActiveGroupRef.current = null;
      };
    }

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeActiveGroup();
      });
    };

    computeActiveGroup();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', scheduleUpdate);
    }

    return () => {
      computeActiveGroupRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', scheduleUpdate);
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [
    quizId,
    hasGroups,
    normalizedStructure,
    collapsedContainerIds,
    activeTopicFilter,
    onActiveGroupChange,
  ]);

  useEffect(() => {
    return () => {
      lastActiveGroupRef.current = null;
      onActiveGroupChange?.(null);
    };
  }, [quizId, onActiveGroupChange]);

  useEffect(() => {
    return () => {
      lastFocusedQuestionRef.current = null;
      onFocusedQuestionChange?.(null);
    };
  }, [quizId, onFocusedQuestionChange]);

  useEffect(() => {
    if (!scrollToQuestionRequest) return;
    const { questionId } = scrollToQuestionRequest;

    jumpTargetLockRef.current = { questionId, expiresAt: Date.now() + 900 };
    hoveredQuestionIdRef.current = null;
    pointerPosRef.current = null;

    if (normalizedStructure) {
      const loc = findQuestionLocation(normalizedStructure, questionId);
      if (loc && (loc.sectionId || loc.groupId)) {
        setCollapsedContainerIds((prev) => {
          if (
            (!loc.sectionId || !prev.has(loc.sectionId)) &&
            (!loc.groupId || !prev.has(loc.groupId))
          ) {
            return prev;
          }
          const next = new Set(prev);
          if (loc.sectionId) next.delete(loc.sectionId);
          if (loc.groupId) next.delete(loc.groupId);
          return next;
        });
      }
    }

    const scrollTarget = () => {
      const el = cardRefs.current.get(questionId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    scrollTarget();
    const rafId = window.requestAnimationFrame(scrollTarget);

    focusedQuestionIdRef.current = questionId;
    syncEffectiveFocusedQuestion();
    clearHighlightTimer();

    const step =
      JUMP_HIGHLIGHT_STEPS[Math.min(jumpCountRef.current, JUMP_HIGHLIGHT_STEPS.length - 1)];
    jumpCountRef.current += 1;

    setHighlightState({
      questionId,
      phase: 'active',
      fadeMs: step.fadeMs,
    });

    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightState((prev) =>
        prev && prev.questionId === questionId ? { ...prev, phase: 'fading' } : prev,
      );
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightState((prev) => (prev && prev.questionId === questionId ? null : prev));
        highlightTimerRef.current = null;
      }, step.fadeMs);
    }, step.holdMs);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [scrollToQuestionRequest]);

  useEffect(() => {
    return () => {
      panelDragCleanupRef.current?.();
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current);
        autoScrollRafRef.current = null;
      }
      clearHighlightTimer();
    };
  }, []);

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

  const stopPanelAutoScroll = useCallback(() => {
    autoScrollVelocityRef.current = 0;
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const setPanelDropIndicator = useCallback(
    (next: PanelDropIndicatorState | null) => {
      dropIndicatorRef.current = next;
      dropIndicatorStore.set(next);
      const nextInsideKey = next && next.position === 'inside' ? next.anchorKey : null;
      if (dropInsideKeyRef.current !== nextInsideKey) {
        if (dropInsideKeyRef.current) {
          panelTargetRefs.current
            .get(dropInsideKeyRef.current)
            ?.el.removeAttribute('data-drop-inside');
        }
        if (nextInsideKey) {
          panelTargetRefs.current.get(nextInsideKey)?.el.setAttribute('data-drop-inside', 'true');
        }
        dropInsideKeyRef.current = nextInsideKey;
      }
    },
    [dropIndicatorStore],
  );

  const setPanelDragging = useCallback(
    (active: boolean, draggedKey: string | null) => {
      isDraggingAnyRef.current = active;
      if (panelRootRef.current) {
        if (active) {
          panelRootRef.current.setAttribute('data-panel-dragging', 'true');
        } else {
          panelRootRef.current.removeAttribute('data-panel-dragging');
        }
      }
      if (draggedPanelKeyRef.current && draggedPanelKeyRef.current !== draggedKey) {
        panelTargetRefs.current
          .get(draggedPanelKeyRef.current)
          ?.el.removeAttribute('data-dragged-item');
      }
      draggedPanelKeyRef.current = draggedKey;
      if (draggedKey) {
        panelTargetRefs.current.get(draggedKey)?.el.setAttribute('data-dragged-item', 'true');
      }
      syncEffectiveFocusedQuestion();
    },
    [syncEffectiveFocusedQuestion],
  );

  const executeDrop = (target: {
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  }) => {
    const payload = dragPayloadRef.current;
    dragPayloadRef.current = null;
    setPanelDragging(false, null);
    setPanelDropIndicator(null);
    if (!quiz || !payload) return;

    if (payload.kind === 'question') {
      const sameContainer =
        payload.sectionId === target.sectionId && payload.groupId === target.groupId;
      if (sameContainer && target.slotIndex !== undefined) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        if (hasContainerStructure && onReorderContainerItem) {
          const container: QuizContainerRef = target.groupId
            ? { type: 'group', groupId: target.groupId }
            : target.sectionId
              ? { type: 'section', sectionId: target.sectionId }
              : { type: 'root' };
          void onReorderContainerItem(quiz.id, container, payload.index, toIndex);
        } else if (!hasContainerStructure) {
          void onReorderQuestion(quiz.id, payload.index, toIndex);
        }
        return;
      }
      if (!sameContainer) {
        void onMoveQuestion?.(quiz.id, payload.questionId, {
          sectionId: target.sectionId,
          groupId: target.groupId,
          index: target.slotIndex,
        });
      }
      return;
    }

    if (payload.kind === 'group' && target.groupId === null) {
      if (payload.sectionId === target.sectionId && target.slotIndex !== undefined && onReorderContainerItem) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const container: QuizContainerRef = target.sectionId
          ? { type: 'section', sectionId: target.sectionId }
          : { type: 'root' };
        void onReorderContainerItem(quiz.id, container, payload.index, toIndex);
        return;
      }
      if (payload.sectionId !== target.sectionId) {
        void onMoveGroup?.(quiz.id, payload.groupId, target.sectionId, target.slotIndex);
      }
      return;
    }

    if (
      payload.kind === 'section' &&
      target.sectionId === null &&
      target.groupId === null &&
      target.slotIndex !== undefined
    ) {
      if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
        return;
      }
      const toIndex =
        target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
      void onMoveSection?.(quiz.id, payload.sectionId, toIndex);
    }
  };

  const capturePanelDragSnapshot = (): PanelDragSnapshot => {
    const scrollEl = quizListRef.current;
    const startScrollTop = scrollEl?.scrollTop ?? 0;
    const listEl = rootListRef.current ?? scrollEl;
    const rawListRect = listEl?.getBoundingClientRect();
    const listRect =
      rawListRect && rawListRect.width > 0 && rawListRect.height > 0
        ? {
            left: rawListRect.left,
            right: rawListRect.right,
            top: rawListRect.top,
            bottom: rawListRect.bottom,
            width: rawListRect.width,
            height: rawListRect.height,
          }
        : null;
    const rawRootRect = rootListRef.current?.getBoundingClientRect();
    const rootRect =
      rawRootRect && rawRootRect.height > 0
        ? { bottom: rawRootRect.bottom, height: rawRootRect.height }
        : null;

    const targets: CachedPanelTarget[] = [];
    const byKey = new Map<string, CachedPanelTarget>();
    for (const entry of panelTargetRefs.current.values()) {
      const r = entry.el.getBoundingClientRect();
      if (r.height <= 0) continue;
      const cached: CachedPanelTarget = {
        entry,
        top: r.top,
        bottom: r.bottom,
        height: r.height,
      };
      targets.push(cached);
      byKey.set(entry.anchorKey, cached);
    }

    return {
      startScrollTop,
      listRectUsesRoot: Boolean(rootListRef.current),
      listRect,
      rootRect,
      targets,
      byKey,
    };
  };

  const resolvePanelDropAt = (
    payload: DragPayload,
    clientX: number,
    clientY: number,
    snapshot: PanelDragSnapshot,
  ) => {
    const scrollDelta = (quizListRef.current?.scrollTop ?? 0) - snapshot.startScrollTop;
    const listRect = snapshot.listRect;
    if (listRect) {
      const listTop = snapshot.listRectUsesRoot ? listRect.top - scrollDelta : listRect.top;
      const listBottom = snapshot.listRectUsesRoot ? listRect.bottom - scrollDelta : listRect.bottom;
      if (
        clientX < listRect.left - 32 ||
        clientX > listRect.right + 32 ||
        clientY < listTop - 32 ||
        clientY > listBottom + 32
      ) {
        return null;
      }
    }

    type TargetRect = { top: number; bottom: number; height: number };

    let bestMatch: {
      entry: PanelTargetEntry;
      rect: TargetRect;
    } | null = null;
    let topRootMatch: { entry: PanelTargetEntry; rect: TargetRect } | null = null;
    let bottomRootMatch: { entry: PanelTargetEntry; rect: TargetRect } | null = null;
    let nearestMatch: { entry: PanelTargetEntry; rect: TargetRect; dist: number } | null = null;

    for (const cached of snapshot.targets) {
      const { entry, height } = cached;
      const r: TargetRect = {
        top: cached.top - scrollDelta,
        bottom: cached.bottom - scrollDelta,
        height,
      };

      if (entry.sectionId === null && entry.groupId === null) {
        if (!topRootMatch || entry.index < topRootMatch.entry.index) {
          topRootMatch = { entry, rect: r };
        }
        if (!bottomRootMatch || entry.index > bottomRootMatch.entry.index) {
          bottomRootMatch = { entry, rect: r };
        }
      }

      if (payload.kind === 'question') {
        // valid for question, group, and section targets
      } else if (payload.kind === 'group') {
        if (entry.kind === 'question' && entry.groupId !== null) {
          continue;
        }
      } else if (payload.kind === 'section') {
        if (entry.kind !== 'section' && (entry.sectionId !== null || entry.groupId !== null)) {
          continue;
        }
      } else {
        continue;
      }

      if (clientY >= r.top && clientY <= r.bottom) {
        if (!bestMatch || r.height < bestMatch.rect.height) {
          bestMatch = { entry, rect: r };
        }
      } else {
        const dist = clientY < r.top ? r.top - clientY : clientY - r.bottom;
        if (
          !nearestMatch ||
          dist < nearestMatch.dist ||
          (dist === nearestMatch.dist && r.height < nearestMatch.rect.height)
        ) {
          nearestMatch = { entry, rect: r, dist };
        }
      }
    }

    if (!bestMatch) {
      if (topRootMatch && clientY < topRootMatch.rect.top) {
        return {
          anchorKey: topRootMatch.entry.anchorKey,
          position: 'before' as const,
          sectionId: null,
          groupId: null,
          slotIndex: 0,
        };
      }
      if (bottomRootMatch && clientY > bottomRootMatch.rect.bottom) {
        return {
          anchorKey: bottomRootMatch.entry.anchorKey,
          position: 'after' as const,
          sectionId: null,
          groupId: null,
          slotIndex: bottomRootMatch.entry.index + 1,
        };
      }
      if (nearestMatch) {
        const { entry: nEntry, rect: nRect } = nearestMatch;
        const isBefore = clientY < nRect.top;
        return {
          anchorKey: nEntry.anchorKey,
          position: isBefore ? ('before' as const) : ('after' as const),
          sectionId: nEntry.kind === 'section' ? null : nEntry.sectionId,
          groupId: nEntry.kind === 'question' ? nEntry.groupId : null,
          slotIndex: isBefore ? nEntry.index : nEntry.index + 1,
        };
      }
      if (hasContainerStructure) {
        return {
          anchorKey: 'root',
          position: 'inside' as const,
          sectionId: null,
          groupId: null,
        };
      }
      return null;
    }

    const { entry, rect: r } = bestMatch;
    if (entry.kind === 'question') {
      const isTopHalf = clientY < r.top + r.height / 2;
      return {
        anchorKey: entry.anchorKey,
        position: isTopHalf ? ('before' as const) : ('after' as const),
        sectionId: entry.sectionId,
        groupId: entry.groupId,
        slotIndex: isTopHalf ? entry.index : entry.index + 1,
      };
    }

    if (entry.kind === 'group') {
      if (payload.kind === 'group' || payload.kind === 'section' || entry.isPoolBacked) {
        const isTopHalf = clientY < r.top + r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTopHalf ? ('before' as const) : ('after' as const),
          sectionId: entry.sectionId,
          groupId: null,
          slotIndex: isTopHalf ? entry.index : entry.index + 1,
        };
      }
      const relY = clientY - r.top;
      const edge = Math.min(18, r.height * 0.25);
      if (relY < edge || relY > r.height - (entry.isCollapsed ? edge : 12)) {
        const isTop = relY < r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTop ? ('before' as const) : ('after' as const),
          sectionId: entry.sectionId,
          groupId: null,
          slotIndex: isTop ? entry.index : entry.index + 1,
        };
      }
      return {
        anchorKey: entry.anchorKey,
        position: 'inside' as const,
        sectionId: entry.sectionId,
        groupId: entry.groupId,
      };
    }

    // section
    const relY = clientY - r.top;
    const edge = Math.min(18, r.height * 0.25);
    if (payload.kind === 'section' || relY < edge || relY > r.height - (entry.isCollapsed ? edge : 12)) {
      const isTop = relY < r.height / 2;
      return {
        anchorKey: entry.anchorKey,
        position: isTop ? ('before' as const) : ('after' as const),
        sectionId: null,
        groupId: null,
        slotIndex: isTop ? entry.index : entry.index + 1,
      };
    }
    return {
      anchorKey: entry.anchorKey,
      position: 'inside' as const,
      sectionId: entry.sectionId,
      groupId: null,
    };
  };

  const computePanelLineY = (
    target: {
      anchorKey: string;
      position: 'before' | 'after' | 'inside';
    } | null,
    snapshot: PanelDragSnapshot,
  ): number | null => {
    if (!target) return null;
    const scrollDelta = (quizListRef.current?.scrollTop ?? 0) - snapshot.startScrollTop;
    if (target.anchorKey !== 'root') {
      const cached = snapshot.byKey.get(target.anchorKey);
      if (cached && cached.height > 0) {
        const top = cached.top - scrollDelta;
        const bottom = cached.bottom - scrollDelta;
        return target.position === 'before'
          ? top - 8
          : target.position === 'after'
            ? bottom + 8
            : bottom - 6;
      }
      return null;
    }
    if (snapshot.rootRect && snapshot.rootRect.height > 0) {
      return snapshot.rootRect.bottom - scrollDelta - 8;
    }
    return null;
  };

  const updatePanelAutoScroll = (
    payload: DragPayload,
    clientX: number,
    clientY: number,
    getSnapshot: () => PanelDragSnapshot | null,
  ) => {
    const scrollEl = quizListRef.current;
    if (!scrollEl || scrollEl.scrollHeight <= scrollEl.clientHeight) {
      stopPanelAutoScroll();
      return;
    }
    const EDGE_ZONE = 48;
    const MAX_SPEED = 10;
    const scrollRect = scrollEl.getBoundingClientRect();
    let velocity = 0;
    if (clientY < scrollRect.top + EDGE_ZONE && scrollEl.scrollTop > 0) {
      const ratio = Math.min(1, (scrollRect.top + EDGE_ZONE - clientY) / EDGE_ZONE);
      velocity = -Math.max(2, ratio * MAX_SPEED);
    } else if (
      clientY > scrollRect.bottom - EDGE_ZONE &&
      scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
    ) {
      const ratio = Math.min(1, (clientY - (scrollRect.bottom - EDGE_ZONE)) / EDGE_ZONE);
      velocity = Math.max(2, ratio * MAX_SPEED);
    }
    autoScrollVelocityRef.current = velocity;
    if (velocity !== 0 && autoScrollRafRef.current === null) {
      const step = () => {
        const container = quizListRef.current;
        const v = autoScrollVelocityRef.current;
        if (!container || v === 0) {
          autoScrollRafRef.current = null;
          return;
        }
        const prevTop = container.scrollTop;
        container.scrollTop += v;
        if (container.scrollTop === prevTop) {
          autoScrollVelocityRef.current = 0;
          autoScrollRafRef.current = null;
          return;
        }
        const snap = getSnapshot();
        if (lastDragClientYRef.current !== null && snap) {
          const updated = resolvePanelDropAt(
            payload,
            clientX,
            lastDragClientYRef.current,
            snap,
          );
          setPanelDropIndicator(updated);
          if (updated) {
            const lineY = computePanelLineY(updated, snap);
            if (lineY !== null) {
              dragPreviewStore.updateTop(lineY);
            }
          }
        }
        autoScrollRafRef.current = window.requestAnimationFrame(step);
      };
      autoScrollRafRef.current = window.requestAnimationFrame(step);
    } else if (velocity === 0) {
      stopPanelAutoScroll();
    }
  };

  const startPanelPointerDrag = (
    e: React.PointerEvent<HTMLElement>,
    payload: DragPayload,
    draggedKey: string,
    previewLabel: string,
  ) => {
    if (!canDrag || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        'button, input, textarea, select, label, a, [role="checkbox"], [role="combobox"], [role="menu"]',
      )
    ) {
      return;
    }

    panelDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const previewWidth = rect.width > 0 ? Math.min(rect.width, 320) : 260;
    const lockedLeft = rect.width > 0 ? rect.left + (rect.width - previewWidth) / 2 : 0;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;
    let dragSnapshot: PanelDragSnapshot | null = null;

    const onResize = () => {
      if (active) {
        dragSnapshot = capturePanelDragSnapshot();
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      panelDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      stopPanelAutoScroll();
      dragPreviewStore.set(null);
      dragSnapshot = null;
    };

    const resetDragState = () => {
      dragPayloadRef.current = null;
      lastDragClientYRef.current = null;
      setPanelDragging(false, null);
      setPanelDropIndicator(null);
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        hoveredInsertStore.set(null);
        dragPayloadRef.current = payload;
        dragSnapshot = capturePanelDragSnapshot();
        setPanelDragging(true, draggedKey);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      if (!dragSnapshot) {
        dragSnapshot = capturePanelDragSnapshot();
      }

      lastDragClientYRef.current = my;
      const next = resolvePanelDropAt(payload, mx, my, dragSnapshot);
      setPanelDropIndicator(next);
      if (!next) {
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          label: previewLabel,
          outOfBounds: true,
        });
        stopPanelAutoScroll();
        return;
      }
      const lineY = computePanelLineY(next, dragSnapshot) ?? lastLineY;
      lastLineY = lineY;
      dragPreviewStore.set({
        left: lockedLeft,
        top: lineY,
        width: previewWidth,
        label: previewLabel,
        outOfBounds: false,
      });
      updatePanelAutoScroll(payload, mx, my, () => dragSnapshot);
    };

    const onPointerUp = () => {
      const wasActive = active;
      const resolved = dropIndicatorRef.current;
      cleanup();
      if (wasActive && resolved) {
        executeDrop({
          sectionId: resolved.sectionId,
          groupId: resolved.groupId,
          slotIndex: resolved.slotIndex,
        });
      } else {
        resetDragState();
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetDragState();
      }
    };

    panelDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
  };

  const renderManagedQuestionCard = (
    question: QuestionRecord,
    containerInfo: {
      sectionId: string | null;
      groupId: string | null;
      containerIndex: number;
      containerTotal: number;
      flatIndex: number;
      flatTotal: number;
    },
  ) => {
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
        key={question.id}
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
          collapsed={!expandedQuestionIds.has(question.id)}
          onToggleCollapsed={() => handleToggleQuestionCollapsed(question.id)}
          quizPosition={{
            index: moveIdx,
            total: moveTotal,
            label: displayLabel,
            selected: authoringEnabled ? selectedQuestionIds.has(question.id) : undefined,
            onToggleSelected: authoringEnabled
              ? (options) => toggleQuestionSelected(question.id, options)
              : undefined,
            dragHandle: canDrag,
            extraHeaderActions: extraActions,
            onMoveUp: quiz ? handleMoveUp : undefined,
            onMoveDown: quiz ? handleMoveDown : undefined,
          }}
        />
      </div>
    );
  };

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
    const isEditingTitle = editingGroupId === group.id;
    const pickerOpen = !isPoolBacked && variantsPickerGroupId === group.id;
    const convertOpen = isPoolBacked && convertPickerGroupId === group.id;
    const isConverting = convertingGroupId === group.id;
    const poolSamples = poolSamplesByGroupId[group.id] ?? [];
    const poolLoading = poolLoadingGroupIds.has(group.id);
    const poolErr = poolErrorByGroupId[group.id];
    const anchorKey = `grp:${group.id}`;
    const isTopLevelGroup = sectionId === null;

    const grpInsertKey = `grp:${group.id}`;

    return (
      <div
        key={group.id}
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
            onAddGroup
              ? () => void onAddGroup(quiz.id, sectionId, containerIndex)
              : undefined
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
            onAddGroup
              ? () => void onAddGroup(quiz.id, sectionId, containerIndex + 1)
              : undefined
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
                  isPoolBacked ? togglePoolGroupExpanded(group) : toggleContainerCollapsed(group.id)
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
                  <Button type="submit" variant="primary" size="icon" className="h-7 w-7 shrink-0" aria-label="Save group title">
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
                  <span className="truncate">
                    {group.title || 'Random Question Group'}
                  </span>
                  <Pencil className="h-3 w-3 shrink-0 opacity-0 group-hover/title:opacity-70" aria-hidden="true" />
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

                {isPoolBacked && onConvertPoolGroupToFixed && (manifest || questionCardProps.manifest) ? (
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
                            onClick={() => void handleConvertPoolClick(group.id, mult)}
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
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" aria-hidden="true" />
                        ) : (
                          <GitBranch className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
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
                      <GitBranch className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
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
                        void onReorderContainerItem(quiz.id, ref, containerIndex, containerIndex - 1);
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
                        void onReorderContainerItem(quiz.id, ref, containerIndex, containerIndex + 1);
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
                    onClick={() => void loadPoolGroupSample(group)}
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
                    return renderManagedQuestionCard(q, {
                      sectionId,
                      groupId: group.id,
                      containerIndex: cIdx,
                      containerTotal: group.questionIds.length,
                      flatIndex: flatIdx,
                      flatTotal: quiz.questionIds.length,
                    });
                  });
                })()}
                <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="inside" />
              </div>
            )}
          </div>
        )}
        {isCollapsed && (
          <SubscribedDropIndicator anchorKey={anchorKey} store={dropIndicatorStore} mode="inside" />
        )}
      </div>
    );
  };

  const renderSectionContainer = (
    section: QuizSectionNode,
    rootIndex: number,
    rootTotal: number,
  ) => {
    if (!quiz) return null;
    const isCollapsed = collapsedContainerIds.has(section.id);
    const secNum = numbering?.bySectionId[section.id];
    const isEditingTitle = editingSectionId === section.id;
    const descOpen =
      openDescriptionSectionIds.has(section.id) || Boolean(section.description);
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
        key={section.id}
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
          if ((e.target as HTMLElement | null)?.closest('[data-quiz-question-id], [data-quiz-group-id]')) {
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
          onInsertSection={
            onAddSection ? () => void onAddSection(quiz.id, rootIndex) : undefined
          }
          onInsertGroup={
            onAddGroup ? () => void onAddGroup(quiz.id, null, rootIndex) : undefined
          }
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
                onClick={() => toggleContainerCollapsed(section.id)}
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
                  <Button type="submit" variant="primary" size="icon" className="h-7 w-7 shrink-0" aria-label="Save section title">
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
                  <Pencil className="h-3 w-3 shrink-0 opacity-0 group-hover/sec:opacity-70" aria-hidden="true" />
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
                  <Layers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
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
              value={descriptionDrafts[section.id] ?? section.description ?? ''}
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
                  return renderGroupContainer(child, section.id, cIdx, section.items.length);
                }
                const q = questionsById.get(child.questionId);
                if (!q) return null;
                const flatIdx = quizFlatIndexById.get(q.id) ?? -1;
                return renderManagedQuestionCard(q, {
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
              directly. Clone this quiz into <strong>My Quizzes</strong> prior to making any changes.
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
      ) : visibleItems.length === 0 && activeTopicFilter && !hasPoolBackedGroups(normalizedStructure) ? (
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
            <div ref={rootListRef} className="space-y-4 min-h-full">
              {normalizedStructure.items.map((item, rootIdx) => {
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
              })}
              <SubscribedDropIndicator anchorKey="root" store={dropIndicatorStore} mode="inside" />
            </div>
          </QuestionCardListLayoutProvider>
        </OverflowBlurScrollArea>
      )}

      {/* Contextual Bulk Selection Bar (bottom, directly above status bar when 1+ cards checked) */}
      {quiz && authoringEnabled && selectedQuestionIds.size > 0 && (
        <Card className="shrink-0 px-3.5 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              {selectedQuestionIds.size} selected
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onBulkGroupQuestions && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const ids = quiz.questionIds.filter((id) => selectedQuestionIds.has(id));
                    setSelectedQuestionIds(new Set());
                    void onBulkGroupQuestions(quiz.id, ids);
                  }}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Group Selected</span>
                </Button>
              )}
              {onBulkMoveQuestionsToSection && sectionsList.length > 0 && (
                <Select
                  aria-label="Move selected questions to section"
                  value=""
                  placeholder="Move to Section…"
                  onChange={(secVal) => {
                    const ids = quiz.questionIds.filter((id) => selectedQuestionIds.has(id));
                    setSelectedQuestionIds(new Set());
                    void onBulkMoveQuestionsToSection(
                      quiz.id,
                      ids,
                      secVal === '__root__' ? null : secVal,
                    );
                  }}
                  options={[
                    { value: '__root__', label: 'Top-Level (Unsectioned)' },
                    ...sectionsList.map((s) => ({ value: s.id, label: s.title })),
                  ]}
                  triggerClassName="h-7 text-xs"
                />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  lastSelectedAnchorIdRef.current = null;
                  setSelectedQuestionIds(new Set());
                }}
                className="h-7 px-2 text-xs"
              >
                Clear
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Bottom Question Position Status Bar */}
      {(visibleItems.length > 0 || loading) && (
        <Card className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-fit flex-1 flex-wrap items-center justify-start gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={visibleItems.length === 0}
              aria-pressed={allVisibleExpanded}
              aria-label={
                allVisibleExpanded
                  ? 'Collapse all questions to stems'
                  : 'Expand all questions to show full details'
              }
              onClick={handleToggleAllCollapsed}
              className="shrink-0 whitespace-nowrap"
            >
              {allVisibleExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Collapse All</span>
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Expand All</span>
                </>
              )}
            </Button>
            {activeTopicFilter && (
              <button
                type="button"
                onClick={onClearTopicFilter}
                aria-label={`Clear topic filter: ${activeTopicFilter.label}`}
                title="Click to clear topic filter"
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-[var(--cream-border)] bg-[var(--cream-surface)] px-2.5 py-1 text-xs font-medium text-[var(--cream-text)] transition-colors hover:bg-[var(--cream-surface-hover)] cursor-pointer"
              >
                <span className="truncate">{activeTopicFilter.label}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
          <FocusedQuestionCounter visibleItems={visibleItems} store={focusedQuestionStore} />
          <div className="flex min-w-fit flex-1 flex-wrap items-center justify-end gap-2">
            {loading ? (
              <span className="text-xs text-[var(--text-secondary)]">Loading…</span>
            ) : activeTopicFilter && (questions.length > 0 || !hasPoolBackedGroups(normalizedStructure)) ? (
              <span className="text-xs tabular-nums text-[var(--text-secondary)]">
                {visibleItems.length} of {questions.length} in quiz
              </span>
            ) : null}
          </div>
        </Card>
      )}

      <PanelDragPreviewPortal store={dragPreviewStore} />
    </div>
  );
});

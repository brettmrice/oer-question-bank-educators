import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  ClipboardList,
  FolderPlus,
  GripVertical,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MyQuizzesClipboardIcon } from '@/components/MyQuizzesClipboardIcon';
import { PrebuiltsLayersIcon } from '@/components/PrebuiltsLayersIcon';
import { buildStructureFromAdaptivePrebuilt } from '@/lib/poolGroupSampler';
import { PreviewEyeIcon } from '@/components/PreviewEyeIcon';
import { QuizActiveMorphIcon } from '@/components/QuizActiveMorphIcon';
import { ReturnChevronsIcon, ReturnFinishLine } from '@/components/ReturnChevronsIcon';
import { ShareRocketIcon } from '@/components/ShareRocketIcon';
import { DropIndicatorLine, QuizInsertLine } from '@/components/QuizStructureControls';
import { QuizSidebarExportPanel } from '@/components/QuizSidebarExportPanel';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Button, Card, Input, Skeleton } from '@/components/ui/primitives';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import type { GitHubSession } from '@/lib/githubAuth';
import { fetchPrebuiltCatalog } from '@/lib/manifest';
import {
  DuplicateQuizNameError,
  hasDuplicateQuizName,
  importWorkspaceBackupJson,
  type BackupStatus,
} from '@/lib/quizStore';
import {
  computeQuizNumbering,
  findQuestionLocation,
  formatQuizQuestionCount,
  getQuizDeliveredAndPoolCounts,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  type QuizContainerRef,
  type QuizGroupNode,
  type QuizSectionNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import {
  formatCreatedTimestamp,
  formatFullTimestamp,
  formatRelativeUpdated,
  parseTimestampMs,
} from '@/lib/quizTimestamp';
import {
  BLOOM_META,
  cn,
  formatAscpBreadcrumb,
  formatDisciplineName,
} from '@/lib/utils';
import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import type {
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export type QuizSidebarMode = 'myQuizzes' | 'prebuilts';
export type QuizSidebarView = 'list' | 'manage';
type ManagePane = 'questions' | 'export';

type QuizSortKey = 'name' | 'questionCount';
type QuizSortDirection = 'asc' | 'desc';
type QuizSortState = { key: QuizSortKey; direction: QuizSortDirection } | null;
type QuizTimeSortMode = 'updated' | 'created';

type QuestionSortKey = 'order' | 'topic' | 'bloom' | 'difficulty';
type QuestionSortState = { key: QuestionSortKey; direction: QuizSortDirection } | null;

type ActiveRowEntry = {
  el: HTMLElement;
  variant: 'prebuilt' | 'editable';
  isDragged: boolean;
};

function splitPrebuiltTitle(title: string): { acronym: string; name: string } | null {
  const sepIndex = title.indexOf(' | ');
  if (sepIndex <= 0) return null;
  const acronym = title.slice(0, sepIndex);
  const name = title.slice(sepIndex + 3);
  if (!name || acronym.length > 8 || /\s/.test(acronym)) {
    return null;
  }
  return { acronym, name };
}

function setRowActiveDomState(entry: ActiveRowEntry | undefined, active: boolean) {
  if (!entry) return;
  const { el, variant, isDragged } = entry;
  if (active) {
    el.setAttribute('data-active-question', 'true');
    el.setAttribute('aria-current', 'true');
  } else {
    el.removeAttribute('data-active-question');
    el.removeAttribute('aria-current');
  }

  if (variant === 'prebuilt') {
    if (active) {
      el.classList.remove('border-transparent');
      el.classList.add('border-[var(--cream-border)]', 'bg-[var(--cream-surface-soft)]');
    } else {
      el.classList.remove('border-[var(--cream-border)]', 'bg-[var(--cream-surface-soft)]');
      el.classList.add('border-transparent');
    }
    return;
  }

  const showActiveStyle = active && !isDragged;
  if (showActiveStyle) {
    el.classList.remove('border-[var(--border-color)]', 'bg-[var(--bg-primary)]/40');
    el.classList.add(
      'border-[var(--cream-border)]',
      'bg-[var(--cream-surface-soft)]',
      'shadow-2xs',
    );
  } else {
    el.classList.remove(
      'border-[var(--cream-border)]',
      'bg-[var(--cream-surface-soft)]',
      'shadow-2xs',
    );
    el.classList.add('border-[var(--border-color)]', 'bg-[var(--bg-primary)]/40');
  }
}

function getCategoryCode(q: QuestionRecord): string {
  const code = q.disciplineCode.trim().toUpperCase();
  if (code === 'UABF') {
    const topicUpper = q.topicCode.trim().toUpperCase();
    const pathLower = q.ascpPath.toLowerCase();
    if (topicUpper.startsWith('BF') || pathLower.includes('body fluid')) return 'BF';
    if (topicUpper.startsWith('UA') || pathLower.includes('urinalysis')) return 'UA';
  }
  return code || '—';
}

function isNoOpDropSlot(fromIndex: number | null, slot: number | null): boolean {
  return fromIndex === null || slot === null || slot === fromIndex || slot === fromIndex + 1;
}

function dropSlotToTargetIndex(fromIndex: number, slot: number): number {
  return slot > fromIndex ? slot - 1 : slot;
}

export interface QuizBuilderSidebarProps {
  manifest: ManifestData | null;
  quizzes: QuizWorkspaceRecord[];
  activeQuizId: string | null;
  backupStatus: BackupStatus | null;
  onSelectActiveQuiz: (quizId: string | null) => void | Promise<void>;
  onCreateQuiz: (name: string) => void | Promise<void>;
  onPreviewPrebuilt?: (item: PreBuiltQuizSummary) => void | Promise<void>;
  onClonePrebuilt?: (
    item: PreBuiltQuizSummary,
    overrideQuestionCount?: number,
  ) => void | Promise<void>;
  onCloneQuiz?: (quiz: QuizWorkspaceRecord) => void | Promise<void>;
  onInspectAdaptiveDiscipline?: (disciplineCode: string) => void;
  onRenameQuiz?: (quizId: string, name: string) => void | Promise<void>;
  onDeleteQuiz?: (quizId: string) => void | Promise<void>;
  onReorderQuizQuestion?: (
    quizId: string,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onMoveQuizQuestion?: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => void | Promise<void>;
  onMoveQuizGroup?: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => void | Promise<void>;
  onMoveQuizSection?: (quizId: string, sectionId: string, toIndex: number) => void | Promise<void>;
  onReorderQuizContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onAddQuizSection?: (quizId: string, insertAt?: number) => void | Promise<void>;
  onAddQuizGroup?: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => void | Promise<void>;
  onRemoveQuestionFromQuiz?: (quizId: string, questionId: string) => void | Promise<void>;
  onPreviewQuiz?: (quiz: QuizWorkspaceRecord, questions: QuestionRecord[]) => void | Promise<void>;
  onInspectQuestion?: (quizId: string, question: QuestionRecord, index: number) => void;
  onCollapse?: () => void;
  /** Optional controlled managed quiz ID (lifted to EducatorApp.tsx to sync all 3 columns). */
  managedQuizId?: string | null;
  /** Called when entering or exiting inline quiz management. */
  onManageQuizChange?: (quizId: string | null) => void;
  /** Optional controlled managed Pre-Built quiz (lifted to EducatorApp.tsx to sync all 3 columns). */
  managedPrebuilt?: PreBuiltQuizSummary | null;
  /** Called when entering or exiting inline Pre-Built management. */
  onManagePrebuiltChange?: (item: PreBuiltQuizSummary | null) => void;
  /** Active adaptive exam preset ID synced with the center Blueprint Pull-Group panel. */
  adaptivePresetId?: AdaptivePresetId;
  /** Currently viewed adaptive discipline pull-group in the center panel. */
  activeAdaptiveDisciplineCode?: string | null;
  /** Currently viewed random question group ID in the center panel. */
  activeQuizGroupId?: string | null;
  /** Currently focused/scrolled question ID in the center panel. */
  activeQuizQuestionId?: string | null;
  /** External store for the currently focused/scrolled question ID (avoids parent re-renders). */
  activeQuizQuestionStore?: ActiveQuestionStore | null;
  /** Pre-fetched ordered questions for the managed quiz to avoid duplicate DuckDB queries. */
  managedQuestions?: QuestionRecord[];
  /** Loading state corresponding to pre-fetched managedQuestions. */
  managedQuestionsLoading?: boolean;
  /** Whether to render the Return button in the inline manager bottom bar (default: true). */
  showReturnButton?: boolean;
  /** Optional authenticated GitHub session for publishing public Pre-Built Gists. */
  githubSession?: GitHubSession | null;
  /** Whether GitHub OAuth sign-in is currently in progress. */
  githubAuthBusy?: boolean;
  /** Opens the Local Only / GitHub login modal. */
  onOpenLocalOnlyModal?: () => void;
  /** Optional toast/notification callback for copy/export/share feedback. */
  onNotice?: (msg: string) => void;
  /** Optional callback fired after importing quizzes or workspace JSON backups. */
  onWorkspaceChanged?: () => void | Promise<void>;
  /** Optional callback fired whenever the sidebar switches between My Quizzes and Pre-Builts. */
  onModeChange?: (mode: QuizSidebarMode) => void;
}

interface SidebarDragPreviewState {
  left: number;
  top: number;
  width: number;
  label: string;
  slotLabel?: string;
  bloomShort?: string;
  difficulty?: number;
  outOfBounds?: boolean;
}

interface SidebarDragPreviewStore {
  get: () => SidebarDragPreviewState | null;
  set: (next: SidebarDragPreviewState | null) => void;
  updateTop: (top: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createSidebarDragPreviewStore(): SidebarDragPreviewStore {
  let current: SidebarDragPreviewState | null = null;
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
          current.slotLabel === next.slotLabel &&
          current.bloomShort === next.bloomShort &&
          current.difficulty === next.difficulty &&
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

const SidebarDragPreviewPortal = React.memo(function SidebarDragPreviewPortal({
  store,
}: {
  store: SidebarDragPreviewStore;
}) {
  const dragPreview = useSyncExternalStore(store.subscribe, store.get);
  if (!dragPreview || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-drag-preview="true"
      data-out-of-bounds={dragPreview.outOfBounds ? 'true' : undefined}
      aria-hidden="true"
      style={{
        left: dragPreview.left,
        top: dragPreview.top,
        width: dragPreview.width,
      }}
      className={cn(
        'pointer-events-none fixed z-[100] -translate-y-1/2 transition-[top,opacity] duration-100 ease-out motion-reduce:transition-none',
        dragPreview.outOfBounds && 'opacity-50',
      )}
    >
      <div className="flex origin-center animate-drag-preview-squeeze items-center gap-1.5 rounded-lg border border-indigo-400/70 bg-[var(--bg-surface)]/85 px-2 py-1.5 text-left shadow-lg ring-1 ring-indigo-500/20 backdrop-blur-[1px]">
        <GripVertical className="h-3 w-3 shrink-0 text-indigo-500/80" />
        {dragPreview.slotLabel && (
          <span className="shrink-0 text-[11px] font-semibold text-[var(--text-secondary)] opacity-75 tabular-nums">
            {dragPreview.slotLabel}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--text-primary)] opacity-75">
          {dragPreview.label}
        </span>
        {dragPreview.bloomShort && (
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)] opacity-75">
            {dragPreview.bloomShort}
          </span>
        )}
        {dragPreview.difficulty !== undefined && (
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)] opacity-75 tabular-nums">
            {dragPreview.difficulty}
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
});

function createOutlineHoverInsertStore() {
  let current: { key: string; position: 'above' | 'below' } | null = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) listener();
  };

  return {
    set(key: string, position: 'above' | 'below') {
      if (current && current.key === key && current.position === position) return;
      const prevKey = current?.key;
      current = { key, position };
      if (prevKey && prevKey !== key) notifyKey(prevKey);
      notifyKey(key);
    },
    clearIfKey(key: string) {
      if (!current || current.key !== key) return;
      current = null;
      notifyKey(key);
    },
    clear() {
      if (!current) return;
      const prevKey = current.key;
      current = null;
      notifyKey(prevKey);
    },
    getForKey(key: string): 'above' | 'below' | null {
      return current && current.key === key ? current.position : null;
    },
    subscribeKey(key: string, listener: () => void) {
      let set = listenersByKey.get(key);
      if (!set) {
        set = new Set();
        listenersByKey.set(key, set);
      }
      set.add(listener);
      return () => {
        set?.delete(listener);
        if (set && set.size === 0) listenersByKey.delete(key);
      };
    },
  };
}

type OutlineHoverInsertStore = ReturnType<typeof createOutlineHoverInsertStore>;

const SubscribedOutlineHoverInsert = React.memo(function SubscribedOutlineHoverInsert({
  store,
  insertKey,
  position,
  allowSection,
  allowGroup,
  onInsertSection,
  onInsertGroup,
  hoverGroup,
  hidden,
  ariaLabel,
}: {
  store: OutlineHoverInsertStore;
  insertKey: string;
  position: 'above' | 'below';
  allowSection: boolean;
  allowGroup: boolean;
  onInsertSection?: () => void;
  onInsertGroup?: () => void;
  hoverGroup: 'root' | 'sec';
  hidden: boolean;
  ariaLabel: string;
}) {
  const hoveredPos = useSyncExternalStore(
    useCallback((listener) => store.subscribeKey(insertKey, listener), [store, insertKey]),
    () => store.getForKey(insertKey),
  );
  return (
    <QuizInsertLine
      compact
      position={position}
      visible={hoveredPos === position}
      allowSection={allowSection}
      allowGroup={allowGroup}
      onInsertSection={onInsertSection}
      onInsertGroup={onInsertGroup}
      hoverGroup={hoverGroup}
      hidden={hidden}
      ariaLabel={ariaLabel}
    />
  );
});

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
  const importQuizFileInputRef = useRef<HTMLInputElement | null>(null);
  const activeQuizQuestionId = activeQuizQuestionStore
    ? activeQuizQuestionStore.get()
    : activeQuizQuestionIdProp;
  const activeRowTargetByIdRef = useRef<Map<string, ActiveRowEntry>>(new Map());
  const appliedActiveQuestionIdRef = useRef<string | null>(activeQuizQuestionId);
  const activeScrollRafRef = useRef<number | null>(null);
  const [activeMode, setActiveMode] = useState<QuizSidebarMode>('myQuizzes');
  const [transitionState, setTransitionState] = useState<{
    from: QuizSidebarMode;
    to: QuizSidebarMode;
    slid: boolean;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const myQuizzesScrollRef = useRef<HTMLDivElement | null>(null);
  const prebuiltsScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollTopByModeRef = useRef<Record<QuizSidebarMode, number>>({
    myQuizzes: 0,
    prebuilts: 0,
  });

  const [prebuiltCatalog, setPrebuiltCatalog] = useState<PreBuiltQuizSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [prebuiltSearch, setPrebuiltSearch] = useState('');

  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [newQuizName, setNewQuizName] = useState('');
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [quizToDelete, setQuizToDelete] = useState<QuizWorkspaceRecord | null>(null);
  const [deletingQuiz, setDeletingQuiz] = useState(false);

  useEffect(() => {
    if (!quizToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingQuiz) {
        setQuizToDelete(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quizToDelete, deletingQuiz]);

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
  const newQuizInputRef = useRef<HTMLInputElement | null>(null);
  const [quizSort, setQuizSort] = useState<QuizSortState>(null);
  const [timeSortMode, setTimeSortMode] = useState<QuizTimeSortMode>('updated');
  const [timeSortMenuOpen, setTimeSortMenuOpen] = useState(false);
  const [timeSortMenuPos, setTimeSortMenuPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const timeSortPinnedRef = useRef(false);
  const timeSortCloseTimerRef = useRef<number | null>(null);
  const timeSortTriggerRef = useRef<HTMLButtonElement | null>(null);
  const timeSortMenuRef = useRef<HTMLDivElement | null>(null);
  const timeSortMenuId = useId();
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Outer horizontal view state: 'list' (default) <-> 'manage' (inline quiz manager)
  const isManagedControlled = managedQuizIdProp !== undefined;
  const isManagedPrebuiltControlled = managedPrebuiltProp !== undefined;
  const [internalSidebarView, setInternalSidebarView] = useState<QuizSidebarView>('list');
  const [internalManagedQuizId, setInternalManagedQuizId] = useState<string | null>(null);
  const [internalManagedPrebuilt, setInternalManagedPrebuilt] = useState<PreBuiltQuizSummary | null>(null);
  const effectiveManagedQuizId = isManagedControlled
    ? (managedQuizIdProp ?? null)
    : internalManagedQuizId;
  const effectiveManagedPrebuilt = isManagedPrebuiltControlled
    ? (managedPrebuiltProp ?? null)
    : internalManagedPrebuilt;
  const hasManagedTarget = Boolean(effectiveManagedQuizId || effectiveManagedPrebuilt);
  const sidebarView: QuizSidebarView =
    isManagedControlled || isManagedPrebuiltControlled
      ? hasManagedTarget
        ? 'manage'
        : 'list'
      : internalSidebarView;
  const exitingManagedQuizIdRef = useRef<string | null>(null);
  const exitingManagedPrebuiltRef = useRef<PreBuiltQuizSummary | null>(null);
  if (effectiveManagedQuizId) {
    exitingManagedQuizIdRef.current = effectiveManagedQuizId;
    exitingManagedPrebuiltRef.current = null;
  } else if (effectiveManagedPrebuilt) {
    exitingManagedPrebuiltRef.current = effectiveManagedPrebuilt;
    exitingManagedQuizIdRef.current = null;
  }
  const prevSidebarViewRef = useRef<QuizSidebarView>(sidebarView);

  const [viewTransition, setViewTransition] = useState<{
    from: QuizSidebarView;
    to: QuizSidebarView;
    slid: boolean;
  } | null>(null);
  const viewTimerRef = useRef<number | null>(null);
  const viewRaf1Ref = useRef<number | null>(null);
  const viewRaf2Ref = useRef<number | null>(null);
  const manageScrollRef = useRef<HTMLDivElement | null>(null);
  const manageQuestionsScrollTopRef = useRef(0);
  const [manageScrollbarWidth, setManageScrollbarWidth] = useState(0);
  const [managePane, setManagePane] = useState<ManagePane>('questions');
  const [managePaneTransition, setManagePaneTransition] = useState<{
    from: ManagePane;
    to: ManagePane;
    slid: boolean;
  } | null>(null);
  const managePaneTimerRef = useRef<number | null>(null);
  const managePaneRaf1Ref = useRef<number | null>(null);
  const managePaneRaf2Ref = useRef<number | null>(null);
  const inlineManagerRef = useRef<HTMLDivElement | null>(null);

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
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragDropSlot, setDragDropSlot] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);
  const dragDropSlotRef = useRef<number | null>(null);
  const flatListRef = useRef<HTMLDivElement | null>(null);
  const outlineListRef = useRef<HTMLDivElement | null>(null);
  const questionRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const questionRowElByIdRef = useRef<Map<string, HTMLElement>>(new Map());
  const containerHeaderElByIdRef = useRef<Map<string, HTMLElement>>(new Map());
  const isPointerOverManageListRef = useRef(false);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollVelocityRef = useRef(0);
  const lastDragClientYRef = useRef<number | null>(null);
  const managedQuestionCountRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const pointerDragCleanupRef = useRef<(() => void) | null>(null);
  const dragPreviewStore = useMemo(() => createSidebarDragPreviewStore(), []);
  const [myQuizzesHovered, setMyQuizzesHovered] = useState(false);
  const [prebuiltsHovered, setPrebuiltsHovered] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewHovered, setPreviewHovered] = useState(false);
  const [shareHovered, setShareHovered] = useState(false);
  const [returnHovered, setReturnHovered] = useState(false);
  const [returnRacing, setReturnRacing] = useState(false);
  const [outlineHovered, setOutlineHovered] = useState(false);
  const [outlineRacing, setOutlineRacing] = useState(false);
  const [collapsedOutlineIds, setCollapsedOutlineIds] = useState<Set<string>>(() => new Set());
  const outlineDragRef = useRef<
    | { kind: 'question'; questionId: string; sectionId: string | null; groupId: string | null; index: number }
    | { kind: 'group'; groupId: string; sectionId: string | null; index: number }
    | { kind: 'section'; sectionId: string; index: number }
    | null
  >(null);
  const [isOutlineDragging, setIsOutlineDragging] = useState(false);
  const [draggedOutlineKey, setDraggedOutlineKey] = useState<string | null>(null);
  const outlineTargetRefs = useRef<
    Map<
      string,
      {
        el: HTMLElement;
        kind: 'question' | 'group' | 'section';
        anchorKey: string;
        sectionId: string | null;
        groupId: string | null;
        index: number;
        isCollapsed?: boolean;
      }
    >
  >(new Map());
  const outlineDropTargetRef = useRef<{
    anchorKey: string;
    position: 'before' | 'after' | 'inside';
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  } | null>(null);
  const outlineHoverInsertStore = useMemo(() => createOutlineHoverInsertStore(), []);
  const [outlineDropIndicator, setOutlineDropIndicator] = useState<{
    anchorKey: string;
    position: 'before' | 'after' | 'inside';
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  } | null>(null);
  const setOutlineDropIndicatorIfChanged = (
    next: {
      anchorKey: string;
      position: 'before' | 'after' | 'inside';
      sectionId: string | null;
      groupId: string | null;
      slotIndex?: number;
    } | null,
  ) => {
    setOutlineDropIndicator((prev) => {
      if (
        prev === next ||
        (prev &&
          next &&
          prev.anchorKey === next.anchorKey &&
          prev.position === next.position &&
          prev.sectionId === next.sectionId &&
          prev.groupId === next.groupId &&
          prev.slotIndex === next.slotIndex)
      ) {
        return prev;
      }
      return next;
    });
  };

  const [editingQuizName, setEditingQuizName] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameCardRef = useRef<HTMLDivElement | null>(null);

  const renderedManagedQuizId =
    effectiveManagedQuizId ?? (viewTransition ? exitingManagedQuizIdRef.current : null);
  const managedQuiz = useMemo(
    () => (renderedManagedQuizId ? quizzes.find((q) => q.id === renderedManagedQuizId) ?? null : null),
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

  const handleToggleQuizSort = (key: QuizSortKey) => {
    setQuizSort((prev) => {
      if (key === 'name') {
        if (prev?.key !== 'name') return { key: 'name', direction: 'asc' };
        if (prev.direction === 'asc') return { key: 'name', direction: 'desc' };
        return null;
      }
      if (prev?.key !== 'questionCount') return { key: 'questionCount', direction: 'desc' };
      if (prev.direction === 'desc') return { key: 'questionCount', direction: 'asc' };
      return null;
    });
  };

  const sortedQuizzes = useMemo(() => {
    if (!quizSort) {
      const field = timeSortMode === 'updated' ? 'updatedAt' : 'createdAt';
      return [...quizzes].sort((a, b) => parseTimestampMs(b[field]) - parseTimestampMs(a[field]));
    }
    const factor = quizSort.direction === 'asc' ? 1 : -1;
    return [...quizzes].sort((a, b) => {
      if (quizSort.key === 'name') {
        return (
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) * factor
        );
      }
      return (
        ((quizCountMetaById.get(a.id)?.counts.deliveredCount ??
          getQuizDeliveredAndPoolCounts(a, manifest).deliveredCount) -
          (quizCountMetaById.get(b.id)?.counts.deliveredCount ??
            getQuizDeliveredAndPoolCounts(b, manifest).deliveredCount)) *
        factor
      );
    });
  }, [quizzes, quizSort, timeSortMode, quizCountMetaById, manifest]);

  const isDuplicateNewQuizName = useMemo(
    () => hasDuplicateQuizName(quizzes, newQuizName),
    [quizzes, newQuizName],
  );
  const newQuizError = isDuplicateNewQuizName
    ? 'A quiz with this name already exists.'
    : createError;

  const clearTransitionTimers = () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  };

  const clearViewTransitionTimers = useCallback(() => {
    if (viewTimerRef.current !== null) {
      window.clearTimeout(viewTimerRef.current);
      viewTimerRef.current = null;
    }
    if (viewRaf1Ref.current !== null) {
      window.cancelAnimationFrame(viewRaf1Ref.current);
      viewRaf1Ref.current = null;
    }
    if (viewRaf2Ref.current !== null) {
      window.cancelAnimationFrame(viewRaf2Ref.current);
      viewRaf2Ref.current = null;
    }
  }, []);

  const clearManagePaneTimers = useCallback(() => {
    if (managePaneTimerRef.current !== null) {
      window.clearTimeout(managePaneTimerRef.current);
      managePaneTimerRef.current = null;
    }
    if (managePaneRaf1Ref.current !== null) {
      window.cancelAnimationFrame(managePaneRaf1Ref.current);
      managePaneRaf1Ref.current = null;
    }
    if (managePaneRaf2Ref.current !== null) {
      window.cancelAnimationFrame(managePaneRaf2Ref.current);
      managePaneRaf2Ref.current = null;
    }
  }, []);

  const resetManagePane = useCallback(() => {
    clearManagePaneTimers();
    setManagePaneTransition(null);
    setManagePane('questions');
  }, [clearManagePaneTimers]);

  const stopAutoScroll = useCallback(() => {
    autoScrollVelocityRef.current = 0;
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const computeDropSlot = useCallback((clientY: number, itemCount: number): number => {
    for (let i = 0; i < itemCount; i += 1) {
      const el = questionRowRefs.current.get(i);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) continue;
      if (clientY < rect.top + rect.height / 2) {
        return i;
      }
    }
    return itemCount;
  }, []);

  useEffect(() => {
    return () => {
      pointerDragCleanupRef.current?.();
      clearTransitionTimers();
      clearViewTransitionTimers();
      clearManagePaneTimers();
      stopAutoScroll();
    };
  }, [clearViewTransitionTimers, clearManagePaneTimers, stopAutoScroll]);

  const startViewTransition = useCallback(
    (from: QuizSidebarView, to: QuizSidebarView) => {
      clearViewTransitionTimers();
      setViewTransition({ from, to, slid: false });
      viewRaf1Ref.current = window.requestAnimationFrame(() => {
        viewRaf1Ref.current = null;
        viewRaf2Ref.current = window.requestAnimationFrame(() => {
          viewRaf2Ref.current = null;
          setViewTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      viewTimerRef.current = window.setTimeout(() => {
        if (to === 'list') {
          exitingManagedQuizIdRef.current = null;
          exitingManagedPrebuiltRef.current = null;
        }
        setViewTransition(null);
        viewTimerRef.current = null;
      }, 340);
    },
    [clearViewTransitionTimers],
  );

  const handleViewChange = (nextView: QuizSidebarView) => {
    if (nextView === sidebarView) return;
    prevSidebarViewRef.current = nextView;
    startViewTransition(sidebarView, nextView);
    setInternalSidebarView(nextView);
  };

  useLayoutEffect(() => {
    if (!isManagedControlled) {
      prevSidebarViewRef.current = sidebarView;
      return;
    }
    const prev = prevSidebarViewRef.current;
    if (prev === sidebarView) return;
    prevSidebarViewRef.current = sidebarView;
    if (sidebarView === 'manage') {
      setQuestionSort(null);
    }
    setEditingQuizName(false);
    setRenameError(null);
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
    startViewTransition(prev, sidebarView);
  }, [isManagedControlled, sidebarView, startViewTransition, stopAutoScroll]);

  const handleOpenInlineManage = (quizId: string) => {
    if (quizId !== activeQuizId) {
      void onSelectActiveQuiz(quizId);
    }
    manageQuestionsScrollTopRef.current = 0;
    resetManagePane();
    setQuestionSort(null);
    setEditingQuizName(false);
    setRenameError(null);
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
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
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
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
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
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

  const handleManagePaneChange = useCallback(
    (nextPane: ManagePane) => {
      if (nextPane === managePane) return;
      if (managePane === 'questions' && manageScrollRef.current) {
        manageQuestionsScrollTopRef.current = manageScrollRef.current.scrollTop;
      }
      clearManagePaneTimers();

      setManagePaneTransition({ from: managePane, to: nextPane, slid: false });
      managePaneRaf1Ref.current = window.requestAnimationFrame(() => {
        managePaneRaf1Ref.current = null;
        managePaneRaf2Ref.current = window.requestAnimationFrame(() => {
          managePaneRaf2Ref.current = null;
          setManagePaneTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      managePaneTimerRef.current = window.setTimeout(() => {
        setManagePaneTransition(null);
        managePaneTimerRef.current = null;
      }, 340);

      setManagePane(nextPane);
    },
    [managePane, clearManagePaneTimers],
  );

  useEffect(() => {
    manageQuestionsScrollTopRef.current = 0;
    resetManagePane();
  }, [effectiveManagedQuizId, effectiveManagedPrebuilt?.id, resetManagePane]);

  useEffect(() => {
    if (sidebarView !== 'manage') {
      resetManagePane();
    }
  }, [sidebarView, resetManagePane]);

  useEffect(() => {
    if (sidebarView !== 'manage' || managePane !== 'export') return;

    const handleOutsideInteraction = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      const container = inlineManagerRef.current;
      if (!container || container.contains(event.target)) return;
      const aside = container.closest('aside');
      if (aside && aside.contains(event.target)) return;
      handleManagePaneChange('questions');
    };

    document.addEventListener('pointerdown', handleOutsideInteraction, true);
    document.addEventListener('wheel', handleOutsideInteraction, { capture: true, passive: true });
    document.addEventListener('scroll', handleOutsideInteraction, { capture: true, passive: true });

    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction, true);
      document.removeEventListener('wheel', handleOutsideInteraction, true);
      document.removeEventListener('scroll', handleOutsideInteraction, true);
    };
  }, [sidebarView, managePane, handleManagePaneChange]);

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

  // If the managed quiz was deleted externally, return to list view cleanly.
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
  }, [isManagedControlled, internalSidebarView, internalManagedQuizId, managedQuiz, clearViewTransitionTimers]);

  // Fetch live QuestionRecord[] for the managed quiz whenever its IDs change (uncontrolled fallback).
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
  }, [hasControlledQuestions, manifest, managedQuiz?.id, managedQuestionIdsKey]);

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
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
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
        return labelA.localeCompare(labelB, undefined, { sensitivity: 'base', numeric: true }) * factor;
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

  managedQuestionCountRef.current = indexedManagedQuestions.length;
  const canDragList = questionSort === null && Boolean(onReorderQuizQuestion);
  const isDraggingAny = draggedIndex !== null;
  const visibleDropSlot = dragDropSlot;

  const computeFlatSlotLineY = useCallback((slot: number, itemCount: number): number | null => {
    if (slot < itemCount) {
      const rect = questionRowRefs.current.get(slot)?.getBoundingClientRect();
      if (rect && rect.height > 0) return rect.top - 3;
    }
    if (slot >= itemCount && itemCount > 0) {
      const rect = questionRowRefs.current.get(itemCount - 1)?.getBoundingClientRect();
      if (rect && rect.height > 0) return rect.bottom + 3;
    }
    return null;
  }, []);

  const updateDragAutoScroll = useCallback(
    (clientY: number) => {
      const scrollEl = manageScrollRef.current;
      if (!scrollEl || scrollEl.scrollHeight <= scrollEl.clientHeight) {
        stopAutoScroll();
        return;
      }
      const EDGE_ZONE = 36;
      const MAX_SPEED = 8;
      const scrollRect = scrollEl.getBoundingClientRect();
      let velocity = 0;
      if (clientY < scrollRect.top + EDGE_ZONE && scrollEl.scrollTop > 0) {
        const ratio = Math.min(1, (scrollRect.top + EDGE_ZONE - clientY) / EDGE_ZONE);
        velocity = -Math.max(1.5, ratio * MAX_SPEED);
      } else if (
        clientY > scrollRect.bottom - EDGE_ZONE &&
        scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
      ) {
        const ratio = Math.min(1, (clientY - (scrollRect.bottom - EDGE_ZONE)) / EDGE_ZONE);
        velocity = Math.max(1.5, ratio * MAX_SPEED);
      }
      autoScrollVelocityRef.current = velocity;
      if (velocity !== 0 && autoScrollRafRef.current === null) {
        const step = () => {
          const container = manageScrollRef.current;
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
          if (lastDragClientYRef.current !== null) {
            const updatedSlot = computeDropSlot(
              lastDragClientYRef.current,
              managedQuestionCountRef.current,
            );
            dragDropSlotRef.current = updatedSlot;
            setDragDropSlot((prev) => (prev === updatedSlot ? prev : updatedSlot));
            const lineY = computeFlatSlotLineY(updatedSlot, managedQuestionCountRef.current);
            if (lineY !== null) {
              dragPreviewStore.updateTop(lineY);
            }
          }
          autoScrollRafRef.current = window.requestAnimationFrame(step);
        };
        autoScrollRafRef.current = window.requestAnimationFrame(step);
      } else if (velocity === 0) {
        stopAutoScroll();
      }
    },
    [computeDropSlot, computeFlatSlotLineY, stopAutoScroll],
  );

  const startFlatPointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    originalIndex: number,
    previewInfo: {
      label: string;
      slotLabel: string;
      bloomShort: string;
      difficulty: number;
    },
  ) => {
    if (!canDragList || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, form')) return;

    pointerDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const lockedLeft = rect.left;
    const previewWidth = rect.width > 0 ? rect.width : 240;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      pointerDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      stopAutoScroll();
      dragPreviewStore.set(null);
    };

    const resetFlatDragState = () => {
      draggedIndexRef.current = null;
      dragDropSlotRef.current = null;
      lastDragClientYRef.current = null;
      setDraggedIndex(null);
      setDragDropSlot(null);
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        outlineHoverInsertStore.clear();
        draggedIndexRef.current = originalIndex;
        dragDropSlotRef.current = null;
        setDraggedIndex(originalIndex);
        setDragDropSlot(null);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const listRect = (flatListRef.current ?? manageScrollRef.current)?.getBoundingClientRect();
      if (
        listRect &&
        listRect.width > 0 &&
        listRect.height > 0 &&
        (mx < listRect.left - 24 ||
          mx > listRect.right + 24 ||
          my < listRect.top - 24 ||
          my > listRect.bottom + 24)
      ) {
        dragDropSlotRef.current = null;
        lastDragClientYRef.current = null;
        setDragDropSlot(null);
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          outOfBounds: true,
          ...previewInfo,
        });
        stopAutoScroll();
        return;
      }

      lastDragClientYRef.current = my;
      const nextSlot = computeDropSlot(my, managedQuestionCountRef.current);
      dragDropSlotRef.current = nextSlot;
      setDragDropSlot((prev) => (prev === nextSlot ? prev : nextSlot));
      const lineY = computeFlatSlotLineY(nextSlot, managedQuestionCountRef.current) ?? lastLineY;
      lastLineY = lineY;
      dragPreviewStore.set({
        left: lockedLeft,
        top: lineY,
        width: previewWidth,
        outOfBounds: false,
        ...previewInfo,
      });
      updateDragAutoScroll(my);
    };

    const onPointerUp = (upEv: PointerEvent) => {
      const wasActive = active;
      const resolvedSlot =
        dragDropSlotRef.current ??
        (upEv.clientY > 0 ? computeDropSlot(upEv.clientY, managedQuestionCountRef.current) : null);
      cleanup();
      resetFlatDragState();
      if (wasActive && managedQuiz && !isNoOpDropSlot(originalIndex, resolvedSlot)) {
        void onReorderQuizQuestion?.(
          managedQuiz.id,
          originalIndex,
          dropSlotToTargetIndex(originalIndex, resolvedSlot!),
        );
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetFlatDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetFlatDragState();
      }
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
  };

  const startOutlinePointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    payload: NonNullable<typeof outlineDragRef.current>,
    anchorKey: string,
    previewInfo: {
      label: string;
      slotLabel?: string;
      bloomShort?: string;
      difficulty?: number;
    },
  ) => {
    if (!canDragStructured || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, form')) return;

    pointerDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const lockedLeft = rect.left;
    const previewWidth = rect.width > 0 ? rect.width : 240;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      pointerDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      dragPreviewStore.set(null);
    };

    const resetOutlineDragState = () => {
      outlineDragRef.current = null;
      outlineDropTargetRef.current = null;
      setIsOutlineDragging(false);
      setDraggedOutlineKey(null);
      setOutlineDropIndicator(null);
    };

    const resolveOutlineTargetAt = (clientX: number, clientY: number) => {
      const listRect = outlineListRef.current?.getBoundingClientRect();
      if (
        listRect &&
        listRect.width > 0 &&
        listRect.height > 0 &&
        (clientX < listRect.left - 24 ||
          clientX > listRect.right + 24 ||
          clientY < listRect.top - 24 ||
          clientY > listRect.bottom + 24)
      ) {
        return null;
      }

      type OutlineTargetEntry = {
        el: HTMLElement;
        kind: 'question' | 'group' | 'section';
        anchorKey: string;
        sectionId: string | null;
        groupId: string | null;
        index: number;
        isCollapsed?: boolean;
      };

      let bestMatch: {
        entry: OutlineTargetEntry;
        rect: DOMRect;
      } | null = null;
      let topRootMatch: { entry: OutlineTargetEntry; rect: DOMRect } | null = null;
      let bottomRootMatch: { entry: OutlineTargetEntry; rect: DOMRect } | null = null;
      let nearestMatch: { entry: OutlineTargetEntry; rect: DOMRect; dist: number } | null = null;

      for (const entry of outlineTargetRefs.current.values()) {
        const r = entry.el.getBoundingClientRect();
        if (r.height <= 0) continue;

        if (entry.sectionId === null && entry.groupId === null) {
          if (!topRootMatch || entry.index < topRootMatch.entry.index) {
            topRootMatch = { entry, rect: r };
          }
          if (!bottomRootMatch || entry.index > bottomRootMatch.entry.index) {
            bottomRootMatch = { entry, rect: r };
          }
        }

        if (
          payload.kind === 'question' &&
          entry.kind !== 'question' &&
          entry.kind !== 'group' &&
          entry.kind !== 'section'
        ) {
          continue;
        }
        if (
          payload.kind === 'group' &&
          ((entry.kind === 'question' && entry.groupId !== null) ||
            (entry.kind !== 'question' && entry.kind !== 'group' && entry.kind !== 'section'))
        ) {
          continue;
        }
        if (
          payload.kind === 'section' &&
          entry.kind !== 'section' &&
          (entry.sectionId !== null || entry.groupId !== null)
        ) {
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
        return {
          anchorKey: 'root',
          position: 'inside' as const,
          sectionId: null,
          groupId: null,
        };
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
        if (payload.kind === 'group' || payload.kind === 'section') {
          const isTopHalf = clientY < r.top + r.height / 2;
          return {
            anchorKey: entry.anchorKey,
            position: isTopHalf ? ('before' as const) : ('after' as const),
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: isTopHalf ? entry.index : entry.index + 1,
          };
        }
        const relY = (clientY - r.top) / r.height;
        if (relY < 0.25) {
          return {
            anchorKey: entry.anchorKey,
            position: 'before' as const,
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: entry.index,
          };
        }
        if (relY > 0.75 && entry.isCollapsed) {
          return {
            anchorKey: entry.anchorKey,
            position: 'after' as const,
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: entry.index + 1,
          };
        }
        return {
          anchorKey: entry.anchorKey,
          position: 'inside' as const,
          sectionId: entry.sectionId,
          groupId: entry.anchorKey.replace(/^og:/, ''),
        };
      }

      // section
      if (payload.kind === 'section') {
        const isTopHalf = clientY < r.top + r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTopHalf ? ('before' as const) : ('after' as const),
          sectionId: null,
          groupId: null,
          slotIndex: isTopHalf ? entry.index : entry.index + 1,
        };
      }
      const relY = (clientY - r.top) / r.height;
      if (relY < 0.25) {
        return {
          anchorKey: entry.anchorKey,
          position: 'before' as const,
          sectionId: null,
          groupId: null,
          slotIndex: entry.index,
        };
      }
      if (relY > 0.75 && entry.isCollapsed) {
        return {
          anchorKey: entry.anchorKey,
          position: 'after' as const,
          sectionId: null,
          groupId: null,
          slotIndex: entry.index + 1,
        };
      }
      return {
        anchorKey: entry.anchorKey,
        position: 'inside' as const,
        sectionId: entry.sectionId,
        groupId: null,
      };
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        outlineHoverInsertStore.clear();
        outlineDragRef.current = payload;
        setIsOutlineDragging(true);
        setDraggedOutlineKey(anchorKey);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const next = resolveOutlineTargetAt(mx, my);
      outlineDropTargetRef.current = next;
      setOutlineDropIndicatorIfChanged(next);

      if (!next) {
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          outOfBounds: true,
          ...previewInfo,
        });
        return;
      }

      let lineY: number | null = null;
      if (next.anchorKey !== 'root') {
        const targetRect = outlineTargetRefs.current
          .get(next.anchorKey)
          ?.el.getBoundingClientRect();
        if (targetRect && targetRect.height > 0) {
          lineY =
            next.position === 'before'
              ? targetRect.top - 3
              : next.position === 'after'
                ? targetRect.bottom + 3
                : targetRect.bottom + 4;
        }
      } else {
        const rootRect = outlineListRef.current?.getBoundingClientRect();
        if (rootRect && rootRect.height > 0) {
          lineY = rootRect.bottom - 8;
        }
      }
      if (lineY !== null) {
        lastLineY = lineY;
      }
      dragPreviewStore.set({
        left: lockedLeft,
        top: lastLineY,
        width: previewWidth,
        outOfBounds: false,
        ...previewInfo,
      });
    };

    const onPointerUp = () => {
      const wasActive = active;
      const target = outlineDropTargetRef.current;
      cleanup();
      setDraggedOutlineKey(null);
      outlineDropTargetRef.current = null;
      if (wasActive && target) {
        executeOutlineDrop({
          sectionId: target.sectionId,
          groupId: target.groupId,
          slotIndex: target.slotIndex,
        });
      } else {
        resetOutlineDragState();
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetOutlineDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetOutlineDragState();
      }
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
  };

  const normalizedManagedStructure = useMemo(
    () => (managedQuiz ? normalizeQuizStructure(managedQuiz.questionIds, managedQuiz.structure) : null),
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
  const canDragStructured = Boolean(
    onMoveQuizQuestion || onReorderQuizContainerItem || onMoveQuizGroup || onMoveQuizSection,
  );
  const executeOutlineDrop = (target: {
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  }) => {
    setOutlineDropIndicator(null);
    setIsOutlineDragging(false);
    const payload = outlineDragRef.current;
    outlineDragRef.current = null;
    if (!managedQuiz || !payload) return;

    if (payload.kind === 'question') {
      const sameContainer =
        payload.sectionId === target.sectionId && payload.groupId === target.groupId;
      if (sameContainer && target.slotIndex !== undefined && onReorderQuizContainerItem) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const ref: QuizContainerRef = target.groupId
          ? { type: 'group', groupId: target.groupId }
          : target.sectionId
            ? { type: 'section', sectionId: target.sectionId }
            : { type: 'root' };
        void onReorderQuizContainerItem(managedQuiz.id, ref, payload.index, toIndex);
        return;
      }
      if (!sameContainer) {
        void onMoveQuizQuestion?.(managedQuiz.id, payload.questionId, {
          sectionId: target.sectionId,
          groupId: target.groupId,
          index: target.slotIndex,
        });
      }
      return;
    }

    if (payload.kind === 'group' && target.groupId === null) {
      if (
        payload.sectionId === target.sectionId &&
        target.slotIndex !== undefined &&
        onReorderQuizContainerItem
      ) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const ref: QuizContainerRef = target.sectionId
          ? { type: 'section', sectionId: target.sectionId }
          : { type: 'root' };
        void onReorderQuizContainerItem(managedQuiz.id, ref, payload.index, toIndex);
        return;
      }
      if (payload.sectionId !== target.sectionId) {
        void onMoveQuizGroup?.(
          managedQuiz.id,
          payload.groupId,
          target.sectionId,
          target.slotIndex,
        );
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
      void onMoveQuizSection?.(managedQuiz.id, payload.sectionId, toIndex);
    }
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

  useEffect(() => {
    if (!creatingQuiz) return;
    newQuizInputRef.current?.focus();
  }, [creatingQuiz]);

  const handleModeChange = (nextMode: QuizSidebarMode) => {
    if (nextMode === activeMode) return;
    if (activeMode === 'myQuizzes' && myQuizzesScrollRef.current) {
      scrollTopByModeRef.current.myQuizzes = myQuizzesScrollRef.current.scrollTop;
    } else if (activeMode === 'prebuilts' && prebuiltsScrollRef.current) {
      scrollTopByModeRef.current.prebuilts = prebuiltsScrollRef.current.scrollTop;
    }
    clearTransitionTimers();

    setTransitionState({ from: activeMode, to: nextMode, slid: false });
    // Double-rAF ensures the browser paints the initial transform before enabling the CSS transition.
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf1Ref.current = null;
      raf2Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = null;
        setTransitionState((prev) => (prev ? { ...prev, slid: true } : null));
      });
    });
    transitionTimerRef.current = window.setTimeout(() => {
      setTransitionState(null);
      transitionTimerRef.current = null;
    }, 340);

    setActiveMode(nextMode);
    onModeChange?.(nextMode);
  };

  const filteredPrebuilts = useMemo(() => {
    const needle = prebuiltSearch.trim().toLowerCase();
    if (!needle) return prebuiltCatalog;
    return prebuiltCatalog.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        (item.section?.toLowerCase().includes(needle) ?? false) ||
        (item.subsetKey?.toLowerCase().includes(needle) ?? false) ||
        item.tags.some((t) => t.toLowerCase().includes(needle)),
    );
  }, [prebuiltCatalog, prebuiltSearch]);

  const groupedPrebuilts = useMemo(() => {
    const groups: Array<{ section: string; items: PreBuiltQuizSummary[] }> = [];
    const bySection = new Map<string, PreBuiltQuizSummary[]>();
    for (const item of filteredPrebuilts) {
      const section = item.section?.trim() || '';
      let list = bySection.get(section);
      if (!list) {
        list = [];
        bySection.set(section, list);
        groups.push({ section, items: list });
      }
      list.push(item);
    }
    return groups;
  }, [filteredPrebuilts]);

  const handleImportQuizJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCreatingBusy(true);
    setCreateError(null);
    try {
      const text = await file.text();
      const res = await importWorkspaceBackupJson(text, 'merge');
      await onWorkspaceChanged?.();
      handleCancelCreate();
      if (activeMode !== 'myQuizzes') {
        handleModeChange('myQuizzes');
      }
      onNotice?.(
        res.importedBookmarks > 0
          ? `Imported ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s).`
          : `Imported ${res.importedQuizzes} quiz(zes).`,
      );
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to import JSON file.');
    } finally {
      setCreatingBusy(false);
    }
  };

  const handleCancelCreate = () => {
    setNewQuizName('');
    setCreateError(null);
    setCreatingQuiz(false);
  };

  const handleCreateQuizSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuizName.trim();
    if (!trimmed || isDuplicateNewQuizName || creatingBusy) return;
    setCreatingBusy(true);
    setCreateError(null);
    try {
      await onCreateQuiz(trimmed);
      setNewQuizName('');
      setCreatingQuiz(false);
      if (activeMode !== 'myQuizzes') {
        handleModeChange('myQuizzes');
      }
    } catch (err) {
      if (err instanceof DuplicateQuizNameError) {
        setCreateError(err.message);
        return;
      }
      throw err;
    } finally {
      setCreatingBusy(false);
    }
  };

  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);

  const isTransitioning = transitionState !== null;
  const showMyQuizzesPanel = activeMode === 'myQuizzes' || isTransitioning;
  const showPrebuiltsPanel = activeMode === 'prebuilts' || isTransitioning;
  const trackMode = transitionState
    ? transitionState.slid
      ? transitionState.to
      : transitionState.from
    : activeMode;

  const isViewTransitioning = viewTransition !== null;
  const showListView = sidebarView === 'list' || isViewTransitioning;
  const showManageView = sidebarView === 'manage' || isViewTransitioning;
  const outerTrackView = viewTransition
    ? viewTransition.slid
      ? viewTransition.to
      : viewTransition.from
    : sidebarView;

  const isManagePaneTransitioning = managePaneTransition !== null;
  const showManageQuestionsCard = managePane === 'questions' || isManagePaneTransitioning;
  const showManageExportCard = managePane === 'export' || isManagePaneTransitioning;
  const managePaneTrack = managePaneTransition
    ? managePaneTransition.slid
      ? managePaneTransition.to
      : managePaneTransition.from
    : managePane;

  useLayoutEffect(() => {
    if (showManageView && showManageQuestionsCard && manageScrollRef.current) {
      manageScrollRef.current.scrollTop = manageQuestionsScrollTopRef.current;
    }
  }, [showManageView, showManageQuestionsCard]);

  useLayoutEffect(() => {
    if (showMyQuizzesPanel && myQuizzesScrollRef.current) {
      myQuizzesScrollRef.current.scrollTop = scrollTopByModeRef.current.myQuizzes;
    }
  }, [showMyQuizzesPanel]);

  useLayoutEffect(() => {
    if (showPrebuiltsPanel && prebuiltsScrollRef.current) {
      prebuiltsScrollRef.current.scrollTop = scrollTopByModeRef.current.prebuilts;
    }
  }, [showPrebuiltsPanel]);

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

  useEffect(() => {
    isPointerOverManageListRef.current = false;
  }, [sidebarView, renderedManagedQuizId, renderedManagedPrebuilt?.id]);

  useEffect(() => {
    if (!showManageView || !showManageQuestionsCard) {
      isPointerOverManageListRef.current = false;
      return;
    }
    const el = manageScrollRef.current;
    if (!el) return;

    const handlePointerEnter = () => {
      isPointerOverManageListRef.current = true;
    };
    const handlePointerLeave = () => {
      isPointerOverManageListRef.current = false;
    };

    el.addEventListener('pointerenter', handlePointerEnter);
    el.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      el.removeEventListener('pointerenter', handlePointerEnter);
      el.removeEventListener('pointerleave', handlePointerLeave);
      isPointerOverManageListRef.current = false;
    };
  }, [showManageView, showManageQuestionsCard]);

  const autoScrollStateRef = useRef({
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
  });
  autoScrollStateRef.current = {
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
  };

  const scrollActiveQuestionIntoView = useCallback((targetQuestionId: string | null) => {
    const state = autoScrollStateRef.current;
    if (state.sidebarView !== 'manage' || state.managePane !== 'questions') return;
    if (!targetQuestionId) return;
    if (state.questionSort !== null) return;
    if (state.isDraggingAny || state.isOutlineDragging) return;
    if (isPointerOverManageListRef.current) return;

    const container = manageScrollRef.current;
    if (!container || container.scrollHeight <= container.clientHeight) return;

    let targetEl: HTMLElement | null =
      questionRowElByIdRef.current.get(targetQuestionId) ?? null;

    if (!targetEl && state.showStructuredOutline && state.normalizedManagedStructure) {
      const loc = findQuestionLocation(state.normalizedManagedStructure, targetQuestionId);
      if (loc?.sectionId && state.collapsedOutlineIds.has(loc.sectionId)) {
        targetEl = containerHeaderElByIdRef.current.get(loc.sectionId) ?? null;
      } else if (loc?.groupId && state.collapsedOutlineIds.has(loc.groupId)) {
        targetEl = containerHeaderElByIdRef.current.get(loc.groupId) ?? null;
      }
    }

    if (!targetEl) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const targetCenter =
      targetRect.top - containerRect.top + container.scrollTop + targetRect.height / 2;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const desiredScrollTop = Math.max(
      0,
      Math.min(maxScroll, targetCenter - container.clientHeight / 2),
    );
    if (Math.abs(container.scrollTop - desiredScrollTop) < 2) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        top: desiredScrollTop,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    } else {
      container.scrollTop = desiredScrollTop;
    }
  }, []);

  useEffect(() => {
    const currentId = activeQuizQuestionStore
      ? activeQuizQuestionStore.get()
      : activeQuizQuestionIdProp;
    appliedActiveQuestionIdRef.current = currentId;
    scrollActiveQuestionIntoView(currentId);
  }, [
    activeQuizQuestionIdProp,
    activeQuizQuestionStore,
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
    scrollActiveQuestionIntoView,
  ]);

  useEffect(() => {
    if (!activeQuizQuestionStore) return;
    const applyFromStore = () => {
      const nextId = activeQuizQuestionStore.get();
      const prevId = appliedActiveQuestionIdRef.current;
      if (prevId !== nextId) {
        if (prevId) setRowActiveDomState(activeRowTargetByIdRef.current.get(prevId), false);
        if (nextId) setRowActiveDomState(activeRowTargetByIdRef.current.get(nextId), true);
        appliedActiveQuestionIdRef.current = nextId;
      }
      if (activeScrollRafRef.current !== null) {
        window.cancelAnimationFrame(activeScrollRafRef.current);
      }
      activeScrollRafRef.current = window.requestAnimationFrame(() => {
        activeScrollRafRef.current = null;
        scrollActiveQuestionIntoView(activeQuizQuestionStore.get());
      });
    };
    applyFromStore();
    const unsubscribe = activeQuizQuestionStore.subscribe(applyFromStore);
    return () => {
      unsubscribe();
      if (activeScrollRafRef.current !== null) {
        window.cancelAnimationFrame(activeScrollRafRef.current);
        activeScrollRafRef.current = null;
      }
    };
  }, [activeQuizQuestionStore, scrollActiveQuestionIntoView]);

  const clearTimeSortCloseTimer = useCallback(() => {
    if (timeSortCloseTimerRef.current !== null) {
      window.clearTimeout(timeSortCloseTimerRef.current);
      timeSortCloseTimerRef.current = null;
    }
  }, []);

  const closeTimeSortMenu = useCallback(() => {
    clearTimeSortCloseTimer();
    timeSortPinnedRef.current = false;
    setTimeSortMenuOpen(false);
  }, [clearTimeSortCloseTimer]);

  const updateTimeSortMenuPosition = useCallback(() => {
    const rect = timeSortTriggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    setTimeSortMenuPos({
      top: rect.bottom,
      left: Math.max(8, Math.min(rect.left, viewportW - 168)),
    });
  }, []);

  const handleTimeSortMouseEnter = () => {
    clearTimeSortCloseTimer();
    if (!timeSortMenuOpen) {
      updateTimeSortMenuPosition();
      setTimeSortMenuOpen(true);
    }
  };

  const handleTimeSortMouseLeave = () => {
    if (timeSortPinnedRef.current) return;
    clearTimeSortCloseTimer();
    timeSortCloseTimerRef.current = window.setTimeout(() => {
      timeSortCloseTimerRef.current = null;
      setTimeSortMenuOpen(false);
    }, 150);
  };

  const handleTimeSortTriggerClick = () => {
    clearTimeSortCloseTimer();
    if (timeSortMenuOpen && timeSortPinnedRef.current) {
      closeTimeSortMenu();
      return;
    }
    updateTimeSortMenuPosition();
    timeSortPinnedRef.current = true;
    setTimeSortMenuOpen(true);
  };

  const handleSelectTimeSort = (mode: QuizTimeSortMode) => {
    setTimeSortMode(mode);
    setQuizSort(null);
    closeTimeSortMenu();
  };

  const focusTimeSortMenuItem = (index: number) => {
    const items =
      timeSortMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    if (!items || items.length === 0) return;
    const clamped = ((index % items.length) + items.length) % items.length;
    items[clamped]?.focus();
  };

  const handleTimeSortTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      clearTimeSortCloseTimer();
      updateTimeSortMenuPosition();
      timeSortPinnedRef.current = true;
      setTimeSortMenuOpen(true);
      const targetIdx = e.key === 'ArrowUp' ? 1 : 0;
      window.requestAnimationFrame(() => focusTimeSortMenuItem(targetIdx));
    } else if (e.key === 'Escape' && timeSortMenuOpen) {
      e.preventDefault();
      closeTimeSortMenu();
    }
  };

  const handleTimeSortMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      timeSortMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [],
    );
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusTimeSortMenuItem(currentIdx === -1 ? 0 : currentIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusTimeSortMenuItem(currentIdx === -1 ? items.length - 1 : currentIdx - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeTimeSortMenu();
      timeSortTriggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      closeTimeSortMenu();
    }
  };

  useEffect(() => {
    return () => {
      clearTimeSortCloseTimer();
    };
  }, [clearTimeSortCloseTimer]);

  useEffect(() => {
    if (!showMyQuizzesPanel || quizzes.length === 0) return;
    setNowMs((prev) => {
      const now = Date.now();
      return now - prev >= 1000 ? now : prev;
    });
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, [showMyQuizzesPanel, quizzes.length]);

  useEffect(() => {
    if (activeMode !== 'myQuizzes' || sidebarView !== 'list') {
      closeTimeSortMenu();
    }
  }, [activeMode, sidebarView, closeTimeSortMenu]);

  useEffect(() => {
    if (!timeSortMenuOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        (target && timeSortTriggerRef.current?.contains(target)) ||
        (target && timeSortMenuRef.current?.contains(target))
      ) {
        return;
      }
      closeTimeSortMenu();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeTimeSortMenu();
        timeSortTriggerRef.current?.focus();
      }
    };

    const handleViewportChange = () => {
      closeTimeSortMenu();
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [timeSortMenuOpen, closeTimeSortMenu]);

  const nowDate = new Date(nowMs);
  const managedHasPoolGroups = hasPoolBackedGroups(managedQuiz?.structure);
  const isPreviewDisabled = renderedManagedPrebuilt
    ? (!isManagedPrebuiltAdaptive &&
        (renderedManagedPrebuilt.questionIds.length === 0 || questionsLoading)) ||
      previewBusy
    : !managedQuiz ||
      (managedQuiz.questionIds.length === 0 && !managedHasPoolGroups) ||
      questionsLoading ||
      previewBusy;
  const isShareDisabled = renderedManagedPrebuilt
    ? !isManagedPrebuiltAdaptive &&
      (renderedManagedPrebuilt.questionIds.length === 0 || questionsLoading)
    : !managedQuiz ||
      (managedQuiz.questionIds.length === 0 && !managedHasPoolGroups) ||
      questionsLoading;
  const canRenameQuizCard = Boolean(
    !renderedManagedPrebuilt && !editingQuizName && managedQuiz && onRenameQuiz,
  );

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
            <div
              inert={sidebarView !== 'list'}
              className={cn(
                'min-h-0 flex flex-col gap-3 px-1.5 h-full',
                isViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                sidebarView !== 'list' && 'pointer-events-none',
              )}
            >
        {/* Quiz Builder Title Card */}
        <Card
          onClick={onCollapse}
          role={onCollapse ? 'button' : undefined}
          tabIndex={onCollapse ? 0 : undefined}
          onKeyDown={
            onCollapse
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onCollapse();
                  }
                }
              : undefined
          }
          aria-label={onCollapse ? 'Collapse Quiz Builder sidebar' : undefined}
          title={onCollapse ? 'Collapse Quiz Builder' : undefined}
          className={`relative shrink-0 p-4 flex items-center justify-center gap-2.5${
            onCollapse
              ? ' group cursor-pointer transition-colors hover:bg-[var(--cream-surface-soft)]'
              : ''
          }`}
        >
          <ClipboardList
            className="h-6 w-6 shrink-0 text-[var(--text-secondary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h2 className="text-center text-sm font-semibold uppercase tracking-wide text-[var(--text-primary)]">
            Quiz Builder
          </h2>
          {onCollapse && (
            <span
              aria-hidden="true"
              className="absolute right-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
            >
              <ChevronsRight className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
        </Card>

        {/* Mode Toggle Buttons */}
        <div className="grid w-full shrink-0 grid-cols-2 gap-3" role="tablist" aria-label="Quiz Builder mode">
          <div data-tour-id="quiz-tab-my-quizzes" className="relative">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'myQuizzes'}
              onMouseEnter={() => setMyQuizzesHovered(true)}
              onMouseLeave={() => setMyQuizzesHovered(false)}
              onClick={() => handleModeChange('myQuizzes')}
              className={cn(
                'relative inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                activeMode === 'myQuizzes' &&
                  'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
              )}
            >
              <MyQuizzesClipboardIcon
                hovered={myQuizzesHovered}
                isSelected={activeMode === 'myQuizzes'}
                active={sidebarView === 'list'}
                className="h-4 w-4 shrink-0"
              />
              <span className="truncate">My Quizzes</span>
              {unsyncedCount > 0 && (
                <span
                  title={`${unsyncedCount} unsaved change(s) since last backup`}
                  aria-label={`${unsyncedCount} unsaved changes`}
                  className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500"
                />
              )}
            </button>
          </div>
          <div data-tour-id="quiz-tab-prebuilts" className="relative">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'prebuilts'}
              onMouseEnter={() => setPrebuiltsHovered(true)}
              onMouseLeave={() => setPrebuiltsHovered(false)}
              onClick={() => handleModeChange('prebuilts')}
              className={cn(
                'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                activeMode === 'prebuilts' &&
                  'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
              )}
            >
              <PrebuiltsLayersIcon
                hovered={prebuiltsHovered}
                isSelected={activeMode === 'prebuilts'}
                active={sidebarView === 'list'}
                className="h-4 w-4 shrink-0"
              />
              <span className="truncate">Pre-Builts</span>
            </button>
          </div>
        </div>

        {/* Vertical-Filling Cards with Horizontal Sliding Track */}
        <div className="min-h-0 flex-1 -mx-1.5 overflow-x-hidden">
          <div
            onTransitionEnd={(e) => {
              if (
                e.target === e.currentTarget &&
                e.propertyName === 'transform' &&
                transitionState?.slid
              ) {
                clearTransitionTimers();
                setTransitionState(null);
              }
            }}
            className={cn(
              'flex h-full min-h-0 items-stretch',
              transitionState?.slid
                ? 'transition-transform duration-300 ease-in-out'
                : 'transition-none',
              isTransitioning ? 'w-[200%]' : 'w-full',
              isTransitioning && trackMode === 'prebuilts' ? '-translate-x-1/2' : 'translate-x-0',
            )}
          >
            {showMyQuizzesPanel && (
              <div
                inert={activeMode !== 'myQuizzes'}
                className={cn(
                  'relative flex h-full min-h-0 px-1.5',
                  isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                  activeMode !== 'myQuizzes' && 'pointer-events-none',
                )}
              >
                <Card
                  role="tabpanel"
                  aria-label="My Quizzes"
                  className="flex h-full min-h-0 w-full flex-col overflow-hidden"
                >
                  <div
                    data-tour-id="quiz-my-list"
                    className="relative z-20 shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-primary)]/30 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="flex w-9 shrink-0 items-center justify-center">
                        <button
                          ref={timeSortTriggerRef}
                          type="button"
                          aria-label="Sort quizzes by date"
                          aria-haspopup="menu"
                          aria-expanded={timeSortMenuOpen}
                          aria-controls={timeSortMenuOpen ? timeSortMenuId : undefined}
                          title={
                            timeSortMenuOpen
                              ? undefined
                              : quizSort === null
                                ? timeSortMode === 'updated'
                                  ? 'Sorted by Updated (newest first)'
                                  : 'Sorted by Created (newest first)'
                                : 'Sort by Updated or Created'
                          }
                          onMouseEnter={handleTimeSortMouseEnter}
                          onMouseLeave={handleTimeSortMouseLeave}
                          onClick={handleTimeSortTriggerClick}
                          onKeyDown={handleTimeSortTriggerKeyDown}
                          className={cn(
                            'inline-flex h-5 w-7 items-center justify-center rounded transition-colors cursor-pointer',
                            quizSort === null
                              ? 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]'
                              : 'text-[var(--text-secondary)] opacity-60 hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                          )}
                        >
                          <ArrowUpDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex min-w-0 flex-1 items-center gap-1 px-px">
                        <div className="flex min-w-0 flex-1 items-center pl-2.5">
                          <button
                            type="button"
                            onClick={() => handleToggleQuizSort('name')}
                            aria-pressed={quizSort?.key === 'name'}
                            title={
                              quizSort?.key === 'name'
                                ? quizSort.direction === 'asc'
                                  ? 'Sorted by Quiz name (A–Z). Click for Z–A.'
                                  : 'Sorted by Quiz name (Z–A). Click to reset order.'
                                : 'Sort by Quiz name (A–Z)'
                            }
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer',
                              quizSort?.key === 'name'
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            <span>Quiz</span>
                            {quizSort?.key === 'name' ? (
                              quizSort.direction === 'asc' ? (
                                <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <div className="flex w-12 shrink-0 items-center justify-center">
                          <button
                            type="button"
                            onClick={() => handleToggleQuizSort('questionCount')}
                            aria-pressed={quizSort?.key === 'questionCount'}
                            title={
                              quizSort?.key === 'questionCount'
                                ? quizSort.direction === 'desc'
                                  ? 'Sorted by #Qs (high–low). Click for low–high.'
                                  : 'Sorted by #Qs (low–high). Click to reset order.'
                                : 'Sort by #Qs (high–low)'
                            }
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer',
                              quizSort?.key === 'questionCount'
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            <span>#Qs</span>
                            {quizSort?.key === 'questionCount' ? (
                              quizSort.direction === 'desc' ? (
                                <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <div className="w-12 shrink-0 text-center text-[11px] font-semibold text-[var(--text-secondary)]">
                          Manage
                        </div>
                      </div>
                    </div>
                  </div>
                  <OverflowBlurScrollArea
                    scrollRef={myQuizzesScrollRef}
                    fadeSurface="surface"
                    className="min-h-0 flex-1"
                    contentClassName="p-2.5 space-y-1.5"
                    onScrollAreaClick={(e) => {
                      if (activeQuizId === null) return;
                      const target = e.target as HTMLElement | null;
                      if (target?.closest('[data-quiz-row], button, a, input, [role="button"]')) return;
                      if (e.target === e.currentTarget) {
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (
                          e.currentTarget.clientWidth > 0 &&
                          e.clientX >= rect.left + e.currentTarget.clientWidth
                        ) {
                          return;
                        }
                      }
                      void onSelectActiveQuiz(null);
                    }}
                  >
                    {quizzes.length === 0 ? (
                      <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
                        No quizzes yet. Click <strong>New Quiz</strong> below to start building one.
                      </div>
                    ) : (
                      sortedQuizzes.map((quiz) => {
                        const isActive = quiz.id === activeQuizId;
                        const timestampIso =
                          timeSortMode === 'updated' ? quiz.updatedAt : quiz.createdAt;
                        const timeLabel =
                          timeSortMode === 'updated'
                            ? formatRelativeUpdated(timestampIso, nowMs)
                            : formatCreatedTimestamp(timestampIso, nowDate);
                        const fullTooltip = formatFullTimestamp(timestampIso);
                        return (
                          <div key={quiz.id} data-quiz-row="true" className="group/row flex items-center">
                            <span
                              title={
                                fullTooltip
                                  ? `${timeSortMode === 'updated' ? 'Updated' : 'Created'} ${fullTooltip}`
                                  : undefined
                              }
                              className="mr-1.5 w-9 shrink-0 select-none text-center text-[10px] tabular-nums text-[var(--text-secondary)]"
                            >
                              {timeLabel}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (isActive) {
                                  handleOpenInlineManage(quiz.id);
                                } else {
                                  void onSelectActiveQuiz(quiz.id);
                                }
                              }}
                              aria-current={isActive ? 'true' : undefined}
                              title={quiz.name}
                              className={cn(
                                'group flex min-w-0 flex-1 items-center gap-1 rounded-lg border bg-[var(--bg-primary)]/40 py-2 pl-2.5 pr-0 text-left transition-[box-shadow,border-color,background-color] duration-200 hover:bg-[var(--cream-surface-soft)] cursor-pointer',
                                isActive
                                  ? 'border-indigo-400 dark:border-indigo-400/80 ring-2 ring-indigo-500/25 dark:ring-indigo-400/25'
                                  : 'border-[var(--border-color)]',
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                                {quiz.name}
                              </span>
                              <span className="flex w-12 shrink-0 justify-center">
                                {(() => {
                                  const meta = quizCountMetaById.get(quiz.id);
                                  const counts =
                                    meta?.counts ?? getQuizDeliveredAndPoolCounts(quiz, manifest);
                                  const compactPool =
                                    counts.poolCount >= 1000
                                      ? `${Math.round(counts.poolCount / 1000)}k`
                                      : String(counts.poolCount);
                                  const badgeText =
                                    counts.hasGroups && counts.deliveredCount !== counts.poolCount
                                      ? `${counts.deliveredCount}/${compactPool}`
                                      : String(counts.deliveredCount);
                                  return (
                                    <Badge
                                      variant="outline"
                                      title={meta?.label ?? formatQuizQuestionCount(quiz, manifest)}
                                      className="text-[10px] shrink-0 tabular-nums"
                                    >
                                      {badgeText}
                                    </Badge>
                                  );
                                })()}
                              </span>
                              <span
                                aria-hidden="true"
                                className="flex w-12 shrink-0 items-center justify-center"
                              >
                                <span
                                  className={cn(
                                    'flex items-center justify-center rounded-md px-1 transition-[color,transform] duration-150',
                                    isActive
                                      ? 'text-[var(--text-primary)] group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5'
                                      : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] group-focus-visible:text-[var(--text-primary)]',
                                  )}
                                >
                                  <QuizActiveMorphIcon isActive={isActive} />
                                </span>
                              </span>
                            </button>
                            {onDeleteQuiz && (
                              <button
                                type="button"
                                onClick={() => setQuizToDelete(quiz)}
                                aria-label={`Delete quiz ${quiz.name}`}
                                title={`Delete ${quiz.name}`}
                                className="ml-0 flex h-7 w-0 shrink-0 translate-x-2 items-center justify-center overflow-hidden rounded-md text-[var(--text-secondary)] opacity-0 transition-all duration-150 group-hover/row:ml-1.5 group-hover/row:w-7 group-hover/row:translate-x-0 group-hover/row:opacity-100 group-focus-within/row:ml-1.5 group-focus-within/row:w-7 group-focus-within/row:translate-x-0 group-focus-within/row:opacity-100 hover:bg-rose-50 hover:text-rose-600 focus-visible:bg-rose-50 focus-visible:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 dark:focus-visible:bg-rose-950/40 dark:focus-visible:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </OverflowBlurScrollArea>
                </Card>
              </div>
            )}

            {showPrebuiltsPanel && (
              <div
                inert={activeMode !== 'prebuilts'}
                className={cn(
                  'flex h-full min-h-0 px-1.5',
                  isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                  activeMode !== 'prebuilts' && 'pointer-events-none',
                )}
              >
                <Card
                  role="tabpanel"
                  aria-label="Pre-Builts"
                  className="flex h-full min-h-0 w-full flex-col overflow-hidden"
                >
                  <div
                    data-tour-id="quiz-prebuilts-list"
                    className="relative z-20 shrink-0 p-2.5 pb-1.5"
                  >
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <Input
                        value={prebuiltSearch}
                        onChange={(e) => setPrebuiltSearch(e.target.value)}
                        placeholder="Filter pre-built quizzes..."
                        aria-label="Filter pre-built quizzes"
                        className="h-8 pl-7 pr-7 text-xs"
                      />
                      {prebuiltSearch && (
                        <button
                          type="button"
                          onClick={() => setPrebuiltSearch('')}
                          aria-label="Clear pre-built filter"
                          className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <OverflowBlurScrollArea
                    scrollRef={prebuiltsScrollRef}
                    fadeSurface="surface"
                    className="min-h-0 flex-1"
                    contentClassName="p-2.5 pt-1.5 space-y-2.5"
                  >
                    {!manifest || catalogLoading ? (
                      <div className="space-y-2">
                        <Skeleton className="h-14 w-full" />
                        <Skeleton className="h-14 w-full" />
                        <Skeleton className="h-14 w-full" />
                      </div>
                    ) : filteredPrebuilts.length === 0 ? (
                      <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
                        {prebuiltCatalog.length === 0
                          ? 'No pre-built quizzes available.'
                          : 'No pre-built quizzes match your filter.'}
                      </div>
                    ) : (
                      groupedPrebuilts.map((group) => (
                        <div key={group.section || '__unsectioned'} className="space-y-1.5">
                          {group.section && (
                            <div className="px-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                              {group.section}
                            </div>
                          )}
                          {group.items.map((item) => {
                            const isCurrentlyManaged = effectiveManagedPrebuilt?.id === item.id;
                            const parsedTitle = splitPrebuiltTitle(item.title);

                            return (
                              <button
                                key={item.id}
                                type="button"
                                aria-label={item.title}
                                onClick={() => handleOpenPrebuiltManage(item)}
                                className={cn(
                                  'group flex w-full items-center gap-2 rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                                  isCurrentlyManaged
                                    ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] ring-1 ring-[var(--cream-border)]'
                                    : 'border-[var(--border-color)] bg-[var(--bg-primary)]/40 hover:bg-[var(--cream-surface-soft)]',
                                )}
                              >
                                {parsedTitle ? (
                                  <div
                                    title={item.title}
                                    className="min-w-0 flex-1 flex items-center gap-2"
                                  >
                                    <span
                                      className={cn(
                                        'w-11 shrink-0 whitespace-nowrap text-center text-xs font-semibold',
                                        isCurrentlyManaged
                                          ? 'text-[var(--cream-text)]'
                                          : 'text-[var(--text-primary)]',
                                      )}
                                    >
                                      {parsedTitle.acronym}
                                    </span>
                                    <span
                                      className={cn(
                                        'shrink-0 text-xs font-normal',
                                        isCurrentlyManaged
                                          ? 'text-[var(--cream-text)]/50'
                                          : 'text-[var(--text-secondary)]/60',
                                      )}
                                    >
                                      |
                                    </span>
                                    <span
                                      className={cn(
                                        'min-w-0 flex-1 line-clamp-2 text-xs font-semibold',
                                        isCurrentlyManaged
                                          ? 'text-[var(--cream-text)]'
                                          : 'text-[var(--text-primary)]',
                                      )}
                                    >
                                      {parsedTitle.name}
                                    </span>
                                  </div>
                                ) : (
                                  <div
                                    title={item.title}
                                    className={cn(
                                      'min-w-0 flex-1 line-clamp-2 text-xs font-semibold',
                                      isCurrentlyManaged
                                        ? 'text-[var(--cream-text)]'
                                        : 'text-[var(--text-primary)]',
                                    )}
                                  >
                                    {item.title}
                                  </div>
                                )}
                                <ChevronsRight
                                  className={cn(
                                    'h-4 w-4 shrink-0 transition-opacity duration-150',
                                    isCurrentlyManaged
                                      ? 'text-[var(--cream-text)] opacity-100'
                                      : 'text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-hover:text-[var(--text-primary)] group-focus-visible:text-[var(--text-primary)]',
                                  )}
                                  aria-hidden="true"
                                />
                              </button>
                            );
                          })}
                        </div>
                      ))
                    )}
                  </OverflowBlurScrollArea>
                </Card>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Persistent Static Card: New Quiz */}
        {!creatingQuiz ? (
          <div data-tour-id="quiz-new-button" className="relative shrink-0">
            <button
              type="button"
              onClick={() => setCreatingQuiz(true)}
              className="inline-flex h-[58px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <Plus className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
              New Quiz
            </button>
          </div>
        ) : (
          <Card className="shrink-0 p-3">
            <form onSubmit={handleCreateQuizSubmit} className="space-y-2">
              <Input
                ref={newQuizInputRef}
                aria-label="New quiz name"
                aria-invalid={Boolean(newQuizError)}
                aria-describedby={newQuizError ? 'sidebar-new-quiz-error' : undefined}
                value={newQuizName}
                onChange={(e) => {
                  setNewQuizName(e.target.value);
                  if (createError) setCreateError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    handleCancelCreate();
                  }
                }}
                placeholder="New quiz name..."
                disabled={creatingBusy}
                className={cn(
                  'h-8 text-xs',
                  newQuizError && 'border-rose-400 focus-visible:ring-rose-500',
                )}
              />
              {newQuizError && (
                <p id="sidebar-new-quiz-error" role="alert" className="text-[11px] text-rose-600">
                  {newQuizError}
                </p>
              )}
              <div className="flex items-center justify-between gap-1.5">
                <input
                  ref={importQuizFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleImportQuizJsonFile(e)}
                  className="hidden"
                  aria-label="Import quiz or workspace backup JSON file"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={creatingBusy}
                  onClick={() => importQuizFileInputRef.current?.click()}
                  className="h-7 text-xs"
                >
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  Import JSON
                </Button>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={creatingBusy}
                    onClick={handleCancelCreate}
                    className="h-7 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={!newQuizName.trim() || isDuplicateNewQuizName || creatingBusy}
                    className="h-7 text-xs"
                  >
                    {creatingBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Plus className="h-3 w-3" />
                    )}
                    Create
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        )}
            </div>
          )}

          {showManageView && (
            <div
              ref={inlineManagerRef}
              inert={sidebarView !== 'manage'}
              aria-label="Inline Quiz Manager"
              className={cn(
                'min-h-0 flex flex-col gap-3 px-1.5 h-full',
                isViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                sidebarView !== 'manage' && 'pointer-events-none',
              )}
            >
              {/* Top Card: Quiz Name + Rename (or Read-Only Pre-Built Title) */}
              <Card
                ref={renameCardRef}
                data-tour-id="quiz-manage-name-card"
                onClick={canRenameQuizCard ? handleStartRename : undefined}
                role={canRenameQuizCard ? 'button' : undefined}
                tabIndex={canRenameQuizCard ? 0 : undefined}
                onKeyDown={
                  canRenameQuizCard
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleStartRename();
                        }
                      }
                    : undefined
                }
                aria-label={canRenameQuizCard ? 'Rename quiz' : undefined}
                title={canRenameQuizCard ? 'Rename quiz' : undefined}
                className={cn(
                  'shrink-0 p-3',
                  canRenameQuizCard &&
                    'group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                )}
              >
                {renderedManagedPrebuilt ? (
                  <div className="flex h-8 items-center">
                    <div
                      title={renderedManagedPrebuilt.title}
                      className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-[var(--text-primary)]"
                    >
                      {renderedManagedPrebuilt.title}
                    </div>
                  </div>
                ) : !editingQuizName ? (
                  <div className="relative flex h-8 items-center justify-center">
                    <span
                      title={managedQuiz?.name ?? ''}
                      className={cn(
                        'min-w-0 flex-1 truncate text-center text-sm font-semibold text-[var(--text-primary)]',
                        managedQuiz && onRenameQuiz && 'px-8',
                      )}
                    >
                      {managedQuiz?.name ?? 'Quiz'}
                    </span>
                    {managedQuiz && onRenameQuiz && (
                      <span
                        aria-hidden="true"
                        className="absolute right-0 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleRenameSubmit} className="space-y-1.5">
                    <div className="flex items-center gap-1">
                      <Input
                        ref={renameInputRef}
                        aria-label="Edit quiz name"
                        aria-invalid={Boolean(activeRenameError)}
                        aria-describedby={activeRenameError ? 'inline-rename-quiz-error' : undefined}
                        value={renameDraft}
                        onChange={(e) => {
                          setRenameDraft(e.target.value);
                          if (renameError) setRenameError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCancelRename();
                          }
                        }}
                        disabled={renameBusy}
                        className={cn(
                          'h-8 min-w-0 flex-1 text-sm',
                          activeRenameError && 'border-rose-400 focus-visible:ring-rose-500',
                        )}
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="icon"
                        disabled={!renameDraft.trim() || isDuplicateRename || renameBusy}
                        aria-label="Save quiz name"
                        title="Save quiz name"
                        className="h-8 w-8 shrink-0"
                      >
                        {renameBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={renameBusy}
                        onClick={handleCancelRename}
                        aria-label="Cancel rename"
                        title="Cancel rename"
                        className="h-8 w-8 shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {activeRenameError && (
                      <p
                        id="inline-rename-quiz-error"
                        role="alert"
                        className="text-[11px] text-rose-600"
                      >
                        {activeRenameError}
                      </p>
                    )}
                  </form>
                )}
              </Card>

              {/* Middle Card Track: Quiz Questions (Left) <-> Export Options (Right) */}
              <div className="min-h-0 flex-1 -mx-1.5 overflow-x-hidden">
                <div
                  onTransitionEnd={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      e.propertyName === 'transform' &&
                      managePaneTransition?.slid
                    ) {
                      clearManagePaneTimers();
                      setManagePaneTransition(null);
                    }
                  }}
                  className={cn(
                    'flex h-full min-h-0 items-stretch',
                    managePaneTransition?.slid
                      ? 'transition-transform duration-300 ease-in-out'
                      : 'transition-none',
                    isManagePaneTransitioning ? 'w-[200%]' : 'w-full',
                    isManagePaneTransitioning && managePaneTrack === 'export'
                      ? '-translate-x-1/2'
                      : 'translate-x-0',
                  )}
                >
                  {showManageQuestionsCard && (
                    <div
                      inert={managePane !== 'questions'}
                      className={cn(
                        'flex h-full min-h-0 px-1.5',
                        isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                        managePane !== 'questions' && 'pointer-events-none',
                      )}
                    >
                      <Card
                        aria-label="Quiz Questions"
                        className="flex h-full min-h-0 w-full flex-col overflow-hidden"
                      >
                  <div
                    data-tour-id="quiz-manage-list-card"
                    className="relative z-20 shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-primary)]/30 px-2 py-1.5"
                    style={
                      manageScrollbarWidth > 0
                        ? { paddingRight: 8 + manageScrollbarWidth }
                        : undefined
                    }
                  >
                    {renderedManagedPrebuilt && isManagedPrebuiltAdaptive ? (
                      <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                        <span className="min-w-0 flex-1 truncate">Outline</span>
                        <span className="w-10 shrink-0 text-right">%</span>
                        <span className="w-12 shrink-0 text-right">Pull</span>
                      </div>
                    ) : (
                    <div className="flex items-center gap-1 px-[5px]">
                      <div className="flex w-7 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionSort('order')}
                          aria-pressed={questionSort?.key === 'order'}
                          title="Sort by question #"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'order'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>#</span>
                          {questionSort?.key === 'order' &&
                            (questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                      <div className="flex min-w-0 flex-1 items-center pl-0.5">
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionSort('topic')}
                          aria-pressed={questionSort?.key === 'topic'}
                          title="Sort by Category | Leaf Topic"
                          className={cn(
                            'inline-flex items-center gap-0.5 truncate text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'topic'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span className="truncate">Topic</span>
                          {questionSort?.key === 'topic' ? (
                            questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown
                              className="h-2.5 w-2.5 shrink-0 opacity-60"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </div>
                      <div className="flex w-11 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionSort('bloom')}
                          aria-pressed={questionSort?.key === 'bloom'}
                          title="Sort by Bloom level"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'bloom'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>Bloom</span>
                          {questionSort?.key === 'bloom' &&
                            (questionSort.direction === 'asc' ? (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                      <div className="flex w-9 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionSort('difficulty')}
                          aria-pressed={questionSort?.key === 'difficulty'}
                          title="Sort by Difficulty"
                          className={cn(
                            'inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                            questionSort?.key === 'difficulty'
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <span>Diff</span>
                          {questionSort?.key === 'difficulty' &&
                            (questionSort.direction === 'desc' ? (
                              <ArrowDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            ))}
                        </button>
                      </div>
                    </div>
                    )}
                  </div>

                  <OverflowBlurScrollArea
                    scrollRef={manageScrollRef}
                    fadeSurface="surface"
                    className="min-h-0 flex-1"
                    contentClassName="min-h-full flex flex-col"
                  >
                    {renderedManagedPrebuilt &&
                    isManagedPrebuiltAdaptive &&
                    renderedManagedPrebuilt.adaptiveConfig ? (
                      <div className="p-2 space-y-1">
                        {renderedManagedPrebuilt.adaptiveConfig.disciplineWeights.map((w) => {
                          const discName =
                            w.label ??
                            formatDisciplineName(
                              manifest?.disciplines?.[w.disciplineCode]?.disciplineName ??
                                w.disciplineCode,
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
                    ) : renderedManagedPrebuilt ? (
                      questionsLoading ? (
                        <div className="p-2.5 space-y-1.5">
                          <Skeleton className="h-9 w-full" />
                          <Skeleton className="h-9 w-full" />
                          <Skeleton className="h-9 w-full" />
                        </div>
                      ) : managedQuestions.length === 0 ? (
                        <div className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
                          No questions in this pre-built quiz.
                        </div>
                      ) : (
                        <div className="p-1.5 space-y-1">
                          {managedQuestions.map((question, idx) => {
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
                      )
                    ) : !managedQuiz ||
                    (managedQuiz.questionIds.length === 0 && !showStructuredOutline) ? (
                      <div className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
                        No questions in this quiz yet. Use <strong>+ Add to Quiz</strong> on any
                        question card to add items.
                      </div>
                    ) : questionsLoading && indexedManagedQuestions.length === 0 ? (
                      <div className="space-y-1.5 p-2.5">
                        <Skeleton className="h-9 w-full" />
                        <Skeleton className="h-9 w-full" />
                        <Skeleton className="h-9 w-full" />
                      </div>
                    ) : showStructuredOutline && normalizedManagedStructure ? (
                      <div
                        ref={outlineListRef}
                        className="relative flex flex-1 flex-col gap-1.5 px-2 py-4"
                      >
                        {(() => {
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
                            const slotLabel =
                              managedNumbering?.byQuestionId[q.id]?.label ??
                              String(flatIndex + 1);
                            const rowDropKey = `oq:${q.id}`;
                            const activeDrop =
                              outlineDropIndicator?.anchorKey === rowDropKey
                                ? outlineDropIndicator
                                : null;
                            const isTopLevelQuestion = sectionId === null && groupId === null;
                            const isSectionChildQuestion = sectionId !== null && groupId === null;
                            const qInsertKey = `oq:${q.id}`;
                            const isDraggedOutlineRow = draggedOutlineKey === rowDropKey;
                            const isActiveQuestion = activeQuizQuestionId === q.id;
                            const squishDirection: 'up' | 'down' | null =
                              outlineDropIndicator &&
                              (outlineDropIndicator.position === 'before' ||
                                outlineDropIndicator.position === 'after') &&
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
                                    rect.height > 0 && e.clientY >= rect.top + rect.height / 2
                                      ? 'below'
                                      : 'above';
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
                                          ? () =>
                                              void onAddQuizGroup(managedQuiz.id, sectionId, cIdx + 1)
                                          : undefined
                                      }
                                      hoverGroup={isTopLevelQuestion ? 'root' : 'sec'}
                                      hidden={isOutlineDragging || questionSort !== null}
                                      ariaLabel={`Insert ${isTopLevelQuestion ? 'section or group' : 'group'} after question #${slotLabel}`}
                                    />
                                  </>
                                )}
                                {activeDrop && (
                                  <DropIndicatorLine position={activeDrop.position} compact />
                                )}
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
                                    squishDirection === 'up' &&
                                      'origin-top scale-y-[0.88] motion-reduce:transform-none',
                                    squishDirection === 'down' &&
                                      'origin-bottom scale-y-[0.88] motion-reduce:transform-none',
                                  )}
                                >
                                  <div className="flex w-7 shrink-0 items-center justify-center text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
                                    {canDragStructured && (
                                      <GripVertical
                                        className={cn(
                                          'hidden h-3 w-3 shrink-0 opacity-60',
                                          isDraggedOutlineRow
                                            ? 'block'
                                            : !isOutlineDragging && 'group-hover:block',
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
                                    <span aria-hidden="true" className="shrink-0 text-[10px] text-[var(--text-secondary)]/50">
                                      |
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--text-primary)]">
                                      {leafLabel}
                                    </span>
                                  </div>
                                  <div className="flex w-11 shrink-0 items-center justify-center">
                                    <span title={bloomMeta.label} className="text-center text-[11px] font-medium text-[var(--text-primary)]">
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
                                        isOutlineDragging
                                          ? 'pointer-events-none'
                                          : 'group-hover:opacity-100',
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
                              outlineDropIndicator?.anchorKey === grpDropKey
                                ? outlineDropIndicator
                                : null;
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
                                    rect.height > 0 && e.clientY >= rect.top + rect.height / 2
                                      ? 'below'
                                      : 'above';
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
                                        label: group.title || 'Random Group',
                                      },
                                    );
                                  }}
                                  style={nestedIndent > 0 ? { marginLeft: nestedIndent * 10 } : undefined}
                                  className={cn(
                                    'relative flex items-center gap-1 rounded-md border px-1.5 py-1.5 text-[11px] transition-colors',
                                    activeQuizGroupId === group.id
                                      ? 'border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-2xs ring-1 ring-indigo-500/25'
                                      : 'border-[var(--border-color)] border-l-[3px] border-l-indigo-400/75 dark:border-l-indigo-400/70 bg-[var(--bg-surface)] hover:bg-[var(--bg-primary)]/70',
                                    canDragStructured &&
                                      (isOutlineDragging ? 'cursor-grabbing' : 'cursor-grab'),
                                    draggedOutlineKey === grpDropKey && 'opacity-40 border-dashed',
                                    activeDrop?.position === 'inside' &&
                                      'bg-indigo-100/75 dark:bg-indigo-900/50',
                                  )}
                                >
                                  {(activeDrop?.position === 'before' ||
                                    activeDrop?.position === 'after') && (
                                    <DropIndicatorLine position={activeDrop.position} compact />
                                  )}
                                  {group.questionIds.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleOutlineCollapsed(group.id)}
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
                                  <div
                                    style={
                                      nestedIndent >= 0
                                        ? { marginLeft: (nestedIndent + 1) * 10 }
                                        : undefined
                                    }
                                  >
                                    <DropIndicatorLine position="inside" compact />
                                  </div>
                                )}
                                {!isCollapsed &&
                                  group.questionIds.map((qid, gIdx) => {
                                    const q = managedQuestionsById.get(qid);
                                    return q
                                      ? renderOutlineQuestionRow(
                                          q,
                                          sectionId,
                                          group.id,
                                          gIdx,
                                          nestedIndent + 1,
                                        )
                                      : null;
                                  })}
                              </div>
                            );
                          };

                          const renderOutlineSection = (
                            section: QuizSectionNode,
                            rootIdx: number,
                          ) => {
                            const isCollapsed = collapsedOutlineIds.has(section.id);
                            const secDropKey = `os:${section.id}`;
                            const activeDrop =
                              outlineDropIndicator?.anchorKey === secDropKey
                                ? outlineDropIndicator
                                : null;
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
                                    onAddQuizSection
                                      ? () => void onAddQuizSection(managedQuiz.id, rootIdx)
                                      : undefined
                                  }
                                  onInsertGroup={
                                    onAddQuizGroup
                                      ? () => void onAddQuizGroup(managedQuiz.id, null, rootIdx)
                                      : undefined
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
                                    onAddQuizSection
                                      ? () => void onAddQuizSection(managedQuiz.id, rootIdx + 1)
                                      : undefined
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
                                        rect.height > 0 && e.clientY >= rect.top + rect.height / 2
                                          ? 'below'
                                          : 'above';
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
                                      canDragStructured &&
                                        (isOutlineDragging ? 'cursor-grabbing' : 'cursor-grab'),
                                      draggedOutlineKey === secDropKey && 'opacity-40 border-dashed',
                                      activeDrop?.position === 'inside' &&
                                        'bg-indigo-50/75 dark:bg-indigo-950/40',
                                    )}
                                  >
                                    {(activeDrop?.position === 'before' ||
                                      activeDrop?.position === 'after') && (
                                      <DropIndicatorLine position={activeDrop.position} compact />
                                    )}
                                  <button
                                    type="button"
                                    onClick={() => toggleOutlineCollapsed(section.id)}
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
                                    return q
                                      ? renderOutlineQuestionRow(q, section.id, null, cIdx, 1)
                                      : null;
                                  })}
                              </div>
                            );
                          };

                          return normalizedManagedStructure.items.map((item, rootIdx) => {
                            if (item.type === 'section') {
                              return renderOutlineSection(item, rootIdx);
                            }
                            if (item.type === 'group') {
                              return renderOutlineGroup(item, null, rootIdx, 0);
                            }
                            const q = managedQuestionsById.get(item.questionId);
                            return q
                              ? renderOutlineQuestionRow(q, null, null, rootIdx, 0)
                              : null;
                          });
                        })()}
                      </div>
                    ) : (
                      <div
                        ref={flatListRef}
                        className="relative flex-1 px-2 py-4 space-y-1.5"
                      >
                        {indexedManagedQuestions.map(
                          ({ question, originalIndex, categoryCode, leafLabel }) => {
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
                                    rect.height > 0 && e.clientY >= rect.top + rect.height / 2
                                      ? 'below'
                                      : 'above';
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
                                      ? () =>
                                          void onAddQuizGroup(managedQuiz.id, null, originalIndex)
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
                                      ? () =>
                                          void onAddQuizSection(managedQuiz.id, originalIndex + 1)
                                      : undefined
                                  }
                                  onInsertGroup={
                                    onAddQuizGroup
                                      ? () =>
                                          void onAddQuizGroup(
                                            managedQuiz.id,
                                            null,
                                            originalIndex + 1,
                                          )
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
                                    squishDirection === 'up' &&
                                      'origin-top scale-y-[0.88] motion-reduce:transform-none',
                                    squishDirection === 'down' &&
                                      'origin-bottom scale-y-[0.88] motion-reduce:transform-none',
                                  )}
                                >
                                  {/* # Column */}
                                  <div className="flex w-7 shrink-0 items-center justify-center gap-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                                    {canDragList && (
                                      <GripVertical
                                        className={cn(
                                          'hidden h-3 w-3 shrink-0 opacity-60',
                                          isDraggedRow
                                            ? 'block'
                                            : !isDraggingAny && 'group-hover:block',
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

                                  {/* Category | Leaf Topic Column */}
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

                                  {/* Bloom Column */}
                                  <div className="flex w-11 shrink-0 items-center justify-center">
                                    <span
                                      title={bloomMeta.label}
                                      className="text-center text-[11px] font-medium text-[var(--text-primary)]"
                                    >
                                      {bloomMeta.short}
                                    </span>
                                  </div>

                                  {/* Diff Column */}
                                  <div className="w-9 shrink-0 pr-1 text-right text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                                    {question.difficulty}
                                  </div>

                                  {/* Hover-Reveal Remove Action (overlays Diff cell without shifting layout) */}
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
                                        isDraggingAny
                                          ? 'pointer-events-none'
                                          : 'group-hover:opacity-100',
                                      )}
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          },
                        )}
                      </div>
                    )}
                  </OverflowBlurScrollArea>
                  {managedQuiz && (onAddQuizSection || onAddQuizGroup) && (
                    <div
                      className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-2"
                      aria-label="Add quiz section or group"
                    >
                      {onAddQuizSection && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-tour-id="quiz-manage-add-section"
                          onClick={() => void onAddQuizSection(managedQuiz.id)}
                          className="w-full text-xs"
                        >
                          <FolderPlus className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>+ Section</span>
                        </Button>
                      )}
                      {onAddQuizGroup && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-tour-id="quiz-manage-add-group"
                          onClick={() => void onAddQuizGroup(managedQuiz.id, null)}
                          className="w-full text-xs"
                        >
                          <Layers className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>+ Group</span>
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
                    </div>
                  )}

                  {showManageExportCard && (
                    <div
                      inert={managePane !== 'export'}
                      className={cn(
                        'flex h-full min-h-0 px-1.5',
                        isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                        managePane !== 'export' && 'pointer-events-none',
                      )}
                    >
                      <QuizSidebarExportPanel
                        quiz={
                          renderedManagedPrebuilt
                            ? isManagedPrebuiltAdaptive
                              ? adaptiveExportQuiz
                              : {
                                  id: renderedManagedPrebuilt.id,
                                  name: renderedManagedPrebuilt.title,
                                  description: renderedManagedPrebuilt.description,
                                  questionIds: renderedManagedPrebuilt.questionIds,
                                  customPoints: renderedManagedPrebuilt.customPoints ?? {},
                                  ...(renderedManagedPrebuilt.structure &&
                                  typeof renderedManagedPrebuilt.structure === 'object' &&
                                  Array.isArray((renderedManagedPrebuilt.structure as QuizStructure).items)
                                    ? { structure: renderedManagedPrebuilt.structure as QuizStructure }
                                    : {}),
                                  tags: renderedManagedPrebuilt.tags,
                                  createdAt: new Date().toISOString(),
                                  updatedAt: new Date().toISOString(),
                                }
                            : managedQuiz
                        }
                        questions={managedQuestions}
                        manifest={manifest}
                        activeGroupId={activeQuizGroupId}
                        loading={questionsLoading}
                        githubSession={githubSession}
                        githubAuthBusy={githubAuthBusy}
                        backupStatus={backupStatus}
                        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
                        onCloneToMyQuizzes={
                          renderedManagedPrebuilt && onClonePrebuilt
                            ? () =>
                                onClonePrebuilt(
                                  renderedManagedPrebuilt,
                                  isManagedPrebuiltAdaptive ? adaptiveTargetCount : undefined,
                                )
                            : managedQuiz && onCloneQuiz
                              ? () => onCloneQuiz(managedQuiz)
                              : undefined
                        }
                        onBack={() => handleManagePaneChange('questions')}
                        onNotice={onNotice}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Card Track: Return/Preview/Export (Left) <-> Outline Return (Right) */}
              <div className="shrink-0 -mx-1.5 overflow-x-hidden">
                <div
                  className={cn(
                    'flex items-stretch',
                    managePaneTransition?.slid
                      ? 'transition-transform duration-300 ease-in-out'
                      : 'transition-none',
                    isManagePaneTransitioning ? 'w-[200%]' : 'w-full',
                    isManagePaneTransitioning && managePaneTrack === 'export'
                      ? '-translate-x-1/2'
                      : 'translate-x-0',
                  )}
                >
                  {showManageQuestionsCard && (
                    <div
                      inert={managePane !== 'questions'}
                      className={cn(
                        'flex px-1.5',
                        isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                        managePane !== 'questions' && 'pointer-events-none',
                      )}
                    >
                      <div
                        className={cn(
                          'grid w-full',
                          showReturnButton ? 'grid-cols-3 gap-2' : 'grid-cols-2 gap-3',
                        )}
                      >
                        {showReturnButton && (
                          <button
                            type="button"
                            onMouseEnter={() => setReturnHovered(true)}
                            onMouseLeave={() => setReturnHovered(false)}
                            onClick={handleReturnToList}
                            className="inline-flex min-h-[58px] w-full items-center justify-center gap-1 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card"
                          >
                            <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
                              <ReturnChevronsIcon
                                hovered={returnHovered}
                                active={sidebarView === 'manage' && managePane === 'questions'}
                                onRacingChange={setReturnRacing}
                                className="h-3.5 w-3.5 shrink-0"
                              />
                            </span>
                            <span className="relative inline-flex items-center">
                              Return
                              <ReturnFinishLine visible={returnRacing} />
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-tour-id="quiz-manage-preview"
                          disabled={isPreviewDisabled}
                          onMouseEnter={() => setPreviewHovered(true)}
                          onMouseLeave={() => setPreviewHovered(false)}
                          onClick={() => void handlePreviewClick()}
                          className={cn(
                            'inline-flex min-h-[58px] w-full items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)]',
                            showReturnButton ? 'gap-1 px-2 text-xs' : 'gap-1.5 px-3 text-sm',
                          )}
                        >
                          Preview
                          {previewBusy ? (
                            <Loader2
                              className={cn(
                                'shrink-0 animate-spin',
                                showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                              )}
                              aria-hidden="true"
                            />
                          ) : (
                            <PreviewEyeIcon
                              hovered={previewHovered}
                              disabled={isPreviewDisabled}
                              active={sidebarView === 'manage' && managePane === 'questions'}
                              className={cn(
                                'shrink-0',
                                showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                              )}
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          data-tour-id="quiz-manage-share"
                          aria-pressed={managePane === 'export'}
                          disabled={isShareDisabled}
                          onMouseEnter={() => setShareHovered(true)}
                          onMouseLeave={() => setShareHovered(false)}
                          onClick={() =>
                            handleManagePaneChange(managePane === 'export' ? 'questions' : 'export')
                          }
                          className={cn(
                            'inline-flex min-h-[58px] w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)]',
                            showReturnButton ? 'gap-1 px-2 text-xs' : 'gap-1.5 px-3 text-sm',
                            managePane === 'export' &&
                              'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
                          )}
                        >
                          Share
                          <ShareRocketIcon
                            hovered={shareHovered}
                            disabled={isShareDisabled}
                            active={sidebarView === 'manage' && managePane === 'questions'}
                            className={cn(
                              'shrink-0',
                              showReturnButton ? 'h-3.5 w-3.5' : 'h-4 w-4',
                            )}
                          />
                        </button>
                      </div>
                    </div>
                  )}

                  {showManageExportCard && (
                    <div
                      inert={managePane !== 'export'}
                      className={cn(
                        'flex px-1.5',
                        isManagePaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                        managePane !== 'export' && 'pointer-events-none',
                      )}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => setOutlineHovered(true)}
                        onMouseLeave={() => setOutlineHovered(false)}
                        onClick={() => handleManagePaneChange('questions')}
                        className="inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card"
                      >
                        <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
                          <ReturnChevronsIcon
                            hovered={outlineHovered}
                            active={sidebarView === 'manage' && managePane === 'export'}
                            onRacingChange={setOutlineRacing}
                            className="h-4 w-4 shrink-0"
                          />
                        </span>
                        <span className="relative inline-flex items-center">
                          Outline
                          <ReturnFinishLine visible={outlineRacing} />
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {timeSortMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ top: timeSortMenuPos.top, left: timeSortMenuPos.left }}
            onMouseEnter={handleTimeSortMouseEnter}
            onMouseLeave={handleTimeSortMouseLeave}
            className="fixed z-50 pt-1"
          >
            <div
              ref={timeSortMenuRef}
              id={timeSortMenuId}
              role="menu"
              aria-label="Sort quizzes by date"
              onKeyDown={handleTimeSortMenuKeyDown}
              className="min-w-[152px] rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-lg"
            >
              {(
                [
                  { value: 'updated', label: 'Updated (newest)' },
                  { value: 'created', label: 'Created (newest)' },
                ] as const
              ).map((option) => {
                const selected = quizSort === null && timeSortMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => handleSelectTimeSort(option.value)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                      selected
                        ? 'bg-[var(--cream-surface)] text-[var(--cream-text)] font-medium'
                        : 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                    )}
                  >
                    <span>{option.label}</span>
                    {selected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}

      <SidebarDragPreviewPortal store={dragPreviewStore} />

      {quizToDelete &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-quiz-dialog-title"
          >
            <div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
              onClick={() => {
                if (!deletingQuiz) setQuizToDelete(null);
              }}
              aria-hidden="true"
            />
            <div className="relative z-10 w-full max-w-sm rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3
                    id="delete-quiz-dialog-title"
                    className="text-sm font-semibold text-[var(--text-primary)]"
                  >
                    Delete Quiz?
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Are you sure you want to delete{' '}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {quizToDelete.name}
                    </span>
                    ?
                    {(() => {
                      const delCount =
                        quizCountMetaById.get(quizToDelete.id)?.counts.deliveredCount ??
                        getQuizDeliveredAndPoolCounts(quizToDelete, manifest).deliveredCount;
                      return delCount > 0 ? (
                        <>
                          {' '}
                          It currently contains {delCount}{' '}
                          {delCount === 1 ? 'question' : 'questions'}.
                          Questions will remain in the question bank.
                        </>
                      ) : null;
                    })()}{' '}
                    This action cannot be undone.
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={deletingQuiz}
                  onClick={() => setQuizToDelete(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={deletingQuiz}
                  onClick={() => void handleConfirmDeleteQuiz()}
                  className="bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500"
                >
                  {deletingQuiz ? 'Deleting...' : 'Delete Quiz'}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

import type { QuestionCardProps } from '@/components/QuestionCard';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import type { QuizWorkspaceRecord, RemixedQuestionRecord } from '@/lib/db';
import type { QuizContainerRef } from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface QuizQuestionsPanelProps {
  quiz: QuizWorkspaceRecord | null;
  questions: QuestionRecord[];
  loading: boolean;
  activeTopicFilter: QuizTopicFilter | null;
  onClearTopicFilter: () => void;
  onReturnToBank: () => void;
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

export const JUMP_HIGHLIGHT_STEPS = [
  { holdMs: 1000, fadeMs: 800 },
  { holdMs: 700, fadeMs: 650 },
  { holdMs: 450, fadeMs: 550 },
] as const;

export interface JumpHighlightState {
  questionId: string;
  phase: 'active' | 'fading';
  fadeMs: number;
}

export type DragPayload =
  | {
      kind: 'question';
      questionId: string;
      sectionId: string | null;
      groupId: string | null;
      index: number;
    }
  | { kind: 'group'; groupId: string; sectionId: string | null; index: number }
  | { kind: 'section'; sectionId: string; index: number };

export type HoveredInsertTarget = { key: string; position: 'above' | 'below' } | null;

export interface HoveredInsertStore {
  getForKey: (key: string) => 'above' | 'below' | null;
  set: (next: HoveredInsertTarget) => void;
  clearKey: (key: string) => void;
  subscribe: (key: string, listener: () => void) => () => void;
}

export interface FocusedQuestionStore {
  get: () => string | null;
  subscribe: (listener: () => void) => () => void;
  notify: () => void;
}

export interface PanelDropIndicatorState {
  anchorKey: string;
  position: 'before' | 'after' | 'inside';
  sectionId: string | null;
  groupId: string | null;
  slotIndex?: number;
}

export interface PanelDropIndicatorStore {
  get: () => PanelDropIndicatorState | null;
  getForKey: (anchorKey: string) => 'before' | 'after' | 'inside' | null;
  set: (next: PanelDropIndicatorState | null) => void;
  subscribe: (anchorKey: string, listener: () => void) => () => void;
}

export interface PanelDragPreviewState {
  left: number;
  top: number;
  width: number;
  label: string;
  outOfBounds?: boolean;
}

export interface PanelDragPreviewStore {
  get: () => PanelDragPreviewState | null;
  set: (next: PanelDragPreviewState | null) => void;
  updateTop: (top: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export interface PanelTargetEntry {
  el: HTMLElement;
  kind: 'question' | 'group' | 'section';
  anchorKey: string;
  sectionId: string | null;
  groupId: string | null;
  index: number;
  isCollapsed?: boolean;
  isPoolBacked?: boolean;
}

export interface CachedPanelTarget {
  entry: PanelTargetEntry;
  top: number;
  bottom: number;
  height: number;
}

export interface PanelDragSnapshot {
  startScrollTop: number;
  listRectUsesRoot: boolean;
  listRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  } | null;
  rootRect: { bottom: number; height: number } | null;
  targets: CachedPanelTarget[];
  byKey: Map<string, CachedPanelTarget>;
}

export interface ManagedQuestionContainerInfo {
  sectionId: string | null;
  groupId: string | null;
  containerIndex: number;
  containerTotal: number;
  flatIndex: number;
  flatTotal: number;
}

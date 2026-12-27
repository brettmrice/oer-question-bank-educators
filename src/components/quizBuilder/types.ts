import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type { GitHubSession } from '@/lib/githubAuth';
import type { BackupStatus } from '@/lib/quizStore';
import type { QuizContainerRef } from '@/lib/quizStructure';
import type {
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export type QuizSidebarMode = 'myQuizzes' | 'prebuilts';
export type QuizSidebarView = 'list' | 'manage';
export type ManagePane = 'questions' | 'export';

export type QuizSortKey = 'name' | 'questionCount';
export type QuizSortDirection = 'asc' | 'desc';
export type QuizSortState = { key: QuizSortKey; direction: QuizSortDirection } | null;
export type QuizTimeSortMode = 'updated' | 'created';

export type QuestionSortKey = 'order' | 'topic' | 'bloom' | 'difficulty';
export type QuestionSortState = { key: QuestionSortKey; direction: QuizSortDirection } | null;

export type ActiveRowEntry = {
  el: HTMLElement;
  variant: 'prebuilt' | 'editable';
  isDragged: boolean;
};

export type OutlineDragPayload =
  | {
      kind: 'question';
      questionId: string;
      sectionId: string | null;
      groupId: string | null;
      index: number;
    }
  | { kind: 'group'; groupId: string; sectionId: string | null; index: number }
  | { kind: 'section'; sectionId: string; index: number };

export interface OutlineDropTarget {
  anchorKey: string;
  position: 'before' | 'after' | 'inside';
  sectionId: string | null;
  groupId: string | null;
  slotIndex?: number;
}

export interface OutlineTargetEntry {
  el: HTMLElement;
  kind: 'question' | 'group' | 'section';
  anchorKey: string;
  sectionId: string | null;
  groupId: string | null;
  index: number;
  isCollapsed?: boolean;
}

export function splitPrebuiltTitle(title: string): { acronym: string; name: string } | null {
  const sepIndex = title.indexOf(' | ');
  if (sepIndex <= 0) return null;
  const acronym = title.slice(0, sepIndex);
  const name = title.slice(sepIndex + 3);
  if (!name || acronym.length > 8 || /\s/.test(acronym)) {
    return null;
  }
  return { acronym, name };
}

export function setRowActiveDomState(entry: ActiveRowEntry | undefined, active: boolean) {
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

export function getCategoryCode(q: QuestionRecord): string {
  const code = q.disciplineCode.trim().toUpperCase();
  if (code === 'UABF') {
    const topicUpper = q.topicCode.trim().toUpperCase();
    const pathLower = q.ascpPath.toLowerCase();
    if (topicUpper.startsWith('BF') || pathLower.includes('body fluid')) return 'BF';
    if (topicUpper.startsWith('UA') || pathLower.includes('urinalysis')) return 'UA';
  }
  return code || '—';
}

export function isNoOpDropSlot(fromIndex: number | null, slot: number | null): boolean {
  return fromIndex === null || slot === null || slot === fromIndex || slot === fromIndex + 1;
}

export function dropSlotToTargetIndex(fromIndex: number, slot: number): number {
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

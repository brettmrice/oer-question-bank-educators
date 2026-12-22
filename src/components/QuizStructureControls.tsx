import React, { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  FolderInput,
  FolderPlus,
  GitBranch,
  Layers,
  Plus,
  Trash2,
  Ungroup,
  X,
} from 'lucide-react';
import { CardMenuContext, type CardMenuCloseReason } from '@/components/ui/cardMenuContext';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Skeleton } from '@/components/ui/primitives';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import type { QuizGroupNode, QuizSectionNode } from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

interface PopoverPos {
  top: number;
  left: number;
}

function useAnchoredPopover(
  open: boolean,
  onClose: (reason: 'outside' | 'escape') => void,
) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<PopoverPos>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const menuW = 240;
      const left = Math.max(8, Math.min(rect.right - menuW, vw - menuW - 8));
      const top = Math.min(vh - 260, rect.bottom + 4);
      setPos({ top: Math.max(8, top), left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      onCloseRef.current('outside');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current('escape');
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return { triggerRef, menuRef, pos };
}

export interface QuizMoveTargetMenuProps {
  kind: 'question' | 'group';
  sections: QuizSectionNode[];
  groups?: Array<{ group: QuizGroupNode; sectionId: string | null; sectionTitle: string | null }>;
  currentSectionId: string | null;
  currentGroupId?: string | null;
  onMoveToTarget: (target: { sectionId: string | null; groupId?: string | null; index?: number }) => void;
  onMoveToTop?: () => void;
  onMoveToBottom?: () => void;
  isAtQuizTop?: boolean;
  isAtQuizBottom?: boolean;
  onWrapInNewGroup?: () => void;
  ariaLabel?: string;
  onOpenChange?: (open: boolean, reason?: CardMenuCloseReason) => void;
}

export function QuizMoveTargetMenu({
  kind,
  sections,
  groups = [],
  currentSectionId,
  currentGroupId = null,
  onMoveToTarget,
  onMoveToTop,
  onMoveToBottom,
  isAtQuizTop = false,
  isAtQuizBottom = false,
  onWrapInNewGroup,
  ariaLabel,
  onOpenChange,
}: QuizMoveTargetMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const notifyCardMenu = useContext(CardMenuContext);
  const notifyCardMenuRef = useRef(notifyCardMenu);
  notifyCardMenuRef.current = notifyCardMenu;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const isOpenRef = useRef(false);

  const setMenuOpen = (nextOpen: boolean, reason?: CardMenuCloseReason) => {
    isOpenRef.current = nextOpen;
    setOpen(nextOpen);
    onOpenChangeRef.current?.(nextOpen, reason);
    notifyCardMenuRef.current?.(menuId, nextOpen, reason);
  };

  useEffect(() => {
    return () => {
      if (isOpenRef.current) {
        isOpenRef.current = false;
        notifyCardMenuRef.current?.(menuId, false);
      }
    };
  }, [menuId]);

  const { triggerRef, menuRef, pos } = useAnchoredPopover(open, (reason) => {
    setMenuOpen(false, reason);
  });

  const hasPositionMoves = Boolean(onMoveToTop || onMoveToBottom);
  const canMoveToTopOrBottom = Boolean(
    (onMoveToTop && !isAtQuizTop) || (onMoveToBottom && !isAtQuizBottom),
  );

  const hasTargets =
    canMoveToTopOrBottom ||
    sections.length > 0 ||
    (kind === 'question' && (groups.length > 0 || Boolean(onWrapInNewGroup))) ||
    currentSectionId !== null ||
    currentGroupId !== null;

  if (!hasTargets) {
    return <></>;
  }

  return (
    <div data-no-card-toggle="true" className="inline-flex">
      <span ref={triggerRef} className="inline-flex">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={ariaLabel ?? (kind === 'group' ? 'Move group' : 'Move question')}
          title={kind === 'group' ? 'Move group…' : 'Move question…'}
          onClick={(e) => {
            e.stopPropagation();
            if (open) {
              setMenuOpen(false, 'trigger');
            } else {
              setMenuOpen(true);
            }
          }}
          className="h-7 gap-1 px-2 text-xs"
        >
          <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Move</span>
        </Button>
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-no-card-toggle="true"
            style={{ top: pos.top, left: pos.left }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-60 max-h-72 overflow-y-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-xl space-y-0.5"
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {kind === 'group' ? 'Move Group To' : 'Move Question To'}
            </div>

            {hasPositionMoves ? (
              <>
                {onMoveToTop && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={Boolean(isAtQuizTop)}
                    onClick={() => {
                      setMenuOpen(false, 'select');
                      onMoveToTop();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowUpToLine className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span>Top of Quiz</span>
                    </span>
                    {isAtQuizTop && (
                      <span className="shrink-0 text-[10px] text-[var(--text-secondary)]">
                        Current
                      </span>
                    )}
                  </button>
                )}
                {onMoveToBottom && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={Boolean(isAtQuizBottom)}
                    onClick={() => {
                      setMenuOpen(false, 'select');
                      onMoveToBottom();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowDownToLine className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span>Bottom of Quiz</span>
                    </span>
                    {isAtQuizBottom && (
                      <span className="shrink-0 text-[10px] text-[var(--text-secondary)]">
                        Current
                      </span>
                    )}
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                role="menuitem"
                disabled={currentSectionId === null && currentGroupId === null}
                onClick={() => {
                  setMenuOpen(false, 'select');
                  onMoveToTarget({ sectionId: null, groupId: null });
                }}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
              >
                <span>Top-Level (Unsectioned)</span>
                {currentSectionId === null && currentGroupId === null && (
                  <span className="text-[10px] text-[var(--text-secondary)]">Current</span>
                )}
              </button>
            )}

            {sections.length > 0 && (
              <>
                <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Sections
                </div>
                {sections.map((sec) => {
                  const isCurrent = currentSectionId === sec.id && currentGroupId === null;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      role="menuitem"
                      disabled={isCurrent}
                      onClick={() => {
                        setMenuOpen(false, 'select');
                        onMoveToTarget({ sectionId: sec.id, groupId: null });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
                    >
                      <span className="truncate">{sec.title}</span>
                      {isCurrent && (
                        <span className="shrink-0 text-[10px] text-[var(--text-secondary)]">
                          Current
                        </span>
                      )}
                    </button>
                  );
                })}
              </>
            )}

            {kind === 'question' && groups.length > 0 && (
              <>
                <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Question Groups
                </div>
                {groups.map(({ group, sectionId, sectionTitle }) => {
                  const isCurrent = currentGroupId === group.id;
                  const label = group.title || `Group (${group.questionIds.length} Qs)`;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      role="menuitem"
                      disabled={isCurrent}
                      onClick={() => {
                        setMenuOpen(false, 'select');
                        onMoveToTarget({ sectionId, groupId: group.id });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                          <Layers className="h-3 w-3" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 truncate">
                          {sectionTitle ? `${sectionTitle} › ${label}` : label}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                        {group.pickCount}/{group.questionIds.length}
                      </span>
                    </button>
                  );
                })}
              </>
            )}

            {kind === 'question' && onWrapInNewGroup && currentGroupId === null && (
              <div className="border-t border-[var(--border-color)] mt-1 pt-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false, 'select');
                    onWrapInNewGroup();
                  }}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Wrap in New Group</span>
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

export interface ContainerDeleteMenuProps {
  kind: 'section' | 'group';
  itemCount: number;
  onDeleteKeepItems: () => void;
  onDeleteWithItems?: () => void;
}

export function ContainerDeleteMenu({
  kind,
  itemCount,
  onDeleteKeepItems,
  onDeleteWithItems,
}: ContainerDeleteMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const { triggerRef, menuRef, pos } = useAnchoredPopover(open, () => setOpen(false));

  const primaryLabel =
    kind === 'group'
      ? itemCount > 0
        ? 'Ungroup (keep questions)'
        : 'Delete empty group'
      : itemCount > 0
        ? 'Remove section (keep items)'
        : 'Delete empty section';

  if (itemCount === 0 || !onDeleteWithItems) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={primaryLabel}
        title={primaryLabel}
        onClick={(e) => {
          e.stopPropagation();
          onDeleteKeepItems();
        }}
        className="h-7 w-7 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    );
  }

  return (
    <div data-no-card-toggle="true" className="inline-flex items-center">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={primaryLabel}
        title={primaryLabel}
        onClick={(e) => {
          e.stopPropagation();
          onDeleteKeepItems();
        }}
        className="h-7 gap-1 rounded-r-none border-r-0 px-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        {kind === 'group' ? (
          <Ungroup className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{kind === 'group' ? 'Ungroup' : 'Unwrap'}</span>
      </Button>
      <span ref={triggerRef} className="inline-flex">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`More ${kind} delete options`}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          className="h-7 w-6 rounded-l-none px-0 text-[var(--text-secondary)]"
        >
          <ChevronDown className="h-3 w-3" aria-hidden="true" />
        </Button>
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-no-card-toggle="true"
            style={{ top: pos.top, left: pos.left }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-60 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-xl space-y-0.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDeleteKeepItems();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
            >
              <Ungroup className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{primaryLabel}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDeleteWithItems();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Delete {kind} &amp; remove {itemCount} question{itemCount === 1 ? '' : 's'}
              </span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}

export interface GroupSimilarVariantsPickerProps {
  manifest: ManifestData | null;
  groupId: string;
  groupQuestions: QuestionRecord[];
  quizQuestionIds: string[];
  open: boolean;
  onClose: () => void;
  onAddVariantsToGroup: (groupId: string, variantIds: string[]) => void | Promise<void>;
}

export function GroupSimilarVariantsPicker({
  manifest,
  groupId,
  groupQuestions,
  quizQuestionIds,
  open,
  onClose,
  onAddVariantsToGroup,
}: GroupSimilarVariantsPickerProps): React.ReactElement | null {
  const [candidates, setCandidates] = useState<QuestionRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const groupIdSet = useMemo(
    () => new Set(groupQuestions.map((q) => q.id)),
    [groupQuestions],
  );
  const quizIdSet = useMemo(() => new Set(quizQuestionIds), [quizQuestionIds]);

  const candidateIds = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const q of groupQuestions) {
      for (const simId of q.similarIds) {
        if (!groupIdSet.has(simId) && !seen.has(simId)) {
          seen.add(simId);
          out.push(simId);
        }
      }
    }
    return out;
  }, [groupQuestions, groupIdSet]);

  const candidateKey = candidateIds.join('|');

  useEffect(() => {
    if (!open) return;
    if (!manifest || candidateIds.length === 0) {
      setCandidates([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchQuestionsByIds(manifest, candidateIds)
      .then((res) => {
        if (!cancelled) {
          const byId = new Map(res.map((q) => [q.id, q]));
          setCandidates(
            candidateIds
              .map((id) => byId.get(id))
              .filter((q): q is QuestionRecord => Boolean(q)),
          );
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCandidates([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, manifest, candidateKey]);

  if (!open) return null;

  return (
    <div
      data-no-card-toggle="true"
      className="rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 p-3 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <GitBranch className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          Similar Variants from Question Bank
        </span>
        <div className="flex items-center gap-1.5">
          {candidates.length > 1 && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void onAddVariantsToGroup(groupId, candidates.map((c) => c.id))}
              className="h-6 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add All ({candidates.length})
            </Button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close similar variants picker"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-1.5">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : candidates.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">
          {candidateIds.length === 0
            ? 'No additional sibling variants found for the questions currently in this group.'
            : !manifest
              ? 'Question bank manifest unavailable.'
              : 'Could not load sibling variants.'}
        </p>
      ) : (
        <div className="space-y-1.5 max-h-56 overflow-y-auto">
          {candidates.map((cand) => {
            const elsewhereInQuiz = quizIdSet.has(cand.id);
            return (
              <div
                key={cand.id}
                className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {cand.displayId}
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {cand.bloomLevel} • Diff {cand.difficulty}
                    </span>
                    {elsewhereInQuiz && (
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        In quiz (will move)
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">
                    <FormattedText text={cand.questionText} />
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void onAddVariantsToGroup(groupId, [cand.id])}
                  className="h-7 shrink-0 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  {elsewhereInQuiz ? 'Move to Pool' : 'Add'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface DropIndicatorLineProps {
  position: 'before' | 'after' | 'inside';
  compact?: boolean;
  className?: string;
}

export function DropIndicatorLine({
  position,
  compact = false,
  className,
}: DropIndicatorLineProps): React.ReactElement {
  const positionClass =
    position === 'inside'
      ? 'pointer-events-none flex w-full items-center py-1'
      : compact
        ? position === 'before'
          ? 'pointer-events-none absolute -inset-x-[1px] -top-[3px] z-20 flex h-0 items-center'
          : 'pointer-events-none absolute -inset-x-[1px] -bottom-[3px] z-20 flex h-0 items-center'
        : position === 'before'
          ? 'pointer-events-none absolute inset-x-0 -top-2 z-20 flex h-0 items-center'
          : 'pointer-events-none absolute inset-x-0 -bottom-2 z-20 flex h-0 items-center';

  return (
    <div
      aria-hidden="true"
      data-drop-indicator={position}
      className={cn('origin-left animate-drop-indicator-in', positionClass, className)}
    >
      <span className="h-2 w-2 -ml-0.5 shrink-0 rounded-full bg-indigo-500 dark:bg-indigo-400" />
      <span className="h-0.5 flex-1 -ml-0.5 rounded-r-full bg-indigo-500 dark:bg-indigo-400" />
    </div>
  );
}

export interface QuizInsertLineProps {
  allowSection?: boolean;
  allowGroup?: boolean;
  onInsertSection?: () => void;
  onInsertGroup?: () => void;
  compact?: boolean;
  hidden?: boolean;
  hoverGroup?: 'root' | 'sec';
  position?: 'above' | 'below';
  visible?: boolean;
  ariaLabel?: string;
}

export function QuizInsertLine({
  allowSection = false,
  allowGroup = false,
  onInsertSection,
  onInsertGroup,
  compact = false,
  hidden = false,
  hoverGroup = 'root',
  position = 'above',
  visible,
  ariaLabel = 'Insert section or group here',
}: QuizInsertLineProps): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && containerRef.current.contains(e.target as Node)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const canSection = allowSection && Boolean(onInsertSection);
  const canGroup = allowGroup && Boolean(onInsertGroup);

  if (hidden || (!canSection && !canGroup)) {
    return null;
  }

  const hoverVisibilityClass =
    hoverGroup === 'sec'
      ? 'group-hover/insert-sec:opacity-100 group-hover/insert-sec:pointer-events-auto'
      : 'group-hover/insert-root:opacity-100 group-hover/insert-root:pointer-events-auto';

  const positionClass = compact
    ? position === 'below'
      ? '-bottom-[11px] h-4'
      : '-top-[11px] h-4'
    : position === 'below'
      ? '-bottom-[18px] h-5'
      : '-top-[18px] h-5';

  const isVisible = open || Boolean(visible);
  const visibilityClass = open
    ? 'z-30 opacity-100 pointer-events-auto'
    : visible !== undefined
      ? visible
        ? 'z-20 opacity-100 pointer-events-auto'
        : 'opacity-0 pointer-events-none focus-within:opacity-100 focus-within:pointer-events-auto'
      : cn(
          'opacity-0 pointer-events-none focus-within:opacity-100 focus-within:pointer-events-auto',
          hoverVisibilityClass,
        );

  return (
    <div
      ref={containerRef}
      data-no-card-toggle="true"
      data-insert-line="true"
      data-insert-position={position}
      data-insert-visible={isVisible ? 'true' : 'false'}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        'absolute inset-x-0 z-20 flex items-center justify-center transition-opacity',
        positionClass,
        visibilityClass,
      )}
    >
      <span
        className="h-[1.5px] flex-1 rounded-full bg-indigo-400 dark:bg-indigo-400/80 ring-[2px] ring-indigo-500/25 dark:ring-indigo-400/25"
        aria-hidden="true"
      />
      {!open ? (
        <button
          type="button"
          data-no-card-toggle="true"
          aria-label={ariaLabel}
          aria-expanded={false}
          title={ariaLabel}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          className={cn(
            'mx-1.5 inline-flex items-center justify-center rounded-full border border-indigo-400 bg-[var(--bg-surface)] text-indigo-600 shadow-xs ring-[3px] ring-indigo-500/25 transition-colors hover:border-indigo-500 hover:bg-indigo-50 dark:border-indigo-400/80 dark:text-indigo-300 dark:ring-indigo-400/25 dark:hover:bg-indigo-950/60 cursor-pointer',
            compact ? 'h-4 w-4' : 'h-5 w-5',
          )}
        >
          <Plus className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" />
        </button>
      ) : (
        <div
          role="group"
          aria-label="Insert container options"
          className="mx-1.5 inline-flex items-center gap-1 rounded-full border border-indigo-400 bg-[var(--bg-surface)] px-1.5 py-0.5 shadow-md ring-[3px] ring-indigo-500/25 dark:border-indigo-400/80 dark:ring-indigo-400/25"
        >
          {canSection && (
            <button
              type="button"
              data-no-card-toggle="true"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onInsertSection?.();
              }}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/60 cursor-pointer"
            >
              <FolderPlus className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>+ Section</span>
            </button>
          )}
          {canGroup && (
            <button
              type="button"
              data-no-card-toggle="true"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onInsertGroup?.();
              }}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/60 cursor-pointer"
            >
              <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>+ Group</span>
            </button>
          )}
        </div>
      )}
      <span
        className="h-[1.5px] flex-1 rounded-full bg-indigo-400 dark:bg-indigo-400/80 ring-[2px] ring-indigo-500/25 dark:ring-indigo-400/25"
        aria-hidden="true"
      />
    </div>
  );
}

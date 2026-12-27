import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import type { SelectOption } from '@/components/ui/Select';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  computeQuizNumbering,
  findMatchingPoolGroupIds,
  findQuestionLocation,
  hasQuizSectionsOrGroups,
  isPoolBackedGroup,
  normalizeQuizStructure,
  type QuizAddTarget,
} from '@/lib/quizStructure';
import {
  BLOOM_META,
  buildCompactHeaderSteps,
  cn,
  formatAscpBreadcrumb,
  selectCompactHeaderStep,
} from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export const SLIDE_DURATION_MS = 450;

const NON_TOGGLE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [data-no-card-toggle="true"]';

export function isCardSurfaceToggleTarget(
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

export interface PreparedQuizDropdownMeta {
  questionIdSet: Set<string>;
  hasStructure: boolean;
  normItems: ReturnType<typeof normalizeQuizStructure>['items'] | null;
  numbering: ReturnType<typeof computeQuizNumbering> | null;
  groupQuestionSets: Map<string, Set<string>>;
}

const quizDropdownMetaCache = new WeakMap<QuizWorkspaceRecord, PreparedQuizDropdownMeta>();

export function getPreparedQuizDropdownMeta(qz: QuizWorkspaceRecord): PreparedQuizDropdownMeta {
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

export const LAZY_QUIZ_MENU_PLACEHOLDER: SelectOption<string>[] = [
  { value: '__loading__', label: 'Loading quizzes…', disabled: true },
];

export type QuizMenuAction = { quizId: string; target?: QuizAddTarget; remove?: boolean };

export function buildQuizDropdownMenu(params: {
  quizzes: QuizWorkspaceRecord[];
  activeQuestion: QuestionRecord;
  expandedQuizIds: Set<string>;
  hasRemoveHandler: boolean;
}): {
  options: SelectOption<string>[];
  actions: Map<string, QuizMenuAction>;
} {
  const { quizzes, activeQuestion, expandedQuizIds, hasRemoveHandler } = params;
  const actions = new Map<string, QuizMenuAction>();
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
        inQuizExplicit && hasRemoveHandler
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
      isAtTop && hasRemoveHandler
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
            inThisGroup && hasRemoveHandler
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
          inThisSection && hasRemoveHandler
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
                inThisGroup && hasRemoveHandler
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
      isAtBottom && hasRemoveHandler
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
}

export const QuestionCardHeader = React.memo(function QuestionCardHeader({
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { QuizStructuresPanel } from '@/components/QuizStructuresPanel';
import { ReturnChevronsIcon, ReturnFinishLine } from '@/components/ReturnChevronsIcon';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import {
  isPoolBackedGroup,
  listQuizGroups,
  resolveGroupPoolSize,
  type QuizStructure,
} from '@/lib/quizStructure';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';

export interface QuizTopicFilter {
  key: string;
  label: string;
}

export interface QuizBreakdownPathNode {
  key: string;
  label: string;
  count: number;
  children: QuizBreakdownPathNode[];
}

export interface QuizBreakdownCategory {
  key: string;
  code: string;
  label: string;
  count: number;
  poolCount?: number;
  children: QuizBreakdownPathNode[];
}

const MLS_DISCIPLINE_ORDER = ['BB', 'UA', 'BF', 'CH', 'HE', 'IM', 'MI', 'LO', 'MB'];

function matchesDisciplineName(segment: string, disciplineName: string): boolean {
  const segLower = segment.trim().toLowerCase();
  const fullLower = disciplineName.trim().toLowerCase();
  const shortLower = disciplineName.replace(/^Clinical\s+/i, '').trim().toLowerCase();
  return Boolean(segLower) && (segLower === fullLower || segLower === shortLower);
}

/**
 * Extracts normalized topic segments below the top-level discipline for a question.
 */
export function extractQuestionTopicSegments(question: QuestionRecord): string[] {
  const rawSegs = (question.ascpPath || '')
    .split(' > ')
    .map((s) => s.trim())
    .filter(Boolean);

  let segs = rawSegs;
  if (segs.length > 0 && question.disciplineName && matchesDisciplineName(segs[0], question.disciplineName)) {
    segs = segs.slice(1);
  }
  if (
    segs.length > 1 &&
    question.disciplineName &&
    matchesDisciplineName(segs[0], question.disciplineName)
  ) {
    segs = segs.slice(1);
  }

  if (segs.length > 0) {
    return segs;
  }

  const fallback: string[] = [];
  for (const candidate of [question.topicName, question.ascpSubtopic, question.leafTopic]) {
    const trimmed = (candidate || '').trim();
    if (!trimmed) continue;
    if (question.disciplineName && matchesDisciplineName(trimmed, question.disciplineName)) {
      continue;
    }
    if (!fallback.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
      fallback.push(trimmed);
    }
  }
  return fallback;
}

function sortPathNodes(nodes: QuizBreakdownPathNode[]): void {
  nodes.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }),
  );
  for (const node of nodes) {
    if (node.children.length > 0) {
      sortPathNodes(node.children);
    }
  }
}

/**
 * Builds a hierarchical topic breakdown tree containing only categories,
 * intermediates, and leaves present in the supplied quiz questions (and any
 * dynamic pool-backed groups in `structure`).
 */
export function buildQuizTopicTree(
  questions: QuestionRecord[],
  structure?: QuizStructure | null,
  manifest?: ManifestData | null,
): QuizBreakdownCategory[] {
  const categoryMap = new Map<string, QuizBreakdownCategory>();
  const poolTotalsByCode = new Map<string, number>();

  for (const q of questions) {
    const code = (q.disciplineCode || 'OTHER').trim() || 'OTHER';
    const catKey = `disc:${code}`;
    let cat = categoryMap.get(catKey);
    if (!cat) {
      const baseLabel = formatDisciplineName(q.disciplineName || code) || code;
      cat = {
        key: catKey,
        code,
        label: baseLabel,
        count: 0,
        children: [],
      };
      categoryMap.set(catKey, cat);
    }
    cat.count += 1;

    const segs = extractQuestionTopicSegments(q);
    let currentLevel = cat.children;
    for (let i = 0; i < segs.length; i++) {
      const label = segs[i];
      const pathKey = `path:${code}::${segs.slice(0, i + 1).join(' > ')}`;
      let node = currentLevel.find((n) => n.key === pathKey);
      if (!node) {
        node = {
          key: pathKey,
          label,
          count: 0,
          children: [],
        };
        currentLevel.push(node);
      }
      node.count += 1;
      currentLevel = node.children;
    }
  }

  if (structure) {
    for (const { group } of listQuizGroups(structure)) {
      if (!isPoolBackedGroup(group) || !group.poolQuery) continue;
      const code = (group.poolQuery.disciplineCode || 'OTHER').trim() || 'OTHER';
      const poolSize = resolveGroupPoolSize(group, manifest);
      const effectivePick =
        poolSize > 0
          ? Math.min(Math.max(1, Math.floor(group.pickCount || 1)), poolSize)
          : 0;

      const catKey = `disc:${code}`;
      let cat = categoryMap.get(catKey);
      if (!cat) {
        const baseLabel =
          formatDisciplineName(
            manifest?.disciplines?.[code]?.disciplineName || group.title || code,
          ) || code;
        cat = {
          key: catKey,
          code,
          label: baseLabel,
          count: 0,
          children: [],
        };
        categoryMap.set(catKey, cat);
      }
      const fixedCountInDiscipline = cat.poolCount === undefined ? cat.count : 0;
      cat.count += effectivePick;
      const prevPool = poolTotalsByCode.get(code) ?? fixedCountInDiscipline;
      const nextPool = prevPool + poolSize;
      poolTotalsByCode.set(code, nextPool);
      cat.poolCount = nextPool;

      const topicCodes = group.poolQuery.topicCodes ?? [];
      if (topicCodes.length > 0 && effectivePick > 0) {
        const topicKey = `${catKey}/topic:${topicCodes.join(',')}`;
        let child = cat.children.find((n) => n.key === topicKey);
        if (!child) {
          child = {
            key: topicKey,
            label: group.title || topicCodes.join(', '),
            count: 0,
            children: [],
          };
          cat.children.push(child);
        }
        child.count += effectivePick;
      }
    }
  }

  const categories = Array.from(categoryMap.values()).sort((a, b) => {
    const idxA = MLS_DISCIPLINE_ORDER.indexOf(a.code);
    const idxB = MLS_DISCIPLINE_ORDER.indexOf(b.code);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.code.localeCompare(b.code);
  });

  for (const cat of categories) {
    sortPathNodes(cat.children);
  }

  return categories;
}

/**
 * Returns true if the given question belongs to the selected topic filter key.
 */
export function questionMatchesTopicFilter(question: QuestionRecord, filterKey: string): boolean {
  const code = (question.disciplineCode || 'OTHER').trim() || 'OTHER';
  if (filterKey.startsWith('disc:')) {
    return code === filterKey.slice('disc:'.length);
  }
  if (filterKey.startsWith('path:')) {
    const remainder = filterKey.slice('path:'.length);
    const sepIndex = remainder.indexOf('::');
    if (sepIndex === -1) return true;
    const targetCode = remainder.slice(0, sepIndex);
    const targetPath = remainder.slice(sepIndex + 2);
    if (code !== targetCode) return false;
    const joinedPath = extractQuestionTopicSegments(question).join(' > ');
    return joinedPath === targetPath || joinedPath.startsWith(`${targetPath} > `);
  }
  return true;
}

export interface QuizTopicBreakdownProps {
  quizId: string | null;
  questions: QuestionRecord[];
  structure?: QuizStructure | null;
  manifest?: ManifestData | null;
  loading?: boolean;
  activeFilter: QuizTopicFilter | null;
  onToggleFilter: (filter: QuizTopicFilter | null) => void;
  adaptivePrebuilt?: PreBuiltQuizSummary | null;
  adaptiveQuestionCount?: number;
}

function getExpandToggleClass(sizeClass = 'h-3.5 w-3.5'): string {
  return cn(
    'inline-flex shrink-0 items-center justify-center rounded border border-slate-300 bg-transparent text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] dark:border-slate-600 dark:bg-transparent cursor-pointer',
    sizeClass,
  );
}

/**
 * Concave outward-curving bottom fillet for the active folder tab so its
 * bottom corners flare into the header divider matching its top radius.
 */
function FolderTabFillet({ side }: { side: 'left' | 'right' }): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="7"
      height="7"
      viewBox="0 0 7 7"
      className={cn(
        'pointer-events-none absolute -bottom-px h-[7px] w-[7px]',
        side === 'left' ? '-left-[7px]' : '-right-[7px] -scale-x-100',
      )}
    >
      <path
        d="M 7 0 L 6.5 0 L 6.5 0.5 A 6 6 0 0 1 0.5 6.5 L 0 6.5 L 0 7 L 7 7 Z"
        fill="var(--bg-surface)"
      />
      <path
        d="M 6.5 0 L 6.5 0.5 A 6 6 0 0 1 0.5 6.5 L 0 6.5"
        fill="none"
        stroke="var(--border-color)"
        strokeWidth="1"
      />
    </svg>
  );
}

/**
 * Full-height left-column card displaying the hierarchical topic breakdown
 * for the currently managed quiz, without checkboxes and with counts at
 * top-category and leaf levels only.
 */
export function QuizTopicBreakdown({
  quizId,
  questions,
  structure,
  manifest,
  loading = false,
  activeFilter,
  onToggleFilter,
  adaptivePrebuilt = null,
  adaptiveQuestionCount,
}: QuizTopicBreakdownProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<'topics' | 'structures'>('topics');
  const [collapsedKeys, setCollapsedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCollapsedKeys({});
  }, [quizId, adaptivePrebuilt?.id]);

  const categories = useMemo(
    () => buildQuizTopicTree(questions, structure, manifest),
    [questions, structure, manifest],
  );

  const adaptiveCfg = adaptivePrebuilt?.adaptiveConfig ?? null;
  const adaptiveTargetCount = adaptiveQuestionCount ?? adaptivePrebuilt?.questionCount ?? 100;
  const adaptiveQuotas = useMemo(() => {
    if (!adaptiveCfg) return {};
    return allocateDisciplineQuotas(
      adaptiveTargetCount,
      adaptiveCfg.disciplineWeights,
      new Set(adaptiveCfg.disciplineWeights.map((w) => w.disciplineCode)),
      () => 0,
    );
  }, [adaptiveCfg, adaptiveTargetCount]);

  const toggleExpand = (key: string) => {
    setCollapsedKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const renderNodes = (nodes: QuizBreakdownPathNode[], depth = 0): React.ReactNode => {
    if (nodes.length === 0) return null;
    return (
      <div
        className={cn(
          'space-y-1',
          depth > 0 && 'pl-4 border-l border-[var(--border-color)] ml-1.5',
        )}
      >
        {nodes.map((node) => {
          const hasChildren = node.children.length > 0;
          const isSelected = activeFilter?.key === node.key;
          const isExpanded = !collapsedKeys[node.key];

          return (
            <div key={node.key} className="space-y-1">
              <div className="flex items-center justify-between gap-1.5 text-xs text-[var(--text-primary)]">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  title={node.label}
                  onClick={() =>
                    onToggleFilter(isSelected ? null : { key: node.key, label: node.label })
                  }
                  className={cn(
                    'min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left transition-colors cursor-pointer',
                    depth === 0 ? 'text-xs font-medium' : 'text-[11px]',
                    isSelected
                      ? 'bg-[var(--cream-surface)] text-[var(--cream-text)] font-semibold'
                      : depth === 0
                        ? 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {node.label}
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {hasChildren ? (
                    <button
                      type="button"
                      aria-label={`Toggle ${node.label}`}
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpand(node.key)}
                      className={getExpandToggleClass('h-3.5 w-3.5')}
                    >
                      {isExpanded ? (
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <Badge
                      className={cn(
                        'text-[10px] px-1.5 py-0 tabular-nums transition-colors',
                        isSelected &&
                          'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                      )}
                    >
                      {node.count.toLocaleString()}
                    </Badge>
                  )}
                </div>
              </div>

              {hasChildren && isExpanded && renderNodes(node.children, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <Card
      aria-label="Quiz Topic Breakdown"
      className="flex min-h-0 flex-1 w-full flex-col overflow-hidden"
    >
      <div className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-primary)]/30 px-3 pt-2 pb-0">
        <div
          role="tablist"
          aria-label="Quiz breakdown views"
          className="grid grid-cols-2 items-end gap-3"
        >
          <button
            type="button"
            role="tab"
            id="quiz-tab-topics"
            data-tour-id="quiz-manage-topics"
            aria-selected={activeTab === 'topics'}
            aria-controls="quiz-tabpanel-topics"
            onClick={() => setActiveTab('topics')}
            className={cn(
              'relative w-full text-center px-2.5 text-xs uppercase tracking-wide cursor-pointer rounded-t-md border',
              activeTab === 'topics'
                ? 'py-2 -mb-px z-10 border-[var(--border-color)] border-b-[var(--bg-surface)] bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)]'
                : 'py-[7px] border-[var(--border-color)] border-b-0 bg-[var(--bg-primary)] font-medium text-[var(--text-secondary)] shadow-[inset_0_-4px_6px_-3px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_-5px_7px_-3px_rgba(0,0,0,0.45)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]',
            )}
          >
            Topics
            {activeTab === 'topics' && (
              <>
                <FolderTabFillet side="left" />
                <FolderTabFillet side="right" />
              </>
            )}
          </button>
          <button
            type="button"
            role="tab"
            id="quiz-tab-structures"
            data-tour-id="quiz-manage-structure"
            aria-selected={activeTab === 'structures'}
            aria-controls="quiz-tabpanel-structures"
            onClick={() => setActiveTab('structures')}
            className={cn(
              'relative w-full text-center px-2.5 text-xs uppercase tracking-wide cursor-pointer rounded-t-md border',
              activeTab === 'structures'
                ? 'py-2 -mb-px z-10 border-[var(--border-color)] border-b-[var(--bg-surface)] bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)]'
                : 'py-[7px] border-[var(--border-color)] border-b-0 bg-[var(--bg-primary)] font-medium text-[var(--text-secondary)] shadow-[inset_0_-4px_6px_-3px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_-5px_7px_-3px_rgba(0,0,0,0.45)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]',
            )}
          >
            Structure
            {activeTab === 'structures' && (
              <>
                <FolderTabFillet side="left" />
                <FolderTabFillet side="right" />
              </>
            )}
          </button>
        </div>
      </div>

      <OverflowBlurScrollArea
        fadeSurface="surface"
        className="min-h-0 flex-1 mt-3"
        contentClassName="px-3 pb-3 space-y-2"
      >
        {activeTab === 'topics' ? (
          <div
            role="tabpanel"
            id="quiz-tabpanel-topics"
            aria-labelledby="quiz-tab-topics"
            className="space-y-2"
          >
            {activeFilter && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/40 px-2.5 py-1">
                <span className="min-w-0 truncate text-[11px] text-[var(--text-secondary)]">
                  Filtered: <strong className="text-[var(--text-primary)]">{activeFilter.label}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleFilter(null)}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              </div>
            )}
            {adaptivePrebuilt && adaptiveCfg ? (
              adaptiveCfg.disciplineWeights.map((w) => {
                const catKey = `disc:${w.disciplineCode}`;
                const discName =
                  w.label ??
                  formatDisciplineName(
                    manifest?.disciplines?.[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
                  );
                const isSelected = activeFilter?.key === catKey;
                const quota = adaptiveQuotas[w.disciplineCode] ?? 0;

                return (
                  <div
                    key={catKey}
                    className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]"
                  >
                    <div
                      className={cn(
                        'flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg transition-colors',
                        isSelected && 'bg-[var(--cream-surface-soft)]',
                      )}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        title={discName}
                        onClick={() =>
                          onToggleFilter(isSelected ? null : { key: catKey, label: discName })
                        }
                        className={cn(
                          'min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left text-xs transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-[var(--cream-surface)] text-[var(--cream-text)] font-semibold'
                            : 'font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                        )}
                      >
                        {discName}
                      </button>

                      <Badge
                        className={cn(
                          'text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                          isSelected &&
                            'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                        )}
                      >
                        {w.targetPct}% · {quota} Qs
                      </Badge>
                    </div>
                  </div>
                );
              })
            ) : loading && questions.length === 0 && categories.length === 0 ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : categories.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
                No quiz questions yet. Add questions from the Question Bank to see the topic breakdown.
              </div>
            ) : (
              categories.map((cat) => {
                const isSelected = activeFilter?.key === cat.key;
                const isExpanded = !collapsedKeys[cat.key];
                const hasChildren = cat.children.length > 0;

                return (
                  <div
                    key={cat.key}
                    className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]"
                  >
                    <div
                      className={cn(
                        hasChildren &&
                          isExpanded &&
                          'sticky top-0 z-20 -mx-px -mt-px bg-[var(--bg-surface)]',
                      )}
                    >
                      <div
                        className={cn(
                          'flex items-center justify-between gap-2 px-2.5 py-2 transition-colors bg-[var(--bg-primary)]',
                          isSelected &&
                            '[background-image:linear-gradient(var(--cream-surface-soft),var(--cream-surface-soft))]',
                          hasChildren && isExpanded
                            ? 'rounded-t-lg border border-[var(--border-color)]'
                            : 'rounded-lg',
                        )}
                      >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        title={cat.label}
                        onClick={() =>
                          onToggleFilter(isSelected ? null : { key: cat.key, label: cat.label })
                        }
                        className={cn(
                          'min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left text-xs transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-[var(--cream-surface)] text-[var(--cream-text)] font-semibold'
                            : 'font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                        )}
                      >
                        {cat.label}
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <Badge
                          className={cn(
                            'text-[10px] px-1.5 py-0 tabular-nums transition-colors',
                            isSelected &&
                              'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                          )}
                        >
                          {cat.poolCount && cat.poolCount > 0
                            ? `${cat.count.toLocaleString()} / ${cat.poolCount.toLocaleString()}`
                            : cat.count.toLocaleString()}
                        </Badge>
                        {hasChildren && (
                          <button
                            type="button"
                            aria-label={`Toggle ${cat.label} subtopics`}
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(cat.key)}
                            className={getExpandToggleClass('h-4 w-4')}
                          >
                            {isExpanded ? (
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    </div>

                    {hasChildren && isExpanded && (
                      <div className="bg-[var(--bg-surface)] px-3 py-2 space-y-1.5 rounded-b-lg">
                        {renderNodes(cat.children)}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div
            role="tabpanel"
            id="quiz-tabpanel-structures"
            aria-labelledby="quiz-tab-structures"
          >
            <QuizStructuresPanel
              quizId={quizId ?? adaptivePrebuilt?.id ?? null}
              questions={questions}
              structure={structure}
              manifest={manifest}
              loading={loading}
              adaptivePrebuilt={adaptivePrebuilt}
              adaptiveQuestionCount={adaptiveTargetCount}
            />
          </div>
        )}
      </OverflowBlurScrollArea>
    </Card>
  );
}

const RETURN_PULSE_DELAY_MS = 1000;
const RETURN_PULSE_CYCLE_MS = 950;

export const RETURN_CARD_HIGHLIGHT_STEPS = [
  { pulses: 3, durationMs: 3 * RETURN_PULSE_CYCLE_MS },
  { pulses: 2, durationMs: 2 * RETURN_PULSE_CYCLE_MS },
  { pulses: 1, durationMs: 1 * RETURN_PULSE_CYCLE_MS },
] as const;

export interface QuizReturnCardProps {
  onReturn: () => void;
  /** Monotonic session counter incremented each time Manage Quiz mode is entered (1 = first entry). */
  cueSeq: number;
  /** True while Manage Quiz mode is active (false while sliding out). */
  isActive: boolean;
  /** True once slide-in and quiz data loading have finished; pulsing waits 1s after becoming ready. */
  ready?: boolean;
}

interface ReturnCueState {
  phase: 'active';
  pulses: number;
}

function getReturnCueStep(cueSeq: number) {
  const idx = Math.min(Math.max(cueSeq - 1, 0), RETURN_CARD_HIGHLIGHT_STEPS.length - 1);
  return RETURN_CARD_HIGHLIGHT_STEPS[idx];
}

/**
 * Bottom-left Return card shown in desktop Manage Quiz mode. Waits until
 * everything is loaded + 1s, then softly pulses its border in cream in sync
 * with leftward chevron nudges (3 pulses on first entry, 2 on second, 1 thereafter).
 */
export function QuizReturnCard({
  onReturn,
  cueSeq,
  isActive,
  ready = true,
}: QuizReturnCardProps): React.ReactElement {
  const [cueState, setCueState] = useState<ReturnCueState | null>(null);
  const [hovered, setHovered] = useState(false);
  const [isRacing, setIsRacing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastTriggeredCueSeqRef = useRef(0);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!isActive || cueSeq <= 0) {
      clearTimer();
      setCueState(null);
      return clearTimer;
    }

    if (!ready || lastTriggeredCueSeqRef.current === cueSeq) {
      return clearTimer;
    }

    clearTimer();
    const step = getReturnCueStep(cueSeq);
    timerRef.current = window.setTimeout(() => {
      lastTriggeredCueSeqRef.current = cueSeq;
      setCueState({ phase: 'active', pulses: step.pulses });
      timerRef.current = window.setTimeout(() => {
        setCueState(null);
        timerRef.current = null;
      }, step.durationMs);
    }, RETURN_PULSE_DELAY_MS);

    return clearTimer;
  }, [cueSeq, isActive, ready]);

  const isCueActive = cueState?.phase === 'active';
  const pulseStyle = isCueActive ? { animationIterationCount: cueState.pulses } : undefined;

  return (
    <button
      type="button"
      onClick={onReturn}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-return-cue={cueState?.phase ?? undefined}
      style={pulseStyle}
      className={cn(
        'inline-flex h-[58px] w-full shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card',
        isCueActive && 'animate-return-border-pulse',
      )}
    >
      <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
        <ReturnChevronsIcon
          key={cueSeq}
          hovered={hovered}
          active={isActive}
          onRacingChange={setIsRacing}
          style={pulseStyle}
          className={cn(
            'h-4 w-4 shrink-0',
            isCueActive && 'animate-return-chevron-nudge',
          )}
        />
      </span>
      <span className="relative inline-flex items-center">
        Return
        <ReturnFinishLine visible={isRacing} />
      </span>
    </button>
  );
}

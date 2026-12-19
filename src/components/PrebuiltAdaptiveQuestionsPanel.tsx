import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  GitBranch,
  Info,
  Layers,
  Loader2,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import { QuestionCard, type QuestionCardProps } from '@/components/QuestionCard';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Button, Skeleton } from '@/components/ui/primitives';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import { sampleDisciplineQuestions } from '@/lib/duckdb';
import { cn, formatDisciplineName } from '@/lib/utils';
import type {
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export interface PrebuiltAdaptiveQuestionsPanelProps {
  prebuilt: PreBuiltQuizSummary;
  manifest: ManifestData;
  presetId: AdaptivePresetId;
  onSelectPresetId?: (presetId: AdaptivePresetId) => void;
  activeTopicFilter: QuizTopicFilter | null;
  onClearTopicFilter: () => void;
  onReturnToBank: () => void;
  onCloneStaticCopy?: () => void | Promise<void>;
  cloningStaticCopy?: boolean;
  scrollToDisciplineRequest?: { disciplineCode: string; seq: number } | null;
  onActiveDisciplineChange?: (disciplineCode: string | null) => void;
  questionCardProps?: Pick<
    QuestionCardProps,
    | 'manifest'
    | 'globalReveal'
    | 'onToggleGlobalReveal'
    | 'getMark'
    | 'onUpdateMark'
    | 'onLoadVariants'
    | 'onSuggestCorrection'
  >;
}

/**
 * Center-column presentation for percentage-based adaptive Pre-Built quizzes.
 * Renders collapsible Blueprint Pull-Group Cards with live relative question counts
 * and on-demand lazy-loaded sample question previews.
 */
export function PrebuiltAdaptiveQuestionsPanel({
  prebuilt,
  manifest,
  presetId,
  activeTopicFilter,
  onClearTopicFilter,
  onReturnToBank,
  onCloneStaticCopy,
  cloningStaticCopy = false,
  scrollToDisciplineRequest = null,
  onActiveDisciplineChange,
  questionCardProps,
}: PrebuiltAdaptiveQuestionsPanelProps): React.ReactElement {
  const cfg = prebuilt.adaptiveConfig!;
  const activePreset =
    cfg.presets.find((p) => p.id === presetId) ??
    cfg.presets.find((p) => p.id === cfg.defaultPresetId) ??
    cfg.presets[0];

  const quotas = useMemo(
    () =>
      allocateDisciplineQuotas(
        activePreset.questionCount,
        cfg.disciplineWeights,
        new Set(cfg.disciplineWeights.map((w) => w.disciplineCode)),
        () => 0,
      ),
    [activePreset.questionCount, cfg.disciplineWeights],
  );

  const [expandedDisciplines, setExpandedDisciplines] = useState<Set<string>>(() => new Set());
  const [samplesByDiscipline, setSamplesByDiscipline] = useState<Record<string, QuestionRecord[]>>(
    {},
  );
  const [loadingDisciplines, setLoadingDisciplines] = useState<Set<string>>(() => new Set());
  const [errorByDiscipline, setErrorByDiscipline] = useState<Record<string, string>>({});
  const [highlightedDiscipline, setHighlightedDiscipline] = useState<string | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const listScrollRef = useRef<HTMLDivElement>(null);
  const lastActiveDisciplineRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setExpandedDisciplines(new Set());
    setSamplesByDiscipline({});
    setLoadingDisciplines(new Set());
    setErrorByDiscipline({});
    lastActiveDisciplineRef.current = null;
    onActiveDisciplineChange?.(null);
  }, [prebuilt.id, onActiveDisciplineChange]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const loadDisciplineSample = useCallback(
    async (disciplineCode: string) => {
      setLoadingDisciplines((prev) => {
        const next = new Set(prev);
        next.add(disciplineCode);
        return next;
      });
      setErrorByDiscipline((prev) => {
        if (!prev[disciplineCode]) return prev;
        const next = { ...prev };
        delete next[disciplineCode];
        return next;
      });
      try {
        const weight = cfg.disciplineWeights.find((w) => w.disciplineCode === disciplineCode);
        const sampled = await sampleDisciplineQuestions(manifest, disciplineCode, 8, {
          guidelineCode: cfg.guidelineCode,
          topicCodes:
            cfg.quotaDimension === 'topic'
              ? (weight?.topicCodes ?? [disciplineCode])
              : undefined,
        });
        setSamplesByDiscipline((prev) => ({
          ...prev,
          [disciplineCode]: sampled,
        }));
      } catch (err) {
        setErrorByDiscipline((prev) => ({
          ...prev,
          [disciplineCode]:
            err instanceof Error ? err.message : 'Failed to load sample questions.',
        }));
      } finally {
        setLoadingDisciplines((prev) => {
          const next = new Set(prev);
          next.delete(disciplineCode);
          return next;
        });
      }
    },
    [manifest, cfg.disciplineWeights, cfg.guidelineCode, cfg.quotaDimension],
  );

  const toggleDiscipline = (disciplineCode: string) => {
    const willExpand = !expandedDisciplines.has(disciplineCode);
    setExpandedDisciplines((prev) => {
      const next = new Set(prev);
      if (next.has(disciplineCode)) {
        next.delete(disciplineCode);
      } else {
        next.add(disciplineCode);
      }
      return next;
    });
    if (willExpand && !samplesByDiscipline[disciplineCode] && !loadingDisciplines.has(disciplineCode)) {
      void loadDisciplineSample(disciplineCode);
    }
  };

  useEffect(() => {
    if (!scrollToDisciplineRequest) return;
    const { disciplineCode } = scrollToDisciplineRequest;
    const el = cardRefs.current.get(disciplineCode);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setHighlightedDiscipline(disciplineCode);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedDiscipline((prev) => (prev === disciplineCode ? null : prev));
      highlightTimerRef.current = null;
    }, 1600);
  }, [scrollToDisciplineRequest]);

  const visibleWeights = useMemo(() => {
    if (!activeTopicFilter || !activeTopicFilter.key.startsWith('disc:')) {
      return cfg.disciplineWeights;
    }
    const targetCode = activeTopicFilter.key.slice('disc:'.length);
    return cfg.disciplineWeights.filter((w) => w.disciplineCode === targetCode);
  }, [cfg.disciplineWeights, activeTopicFilter]);

  useEffect(() => {
    if (!onActiveDisciplineChange) return;

    const emitActive = (code: string | null) => {
      if (lastActiveDisciplineRef.current !== code) {
        lastActiveDisciplineRef.current = code;
        onActiveDisciplineChange(code);
      }
    };

    if (visibleWeights.length === 0) {
      emitActive(null);
      return;
    }

    if (
      highlightedDiscipline &&
      visibleWeights.some((w) => w.disciplineCode === highlightedDiscipline)
    ) {
      emitActive(highlightedDiscipline);
      return;
    }

    const container = listScrollRef.current;
    if (!container) {
      const firstExpanded = visibleWeights.find((w) =>
        expandedDisciplines.has(w.disciplineCode),
      );
      emitActive(firstExpanded?.disciplineCode ?? null);
      return;
    }

    const computeActiveDiscipline = () => {
      const containerRect = container.getBoundingClientRect();
      const anchorY = containerRect.top + 16;

      for (const w of visibleWeights) {
        const el = cardRefs.current.get(w.disciplineCode);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom > anchorY) {
          if (expandedDisciplines.has(w.disciplineCode) || container.scrollTop > 2) {
            emitActive(w.disciplineCode);
            return;
          }
          break;
        }
      }

      let bestExpandedCode: string | null = null;
      let bestVisibleHeight = 0;
      for (const w of visibleWeights) {
        if (!expandedDisciplines.has(w.disciplineCode)) continue;
        const el = cardRefs.current.get(w.disciplineCode);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const visibleHeight = Math.max(
          0,
          Math.min(rect.bottom, containerRect.bottom) - Math.max(rect.top, containerRect.top),
        );
        if (visibleHeight > bestVisibleHeight) {
          bestVisibleHeight = visibleHeight;
          bestExpandedCode = w.disciplineCode;
        }
      }

      emitActive(bestExpandedCode);
    };

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeActiveDiscipline();
      });
    };

    computeActiveDiscipline();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });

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
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [visibleWeights, expandedDisciplines, highlightedDiscipline, onActiveDisciplineChange]);

  useEffect(() => {
    return () => {
      lastActiveDisciplineRef.current = null;
      onActiveDisciplineChange?.(null);
    };
  }, [onActiveDisciplineChange]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Sticky Header */}
      <div className="shrink-0 space-y-2 mb-3">
        <div className="lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReturnToBank}
            className="h-7 px-2 text-xs gap-1"
          >
            <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back
          </Button>
        </div>

        {/* Read-only Pre-Built notification */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-200">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Info className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>
              <strong>Pre-Built Quiz (Read-Only):</strong> Pre-Built quizzes cannot be modified
              directly. Clone this quiz into <strong>My Quizzes</strong> to create an editable
              grouped quiz with the same <strong>Pick # of #</strong> pools (non-adaptive).
            </span>
          </div>
          {onCloneStaticCopy && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cloningStaticCopy}
              onClick={() => void onCloneStaticCopy()}
              className="h-7 px-2.5 text-[11px] bg-[var(--bg-surface)] shrink-0"
            >
              {cloningStaticCopy ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <GitBranch className="h-3 w-3" aria-hidden="true" />
              )}
              Clone to My Quizzes
            </Button>
          )}
        </div>

        {activeTopicFilter && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/40 px-2.5 py-1">
            <span className="min-w-0 truncate text-xs text-[var(--text-secondary)]">
              Filtered: <strong className="text-[var(--text-primary)]">{activeTopicFilter.label}</strong>
            </span>
            <button
              type="button"
              onClick={onClearTopicFilter}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Blueprint Pull-Group Cards */}
      <OverflowBlurScrollArea
        scrollRef={listScrollRef}
        fadeSurface="primary"
        className="min-h-0 flex-1"
        contentClassName="space-y-3 pb-4 pr-1"
      >
        {visibleWeights.map((w) => {
          const discName =
            w.label ??
            formatDisciplineName(
              manifest.disciplines?.[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
            );
          const headingLabel = w.romanNumeral ? `${w.romanNumeral} | ${discName}` : discName;
          const avail = prebuilt.disciplineCounts[w.disciplineCode] ?? 0;
          const quota = quotas[w.disciplineCode] ?? 0;
          const isExpanded = expandedDisciplines.has(w.disciplineCode);
          const isLoading = loadingDisciplines.has(w.disciplineCode);
          const samples = samplesByDiscipline[w.disciplineCode] ?? [];
          const errMsg = errorByDiscipline[w.disciplineCode];
          const isHighlighted = highlightedDiscipline === w.disciplineCode;

          return (
            <div
              key={w.disciplineCode}
              ref={(el) => {
                if (el) cardRefs.current.set(w.disciplineCode, el);
                else cardRefs.current.delete(w.disciplineCode);
              }}
              data-discipline-pull-card={w.disciplineCode}
            >
              <div
                className={cn(
                  'rounded-xl border border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-xs transition-all duration-300',
                  isHighlighted && 'ring-2 ring-indigo-500 border-indigo-400',
                )}
              >
                <div
                  className={cn(
                    isExpanded && 'sticky top-0 z-20 -ml-[3px] -mr-[1px] -mt-[1px] bg-[var(--bg-primary)]',
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleDiscipline(w.disciplineCode)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 bg-[var(--bg-surface)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-primary)]/80 dark:hover:bg-indigo-950/30 cursor-pointer',
                      isExpanded
                        ? 'rounded-t-xl border border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 shadow-xs'
                        : 'rounded-tr-[11px] rounded-br-[11px]',
                    )}
                  >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {isExpanded ? (
                      <ChevronDown
                        className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {headingLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/70 px-2 py-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      <span>Pick</span>
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        {quota}
                      </span>
                      <span>of {avail.toLocaleString()}</span>
                    </span>
                    <span className="hidden sm:inline text-[11px] text-[var(--text-secondary)]">
                      {isExpanded ? 'Hide sample' : 'Sample Qs'}
                    </span>
                  </div>
                  </button>
                </div>

                {isExpanded && (
                  <div className="rounded-br-[11px] bg-[var(--bg-primary)]/60 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[var(--text-secondary)]">
                      {isLoading
                        ? `Sampling questions from ${avail.toLocaleString()} eligible ${discName} items...`
                        : `Showing ${samples.length} sample questions from ${avail.toLocaleString()} eligible (dynamic adaptive draw at runtime)`}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isLoading}
                      onClick={() => void loadDisciplineSample(w.disciplineCode)}
                      className="h-7 px-2.5 text-xs gap-1.5"
                    >
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Shuffle sample
                    </Button>
                  </div>

                  {isLoading && samples.length === 0 ? (
                    <div className="space-y-2">
                      <Skeleton className="h-24 w-full" />
                      <Skeleton className="h-24 w-full" />
                    </div>
                  ) : errMsg ? (
                    <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                      {errMsg}
                    </div>
                  ) : samples.length === 0 ? (
                    <div className="py-4 text-center text-xs text-[var(--text-secondary)]">
                      No sample questions available for this discipline.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {samples.map((q) => (
                        <QuestionCard
                          key={q.id}
                          question={q}
                          manifest={questionCardProps?.manifest ?? manifest}
                          globalReveal={questionCardProps?.globalReveal ?? false}
                          onToggleGlobalReveal={questionCardProps?.onToggleGlobalReveal}
                          mark={questionCardProps?.getMark?.(q.id) ?? null}
                          getMark={questionCardProps?.getMark}
                          onUpdateMark={questionCardProps?.onUpdateMark}
                          onLoadVariants={questionCardProps?.onLoadVariants}
                          onSuggestCorrection={questionCardProps?.onSuggestCorrection}
                          disableQuizAndVariantActions
                        />
                      ))}
                    </div>
                  )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </OverflowBlurScrollArea>
    </div>
  );
}

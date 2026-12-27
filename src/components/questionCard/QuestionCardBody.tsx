import React from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Lightbulb } from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { QuestionCardHeader } from '@/components/questionCard/QuestionCardHeader';
import type { QuestionBenchmark } from '@/lib/learnerApi';
import {
  formatAvgSeconds,
  getDiscriminationBand,
  getDiscriminationLabel,
  getEmpiricalDifficultyLabel,
  getEmpiricalDifficultyTier,
} from '@/lib/psychometrics';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface QuestionCardBodyProps {
  q: QuestionRecord;
  rootQuestionId: string;
  collapsed: boolean;
  localReveal: boolean;
  benchmark?: QuestionBenchmark;
  distractorsOpen: boolean;
  onToggleDistractors: () => void;
}

export function QuestionCardBody({
  q,
  rootQuestionId,
  collapsed,
  localReveal,
  benchmark,
  distractorsOpen,
  onToggleDistractors,
}: QuestionCardBodyProps): React.ReactElement {
  const showInfoBox =
    localReveal && Boolean(q.objective || q.hint || q.difficultyRationale);
  const hasBenchmark = Boolean(
    q.id === rootQuestionId &&
      benchmark &&
      !benchmark.insufficientSample &&
      typeof benchmark.correctPct === 'number',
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
                onToggleDistractors();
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

      <p className="mt-2.5 text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
        <FormattedText text={q.questionText} />
      </p>

      {!collapsed && (
        <>
          <div className="mt-3 w-fit max-w-full space-y-2">
            {q.options.map((opt) => {
              const isCorrect = opt.weight === 100;
              return (
                <div
                  key={opt.label}
                  className={cn(
                    'flex items-stretch overflow-hidden rounded-lg border text-sm transition-colors',
                    isCorrect
                      ? 'border-emerald-300 dark:border-emerald-700/80 bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
                  )}
                >
                  <div
                    className={cn(
                      'flex w-10 shrink-0 items-center justify-center border-r',
                      isCorrect
                        ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                        : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]',
                    )}
                  >
                    {isCorrect ? (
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
}

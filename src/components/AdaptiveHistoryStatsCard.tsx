import React, { useMemo, useState } from 'react';
import { Card } from '@/components/ui/primitives';
import { buildAdaptiveBucketMap, formatAdaptiveBucketLabel } from '@/lib/adaptiveCatalog';
import { thetaToScaledScore } from '@/lib/adaptiveEngine';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { AdaptiveQuizConfig, ManifestData, PassFailBand } from '@/types/question';

export interface AdaptiveHistoryStatsCardProps {
  completedAttempts: AdaptiveAttemptRecord[];
  manifest: ManifestData;
  adaptiveConfig: AdaptiveQuizConfig;
}

type ModeFilter = 'all' | 'exam' | 'tutor';

interface ResolvedAttemptPoint {
  attempt: AdaptiveAttemptRecord;
  index: number;
  score: number;
  ciLow: number;
  ciHigh: number;
  band: PassFailBand;
  passed: boolean;
  correctCount: number;
  answeredCount: number;
  accuracyPct: number;
  timestampIso: string;
}

function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function resolveAttemptPoint(
  attempt: AdaptiveAttemptRecord,
  index: number,
  adaptiveConfig: AdaptiveQuizConfig,
): ResolvedAttemptPoint {
  const scoreObj =
    attempt.finalScore !== undefined &&
    attempt.finalCiLow !== undefined &&
    attempt.finalCiHigh !== undefined &&
    attempt.finalBand !== undefined
      ? {
          score: attempt.finalScore,
          ciLow: attempt.finalCiLow,
          ciHigh: attempt.finalCiHigh,
          band: attempt.finalBand,
        }
      : thetaToScaledScore(
          attempt.currentTheta,
          attempt.currentSe,
          adaptiveConfig.scaleSlope,
          adaptiveConfig.passingScore,
        );

  const answeredItems = attempt.items.filter((i) => i.selectedOption !== null);
  const correctCount = answeredItems.filter((i) => i.isCorrect === true).length;
  const answeredCount = answeredItems.length;
  const totalCount = Math.max(answeredCount, attempt.items.length);
  const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  return {
    attempt,
    index,
    score: scoreObj.score,
    ciLow: scoreObj.ciLow,
    ciHigh: scoreObj.ciHigh,
    band: scoreObj.band,
    passed: scoreObj.score >= adaptiveConfig.passingScore,
    correctCount,
    answeredCount,
    accuracyPct,
    timestampIso: attempt.completedAt ?? attempt.updatedAt,
  };
}

export function AdaptiveHistoryStatsCard({
  completedAttempts,
  manifest,
  adaptiveConfig,
}: AdaptiveHistoryStatsCardProps): React.ReactElement {
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);

  const modeCounts = useMemo(() => {
    let exam = 0;
    let tutor = 0;
    for (const a of completedAttempts) {
      if (a.mode === 'exam') exam += 1;
      else tutor += 1;
    }
    return { all: completedAttempts.length, exam, tutor };
  }, [completedAttempts]);

  const filteredPoints = useMemo<ResolvedAttemptPoint[]>(() => {
    const matching =
      modeFilter === 'all'
        ? completedAttempts
        : completedAttempts.filter((a) => a.mode === modeFilter);
    const chronological = [...matching].sort((a, b) =>
      (a.completedAt ?? a.updatedAt).localeCompare(b.completedAt ?? b.updatedAt),
    );
    return chronological.map((attempt, idx) =>
      resolveAttemptPoint(attempt, idx, adaptiveConfig),
    );
  }, [completedAttempts, modeFilter, adaptiveConfig]);

  const kpis = useMemo(() => {
    const count = filteredPoints.length;
    if (count === 0) return null;

    const latest = filteredPoints[count - 1];
    const previous = count >= 2 ? filteredPoints[count - 2] : null;
    const scoreDelta = previous ? latest.score - previous.score : null;

    let bestScore = -Infinity;
    let scoreSum = 0;
    let passCount = 0;
    let totalCorrect = 0;
    let totalAnswered = 0;
    let totalElapsedSeconds = 0;

    for (const p of filteredPoints) {
      if (p.score > bestScore) bestScore = p.score;
      scoreSum += p.score;
      if (p.passed) passCount += 1;
      totalCorrect += p.correctCount;
      totalAnswered += p.answeredCount;
      totalElapsedSeconds += Math.max(0, p.attempt.elapsedSeconds ?? 0);
    }

    const avgScore = Math.round(scoreSum / count);
    const passPct = Math.round((passCount / count) * 100);
    const accuracyPct = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;
    const avgSecPerQ =
      totalAnswered > 0 ? Math.round(totalElapsedSeconds / totalAnswered) : null;

    return {
      count,
      latest,
      scoreDelta,
      bestScore,
      avgScore,
      passCount,
      passPct,
      totalCorrect,
      totalAnswered,
      accuracyPct,
      totalElapsedSeconds,
      avgSecPerQ,
    };
  }, [filteredPoints]);

  const categoryRows = useMemo(() => {
    const bucketByTopic =
      adaptiveConfig.quotaDimension === 'topic'
        ? buildAdaptiveBucketMap(adaptiveConfig)
        : null;

    const byKey = new Map<
      string,
      { label: string; total: number; correct: number; diffSum: number }
    >();

    for (const p of filteredPoints) {
      for (const item of p.attempt.items) {
        if (item.selectedOption === null) continue;
        const key = bucketByTopic
          ? bucketByTopic[item.topicCode] ?? item.topicCode ?? item.disciplineCode
          : item.disciplineCode;

        const existing = byKey.get(key);
        if (existing) {
          existing.total += 1;
          if (item.isCorrect === true) existing.correct += 1;
          existing.diffSum += item.difficulty;
        } else {
          const label = bucketByTopic
            ? formatAdaptiveBucketLabel(key, adaptiveConfig.disciplineWeights)
            : formatDisciplineName(
                manifest.disciplines[key]?.disciplineName ??
                  formatAdaptiveBucketLabel(key, adaptiveConfig.disciplineWeights),
              );
          byKey.set(key, {
            label,
            total: 1,
            correct: item.isCorrect === true ? 1 : 0,
            diffSum: item.difficulty,
          });
        }
      }
    }

    return Array.from(byKey.entries())
      .map(([key, entry]) => {
        const accuracyPct = entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0;
        const avgDiff =
          entry.total > 0 ? Math.round((entry.diffSum / entry.total) * 10) / 10 : 0;
        return {
          key,
          label: entry.label,
          total: entry.total,
          correct: entry.correct,
          accuracyPct,
          avgDiff,
        };
      })
      .sort((a, b) => a.accuracyPct - b.accuracyPct || b.total - a.total);
  }, [filteredPoints, adaptiveConfig, manifest.disciplines]);

  // SVG chart geometry (0..999 scaled score)
  const chartW = 640;
  const chartH = 200;
  const padL = 44;
  const padR = 24;
  const padT = 18;
  const padB = 34;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const yForScore = (score: number): number => {
    const clamped = Math.max(0, Math.min(999, score));
    return padT + (1 - clamped / 999) * innerH;
  };

  const chartPoints = useMemo(() => {
    const n = filteredPoints.length;
    return filteredPoints.map((pt, idx) => {
      const x = n === 1 ? padL + innerW / 2 : padL + (idx / (n - 1)) * innerW;
      return {
        pt,
        x,
        y: yForScore(pt.score),
        yLow: yForScore(pt.ciLow),
        yHigh: yForScore(pt.ciHigh),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredPoints]);

  const activePoint =
    hoveredPointIdx !== null && chartPoints[hoveredPointIdx]
      ? chartPoints[hoveredPointIdx].pt
      : null;

  const passingY = yForScore(adaptiveConfig.passingScore);
  const gridTicks = [200, 400, 600, 800];
  const polylinePoints = chartPoints
    .map((cp) => `${cp.x.toFixed(1)},${cp.y.toFixed(1)}`)
    .join(' ');

  const modeFilterButtons: Array<{ id: ModeFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: modeCounts.all },
    { id: 'exam', label: 'Exam Sim', count: modeCounts.exam },
    { id: 'tutor', label: 'Tutor', count: modeCounts.tutor },
  ];

  const handleModeChange = (nextMode: ModeFilter) => {
    setModeFilter(nextMode);
    setHoveredPointIdx(null);
  };

  return (
    <Card className="flex min-h-0 flex-1 flex-col gap-4 p-5 sm:p-6">
      {/* Header bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Progress Breakdown</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Based on {filteredPoints.length} completed{' '}
            {filteredPoints.length === 1 ? 'attempt' : 'attempts'}
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter stats by delivery mode"
          className="inline-flex items-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]/70 p-0.5"
        >
          {modeFilterButtons.map((btn) => {
            const active = modeFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleModeChange(btn.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border-color)]'
                    : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]',
                )}
              >
                {btn.label} <span className="tabular-nums opacity-75">({btn.count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty filtered state */}
      {!kpis ? (
        <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--border-color)] bg-[var(--bg-primary)]/40 p-8 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            No completed {modeFilter === 'exam' ? 'Exam Simulation' : 'Tutor Mode'} attempts yet.
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pr-1 space-y-5">
          {/* Summary KPIs */}
          <section aria-label="Summary metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {/* Latest Score */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Latest Score
              </div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                  {kpis.latest.score}
                </span>
                <span
                  className={cn(
                    'rounded-full border px-1.5 py-0.5 text-[10px] font-semibold',
                    kpis.latest.passed
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
                  )}
                >
                  {kpis.latest.passed ? 'Pass' : 'Below'}
                </span>
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                {kpis.scoreDelta !== null ? (
                  <>
                    <span
                      className={cn(
                        'font-semibold',
                        kpis.scoreDelta > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : kpis.scoreDelta < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[var(--text-secondary)]',
                      )}
                    >
                      {kpis.scoreDelta > 0 ? `+${kpis.scoreDelta}` : kpis.scoreDelta}
                    </span>{' '}
                    vs previous
                  </>
                ) : (
                  `CI: ${kpis.latest.ciLow}–${kpis.latest.ciHigh}`
                )}
              </div>
            </div>

            {/* Best / Avg Score */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Best Score
              </div>
              <div className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {kpis.bestScore}
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                Avg: {kpis.avgScore}
              </div>
            </div>

            {/* Pass Rate */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Pass Rate
              </div>
              <div className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {kpis.passPct}%
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                {kpis.passCount} of {kpis.count} ≥ {adaptiveConfig.passingScore}
              </div>
            </div>

            {/* Overall Accuracy */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Overall Accuracy
              </div>
              <div className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {kpis.accuracyPct}%
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                {kpis.totalCorrect}/{kpis.totalAnswered} correct
              </div>
            </div>

            {/* Questions Answered */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Questions Answered
              </div>
              <div className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {kpis.totalAnswered.toLocaleString()}
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                across {kpis.count} {kpis.count === 1 ? 'attempt' : 'attempts'}
              </div>
            </div>

            {/* Time & Pacing */}
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Time &amp; Pacing
              </div>
              <div className="text-2xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {kpis.avgSecPerQ !== null ? `${kpis.avgSecPerQ}s / Q` : '—'}
              </div>
              <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                Total: {formatDuration(kpis.totalElapsedSeconds)}
              </div>
            </div>
          </section>

          {/* Score Trend Chart */}
          <section className="space-y-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Score Trend
              </h4>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                  Pass
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />
                  Below
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-0.5 bg-slate-500/70" aria-hidden="true" />
                  95% CI
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 border-t border-dashed border-slate-500"
                    aria-hidden="true"
                  />
                  Pass {adaptiveConfig.passingScore}
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                role="img"
                aria-label="Completed attempts score trend"
                className="h-auto w-full min-w-[320px]"
              >
                {/* Horizontal gridlines */}
                {gridTicks.map((tick) => {
                  const y = yForScore(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity={0.1}
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fill-[var(--text-secondary)] font-mono text-[10px]"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Baseline */}
                <line
                  x1={padL}
                  y1={padT + innerH}
                  x2={chartW - padR}
                  y2={padT + innerH}
                  stroke="currentColor"
                  strokeOpacity={0.2}
                  strokeWidth={1}
                />

                {/* Passing threshold line */}
                <line
                  x1={padL}
                  y1={passingY}
                  x2={chartW - padR}
                  y2={passingY}
                  stroke="currentColor"
                  strokeOpacity={0.55}
                  strokeWidth={1.25}
                  strokeDasharray="5 4"
                />
                <text
                  x={chartW - padR}
                  y={passingY - 5}
                  textAnchor="end"
                  className="fill-[var(--text-secondary)] font-mono text-[10px] font-semibold"
                >
                  Pass {adaptiveConfig.passingScore}
                </text>

                {/* Connecting line */}
                {chartPoints.length >= 2 && (
                  <polyline
                    points={polylinePoints}
                    fill="none"
                    stroke="rgb(79 70 229)"
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {/* 95% CI whiskers and interactive points */}
                {chartPoints.map(({ pt, x, y, yLow, yHigh }, idx) => {
                  const isActive = hoveredPointIdx === idx;
                  const pointColor = pt.passed ? 'rgb(5 150 105)' : 'rgb(225 29 72)';
                  const showLabel =
                    chartPoints.length <= 8 ||
                    idx === 0 ||
                    idx === chartPoints.length - 1 ||
                    isActive;
                  return (
                    <g key={pt.attempt.id}>
                      {/* 95% CI whisker */}
                      <line
                        x1={x}
                        y1={yHigh}
                        x2={x}
                        y2={yLow}
                        stroke={pointColor}
                        strokeOpacity={isActive ? 0.9 : 0.45}
                        strokeWidth={isActive ? 2 : 1.5}
                      />
                      <line
                        x1={x - 4}
                        y1={yHigh}
                        x2={x + 4}
                        y2={yHigh}
                        stroke={pointColor}
                        strokeOpacity={isActive ? 0.9 : 0.45}
                        strokeWidth={1.5}
                      />
                      <line
                        x1={x - 4}
                        y1={yLow}
                        x2={x + 4}
                        y2={yLow}
                        stroke={pointColor}
                        strokeOpacity={isActive ? 0.9 : 0.45}
                        strokeWidth={1.5}
                      />

                      {/* Interactive dot */}
                      <circle
                        cx={x}
                        cy={y}
                        r={isActive ? 6.5 : 4.5}
                        fill={pointColor}
                        stroke="var(--bg-surface)"
                        strokeWidth={2}
                        tabIndex={0}
                        role="button"
                        aria-label={`Attempt ${idx + 1}: Score ${pt.score}, 95% CI ${pt.ciLow} to ${pt.ciHigh}`}
                        className="cursor-pointer outline-none"
                        onMouseEnter={() => setHoveredPointIdx(idx)}
                        onMouseLeave={() => setHoveredPointIdx(null)}
                        onFocus={() => setHoveredPointIdx(idx)}
                        onBlur={() => setHoveredPointIdx(null)}
                      />

                      {/* X-axis label */}
                      {showLabel && (
                        <text
                          x={x}
                          y={chartH - 12}
                          textAnchor="middle"
                          className="fill-[var(--text-secondary)] font-mono text-[10px]"
                        >
                          #{idx + 1}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Detail strip */}
            <div className="min-h-[20px] text-xs text-[var(--text-secondary)]">
              {activePoint ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Attempt #{activePoint.index + 1} ({formatShortDate(activePoint.timestampIso)})
                  </span>
                  <span>•</span>
                  <span>
                    Score <strong className="text-[var(--text-primary)]">{activePoint.score}</strong>{' '}
                    (95% CI: {activePoint.ciLow}–{activePoint.ciHigh})
                  </span>
                  <span>•</span>
                  <span>{activePoint.attempt.mode === 'exam' ? 'Exam Sim' : 'Tutor'}</span>
                  <span>•</span>
                  <span>
                    {activePoint.correctCount}/{activePoint.answeredCount} ({activePoint.accuracyPct}%)
                  </span>
                  <span>•</span>
                  <span>{formatDuration(activePoint.attempt.elapsedSeconds ?? 0)}</span>
                </div>
              ) : filteredPoints.length === 1 ? (
                'Complete another attempt to track score progression.'
              ) : (
                'Hover a point to inspect attempt details.'
              )}
            </div>
          </section>

          {/* Discipline / Category Mastery Breakdown */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Category Mastery
              </h4>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Ordered by lowest accuracy first
              </span>
            </div>

            {categoryRows.length > 0 ? (
              <div className="space-y-2.5">
                {categoryRows.map((row) => {
                  const barClass =
                    row.accuracyPct >= 75
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : row.accuracyPct >= 55
                        ? 'bg-amber-500 dark:bg-amber-400'
                        : 'bg-rose-500 dark:bg-rose-400';
                  return (
                    <div
                      key={row.key}
                      className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40 px-3.5 py-2.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {row.label}
                        </span>
                        <div className="flex items-center gap-2.5 tabular-nums text-[var(--text-secondary)]">
                          <span>
                            {row.correct}/{row.total}
                          </span>
                          <span>Avg Diff {row.avgDiff}</span>
                          <span className="min-w-[34px] text-right font-bold text-[var(--text-primary)]">
                            {row.accuracyPct}%
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={cn('h-full rounded-full transition-all duration-300', barClass)}
                          style={{ width: `${row.accuracyPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                No answered items recorded in completed attempts.
              </p>
            )}
          </section>
        </div>
      )}
    </Card>
  );
}

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardPlus,
  Clock,
  Flag,
  Gauge,
  RotateCcw,
  Target,
  XCircle,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Card } from '@/components/ui/primitives';
import {
  thetaToDifficultyEquivalent,
  thetaToScaledScore,
} from '@/lib/adaptiveEngine';
import type { AdaptiveAttemptItemRecord, AdaptiveAttemptRecord } from '@/lib/db';
import {
  BLOOM_META,
  cn,
  DISCIPLINE_COLORS,
  formatAscpBreadcrumb,
  formatDisciplineName,
} from '@/lib/utils';
import type {
  AdaptiveQuizConfig,
  ManifestData,
  PassFailBand,
  QuestionRecord,
} from '@/types/question';

export interface AdaptiveScoreReportProps {
  attempt: AdaptiveAttemptRecord;
  questionsById: Map<string, QuestionRecord>;
  manifest: ManifestData;
  adaptiveConfig: AdaptiveQuizConfig;
  onStartNew: () => void;
  onBack: () => void;
  onCreateRemediationQuiz?: (questionIds: string[], suggestedTitle: string) => Promise<void>;
}

const getBandMeta = (
  band: PassFailBand,
  passingScore: number,
): { label: string; badgeClass: string; summary: string } => {
  switch (band) {
    case 'clear_pass':
      return {
        label: 'Clear Pass',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
        summary: `95% confidence interval is entirely at or above the ${passingScore} passing threshold.`,
      };
    case 'borderline_pass':
      return {
        label: 'Borderline Pass',
        badgeClass:
          'bg-teal-50 text-teal-700 border-teal-300 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
        summary: `Point estimate is at or above ${passingScore}, though the 95% confidence interval overlaps ${passingScore}.`,
      };
    case 'borderline_fail':
      return {
        label: 'Borderline Fail',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
        summary: `Point estimate is below ${passingScore}, while the upper 95% confidence bound reaches ${passingScore}.`,
      };
    case 'clear_fail':
    default:
      return {
        label: 'Clear Fail',
        badgeClass:
          'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
        summary: `95% confidence interval is entirely below the ${passingScore} passing threshold.`,
      };
  }
};

function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

const REPORT_REVIEW_PAGE_SIZE = 50;
const REPORT_PAGINATION_THRESHOLD = 100;

export function AdaptiveScoreReport({
  attempt,
  questionsById,
  manifest,
  adaptiveConfig,
  onStartNew,
  onBack,
  onCreateRemediationQuiz,
}: AdaptiveScoreReportProps): React.ReactElement {
  const [reviewFilter, setReviewFilter] = useState<'all' | 'missed' | 'correct' | 'flagged'>('all');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('ALL');
  const [reviewPage, setReviewPage] = useState(0);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [creatingRemediation, setCreatingRemediation] = useState(false);

  const computedScore = useMemo(() => {
    if (
      attempt.finalScore !== undefined &&
      attempt.finalCiLow !== undefined &&
      attempt.finalCiHigh !== undefined &&
      attempt.finalBand
    ) {
      return {
        score: attempt.finalScore,
        ciLow: attempt.finalCiLow,
        ciHigh: attempt.finalCiHigh,
        band: attempt.finalBand,
      };
    }
    return thetaToScaledScore(
      attempt.currentTheta,
      attempt.currentSe,
      adaptiveConfig.scaleSlope,
      adaptiveConfig.passingScore,
    );
  }, [attempt, adaptiveConfig]);

  const bandMeta = getBandMeta(computedScore.band, adaptiveConfig.passingScore);

  const stats = useMemo(() => {
    const total = attempt.items.length;
    const correctCount = attempt.items.filter((i) => i.isCorrect === true).length;
    const missedIds = attempt.items.filter((i) => i.isCorrect !== true).map((i) => i.questionId);
    const flaggedCount = attempt.items.filter((i) => i.flagged).length;
    const avgDiff =
      total > 0
        ? Math.round((attempt.items.reduce((s, i) => s + i.difficulty, 0) / total) * 100) / 100
        : 0;
    const accuracyPct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    return { total, correctCount, missedIds, flaggedCount, avgDiff, accuracyPct };
  }, [attempt.items]);

  const disciplineRows = useMemo(() => {
    const byDisc = new Map<
      string,
      { total: number; correct: number; diffSum: number }
    >();
    for (const item of attempt.items) {
      const entry = byDisc.get(item.disciplineCode) ?? { total: 0, correct: 0, diffSum: 0 };
      entry.total += 1;
      if (item.isCorrect === true) entry.correct += 1;
      entry.diffSum += item.difficulty;
      byDisc.set(item.disciplineCode, entry);
    }

    return adaptiveConfig.disciplineWeights.map((w) => {
      const entry = byDisc.get(w.disciplineCode) ?? { total: 0, correct: 0, diffSum: 0 };
      const discName =
        w.label ??
        formatDisciplineName(
          manifest.disciplines[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
        );
      const actualPct =
        stats.total > 0 ? Math.round((entry.total / stats.total) * 1000) / 10 : 0;
      const accuracyPct =
        entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0;
      const avgDiff =
        entry.total > 0 ? Math.round((entry.diffSum / entry.total) * 10) / 10 : 0;
      return {
        code: w.disciplineCode,
        name: discName,
        total: entry.total,
        correct: entry.correct,
        actualPct,
        targetRange: `${w.minPct}–${w.maxPct}%`,
        accuracyPct,
        avgDiff,
      };
    });
  }, [attempt.items, adaptiveConfig.disciplineWeights, manifest.disciplines, stats.total]);

  const bloomRows = useMemo(() => {
    const order = ['RE', 'UN', 'AP', 'AN'] as const;
    return order.map((code) => {
      const matching = attempt.items.filter((i) => i.bloomLevel === code);
      const correct = matching.filter((i) => i.isCorrect === true).length;
      const pct = matching.length > 0 ? Math.round((correct / matching.length) * 100) : 0;
      return {
        code,
        label: BLOOM_META[code]?.label ?? code,
        total: matching.length,
        correct,
        pct,
      };
    });
  }, [attempt.items]);

  const difficultyTierRows = useMemo(() => {
    const tiers = [
      { label: 'Diff 1–2 (Foundational)', min: 1, max: 2 },
      { label: 'Diff 3–4 (Intermediate)', min: 3, max: 4 },
      { label: 'Diff 5–6 (Board-Ready)', min: 5, max: 6 },
      { label: 'Diff 7–10 (Advanced)', min: 7, max: 10 },
    ];
    return tiers.map((tier) => {
      const matching = attempt.items.filter(
        (i) => i.difficulty >= tier.min && i.difficulty <= tier.max,
      );
      const correct = matching.filter((i) => i.isCorrect === true).length;
      const pct = matching.length > 0 ? Math.round((correct / matching.length) * 100) : 0;
      return {
        ...tier,
        total: matching.length,
        correct,
        pct,
      };
    });
  }, [attempt.items]);

  const filteredItems = useMemo(() => {
    return attempt.items.filter((item) => {
      if (disciplineFilter !== 'ALL' && item.disciplineCode !== disciplineFilter) {
        return false;
      }
      if (reviewFilter === 'missed') return item.isCorrect !== true;
      if (reviewFilter === 'correct') return item.isCorrect === true;
      if (reviewFilter === 'flagged') return item.flagged;
      return true;
    });
  }, [attempt.items, reviewFilter, disciplineFilter]);

  const handleRemediationClick = async () => {
    if (!onCreateRemediationQuiz || stats.missedIds.length === 0 || creatingRemediation) return;
    setCreatingRemediation(true);
    try {
      const dateStr = new Date().toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      await onCreateRemediationQuiz(
        stats.missedIds,
        `${adaptiveConfig.shortLabel ?? 'ASCP MLS'} Adaptive Remediation (${dateStr})`,
      );
    } finally {
      setCreatingRemediation(false);
    }
  };

  // SVG Trajectory Chart geometry
  const chartW = 720;
  const chartH = 230;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const cutDiff = adaptiveConfig.cutDifficulty;

  const xForIndex = (idx: number, total: number) => {
    if (total <= 1) return padL + plotW / 2;
    return padL + (idx / (total - 1)) * plotW;
  };
  const yForDiff = (diffVal: number) => {
    const maxDiff = Math.max(8, ...attempt.items.map((i) => i.difficulty));
    const clamped = Math.max(1, Math.min(maxDiff, diffVal));
    const frac = (clamped - 1) / 7;
    return padT + plotH * (1 - frac);
  };

  const trajectoryGeometry = useMemo(() => {
    const items = attempt.items;
    if (items.length === 0) {
      return { linePath: '', ribbonPath: '', points: [] as Array<{ x: number; yDiff: number; yTheta: number; item: AdaptiveAttemptItemRecord }> };
    }
    const pts = items.map((item, idx) => {
      const x = xForIndex(idx, items.length);
      const yDiff = yForDiff(item.difficulty);
      const eqTheta = thetaToDifficultyEquivalent(item.thetaAfter, cutDiff);
      const yTheta = yForDiff(eqTheta);
      const eqHigh = thetaToDifficultyEquivalent(item.thetaAfter + 1.96 * item.seAfter, cutDiff);
      const eqLow = thetaToDifficultyEquivalent(item.thetaAfter - 1.96 * item.seAfter, cutDiff);
      return {
        x,
        yDiff,
        yTheta,
        yHigh: yForDiff(eqHigh),
        yLow: yForDiff(eqLow),
        item,
      };
    });

    const linePath = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yTheta.toFixed(1)}`)
      .join(' ');
    const upper = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yHigh.toFixed(1)}`).join(' ');
    const lower = [...pts]
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p.yLow.toFixed(1)}`)
      .join(' ');
    const ribbonPath = `${upper} ${lower} Z`;

    return { linePath, ribbonPath, points: pts };
  }, [attempt.items, cutDiff]);

  const hoveredPoint =
    hoveredPointIdx !== null ? trajectoryGeometry.points[hoveredPointIdx] ?? null : null;

  const passPct = (adaptiveConfig.passingScore / 999) * 100;
  const scorePct = (computedScore.score / 999) * 100;
  const ciLowPct = (computedScore.ciLow / 999) * 100;
  const ciHighPct = (computedScore.ciHigh / 999) * 100;

  const useReviewPagination = filteredItems.length > REPORT_PAGINATION_THRESHOLD;
  const totalReviewPages = useReviewPagination
    ? Math.ceil(filteredItems.length / REPORT_REVIEW_PAGE_SIZE)
    : 1;
  const safeReviewPage = Math.min(reviewPage, Math.max(0, totalReviewPages - 1));
  const visibleReviewItems = useReviewPagination
    ? filteredItems.slice(
        safeReviewPage * REPORT_REVIEW_PAGE_SIZE,
        (safeReviewPage + 1) * REPORT_REVIEW_PAGE_SIZE,
      )
    : filteredItems;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">
              <Award className="h-3.5 w-3.5" />
              Adaptive CAT Score Report
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              {attempt.mode === 'exam' ? 'Exam Simulation' : 'Adaptive Tutor'} •{' '}
              {attempt.totalQuestions} Qs
            </Badge>
          </div>
          <h2 className="text-xl font-bold text-[var(--text-primary)]">{attempt.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Button>
          <Button variant="primary" size="sm" onClick={onStartNew}>
            <RotateCcw className="h-3.5 w-3.5" />
            New Adaptive Exam
          </Button>
        </div>
      </div>

      {/* Hero Score & 95% CI Card */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Estimated Scaled Score (0–999)
            </span>
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-4xl font-extrabold tabular-nums text-[var(--text-primary)]">
                {computedScore.score}
              </span>
              <span className="text-sm font-medium text-[var(--text-secondary)] tabular-nums">
                95% CI: <strong className="text-[var(--text-primary)]">{computedScore.ciLow}–{computedScore.ciHigh}</strong>
              </span>
              <Badge className={cn('text-xs font-semibold', bandMeta.badgeClass)}>
                {bandMeta.label}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{bandMeta.summary}</p>
          </div>

          {onCreateRemediationQuiz && (
            <Button
              variant="outline"
              size="sm"
              disabled={stats.missedIds.length === 0 || creatingRemediation}
              onClick={() => void handleRemediationClick()}
            >
              <ClipboardPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              {stats.missedIds.length === 0
                ? 'No Missed Questions'
                : `Create Remediation Quiz (${stats.missedIds.length} Missed)`}
            </Button>
          )}
        </div>

        {/* 0-999 Visual Scale Bar */}
        <div className="space-y-2 pt-1">
          <div className="relative h-6 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-visible">
            {/* Pass threshold line at 400 */}
            <div
              className="absolute -top-1.5 -bottom-1.5 z-20 w-0.5 bg-slate-800 dark:bg-slate-200"
              style={{ left: `${passPct}%` }}
              title={`Passing Threshold: ${adaptiveConfig.passingScore}`}
            >
              <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap font-mono text-[10px] font-bold text-[var(--text-primary)]">
                Pass {adaptiveConfig.passingScore}
              </span>
            </div>

            {/* 95% CI range bar */}
            <div
              className={cn(
                'absolute top-1.5 bottom-1.5 rounded-full transition-all',
                computedScore.score >= adaptiveConfig.passingScore
                  ? 'bg-emerald-500/35 border border-emerald-600/60'
                  : 'bg-rose-500/35 border border-rose-600/60',
              )}
              style={{
                left: `${Math.max(0, ciLowPct)}%`,
                width: `${Math.max(1.5, ciHighPct - ciLowPct)}%`,
              }}
              title={`95% CI: ${computedScore.ciLow}–${computedScore.ciHigh}`}
            />

            {/* Point estimate marker */}
            <div
              className={cn(
                'absolute top-1/2 z-30 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow',
                computedScore.score >= adaptiveConfig.passingScore
                  ? 'bg-emerald-600'
                  : 'bg-rose-600',
              )}
              style={{ left: `${scorePct}%` }}
              title={`Estimated Score: ${computedScore.score}`}
            />
          </div>
          <div className="flex justify-between font-mono text-[10px] text-[var(--text-secondary)]">
            <span>0</span>
            <span>200</span>
            <span>400</span>
            <span>600</span>
            <span>800</span>
            <span>999</span>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
            <span className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              Raw Accuracy
            </span>
            <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {stats.correctCount} / {stats.total} ({stats.accuracyPct}%)
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
            <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              <Gauge className="h-3 w-3" />
              Mean Difficulty
            </span>
            <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {stats.avgDiff} / 10
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
            <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              <Target className="h-3 w-3" />
              Rasch θ ± SE
            </span>
            <div className="text-sm font-bold text-[var(--text-primary)] font-mono tabular-nums">
              {attempt.currentTheta.toFixed(2)} ± {attempt.currentSe.toFixed(2)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
            <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              <Clock className="h-3 w-3" />
              Time Taken
            </span>
            <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {formatDuration(attempt.elapsedSeconds)}
            </div>
          </div>
        </div>

        {/* Disclaimer */}
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <span>
            <strong>Simulated Practice Score:</strong> Calibrated to this OER question bank
            (Cut = Difficulty {adaptiveConfig.cutDifficulty} → {adaptiveConfig.passingScore}).
            This is not an official ASCP Board of Certification score.
          </span>
        </div>
      </Card>

      {/* SVG Ability & Difficulty Trajectory Chart */}
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Adaptive Ability &amp; Item Difficulty Trajectory
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Line tracks your running Rasch ability estimate (with 95% CI ribbon); dots show delivered item difficulty.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Correct
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> Incorrect
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-4 bg-indigo-600" /> Ability (θ)
            </span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full min-w-[520px] h-auto select-none"
            role="img"
            aria-label="Adaptive ability and difficulty trajectory chart"
          >
            {/* Horizontal grid lines for difficulties 1..8 */}
            {[1, 2, 3, 4, 5, 6, 7, 8].map((d) => {
              const y = yForDiff(d);
              return (
                <g key={d}>
                  <line
                    x1={padL}
                    x2={chartW - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.1}
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={10}
                    fill="currentColor"
                    opacity={0.6}
                  >
                    D{d}
                  </text>
                </g>
              );
            })}

            {/* Cut line at configured cutDifficulty */}
            <line
              x1={padL}
              x2={chartW - padR}
              y1={yForDiff(cutDiff)}
              y2={yForDiff(cutDiff)}
              stroke="#d97706"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
            <text
              x={chartW - padR - 4}
              y={yForDiff(cutDiff) - 5}
              textAnchor="end"
              fontSize={10}
              fontWeight={600}
              fill="#d97706"
            >
              Cut (D{cutDiff} / {adaptiveConfig.passingScore})
            </text>

            {/* 95% CI Ribbon */}
            {trajectoryGeometry.ribbonPath && (
              <path
                d={trajectoryGeometry.ribbonPath}
                fill="#6366f1"
                fillOpacity={0.14}
              />
            )}

            {/* Ability Trajectory Line */}
            {trajectoryGeometry.linePath && (
              <path
                d={trajectoryGeometry.linePath}
                fill="none"
                stroke="#4f46e5"
                strokeWidth={2}
              />
            )}

            {/* Item Difficulty Dots */}
            {trajectoryGeometry.points.map((pt, idx) => (
              <circle
                key={pt.item.questionId}
                cx={pt.x}
                cy={pt.yDiff}
                r={hoveredPointIdx === idx ? 5.5 : 3.5}
                fill={
                  pt.item.isCorrect === true
                    ? '#059669'
                    : pt.item.isCorrect === false
                      ? '#e11d48'
                      : '#64748b'
                }
                stroke="#ffffff"
                strokeWidth={1}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredPointIdx(idx)}
                onMouseLeave={() => setHoveredPointIdx(null)}
              />
            ))}

            {/* X-axis labels */}
            <text x={padL} y={chartH - 8} fontSize={10} fill="currentColor" opacity={0.6}>
              Q1
            </text>
            {attempt.items.length > 1 && (
              <text
                x={chartW - padR}
                y={chartH - 8}
                textAnchor="end"
                fontSize={10}
                fill="currentColor"
                opacity={0.6}
              >
                Q{attempt.items.length}
              </text>
            )}
          </svg>
        </div>

        {hoveredPoint && (
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">
              Q{hoveredPoint.item.index + 1}
            </strong>{' '}
            • {hoveredPoint.item.disciplineCode} • Diff {hoveredPoint.item.difficulty} (
            {hoveredPoint.item.bloomLevel}) •{' '}
            {hoveredPoint.item.isCorrect ? 'Correct' : 'Incorrect'} • Running Score:{' '}
            <strong className="text-[var(--text-primary)]">
              {hoveredPoint.item.scaledAfter}
            </strong>{' '}
            ({hoveredPoint.item.ciLowAfter}–{hoveredPoint.item.ciHighAfter})
          </div>
        )}
      </Card>

      {/* Per-Discipline & Bloom/Difficulty Breakdown */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {adaptiveConfig.shortLabel ?? 'ASCP MLS'} Discipline Mastery
          </h3>
          <div className="space-y-2.5">
            {disciplineRows.map((row) => (
              <div key={row.code} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        'rounded border px-1.5 py-0.5 text-[10px] font-bold',
                        DISCIPLINE_COLORS[row.code] ??
                          DISCIPLINE_COLORS[row.code.split('_')[0]] ??
                          'bg-slate-100 text-slate-700 border-slate-300',
                      )}
                    >
                      {row.code.includes('_') ? row.code.split('_')[0] : row.code}
                    </span>
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {row.name}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                    {row.correct}/{row.total} ({row.accuracyPct}%) • {row.actualPct}% (Target{' '}
                    {row.targetRange})
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      row.accuracyPct >= 75
                        ? 'bg-emerald-600'
                        : row.accuracyPct >= 55
                          ? 'bg-amber-500'
                          : 'bg-rose-500',
                    )}
                    style={{ width: `${row.total > 0 ? row.accuracyPct : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Bloom&apos;s Taxonomy Accuracy
            </h3>
            <div className="space-y-2">
              {bloomRows.map((b) => (
                <div key={b.code} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      {b.code} — {b.label}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {b.correct}/{b.total} ({b.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-500"
                      style={{ width: `${b.total > 0 ? b.pct : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[var(--border-color)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Difficulty Tier Accuracy
            </h3>
            <div className="space-y-2">
              {difficultyTierRows.map((t) => (
                <div key={t.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{t.label}</span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {t.correct}/{t.total} ({t.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-500"
                      style={{ width: `${t.total > 0 ? t.pct : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Filterable Question & Rationale Review */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Question &amp; Rationale Review ({filteredItems.length} of {attempt.items.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5">
              {(
                [
                  { id: 'all', label: `All (${attempt.items.length})` },
                  { id: 'missed', label: `Missed (${stats.missedIds.length})` },
                  { id: 'correct', label: `Correct (${stats.correctCount})` },
                  { id: 'flagged', label: `Flagged (${stats.flaggedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setReviewFilter(tab.id);
                    setReviewPage(0);
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer',
                    reviewFilter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter review by discipline"
              value={disciplineFilter}
              onChange={(e) => {
                setDisciplineFilter(e.target.value);
                setReviewPage(0);
              }}
              className="h-8 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Disciplines</option>
              {adaptiveConfig.disciplineWeights.map((w) => (
                <option key={w.disciplineCode} value={w.disciplineCode}>
                  {w.label ?? w.disciplineCode}
                </option>
              ))}
            </select>
          </div>
        </div>

        {useReviewPagination && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)] tabular-nums">
              Showing {safeReviewPage * REPORT_REVIEW_PAGE_SIZE + 1}–
              {Math.min((safeReviewPage + 1) * REPORT_REVIEW_PAGE_SIZE, filteredItems.length)} of{' '}
              {filteredItems.length}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={safeReviewPage <= 0}
                onClick={() => setReviewPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <span className="font-mono text-[var(--text-primary)] tabular-nums">
                Page {safeReviewPage + 1} / {totalReviewPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={safeReviewPage >= totalReviewPages - 1}
                onClick={() => setReviewPage((p) => Math.min(totalReviewPages - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {visibleReviewItems.map((item) => {
            const q = questionsById.get(item.questionId);
            if (!q) return null;
            return (
              <div
                key={item.questionId}
                className="cv-auto-card rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
                      Q{item.index + 1}
                    </span>
                    <Badge className={cn('text-[10px]', DISCIPLINE_COLORS[q.disciplineCode])}>
                      {q.disciplineCode}
                    </Badge>
                    <Badge className={cn('text-[10px]', BLOOM_META[q.bloomLevel]?.className)}>
                      {q.bloomLevel}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      Diff {q.difficulty}
                    </Badge>
                    {item.flagged && (
                      <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">
                        <Flag className="h-3 w-3" />
                        Flagged
                      </Badge>
                    )}
                  </div>

                  {item.isCorrect ? (
                    <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Correct
                    </Badge>
                  ) : (
                    <Badge className="bg-rose-50 text-rose-700 border-rose-200 text-xs">
                      <XCircle className="h-3.5 w-3.5" />
                      {item.selectedOption ? 'Incorrect' : 'Unanswered'}
                    </Badge>
                  )}
                </div>

                <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                  <FormattedText text={q.questionText} />
                </p>

                <div className="space-y-1.5">
                  {q.options.map((opt) => {
                    const isSelected = item.selectedOption === opt.label;
                    const isCorrectOpt = opt.weight === 100;
                    return (
                      <div
                        key={opt.label}
                        className={cn(
                          'rounded-lg border px-3 py-2 text-xs',
                          isCorrectOpt
                            ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200'
                            : isSelected
                              ? 'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 text-rose-950 dark:text-rose-200'
                              : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
                        )}
                      >
                        <div className="flex items-start gap-2.5">
                          {isCorrectOpt ? (
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                              aria-hidden="true"
                            />
                          ) : isSelected ? (
                            <XCircle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                              aria-hidden="true"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[var(--border-color)] bg-[var(--bg-surface)]"
                            />
                          )}
                          <div className="flex-1 flex flex-wrap items-start justify-between gap-2">
                            <span className="min-w-0 flex-1 font-medium">
                              <FormattedText text={opt.text} />
                            </span>
                            {(isCorrectOpt || isSelected) && (
                              <span className="inline-flex shrink-0 items-center gap-1.5">
                                {isCorrectOpt && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                                    Correct answer
                                  </span>
                                )}
                                {isSelected && (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium',
                                      isCorrectOpt
                                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                        : 'border-rose-300 dark:border-rose-700 bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300',
                                    )}
                                  >
                                    Your answer
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                        {opt.feedback && (
                          <p className="mt-1 pl-6 opacity-90 leading-relaxed">
                            <FormattedText text={opt.feedback} />
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="text-[11px] text-[var(--text-secondary)]">
                  <strong>Topic Path:</strong> {formatAscpBreadcrumb(q.ascpPath)}
                  {q.hint && (
                    <>
                      {' '}
                      • <strong>Hint:</strong> <FormattedText text={q.hint} />
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

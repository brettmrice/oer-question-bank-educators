import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Download,
  Flame,
  Printer,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import type { LearnerAttemptRecord } from '@/lib/db';
import {
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  type GlobalBenchmarkSummary,
  type QuestionBenchmark,
} from '@/lib/learnerApi';
import { getLearnerHotspotTag } from '@/lib/psychometrics';
import {
  computeLearnerStats,
  exportLearnerTranscriptCsv,
  type StatsKindFilter,
  type StatsVisibilityFilter,
} from '@/lib/learnerStatsEngine';
import { cn } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

type TimeUnit = 'days' | 'weeks' | 'months' | 'years';

const UNIT_DAY_MULTIPLIER: Record<TimeUnit, number> = {
  days: 1,
  weeks: 7,
  months: 30,
  years: 365,
};

const UNIT_PRESETS: Record<TimeUnit, ReadonlyArray<number>> = {
  days: [7, 14, 30, 90],
  weeks: [1, 2, 4, 8],
  months: [1, 3, 6, 12],
  years: [1, 2, 3, 5],
};

function resolveRangeDays(unit: TimeUnit, preset: string, customRaw: string): number {
  const count =
    preset === 'custom'
      ? (() => {
          const parsed = Math.floor(Number(customRaw));
          return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
        })()
      : Number(preset);
  return Math.min(36500, count * UNIT_DAY_MULTIPLIER[unit]);
}

type PrintSectionId = 'kpis' | 'disciplines' | 'trend' | 'bloomDifficulty' | 'hotspots';

const PRINT_SECTIONS: ReadonlyArray<{ id: PrintSectionId; label: string }> = [
  { id: 'kpis', label: 'Summary KPIs' },
  { id: 'disciplines', label: 'Discipline Mastery & Benchmarks' },
  { id: 'trend', label: 'Longitudinal Score Trend' },
  { id: 'bloomDifficulty', label: 'Bloom & Difficulty Breakdown' },
  { id: 'hotspots', label: 'Missed-Topic & Question Hotspots' },
];

const DEFAULT_PRINT_SECTIONS: Record<PrintSectionId, boolean> = {
  kpis: true,
  disciplines: true,
  trend: true,
  bloomDifficulty: true,
  hotspots: true,
};

export interface LearnerStatsViewProps {
  attempts: LearnerAttemptRecord[];
  manifest: ManifestData | null;
  benchmarks: GlobalBenchmarkSummary | null;
  dailyGoalQuestions: number;
  hasLinkedCourses?: boolean;
  learnerUserInfo?: { name: string | null; username: string } | null;
  isSignedIn?: boolean;
  hideLoginBanner?: boolean;
  githubAuthBusy?: boolean;
  onOpenSignIn?: () => void;
  onPracticeWeakTopic: (disciplineCode: string, topicCode: string) => void;
}

export function LearnerStatsView({
  attempts,
  manifest,
  benchmarks,
  dailyGoalQuestions,
  hasLinkedCourses = false,
  learnerUserInfo = null,
  isSignedIn = false,
  hideLoginBanner = false,
  githubAuthBusy = false,
  onOpenSignIn,
  onPracticeWeakTopic,
}: LearnerStatsViewProps): React.ReactElement {
  const [visibility, setVisibility] = useState<StatsVisibilityFilter>('all');
  const [kind, setKind] = useState<StatsKindFilter>('all');
  const [dateRangeDays, setDateRangeDays] = useState<number | null>(null);
  const [timeUnit, setTimeUnit] = useState<TimeUnit>('days');
  const [amountPreset, setAmountPreset] = useState<string>('30');
  const [customAmountInput, setCustomAmountInput] = useState<string>('14');
  const [hotspotBenchmarks, setHotspotBenchmarks] = useState<Record<string, QuestionBenchmark>>({});
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [guestPrintName, setGuestPrintName] = useState('');
  const [guestPrintMeta, setGuestPrintMeta] = useState('');
  const [printTimestamp, setPrintTimestamp] = useState<string | null>(null);
  const [printSections, setPrintSections] =
    useState<Record<PrintSectionId, boolean>>(DEFAULT_PRINT_SECTIONS);

  const selectedPrintSectionCount = useMemo(
    () => PRINT_SECTIONS.filter((s) => printSections[s.id]).length,
    [printSections],
  );
  const allPrintSectionsSelected = selectedPrintSectionCount === PRINT_SECTIONS.length;

  const togglePrintSection = (id: PrintSectionId) => {
    setPrintSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleAllPrintSections = () => {
    const nextValue = !allPrintSectionsSelected;
    setPrintSections({
      kpis: nextValue,
      disciplines: nextValue,
      trend: nextValue,
      bloomDifficulty: nextValue,
      hotspots: nextValue,
    });
  };

  const showAssignedOption = useMemo(
    () => hasLinkedCourses || attempts.some((a) => a.sourceType === 'assigned'),
    [hasLinkedCourses, attempts],
  );
  const effectiveKind: StatsKindFilter =
    kind === 'assigned' && !showAssignedOption ? 'all' : kind;

  const typeOptions = useMemo<ReadonlyArray<{ id: StatsKindFilter; label: string }>>(() => {
    const base: Array<{ id: StatsKindFilter; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'prebuilt', label: 'Pre-Built' },
      { id: 'custom', label: 'Custom' },
    ];
    if (showAssignedOption) {
      base.push({ id: 'assigned', label: 'Assigned' });
    }
    return base;
  }, [showAssignedOption]);

  const timeMode: 'all' | 'range' = dateRangeDays === null ? 'all' : 'range';

  const visibilitySlider = useSlidingIndicator<HTMLDivElement>(visibility);
  const typeSlider = useSlidingIndicator<HTMLDivElement>(effectiveKind, [typeOptions.length]);
  const timeSlider = useSlidingIndicator<HTMLDivElement>(timeMode, [timeUnit, amountPreset]);

  const stats = useMemo(
    () =>
      computeLearnerStats(
        attempts,
        { visibility, kind: effectiveKind, dateRangeDays },
        manifest,
        benchmarks,
      ),
    [attempts, visibility, effectiveKind, dateRangeDays, manifest, benchmarks],
  );

  useEffect(() => {
    if (stats.missedQuestions.length === 0 || !isLearnerApiConfigured()) {
      setHotspotBenchmarks({});
      return;
    }
    let cancelled = false;
    void fetchQuestionBenchmarks(stats.missedQuestions.map((q) => q.questionId))
      .then((res) => {
        if (!cancelled) setHotspotBenchmarks(res.questions);
      })
      .catch(() => {
        if (!cancelled) setHotspotBenchmarks({});
      });
    return () => {
      cancelled = true;
    };
  }, [stats.missedQuestions]);

  const handleDownloadCsv = () => {
    const csv = exportLearnerTranscriptCsv(attempts);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mlsascp-learner-transcript-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const triggerBrowserPrint = () => {
    setPrintTimestamp(new Date().toLocaleDateString());
    window.setTimeout(() => {
      window.print();
    }, 0);
  };

  const handlePrintClick = () => {
    setPrintModalOpen(true);
  };

  useEffect(() => {
    if (!printModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPrintModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [printModalOpen]);

  const activeFiltersSummary = useMemo(() => {
    const visLabel =
      visibility === 'private' ? 'Private' : visibility === 'shared' ? 'Shared' : 'All';
    const typeLabel =
      effectiveKind === 'prebuilt'
        ? 'Pre-Built'
        : effectiveKind === 'custom'
          ? 'Custom'
          : effectiveKind === 'assigned'
            ? 'Assigned'
            : 'All Types';
    let timeLabel = 'All Time';
    if (dateRangeDays !== null) {
      const count =
        amountPreset === 'custom'
          ? (() => {
              const parsed = Math.floor(Number(customAmountInput));
              return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
            })()
          : Number(amountPreset);
      const unitLabel =
        count === 1
          ? timeUnit.slice(0, -1).charAt(0).toUpperCase() + timeUnit.slice(1, -1)
          : timeUnit.charAt(0).toUpperCase() + timeUnit.slice(1);
      timeLabel = `Last ${count} ${unitLabel}`;
    }
    return `${visLabel} · ${typeLabel} · ${timeLabel}`;
  }, [visibility, effectiveKind, dateRangeDays, amountPreset, customAmountInput, timeUnit]);

  const printLearnerLine = useMemo(() => {
    const trimmedMeta = guestPrintMeta.trim();
    if (learnerUserInfo) {
      const base = learnerUserInfo.name
        ? `${learnerUserInfo.name} (@${learnerUserInfo.username})`
        : `@${learnerUserInfo.username}`;
      return trimmedMeta ? `${base} · ${trimmedMeta}` : base;
    }
    const trimmedName = guestPrintName.trim();
    if (trimmedName) {
      return trimmedMeta ? `${trimmedName} · ${trimmedMeta}` : trimmedName;
    }
    return trimmedMeta ? `Local Guest · ${trimmedMeta}` : 'Local Guest';
  }, [learnerUserInfo, guestPrintName, guestPrintMeta]);

  const goalPct = Math.min(100, Math.round((stats.todayAnsweredCount / Math.max(1, dailyGoalQuestions)) * 100));

  return (
    <div className="space-y-6 pb-20 sm:pb-6 print:space-y-4 print:pb-0">
      {/* Print-only user info row */}
      <div
        data-testid="stats-print-user-line"
        className="hidden items-center justify-between border-b border-slate-300 pb-2 text-xs text-slate-700 print:flex"
      >
        <span>
          <strong className="font-semibold text-slate-900">Learner:</strong> {printLearnerLine}
        </span>
        <span>Printed: {printTimestamp ?? new Date().toLocaleDateString()}</span>
      </div>

      {/* Centered Header & Filters Card */}
      <Card
        data-tour-id="learner-stats-root"
        className="relative mx-auto w-fit max-w-full space-y-4 px-6 py-5 text-center sm:px-8 sm:py-6 print:w-full print:space-y-1 print:border-0 print:p-0 print:shadow-none"
      >
        <div className="space-y-1 px-6 print:px-0">
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Stats &amp; Global Benchmarks
          </h1>
          <p className="mx-auto max-w-2xl text-sm text-[var(--text-secondary)] print:hidden">
            Track accuracy, pace, ASCP blueprint readiness, and anonymous peer comparisons across all attempts.
          </p>
          <p
            data-testid="stats-print-filters"
            className="hidden text-xs font-medium text-slate-600 print:block"
          >
            {activeFiltersSummary}
          </p>
        </div>

        {/* Filters — styled to match Certification Category sliding pill toggles */}
        <div className="flex flex-wrap items-center justify-center gap-3 print:hidden">
          <div
            ref={visibilitySlider.containerRef}
            role="tablist"
            aria-label="Visibility filter"
            className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
          >
            <SlidingPillIndicator
              style={visibilitySlider.indicatorStyle}
              animated={visibilitySlider.isAnimated}
              className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
            />
            {(['all', 'private', 'shared'] as StatsVisibilityFilter[]).map((v) => {
              const isActive = visibility === v;
              return (
                <button
                  key={v}
                  ref={visibilitySlider.setItemRef(v)}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setVisibility(v)}
                  className={cn(
                    'relative z-10 rounded-lg px-3 py-1 text-xs font-semibold capitalize transition-colors cursor-pointer',
                    isActive
                      ? cn(
                          'text-[var(--cream-text)]',
                          !visibilitySlider.hasIndicator &&
                            'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                        )
                      : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {v}
                </button>
              );
            })}
          </div>

          <div
            ref={typeSlider.containerRef}
            role="tablist"
            aria-label="Assessment type filter"
            className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
          >
            <SlidingPillIndicator
              style={typeSlider.indicatorStyle}
              animated={typeSlider.isAnimated}
              className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
            />
            {typeOptions.map((opt) => {
              const isActive = effectiveKind === opt.id;
              return (
                <button
                  key={opt.id}
                  ref={typeSlider.setItemRef(opt.id)}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setKind(opt.id)}
                  className={cn(
                    'relative z-10 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer',
                    isActive
                      ? cn(
                          'text-[var(--cream-text)]',
                          !typeSlider.hasIndicator &&
                            'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                        )
                      : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div
            ref={timeSlider.containerRef}
            role="tablist"
            aria-label="Time range filter"
            className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
          >
            <SlidingPillIndicator
              style={timeSlider.indicatorStyle}
              animated={timeSlider.isAnimated}
              className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
            />
            <button
              ref={timeSlider.setItemRef('all')}
              type="button"
              role="tab"
              aria-selected={timeMode === 'all'}
              onClick={() => setDateRangeDays(null)}
              className={cn(
                'relative z-10 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer',
                timeMode === 'all'
                  ? cn(
                      'text-[var(--cream-text)]',
                      !timeSlider.hasIndicator &&
                        'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                    )
                  : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
              )}
            >
              All
            </button>
            <div
              ref={timeSlider.setItemRef('range')}
              className={cn(
                'relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-0.5 text-xs font-semibold transition-colors',
                timeMode === 'range'
                  ? cn(
                      'text-[var(--cream-text)]',
                      !timeSlider.hasIndicator &&
                        'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                    )
                  : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={timeMode === 'range'}
                onClick={() =>
                  setDateRangeDays(resolveRangeDays(timeUnit, amountPreset, customAmountInput))
                }
                className="cursor-pointer focus:outline-none"
              >
                Last
              </button>
              <select
                aria-label="Days preset"
                value={amountPreset}
                onChange={(e) => {
                  const nextPreset = e.target.value;
                  setAmountPreset(nextPreset);
                  setDateRangeDays(resolveRangeDays(timeUnit, nextPreset, customAmountInput));
                }}
                className="h-6 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 text-xs font-semibold text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none cursor-pointer"
              >
                {UNIT_PRESETS[timeUnit].map((n) => (
                  <option key={n} value={String(n)}>
                    {n}
                  </option>
                ))}
                <option value="custom">Custom</option>
              </select>
              {amountPreset === 'custom' && (
                <input
                  type="number"
                  min={1}
                  max={3650}
                  aria-label="Custom days"
                  value={customAmountInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setCustomAmountInput(nextVal);
                    setDateRangeDays(resolveRangeDays(timeUnit, 'custom', nextVal));
                  }}
                  className="h-6 w-14 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              )}
              <select
                aria-label="Time unit"
                value={timeUnit}
                onChange={(e) => {
                  const nextUnit = e.target.value as TimeUnit;
                  const nextPreset =
                    amountPreset !== 'custom' &&
                    !UNIT_PRESETS[nextUnit].includes(Number(amountPreset))
                      ? String(UNIT_PRESETS[nextUnit][0])
                      : amountPreset;
                  setTimeUnit(nextUnit);
                  setAmountPreset(nextPreset);
                  setDateRangeDays(resolveRangeDays(nextUnit, nextPreset, customAmountInput));
                }}
                className="h-6 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 text-xs font-semibold text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none cursor-pointer"
              >
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
                <option value="years">Years</option>
              </select>
            </div>
          </div>
        </div>
      </Card>

      {/* KPI Hero Row */}
      <div
        data-testid="stats-section-kpis"
        className={cn(
          'grid gap-4 sm:grid-cols-2 lg:grid-cols-4',
          !printSections.kpis && 'print:hidden',
        )}
      >
        <Card className="p-5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Overall Accuracy</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-[var(--text-primary)]">
              {stats.overallAccuracyPct}%
            </span>
            {stats.overallPeerDelta !== null && (
              <span
                className={cn(
                  'text-xs font-semibold',
                  stats.overallPeerDelta >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
                )}
              >
                {stats.overallPeerDelta >= 0 ? '+' : ''}
                {stats.overallPeerDelta}% vs peers
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {stats.totalCorrect} / {stats.totalQuestionsAnswered} questions
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Flame className="h-3.5 w-3.5 text-amber-500" />
            Study Streak &amp; Goal
          </div>
          <div className="mt-1 text-3xl font-extrabold text-[var(--text-primary)]">
            {stats.studyStreakDays}d
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
            <div className="h-full bg-indigo-600 transition-all" style={{ width: `${goalPct}%` }} />
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
            Today: {stats.todayAnsweredCount} / {dailyGoalQuestions} Qs
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Clock className="h-3.5 w-3.5 text-indigo-500" />
            Avg Pace
          </div>
          <div className="mt-1 text-3xl font-extrabold text-[var(--text-primary)]">
            {stats.avgSecondsPerQuestion}s
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            Right: {stats.correctAvgSeconds}s • Missed: {stats.incorrectAvgSeconds}s
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            Mastery / Adaptive
          </div>
          <div className="mt-1 text-3xl font-extrabold text-[var(--text-primary)]">
            {stats.latestAdaptiveScore !== null ? Math.round(stats.latestAdaptiveScore) : stats.uniqueQuestionsMastered}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {stats.latestAdaptiveScore !== null
              ? 'Latest adaptive scaled score'
              : `of ${stats.uniqueQuestionsSeen} unique seen`}
          </div>
        </Card>
      </div>

      {/* Discipline Mastery vs Global Benchmarks */}
      <Card
        data-testid="stats-section-disciplines"
        className={cn('space-y-4 p-6', !printSections.disciplines && 'print:hidden')}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Discipline Mastery vs. Global Peer Benchmarks
          </h2>
          <Badge variant="outline" className="text-[10px]">
            Min sample n={benchmarks?.minSample ?? 10}
          </Badge>
        </div>

        {stats.disciplines.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Complete an assessment to see your discipline breakdown and peer comparisons.
          </p>
        ) : (
          <div className="space-y-4">
            {stats.disciplines.map((d) => (
              <div key={d.disciplineCode} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {d.disciplineName} ({d.answered} Qs)
                  </span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-bold text-[var(--text-primary)]">{d.accuracyPct}%</span>
                    {d.peerMeanPct !== null ? (
                      <span className="text-[var(--text-secondary)]">
                        Peer {d.peerMeanPct}% (n={d.peerAttemptCount})
                      </span>
                    ) : (
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Peer data collecting
                      </span>
                    )}
                  </div>
                </div>
                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${d.accuracyPct}%` }}
                  />
                  {d.peerMeanPct !== null && (
                    <div
                      title={`Global Peer Mean: ${d.peerMeanPct}%`}
                      className="absolute top-0 h-full w-0.5 bg-amber-500"
                      style={{ left: `${d.peerMeanPct}%` }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Longitudinal Score Trend (SVG) */}
      {stats.trend.length >= 2 && (
        <Card
          data-testid="stats-section-trend"
          className={cn('space-y-3 p-6', !printSections.trend && 'print:hidden')}
        >
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Longitudinal Score Trend
          </h2>
          <svg viewBox="0 0 600 160" className="h-40 w-full overflow-visible">
            {[0, 25, 50, 75, 100].map((yVal) => {
              const y = 140 - (yVal / 100) * 120;
              return (
                <g key={yVal}>
                  <line
                    x1={32}
                    x2={590}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    className="text-[var(--border-color)]"
                    strokeDasharray="3 3"
                  />
                  <text x={4} y={y + 3} className="fill-[var(--text-secondary)] text-[9px]">
                    {yVal}%
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke="#4A6A9E"
              strokeWidth={2.5}
              points={stats.trend
                .map((pt, idx) => {
                  const x = 36 + (idx / Math.max(1, stats.trend.length - 1)) * 548;
                  const y = 140 - (Math.max(0, Math.min(100, pt.scorePct)) / 100) * 120;
                  return `${x},${y}`;
                })
                .join(' ')}
            />
            {stats.trend.map((pt, idx) => {
              const x = 36 + (idx / Math.max(1, stats.trend.length - 1)) * 548;
              const y = 140 - (Math.max(0, Math.min(100, pt.scorePct)) / 100) * 120;
              return (
                <circle key={pt.attemptId} cx={x} cy={y} r={3.5} fill="#2E4773">
                  <title>{`${pt.title}: ${pt.scorePct}%`}</title>
                </circle>
              );
            })}
          </svg>
        </Card>
      )}

      {/* Bloom & Difficulty + Hotspots */}
      <div
        className={cn(
          'grid gap-6 lg:grid-cols-2',
          !printSections.bloomDifficulty && !printSections.hotspots && 'print:hidden',
        )}
      >
        <Card
          data-testid="stats-section-bloomDifficulty"
          className={cn('space-y-4 p-6', !printSections.bloomDifficulty && 'print:hidden')}
        >
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Bloom&apos;s Taxonomy &amp; Difficulty
          </h2>
          <div className="space-y-2.5">
            {stats.byBloom.map((b) => (
              <div key={b.key} className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-primary)]">{b.label}</span>
                <div className="flex items-center gap-2">
                  <div className="h-2 w-28 overflow-hidden rounded-full bg-[var(--bg-primary)]">
                    <div className="h-full bg-indigo-500" style={{ width: `${b.accuracyPct}%` }} />
                  </div>
                  <span className="w-10 text-right font-mono font-semibold">{b.accuracyPct}%</span>
                </div>
              </div>
            ))}
          </div>
          {stats.byDifficulty.length > 0 && (
            <div className="border-t border-[var(--border-color)] pt-3">
              <div className="grid grid-cols-5 gap-2 text-center">
                {stats.byDifficulty.map((d) => (
                  <div key={d.key} className="rounded-lg bg-[var(--bg-primary)] p-2">
                    <div className="text-[10px] text-[var(--text-secondary)]">{d.label}</div>
                    <div className="text-sm font-bold text-[var(--text-primary)]">{d.accuracyPct}%</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card
          data-testid="stats-section-hotspots"
          className={cn('space-y-4 p-6', !printSections.hotspots && 'print:hidden')}
        >
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-rose-500" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Missed-Question Hotspots
            </h2>
          </div>
          {stats.hotspots.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">No missed-topic hotspots yet.</p>
          ) : (
            <div className="space-y-2">
              {stats.hotspots.map((h) => (
                <div
                  key={h.topicCode}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {h.topicName}
                    </div>
                    <div className="text-[var(--text-secondary)]">
                      {h.missed} missed of {h.answered} ({h.accuracyPct}%)
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onPracticeWeakTopic(h.disciplineCode, h.topicCode)}
                  >
                    Drill
                  </Button>
                </div>
              ))}
            </div>
          )}

          {stats.missedQuestions.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Most-Missed Questions
              </div>
              <div className="space-y-1.5">
                {stats.missedQuestions.map((q) => {
                  const bench = hotspotBenchmarks[q.questionId];
                  const hasGlobal = Boolean(
                    bench && !bench.insufficientSample && typeof bench.correctPct === 'number',
                  );
                  const tag =
                    hasGlobal && typeof bench?.correctPct === 'number'
                      ? getLearnerHotspotTag(bench.correctPct)
                      : null;
                  return (
                    <div
                      key={q.questionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)]/80 bg-[var(--bg-primary)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-[var(--text-primary)]">
                            {q.questionId}
                          </span>
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            {q.topicName}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                          Missed {q.timesMissed} of {q.timesSeen} ({q.accuracyPct}%)
                        </div>
                      </div>
                      {hasGlobal && tag && bench && (
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px] tabular-nums',
                            tag.tone === 'high_yield'
                              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                              : tag.tone === 'hard'
                                ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                                : 'text-[var(--text-secondary)]',
                          )}
                        >
                          {tag.label} — {bench.correctPct}% global
                        </Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      </div>

      {!isSignedIn && !hideLoginBanner && (
        <div className="flex justify-center print:hidden">
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 shadow-xs dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <span>Not signed in — sign in to sync progress and track trends in Stats.</span>
            <LocalOnlyGitHubButton
              onClick={onOpenSignIn}
              githubAuthBusy={githubAuthBusy}
            />
          </div>
        </div>
      )}
      {/* Floating Bottom-Right Export / Print Dock */}
      <div
        data-tour-id="learner-stats-export"
        className="fixed bottom-20 right-4 z-30 flex items-center gap-1.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface-blur)] p-1.5 shadow-lg backdrop-blur-md sm:bottom-4 print:hidden"
      >
        <Button variant="ghost" size="sm" onClick={handleDownloadCsv} className="gap-1.5 rounded-xl">
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </Button>
        <Button variant="ghost" size="sm" onClick={handlePrintClick} className="gap-1.5 rounded-xl">
          <Printer className="h-3.5 w-3.5" />
          Print Report
        </Button>
      </div>

      {/* Print Info Modal for signed-out learners */}
      {printModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Print Report Details"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setPrintModalOpen(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (selectedPrintSectionCount === 0) return;
              setPrintModalOpen(false);
              triggerBrowserPrint();
            }}
            className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Print Report Details
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Customize learner details and sections included in the printed report.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {learnerUserInfo ? (
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  Signed in as{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {learnerUserInfo.name
                      ? `${learnerUserInfo.name} (@${learnerUserInfo.username})`
                      : `@${learnerUserInfo.username}`}
                  </strong>
                </div>
              ) : (
                <div className="space-y-1">
                  <label
                    htmlFor="print-learner-name"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Name
                  </label>
                  <Input
                    id="print-learner-name"
                    value={guestPrintName}
                    onChange={(e) => setGuestPrintName(e.target.value)}
                    placeholder="Enter your name"
                    autoFocus
                  />
                </div>
              )}
              <div className="space-y-1">
                <label
                  htmlFor="print-learner-meta"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Student ID / Course <span className="text-[var(--text-secondary)]">(optional)</span>
                </label>
                <Input
                  id="print-learner-meta"
                  value={guestPrintMeta}
                  onChange={(e) => setGuestPrintMeta(e.target.value)}
                  placeholder="Optional ID or course"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Sections to Print
                </span>
                <button
                  type="button"
                  onClick={toggleAllPrintSections}
                  className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
                >
                  {allPrintSectionsSelected ? 'Select none' : 'Select all'}
                </button>
              </div>
              <div className="divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40">
                {PRINT_SECTIONS.map((section) => {
                  const checked = printSections[section.id];
                  return (
                    <button
                      key={section.id}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => togglePrintSection(section.id)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--cream-surface-soft)] first:rounded-t-xl last:rounded-b-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <span>{section.label}</span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                          checked
                            ? 'bg-indigo-600'
                            : 'bg-slate-300 dark:bg-slate-600',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform',
                            checked ? 'translate-x-3.5' : 'translate-x-0.5',
                          )}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {learnerUserInfo ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPrintModalOpen(false)}
                >
                  Cancel
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={selectedPrintSectionCount === 0}
                  onClick={() => {
                    setGuestPrintName('');
                    setGuestPrintMeta('');
                    setPrintModalOpen(false);
                    triggerBrowserPrint();
                  }}
                >
                  Skip &amp; Print
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={selectedPrintSectionCount === 0}
                className="gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Report
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Button, Card } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import { LearnerStatsSections } from '@/learner/stats/LearnerStatsSections';
import { PrintReportModal } from '@/learner/stats/PrintReportModal';
import {
  DEFAULT_PRINT_SECTIONS,
  formatActiveFiltersSummary,
  formatPrintLearnerLine,
  PRINT_SECTIONS,
  resolveRangeDays,
  UNIT_PRESETS,
  type PrintSectionId,
  type TimeUnit,
} from '@/learner/stats/statsHelpers';
import type { LearnerAttemptRecord } from '@/lib/db';
import { triggerTextDownload } from '@/lib/exporters/download';
import {
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  type GlobalBenchmarkSummary,
  type QuestionBenchmark,
} from '@/lib/learnerApi';
import {
  computeLearnerStats,
  exportLearnerTranscriptCsv,
  type StatsKindFilter,
  type StatsVisibilityFilter,
} from '@/lib/learnerStatsEngine';
import { cn } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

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
    triggerTextDownload(
      csv,
      `mlsascp-learner-transcript-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;',
    );
  };

  const triggerBrowserPrint = () => {
    setPrintTimestamp(new Date().toLocaleDateString());
    window.setTimeout(() => {
      window.print();
    }, 0);
  };

  const activeFiltersSummary = useMemo(
    () =>
      formatActiveFiltersSummary({
        visibility,
        effectiveKind,
        dateRangeDays,
        amountPreset,
        customAmountInput,
        timeUnit,
      }),
    [visibility, effectiveKind, dateRangeDays, amountPreset, customAmountInput, timeUnit],
  );

  const printLearnerLine = useMemo(
    () =>
      formatPrintLearnerLine({
        learnerUserInfo,
        guestPrintName,
        guestPrintMeta,
      }),
    [learnerUserInfo, guestPrintName, guestPrintMeta],
  );

  const goalPct = Math.min(
    100,
    Math.round((stats.todayAnsweredCount / Math.max(1, dailyGoalQuestions)) * 100),
  );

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

        {/* Filters */}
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

      <LearnerStatsSections
        stats={stats}
        benchmarks={benchmarks}
        dailyGoalQuestions={dailyGoalQuestions}
        goalPct={goalPct}
        hotspotBenchmarks={hotspotBenchmarks}
        printSections={printSections}
        onPracticeWeakTopic={onPracticeWeakTopic}
      />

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
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setPrintModalOpen(true)}
          className="gap-1.5 rounded-xl"
        >
          <Printer className="h-3.5 w-3.5" />
          Print Report
        </Button>
      </div>

      <PrintReportModal
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        learnerUserInfo={learnerUserInfo}
        guestPrintName={guestPrintName}
        onGuestPrintNameChange={setGuestPrintName}
        guestPrintMeta={guestPrintMeta}
        onGuestPrintMetaChange={setGuestPrintMeta}
        printSections={printSections}
        selectedPrintSectionCount={selectedPrintSectionCount}
        allPrintSectionsSelected={allPrintSectionsSelected}
        onToggleSection={togglePrintSection}
        onToggleAllSections={toggleAllPrintSections}
        onSkipAndPrint={() => {
          setGuestPrintName('');
          setGuestPrintMeta('');
          setPrintModalOpen(false);
          triggerBrowserPrint();
        }}
        onSubmitPrint={() => {
          setPrintModalOpen(false);
          triggerBrowserPrint();
        }}
      />
    </div>
  );
}

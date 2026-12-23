import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Download,
  Flame,
  Printer,
  Target,
  TrendingUp,
} from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Badge, Button, Card } from '@/components/ui/primitives';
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

export interface LearnerStatsViewProps {
  attempts: LearnerAttemptRecord[];
  manifest: ManifestData | null;
  benchmarks: GlobalBenchmarkSummary | null;
  dailyGoalQuestions: number;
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
  isSignedIn = false,
  hideLoginBanner = false,
  githubAuthBusy = false,
  onOpenSignIn,
  onPracticeWeakTopic,
}: LearnerStatsViewProps): React.ReactElement {
  const [visibility, setVisibility] = useState<StatsVisibilityFilter>('all');
  const [kind, setKind] = useState<StatsKindFilter>('all');
  const [dateRangeDays, setDateRangeDays] = useState<number | null>(null);
  const [hotspotBenchmarks, setHotspotBenchmarks] = useState<Record<string, QuestionBenchmark>>({});

  const stats = useMemo(
    () => computeLearnerStats(attempts, { visibility, kind, dateRangeDays }, manifest, benchmarks),
    [attempts, visibility, kind, dateRangeDays, manifest, benchmarks],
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

  const goalPct = Math.min(100, Math.round((stats.todayAnsweredCount / Math.max(1, dailyGoalQuestions)) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Stats &amp; Global Benchmarks
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Track accuracy, pace, ASCP blueprint readiness, and anonymous peer comparisons across all attempts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleDownloadCsv} className="gap-1.5">
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5 text-xs">
          {(['all', 'private', 'shared'] as StatsVisibilityFilter[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVisibility(v)}
              className={cn(
                'rounded-md px-2.5 py-1 capitalize',
                visibility === v
                  ? 'bg-indigo-600 font-medium text-white'
                  : 'text-[var(--text-secondary)]',
              )}
            >
              {v}
            </button>
          ))}
        </div>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as StatsKindFilter)}
          className="h-8 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">All types</option>
          <option value="assigned">Assigned</option>
          <option value="prebuilt">Pre-built</option>
          <option value="custom">Custom</option>
          <option value="adaptive">Adaptive</option>
        </select>
        <select
          value={dateRangeDays === null ? 'all' : String(dateRangeDays)}
          onChange={(e) => setDateRangeDays(e.target.value === 'all' ? null : Number(e.target.value))}
          className="h-8 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">All time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
      </div>

      {/* KPI Hero Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
      <Card className="space-y-4 p-6">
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
        <Card className="space-y-3 p-6">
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
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-6">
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

        <Card className="space-y-4 p-6">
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
    </div>
  );
}

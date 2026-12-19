import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CalendarClock,
  CheckCircle2,
  Clock,
  GraduationCap,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { LearnerAttemptRecord } from '@/lib/db';
import type {
  GlobalBenchmarkSummary,
  LearnerEnrollment,
  RemoteAssignment,
} from '@/lib/learnerApi';
import type { PreBuiltQuizSummary } from '@/types/question';

export interface AssessmentsHubViewProps {
  prebuilts: PreBuiltQuizSummary[];
  enrollments: LearnerEnrollment[];
  attempts: LearnerAttemptRecord[];
  benchmarks: GlobalBenchmarkSummary | null;
  dueReviewCount: number;
  missedCount: number;
  bookmarkCount: number;
  weakestTopicLabel: string | null;
  onStartPrebuilt: (quiz: PreBuiltQuizSummary, mode: 'tutor' | 'exam') => void;
  onStartAdaptive: (quiz: PreBuiltQuizSummary) => void;
  onStartAssignment: (assignment: RemoteAssignment, courseTitle: string) => void;
  onQuickStartMode: (mode: 'spaced_repetition' | 'missed' | 'weakest' | 'bookmarks') => void;
  onOpenBuildTab: () => void;
  onOpenEducatorsTab: () => void;
}

export function AssessmentsHubView({
  prebuilts,
  enrollments,
  attempts,
  benchmarks,
  dueReviewCount,
  missedCount,
  bookmarkCount,
  weakestTopicLabel,
  onStartPrebuilt,
  onStartAdaptive,
  onStartAssignment,
  onQuickStartMode,
  onOpenBuildTab,
  onOpenEducatorsTab,
}: AssessmentsHubViewProps): React.ReactElement {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'static' | 'adaptive'>('all');

  const assignmentRows = useMemo(() => {
    const out: Array<{ courseTitle: string; educatorLogin: string; assignment: RemoteAssignment; usedAttempts: number; bestScore: number | null }> = [];
    for (const enr of enrollments) {
      for (const asg of enr.assignments) {
        const matching = attempts.filter(
          (a) => a.assignmentId === asg.id && a.status === 'completed',
        );
        const bestScore =
          matching.length > 0
            ? Math.max(...matching.map((m) => m.scorePct ?? 0))
            : null;
        out.push({
          courseTitle: enr.courseTitle,
          educatorLogin: enr.educatorLogin,
          assignment: asg,
          usedAttempts: matching.length,
          bestScore,
        });
      }
    }
    return out;
  }, [enrollments, attempts]);

  const filteredPrebuilts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prebuilts.filter((p) => {
      const isAdaptive = p.kind === 'adaptive';
      if (kindFilter === 'adaptive' && !isAdaptive) return false;
      if (kindFilter === 'static' && isAdaptive) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [prebuilts, search, kindFilter]);

  return (
    <div className="space-y-8">
      {/* Quick-Start Smart Study Strip */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Assessment Hub
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Complete assigned quizzes, curated pre-built assessments, or build targeted study sets.
            </p>
          </div>
          <Button onClick={onOpenBuildTab} className="gap-1.5">
            <Sparkles className="h-4 w-4" />
            Build Custom Assessment
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onQuickStartMode('spaced_repetition')}
            className="flex items-start gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-indigo-400 hover:shadow-sm"
          >
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              <RefreshCw className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)]">Spaced Repetition</div>
              <div className="mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                {dueReviewCount} due
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Questions ready to review
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onQuickStartMode('missed')}
            className="flex items-start gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-rose-400 hover:shadow-sm"
          >
            <div className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              <AlertCircle className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)]">Retry Missed</div>
              <div className="mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                {missedCount} items
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Target previous misses
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onQuickStartMode('weakest')}
            className="flex items-start gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-amber-400 hover:shadow-sm"
          >
            <div className="rounded-lg bg-amber-50 p-2 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              <Target className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)]">Weakest Areas</div>
              <div className="mt-0.5 truncate text-sm font-bold text-[var(--text-primary)]">
                {weakestTopicLabel ?? 'Auto-detect'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Smart remediation drill
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onQuickStartMode('bookmarks')}
            className="flex items-start gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-emerald-400 hover:shadow-sm"
          >
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Bookmark className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)]">Bookmarked Deck</div>
              <div className="mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                {bookmarkCount} saved
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Practice flagged favorites
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Educator-Assigned Assessments */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              Assigned by Educator
            </h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onOpenEducatorsTab}>
            Manage Courses
          </Button>
        </div>

        {assignmentRows.length === 0 ? (
          <Card className="p-5 text-sm text-[var(--text-secondary)]">
            No educator assignments yet. Link your account to an educator&apos;s course using an invite
            code in <button type="button" onClick={onOpenEducatorsTab} className="font-medium text-indigo-600 underline dark:text-indigo-400">My Educators</button>.
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {assignmentRows.map(({ courseTitle, assignment, usedAttempts, bestScore }) => {
              const limitReached =
                assignment.maxAttempts !== null && usedAttempts >= assignment.maxAttempts;
              return (
                <Card key={assignment.id} className="flex flex-col justify-between gap-4 p-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{courseTitle}</Badge>
                      <Badge>{assignment.mode === 'exam' ? 'Exam Mode' : 'Tutor Mode'}</Badge>
                      <Badge variant="accent" className="text-[10px]">
                        Auto-shared on submit
                      </Badge>
                    </div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                      {assignment.title}
                    </h3>
                    {assignment.description && (
                      <p className="text-xs text-[var(--text-secondary)]">{assignment.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {usedAttempts}
                        {assignment.maxAttempts ? ` / ${assignment.maxAttempts}` : ''} attempts
                      </span>
                      {assignment.timeLimitSeconds && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {Math.round(assignment.timeLimitSeconds / 60)} min
                        </span>
                      )}
                      {assignment.dueAt && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          Due {new Date(assignment.dueAt).toLocaleDateString()}
                        </span>
                      )}
                      {bestScore !== null && (
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Best: {bestScore.toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      disabled={limitReached}
                      onClick={() => onStartAssignment(assignment, courseTitle)}
                      className="gap-1.5"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {limitReached ? 'Attempts Complete' : usedAttempts > 0 ? 'Reattempt' : 'Start Assignment'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Pre-Built Assessments & Adaptive Exams */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Pre-Built Assessments &amp; Adaptive Exams
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search assessments..."
                className="h-8 w-52 pl-8 text-xs"
              />
            </div>
            <div className="flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5 text-xs">
              {(['all', 'static', 'adaptive'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={
                    kindFilter === k
                      ? 'rounded-md bg-indigo-600 px-2.5 py-1 font-medium text-white'
                      : 'rounded-md px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }
                >
                  {k === 'all' ? 'All' : k === 'static' ? 'Fixed' : 'Adaptive'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredPrebuilts.map((quiz) => {
            const isAdaptive = quiz.kind === 'adaptive';
            const userAttempts = attempts.filter(
              (a) => a.sourceId === quiz.id && a.status === 'completed',
            );
            const bestPct =
              userAttempts.length > 0
                ? Math.max(...userAttempts.map((a) => a.scorePct ?? 0))
                : null;
            const peer = isAdaptive
              ? benchmarks?.adaptives?.[quiz.id]
              : benchmarks?.prebuilts?.[quiz.id];

            return (
              <Card key={quiz.id} className="flex flex-col justify-between gap-4 p-5">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={isAdaptive ? 'default' : 'outline'}>
                      {isAdaptive ? 'Adaptive Exam' : 'Pre-Built'}
                    </Badge>
                    <Badge variant="accent">
                      {isAdaptive
                        ? `${quiz.adaptiveConfig?.poolQuestionCount ?? quiz.questionCount} pool`
                        : `${quiz.questionCount} Qs`}
                    </Badge>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      ~{quiz.estimatedMinutes} min
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {quiz.title}
                  </h3>
                  <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                    {quiz.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--text-secondary)]">
                    {bestPct !== null && (
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        Your best: {bestPct.toFixed(0)}%
                      </span>
                    )}
                    {peer && (
                      <span>
                        Peer avg: {peer.meanPct.toFixed(0)}% (n={peer.attemptCount})
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  {isAdaptive ? (
                    <Button size="sm" onClick={() => onStartAdaptive(quiz)} className="gap-1.5">
                      <Play className="h-3.5 w-3.5" />
                      Launch Adaptive
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onStartPrebuilt(quiz, 'tutor')}
                      >
                        Tutor
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => onStartPrebuilt(quiz, 'exam')}
                        className="gap-1.5"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Exam
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}

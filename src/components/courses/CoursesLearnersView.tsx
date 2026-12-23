import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Download,
  GraduationCap,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import {
  exportCanvasGradebookCsv,
  exportD2LGradebookCsv,
  type GradeAggregation,
} from '@/lib/exporters/gradebookExporters';
import { getLearnerAppBaseUrl } from '@/config/appMode';
import {
  createEducatorCourse,
  deleteCourseAssignment,
  deleteEducatorCourse,
  fetchCourseRoster,
  fetchCourseSharedAttempts,
  fetchEducatorCourses,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  updateEducatorCourse,
  type EducatorCourseSummary,
  type EducatorRosterLearner,
  type EducatorSharedAttempt,
  type QuestionBenchmark,
  type RemoteAssignment,
} from '@/lib/learnerApi';
import {
  formatAvgSeconds,
  getDiscriminationBand,
  getDiscriminationLabel,
} from '@/lib/psychometrics';

export interface CoursesLearnersViewProps {
  githubToken: string | null;
  onExit: () => void;
  onNotice?: (message: string) => void;
}

export function CoursesLearnersView({
  githubToken,
  onExit,
  onNotice,
}: CoursesLearnersViewProps): React.ReactElement {
  const [courses, setCourses] = useState<EducatorCourseSummary[]>([]);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [roster, setRoster] = useState<EducatorRosterLearner[]>([]);
  const [assignments, setAssignments] = useState<RemoteAssignment[]>([]);
  const [sharedAttempts, setSharedAttempts] = useState<EducatorSharedAttempt[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [aggregation, setAggregation] = useState<GradeAggregation>('best');
  const [error, setError] = useState<string | null>(null);
  const [itemBenchmarks, setItemBenchmarks] = useState<Record<string, QuestionBenchmark>>({});
  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(() => new Set());

  const loadCourses = useCallback(async () => {
    if (!githubToken || !isLearnerApiConfigured()) return;
    try {
      setError(null);
      const res = await fetchEducatorCourses(githubToken);
      setCourses(res.courses);
      if (!activeCourseId && res.courses.length > 0) {
        setActiveCourseId(res.courses[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load courses.');
    }
  }, [githubToken, activeCourseId]);

  const detailReqSeqRef = React.useRef(0);

  const loadCourseDetail = useCallback(async () => {
    if (!githubToken || !activeCourseId || !isLearnerApiConfigured()) return;
    const seq = ++detailReqSeqRef.current;
    try {
      const [rosterRes, attRes] = await Promise.all([
        fetchCourseRoster(githubToken, activeCourseId),
        fetchCourseSharedAttempts(githubToken, activeCourseId),
      ]);
      if (seq !== detailReqSeqRef.current) return;
      setRoster(rosterRes.learners);
      setAssignments(rosterRes.assignments);
      setSharedAttempts(attRes.attempts);
    } catch (err) {
      if (seq !== detailReqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load course details.');
    }
  }, [githubToken, activeCourseId]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    void loadCourseDetail();
  }, [loadCourseDetail]);

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeCourseId) ?? null,
    [courses, activeCourseId],
  );

  const itemAnalysis = useMemo(() => {
    const map = new Map<
      string,
      { total: number; correct: number; options: Record<string, number> }
    >();
    for (const att of sharedAttempts) {
      const items =
        (att.payload?.items as
          | Array<{ questionId?: string; isCorrect?: boolean | null; selectedOption?: string | null }>
          | undefined) ?? [];
      for (const item of items) {
        if (!item?.questionId || item.isCorrect === null || item.isCorrect === undefined) continue;
        const curr = map.get(item.questionId) ?? { total: 0, correct: 0, options: {} };
        curr.total += 1;
        if (item.isCorrect) curr.correct += 1;
        if (item.selectedOption && typeof item.selectedOption === 'string') {
          const opt = item.selectedOption.trim().toUpperCase();
          if (opt) curr.options[opt] = (curr.options[opt] ?? 0) + 1;
        }
        map.set(item.questionId, curr);
      }
    }
    return Array.from(map.entries())
      .map(([questionId, stats]) => {
        const optionPcts: Record<string, number> = {};
        for (const [opt, count] of Object.entries(stats.options)) {
          optionPcts[opt] = Number(((count / Math.max(1, stats.total)) * 100).toFixed(1));
        }
        return {
          questionId,
          total: stats.total,
          correct: stats.correct,
          pct: Math.round((stats.correct / Math.max(1, stats.total)) * 100),
          optionPcts,
        };
      })
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 15);
  }, [sharedAttempts]);

  useEffect(() => {
    if (itemAnalysis.length === 0 || !isLearnerApiConfigured()) {
      setItemBenchmarks({});
      return;
    }
    let cancelled = false;
    void fetchQuestionBenchmarks(itemAnalysis.map((r) => r.questionId))
      .then((res) => {
        if (!cancelled) setItemBenchmarks(res.questions);
      })
      .catch(() => {
        if (!cancelled) setItemBenchmarks({});
      });
    return () => {
      cancelled = true;
    };
  }, [itemAnalysis]);

  const handleDownloadCsv = (format: 'd2l' | 'canvas') => {
    if (!activeCourse) return;
    const csv =
      format === 'd2l'
        ? exportD2LGradebookCsv(roster, assignments, sharedAttempts, aggregation)
        : exportCanvasGradebookCsv(roster, assignments, sharedAttempts, aggregation);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeCourse.title.replace(/[^a-z0-9]/gi, '_')}_${format}_gradebook.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubToken || !newTitle.trim()) return;
    try {
      const res = await createEducatorCourse(githubToken, {
        title: newTitle.trim(),
        term: newTerm.trim() || undefined,
      });
      setNewTitle('');
      setNewTerm('');
      await loadCourses();
      setActiveCourseId(res.course.id);
      onNotice?.(`Created course "${res.course.title}". Invite code: ${res.course.inviteCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create course.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
    <div className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onExit} className="gap-1">
            <ArrowLeft className="h-4 w-4" />
            Back to Explorer
          </Button>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]">
              <GraduationCap className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Courses &amp; Learners
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Manage linked learner rosters, invite codes, assigned quizzes, and LMS gradebook exports.
            </p>
          </div>
        </div>
      </div>

      {!githubToken ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          Sign in with GitHub using a verified <code>.edu</code> or allowlisted email to create courses and view linked learners.
        </Card>
      ) : !isLearnerApiConfigured() ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          Learner API backend is not configured in this build. Set <code>VITE_LEARNER_API_URL</code> to enable live courses and assignments.
        </Card>
      ) : (
        <>
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-4">
            {/* Course List & Creation */}
            <Card className="space-y-4 p-4">
              <form onSubmit={handleCreateCourse} className="space-y-2 border-b border-[var(--border-color)] pb-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  New Course
                </div>
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Course title (e.g., Hematology 401)"
                  required
                />
                <Input
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="Term (e.g., Fall 2026)"
                />
                <Button type="submit" size="sm" className="w-full gap-1">
                  <Plus className="h-3.5 w-3.5" /> Create Course
                </Button>
              </form>

              <div className="space-y-1.5">
                {courses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveCourseId(c.id)}
                    className={`w-full rounded-lg border p-2.5 text-left text-xs transition-colors ${
                      c.id === activeCourseId
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40'
                        : 'border-[var(--border-color)] hover:bg-[var(--bg-primary)]'
                    }`}
                  >
                    <div className="font-semibold text-[var(--text-primary)]">{c.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {c.learnerCount} learners • {c.assignmentCount} assigned
                    </div>
                  </button>
                ))}
              </div>
            </Card>

            {/* Active Course Detail */}
            <div className="space-y-6 lg:col-span-3">
              {!activeCourse ? (
                <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
                  Create or select a course to manage learners and assignments.
                </Card>
              ) : (
                <>
                  <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
                    <div>
                      <h2 className="text-lg font-bold text-[var(--text-primary)]">{activeCourse.title}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span>Invite Code:</span>
                        <Badge variant="outline" className="font-mono font-bold">
                          {activeCourse.inviteCode}
                        </Badge>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            const url = `${getLearnerAppBaseUrl()}/?join=${encodeURIComponent(activeCourse.inviteCode)}`;
                            void navigator.clipboard?.writeText(url);
                            onNotice?.('Copied learner invite link!');
                          }}
                          className="h-7 gap-1 text-xs"
                        >
                          <Copy className="h-3 w-3" /> Copy Join Link
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            if (!githubToken) return;
                            await updateEducatorCourse(githubToken, activeCourse.id, {
                              rotateInviteCode: true,
                            });
                            await loadCourses();
                          }}
                          className="h-7 gap-1 text-xs"
                        >
                          <RefreshCw className="h-3 w-3" /> Rotate
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={aggregation}
                        onChange={(e) => setAggregation(e.target.value as GradeAggregation)}
                        className="h-8 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs"
                      >
                        <option value="best">Best score</option>
                        <option value="latest">Latest score</option>
                        <option value="average">Average score</option>
                      </select>
                      <Button variant="outline" size="sm" onClick={() => handleDownloadCsv('d2l')} className="gap-1">
                        <Download className="h-3.5 w-3.5" /> D2L CSV
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleDownloadCsv('canvas')} className="gap-1">
                        <Download className="h-3.5 w-3.5" /> Canvas CSV
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                        onClick={async () => {
                          if (!githubToken) return;
                          if (
                            !window.confirm(
                              `Permanently delete "${activeCourse.title}" along with its roster, assignments, and shared attempt links?`,
                            )
                          ) {
                            return;
                          }
                          await deleteEducatorCourse(githubToken, activeCourse.id);
                          setActiveCourseId(null);
                          setRoster([]);
                          setAssignments([]);
                          setSharedAttempts([]);
                          await loadCourses();
                          onNotice?.(`Deleted course "${activeCourse.title}" and its roster data.`);
                        }}
                      >
                        Delete Course
                      </Button>
                    </div>
                  </Card>

                  {/* Roster & Shared Attempts */}
                  <Card className="space-y-3 p-5">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Linked Learners ({roster.length}) &amp; Shared Attempts ({sharedAttempts.length})
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                            <th className="py-2 pr-4">Learner</th>
                            <th className="py-2 pr-4">Student ID</th>
                            <th className="py-2 pr-4">GitHub</th>
                            <th className="py-2">Shared Attempts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {roster.map((l) => {
                            const mine = sharedAttempts.filter((a) => a.learnerGithubId === l.githubId);
                            return (
                              <tr key={l.enrollmentId} className="border-b border-[var(--border-color)]/60">
                                <td className="py-2 pr-4 font-medium text-[var(--text-primary)]">
                                  {l.courseDisplayName}
                                </td>
                                <td className="py-2 pr-4 font-mono text-[var(--text-secondary)]">
                                  {l.studentIdentifier || '—'}
                                </td>
                                <td className="py-2 pr-4 text-[var(--text-secondary)]">@{l.githubLogin}</td>
                                <td className="py-2">{mine.length}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </Card>

                  {/* Class Item Analysis */}
                  {itemAnalysis.length > 0 && (
                    <Card className="space-y-3 p-5">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Class Item Analysis (Lowest Accuracy First)
                      </h3>
                      <div className="space-y-2">
                        {itemAnalysis.map((row) => {
                          const bench = itemBenchmarks[row.questionId];
                          const hasGlobal = Boolean(
                            bench && !bench.insufficientSample && typeof bench.correctPct === 'number',
                          );
                          const delta =
                            hasGlobal && typeof bench?.correctPct === 'number'
                              ? Number((row.pct - bench.correctPct).toFixed(1))
                              : null;
                          const discBand =
                            hasGlobal && typeof bench?.discrimination === 'number'
                              ? getDiscriminationBand(bench.discrimination)
                              : null;
                          const allOptLabels = Array.from(
                            new Set([
                              ...Object.keys(row.optionPcts),
                              ...(hasGlobal && bench?.optionPcts ? Object.keys(bench.optionPcts) : []),
                            ]),
                          ).sort();
                          const isExpanded = expandedItemIds.has(row.questionId);
                          return (
                            <div
                              key={row.questionId}
                              className="rounded-lg border border-[var(--border-color)]/70 p-2.5 text-xs space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-medium text-[var(--text-primary)]">
                                    {row.questionId}
                                  </span>
                                  {allOptLabels.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedItemIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(row.questionId)) next.delete(row.questionId);
                                          else next.add(row.questionId);
                                          return next;
                                        })
                                      }
                                      className="rounded border border-[var(--border-color)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] cursor-pointer"
                                    >
                                      {isExpanded ? 'Hide distractors' : 'Distractors'}
                                    </button>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                                  <span className="text-[var(--text-secondary)]">
                                    {row.correct}/{row.total} class
                                  </span>
                                  <Badge variant={row.pct < 60 ? 'outline' : 'accent'}>
                                    Class {row.pct}%
                                  </Badge>
                                  {hasGlobal && bench && delta !== null && (
                                    <>
                                      <Badge variant="outline">
                                        Global {bench.correctPct}% (n={bench.attemptCount})
                                      </Badge>
                                      <span
                                        className={`font-mono text-[11px] font-semibold ${
                                          delta >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                      >
                                        {delta >= 0 ? `+${delta}%` : `${delta}%`}
                                      </span>
                                      <span className="text-[11px] text-[var(--text-secondary)]">
                                        {formatAvgSeconds(bench.avgTimeMs)}
                                      </span>
                                      {discBand && typeof bench.discrimination === 'number' && (
                                        <Badge variant="outline" className="text-[10px]">
                                          r_pb {bench.discrimination >= 0 ? `+${bench.discrimination.toFixed(2)}` : bench.discrimination.toFixed(2)} ({getDiscriminationLabel(discBand)})
                                        </Badge>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                              {isExpanded && allOptLabels.length > 0 && (
                                <div className="grid gap-1 border-t border-[var(--border-color)]/60 pt-2 text-[11px]">
                                  <div className="grid grid-cols-3 font-semibold text-[var(--text-secondary)]">
                                    <span>Option</span>
                                    <span className="text-right">Class %</span>
                                    <span className="text-right">Global %</span>
                                  </div>
                                  {allOptLabels.map((opt) => (
                                    <div key={opt} className="grid grid-cols-3 font-mono tabular-nums">
                                      <span className="font-bold text-[var(--text-primary)]">{opt}</span>
                                      <span className="text-right text-[var(--text-primary)]">
                                        {row.optionPcts[opt] ?? 0}%
                                      </span>
                                      <span className="text-right text-[var(--text-secondary)]">
                                        {hasGlobal && bench?.optionPcts
                                          ? `${bench.optionPcts[opt] ?? 0}%`
                                          : '—'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  )}
                  {assignments.length > 0 && (
                    <Card className="p-4">
                      <h3 className="mb-3 text-sm font-bold text-[var(--text-primary)]">
                        Assigned Quizzes ({assignments.length})
                      </h3>
                      <div className="space-y-2">
                        {assignments.map((asg) => (
                          <div
                            key={asg.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--text-primary)]">{asg.title}</div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {asg.mode === 'exam' ? 'Exam' : 'Tutor'} • {asg.feedbackPolicy}
                                {asg.dueAt ? ` • Due ${new Date(asg.dueAt).toLocaleString()}` : ''}
                                {asg.maxAttempts ? ` • Max ${asg.maxAttempts} attempt(s)` : ''}
                              </div>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                              onClick={async () => {
                                if (!githubToken) return;
                                await deleteCourseAssignment(githubToken, asg.id);
                                await loadCourseDetail();
                                await loadCourses();
                                onNotice?.(`Removed assignment "${asg.title}".`);
                              }}
                            >
                              Delete
                            </Button>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
    </div>
  );
}

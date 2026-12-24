import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  GraduationCap,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { AssignQuizModal } from '@/components/courses/AssignQuizModal';
import { CoursesTabSwitcher } from '@/components/courses/CoursesTabSwitcher';
import { PrebuiltCourseDetailView } from '@/components/courses/PrebuiltCourseDetailView';
import { PrebuiltCoursesCatalog } from '@/components/courses/PrebuiltCoursesCatalog';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import {
  exportCanvasGradebookCsv,
  exportD2LGradebookCsv,
  type GradeAggregation,
} from '@/lib/exporters/gradebookExporters';
import { getLearnerAppBaseUrl } from '@/config/appMode';
import { listAdaptiveAttempts } from '@/lib/adaptiveStore';
import { queryAdaptivePoolIndex } from '@/lib/duckdb';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import {
  buildAdaptiveQuizForCourseNode,
  buildPrebuiltCourseCatalog,
  computeCourseProgress,
  type CourseAssessmentNode,
  type CourseProgressSummary,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import {
  joinPrebuiltCourse,
  leavePrebuiltCourse,
  listJoinedPrebuiltCourses,
} from '@/lib/prebuiltCourseStore';
import type { AdaptiveMode, ManifestData, PreBuiltQuizSummary } from '@/types/question';
import {
  createCourseInvites,
  createEducatorCourse,
  deleteCourseAssignment,
  deleteEducatorCourse,
  fetchCourseRoster,
  fetchCourseSharedAttempts,
  fetchEducatorCourses,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  revokeCourseInvite,
  updateEducatorCourse,
  type EducatorCourseInvite,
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

export type EducatorCoursesSubTab = 'my-courses' | 'prebuilts';

export interface CoursesLearnersViewProps {
  githubToken: string | null;
  manifest?: ManifestData | null;
  prebuilts?: PreBuiltQuizSummary[];
  onStartAdaptivePreview?: (
    quiz: PreBuiltQuizSummary,
    options: { mode: AdaptiveMode; questionCount: number; autoStart: boolean },
  ) => void;
  onExit: () => void;
  onNotice?: (message: string) => void;
}

export function CoursesLearnersView({
  githubToken,
  manifest = null,
  prebuilts = [],
  onStartAdaptivePreview,
  onExit,
  onNotice,
}: CoursesLearnersViewProps): React.ReactElement {
  const [subTab, setSubTab] = useState<EducatorCoursesSubTab>('my-courses');
  const [selectedPrebuiltCourseId, setSelectedPrebuiltCourseId] = useState<string | null>(null);
  const [joinedPrebuiltCourseIds, setJoinedPrebuiltCourseIds] = useState<string[]>([]);
  const [adaptiveAttempts, setAdaptiveAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [assignModalPayload, setAssignModalPayload] = useState<{
    title: string;
    description: string;
    questionIds: string[];
  } | null>(null);
  const [courses, setCourses] = useState<EducatorCourseSummary[]>([]);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [educatorDomain, setEducatorDomain] = useState<string | null>(null);
  const [roster, setRoster] = useState<EducatorRosterLearner[]>([]);
  const [invites, setInvites] = useState<EducatorCourseInvite[]>([]);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState<{
    message: string;
    rejected?: Array<{ email: string; reason: string }>;
  } | null>(null);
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
      setEducatorDomain(rosterRes.educatorDomain ?? null);
      setRoster(rosterRes.learners);
      setAssignments(rosterRes.assignments);
      setInvites(rosterRes.invites ?? []);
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

  const loadLocalPrebuiltState = useCallback(async () => {
    try {
      const [joined, attempts] = await Promise.all([
        listJoinedPrebuiltCourses(),
        listAdaptiveAttempts(),
      ]);
      setJoinedPrebuiltCourseIds(joined.map((c) => c.courseId));
      setAdaptiveAttempts(attempts);
    } catch {
      // ignore IndexedDB errors in constrained contexts
    }
  }, []);

  useEffect(() => {
    void loadLocalPrebuiltState();
  }, [loadLocalPrebuiltState]);

  const courseCatalog = useMemo(
    () => (manifest ? buildPrebuiltCourseCatalog(manifest, prebuilts) : []),
    [manifest, prebuilts],
  );

  const joinedPrebuiltSet = useMemo(
    () => new Set(joinedPrebuiltCourseIds),
    [joinedPrebuiltCourseIds],
  );

  const progressByCourseId = useMemo(() => {
    const map: Record<string, CourseProgressSummary> = {};
    for (const course of courseCatalog) {
      map[course.id] = computeCourseProgress(course, adaptiveAttempts);
    }
    return map;
  }, [courseCatalog, adaptiveAttempts]);

  const joinedPrebuiltCourses = useMemo(
    () => courseCatalog.filter((c) => joinedPrebuiltSet.has(c.id)),
    [courseCatalog, joinedPrebuiltSet],
  );

  const selectedPrebuiltCourse = useMemo(
    () =>
      selectedPrebuiltCourseId
        ? (courseCatalog.find((c) => c.id === selectedPrebuiltCourseId) ?? null)
        : null,
    [courseCatalog, selectedPrebuiltCourseId],
  );

  const handleJoinPrebuilt = async (courseId: string) => {
    const updated = await joinPrebuiltCourse(courseId);
    setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
    onNotice?.('Pre-built course added to My Courses.');
  };

  const handleLeavePrebuilt = async (courseId: string) => {
    const updated = await leavePrebuiltCourse(courseId);
    setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
    onNotice?.('Pre-built course removed from My Courses.');
  };

  const handleAdoptPrebuiltCourse = async (course: PrebuiltCourseDefinition) => {
    if (!githubToken || !isLearnerApiConfigured()) return;
    try {
      const res = await createEducatorCourse(githubToken, { title: course.title });
      await loadCourses();
      setActiveCourseId(res.course.id);
      setSelectedPrebuiltCourseId(null);
      setSubTab('my-courses');
      onNotice?.(
        `Adopted "${res.course.title}" as an educator course. Invite code: ${res.course.inviteCode}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adopt course.');
    }
  };

  const handleAssignPrebuiltNode = async (
    course: PrebuiltCourseDefinition,
    node: CourseAssessmentNode,
  ) => {
    if (!manifest) return;
    try {
      const res = await queryAdaptivePoolIndex(manifest, node.disciplineCodes, undefined, {
        guidelineCode: course.guidelineCode,
        scopeFilter: {
          topicCodes: node.topicCodes,
          ascpPathPrefix: node.ascpPathPrefix,
          ascpSubtopic: node.ascpSubtopic,
          leafTopic: node.leafTopic,
        },
      });
      const cap = Math.min(node.targetQuestionCount, res.items.length);
      const shuffled = [...res.items].sort(() => Math.random() - 0.5);
      const questionIds = shuffled.slice(0, cap).map((i) => i.id);
      if (questionIds.length === 0) {
        onNotice?.('No eligible questions were found for this topic.');
        return;
      }
      setAssignModalPayload({
        title: `${course.shortLabel} — ${node.label}`,
        description: `Pre-built ${node.level} assessment aligned to ${course.shortLabel}.`,
        questionIds,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load topic questions to assign.');
    }
  };

  const emptyProgress = (courseId: string): CourseProgressSummary => ({
    courseId,
    byNodeId: {},
    attemptedCount: 0,
    totalCount: 0,
    pct: 0,
  });

  const canEducatorApi = Boolean(githubToken && isLearnerApiConfigured());

  const tabOptions = [
    {
      id: 'my-courses' as const,
      label: 'My Courses',
      count: courses.length + joinedPrebuiltCourses.length,
    },
    {
      id: 'prebuilts' as const,
      label: 'Pre-builts',
      count: courseCatalog.length || undefined,
    },
  ];

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeCourseId) ?? null,
    [courses, activeCourseId],
  );

  const sharedCountByLearner = useMemo(() => {
    const counts = new Map<number, number>();
    for (const att of sharedAttempts) {
      counts.set(att.learnerGithubId, (counts.get(att.learnerGithubId) ?? 0) + 1);
    }
    return counts;
  }, [sharedAttempts]);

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
              Manage linked learner rosters, invite codes, assigned quizzes, LMS gradebook exports, and pre-built certification courses.
            </p>
          </div>
        </div>
        <CoursesTabSwitcher
          options={tabOptions}
          value={subTab}
          onChange={(next) => {
            setSubTab(next);
            setSelectedPrebuiltCourseId(null);
          }}
          ariaLabel="Educator Courses View Switcher"
        />
      </div>

      {selectedPrebuiltCourse && manifest ? (
        <PrebuiltCourseDetailView
          manifest={manifest}
          course={selectedPrebuiltCourse}
          isJoined={joinedPrebuiltSet.has(selectedPrebuiltCourse.id)}
          progress={
            progressByCourseId[selectedPrebuiltCourse.id] ??
            emptyProgress(selectedPrebuiltCourse.id)
          }
          mode="educator"
          canEducatorActions={canEducatorApi}
          onBack={() => setSelectedPrebuiltCourseId(null)}
          onJoinCourse={handleJoinPrebuilt}
          onLeaveCourse={handleLeavePrebuilt}
          onStartNodeAdaptive={(course, node) => {
            if (!manifest || !onStartAdaptivePreview) return;
            const quiz = buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, node);
            onStartAdaptivePreview(quiz, {
              mode: 'tutor',
              questionCount: node.targetQuestionCount,
              autoStart: true,
            });
          }}
          onAdoptCourse={handleAdoptPrebuiltCourse}
          onAssignNode={handleAssignPrebuiltNode}
        />
      ) : subTab === 'prebuilts' ? (
        <PrebuiltCoursesCatalog
          courses={courseCatalog}
          joinedCourseIds={joinedPrebuiltSet}
          progressByCourseId={progressByCourseId}
          onSelectCourse={(course) => setSelectedPrebuiltCourseId(course.id)}
        />
      ) : (
        <>
          {/* Joined Pre-Built Courses */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Pre-Built Courses ({joinedPrebuiltCourses.length})
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSubTab('prebuilts')}
                className="h-7 gap-1 text-xs text-indigo-600 dark:text-indigo-400"
              >
                Browse Pre-builts
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            {joinedPrebuiltCourses.length === 0 ? (
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>
                    Join a pre-built certification course to preview, practice, adopt, or assign topic-to-leaf assessments.
                  </span>
                </div>
                <Button variant="outline" size="sm" onClick={() => setSubTab('prebuilts')}>
                  Explore Pre-builts
                </Button>
              </Card>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {joinedPrebuiltCourses.map((course) => {
                  const prog = progressByCourseId[course.id];
                  const attempted = prog?.attemptedCount ?? 0;
                  const total = prog?.totalCount ?? course.topicCount;
                  const pct = prog?.pct ?? 0;
                  return (
                    <Card key={course.id} className="flex flex-col justify-between space-y-3 p-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="accent" className="font-mono text-[10px] font-bold">
                              {course.guidelineCode}
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              {course.category}
                            </Badge>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Joined
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          {course.title}
                        </h3>
                      </div>

                      <div className="space-y-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                            <span>
                              {attempted} / {total} topics attempted
                            </span>
                            <span className="font-mono font-semibold">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            className="flex-1 text-xs"
                            onClick={() => setSelectedPrebuiltCourseId(course.id)}
                          >
                            Open Course
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Leave ${course.title}`}
                            className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                            onClick={() => void handleLeavePrebuilt(course.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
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
                          setEducatorDomain(null);
                          setRoster([]);
                          setInvites([]);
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

                  {/* Email-Linked Invites */}
                  <Card className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          Email-Linked Invites ({invites.length})
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Generate single-use invite codes locked to specific student emails
                          {educatorDomain ? ` matching @${educatorDomain}` : ''}. Students must verify the matching email on GitHub before joining.
                        </p>
                      </div>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!githubToken || !activeCourse) return;
                        const emails = inviteEmailInput
                          .split(/[\r\n,;]+/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (emails.length === 0) return;
                        setInviteBusy(true);
                        setInviteFeedback(null);
                        setError(null);
                        try {
                          const res = await createCourseInvites(githubToken, activeCourse.id, emails);
                          setInviteEmailInput('');
                          const parts: string[] = [];
                          if (res.createdCount > 0) parts.push(`Created ${res.createdCount} invite(s).`);
                          if (res.existingCount > 0) parts.push(`${res.existingCount} already pending.`);
                          if (res.rejected.length > 0) parts.push(`${res.rejected.length} rejected.`);
                          setInviteFeedback({
                            message: parts.join(' ') || 'Invites updated.',
                            rejected: res.rejected.length > 0 ? res.rejected : undefined,
                          });
                          await loadCourseDetail();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to create invites.');
                        } finally {
                          setInviteBusy(false);
                        }
                      }}
                      className="space-y-2"
                    >
                      <textarea
                        value={inviteEmailInput}
                        onChange={(e) => setInviteEmailInput(e.target.value)}
                        rows={2}
                        placeholder={
                          educatorDomain
                            ? `Paste student email(s), one per line or comma-separated (e.g., alice@student.${educatorDomain})`
                            : 'Paste student email(s), one per line or comma-separated'
                        }
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={inviteBusy || !inviteEmailInput.trim()}
                          className="gap-1"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {inviteBusy ? 'Creating...' : 'Create Invites'}
                        </Button>
                        {inviteFeedback && (
                          <span className="text-xs text-[var(--text-secondary)]">
                            {inviteFeedback.message}
                          </span>
                        )}
                      </div>
                      {inviteFeedback?.rejected && inviteFeedback.rejected.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                          <div className="font-semibold">Rejected emails:</div>
                          <ul className="mt-1 list-disc pl-4">
                            {inviteFeedback.rejected.map((rej) => (
                              <li key={`${rej.email}-${rej.reason}`}>
                                <span className="font-mono">{rej.email}</span> ({rej.reason.replace(/_/g, ' ')})
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </form>

                    {invites.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                              <th className="py-2 pr-4">Student Email</th>
                              <th className="py-2 pr-4">Invite Code</th>
                              <th className="py-2 pr-4">Status</th>
                              <th className="py-2">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {invites.map((inv) => (
                              <tr key={inv.id} className="border-b border-[var(--border-color)]/60">
                                <td className="py-2 pr-4 font-mono text-[var(--text-primary)]">
                                  {inv.studentEmail}
                                </td>
                                <td className="py-2 pr-4">
                                  <Badge variant="outline" className="font-mono font-semibold">
                                    {inv.inviteCode}
                                  </Badge>
                                </td>
                                <td className="py-2 pr-4">
                                  <Badge variant={inv.status === 'accepted' ? 'accent' : 'outline'}>
                                    {inv.status}
                                  </Badge>
                                </td>
                                <td className="py-2">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 gap-1 text-xs"
                                      onClick={() => {
                                        const url = `${getLearnerAppBaseUrl()}/?join=${encodeURIComponent(inv.inviteCode)}`;
                                        void navigator.clipboard?.writeText(url);
                                        onNotice?.(`Copied invite link for ${inv.studentEmail}!`);
                                      }}
                                    >
                                      <Copy className="h-3 w-3" /> Copy Link
                                    </Button>
                                    {inv.status === 'pending' && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                                        onClick={async () => {
                                          if (!githubToken || !activeCourse) return;
                                          try {
                                            await revokeCourseInvite(githubToken, activeCourse.id, inv.id);
                                            await loadCourseDetail();
                                            onNotice?.(`Revoked invite for ${inv.studentEmail}.`);
                                          } catch (err) {
                                            setError(err instanceof Error ? err.message : 'Unable to revoke invite.');
                                          }
                                        }}
                                      >
                                        Revoke
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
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
                            <th className="py-2 pr-4">Email</th>
                            <th className="py-2 pr-4">Student ID</th>
                            <th className="py-2 pr-4">GitHub</th>
                            <th className="py-2">Shared Attempts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {roster.map((l) => (
                            <tr key={l.enrollmentId} className="border-b border-[var(--border-color)]/60">
                              <td className="py-2 pr-4 font-medium text-[var(--text-primary)]">
                                {l.courseDisplayName}
                              </td>
                              <td className="py-2 pr-4 font-mono text-[var(--text-secondary)]">
                                {l.verifiedEmail || '—'}
                              </td>
                              <td className="py-2 pr-4 font-mono text-[var(--text-secondary)]">
                                {l.studentIdentifier || '—'}
                              </td>
                              <td className="py-2 pr-4 text-[var(--text-secondary)]">@{l.githubLogin}</td>
                              <td className="py-2">{sharedCountByLearner.get(l.githubId) ?? 0}</td>
                            </tr>
                          ))}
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
        </>
      )}

      {assignModalPayload && (
        <AssignQuizModal
          open={Boolean(assignModalPayload)}
          onClose={() => setAssignModalPayload(null)}
          githubToken={githubToken}
          manifest={manifest}
          quizTitle={assignModalPayload.title}
          quizDescription={assignModalPayload.description}
          questionIds={assignModalPayload.questionIds}
          onAssigned={(msg) => {
            setAssignModalPayload(null);
            onNotice?.(msg);
            void loadCourses();
          }}
        />
      )}
    </div>
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdaptiveExamView } from '@/components/AdaptiveExamView';
import { Button, Card } from '@/components/ui/primitives';
import { AssessmentBuilderView, type BuildRequest } from '@/learner/AssessmentBuilderView';
import { AssessmentsHubView } from '@/learner/AssessmentsHubView';
import { AttemptHistoryView } from '@/learner/AttemptHistoryView';
import { LearnerExamRunner } from '@/learner/LearnerExamRunner';
import { LearnerNavbar, type LearnerTab } from '@/learner/LearnerNavbar';
import { LearnerStatsView } from '@/learner/LearnerStatsView';
import { MyEducatorsView } from '@/learner/MyEducatorsView';
import {
  setActiveWorkspaceScope,
  type LearnerAttemptRecord,
  type QuestionMasteryRecord,
} from '@/lib/db';
import {
  ensureShardsRegistered,
  fetchQuestionsByIds,
  getDuckDB,
  queryQuestions,
} from '@/lib/duckdb';
import {
  completeGitHubOAuthCallback,
  getGitHubSession,
  getUserScopeKey,
  signOutGitHub,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import {
  fetchBenchmarkSummary,
  fetchEnrollments,
  fetchLearnerProfile,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  joinCourseByInviteCode,
  revokeSharedAttempt,
  shareAttemptsWithCourses,
  unlinkEnrollment,
  updateEnrollmentIdentity,
  updateLearnerSettings,
  type GlobalBenchmarkSummary,
  type LearnerEnrollment,
  type QuestionBenchmark,
  type RemoteAssignment,
} from '@/lib/learnerApi';
import {
  getLocalGuestLearnerAttemptCount,
  importLocalLearnerAttemptsToAccount,
  listLearnerAttempts,
  listQuestionMastery,
  saveLearnerAttempt,
  syncAttemptsFromRemote,
  toggleQuestionBookmark,
} from '@/lib/learnerAttemptStore';
import {
  computeWeakestTopics,
  countSpacedRepetitionDue,
  getShardsForTopics,
  selectBookmarkedQuestionIds,
  selectMissedQuestionIds,
  selectSpacedRepetitionDueIds,
  selectTopicGuidelineQuestions,
  type BuilderMode,
} from '@/lib/learnerBuilderEngine';
import { fetchManifest, fetchPrebuiltCatalog } from '@/lib/manifest';
import { DEFAULT_FILTERS, type ManifestData, type PreBuiltQuizSummary, type QuestionRecord } from '@/types/question';

interface ActiveRunnerSession {
  attemptId: string;
  title: string;
  mode: 'tutor' | 'exam';
  sourceType: LearnerAttemptRecord['sourceType'];
  sourceId?: string | null;
  assignmentId?: string | null;
  courseId?: string | null;
  courseTitle?: string | null;
  feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
  dueAt?: string | null;
  timeLimitSeconds: number | null;
  questions: QuestionRecord[];
}

export function LearnerApp(): React.ReactElement {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('mls_oer_theme') === 'dark' ? 'dark' : 'light';
  });
  const [activeTab, setActiveTab] = useState<LearnerTab>('assessments');
  const [builderInitialMode, setBuilderInitialMode] = useState<BuilderMode>('topics');
  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [prebuilts, setPrebuilts] = useState<PreBuiltQuizSummary[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [githubSession, setGithubSession] = useState<GitHubSession | null>(null);
  const [githubAuthBusy, setGithubAuthBusy] = useState(false);
  const [contributeBenchmarks, setContributeBenchmarks] = useState(true);
  const [dailyGoalQuestions, setDailyGoalQuestions] = useState(20);
  const [syncStatusLabel, setSyncStatusLabel] = useState<string | null>(null);
  const [guestImportCount, setGuestImportCount] = useState(0);

  const [attempts, setAttempts] = useState<LearnerAttemptRecord[]>([]);
  const [mastery, setMastery] = useState<QuestionMasteryRecord[]>([]);
  const [enrollments, setEnrollments] = useState<LearnerEnrollment[]>([]);
  const [benchmarks, setBenchmarks] = useState<GlobalBenchmarkSummary | null>(null);
  const [questionBenchmarks, setQuestionBenchmarks] = useState<Record<string, QuestionBenchmark>>({});

  const [activeRunner, setActiveRunner] = useState<ActiveRunnerSession | null>(null);
  const [activeAdaptive, setActiveAdaptive] = useState<PreBuiltQuizSummary | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [initialInviteCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('join')?.toUpperCase() ?? '';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('mls_oer_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (initialInviteCode) {
      setActiveTab('educators');
    }
  }, [initialInviteCode]);

  const refreshLocalState = useCallback(async () => {
    const [att, mas] = await Promise.all([listLearnerAttempts(), listQuestionMastery()]);
    setAttempts(att);
    setMastery(mas);
  }, []);

  const refreshRemoteState = useCallback(
    async (session: GitHubSession | null) => {
      if (!session || !isLearnerApiConfigured()) return;
      try {
        setSyncStatusLabel('Syncing...');
        const [profile, enrRes, syncedAttempts] = await Promise.all([
          fetchLearnerProfile(session.accessToken),
          fetchEnrollments(session.accessToken),
          syncAttemptsFromRemote(session.accessToken),
        ]);
        setContributeBenchmarks(profile.contributeBenchmarks);
        setDailyGoalQuestions(profile.dailyGoal?.questionsPerDay ?? 20);
        setEnrollments(enrRes.enrollments);
        setAttempts(syncedAttempts);
        setSyncStatusLabel('Synced');
      } catch {
        setSyncStatusLabel('Offline (local saved)');
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        setLoadingInit(true);
        const loadedManifest = await fetchManifest();
        const loadedPrebuilts = await fetchPrebuiltCatalog(loadedManifest);
        if (cancelled) return;
        setManifest(loadedManifest);
        setPrebuilts(loadedPrebuilts);

        const oauthResult = await completeGitHubOAuthCallback();
        const session = oauthResult.session ?? (await getGitHubSession());
        if (session) {
          setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
          setGithubSession(session);
          const pendingGuest = await getLocalGuestLearnerAttemptCount();
          setGuestImportCount(pendingGuest);
        } else {
          setActiveWorkspaceScope('local');
        }

        await refreshLocalState();
        fetchBenchmarkSummary()
          .then((b) => !cancelled && setBenchmarks(b))
          .catch(() => undefined);

        if (session) {
          void refreshRemoteState(session);
        }
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : 'Failed to load learner hub.');
        }
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [refreshLocalState, refreshRemoteState]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const loadQuestionsWithBenchmarks = useCallback(
    async (questionIds: string[], overrides?: Record<string, QuestionRecord>): Promise<QuestionRecord[]> => {
      if (!manifest || questionIds.length === 0) return [];
      const { db } = await getDuckDB();
      await ensureShardsRegistered(db, manifest.shards);
      const fetched = await fetchQuestionsByIds(manifest, questionIds, manifest.shards);
      const byId = new Map(fetched.map((q) => [q.id, q]));
      if (overrides) {
        for (const [id, rec] of Object.entries(overrides)) {
          if (rec && rec.questionText) byId.set(id, rec);
        }
      }
      const ordered = questionIds.map((id) => byId.get(id)).filter((q): q is QuestionRecord => Boolean(q));
      fetchQuestionBenchmarks(ordered.map((q) => q.id))
        .then((res) => setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions })))
        .catch(() => undefined);
      return ordered;
    },
    [manifest],
  );

  const handleStartPrebuilt = async (quiz: PreBuiltQuizSummary, mode: 'tutor' | 'exam') => {
    try {
      setIsBuilding(true);
      const questions = await loadQuestionsWithBenchmarks(quiz.questionIds);
      if (questions.length === 0) {
        showNotice('Could not load questions for this assessment.');
        return;
      }
      setActiveRunner({
        attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        title: quiz.title,
        mode,
        sourceType: 'prebuilt',
        sourceId: quiz.id,
        timeLimitSeconds: mode === 'exam' ? Math.max(300, questions.length * 90) : null,
        questions,
      });
    } finally {
      setIsBuilding(false);
    }
  };

  const handleStartAssignment = async (assignment: RemoteAssignment, courseTitle: string) => {
    const qIds = Array.isArray(assignment.payload?.questionIds) ? assignment.payload.questionIds : [];
    if (qIds.length === 0) {
      showNotice('This assignment has no questions configured.');
      return;
    }
    try {
      setIsBuilding(true);
      const overrides = assignment.payload?.questionOverrides as Record<string, QuestionRecord> | undefined;
      const questions = await loadQuestionsWithBenchmarks(qIds, overrides);
      setActiveRunner({
        attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        title: assignment.title,
        mode: assignment.mode,
        sourceType: 'assigned',
        sourceId: assignment.id,
        assignmentId: assignment.id,
        courseId: assignment.courseId,
        courseTitle,
        feedbackPolicy: assignment.feedbackPolicy,
        dueAt: assignment.dueAt,
        timeLimitSeconds: assignment.timeLimitSeconds,
        questions,
      });
    } finally {
      setIsBuilding(false);
    }
  };

  const handleBuildAndStart = async (req: BuildRequest) => {
    if (!manifest) return;
    setBuildError(null);
    setIsBuilding(true);
    try {
      let selected: QuestionRecord[] = [];
      const masteryMap = new Map(mastery.map((m) => [m.questionId, m]));

      if (req.mode === 'topics' && req.topicCriteria) {
        const shards = getShardsForTopics(
          manifest,
          req.topicCriteria.disciplines,
          req.topicCriteria.topicCodes,
        );
        const { db } = await getDuckDB();
        await ensureShardsRegistered(db, shards);
        const result = await queryQuestions(manifest, {
          ...DEFAULT_FILTERS,
          disciplines: req.topicCriteria.disciplines,
          topicCodes: req.topicCriteria.topicCodes,
          bloomLevels: req.topicCriteria.bloomLevels,
          difficultyMin: req.topicCriteria.difficultyMin,
          difficultyMax: req.topicCriteria.difficultyMax,
          pageSize: Math.max(200, req.questionCount * 5),
        });
        selected = selectTopicGuidelineQuestions(result.items, req.topicCriteria, masteryMap);
      } else if (req.mode === 'missed') {
        const ids = selectMissedQuestionIds(mastery, {
          disciplines: req.missedDisciplines,
          limit: req.questionCount,
        });
        selected = await loadQuestionsWithBenchmarks(ids);
      } else if (req.mode === 'bookmarks') {
        const ids = selectBookmarkedQuestionIds(mastery, req.questionCount);
        selected = await loadQuestionsWithBenchmarks(ids);
      } else if (req.mode === 'spaced_repetition') {
        const ids = selectSpacedRepetitionDueIds(mastery, new Date().toISOString(), req.questionCount);
        selected = await loadQuestionsWithBenchmarks(ids);
      } else if (req.mode === 'weakest') {
        const weak = computeWeakestTopics(attempts, { maxTopics: 4 });
        const shards = getShardsForTopics(
          manifest,
          [],
          weak.map((w) => w.topicCode),
        );
        const { db } = await getDuckDB();
        await ensureShardsRegistered(db, shards);
        const result = await queryQuestions(manifest, {
          ...DEFAULT_FILTERS,
          topicCodes: weak.map((w) => w.topicCode),
          pageSize: Math.max(120, req.questionCount * 4),
        });
        selected = selectTopicGuidelineQuestions(
          result.items,
          {
            disciplines: [],
            topicCodes: weak.map((w) => w.topicCode),
            guidelines: [],
            bloomLevels: [],
            difficultyMin: 1,
            difficultyMax: 5,
            unseenOnly: false,
            questionCount: req.questionCount,
          },
          masteryMap,
        );
      } else if (req.mode === 'semantic' && req.semanticQuery) {
        const { db } = await getDuckDB();
        await ensureShardsRegistered(db, manifest.shards);
        const result = await queryQuestions(manifest, {
          ...DEFAULT_FILTERS,
          keyword: req.semanticQuery,
          pageSize: Math.max(100, req.questionCount * 3),
        });
        selected = result.items.slice(0, req.questionCount);
      }

      if (selected.length === 0) {
        setBuildError('No matching questions found for this configuration. Try broadening your filters.');
        return;
      }

      fetchQuestionBenchmarks(selected.map((q) => q.id))
        .then((res) => setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions })))
        .catch(() => undefined);

      setActiveRunner({
        attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        title: req.title,
        mode: req.deliveryMode,
        sourceType: 'custom',
        timeLimitSeconds: req.timeLimitMinutes ? req.timeLimitMinutes * 60 : null,
        questions: selected,
      });
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Failed to build assessment.');
    } finally {
      setIsBuilding(false);
    }
  };

  const handleToggleBookmark = async (q: QuestionRecord) => {
    await toggleQuestionBookmark(q.id, {
      disciplineCode: q.disciplineCode,
      topicCode: q.topicCode,
      guidelineCode: q.guidelines?.[0],
    });
    await refreshLocalState();
  };

  const handleRetakeAttempt = async (attempt: LearnerAttemptRecord, missedOnly: boolean) => {
    const ids = attempt.items
      .filter((i) => (missedOnly ? i.isCorrect === false : true))
      .map((i) => i.questionId);
    if (ids.length === 0) return;
    const questions = await loadQuestionsWithBenchmarks(ids);
    setActiveRunner({
      attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      title: missedOnly ? `Missed Retry: ${attempt.title}` : `Retake: ${attempt.title}`,
      mode: 'tutor',
      sourceType: 'custom',
      timeLimitSeconds: null,
      questions,
    });
  };

  const bookmarkedIds = useMemo(
    () => new Set(mastery.filter((m) => m.bookmarked).map((m) => m.questionId)),
    [mastery],
  );
  const dueReviewCount = useMemo(() => countSpacedRepetitionDue(mastery), [mastery]);
  const missedCount = useMemo(
    () => mastery.filter((m) => m.timesSeen > 0 && m.timesCorrect < m.timesSeen).length,
    [mastery],
  );
  const weakestTopics = useMemo(() => computeWeakestTopics(attempts, { maxTopics: 1 }), [attempts]);
  const pendingAssignmentCount = useMemo(() => {
    let count = 0;
    for (const enr of enrollments) {
      for (const asg of enr.assignments) {
        const done = attempts.some((a) => a.assignmentId === asg.id && a.status === 'completed');
        if (!done) count += 1;
      }
    }
    return count;
  }, [enrollments, attempts]);

  if (loadingInit) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] text-[var(--text-secondary)]">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading MLSASCP Learners...
        </div>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] p-4">
        <Card className="max-w-md space-y-3 p-6 text-center">
          <h1 className="text-lg font-bold text-[var(--text-primary)]">Unable to load data</h1>
          <p className="text-sm text-[var(--text-secondary)]">{initError}</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] transition-colors">
      <LearnerNavbar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveRunner(null);
          setActiveAdaptive(null);
          setActiveTab(tab);
        }}
        pendingAssignmentCount={pendingAssignmentCount}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        githubSession={githubSession}
        githubAuthBusy={githubAuthBusy}
        onGitHubLogin={() => {
          setGithubAuthBusy(true);
          try {
            startGitHubOAuthFlow();
          } catch (err) {
            setGithubAuthBusy(false);
            showNotice(err instanceof Error ? err.message : 'GitHub sign-in unavailable.');
          }
        }}
        onGitHubLogout={async () => {
          await signOutGitHub();
          setGithubSession(null);
          setEnrollments([]);
          setSyncStatusLabel(null);
          await refreshLocalState();
        }}
        contributeBenchmarks={contributeBenchmarks}
        onToggleBenchmarks={async (next) => {
          setContributeBenchmarks(next);
          if (githubSession && isLearnerApiConfigured()) {
            try {
              await updateLearnerSettings(githubSession.accessToken, { contributeBenchmarks: next });
              showNotice(
                next
                  ? 'Anonymous global benchmark contribution enabled.'
                  : 'Opted out of anonymous global benchmarks.',
              );
            } catch {
              showNotice('Could not update benchmark preference.');
            }
          }
        }}
        syncStatusLabel={syncStatusLabel}
      />

      {notice && (
        <div className="mx-auto max-w-[1600px] px-4 pt-3 sm:px-6">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200">
            {notice}
          </div>
        </div>
      )}

      {githubSession && guestImportCount > 0 && !activeRunner && !activeAdaptive && (
        <div className="mx-auto max-w-[1600px] px-4 pt-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              Found <strong>{guestImportCount}</strong> local guest attempt(s) in this browser. Import them into your signed-in history?
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setGuestImportCount(0)}>
                Dismiss
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  const res = await importLocalLearnerAttemptsToAccount(githubSession.accessToken);
                  setGuestImportCount(0);
                  await refreshLocalState();
                  showNotice(`Imported ${res.imported} local attempt(s).`);
                }}
              >
                Import Attempts
              </Button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6">
        {activeAdaptive && manifest ? (
          <AdaptiveExamView
            manifest={manifest}
            catalogItem={activeAdaptive}
            isAuthenticated={Boolean(githubSession)}
            onExit={() => {
              setActiveAdaptive(null);
              void refreshLocalState();
            }}
            onNotice={showNotice}
          />
        ) : activeRunner ? (
          <LearnerExamRunner
            {...activeRunner}
            bookmarkedIds={bookmarkedIds}
            questionBenchmarks={questionBenchmarks}
            onToggleBookmark={handleToggleBookmark}
            onSaveProgress={async (record) => {
              await saveLearnerAttempt(record, { githubToken: githubSession?.accessToken });
              await refreshLocalState();
            }}
            onComplete={async (record) => {
              await saveLearnerAttempt(record, { githubToken: githubSession?.accessToken });
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
              showNotice(
                record.assignmentId
                  ? 'Assignment submitted and shared with your course!'
                  : 'Assessment saved to your history.',
              );
            }}
            onExit={() => {
              setActiveRunner(null);
              void refreshLocalState();
            }}
          />
        ) : activeTab === 'assessments' ? (
          <AssessmentsHubView
            prebuilts={prebuilts}
            enrollments={enrollments}
            attempts={attempts}
            benchmarks={benchmarks}
            dueReviewCount={dueReviewCount}
            missedCount={missedCount}
            bookmarkCount={bookmarkedIds.size}
            weakestTopicLabel={weakestTopics[0]?.topicCode ?? null}
            onStartPrebuilt={handleStartPrebuilt}
            onStartAdaptive={(quiz) => setActiveAdaptive(quiz)}
            onStartAssignment={handleStartAssignment}
            onQuickStartMode={(mode) => {
              setBuilderInitialMode(mode);
              setActiveTab('build');
            }}
            onOpenBuildTab={() => {
              setBuilderInitialMode('topics');
              setActiveTab('build');
            }}
            onOpenEducatorsTab={() => setActiveTab('educators')}
          />
        ) : activeTab === 'build' ? (
          <AssessmentBuilderView
            manifest={manifest}
            attempts={attempts}
            mastery={mastery}
            initialMode={builderInitialMode}
            isBuilding={isBuilding}
            buildError={buildError}
            onBuildAndStart={handleBuildAndStart}
          />
        ) : activeTab === 'history' ? (
          <AttemptHistoryView
            attempts={attempts}
            enrollments={enrollments}
            isSignedIn={Boolean(githubSession)}
            onShareAttempts={async (attemptIds, courseIds) => {
              if (!githubSession) return;
              await shareAttemptsWithCourses(githubSession.accessToken, attemptIds, courseIds);
              await refreshRemoteState(githubSession);
              showNotice('Selected attempt(s) shared with educator course.');
            }}
            onUnshareAttempt={async (shareId) => {
              if (!githubSession) return;
              await revokeSharedAttempt(githubSession.accessToken, shareId);
              await refreshRemoteState(githubSession);
              showNotice('Attempt share revoked.');
            }}
            onRetakeAttempt={handleRetakeAttempt}
          />
        ) : activeTab === 'stats' ? (
          <LearnerStatsView
            attempts={attempts}
            manifest={manifest}
            benchmarks={benchmarks}
            dailyGoalQuestions={dailyGoalQuestions}
            onPracticeWeakTopic={(disciplineCode, topicCode) => {
              void handleBuildAndStart({
                mode: 'topics',
                deliveryMode: 'tutor',
                questionCount: 10,
                timeLimitMinutes: null,
                title: `Drill: ${topicCode}`,
                topicCriteria: {
                  disciplines: [disciplineCode],
                  topicCodes: [topicCode],
                  guidelines: [],
                  bloomLevels: [],
                  difficultyMin: 1,
                  difficultyMax: 5,
                  unseenOnly: false,
                  questionCount: 10,
                },
              });
            }}
          />
        ) : (
          <MyEducatorsView
            isSignedIn={Boolean(githubSession)}
            enrollments={enrollments}
            initialInviteCode={initialInviteCode}
            onGitHubLogin={() => startGitHubOAuthFlow()}
            onJoinCourse={async (input) => {
              if (!githubSession) return;
              await joinCourseByInviteCode(githubSession.accessToken, input);
              await refreshRemoteState(githubSession);
            }}
            onUpdateIdentity={async (enrollmentId, input) => {
              if (!githubSession) return;
              await updateEnrollmentIdentity(githubSession.accessToken, enrollmentId, input);
              await refreshRemoteState(githubSession);
              showNotice('Course roster details updated.');
            }}
            onUnlinkCourse={async (enrollmentId, revokeShares) => {
              if (!githubSession) return;
              await unlinkEnrollment(githubSession.accessToken, enrollmentId, revokeShares);
              await refreshRemoteState(githubSession);
              showNotice('Course unlinked.');
            }}
            onUnshareAttempt={async (shareId) => {
              if (!githubSession) return;
              await revokeSharedAttempt(githubSession.accessToken, shareId);
              await refreshRemoteState(githubSession);
              showNotice('Attempt share revoked.');
            }}
          />
        )}
      </main>
    </div>
  );
}

export default LearnerApp;

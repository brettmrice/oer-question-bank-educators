import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdaptiveExamView } from '@/components/AdaptiveExamView';
import {
  ASSESSMENT_PREPARE_HOLD_MS,
  AssessmentDeliveryLayout,
  AssessmentPreparingCard,
} from '@/components/AssessmentDeliveryShell';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Card } from '@/components/ui/primitives';
import { AssessmentsHubView } from '@/learner/AssessmentsHubView';
import {
  createInitialAssessmentsSessionState,
  createInitialCustomBuildSessionState,
  type AssessmentsSessionState,
} from '@/learner/assessmentsSessionState';
import { type CustomBuildLaunchPayload } from '@/learner/CustomBuildPanel';
import { AttemptHistoryView } from '@/learner/AttemptHistoryView';
import { LearnerExamRunner } from '@/learner/LearnerExamRunner';
import {
  LearnerHeaderNoticeOverlay,
  type LearnerNotice,
  type LearnerNoticeTone,
} from '@/learner/LearnerHeaderNoticeOverlay';
import { LearnerNavbar, type LearnerTab } from '@/learner/LearnerNavbar';
import { LearnerStatsView } from '@/learner/LearnerStatsView';
import { MyEducatorsView } from '@/learner/MyEducatorsView';
import {
  db,
  setActiveWorkspaceScope,
  type AdaptiveAttemptRecord,
  type LearnerAttemptRecord,
  type QuestionMasteryRecord,
} from '@/lib/db';
import {
  allocateDisciplineQuotas,
  buildInterleavedDisciplineSchedule,
  calibrateItemDifficulty,
  thetaToScaledScore,
} from '@/lib/adaptiveEngine';
import {
  ensureShardsRegistered,
  fetchQuestionsByIds,
  getDuckDB,
  queryCandidateQuestionsForBuilder,
} from '@/lib/duckdb';
import {
  completeGitHubOAuthCallback,
  consumePendingJoinCode,
  getUserScopeKey,
  isEducatorContributor,
  restoreGitHubSession,
  signOutGitHub,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import { VocabularyIndex } from '@/lib/fuzzySearch';
import { setSearchVocabulary } from '@/lib/queryBuilder';
import { fetchPrebuiltFromGist } from '@/lib/githubApi';
import { parsePrebuiltLocationHash } from '@/lib/prebuiltShare';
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
} from '@/lib/learnerApi';
import {
  deleteLearnerAttempt,
  getLocalGuestLearnerAttemptCount,
  importLocalLearnerAttemptsToAccount,
  listLearnerAttempts,
  listQuestionMastery,
  recordAdaptiveAttemptAsLearnerAttempt,
  recordAdaptiveCompletionAsLearnerAttempt,
  saveLearnerAttempt,
  setLearnerAttemptArchived,
  syncAttemptsFromRemote,
  toggleQuestionBookmark,
} from '@/lib/learnerAttemptStore';
import { resolveCustomBuildHistoryTitle } from '@/lib/learnerAssessmentBuilder';
import {
  selectTopicGuidelineQuestions,
  type TopicBuilderCriteria,
} from '@/lib/learnerBuilderEngine';
import { fetchManifest, fetchPrebuiltCatalog, fetchVocabulary } from '@/lib/manifest';
import { DEFAULT_FILTERS, type AdaptiveMode, type ManifestData, type PreBuiltQuizSummary, type QuestionRecord } from '@/types/question';
import { cn } from '@/lib/utils';

interface ActiveRunnerSession {
  attemptId: string;
  title: string;
  historyTitle?: string;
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
  endless?: boolean;
  resumeAttempt?: LearnerAttemptRecord;
  reviewMode?: boolean;
  fromCustomBuilder?: boolean;
}

interface PreparingAssessmentState {
  action: 'preparing' | 'resuming' | 'reviewing';
  title: string;
  progress: number | null;
  error: string | null;
  retry: () => void;
}

export function LearnerApp(): React.ReactElement {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem('oer_theme') ?? window.localStorage.getItem('mls_oer_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [activeTab, setActiveTab] = useState<LearnerTab>('assessments');
  const [assessmentsSession, setAssessmentsSession] = useState<AssessmentsSessionState>(
    createInitialAssessmentsSessionState,
  );
  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [prebuilts, setPrebuilts] = useState<PreBuiltQuizSummary[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [githubSession, setGithubSession] = useState<GitHubSession | null>(null);
  const [githubAuthBusy, setGithubAuthBusy] = useState(false);
  const [localOnlyOpen, setLocalOnlyOpen] = useState(false);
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
  const [preparingSession, setPreparingSession] = useState<PreparingAssessmentState | null>(null);
  const [exitedCustomBuild, setExitedCustomBuild] = useState<{
    title: string;
    historyTitle: string;
    savedToHistory: boolean;
    attemptRecord: LearnerAttemptRecord;
  } | null>(null);
  const [activeAdaptive, setActiveAdaptive] = useState<{
    quiz: PreBuiltQuizSummary;
    questionCount?: number;
    mode?: AdaptiveMode;
    endless?: boolean;
    autoStart?: boolean;
    resumeAttempt?: AdaptiveAttemptRecord;
  } | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [notice, setNotice] = useState<LearnerNotice | null>(null);
  const noticeIdRef = useRef(0);

  const [initialInviteCode, setInitialInviteCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return (
      new URLSearchParams(window.location.search).get('join')?.toUpperCase() ||
      consumePendingJoinCode()
    );
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('oer_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const canAccessEducators = useMemo(() => isEducatorContributor(githubSession), [githubSession]);

  useEffect(() => {
    if (activeTab === 'educators' && !canAccessEducators) {
      setActiveTab('assessments');
    }
  }, [activeTab, canAccessEducators]);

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
        if (oauthResult.error) {
          showNotice(oauthResult.error, 'error');
        }
        const pendingJoin = consumePendingJoinCode();
        if (pendingJoin) {
          setInitialInviteCode(pendingJoin);
        }
        const session = oauthResult.session ?? (await restoreGitHubSession()).session;
        if (session) {
          setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
          setGithubSession(session);
          const pendingGuest = await getLocalGuestLearnerAttemptCount();
          setGuestImportCount(pendingGuest);
        } else {
          setActiveWorkspaceScope('local');
        }

        // Load fuzzy search vocabulary lazily in background
        fetchVocabulary(loadedManifest)
          .then((entries) => {
            if (!cancelled) setSearchVocabulary(new VocabularyIndex(entries));
          })
          .catch(() => undefined);

        // Support #prebuilt=... share links on Learner app
        if (typeof window !== 'undefined' && window.location.hash.includes('prebuilt=')) {
          const parsedHash = parsePrebuiltLocationHash(window.location.hash);
          if (parsedHash?.kind === 'catalog' && parsedHash.refId) {
            const cat = loadedPrebuilts.find((p) => p.id === parsedHash.refId);
            if (cat) {
              if (cat.kind === 'adaptive') {
                setActiveAdaptive({ quiz: cat, autoStart: false });
              } else {
                void handleStartPrebuilt(cat, parsedHash.mode === 'practice' ? 'tutor' : 'exam');
              }
            }
          } else if (parsedHash?.kind === 'lz' && parsedHash.payload) {
            const shared = parsedHash.payload;
            void runWithPreparingScreen({
              action: 'preparing',
              title: shared.title,
              retry: () => {
                void runWithPreparingScreen({
                  action: 'preparing',
                  title: shared.title,
                  retry: () => undefined,
                  task: async (setProgress) => {
                    setProgress(40);
                    const qs = await loadQuestionsWithBenchmarks(shared.questionIds);
                    if (qs.length === 0) throw new Error('Could not load questions for this link.');
                    setProgress(85);
                    return {
                      attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
                      title: shared.title,
                      mode: parsedHash.mode === 'practice' ? 'tutor' : 'exam',
                      sourceType: 'prebuilt',
                      timeLimitSeconds: null,
                      questions: qs,
                    };
                  },
                });
              },
              task: async (setProgress) => {
                setProgress(40);
                const qs = await loadQuestionsWithBenchmarks(shared.questionIds);
                if (cancelled || qs.length === 0) return null;
                setProgress(85);
                return {
                  attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
                  title: shared.title,
                  mode: parsedHash.mode === 'practice' ? 'tutor' : 'exam',
                  sourceType: 'prebuilt',
                  timeLimitSeconds: null,
                  questions: qs,
                };
              },
            });
          } else if (parsedHash?.kind === 'gist' && parsedHash.refId) {
            const refId = parsedHash.refId;
            void runWithPreparingScreen({
              action: 'preparing',
              title: 'Shared Assessment',
              retry: () => undefined,
              task: async (setProgress) => {
                setProgress(25);
                const shared = await fetchPrebuiltFromGist(refId);
                setPreparingSession((prev) => (prev ? { ...prev, title: shared.title } : prev));
                setProgress(55);
                const qs = await loadQuestionsWithBenchmarks(shared.questionIds);
                if (cancelled || qs.length === 0) return null;
                setProgress(85);
                return {
                  attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
                  title: shared.title,
                  mode: parsedHash.mode === 'practice' ? 'tutor' : 'exam',
                  sourceType: 'prebuilt',
                  timeLimitSeconds: null,
                  questions: qs,
                };
              },
            });
          }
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

  const showNotice = useCallback((message: string, tone: LearnerNoticeTone = 'info') => {
    noticeIdRef.current += 1;
    setNotice({ id: noticeIdRef.current, message, tone });
  }, []);

  const handleAdaptiveNotice = useCallback(
    (msg: string) => {
      const tone: LearnerNoticeTone = /time expired/i.test(msg) ? 'info' : 'error';
      showNotice(msg, tone);
    },
    [showNotice],
  );

  useEffect(() => {
    if (loadingInit || !initialInviteCode) return;
    if (canAccessEducators) {
      setActiveTab('educators');
      return;
    }
    showNotice(
      githubSession
        ? 'Course enrollment requires a verified institutional email on your GitHub account.'
        : 'Sign in with a GitHub account that has a verified institutional email to join a course.',
      'info',
    );
  }, [loadingInit, initialInviteCode, canAccessEducators, githubSession, showNotice]);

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

  const runWithPreparingScreen = useCallback(
    async (opts: {
      action: 'preparing' | 'resuming' | 'reviewing';
      title: string;
      task: (setProgress: (pct: number) => void) => Promise<ActiveRunnerSession | null>;
      retry: () => void;
    }) => {
      setIsBuilding(true);
      setPreparingSession({
        action: opts.action,
        title: opts.title,
        progress: 15,
        error: null,
        retry: opts.retry,
      });
      const setProgress = (pct: number) => {
        setPreparingSession((prev) => (prev ? { ...prev, progress: pct } : prev));
      };
      try {
        const nextRunner = await opts.task(setProgress);
        if (!nextRunner) {
          return;
        }
        setProgress(100);
        await new Promise<void>((resolve) => setTimeout(resolve, ASSESSMENT_PREPARE_HOLD_MS));
        setPreparingSession(null);
        setActiveRunner(nextRunner);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : opts.action === 'resuming'
              ? 'Failed to resume assessment.'
              : 'Failed to prepare assessment.';
        setPreparingSession((prev) => (prev ? { ...prev, error: msg, progress: null } : prev));
      } finally {
        setIsBuilding(false);
      }
    },
    [],
  );

  const handleStartPrebuilt = async (quiz: PreBuiltQuizSummary, mode: 'tutor' | 'exam') => {
    await runWithPreparingScreen({
      action: 'preparing',
      title: quiz.title,
      retry: () => void handleStartPrebuilt(quiz, mode),
      task: async (setProgress) => {
        setProgress(35);
        const questions = await loadQuestionsWithBenchmarks(quiz.questionIds);
        if (questions.length === 0) {
          throw new Error('Could not load questions for this assessment.');
        }
        setProgress(85);
        return {
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          title: quiz.title,
          mode,
          sourceType: 'prebuilt',
          sourceId: quiz.id,
          timeLimitSeconds:
            mode === 'exam'
              ? quiz.estimatedMinutes && quiz.estimatedMinutes > 0
                ? quiz.estimatedMinutes * 60
                : Math.max(300, questions.length * 90)
              : null,
          questions,
        };
      },
    });
  };

  const handleLaunchCustomBuild = async (payload: CustomBuildLaunchPayload) => {
    if (!manifest || payload.questionIds.length === 0) return;
    const displayTitle = payload.title.trim() || 'Custom Build';
    await runWithPreparingScreen({
      action: 'preparing',
      title: displayTitle,
      retry: () => void handleLaunchCustomBuild(payload),
      task: async (setProgress) => {
        setProgress(35);
        const questions = await loadQuestionsWithBenchmarks(payload.questionIds);
        if (questions.length === 0) {
          throw new Error('Could not load questions for this custom build.');
        }
        setProgress(85);
        const historyTitle = resolveCustomBuildHistoryTitle(
          displayTitle,
          attempts.map((a) => a.title),
        );
        setExitedCustomBuild(null);
        return {
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          title: displayTitle,
          historyTitle,
          mode: payload.mode,
          sourceType: 'custom',
          timeLimitSeconds: payload.timeLimitSeconds,
          questions,
          endless: Boolean(payload.endless),
          fromCustomBuilder: true,
        };
      },
    });
  };

  const handlePracticeWeakTopic = async (disciplineCode: string, topicCode: string) => {
    if (!manifest) return;
    const drillTitle = `Drill: ${topicCode}`;
    await runWithPreparingScreen({
      action: 'preparing',
      title: drillTitle,
      retry: () => void handlePracticeWeakTopic(disciplineCode, topicCode),
      task: async (setProgress) => {
        setProgress(30);
        const masteryMap = new Map(mastery.map((m) => [m.questionId, m]));
        const criteria: TopicBuilderCriteria = {
          disciplines: [disciplineCode],
          topicCodes: [topicCode],
          guidelines: [],
          bloomLevels: [],
          difficultyMin: 1,
          difficultyMax: 10,
          unseenOnly: false,
          questionCount: 10,
        };
        const candidates = await queryCandidateQuestionsForBuilder(
          manifest,
          {
            ...DEFAULT_FILTERS,
            disciplines: criteria.disciplines,
            topicCodes: criteria.topicCodes,
          },
          80,
        );
        setProgress(75);
        const selected = selectTopicGuidelineQuestions(candidates, criteria, masteryMap);
        if (selected.length === 0) {
          throw new Error('No matching questions found for this topic.');
        }
        fetchQuestionBenchmarks(selected.map((q) => q.id))
          .then((res) => setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions })))
          .catch(() => undefined);
        return {
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          title: drillTitle,
          mode: 'tutor',
          sourceType: 'custom',
          timeLimitSeconds: null,
          questions: selected,
        };
      },
    });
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
    const retakeTitle = missedOnly ? `Missed Retry: ${attempt.title}` : `Retake: ${attempt.title}`;
    await runWithPreparingScreen({
      action: 'preparing',
      title: retakeTitle,
      retry: () => void handleRetakeAttempt(attempt, missedOnly),
      task: async (setProgress) => {
        setProgress(35);
        const questions = await loadQuestionsWithBenchmarks(ids);
        if (questions.length === 0) {
          throw new Error('Could not load questions for this retry.');
        }
        setProgress(85);
        return {
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          title: retakeTitle,
          mode: 'tutor',
          sourceType: 'custom',
          timeLimitSeconds: null,
          questions,
        };
      },
    });
  };

  const handleResumeAdaptiveAttempt = async (attempt: LearnerAttemptRecord) => {
    const adaptiveId = attempt.id.startsWith('l_adp_') ? attempt.id.slice('l_adp_'.length) : attempt.id;
    const quiz =
      prebuilts.find((p) => p.id === attempt.sourceId && p.adaptiveConfig) ??
      prebuilts.find((p) => p.adaptiveConfig);
    if (!quiz || !quiz.adaptiveConfig) {
      showNotice('Adaptive exam configuration could not be found for this attempt.', 'error');
      return;
    }

    let savedAdaptive = await db.adaptiveAttempts.get(adaptiveId);
    if (!savedAdaptive) {
      const cfg = quiz.adaptiveConfig;
      const availableDisciplines = new Set(cfg.allowedDisciplines);
      const quotas = allocateDisciplineQuotas(
        attempt.totalQuestions,
        cfg.disciplineWeights,
        availableDisciplines,
      );
      const disciplineSchedule = buildInterleavedDisciplineSchedule(quotas);
      const scaled = thetaToScaledScore(attempt.adaptiveTheta ?? 0, 0.5);
      const preset =
        cfg.presets.find((p) => p.questionCount === attempt.totalQuestions) ?? cfg.presets[0];

      savedAdaptive = {
        id: adaptiveId,
        catalogId: quiz.id,
        title: attempt.title,
        mode: attempt.mode,
        presetId: preset?.id ?? 'full',
        totalQuestions: attempt.totalQuestions,
        timeLimitSeconds: attempt.timeLimitSeconds,
        remainingSeconds: attempt.remainingSeconds,
        elapsedSeconds: attempt.elapsedSeconds,
        status: 'in_progress',
        disciplineSchedule,
        items: attempt.items.map((item) => ({
          index: item.index,
          questionId: item.questionId,
          topicCode: item.topicCode,
          disciplineCode: item.disciplineCode,
          bloomLevel: item.bloomLevel,
          difficulty: item.difficulty,
          b: calibrateItemDifficulty(item.difficulty, item.bloomLevel),
          selectedOption: item.selectedOption,
          correctOption: item.correctOption ?? '',
          isCorrect: item.isCorrect,
          flagged: item.flagged,
          eliminatedOptions: item.eliminatedOptions ?? [],
          locked: attempt.mode === 'tutor' && item.selectedOption !== null,
          thetaAfter: attempt.adaptiveTheta ?? 0,
          seAfter: 0.5,
          scaledAfter: scaled.score,
          ciLowAfter: scaled.ciLow,
          ciHighAfter: scaled.ciHigh,
        })),
        currentIndex: attempt.currentIndex,
        currentTheta: attempt.adaptiveTheta ?? 0,
        currentSe: 0.5,
        startedAt: attempt.startedAt,
        updatedAt: attempt.updatedAt,
      };
      await db.adaptiveAttempts.put(savedAdaptive);
    }

    setActiveAdaptive({
      quiz,
      mode: savedAdaptive.mode,
      questionCount: savedAdaptive.totalQuestions,
      autoStart: true,
      resumeAttempt: savedAdaptive,
    });
  };

  const handleResumeFixedAttempt = async (attempt: LearnerAttemptRecord) => {
    const ids = attempt.items.map((i) => i.questionId).filter(Boolean);
    if (ids.length === 0) {
      showNotice('No saved questions were found for this attempt.', 'error');
      return;
    }
    await runWithPreparingScreen({
      action: 'resuming',
      title: attempt.title,
      retry: () => void handleResumeFixedAttempt(attempt),
      task: async (setProgress) => {
        setProgress(35);
        const loaded = await loadQuestionsWithBenchmarks(ids);
        const byId = new Map(loaded.map((q) => [q.id, q]));
        const orderedQuestions = ids
          .map((id) => byId.get(id))
          .filter((q): q is QuestionRecord => Boolean(q));
        if (orderedQuestions.length === 0) {
          throw new Error('Could not load questions for this saved attempt.');
        }
        setProgress(85);
        return {
          attemptId: attempt.id,
          title: attempt.title,
          historyTitle: attempt.title,
          mode: attempt.mode,
          sourceType: attempt.sourceType,
          sourceId: attempt.sourceId,
          assignmentId: attempt.assignmentId,
          courseId: attempt.courseId,
          courseTitle: attempt.courseTitle,
          feedbackPolicy: attempt.feedbackPolicy,
          dueAt: attempt.dueAt,
          timeLimitSeconds: attempt.timeLimitSeconds,
          questions: orderedQuestions,
          resumeAttempt: attempt,
        };
      },
    });
  };

  const handleResumeAttempt = async (attempt: LearnerAttemptRecord) => {
    if (attempt.kind === 'adaptive') {
      await handleResumeAdaptiveAttempt(attempt);
    } else {
      await handleResumeFixedAttempt(attempt);
    }
  };

  const handleDiscardAttempt = async (attempt: LearnerAttemptRecord) => {
    await deleteLearnerAttempt(attempt.id, { githubToken: githubSession?.accessToken });
    await refreshLocalState();
    if (githubSession) void refreshRemoteState(githubSession);
  };

  const handleArchiveAttempt = async (attempt: LearnerAttemptRecord, archived: boolean) => {
    await setLearnerAttemptArchived(attempt.id, archived, {
      githubToken: githubSession?.accessToken,
    });
    await refreshLocalState();
  };

  const handleReviewAttempt = async (attempt: LearnerAttemptRecord) => {
    const ids = attempt.items.map((i) => i.questionId).filter(Boolean);
    if (ids.length === 0) {
      showNotice('No saved questions were found for this attempt.', 'error');
      return;
    }
    await runWithPreparingScreen({
      action: 'reviewing',
      title: attempt.title,
      retry: () => void handleReviewAttempt(attempt),
      task: async (setProgress) => {
        setProgress(35);
        const loaded = await loadQuestionsWithBenchmarks(ids);
        const byId = new Map(loaded.map((q) => [q.id, q]));
        const orderedQuestions = ids
          .map((id) => byId.get(id))
          .filter((q): q is QuestionRecord => Boolean(q));
        if (orderedQuestions.length === 0) {
          throw new Error('Could not load questions for this assessment review.');
        }
        setProgress(85);
        return {
          attemptId: attempt.id,
          title: attempt.title,
          historyTitle: attempt.title,
          mode: attempt.mode,
          sourceType: attempt.sourceType,
          sourceId: attempt.sourceId,
          assignmentId: attempt.assignmentId,
          courseId: attempt.courseId,
          courseTitle: attempt.courseTitle,
          feedbackPolicy: attempt.feedbackPolicy,
          dueAt: attempt.dueAt,
          timeLimitSeconds: null,
          questions: orderedQuestions,
          resumeAttempt: attempt,
          reviewMode: true,
        };
      },
    });
  };

  const bookmarkedIds = useMemo(
    () => new Set(mastery.filter((m) => m.bookmarked).map((m) => m.questionId)),
    [mastery],
  );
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
        manifest={manifest}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveRunner(null);
          setActiveAdaptive(null);
          setActiveTab(tab);
        }}
        hideNavigation={Boolean(activeRunner || activeAdaptive)}
        pendingAssignmentCount={pendingAssignmentCount}
        localAttemptCount={attempts.length}
        localBookmarkCount={bookmarkedIds.size}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        githubSession={githubSession}
        githubAuthBusy={githubAuthBusy}
        onGitHubLogin={(options) => {
          setGithubAuthBusy(true);
          try {
            startGitHubOAuthFlow(options);
          } catch (err) {
            setGithubAuthBusy(false);
            showNotice(err instanceof Error ? err.message : 'GitHub sign-in unavailable.', 'error');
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
                next ? 'success' : 'info',
              );
            } catch {
              showNotice('Could not update benchmark preference.', 'error');
            }
          }
        }}
        syncStatusLabel={syncStatusLabel}
        localOnlyOpen={localOnlyOpen}
        onLocalOnlyOpenChange={setLocalOnlyOpen}
      />

      <LearnerHeaderNoticeOverlay
        notice={notice}
        onDismissNotice={(id) => setNotice((curr) => (curr?.id === id ? null : curr))}
        guestImportCount={guestImportCount}
        showGuestImport={Boolean(
          githubSession &&
            guestImportCount > 0 &&
            !preparingSession &&
            !activeRunner &&
            !activeAdaptive,
        )}
        onDismissGuestImport={() => setGuestImportCount(0)}
        onImportGuestAttempts={async () => {
          if (!githubSession) return;
          const res = await importLocalLearnerAttemptsToAccount(githubSession.accessToken);
          setGuestImportCount(0);
          await refreshLocalState();
          showNotice(`Imported ${res.imported} local attempt(s).`, 'success');
        }}
      />

      <main
        className={cn(
          'mx-auto max-w-[1600px] px-4 sm:px-6',
          preparingSession || activeRunner || activeAdaptive
            ? ''
            : activeTab === 'assessments' || activeTab === 'history'
              ? githubSession
                ? 'pt-1 pb-20'
                : 'pt-1 pb-32'
              : githubSession
                ? 'py-6 pb-24'
                : 'py-6 pb-36',
        )}
      >
        {preparingSession ? (
          <AssessmentDeliveryLayout>
            <AssessmentPreparingCard
              action={preparingSession.action}
              title={preparingSession.title}
              progress={preparingSession.progress}
              error={preparingSession.error}
              onBack={() => setPreparingSession(null)}
              onRetry={preparingSession.retry}
            />
          </AssessmentDeliveryLayout>
        ) : activeAdaptive && manifest ? (
          <AdaptiveExamView
            key={`${activeAdaptive.quiz.id}:${activeAdaptive.resumeAttempt?.id ?? 'new'}`}
            manifest={manifest}
            catalogItem={activeAdaptive.quiz}
            initialMode={activeAdaptive.mode}
            initialQuestionCount={activeAdaptive.questionCount}
            endless={activeAdaptive.endless}
            autoStart={activeAdaptive.autoStart}
            resumeAttempt={activeAdaptive.resumeAttempt}
            isEducatorPreview={false}
            isAuthenticated={Boolean(githubSession)}
            githubAuthBusy={githubAuthBusy}
            onOpenLocalOnlyModal={() => setLocalOnlyOpen(true)}
            onPause={async (paused) => {
              await recordAdaptiveAttemptAsLearnerAttempt(paused, {
                githubToken: githubSession?.accessToken,
              });
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
              setActiveTab('history');
            }}
            onComplete={async (completed) => {
              await recordAdaptiveCompletionAsLearnerAttempt(completed, {
                githubToken: githubSession?.accessToken,
              });
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
            }}
            onExit={() => {
              setActiveAdaptive(null);
              void refreshLocalState();
            }}
            onNotice={handleAdaptiveNotice}
          />
        ) : activeRunner ? (
          <LearnerExamRunner
            attemptId={activeRunner.attemptId}
            title={activeRunner.title}
            mode={activeRunner.mode}
            sourceType={activeRunner.sourceType}
            sourceId={activeRunner.sourceId}
            assignmentId={activeRunner.assignmentId}
            courseId={activeRunner.courseId}
            courseTitle={activeRunner.courseTitle}
            feedbackPolicy={activeRunner.feedbackPolicy}
            dueAt={activeRunner.dueAt}
            timeLimitSeconds={activeRunner.timeLimitSeconds}
            questions={activeRunner.questions}
            endless={activeRunner.endless}
            resumeAttempt={activeRunner.resumeAttempt}
            reviewMode={activeRunner.reviewMode}
            bookmarkedIds={bookmarkedIds}
            questionBenchmarks={questionBenchmarks}
            onToggleBookmark={handleToggleBookmark}
            onSaveProgress={async (record) => {
              await saveLearnerAttempt(
                { ...record, title: activeRunner.historyTitle ?? record.title },
                {
                  githubToken: githubSession?.accessToken,
                  syncRemote: false,
                },
              );
            }}
            onComplete={async (record) => {
              await saveLearnerAttempt(
                { ...record, title: activeRunner.historyTitle ?? record.title },
                { githubToken: githubSession?.accessToken },
              );
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
              showNotice(
                record.assignmentId
                  ? 'Assignment submitted and shared with your course!'
                  : 'Assessment saved to your history.',
                'success',
              );
            }}
            onExit={(info) => {
              const exitingRunner = activeRunner;
              if (
                exitingRunner?.fromCustomBuilder &&
                !info?.completed &&
                info?.attemptRecord
              ) {
                setExitedCustomBuild({
                  title: exitingRunner.title,
                  historyTitle: exitingRunner.historyTitle ?? exitingRunner.title,
                  savedToHistory: info.savedToHistory,
                  attemptRecord: {
                    ...info.attemptRecord,
                    title: exitingRunner.historyTitle ?? info.attemptRecord.title,
                  },
                });
              }
              setActiveRunner(null);
              void refreshLocalState();
            }}
          />
        ) : activeTab === 'assessments' || activeTab === 'history' ? (
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center">
            <div className="w-full overflow-x-clip">
              <div
                className={cn(
                  'flex w-[200%] items-start transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                  activeTab === 'history' ? '-translate-x-1/2' : 'translate-x-0',
                )}
              >
                <div
                  aria-hidden={activeTab !== 'assessments'}
                  className={cn(
                    'w-1/2 shrink-0',
                    activeTab !== 'assessments' && 'pointer-events-none',
                  )}
                >
                  <AssessmentsHubView
                    manifest={manifest}
                    prebuilts={prebuilts}
                    mastery={mastery}
                    sessionState={assessmentsSession}
                    onSessionStateChange={setAssessmentsSession}
                    isLaunching={isBuilding}
                    isSignedIn={Boolean(githubSession)}
                    hideLoginBanner={true}
                    githubAuthBusy={githubAuthBusy}
                    onOpenSignIn={() => setLocalOnlyOpen(true)}
                    onStartAdaptive={(quiz, options) =>
                      setActiveAdaptive({
                        quiz,
                        questionCount: options.questionCount,
                        mode: options.mode,
                        endless: Boolean(options.endless),
                        autoStart: true,
                      })
                    }
                    onLaunchCustomBuild={handleLaunchCustomBuild}
                    exitedCustomBuild={
                      exitedCustomBuild
                        ? {
                            title: exitedCustomBuild.title,
                            savedToHistory: exitedCustomBuild.savedToHistory,
                          }
                        : null
                    }
                    onEditExistingCustomBuild={() => {
                      setExitedCustomBuild(null);
                      setAssessmentsSession((prev) => ({
                        ...prev,
                        subView: 'custom',
                        customBuild: { ...prev.customBuild, step: 'build' },
                      }));
                    }}
                    onStartNewCustomBuild={async () => {
                      if (exitedCustomBuild && !exitedCustomBuild.savedToHistory) {
                        await saveLearnerAttempt(exitedCustomBuild.attemptRecord, {
                          githubToken: githubSession?.accessToken,
                          syncRemote: false,
                        });
                        await refreshLocalState();
                        showNotice(`"${exitedCustomBuild.historyTitle}" saved to your history.`, 'success');
                      }
                      setExitedCustomBuild(null);
                      setAssessmentsSession((prev) => ({
                        ...prev,
                        subView: 'custom',
                        customBuild: createInitialCustomBuildSessionState(),
                      }));
                    }}
                  />
                </div>
                <div
                  aria-hidden={activeTab !== 'history'}
                  className={cn(
                    'w-1/2 shrink-0',
                    activeTab !== 'history' && 'pointer-events-none',
                  )}
                >
                  <AttemptHistoryView
                    attempts={attempts}
                    enrollments={enrollments}
                    isSignedIn={Boolean(githubSession)}
                    hideLoginBanner={true}
                    githubAuthBusy={githubAuthBusy}
                    onOpenSignIn={() => setLocalOnlyOpen(true)}
                    onShareAttempts={async (attemptIds, courseIds) => {
                      if (!githubSession) return;
                      await shareAttemptsWithCourses(githubSession.accessToken, attemptIds, courseIds);
                      await refreshRemoteState(githubSession);
                      showNotice('Selected attempt(s) shared with educator course.', 'success');
                    }}
                    onUnshareAttempt={async (shareId) => {
                      if (!githubSession) return;
                      await revokeSharedAttempt(githubSession.accessToken, shareId);
                      await refreshRemoteState(githubSession);
                      showNotice('Attempt share revoked.', 'info');
                    }}
                    onRetakeAttempt={handleRetakeAttempt}
                    onReviewAttempt={(a) => void handleReviewAttempt(a)}
                    onResumeAttempt={(a) => void handleResumeAttempt(a)}
                    onDiscardAttempt={handleDiscardAttempt}
                    onArchiveAttempt={handleArchiveAttempt}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'stats' ? (
          <LearnerStatsView
            attempts={attempts}
            manifest={manifest}
            benchmarks={benchmarks}
            dailyGoalQuestions={dailyGoalQuestions}
            isSignedIn={Boolean(githubSession)}
            hideLoginBanner={true}
            githubAuthBusy={githubAuthBusy}
            onOpenSignIn={() => setLocalOnlyOpen(true)}
            onPracticeWeakTopic={(disciplineCode, topicCode) => {
              void handlePracticeWeakTopic(disciplineCode, topicCode);
            }}
          />
        ) : activeTab === 'educators' && canAccessEducators ? (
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
              showNotice('Course roster details updated.', 'success');
            }}
            onUnlinkCourse={async (enrollmentId, revokeShares) => {
              if (!githubSession) return;
              await unlinkEnrollment(githubSession.accessToken, enrollmentId, revokeShares);
              await refreshRemoteState(githubSession);
              showNotice('Course unlinked.', 'info');
            }}
            onUnshareAttempt={async (shareId) => {
              if (!githubSession) return;
              await revokeSharedAttempt(githubSession.accessToken, shareId);
              await refreshRemoteState(githubSession);
              showNotice('Attempt share revoked.', 'info');
            }}
          />
        ) : (
          <AssessmentsHubView
            manifest={manifest}
            prebuilts={prebuilts}
            mastery={mastery}
            sessionState={assessmentsSession}
            onSessionStateChange={setAssessmentsSession}
            isLaunching={isBuilding}
            isSignedIn={Boolean(githubSession)}
            hideLoginBanner={true}
            githubAuthBusy={githubAuthBusy}
            onOpenSignIn={() => setLocalOnlyOpen(true)}
            onStartAdaptive={(quiz, options) =>
              setActiveAdaptive({
                quiz,
                questionCount: options.questionCount,
                mode: options.mode,
                endless: Boolean(options.endless),
                autoStart: true,
              })
            }
            onLaunchCustomBuild={handleLaunchCustomBuild}
            exitedCustomBuild={
              exitedCustomBuild
                ? {
                    title: exitedCustomBuild.title,
                    savedToHistory: exitedCustomBuild.savedToHistory,
                  }
                : null
            }
            onEditExistingCustomBuild={() => {
              setExitedCustomBuild(null);
              setAssessmentsSession((prev) => ({
                ...prev,
                subView: 'custom',
                customBuild: { ...prev.customBuild, step: 'build' },
              }));
            }}
            onStartNewCustomBuild={async () => {
              if (exitedCustomBuild && !exitedCustomBuild.savedToHistory) {
                await saveLearnerAttempt(exitedCustomBuild.attemptRecord, {
                  githubToken: githubSession?.accessToken,
                  syncRemote: false,
                });
                await refreshLocalState();
                showNotice(`"${exitedCustomBuild.historyTitle}" saved to your history.`, 'success');
              }
              setExitedCustomBuild(null);
              setAssessmentsSession((prev) => ({
                ...prev,
                subView: 'custom',
                customBuild: createInitialCustomBuildSessionState(),
              }));
            }}
          />
        )}
      </main>

      {!githubSession && !preparingSession && !activeRunner && !activeAdaptive && (
        <div
          data-testid="learner-login-banner"
          className="fixed bottom-[4.625rem] left-1/2 z-30 w-fit max-w-[calc(100vw-2rem)] -translate-x-1/2 print:hidden"
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2 text-xs text-amber-900 shadow-md backdrop-blur-md dark:border-amber-900 dark:bg-amber-950/90 dark:text-amber-200">
            <span>Not signed in — sign in to sync progress and track trends in Stats.</span>
            <LocalOnlyGitHubButton
              onClick={() => setLocalOnlyOpen(true)}
              githubAuthBusy={githubAuthBusy}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default LearnerApp;

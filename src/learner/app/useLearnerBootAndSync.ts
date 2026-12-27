import { useCallback, useEffect, useRef, useState } from 'react';
import { ASSESSMENT_PREPARE_HOLD_MS } from '@/components/AssessmentDeliveryShell';
import type { AssessmentsSessionState } from '@/learner/assessmentsSessionState';
import type { LearnerNoticeTone } from '@/learner/LearnerHeaderNoticeOverlay';
import type { LearnerTab } from '@/learner/LearnerNavbar';
import {
  FORBIDDEN_OVERRIDE_KEYS,
  isValidQuestionOverrideRecord,
  type ActiveRunnerSession,
  type PreparingAssessmentState,
} from '@/learner/app/learnerAppHelpers';
import {
  clearOAuthReturnSnapshot,
  peekOAuthReturnSnapshot,
  restoreUrlFromOAuthSnapshot,
} from '@/lib/authReturnState';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  type AdaptiveAttemptRecord,
  type LearnerAttemptRecord,
  type QuestionMasteryRecord,
} from '@/lib/db';
import { fetchQuestionsByIds, resolveCandidateShards } from '@/lib/duckdb';
import { VocabularyIndex } from '@/lib/fuzzySearch';
import { fetchPrebuiltFromGist } from '@/lib/githubApi';
import {
  completeGitHubOAuthCallback,
  consumePendingJoinCode,
  getUserScopeKey,
  restoreGitHubSession,
  type GitHubSession,
} from '@/lib/githubAuth';
import {
  fetchBenchmarkSummary,
  fetchEnrollments,
  fetchLearnerProfile,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  updateLearnerSettings,
  type GlobalBenchmarkSummary,
  type LearnerEnrollment,
  type QuestionBenchmark,
} from '@/lib/learnerApi';
import {
  getLocalGuestLearnerAttemptCount,
  importLocalLearnerAttemptsToAccount,
  listLearnerAttempts,
  listQuestionMastery,
  syncAttemptsFromRemote,
} from '@/lib/learnerAttemptStore';
import {
  fetchManifest,
  fetchPrebuiltCatalog,
  fetchQuestionIndex,
  fetchVocabulary,
} from '@/lib/manifest';
import { materializeQuizStructureForDelivery } from '@/lib/poolGroupSampler';
import { listJoinedPrebuiltCourses } from '@/lib/prebuiltCourseStore';
import { parsePrebuiltLocationHash, type PrebuiltShareMode } from '@/lib/prebuiltShare';
import { setSearchVocabulary } from '@/lib/queryBuilder';
import {
  flattenStructureQuestionIds,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
} from '@/lib/quizStructure';
import {
  reconcileTelemetryConsentFromRemote,
  subscribeTelemetryPrefs,
} from '@/lib/telemetryStore';
import type {
  AdaptiveMode,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export interface ActiveAdaptiveState {
  quiz: PreBuiltQuizSummary;
  questionCount?: number;
  mode?: AdaptiveMode;
  endless?: boolean;
  autoStart?: boolean;
  resumeAttempt?: AdaptiveAttemptRecord;
}

export function useLearnerBootAndSync(options: {
  showNotice: (message: string, tone?: LearnerNoticeTone) => void;
  setActiveTab: React.Dispatch<React.SetStateAction<LearnerTab>>;
  setAssessmentsSession: React.Dispatch<React.SetStateAction<AssessmentsSessionState>>;
  setInitialInviteCode: React.Dispatch<React.SetStateAction<string>>;
}) {
  const { showNotice, setActiveTab, setAssessmentsSession, setInitialInviteCode } = options;
  const showNoticeRef = useRef(showNotice);
  showNoticeRef.current = showNotice;
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;
  const setAssessmentsSessionRef = useRef(setAssessmentsSession);
  setAssessmentsSessionRef.current = setAssessmentsSession;
  const setInitialInviteCodeRef = useRef(setInitialInviteCode);
  setInitialInviteCodeRef.current = setInitialInviteCode;

  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const manifestRef = useRef<ManifestData | null>(null);
  manifestRef.current = manifest ?? manifestRef.current;

  const [prebuilts, setPrebuilts] = useState<PreBuiltQuizSummary[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [githubSession, setGithubSession] = useState<GitHubSession | null>(null);
  const githubSessionRef = useRef<GitHubSession | null>(null);
  const [remoteInstitutionalAllowed, setRemoteInstitutionalAllowed] = useState(false);
  const [consentSyncReady, setConsentSyncReady] = useState(false);
  const [contributeBenchmarks, setContributeBenchmarks] = useState(true);
  const [dailyGoalQuestions, setDailyGoalQuestions] = useState(20);
  const [syncStatusLabel, setSyncStatusLabel] = useState<string | null>(null);
  const [guestImportCount, setGuestImportCount] = useState(0);
  const lastPushedConsentTsRef = useRef<string | null>(null);
  const remoteSyncSeqRef = useRef(0);
  const serverSkewMsRef = useRef(0);

  const [attempts, setAttempts] = useState<LearnerAttemptRecord[]>([]);
  const [joinedPrebuiltCourseIds, setJoinedPrebuiltCourseIds] = useState<string[]>([]);
  const [mastery, setMastery] = useState<QuestionMasteryRecord[]>([]);
  const [enrollments, setEnrollments] = useState<LearnerEnrollment[]>([]);
  const [benchmarks, setBenchmarks] = useState<GlobalBenchmarkSummary | null>(null);
  const [questionBenchmarks, setQuestionBenchmarks] = useState<Record<string, QuestionBenchmark>>({});

  const [activeRunner, setActiveRunner] = useState<ActiveRunnerSession | null>(null);
  const [preparingSession, setPreparingSession] = useState<PreparingAssessmentState | null>(null);
  const [activeAdaptive, setActiveAdaptive] = useState<ActiveAdaptiveState | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);

  const applyGithubSession = useCallback((nextSession: GitHubSession | null) => {
    githubSessionRef.current = nextSession;
    setGithubSession(nextSession);
    if (!nextSession) {
      remoteSyncSeqRef.current += 1;
      serverSkewMsRef.current = 0;
      setConsentSyncReady(false);
    }
  }, []);

  const refreshLocalState = useCallback(async () => {
    const scopeAtStart = getActiveWorkspaceScope();
    const [att, mas, joined] = await Promise.all([
      listLearnerAttempts(),
      listQuestionMastery(),
      listJoinedPrebuiltCourses(),
    ]);
    if (getActiveWorkspaceScope() !== scopeAtStart) return;
    setAttempts(att);
    setMastery(mas);
    setJoinedPrebuiltCourseIds(joined.map((c) => c.courseId));
  }, []);

  const refreshRemoteState = useCallback(async (session: GitHubSession | null) => {
    if (!session) return;
    if (!isLearnerApiConfigured()) {
      setConsentSyncReady(true);
      return;
    }
    const scopeAtStart = getActiveWorkspaceScope();
    const tokenAtStart = session.accessToken;
    const reqSeq = ++remoteSyncSeqRef.current;
    const isStale = () =>
      remoteSyncSeqRef.current !== reqSeq ||
      getActiveWorkspaceScope() !== scopeAtStart ||
      githubSessionRef.current?.accessToken !== tokenAtStart;

    try {
      setSyncStatusLabel('Syncing...');
      const [profile, enrRes, syncedAttempts] = await Promise.all([
        fetchLearnerProfile(session.accessToken),
        fetchEnrollments(session.accessToken),
        syncAttemptsFromRemote(session.accessToken),
      ]);
      if (isStale()) return;

      if (enrRes.serverTime) {
        const serverMs = Date.parse(enrRes.serverTime);
        if (Number.isFinite(serverMs)) {
          serverSkewMsRef.current = serverMs - Date.now();
        }
      }

      setRemoteInstitutionalAllowed(
        Boolean(profile.isInstitutionalLearner || profile.isVerifiedEducator),
      );
      setContributeBenchmarks(profile.contributeBenchmarks);
      setDailyGoalQuestions(profile.dailyGoal?.questionsPerDay ?? 20);
      const reconciled = reconcileTelemetryConsentFromRemote({
        cloudConsent: profile.telemetryConsent,
        consentUpdatedAt: profile.telemetryConsentUpdatedAt,
      });
      if (reconciled.winner === 'remote') {
        lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
      } else if (reconciled.winner === 'local' && reconciled.prefs.consentUpdatedAt) {
        lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
        await updateLearnerSettings(session.accessToken, {
          telemetryConsent: reconciled.prefs.cloudConsent,
          telemetryConsentUpdatedAt: reconciled.prefs.consentUpdatedAt,
        }).catch(() => undefined);
        if (isStale()) return;
      }
      setConsentSyncReady(true);
      setEnrollments(enrRes.enrollments);
      setAttempts(syncedAttempts);
      setSyncStatusLabel('Synced');
    } catch {
      if (isStale()) return;
      setSyncStatusLabel('Offline (local saved)');
    }
  }, []);

  useEffect(() => {
    if (!githubSession || !isLearnerApiConfigured()) return;
    return subscribeTelemetryPrefs((prefs) => {
      if (prefs.cloudConsent === 'undecided' || !prefs.consentUpdatedAt) return;
      if (prefs.consentUpdatedAt === lastPushedConsentTsRef.current) return;
      lastPushedConsentTsRef.current = prefs.consentUpdatedAt;
      void updateLearnerSettings(githubSession.accessToken, {
        telemetryConsent: prefs.cloudConsent,
        telemetryConsentUpdatedAt: prefs.consentUpdatedAt,
      }).catch(() => {
        if (lastPushedConsentTsRef.current === prefs.consentUpdatedAt) {
          lastPushedConsentTsRef.current = null;
        }
      });
    });
  }, [githubSession]);

  const loadQuestionsWithBenchmarks = useCallback(
    async (
      questionIds: string[],
      overrides?: Record<string, QuestionRecord>,
      manifestOverride?: ManifestData | null,
    ): Promise<QuestionRecord[]> => {
      const activeManifest = manifestOverride ?? manifestRef.current;
      if (!activeManifest || questionIds.length === 0) return [];
      const questionIndex = await fetchQuestionIndex(activeManifest);
      let candidateShards = undefined;
      if (questionIndex) {
        const discCodes = new Set<string>();
        for (const id of questionIds) {
          const meta = questionIndex[id];
          if (meta?.[0]) discCodes.add(meta[0]);
        }
        candidateShards = resolveCandidateShards(activeManifest, { disciplineCodes: discCodes });
      }
      const fetched = await fetchQuestionsByIds(activeManifest, questionIds, candidateShards);
      const byId = new Map(fetched.map((q) => [q.id, q]));
      if (overrides) {
        for (const [id, rec] of Object.entries(overrides)) {
          if (FORBIDDEN_OVERRIDE_KEYS.has(id)) continue;
          if (isValidQuestionOverrideRecord(rec)) byId.set(id, rec);
        }
      }
      const ordered = questionIds
        .map((id) => byId.get(id))
        .filter((q): q is QuestionRecord => Boolean(q));
      fetchQuestionBenchmarks(ordered.map((q) => q.id))
        .then((res) => setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions })))
        .catch(() => undefined);
      return ordered;
    },
    [],
  );

  const resolveDeliveredQuizQuestions = useCallback(
    async (
      rawQuestionIds: string[],
      rawStructure: unknown,
      customPoints?: Record<string, number>,
      overrides?: Record<string, QuestionRecord>,
      manifestOverride?: ManifestData | null,
    ): Promise<QuestionRecord[]> => {
      const activeManifest = manifestOverride ?? manifestRef.current;
      const structure =
        rawStructure && typeof rawStructure === 'object'
          ? (rawStructure as QuizStructure)
          : undefined;
      if (activeManifest && hasPoolBackedGroups(structure)) {
        const mat = await materializeQuizStructureForDelivery(
          activeManifest,
          { questionIds: rawQuestionIds, structure },
          [],
          { mode: 'drawn' },
        );
        const byId = new Map(mat.questions.map((q) => [q.id, q]));
        if (overrides) {
          for (const [id, rec] of Object.entries(overrides)) {
            if (FORBIDDEN_OVERRIDE_KEYS.has(id)) continue;
            if (isValidQuestionOverrideRecord(rec)) byId.set(id, rec);
          }
        }
        const allIds = flattenStructureQuestionIds(mat.structure);
        const delivery = sampleQuizForDelivery(
          normalizeQuizStructure(allIds, mat.structure),
          byId,
          customPoints,
        );
        const delivered = delivery.questions.map((item) => item.question);
        fetchQuestionBenchmarks(delivered.map((q) => q.id))
          .then((res) => setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions })))
          .catch(() => undefined);
        return delivered;
      }
      const { hasSections, hasGroups } = hasQuizSectionsOrGroups(structure);
      if (structure && (hasSections || hasGroups)) {
        const allIds = Array.from(
          new Set([...rawQuestionIds, ...flattenStructureQuestionIds(structure)]),
        );
        const loaded = await loadQuestionsWithBenchmarks(allIds, overrides, activeManifest);
        const byId = new Map(loaded.map((q) => [q.id, q]));
        const delivery = sampleQuizForDelivery(
          normalizeQuizStructure(allIds, structure),
          byId,
          customPoints,
        );
        return delivery.questions.map((item) => item.question);
      }
      return loadQuestionsWithBenchmarks(rawQuestionIds, overrides, activeManifest);
    },
    [loadQuestionsWithBenchmarks],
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
          setPreparingSession(null);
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

  const handleStartPrebuilt = useCallback(
    async (
      quiz: PreBuiltQuizSummary,
      mode: 'tutor' | 'exam',
      manifestOverride?: ManifestData | null,
    ) => {
      await runWithPreparingScreen({
        action: 'preparing',
        title: quiz.title,
        retry: () => void handleStartPrebuilt(quiz, mode, manifestOverride),
        task: async (setProgress) => {
          setProgress(35);
          const questions = await loadQuestionsWithBenchmarks(
            quiz.questionIds,
            undefined,
            manifestOverride,
          );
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
    },
    [runWithPreparingScreen, loadQuestionsWithBenchmarks],
  );

  useEffect(() => {
    let cancelled = false;
    const launchLzDeepLink = (
      shared: NonNullable<ReturnType<typeof parsePrebuiltLocationHash>>['payload'],
      mode: PrebuiltShareMode,
      loadedManifest: ManifestData,
    ) => {
      if (!shared) return;
      void runWithPreparingScreen({
        action: 'preparing',
        title: shared.title,
        retry: () => launchLzDeepLink(shared, mode, loadedManifest),
        task: async (setProgress) => {
          setProgress(40);
          const qs = await resolveDeliveredQuizQuestions(
            shared.questionIds,
            shared.structure,
            shared.customPoints,
            undefined,
            loadedManifest,
          );
          if (cancelled) return null;
          if (qs.length === 0) {
            throw new Error('Could not load questions for this link.');
          }
          setProgress(85);
          return {
            attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            title: shared.title,
            mode: mode === 'practice' ? 'tutor' : 'exam',
            sourceType: 'prebuilt',
            timeLimitSeconds: null,
            questions: qs,
          };
        },
      });
    };

    const launchGistDeepLink = (
      refId: string,
      mode: PrebuiltShareMode,
      loadedManifest: ManifestData,
    ) => {
      void runWithPreparingScreen({
        action: 'preparing',
        title: 'Shared Assessment',
        retry: () => launchGistDeepLink(refId, mode, loadedManifest),
        task: async (setProgress) => {
          setProgress(25);
          const shared = await fetchPrebuiltFromGist(refId);
          setPreparingSession((prev) => (prev ? { ...prev, title: shared.title } : prev));
          setProgress(55);
          const qs = await resolveDeliveredQuizQuestions(
            shared.questionIds,
            shared.structure,
            shared.customPoints,
            undefined,
            loadedManifest,
          );
          if (cancelled) return null;
          if (qs.length === 0) {
            throw new Error('Could not load questions for this shared assessment.');
          }
          setProgress(85);
          return {
            attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            title: shared.title,
            mode: mode === 'practice' ? 'tutor' : 'exam',
            sourceType: 'prebuilt',
            timeLimitSeconds: null,
            questions: qs,
          };
        },
      });
    };

    const boot = async () => {
      try {
        setLoadingInit(true);
        const loadedManifest = await fetchManifest();
        const loadedPrebuilts = await fetchPrebuiltCatalog(loadedManifest);
        if (cancelled) return;
        manifestRef.current = loadedManifest;
        setManifest(loadedManifest);
        setPrebuilts(loadedPrebuilts);

        const oauthResult = await completeGitHubOAuthCallback();
        if (oauthResult.error) {
          showNoticeRef.current(oauthResult.error, 'error');
        }
        const returnSnap = peekOAuthReturnSnapshot('learner');
        if (returnSnap) {
          restoreUrlFromOAuthSnapshot(returnSnap);
          setActiveTabRef.current(returnSnap.activeTab);
          setAssessmentsSessionRef.current(returnSnap.assessmentsSession);
          clearOAuthReturnSnapshot();
        }
        const pendingJoin = consumePendingJoinCode();
        if (pendingJoin) {
          setInitialInviteCodeRef.current(pendingJoin);
        }
        const session = oauthResult.session ?? (await restoreGitHubSession()).session;
        if (session) {
          setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
          applyGithubSession(session);
          const pendingCurrentSessionGuest = await getLocalGuestLearnerAttemptCount({
            currentSessionOnly: true,
          });
          if (oauthResult.session && pendingCurrentSessionGuest > 0) {
            try {
              const { imported } = await importLocalLearnerAttemptsToAccount(session.accessToken, {
                currentSessionOnly: true,
              });
              setGuestImportCount(0);
              if (imported > 0) {
                showNoticeRef.current(
                  `Signed in as @${session.username}. Synced ${imported} local attempt(s).`,
                  'success',
                );
              }
            } catch {
              setGuestImportCount(pendingCurrentSessionGuest);
            }
          } else {
            setGuestImportCount(pendingCurrentSessionGuest);
          }
        } else {
          setActiveWorkspaceScope('local');
        }

        fetchVocabulary(loadedManifest)
          .then((entries) => {
            if (!cancelled) setSearchVocabulary(new VocabularyIndex(entries));
          })
          .catch(() => undefined);

        if (typeof window !== 'undefined' && window.location.hash.includes('prebuilt=')) {
          const parsedHash = parsePrebuiltLocationHash(window.location.hash);
          if (parsedHash?.kind === 'catalog' && parsedHash.refId) {
            const cat = loadedPrebuilts.find((p) => p.id === parsedHash.refId);
            if (cat) {
              if (cat.kind === 'adaptive') {
                setActiveAdaptive({ quiz: cat, autoStart: false });
              } else {
                void handleStartPrebuilt(
                  cat,
                  parsedHash.mode === 'practice' ? 'tutor' : 'exam',
                  loadedManifest,
                );
              }
            }
          } else if (parsedHash?.kind === 'lz' && parsedHash.payload) {
            launchLzDeepLink(parsedHash.payload, parsedHash.mode, loadedManifest);
          } else if (parsedHash?.kind === 'gist' && parsedHash.refId) {
            launchGistDeepLink(parsedHash.refId, parsedHash.mode, loadedManifest);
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
  }, [
    refreshLocalState,
    refreshRemoteState,
    applyGithubSession,
    runWithPreparingScreen,
    resolveDeliveredQuizQuestions,
    handleStartPrebuilt,
  ]);

  return {
    manifest,
    manifestRef,
    prebuilts,
    loadingInit,
    initError,
    githubSession,
    applyGithubSession,
    remoteInstitutionalAllowed,
    setRemoteInstitutionalAllowed,
    consentSyncReady,
    contributeBenchmarks,
    setContributeBenchmarks,
    dailyGoalQuestions,
    syncStatusLabel,
    setSyncStatusLabel,
    guestImportCount,
    setGuestImportCount,
    attempts,
    joinedPrebuiltCourseIds,
    setJoinedPrebuiltCourseIds,
    mastery,
    enrollments,
    setEnrollments,
    benchmarks,
    questionBenchmarks,
    setQuestionBenchmarks,
    activeRunner,
    setActiveRunner,
    preparingSession,
    setPreparingSession,
    activeAdaptive,
    setActiveAdaptive,
    isBuilding,
    serverSkewMsRef,
    refreshLocalState,
    refreshRemoteState,
    loadQuestionsWithBenchmarks,
    resolveDeliveredQuizQuestions,
    runWithPreparingScreen,
  };
}

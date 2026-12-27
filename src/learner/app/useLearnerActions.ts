import { useCallback, useState } from 'react';
import { type CustomBuildLaunchPayload } from '@/learner/CustomBuildPanel';
import type { LearnerNoticeTone } from '@/learner/LearnerHeaderNoticeOverlay';
import {
  redactQuestionsIfFeedbackLocked,
  type ActiveRunnerSession,
} from '@/learner/app/learnerAppHelpers';
import type { ActiveAdaptiveState } from '@/learner/app/useLearnerBootAndSync';
import {
  allocateDisciplineQuotas,
  buildInterleavedDisciplineSchedule,
  calibrateItemDifficulty,
  thetaToScaledScore,
} from '@/lib/adaptiveEngine';
import {
  db,
  type LearnerAttemptRecord,
  type QuestionMasteryRecord,
} from '@/lib/db';
import { queryCandidateQuestionsForBuilder } from '@/lib/duckdb';
import type { GitHubSession } from '@/lib/githubAuth';
import {
  fetchQuestionBenchmarks,
  type LearnerEnrollment,
  type QuestionBenchmark,
  type RemoteAssignment,
} from '@/lib/learnerApi';
import {
  canRevealAttemptFeedback,
  deleteLearnerAttempt,
  saveLearnerAttempt,
  setLearnerAttemptArchived,
  toggleQuestionBookmark,
} from '@/lib/learnerAttemptStore';
import { resolveCustomBuildHistoryTitle } from '@/lib/learnerAssessmentBuilder';
import {
  selectTopicGuidelineQuestions,
  type TopicBuilderCriteria,
} from '@/lib/learnerBuilderEngine';
import { COURSE_NODE_PREFIX, resolveCourseNodeQuizById } from '@/lib/prebuiltCourses';
import { hasPoolBackedGroups, type QuizStructure } from '@/lib/quizStructure';
import {
  DEFAULT_FILTERS,
  type ManifestData,
  type PreBuiltQuizSummary,
  type QuestionRecord,
} from '@/types/question';

export interface ExitedCustomBuildState {
  title: string;
  historyTitle: string;
  savedToHistory: boolean;
  attemptRecord: LearnerAttemptRecord;
}

export function useLearnerActions(options: {
  manifest: ManifestData | null;
  manifestRef: React.MutableRefObject<ManifestData | null>;
  prebuilts: PreBuiltQuizSummary[];
  githubSession: GitHubSession | null;
  attempts: LearnerAttemptRecord[];
  mastery: QuestionMasteryRecord[];
  enrollments: LearnerEnrollment[];
  serverSkewMsRef: React.MutableRefObject<number>;
  showNotice: (message: string, tone?: LearnerNoticeTone) => void;
  setQuestionBenchmarks: React.Dispatch<React.SetStateAction<Record<string, QuestionBenchmark>>>;
  setActiveAdaptive: React.Dispatch<React.SetStateAction<ActiveAdaptiveState | null>>;
  refreshLocalState: () => Promise<void>;
  refreshRemoteState: (session: GitHubSession | null) => Promise<void>;
  loadQuestionsWithBenchmarks: (
    questionIds: string[],
    overrides?: Record<string, QuestionRecord>,
    manifestOverride?: ManifestData | null,
  ) => Promise<QuestionRecord[]>;
  resolveDeliveredQuizQuestions: (
    rawQuestionIds: string[],
    rawStructure: unknown,
    customPoints?: Record<string, number>,
    overrides?: Record<string, QuestionRecord>,
    manifestOverride?: ManifestData | null,
  ) => Promise<QuestionRecord[]>;
  runWithPreparingScreen: (opts: {
    action: 'preparing' | 'resuming' | 'reviewing';
    title: string;
    task: (setProgress: (pct: number) => void) => Promise<ActiveRunnerSession | null>;
    retry: () => void;
  }) => Promise<void>;
}) {
  const {
    manifest,
    manifestRef,
    prebuilts,
    githubSession,
    attempts,
    mastery,
    enrollments,
    serverSkewMsRef,
    showNotice,
    setQuestionBenchmarks,
    setActiveAdaptive,
    refreshLocalState,
    refreshRemoteState,
    loadQuestionsWithBenchmarks,
    resolveDeliveredQuizQuestions,
    runWithPreparingScreen,
  } = options;

  const [exitedCustomBuild, setExitedCustomBuild] = useState<ExitedCustomBuildState | null>(null);

  const findAssignmentById = useCallback(
    (assignmentId?: string | null): RemoteAssignment | null => {
      if (!assignmentId) return null;
      for (const enr of enrollments) {
        const found = enr.assignments.find((a) => a.id === assignmentId);
        if (found) return found;
      }
      return null;
    },
    [enrollments],
  );

  const handleStartAssignment = useCallback(
    async (enrollment: LearnerEnrollment, assignment: RemoteAssignment) => {
      const qIds = Array.isArray(assignment.payload?.questionIds)
        ? assignment.payload.questionIds.filter((x): x is string => typeof x === 'string')
        : [];
      const structure = assignment.payload?.structure as QuizStructure | undefined;
      if (qIds.length === 0 && !hasPoolBackedGroups(structure)) {
        showNotice('This assignment does not contain any questions.', 'error');
        return;
      }
      const overrides = (assignment.payload?.questionOverrides ?? undefined) as
        | Record<string, QuestionRecord>
        | undefined;
      await runWithPreparingScreen({
        action: 'preparing',
        title: assignment.title,
        retry: () => void handleStartAssignment(enrollment, assignment),
        task: async (setProgress) => {
          setProgress(35);
          let questions = await resolveDeliveredQuizQuestions(
            qIds,
            structure,
            assignment.payload?.customPoints,
            overrides,
          );
          if (questions.length === 0) {
            throw new Error('Could not load questions for this assignment.');
          }
          questions = redactQuestionsIfFeedbackLocked(
            questions,
            assignment.feedbackPolicy,
            assignment.dueAt,
            Date.now() + serverSkewMsRef.current,
          );
          setProgress(85);
          const attemptId = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
          const nowIso = new Date().toISOString();
          const initialAttempt: LearnerAttemptRecord = {
            id: attemptId,
            kind: 'fixed',
            sourceType: 'assigned',
            sourceId: assignment.id,
            assignmentId: assignment.id,
            courseId: enrollment.courseId,
            courseTitle: enrollment.courseTitle,
            feedbackPolicy: assignment.feedbackPolicy,
            dueAt: assignment.dueAt,
            title: assignment.title,
            mode: assignment.mode,
            status: 'in_progress',
            totalQuestions: questions.length,
            correctCount: 0,
            scorePct: null,
            timeLimitSeconds: assignment.timeLimitSeconds,
            remainingSeconds: assignment.timeLimitSeconds,
            elapsedSeconds: 0,
            currentIndex: 0,
            items: questions.map((q, idx) => ({
              index: idx,
              questionId: q.id,
              disciplineCode: q.disciplineCode,
              topicCode: q.topicCode,
              guidelineCode: q.guidelines?.[0],
              bloomLevel: q.bloomLevel,
              difficulty: q.difficulty,
              selectedOption: null,
              correctOption: '',
              isCorrect: null,
              flagged: false,
              eliminatedOptions: [],
              timeSpentMs: 0,
            })),
            startedAt: nowIso,
            completedAt: null,
            updatedAt: nowIso,
          };
          const savedInitial = await saveLearnerAttempt(initialAttempt, {
            githubToken: githubSession?.accessToken,
          });
          return {
            attemptId,
            title: assignment.title,
            mode: assignment.mode,
            sourceType: 'assigned',
            sourceId: assignment.id,
            assignmentId: assignment.id,
            courseId: enrollment.courseId,
            courseTitle: enrollment.courseTitle,
            feedbackPolicy: assignment.feedbackPolicy,
            dueAt: assignment.dueAt,
            timeLimitSeconds: assignment.timeLimitSeconds,
            questions,
            resumeAttempt: savedInitial,
          };
        },
      });
    },
    [
      githubSession?.accessToken,
      resolveDeliveredQuizQuestions,
      runWithPreparingScreen,
      serverSkewMsRef,
      showNotice,
    ],
  );

  const handleLaunchCustomBuild = useCallback(
    async (payload: CustomBuildLaunchPayload) => {
      const activeManifest = manifestRef.current ?? manifest;
      if (!activeManifest || payload.questionIds.length === 0) return;
      const displayTitle = payload.title.trim() || 'Custom Build';
      await runWithPreparingScreen({
        action: 'preparing',
        title: displayTitle,
        retry: () => void handleLaunchCustomBuild(payload),
        task: async (setProgress) => {
          setProgress(35);
          const questions = await loadQuestionsWithBenchmarks(
            payload.questionIds,
            undefined,
            activeManifest,
          );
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
    },
    [attempts, loadQuestionsWithBenchmarks, manifest, manifestRef, runWithPreparingScreen],
  );

  const handlePracticeWeakTopic = useCallback(
    async (disciplineCode: string, topicCode: string) => {
      const activeManifest = manifestRef.current ?? manifest;
      if (!activeManifest) return;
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
            activeManifest,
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
    },
    [manifest, manifestRef, mastery, runWithPreparingScreen, setQuestionBenchmarks],
  );

  const handleToggleBookmark = useCallback(
    async (q: QuestionRecord) => {
      await toggleQuestionBookmark(q.id, {
        disciplineCode: q.disciplineCode,
        topicCode: q.topicCode,
        guidelineCode: q.guidelines?.[0],
      });
      await refreshLocalState();
    },
    [refreshLocalState],
  );

  const handleRetakeAttempt = useCallback(
    async (attempt: LearnerAttemptRecord, missedOnly: boolean) => {
      if (
        attempt.assignmentId ||
        !canRevealAttemptFeedback(
          attempt.feedbackPolicy,
          attempt.dueAt,
          Date.now() + serverSkewMsRef.current,
        )
      ) {
        return;
      }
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
    },
    [loadQuestionsWithBenchmarks, runWithPreparingScreen, serverSkewMsRef],
  );

  const handleResumeAdaptiveAttempt = useCallback(
    async (attempt: LearnerAttemptRecord) => {
      const activeManifest = manifestRef.current ?? manifest;
      const adaptiveId = attempt.id.startsWith('l_adp_')
        ? attempt.id.slice('l_adp_'.length)
        : attempt.id;
      const resolvedCourseNode =
        activeManifest && attempt.sourceId?.startsWith(COURSE_NODE_PREFIX)
          ? resolveCourseNodeQuizById(activeManifest, prebuilts, attempt.sourceId)
          : null;
      const quiz =
        resolvedCourseNode ??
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
    },
    [manifest, manifestRef, prebuilts, setActiveAdaptive, showNotice],
  );

  const handleResumeFixedAttempt = useCallback(
    async (attempt: LearnerAttemptRecord) => {
      const ids = attempt.items.map((i) => i.questionId).filter(Boolean);
      if (ids.length === 0) {
        showNotice('No saved questions were found for this attempt.', 'error');
        return;
      }
      const linkedAssignment = findAssignmentById(attempt.assignmentId);
      const overrides = (linkedAssignment?.payload?.questionOverrides ?? undefined) as
        | Record<string, QuestionRecord>
        | undefined;
      await runWithPreparingScreen({
        action: 'resuming',
        title: attempt.title,
        retry: () => void handleResumeFixedAttempt(attempt),
        task: async (setProgress) => {
          setProgress(35);
          const loaded = await loadQuestionsWithBenchmarks(ids, overrides);
          const byId = new Map(loaded.map((q) => [q.id, q]));
          let orderedQuestions = ids
            .map((id) => byId.get(id))
            .filter((q): q is QuestionRecord => Boolean(q));
          if (orderedQuestions.length === 0) {
            throw new Error('Could not load questions for this saved attempt.');
          }
          orderedQuestions = redactQuestionsIfFeedbackLocked(
            orderedQuestions,
            attempt.feedbackPolicy,
            attempt.dueAt,
            Date.now() + serverSkewMsRef.current,
          );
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
    },
    [
      findAssignmentById,
      loadQuestionsWithBenchmarks,
      runWithPreparingScreen,
      serverSkewMsRef,
      showNotice,
    ],
  );

  const handleResumeAttempt = useCallback(
    async (attempt: LearnerAttemptRecord) => {
      if (attempt.kind === 'adaptive') {
        await handleResumeAdaptiveAttempt(attempt);
      } else {
        await handleResumeFixedAttempt(attempt);
      }
    },
    [handleResumeAdaptiveAttempt, handleResumeFixedAttempt],
  );

  const handleDiscardAttempt = useCallback(
    async (attempt: LearnerAttemptRecord) => {
      await deleteLearnerAttempt(attempt.id, { githubToken: githubSession?.accessToken });
      await refreshLocalState();
      if (githubSession) void refreshRemoteState(githubSession);
    },
    [githubSession, refreshLocalState, refreshRemoteState],
  );

  const handleArchiveAttempt = useCallback(
    async (attempt: LearnerAttemptRecord, archived: boolean) => {
      await setLearnerAttemptArchived(attempt.id, archived, {
        githubToken: githubSession?.accessToken,
      });
      await refreshLocalState();
    },
    [githubSession?.accessToken, refreshLocalState],
  );

  const handleReviewAttempt = useCallback(
    async (attempt: LearnerAttemptRecord) => {
      const ids = attempt.items.map((i) => i.questionId).filter(Boolean);
      if (ids.length === 0) {
        showNotice('No saved questions were found for this attempt.', 'error');
        return;
      }
      const linkedAssignment = findAssignmentById(attempt.assignmentId);
      const overrides = (linkedAssignment?.payload?.questionOverrides ?? undefined) as
        | Record<string, QuestionRecord>
        | undefined;
      await runWithPreparingScreen({
        action: 'reviewing',
        title: attempt.title,
        retry: () => void handleReviewAttempt(attempt),
        task: async (setProgress) => {
          setProgress(35);
          const loaded = await loadQuestionsWithBenchmarks(ids, overrides);
          const byId = new Map(loaded.map((q) => [q.id, q]));
          const orderedQuestions = redactQuestionsIfFeedbackLocked(
            ids
              .map((id) => byId.get(id))
              .filter((q): q is QuestionRecord => Boolean(q)),
            attempt.feedbackPolicy,
            attempt.dueAt,
            Date.now() + serverSkewMsRef.current,
          );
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
    },
    [
      findAssignmentById,
      loadQuestionsWithBenchmarks,
      runWithPreparingScreen,
      serverSkewMsRef,
      showNotice,
    ],
  );

  return {
    exitedCustomBuild,
    setExitedCustomBuild,
    handleStartAssignment,
    handleLaunchCustomBuild,
    handlePracticeWeakTopic,
    handleToggleBookmark,
    handleRetakeAttempt,
    handleResumeAttempt,
    handleDiscardAttempt,
    handleArchiveAttempt,
    handleReviewAttempt,
  };
}

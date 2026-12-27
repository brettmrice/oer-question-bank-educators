import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdaptiveScoreReport } from '@/components/AdaptiveScoreReport';
import {
  ASSESSMENT_PREPARE_HOLD_MS,
  AssessmentDeliveryLayout,
  AssessmentPreparingCard,
} from '@/components/AssessmentDeliveryShell';
import { AdaptiveRunnerStage } from '@/components/adaptiveExam/AdaptiveRunnerStage';
import { AdaptiveSetupView } from '@/components/adaptiveExam/AdaptiveSetupView';
import {
  createAdaptiveClockStore,
  createAttemptId,
  recomputeTrajectory,
  type SetupPane,
  type ViewStage,
} from '@/components/adaptiveExam/adaptiveExamHelpers';
import { useAdaptiveExamPool } from '@/components/adaptiveExam/useAdaptiveExamPool';
import { useAdaptivePaneTransitions } from '@/components/adaptiveExam/useAdaptivePaneTransitions';
import { formatAdaptiveBucketLabel } from '@/lib/adaptiveCatalog';
import {
  allocateDisciplineQuotas,
  buildInterleavedDisciplineSchedule,
  thetaToScaledScore,
  type DifficultyPreference,
} from '@/lib/adaptiveEngine';
import {
  deleteAdaptiveAttempt,
  listAdaptiveAttempts,
  saveAdaptiveAttempt,
} from '@/lib/adaptiveStore';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import { trackGaEvent } from '@/lib/googleAnalytics';
import { recordQuestionResponse } from '@/lib/questionResponseCounter';
import { formatDisciplineName } from '@/lib/utils';
import type {
  AdaptiveMode,
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
} from '@/types/question';

export interface AdaptiveExamViewProps {
  manifest: ManifestData;
  catalogItem: PreBuiltQuizSummary;
  initialPresetId?: AdaptivePresetId;
  initialMode?: AdaptiveMode;
  initialQuestionCount?: number;
  endless?: boolean;
  autoStart?: boolean;
  resumeAttempt?: AdaptiveAttemptRecord | null;
  isEducatorPreview?: boolean;
  isAuthenticated?: boolean;
  githubAuthBusy?: boolean;
  onOpenLocalOnlyModal?: () => void;
  onExit: () => void;
  onPause?: (attempt: AdaptiveAttemptRecord) => void | Promise<void>;
  onComplete?: (attempt: AdaptiveAttemptRecord) => void | Promise<void>;
  onCreateRemediationQuiz?: (questionIds: string[], suggestedTitle: string) => Promise<void>;
  onNotice?: (msg: string) => void;
}

export function AdaptiveExamView({
  manifest,
  catalogItem,
  initialPresetId,
  initialMode,
  initialQuestionCount,
  endless = false,
  autoStart = false,
  resumeAttempt = null,
  isEducatorPreview = true,
  isAuthenticated = false,
  githubAuthBusy = false,
  onOpenLocalOnlyModal,
  onExit,
  onPause,
  onComplete,
  onCreateRemediationQuiz,
  onNotice,
}: AdaptiveExamViewProps): React.ReactElement {
  const adaptiveConfig = catalogItem.adaptiveConfig!;

  const [stage, setStage] = useState<ViewStage>('setup');
  const {
    setupPane,
    setupPaneTransition,
    handleSetupPaneChange,
    resetSetupPane,
    historySubView,
    historySubViewTransition,
    handleHistorySubViewChange,
  } = useAdaptivePaneTransitions();
  const returnSetupPaneRef = useRef<SetupPane>('config');

  const [selectedPresetId, setSelectedPresetId] = useState<AdaptivePresetId>(
    initialPresetId ?? adaptiveConfig.defaultPresetId,
  );
  const [selectedMode, setSelectedMode] = useState<AdaptiveMode>(
    initialMode ?? adaptiveConfig.defaultMode,
  );
  const didAutoStartRef = useRef(false);

  const [inProgressAttempts, setInProgressAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [completedAttempts, setCompletedAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [launchingAction, setLaunchingAction] = useState<'preparing' | 'resuming' | null>(() =>
    resumeAttempt ? 'resuming' : autoStart ? 'preparing' : null,
  );
  const retryTargetRef = useRef<{
    action: 'preparing' | 'resuming';
    saved?: AdaptiveAttemptRecord;
  } | null>(
    resumeAttempt
      ? { action: 'resuming', saved: resumeAttempt }
      : autoStart
        ? { action: 'preparing' }
        : null,
  );

  const isMountedRef = useRef(true);
  const {
    poolRef,
    questionsById,
    poolLoading,
    loadProgress,
    setLoadProgress,
    poolError,
    setPoolError,
    ensurePoolLoaded,
    preloadAttemptQuestions,
    buildNextItemRecord,
  } = useAdaptiveExamPool({
    manifest,
    catalogId: catalogItem.id,
    adaptiveConfig,
    isMountedRef,
  });

  const [attempt, setAttempt] = useState<AdaptiveAttemptRecord | null>(null);
  const [questionLoading, setQuestionLoading] = useState(false);
  const [showTimer, setShowTimer] = useState(true);
  const [showNavigator, setShowNavigator] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);

  const autoSubmittedRef = useRef(false);
  const attemptRef = useRef<AdaptiveAttemptRecord | null>(null);
  attemptRef.current = attempt;
  const prepareHoldTimerRef = useRef<number | null>(null);

  const clockStore = useMemo(() => createAdaptiveClockStore(), []);
  useEffect(() => {
    if (attempt) {
      clockStore.set(attempt.elapsedSeconds, attempt.remainingSeconds);
    } else {
      clockStore.set(0, null);
    }
  }, [attempt, clockStore]);

  const clearPrepareHoldTimer = useCallback(() => {
    if (prepareHoldTimerRef.current !== null) {
      window.clearTimeout(prepareHoldTimerRef.current);
      prepareHoldTimerRef.current = null;
    }
  }, []);

  const waitPrepareHold = useCallback((): Promise<void> => {
    clearPrepareHoldTimer();
    return new Promise<void>((resolve) => {
      prepareHoldTimerRef.current = window.setTimeout(() => {
        prepareHoldTimerRef.current = null;
        resolve();
      }, ASSESSMENT_PREPARE_HOLD_MS);
    });
  }, [clearPrepareHoldTimer]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearPrepareHoldTimer();
    };
  }, [clearPrepareHoldTimer]);

  const refreshAttemptHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const all = await listAdaptiveAttempts(catalogItem.id);
      if (!isMountedRef.current) return;
      setInProgressAttempts(
        all
          .filter((a) => a.status === 'in_progress')
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      );
      setCompletedAttempts(
        all
          .filter((a) => a.status === 'completed')
          .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt)),
      );
    } catch {
      // Ignore IndexedDB read errors in restricted contexts
    } finally {
      if (isMountedRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [catalogItem.id]);

  useEffect(() => {
    void refreshAttemptHistory();
  }, [refreshAttemptHistory, isAuthenticated]);

  useEffect(() => {
    setStage('setup');
    setAttempt(null);
    setSelectedPresetId(initialPresetId ?? adaptiveConfig.defaultPresetId);
    setSelectedMode(initialMode ?? adaptiveConfig.defaultMode);
  }, [
    catalogItem.id,
    initialPresetId,
    initialMode,
    adaptiveConfig.defaultPresetId,
    adaptiveConfig.defaultMode,
  ]);

  const handleStartNewExam = useCallback(async () => {
    const preset =
      adaptiveConfig.presets.find((p) => p.id === selectedPresetId) ??
      adaptiveConfig.presets[0];
    setPoolError(null);
    setLaunchingAction('preparing');
    retryTargetRef.current = { action: 'preparing' };
    autoSubmittedRef.current = false;

    try {
      const didLoadPool = poolRef.current.length === 0;
      if (!didLoadPool) {
        setLoadProgress(15);
      }
      const { items: pool } = await ensurePoolLoaded();
      if (!isMountedRef.current) return;
      if (pool.length === 0) {
        setLoadProgress(null);
        setPoolError('No eligible questions were found in the loaded shards.');
        return;
      }

      const availableDiscs = new Set(pool.map((i) => i.disciplineCode));
      const targetQuestionCount = initialQuestionCount ?? preset.questionCount;
      const effectiveTotal = Math.min(targetQuestionCount, pool.length);
      const quotas = allocateDisciplineQuotas(
        effectiveTotal,
        adaptiveConfig.disciplineWeights,
        availableDiscs,
      );
      const schedule = buildInterleavedDisciplineSchedule(quotas, Math.random, {
        firstHalfDisciplines: adaptiveConfig.firstHalfDisciplines,
      });

      const nowIso = new Date().toISOString();
      const timeLimitSeconds =
        !endless && selectedMode === 'exam'
          ? initialQuestionCount !== undefined
            ? Math.round(effectiveTotal * 1.5) * 60
            : preset.timeLimitMinutes * 60
          : null;

      const draftAttempt: AdaptiveAttemptRecord = {
        id: createAttemptId(),
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: selectedMode,
        presetId: preset.id,
        totalQuestions: schedule.length,
        endless,
        timeLimitSeconds,
        remainingSeconds: timeLimitSeconds,
        elapsedSeconds: 0,
        status: 'in_progress',
        disciplineSchedule: schedule,
        items: [],
        currentIndex: 0,
        currentTheta: 0,
        currentSe: 1.25,
        startedAt: nowIso,
        updatedAt: nowIso,
      };

      setQuestionLoading(true);
      const firstItem = await buildNextItemRecord(draftAttempt, 0, 0, 1.25);
      if (!isMountedRef.current) return;

      if (!firstItem) {
        setQuestionLoading(false);
        setLoadProgress(null);
        setPoolError('Unable to draw the initial adaptive question.');
        return;
      }

      const initialized: AdaptiveAttemptRecord = {
        ...draftAttempt,
        items: [firstItem],
      };

      setLoadProgress(100);
      await Promise.all([saveAdaptiveAttempt(initialized), waitPrepareHold()]);
      if (!isMountedRef.current) return;

      setQuestionLoading(false);
      setLoadProgress(null);
      setLaunchingAction(null);
      setAttempt(initialized);
      setHintRevealed(false);
      setShowNavigator(false);
      returnSetupPaneRef.current = 'config';
      trackGaEvent('adaptive_exam_start', {
        question_count_target: initialized.totalQuestions,
      });
      setStage('running');
    } catch (err) {
      if (!isMountedRef.current) return;
      setQuestionLoading(false);
      setLoadProgress(null);
      setPoolError(err instanceof Error ? err.message : 'Failed to initialize adaptive exam.');
    }
  }, [
    adaptiveConfig,
    selectedPresetId,
    selectedMode,
    initialQuestionCount,
    endless,
    catalogItem.id,
    catalogItem.title,
    ensurePoolLoaded,
    buildNextItemRecord,
    waitPrepareHold,
  ]);

  const handleResumeAttempt = useCallback(
    async (saved: AdaptiveAttemptRecord) => {
      setPoolError(null);
      setLaunchingAction('resuming');
      retryTargetRef.current = { action: 'resuming', saved };
      autoSubmittedRef.current = false;
      try {
        const didLoadPool = poolRef.current.length === 0;
        if (!didLoadPool) {
          setLoadProgress(15);
        }
        await ensurePoolLoaded();
        if (!isMountedRef.current) return;
        setQuestionLoading(true);
        const ok = await preloadAttemptQuestions(saved);
        if (!ok) return;
        setLoadProgress(100);
        await waitPrepareHold();
        if (!isMountedRef.current) return;
        setQuestionLoading(false);
        setLoadProgress(null);
        setLaunchingAction(null);
        setAttempt(saved);
        setHintRevealed(false);
        setShowNavigator(false);
        returnSetupPaneRef.current = 'history';
        setStage('running');
      } catch (err) {
        if (!isMountedRef.current) return;
        setQuestionLoading(false);
        setLoadProgress(null);
        setPoolError(err instanceof Error ? err.message : 'Failed to resume attempt.');
      }
    },
    [ensurePoolLoaded, preloadAttemptQuestions, waitPrepareHold],
  );

  const handleViewPastReport = async (saved: AdaptiveAttemptRecord) => {
    setPoolError(null);
    try {
      setQuestionLoading(true);
      const ok = await preloadAttemptQuestions(saved);
      if (!ok) return;
      setQuestionLoading(false);
      setAttempt(saved);
      returnSetupPaneRef.current = 'history';
      setStage('report');
    } catch (err) {
      if (!isMountedRef.current) return;
      setQuestionLoading(false);
      onNotice?.(err instanceof Error ? err.message : 'Failed to load past report.');
    }
  };

  const handleDiscardInProgress = async (attemptId: string) => {
    try {
      await deleteAdaptiveAttempt(attemptId);
      await refreshAttemptHistory();
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Failed to discard attempt.');
    }
  };

  const handleDeletePastAttempt = async (attemptId: string) => {
    try {
      await deleteAdaptiveAttempt(attemptId);
      await refreshAttemptHistory();
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Failed to delete past attempt.');
    }
  };

  const finalizeAndSubmit = useCallback(
    async (sourceAttempt: AdaptiveAttemptRecord) => {
      if (autoSubmittedRef.current && sourceAttempt.status === 'completed') return;
      autoSubmittedRef.current = true;

      try {
        const sourceItems = sourceAttempt.endless
          ? sourceAttempt.items
              .filter((item) => item.selectedOption !== null)
              .map((item, idx) => ({ ...item, index: idx }))
          : sourceAttempt.items;
        const { items: recomputedItems, theta, se } = recomputeTrajectory(
          sourceItems,
          adaptiveConfig,
        );
        const finalScaled = thetaToScaledScore(
          theta,
          se,
          adaptiveConfig.scaleSlope,
          adaptiveConfig.passingScore,
        );
        const nowIso = new Date().toISOString();
        const completed: AdaptiveAttemptRecord = {
          ...sourceAttempt,
          totalQuestions: sourceAttempt.endless
            ? recomputedItems.length
            : sourceAttempt.totalQuestions,
          items: recomputedItems,
          currentTheta: theta,
          currentSe: se,
          status: 'completed',
          finalScore: finalScaled.score,
          finalCiLow: finalScaled.ciLow,
          finalCiHigh: finalScaled.ciHigh,
          finalBand: finalScaled.band,
          updatedAt: nowIso,
          completedAt: nowIso,
        };

        await saveAdaptiveAttempt(completed);
        await onComplete?.(completed);
        trackGaEvent('adaptive_exam_complete', {
          question_count: completed.totalQuestions,
          passed: finalScaled.score >= adaptiveConfig.passingScore,
        });
        if (!isMountedRef.current) return;
        setAttempt(completed);
        setStage('report');
        await refreshAttemptHistory();
      } catch (err) {
        autoSubmittedRef.current = false;
        const msg = err instanceof Error ? err.message : 'Failed to submit adaptive exam.';
        if (isMountedRef.current) {
          setPoolError(msg);
        }
        onNotice?.(msg);
      }
    },
    [adaptiveConfig, onComplete, onNotice, refreshAttemptHistory],
  );

  // Timer tick (Exam Simulation countdown / Tutor elapsed clock)
  useEffect(() => {
    if (stage !== 'running' && stage !== 'review') return;
    if (!attempt || attempt.status !== 'in_progress') return;

    let ticks = 0;
    const intervalId = window.setInterval(() => {
      ticks += 1;
      const current = attemptRef.current;
      if (!current || current.status !== 'in_progress') return;

      const nextElapsed = current.elapsedSeconds + 1;
      const nextRemaining =
        current.remainingSeconds !== null ? Math.max(0, current.remainingSeconds - 1) : null;

      const updated: AdaptiveAttemptRecord = {
        ...current,
        elapsedSeconds: nextElapsed,
        remainingSeconds: nextRemaining,
        updatedAt: new Date().toISOString(),
      };
      attemptRef.current = updated;
      clockStore.set(nextElapsed, nextRemaining);

      if (ticks % 10 === 0) {
        void saveAdaptiveAttempt(updated).catch(() => {
          // Ignore periodic background save errors; next save or submit retries
        });
      }

      if (nextRemaining === 0 && current.mode === 'exam' && !autoSubmittedRef.current) {
        setAttempt(updated);
        onNotice?.('Time expired — exam submitted automatically.');
        void finalizeAndSubmit(updated);
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [stage, attempt?.id, attempt?.status, clockStore, finalizeAndSubmit, onNotice]);

  const currentItem = attempt ? attempt.items[attempt.currentIndex] ?? null : null;
  const currentQuestion = currentItem ? questionsById.get(currentItem.questionId) ?? null : null;

  const updateCurrentAttempt = useCallback(
    async (updater: (prev: AdaptiveAttemptRecord) => AdaptiveAttemptRecord) => {
      const current = attemptRef.current;
      if (!current) return;
      const next = updater(current);
      setAttempt(next);
      try {
        await saveAdaptiveAttempt(next);
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : 'Failed to save progress.');
      }
    },
    [onNotice],
  );

  const handleSelectOption = (label: string) => {
    if (!attempt || !currentItem) return;
    if (attempt.mode === 'tutor' && currentItem.locked) return;
    recordQuestionResponse(attempt.id, currentItem.questionId, label === currentItem.correctOption);

    void updateCurrentAttempt((prev) => {
      const nextItems = prev.items.map((item, idx) => {
        if (idx !== prev.currentIndex) return item;
        const isCorrect = label === item.correctOption;
        return {
          ...item,
          selectedOption: label,
          isCorrect,
        };
      });

      if (prev.mode === 'exam') {
        const { items: recomputed, theta, se } = recomputeTrajectory(nextItems, adaptiveConfig);
        return {
          ...prev,
          items: recomputed,
          currentTheta: theta,
          currentSe: se,
          updatedAt: new Date().toISOString(),
        };
      }

      return {
        ...prev,
        items: nextItems,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleToggleEliminate = (label: string) => {
    if (!attempt || !currentItem) return;
    void updateCurrentAttempt((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) => {
        if (idx !== prev.currentIndex) return item;
        const exists = item.eliminatedOptions.includes(label);
        return {
          ...item,
          eliminatedOptions: exists
            ? item.eliminatedOptions.filter((o) => o !== label)
            : [...item.eliminatedOptions, label],
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleToggleFlag = () => {
    if (!attempt || !currentItem) return;
    void updateCurrentAttempt((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) =>
        idx === prev.currentIndex ? { ...item, flagged: !item.flagged } : item,
      ),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleTutorCheckAnswer = () => {
    if (!attempt || !currentItem || !currentItem.selectedOption || currentItem.locked) return;
    void updateCurrentAttempt((prev) => {
      const lockedItems = prev.items.map((item, idx) =>
        idx === prev.currentIndex ? { ...item, locked: true } : item,
      );
      const { items: recomputed, theta, se } = recomputeTrajectory(lockedItems, adaptiveConfig);
      return {
        ...prev,
        items: recomputed,
        currentTheta: theta,
        currentSe: se,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleNextOrReview = async () => {
    if (!attempt) return;
    const activeItem = attempt.items[attempt.currentIndex];
    if (!activeItem) return;

    const isFiniteExam = attempt.mode === 'exam' && !attempt.endless;
    const isUnanswered = activeItem.selectedOption === null;
    if (isFiniteExam && isUnanswered) return;
    if (attempt.mode === 'tutor' && !isUnanswered && !activeItem.locked) return;

    const nextIdx = attempt.currentIndex + 1;

    if (nextIdx < attempt.items.length) {
      setHintRevealed(false);
      await updateCurrentAttempt((prev) => ({
        ...prev,
        currentIndex: nextIdx,
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    if (!attempt.endless && nextIdx >= attempt.totalQuestions) {
      if (attempt.mode === 'exam') {
        setStage('review');
      } else {
        await finalizeAndSubmit(attempt);
      }
      return;
    }

    let selectionTheta = attempt.currentTheta;
    let selectionSe = attempt.currentSe;
    let difficultyPreference: DifficultyPreference | undefined;
    if (isUnanswered) {
      const simulated = recomputeTrajectory(attempt.items, adaptiveConfig, attempt.currentIndex);
      selectionTheta = simulated.theta;
      selectionSe = simulated.se;
      difficultyPreference = {
        currentDifficulty: activeItem.difficulty,
        mode: attempt.endless ? 'same_then_easier' : 'easier_first',
      };
    }

    setQuestionLoading(true);
    try {
      const nextItem = await buildNextItemRecord(
        attempt,
        nextIdx,
        selectionTheta,
        selectionSe,
        difficultyPreference,
      );
      if (!isMountedRef.current) return;
      if (!nextItem) {
        setQuestionLoading(false);
        await finalizeAndSubmit(attempt);
        return;
      }
      setHintRevealed(false);
      setQuestionLoading(false);
      await updateCurrentAttempt((prev) => ({
        ...prev,
        items: [...prev.items, nextItem],
        currentIndex: nextIdx,
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Failed to load next question.');
    } finally {
      if (isMountedRef.current) {
        setQuestionLoading(false);
      }
    }
  };

  const handleJumpToIndex = (targetIdx: number) => {
    if (!attempt || targetIdx < 0 || targetIdx >= attempt.items.length) return;
    setHintRevealed(false);
    setStage('running');
    setShowNavigator(false);
    void updateCurrentAttempt((prev) => ({
      ...prev,
      currentIndex: targetIdx,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handlePauseAndSave = async () => {
    const current = attemptRef.current;
    if (current) {
      try {
        const saved: AdaptiveAttemptRecord = {
          ...current,
          updatedAt: new Date().toISOString(),
        };
        await saveAdaptiveAttempt(saved);
        await refreshAttemptHistory();
        await onPause?.(saved);
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : 'Failed to pause and save attempt.');
      }
    }
    if (autoStart || resumeAttempt) {
      onExit();
    } else {
      resetSetupPane(returnSetupPaneRef.current);
      setStage('setup');
    }
  };

  const exitLabel = isEducatorPreview ? 'Exit Preview' : 'Exit Exam';
  const beginLabel = isEducatorPreview ? 'Begin Preview' : 'Begin Assessment';

  useEffect(() => {
    if ((!autoStart && !resumeAttempt) || didAutoStartRef.current) return;
    didAutoStartRef.current = true;
    if (resumeAttempt) {
      void handleResumeAttempt(resumeAttempt);
    } else {
      void handleStartNewExam();
    }
  }, [autoStart, resumeAttempt, handleResumeAttempt, handleStartNewExam]);

  const includedCategoriesText = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    if (adaptiveConfig.quotaDimension === 'topic') {
      for (const w of adaptiveConfig.disciplineWeights) {
        const label =
          w.label ??
          formatDisciplineName(manifest.disciplines[w.disciplineCode]?.disciplineName ?? w.disciplineCode);
        if (label && !seen.has(label)) {
          seen.add(label);
          names.push(label);
        }
      }
    } else {
      for (const code of adaptiveConfig.allowedDisciplines) {
        const label = formatDisciplineName(
          manifest.disciplines[code]?.disciplineName ??
            formatAdaptiveBucketLabel(code, adaptiveConfig.disciplineWeights),
        );
        if (label && !seen.has(label)) {
          seen.add(label);
          names.push(label);
        }
      }
    }
    return names.join(', ');
  }, [adaptiveConfig, manifest.disciplines]);

  const renderShell = (mainContent: React.ReactNode) => (
    <AssessmentDeliveryLayout>{mainContent}</AssessmentDeliveryLayout>
  );

  // ==================== STAGE: REPORT ====================
  if (stage === 'report' && attempt) {
    return renderShell(
      <AdaptiveScoreReport
        attempt={attempt}
        questionsById={questionsById}
        manifest={manifest}
        adaptiveConfig={adaptiveConfig}
        onStartNew={() => {
          if (autoStart) {
            onExit();
            return;
          }
          returnSetupPaneRef.current = 'config';
          setAttempt(null);
          resetSetupPane('config');
          setStage('setup');
        }}
        onBack={() => {
          if (autoStart) {
            onExit();
            return;
          }
          setAttempt(null);
          resetSetupPane(returnSetupPaneRef.current);
          setStage('setup');
        }}
        onCreateRemediationQuiz={onCreateRemediationQuiz}
      />,
    );
  }

  // ==================== STAGE: SETUP ====================
  if (stage === 'setup' && (autoStart || resumeAttempt || launchingAction !== null)) {
    const activeAction = launchingAction ?? (resumeAttempt ? 'resuming' : 'preparing');
    return renderShell(
      <AssessmentPreparingCard
        action={activeAction}
        title={catalogItem.title}
        progress={loadProgress}
        error={poolError}
        onBack={() => {
          setPoolError(null);
          setLoadProgress(null);
          setLaunchingAction(null);
          if (autoStart || resumeAttempt) {
            onExit();
          }
        }}
        onRetry={() => {
          const target = retryTargetRef.current;
          if (target?.action === 'resuming' && target.saved) {
            void handleResumeAttempt(target.saved);
          } else {
            void handleStartNewExam();
          }
        }}
      />,
    );
  }

  if (stage === 'setup') {
    return (
      <AdaptiveSetupView
        manifest={manifest}
        catalogItem={catalogItem}
        adaptiveConfig={adaptiveConfig}
        includedCategoriesText={includedCategoriesText}
        selectedPresetId={selectedPresetId}
        onSelectPresetId={setSelectedPresetId}
        selectedMode={selectedMode}
        onSelectMode={setSelectedMode}
        setupPane={setupPane}
        setupPaneTransition={setupPaneTransition}
        onSetupPaneChange={handleSetupPaneChange}
        historySubView={historySubView}
        historySubViewTransition={historySubViewTransition}
        onHistorySubViewChange={handleHistorySubViewChange}
        inProgressAttempts={inProgressAttempts}
        completedAttempts={completedAttempts}
        historyLoading={historyLoading}
        poolLoading={poolLoading}
        questionLoading={questionLoading}
        loadProgress={loadProgress}
        poolError={poolError}
        isAuthenticated={isAuthenticated}
        githubAuthBusy={githubAuthBusy}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
        exitLabel={exitLabel}
        beginLabel={beginLabel}
        onExit={onExit}
        onStartNewExam={() => void handleStartNewExam()}
        onResumeAttempt={(saved) => void handleResumeAttempt(saved)}
        onDiscardInProgress={(id) => void handleDiscardInProgress(id)}
        onViewPastReport={(saved) => void handleViewPastReport(saved)}
        onDeletePastAttempt={(id) => void handleDeletePastAttempt(id)}
      />
    );
  }

  return renderShell(
    <AdaptiveRunnerStage
      stage={stage === 'review' ? 'review' : 'running'}
      attempt={attempt}
      currentQuestion={currentQuestion}
      clockStore={clockStore}
      questionLoading={questionLoading}
      showTimer={showTimer}
      showNavigator={showNavigator}
      hintRevealed={hintRevealed}
      onToggleTimer={() => setShowTimer((prev) => !prev)}
      onToggleHint={() => setHintRevealed((prev) => !prev)}
      onToggleNavigator={() => setShowNavigator((prev) => !prev)}
      onCloseNavigator={() => setShowNavigator(false)}
      onOpenReview={() => setStage('review')}
      onJumpToIndex={handleJumpToIndex}
      onSelectOption={handleSelectOption}
      onToggleEliminate={handleToggleEliminate}
      onToggleFlag={handleToggleFlag}
      onTutorCheckAnswer={handleTutorCheckAnswer}
      onNextOrReview={() => void handleNextOrReview()}
      onPauseAndSave={() => void handlePauseAndSave()}
      onFinalizeAndSubmit={(att) => void finalizeAndSubmit(att)}
    />,
  );
}

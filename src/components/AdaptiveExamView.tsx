import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronsRight,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Grid,
  Lightbulb,
  Loader2,
  PauseCircle,
  Play,
  Strikethrough,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AdaptiveScoreReport } from '@/components/AdaptiveScoreReport';
import { FormattedText } from '@/components/FormattedText';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { ReturnChevronsIcon, ReturnFinishLine } from '@/components/ReturnChevronsIcon';
import { Badge, Button, Card, Separator } from '@/components/ui/primitives';
import { buildAdaptiveBucketMap, formatAdaptiveBucketLabel } from '@/lib/adaptiveCatalog';
import {
  allocateDisciplineQuotas,
  buildInterleavedDisciplineSchedule,
  calibrateItemDifficulty,
  estimateAbilityTrajectoryEAP,
  selectNextAdaptiveItem,
  thetaToScaledScore,
  type AdaptivePoolItem,
} from '@/lib/adaptiveEngine';
import {
  deleteAdaptiveAttempt,
  listAdaptiveAttempts,
  saveAdaptiveAttempt,
} from '@/lib/adaptiveStore';
import type { AdaptiveAttemptItemRecord, AdaptiveAttemptRecord } from '@/lib/db';
import {
  fetchQuestionsByIds,
  queryAdaptivePoolIndex,
  resolveCandidateShards,
} from '@/lib/duckdb';
import {
  BLOOM_META,
  cn,
  formatAscpBreadcrumb,
  formatDisciplineName,
} from '@/lib/utils';
import type {
  AdaptiveMode,
  AdaptivePresetId,
  AdaptiveQuizConfig,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
  ShardManifest,
} from '@/types/question';

const LOAD_COMPLETE_HOLD_MS = 260;

export interface AdaptiveExamViewProps {
  manifest: ManifestData;
  catalogItem: PreBuiltQuizSummary;
  initialPresetId?: AdaptivePresetId;
  isEducatorPreview?: boolean;
  isAuthenticated?: boolean;
  githubAuthBusy?: boolean;
  onOpenLocalOnlyModal?: () => void;
  onExit: () => void;
  onCreateRemediationQuiz?: (questionIds: string[], suggestedTitle: string) => Promise<void>;
  onNotice?: (msg: string) => void;
}

type ViewStage = 'setup' | 'running' | 'review' | 'report';
type SetupPane = 'config' | 'history';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function createAttemptId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `cat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

interface AdaptiveClockSnapshot {
  elapsedSeconds: number;
  remainingSeconds: number | null;
}

function createAdaptiveClockStore() {
  let snapshot: AdaptiveClockSnapshot = { elapsedSeconds: 0, remainingSeconds: null };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (elapsedSeconds: number, remainingSeconds: number | null) => {
      if (
        snapshot.elapsedSeconds === elapsedSeconds &&
        snapshot.remainingSeconds === remainingSeconds
      ) {
        return;
      }
      snapshot = { elapsedSeconds, remainingSeconds };
      for (const listener of listeners) listener();
    },
  };
}

type AdaptiveClockStore = ReturnType<typeof createAdaptiveClockStore>;

const AdaptiveClockBadge = React.memo(function AdaptiveClockBadge({
  store,
  mode,
  suffix,
}: {
  store: AdaptiveClockStore;
  mode: 'remaining' | 'elapsed';
  suffix?: string;
}) {
  const { elapsedSeconds, remainingSeconds } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );

  if (mode === 'remaining' && remainingSeconds !== null) {
    const timerWarnClass =
      remainingSeconds <= 300
        ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
        : remainingSeconds <= 900
          ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
          : '';
    return (
      <Badge variant="outline" className={cn('font-mono text-xs', timerWarnClass)}>
        <Clock className="h-3.5 w-3.5" />
        {formatClock(remainingSeconds)}
        {suffix ?? ''}
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="font-mono text-xs">
      <Clock className="h-3.5 w-3.5" />
      {formatClock(elapsedSeconds)}
      {suffix ?? ''}
    </Badge>
  );
});

/** Recompute EAP ability trajectory across all answered items in order (O(121 * M)). */
function recomputeTrajectory(
  items: AdaptiveAttemptItemRecord[],
  config: AdaptiveQuizConfig,
): {
  items: AdaptiveAttemptItemRecord[];
  theta: number;
  se: number;
} {
  const responses: Array<{ b: number; correct: boolean }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.selectedOption !== null && item.isCorrect !== null) {
      responses.push({ b: item.b, correct: item.isCorrect });
    }
  }
  const trajectory = estimateAbilityTrajectoryEAP(responses);

  let latestTheta = 0;
  let latestSe = 1.25;
  let trajIdx = 0;

  const updated = items.map((item) => {
    if (item.selectedOption !== null && item.isCorrect !== null) {
      const est = trajectory[trajIdx];
      trajIdx += 1;
      latestTheta = est.theta;
      latestSe = est.se;
    }
    const scaled = thetaToScaledScore(
      latestTheta,
      latestSe,
      config.scaleSlope,
      config.passingScore,
    );
    return {
      ...item,
      thetaAfter: latestTheta,
      seAfter: latestSe,
      scaledAfter: scaled.score,
      ciLowAfter: scaled.ciLow,
      ciHighAfter: scaled.ciHigh,
    };
  });

  return { items: updated, theta: latestTheta, se: latestSe };
}

export function AdaptiveExamView({
  manifest,
  catalogItem,
  initialPresetId,
  isEducatorPreview = true,
  isAuthenticated = false,
  githubAuthBusy = false,
  onOpenLocalOnlyModal,
  onExit,
  onCreateRemediationQuiz,
  onNotice,
}: AdaptiveExamViewProps): React.ReactElement {
  const adaptiveConfig = catalogItem.adaptiveConfig!;

  const [stage, setStage] = useState<ViewStage>('setup');
  const [setupPane, setSetupPane] = useState<SetupPane>('config');
  const [setupPaneTransition, setSetupPaneTransition] = useState<{
    from: SetupPane;
    to: SetupPane;
    slid: boolean;
  } | null>(null);
  const setupPaneTimerRef = useRef<number | null>(null);
  const setupPaneRaf1Ref = useRef<number | null>(null);
  const setupPaneRaf2Ref = useRef<number | null>(null);
  const returnSetupPaneRef = useRef<SetupPane>('config');
  const [exitHovered, setExitHovered] = useState(false);
  const [exitRacing, setExitRacing] = useState(false);
  const [historyReturnHovered, setHistoryReturnHovered] = useState(false);
  const [historyReturnRacing, setHistoryReturnRacing] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<AdaptivePresetId>(
    initialPresetId ?? adaptiveConfig.defaultPresetId,
  );
  const [selectedMode, setSelectedMode] = useState<AdaptiveMode>(adaptiveConfig.defaultMode);

  const [inProgressAttempts, setInProgressAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [completedAttempts, setCompletedAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [poolLoading, setPoolLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [poolError, setPoolError] = useState<string | null>(null);

  const poolRef = useRef<AdaptivePoolItem[]>([]);
  const poolByIdRef = useRef<Map<string, AdaptivePoolItem>>(new Map());
  const shardsByTopicRef = useRef<Map<string, ShardManifest>>(new Map());
  const [questionsById, setQuestionsById] = useState<Map<string, QuestionRecord>>(() => new Map());

  const [attempt, setAttempt] = useState<AdaptiveAttemptRecord | null>(null);
  const [questionLoading, setQuestionLoading] = useState(false);
  const [showTimer, setShowTimer] = useState(true);
  const [showNavigator, setShowNavigator] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);

  const autoSubmittedRef = useRef(false);
  const attemptRef = useRef<AdaptiveAttemptRecord | null>(null);
  attemptRef.current = attempt;
  const clockStore = useMemo(() => createAdaptiveClockStore(), []);
  useEffect(() => {
    if (attempt) {
      clockStore.set(attempt.elapsedSeconds, attempt.remainingSeconds);
    } else {
      clockStore.set(0, null);
    }
  }, [attempt, clockStore]);

  const clearSetupPaneTimers = useCallback(() => {
    if (setupPaneTimerRef.current !== null) {
      window.clearTimeout(setupPaneTimerRef.current);
      setupPaneTimerRef.current = null;
    }
    if (setupPaneRaf1Ref.current !== null) {
      window.cancelAnimationFrame(setupPaneRaf1Ref.current);
      setupPaneRaf1Ref.current = null;
    }
    if (setupPaneRaf2Ref.current !== null) {
      window.cancelAnimationFrame(setupPaneRaf2Ref.current);
      setupPaneRaf2Ref.current = null;
    }
  }, []);

  const resetSetupPane = useCallback(
    (targetPane: SetupPane = 'config') => {
      clearSetupPaneTimers();
      setSetupPaneTransition(null);
      setSetupPane(targetPane);
    },
    [clearSetupPaneTimers],
  );

  const handleSetupPaneChange = useCallback(
    (nextPane: SetupPane) => {
      if (nextPane === setupPane) return;
      clearSetupPaneTimers();

      setSetupPaneTransition({ from: setupPane, to: nextPane, slid: false });
      setupPaneRaf1Ref.current = window.requestAnimationFrame(() => {
        setupPaneRaf1Ref.current = null;
        setupPaneRaf2Ref.current = window.requestAnimationFrame(() => {
          setupPaneRaf2Ref.current = null;
          setSetupPaneTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      setupPaneTimerRef.current = window.setTimeout(() => {
        setSetupPaneTransition(null);
        setupPaneTimerRef.current = null;
      }, 340);

      setSetupPane(nextPane);
    },
    [setupPane, clearSetupPaneTimers],
  );

  useEffect(() => {
    return () => {
      clearSetupPaneTimers();
    };
  }, [clearSetupPaneTimers]);

  const refreshAttemptHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const all = await listAdaptiveAttempts(catalogItem.id);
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
      setHistoryLoading(false);
    }
  }, [catalogItem.id]);

  useEffect(() => {
    void refreshAttemptHistory();
  }, [refreshAttemptHistory, isAuthenticated]);

  const ensurePoolLoaded = useCallback(async () => {
    if (poolRef.current.length > 0) {
      return { items: poolRef.current, shardsByTopic: shardsByTopicRef.current };
    }
    setPoolLoading(true);
    setPoolError(null);
    setLoadProgress(0);
    try {
      const bucketByTopic = buildAdaptiveBucketMap(adaptiveConfig);
      const res = await queryAdaptivePoolIndex(
        manifest,
        adaptiveConfig.allowedDisciplines,
        (loaded, total) => {
          const pct =
            total > 0 ? Math.min(95, Math.max(0, Math.round((loaded / total) * 95))) : 0;
          setLoadProgress(pct);
        },
        {
          guidelineCode: adaptiveConfig.guidelineCode,
          bucketByTopic,
        },
      );
      setLoadProgress(95);
      poolRef.current = res.items;
      poolByIdRef.current = new Map(res.items.map((p) => [p.id, p]));
      shardsByTopicRef.current = res.shardsByTopic;
      return res;
    } catch (err) {
      setLoadProgress(null);
      throw err;
    } finally {
      setPoolLoading(false);
    }
  }, [
    manifest,
    adaptiveConfig.allowedDisciplines,
    adaptiveConfig.guidelineCode,
    adaptiveConfig.quotaDimension,
    adaptiveConfig.disciplineWeights,
    adaptiveConfig.shardCount,
  ]);

  const fetchSingleQuestion = useCallback(
    async (questionId: string, topicCode?: string): Promise<QuestionRecord | null> => {
      const cached = questionsById.get(questionId);
      if (cached) return cached;

      const shard = topicCode ? shardsByTopicRef.current.get(topicCode) : undefined;
      const fetched = await fetchQuestionsByIds(
        manifest,
        [questionId],
        shard ? [shard] : undefined,
      );
      if (fetched.length === 0) return null;
      const record = fetched[0];
      setQuestionsById((prev) => {
        const next = new Map(prev);
        next.set(record.id, record);
        return next;
      });
      return record;
    },
    [manifest, questionsById],
  );

  const buildNextItemRecord = useCallback(
    async (
      currentAttempt: AdaptiveAttemptRecord,
      targetIndex: number,
      theta: number,
      se: number,
    ): Promise<AdaptiveAttemptItemRecord | null> => {
      const pool = poolRef.current;
      const usedIds = new Set(currentAttempt.items.map((i) => i.questionId));
      const blockedEnemyIds = new Set<string>();
      const topicCounts = new Map<string, number>();
      const subtopicCounts = new Map<string, number>();

      const poolById = poolByIdRef.current;
      for (const item of currentAttempt.items) {
        const poolItem = poolById.get(item.questionId);
        if (poolItem) {
          for (const enemyId of poolItem.similarIds) {
            blockedEnemyIds.add(enemyId);
          }
          const subKey = `${poolItem.topicCode}::${poolItem.ascpSubtopic}`;
          subtopicCounts.set(subKey, (subtopicCounts.get(subKey) ?? 0) + 1);
        }
        topicCounts.set(item.topicCode, (topicCounts.get(item.topicCode) ?? 0) + 1);
      }

      const targetDiscipline =
        currentAttempt.disciplineSchedule[targetIndex] ??
        adaptiveConfig.allowedDisciplines[0] ??
        'BB';

      const picked = selectNextAdaptiveItem({
        pool,
        targetDiscipline,
        theta,
        usedIds,
        blockedEnemyIds,
        topicCounts,
        subtopicCounts,
        topK: adaptiveConfig.topKRandomization,
        cutDifficulty: adaptiveConfig.cutDifficulty,
      });
      if (!picked) return null;

      const fullQuestion = await fetchSingleQuestion(picked.id, picked.topicCode);
      if (!fullQuestion) return null;

      const correctOpt = fullQuestion.options.find((o) => o.weight === 100)?.label ?? 'A';
      const b = calibrateItemDifficulty(
        picked.difficulty,
        picked.bloomLevel,
        adaptiveConfig.cutDifficulty,
      );
      const scaled = thetaToScaledScore(
        theta,
        se,
        adaptiveConfig.scaleSlope,
        adaptiveConfig.passingScore,
      );

      return {
        index: targetIndex,
        questionId: picked.id,
        topicCode: picked.topicCode,
        disciplineCode: picked.disciplineCode,
        bloomLevel: picked.bloomLevel,
        difficulty: picked.difficulty,
        b,
        selectedOption: null,
        correctOption: correctOpt,
        isCorrect: null,
        flagged: false,
        eliminatedOptions: [],
        locked: false,
        thetaAfter: theta,
        seAfter: se,
        scaledAfter: scaled.score,
        ciLowAfter: scaled.ciLow,
        ciHighAfter: scaled.ciHigh,
      };
    },
    [adaptiveConfig, fetchSingleQuestion],
  );

  const handleStartNewExam = async () => {
    const preset =
      adaptiveConfig.presets.find((p) => p.id === selectedPresetId) ??
      adaptiveConfig.presets[0];
    setPoolError(null);
    autoSubmittedRef.current = false;

    try {
      const didLoadPool = poolRef.current.length === 0;
      const { items: pool } = await ensurePoolLoaded();
      if (pool.length === 0) {
        setLoadProgress(null);
        setPoolError('No eligible questions were found in the loaded shards.');
        return;
      }

      const availableDiscs = new Set(pool.map((i) => i.disciplineCode));
      const effectiveTotal = Math.min(preset.questionCount, pool.length);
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
        selectedMode === 'exam' ? preset.timeLimitMinutes * 60 : null;

      const draftAttempt: AdaptiveAttemptRecord = {
        id: createAttemptId(),
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: selectedMode,
        presetId: preset.id,
        totalQuestions: schedule.length,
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

      if (didLoadPool) {
        setLoadProgress(100);
        await Promise.all([
          saveAdaptiveAttempt(initialized),
          new Promise<void>((resolve) => setTimeout(resolve, LOAD_COMPLETE_HOLD_MS)),
        ]);
      } else {
        await saveAdaptiveAttempt(initialized);
      }

      setQuestionLoading(false);
      setLoadProgress(null);
      setAttempt(initialized);
      setHintRevealed(false);
      setShowNavigator(false);
      returnSetupPaneRef.current = 'config';
      setStage('running');
    } catch (err) {
      setQuestionLoading(false);
      setLoadProgress(null);
      setPoolError(err instanceof Error ? err.message : 'Failed to initialize adaptive exam.');
    }
  };

  const handleResumeAttempt = async (saved: AdaptiveAttemptRecord) => {
    setPoolError(null);
    autoSubmittedRef.current = false;
    try {
      const didLoadPool = poolRef.current.length === 0;
      await ensurePoolLoaded();
      setQuestionLoading(true);
      const ids = saved.items.map((i) => i.questionId);
      const candidateShards =
        typeof resolveCandidateShards === 'function'
          ? resolveCandidateShards(manifest, {
              topicCodes: saved.items.map((i) => i.topicCode),
              disciplineCodes: saved.items.map((i) => i.disciplineCode),
            })
          : undefined;
      const fetched = await fetchQuestionsByIds(manifest, ids, candidateShards);
      setQuestionsById((prev) => {
        const next = new Map(prev);
        for (const q of fetched) next.set(q.id, q);
        return next;
      });
      if (didLoadPool) {
        setLoadProgress(100);
        await new Promise<void>((resolve) => setTimeout(resolve, LOAD_COMPLETE_HOLD_MS));
      }
      setQuestionLoading(false);
      setLoadProgress(null);
      setAttempt(saved);
      setHintRevealed(false);
      setShowNavigator(false);
      returnSetupPaneRef.current = 'history';
      setStage('running');
    } catch (err) {
      setQuestionLoading(false);
      setLoadProgress(null);
      setPoolError(err instanceof Error ? err.message : 'Failed to resume attempt.');
    }
  };

  const handleViewPastReport = async (saved: AdaptiveAttemptRecord) => {
    setPoolError(null);
    try {
      setQuestionLoading(true);
      const ids = saved.items.map((i) => i.questionId);
      const candidateShards =
        typeof resolveCandidateShards === 'function'
          ? resolveCandidateShards(manifest, {
              topicCodes: saved.items.map((i) => i.topicCode),
              disciplineCodes: saved.items.map((i) => i.disciplineCode),
            })
          : undefined;
      const fetched = await fetchQuestionsByIds(manifest, ids, candidateShards);
      setQuestionsById((prev) => {
        const next = new Map(prev);
        for (const q of fetched) next.set(q.id, q);
        return next;
      });
      setQuestionLoading(false);
      setAttempt(saved);
      returnSetupPaneRef.current = 'history';
      setStage('report');
    } catch (err) {
      setQuestionLoading(false);
      onNotice?.(err instanceof Error ? err.message : 'Failed to load past report.');
    }
  };

  const handleDiscardInProgress = async (attemptId: string) => {
    await deleteAdaptiveAttempt(attemptId);
    await refreshAttemptHistory();
  };

  const finalizeAndSubmit = useCallback(
    async (sourceAttempt: AdaptiveAttemptRecord) => {
      if (autoSubmittedRef.current && sourceAttempt.status === 'completed') return;
      autoSubmittedRef.current = true;

      const { items: recomputedItems, theta, se } = recomputeTrajectory(
        sourceAttempt.items,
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
      setAttempt(completed);
      setStage('report');
      await refreshAttemptHistory();
    },
    [adaptiveConfig, refreshAttemptHistory],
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
        void saveAdaptiveAttempt(updated);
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
      await saveAdaptiveAttempt(next);
    },
    [],
  );

  const handleSelectOption = (label: string) => {
    if (!attempt || !currentItem) return;
    if (attempt.mode === 'tutor' && currentItem.locked) return;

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
    if (
      !activeItem ||
      activeItem.selectedOption === null ||
      (attempt.mode === 'tutor' && !activeItem.locked)
    ) {
      return;
    }
    const nextIdx = attempt.currentIndex + 1;

    // If navigating forward into an already-generated item
    if (nextIdx < attempt.items.length) {
      setHintRevealed(false);
      await updateCurrentAttempt((prev) => ({
        ...prev,
        currentIndex: nextIdx,
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    // Reached end of exam
    if (nextIdx >= attempt.totalQuestions) {
      if (attempt.mode === 'exam') {
        setStage('review');
      } else {
        await finalizeAndSubmit(attempt);
      }
      return;
    }

    // Draw the next adaptive item based on current theta
    setQuestionLoading(true);
    try {
      const nextItem = await buildNextItemRecord(
        attempt,
        nextIdx,
        attempt.currentTheta,
        attempt.currentSe,
      );
      if (!nextItem) {
        await finalizeAndSubmit(attempt);
        return;
      }
      setHintRevealed(false);
      await updateCurrentAttempt((prev) => ({
        ...prev,
        items: [...prev.items, nextItem],
        currentIndex: nextIdx,
        updatedAt: new Date().toISOString(),
      }));
    } finally {
      setQuestionLoading(false);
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
      await saveAdaptiveAttempt({
        ...current,
        updatedAt: new Date().toISOString(),
      });
      await refreshAttemptHistory();
    }
    resetSetupPane(returnSetupPaneRef.current);
    setStage('setup');
    onNotice?.('Adaptive exam progress saved locally. You can resume anytime.');
  };

  const exitLabel = isEducatorPreview ? 'Exit Preview' : 'Exit Exam';
  const beginLabel = isEducatorPreview ? 'Begin Preview' : 'Begin Assessment';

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

  const exitAsideButton = (
    <button
      type="button"
      onMouseEnter={() => setExitHovered(true)}
      onMouseLeave={() => setExitHovered(false)}
      onClick={onExit}
      className="inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 return-card"
    >
      <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
        <ReturnChevronsIcon
          hovered={exitHovered}
          active={true}
          onRacingChange={setExitRacing}
          className="h-4 w-4 shrink-0"
        />
      </span>
      <span className="relative inline-flex items-center">
        {exitLabel}
        <ReturnFinishLine visible={exitRacing} />
      </span>
    </button>
  );

  const renderShell = (mainContent: React.ReactNode, rightAsideContent?: React.ReactNode) => (
    <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-4 overflow-y-auto px-4 py-6 sm:px-6 lg:flex-row lg:gap-6 lg:overflow-hidden">
      <aside className="hidden shrink-0 lg:flex lg:h-full lg:w-80 lg:flex-col">
        <div className="mt-auto">{exitAsideButton}</div>
      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:overflow-y-auto">{mainContent}</main>
      <div className="lg:hidden">{exitAsideButton}</div>
      <aside className="hidden shrink-0 lg:flex lg:h-full lg:w-80 lg:flex-col">
        {rightAsideContent ?? null}
      </aside>
    </div>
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
          returnSetupPaneRef.current = 'config';
          setAttempt(null);
          resetSetupPane('config');
          setStage('setup');
        }}
        onBack={() => {
          setAttempt(null);
          resetSetupPane(returnSetupPaneRef.current);
          setStage('setup');
        }}
        onCreateRemediationQuiz={onCreateRemediationQuiz}
      />,
    );
  }

  // ==================== STAGE: SETUP ====================
  if (stage === 'setup') {
    const selectedPreset =
      adaptiveConfig.presets.find((p) => p.id === selectedPresetId) ??
      adaptiveConfig.presets[0];

    const setupExitButton = (
      <button
        type="button"
        onMouseEnter={() => setExitHovered(true)}
        onMouseLeave={() => setExitHovered(false)}
        onClick={onExit}
        className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-[200px] return-card"
      >
        <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
          <ReturnChevronsIcon
            hovered={exitHovered}
            active={true}
            onRacingChange={setExitRacing}
            className="h-4 w-4 shrink-0"
          />
        </span>
        <span className="relative inline-flex items-center">
          {exitLabel}
          <ReturnFinishLine visible={exitRacing} />
        </span>
      </button>
    );

    const beginAssessmentButton = (
      <button
        type="button"
        disabled={poolLoading || questionLoading}
        onClick={() => void handleStartNewExam()}
        className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)] sm:w-[200px]"
      >
        {beginLabel}
        {poolLoading || questionLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Play className="h-4 w-4" />
        )}
      </button>
    );

    const totalHistoryCount = inProgressAttempts.length + completedAttempts.length;
    const historyStatParts: string[] = [];
    if (inProgressAttempts.length > 0) {
      historyStatParts.push(`${inProgressAttempts.length} in progress`);
    }
    if (completedAttempts.length > 0) {
      historyStatParts.push(`${completedAttempts.length} completed`);
    }
    const historyStatsText = historyLoading
      ? 'Loading...'
      : historyStatParts.length === 0
        ? 'No attempts yet'
        : historyStatParts.join(' • ');

    const progressAndErrorBlock = (
      <>
        {loadProgress !== null && (
          <div className="space-y-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                Loading all questions...
              </span>
              <span className="font-mono tabular-nums">{loadProgress}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Loading all questions"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={loadProgress}
              className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                style={{ width: `${loadProgress}%` }}
              />
            </div>
          </div>
        )}

        {poolError && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {poolError}
          </div>
        )}
      </>
    );

    const showSignInBar =
      !isAuthenticated && setupPane === 'config' && (historyLoading || totalHistoryCount === 0);

    const isSetupPaneTransitioning = setupPaneTransition !== null;
    const showSetupConfigPane = setupPane === 'config' || isSetupPaneTransitioning;
    const showSetupHistoryPane = setupPane === 'history' || isSetupPaneTransitioning;
    const setupPaneTrack: SetupPane = setupPaneTransition
      ? setupPaneTransition.slid
        ? setupPaneTransition.to
        : setupPaneTransition.from
      : setupPane;

    const historyStatsDiv = (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-[var(--text-primary)]">History</span>
        <span aria-hidden="true" className="text-[var(--border-color)]">|</span>
        <span className="text-xs text-[var(--text-secondary)]">{historyStatsText}</span>
      </div>
    );

    const historyReturnButton = (
      <button
        type="button"
        onMouseEnter={() => setHistoryReturnHovered(true)}
        onMouseLeave={() => setHistoryReturnHovered(false)}
        onClick={() => handleSetupPaneChange('config')}
        className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-[200px] return-card"
      >
        <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
          <ReturnChevronsIcon
            hovered={historyReturnHovered}
            active={setupPane === 'history'}
            onRacingChange={setHistoryReturnRacing}
            className="h-4 w-4 shrink-0"
          />
        </span>
        <span className="relative inline-flex items-center">
          Return
          <ReturnFinishLine visible={historyReturnRacing} />
        </span>
      </button>
    );

    return (
      <div className="flex min-h-0 flex-1 flex-col px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col -mx-1 overflow-x-hidden">
            <div
              data-setup-track={setupPaneTrack}
              className={cn(
                'flex h-full min-h-0 flex-1 items-stretch',
                setupPaneTransition?.slid
                  ? 'transition-transform duration-300 ease-in-out'
                  : 'transition-none',
                isSetupPaneTransitioning ? 'w-[200%]' : 'w-full',
                isSetupPaneTransitioning && setupPaneTrack === 'history'
                  ? '-translate-x-1/2'
                  : 'translate-x-0',
              )}
            >
              {showSetupConfigPane && (
                <div
                  inert={setupPane !== 'config'}
                  className={cn(
                    'flex h-full min-h-0 flex-col gap-4 px-1',
                    isSetupPaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                    setupPane !== 'config' && 'pointer-events-none',
                  )}
                >
                  <div className="min-h-0 flex-1 overflow-y-auto">
                    <div className="flex w-full flex-col gap-4">
                      <Card className="px-5 py-4 space-y-1">
                        <h2 className="text-xl font-bold text-[var(--text-primary)]">
                          {catalogItem.title}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Live pool: {adaptiveConfig.poolQuestionCount.toLocaleString()} questions
                          across {includedCategoriesText}
                        </p>
                      </Card>

                      {/* Preset & Mode Selection */}
                      <Card className="p-5 sm:p-6 space-y-4">
                        <div className="space-y-2.5">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            Exam Length &amp; Timing Preset
                          </h3>
                          <div className="grid gap-3 sm:grid-cols-3">
                            {adaptiveConfig.presets.map((preset) => {
                              const active = selectedPresetId === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => setSelectedPresetId(preset.id)}
                                  className={cn(
                                    'flex min-h-[76px] items-center justify-center rounded-xl border p-4 text-center text-base font-bold shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                                    active
                                      ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                                  )}
                                >
                                  <span>
                                    {preset.questionCount} Qs | {preset.timeLimitMinutes} min
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <Separator />

                        <div className="space-y-2.5">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            Delivery Mode
                          </h3>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => setSelectedMode('exam')}
                              className={cn(
                                'rounded-xl border p-3.5 text-left shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                                selectedMode === 'exam'
                                  ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                  : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                              )}
                            >
                              <div
                                className={cn(
                                  'text-sm font-bold',
                                  selectedMode === 'exam'
                                    ? 'text-[var(--cream-text)]'
                                    : 'text-[var(--text-primary)]',
                                )}
                              >
                                Exam Simulation
                              </div>
                              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                Timed countdown ({selectedPreset.timeLimitMinutes} min), no hints or
                                immediate feedback, flag &amp; revisit to change answers before final
                                submission.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => setSelectedMode('tutor')}
                              className={cn(
                                'rounded-xl border p-3.5 text-left shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                                selectedMode === 'tutor'
                                  ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                  : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                              )}
                            >
                              <div
                                className={cn(
                                  'text-sm font-bold',
                                  selectedMode === 'tutor'
                                    ? 'text-[var(--cream-text)]'
                                    : 'text-[var(--text-primary)]',
                                )}
                              >
                                Tutor Mode
                              </div>
                              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                Untimed study mode with optional hints and immediate per-option
                                rationales after checking each adaptive question (answer locks once
                                revealed).
                              </p>
                            </button>
                          </div>
                        </div>

                        {progressAndErrorBlock}
                      </Card>

                      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                        {setupExitButton}
                        {beginAssessmentButton}
                      </div>
                    </div>
                  </div>

                  {/* Pinned Bottom History Bar (slides out with the Config pane) */}
                  <div className="shrink-0">
                    <Card className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      {showSignInBar ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-semibold text-[var(--text-primary)]">
                              History
                            </span>
                            <span aria-hidden="true" className="text-[var(--border-color)]">
                              |
                            </span>
                            <span className="text-xs text-[var(--text-secondary)]">
                              Sign in to view attempt history for this assessment
                            </span>
                          </div>
                          <LocalOnlyGitHubButton
                            onClick={onOpenLocalOnlyModal}
                            githubAuthBusy={githubAuthBusy}
                          />
                        </>
                      ) : (
                        <>
                          {historyStatsDiv}
                          {!historyLoading && totalHistoryCount > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleSetupPaneChange('history')}
                            >
                              View
                              <ChevronsRight className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </>
                      )}
                    </Card>
                  </div>
                </div>
              )}

              {showSetupHistoryPane && (
                <div
                  inert={setupPane !== 'history'}
                  className={cn(
                    'flex h-full min-h-0 flex-col gap-4 px-1',
                    isSetupPaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                    setupPane !== 'history' && 'pointer-events-none',
                  )}
                >
                  {/* Pinned Top History Title Card */}
                  <Card className="shrink-0 px-5 py-4 space-y-1">
                    <h2 className="text-xl font-bold text-[var(--text-primary)]">
                      {catalogItem.title}
                    </h2>
                    {historyStatsDiv}
                  </Card>

                  {/* Full-vertical-space History Card with In Progress (#) and Completed (#) */}
                  <Card className="flex min-h-0 flex-1 flex-col gap-4 p-5 sm:p-6">
                    {!isAuthenticated && (
                      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/70 px-4 py-3">
                        <p className="text-xs text-[var(--text-secondary)]">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Local Only History
                          </span>
                          {' — '}Viewing local attempts only. Sign in with GitHub to view all
                          attempts.
                        </p>
                        <LocalOnlyGitHubButton
                          onClick={onOpenLocalOnlyModal}
                          githubAuthBusy={githubAuthBusy}
                        />
                      </div>
                    )}
                    {progressAndErrorBlock}

                    <div className="min-h-0 flex-1 overflow-y-auto pr-1 space-y-5">
                      <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          In Progress ({inProgressAttempts.length})
                        </h3>
                        {inProgressAttempts.length > 0 ? (
                          <div className="space-y-2.5">
                            {inProgressAttempts.map((inProg) => (
                              <div
                                key={inProg.id}
                                className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                                    <PauseCircle className="h-4 w-4 text-amber-600" />
                                    Saved In-Progress Attempt
                                  </div>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    {inProg.mode === 'exam' ? 'Exam Simulation' : 'Tutor Mode'} •{' '}
                                    {inProg.items.filter((i) => i.selectedOption !== null).length} /{' '}
                                    {inProg.totalQuestions} answered
                                    {inProg.remainingSeconds !== null
                                      ? ` • ${formatClock(inProg.remainingSeconds)} remaining`
                                      : ''}{' '}
                                    • {new Date(inProg.updatedAt).toLocaleString()}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleDiscardInProgress(inProg.id)}
                                  >
                                    Discard
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={poolLoading || questionLoading}
                                    className="hover:bg-indigo-600 hover:text-white hover:border-indigo-600 dark:hover:bg-indigo-500 dark:hover:text-white dark:hover:border-indigo-500"
                                    onClick={() => void handleResumeAttempt(inProg)}
                                  >
                                    <Play className="h-3.5 w-3.5" />
                                    Resume Attempt
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--text-secondary)]">
                            No in-progress attempts.
                          </p>
                        )}
                      </section>

                      <Separator />

                      <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Completed ({completedAttempts.length})
                        </h3>
                        {completedAttempts.length > 0 ? (
                          <div className="space-y-2.5">
                            {completedAttempts.map((past) => {
                              const correctCnt = past.items.filter(
                                (i) => i.isCorrect === true,
                              ).length;
                              return (
                                <div
                                  key={past.id}
                                  className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                      <span>
                                        Score: {past.finalScore ?? '—'} (95% CI:{' '}
                                        {past.finalCiLow ?? '—'}–{past.finalCiHigh ?? '—'})
                                      </span>
                                      <Badge variant="outline" className="text-[10px] font-medium">
                                        {past.mode === 'exam' ? 'Exam Sim' : 'Tutor'} •{' '}
                                        {past.totalQuestions} Qs
                                      </Badge>
                                    </div>
                                    <p className="text-xs text-[var(--text-secondary)]">
                                      {new Date(past.completedAt ?? past.updatedAt).toLocaleString()}{' '}
                                      • {correctCnt}/{past.items.length} correct
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={questionLoading}
                                      onClick={() => void handleViewPastReport(past)}
                                    >
                                      <Award className="h-3.5 w-3.5" />
                                      View Report
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label="Delete past attempt"
                                      onClick={async () => {
                                        await deleteAdaptiveAttempt(past.id);
                                        await refreshAttemptHistory();
                                      }}
                                    >
                                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--text-secondary)]">
                            No completed attempts.
                          </p>
                        )}
                      </section>
                    </div>
                  </Card>

                  {/* Left-aligned Return button pinned below the full-height History card */}
                  <div className="shrink-0 flex items-center justify-start">
                    {historyReturnButton}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== STAGE: PRE-SUBMISSION REVIEW ====================
  if (stage === 'review' && attempt) {
    const answeredCount = attempt.items.filter((i) => i.selectedOption !== null).length;
    const flaggedCount = attempt.items.filter((i) => i.flagged).length;
    const unansweredCount = attempt.items.length - answeredCount;

    return renderShell(
      <div className="w-full space-y-5">
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                Pre-Submission Exam Review
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Click any question below to revisit and change your answer before final scoring.
              </p>
            </div>
            {attempt.remainingSeconds !== null && (
              <AdaptiveClockBadge
                store={clockStore}
                mode="remaining"
                suffix=" remaining"
              />
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">Answered:</span>{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">{answeredCount}</strong>
            </div>
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">Unanswered:</span>{' '}
              <strong className="text-rose-700 dark:text-rose-400">{unansweredCount}</strong>
            </div>
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">Flagged:</span>{' '}
              <strong className="text-amber-700 dark:text-amber-400">{flaggedCount}</strong>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
            {attempt.items.map((item, idx) => (
              <button
                key={item.questionId}
                type="button"
                onClick={() => handleJumpToIndex(idx)}
                className={cn(
                  'relative rounded-lg border py-2 text-xs font-mono font-bold transition cursor-pointer',
                  item.selectedOption !== null
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200'
                    : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200',
                )}
              >
                {idx + 1}
                {item.flagged && (
                  <Flag className="absolute right-1 top-1 h-2.5 w-2.5 text-amber-600 fill-amber-500" />
                )}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-color)]">
            <Button
              variant="outline"
              onClick={() => handleJumpToIndex(Math.max(0, attempt.items.length - 1))}
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Questions
            </Button>
            <Button
              variant="primary"
              disabled={unansweredCount > 0}
              onClick={() => void finalizeAndSubmit(attempt)}
            >
              <CheckCircle2 className="h-4 w-4" />
              Submit Exam for Scoring
            </Button>
          </div>
        </Card>
      </div>,
    );
  }

  // ==================== STAGE: ACTIVE CAT RUNNER ====================
  if (!attempt || !currentItem) {
    return renderShell(
      <div className="w-full py-10 text-center text-sm text-[var(--text-secondary)]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-600 mb-2" />
        Preparing adaptive session...
      </div>,
    );
  }

  const isExam = attempt.mode === 'exam';
  const isRevealedTutor = !isExam && currentItem.locked;
  const remainingSec = attempt.remainingSeconds;

  const isLastQuestion = attempt.currentIndex + 1 >= attempt.totalQuestions;
  const hasSelectedCurrent = currentItem.selectedOption !== null;
  const allQuestionsAnswered =
    attempt.items.length >= attempt.totalQuestions &&
    attempt.items.every((i) => i.selectedOption !== null);

  return renderShell(
    <div className="w-full space-y-4">
      {/* Runner Header */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            Question {attempt.currentIndex + 1} of {attempt.totalQuestions}
          </span>

          {isExam && remainingSec !== null && (
            <div className="flex items-center gap-1">
              {showTimer && <AdaptiveClockBadge store={clockStore} mode="remaining" />}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowTimer((prev) => !prev)}
                aria-label={showTimer ? 'Hide timer' : 'Show timer'}
              >
                {showTimer ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={currentItem.flagged ? 'primary' : 'outline'}
              size="sm"
              onClick={handleToggleFlag}
              aria-pressed={currentItem.flagged}
            >
              <Flag className={cn('h-3.5 w-3.5', currentItem.flagged && 'fill-current')} />
              {currentItem.flagged ? 'Flagged' : 'Flag'}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowNavigator((prev) => !prev)}
            >
              <Grid className="h-3.5 w-3.5" />
              Navigator
            </Button>
          </div>

          <Button variant="outline" size="sm" onClick={() => void handlePauseAndSave()}>
            <PauseCircle className="h-3.5 w-3.5" />
            Pause &amp; Save
          </Button>
        </div>

        {/* Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div
            className="h-full bg-indigo-600 transition-all"
            style={{
              width: `${Math.round(((attempt.currentIndex + 1) / attempt.totalQuestions) * 100)}%`,
            }}
          />
        </div>

        {/* Collapsible Question Navigator */}
        {showNavigator && (
          <div className="pt-2 border-t border-[var(--border-color)] space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Administered Questions ({attempt.items.length} of {attempt.totalQuestions})</span>
              {isExam && allQuestionsAnswered && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowNavigator(false);
                    setStage('review');
                  }}
                >
                  Review &amp; Submit
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {attempt.items.map((item, idx) => (
                <button
                  key={item.questionId}
                  type="button"
                  onClick={() => handleJumpToIndex(idx)}
                  className={cn(
                    'relative h-8 w-9 rounded-md border text-xs font-mono font-semibold cursor-pointer',
                    idx === attempt.currentIndex
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : item.selectedOption !== null
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200'
                        : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]',
                  )}
                >
                  {idx + 1}
                  {item.flagged && (
                    <Flag className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-500 fill-amber-500" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Active Question Card */}
      <Card className="p-5 sm:p-6 space-y-4">
        {questionLoading || !currentQuestion ? (
          <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-indigo-600 mb-2" />
            Selecting next adaptive question...
          </div>
        ) : (
          <>
            {!isExam && currentQuestion.hint && !isRevealedTutor && (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-amber-700 hover:bg-amber-50"
                  onClick={() => setHintRevealed((prev) => !prev)}
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  {hintRevealed ? 'Hide Hint' : 'Show Hint'}
                </Button>
              </div>
            )}

            <p className="text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
              <FormattedText text={currentQuestion.questionText} />
            </p>

            {!isExam && hintRevealed && !isRevealedTutor && currentQuestion.hint && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-200">
                <strong>Hint:</strong> <FormattedText text={currentQuestion.hint} />
              </div>
            )}

            <div className="space-y-2">
              {currentQuestion.options.map((opt, idx) => {
                const selected = currentItem.selectedOption === opt.label;
                const eliminated = currentItem.eliminatedOptions.includes(opt.label);
                const optionIsCorrect = opt.weight === 100;

                let styleClass =
                  'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]';
                if (isRevealedTutor && optionIsCorrect) {
                  styleClass =
                    'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200';
                } else if (isRevealedTutor && selected && !optionIsCorrect) {
                  styleClass =
                    'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
                } else if (selected) {
                  styleClass =
                    'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 ring-1 ring-indigo-500';
                }

                return (
                  <div key={opt.label} className="flex items-stretch gap-1.5">
                    <label
                      onContextMenu={(e) => {
                        e.preventDefault();
                        handleToggleEliminate(opt.label);
                      }}
                      className={cn(
                        'flex-1 rounded-lg border px-3.5 py-2.5 text-sm transition',
                        !isRevealedTutor && 'cursor-pointer',
                        eliminated && !isRevealedTutor && 'opacity-50',
                        styleClass,
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name={`cat_${currentItem.questionId}`}
                          value={opt.label}
                          disabled={isRevealedTutor}
                          checked={selected}
                          onChange={() => handleSelectOption(opt.label)}
                          className="mt-1 h-4 w-4 text-indigo-600"
                        />
                        <div className="flex-1 flex flex-wrap items-start justify-between gap-2">
                          <span className={cn('min-w-0 flex-1', eliminated && !isRevealedTutor && 'line-through')}>
                            <FormattedText text={opt.text} />
                          </span>
                          {isRevealedTutor && (optionIsCorrect || selected) && (
                            <span className="inline-flex shrink-0 items-center gap-1.5">
                              {optionIsCorrect && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                  Correct answer
                                </span>
                              )}
                              {selected && (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                    optionIsCorrect
                                      ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                      : 'border-rose-300 dark:border-rose-700 bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300',
                                  )}
                                >
                                  {!optionIsCorrect && (
                                    <XCircle className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                                  )}
                                  Your answer
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {isRevealedTutor && opt.feedback && (
                        <p className="mt-1.5 pl-6 text-xs leading-relaxed opacity-90">
                          <FormattedText text={opt.feedback} />
                        </p>
                      )}
                    </label>

                    {!isRevealedTutor && (
                      <button
                        type="button"
                        onClick={() => handleToggleEliminate(opt.label)}
                        aria-label={`Strike out option ${idx + 1}`}
                        title="Strike out / cross off option"
                        className={cn(
                          'rounded-lg border px-2 flex items-center justify-center transition cursor-pointer',
                          eliminated
                            ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)]',
                        )}
                      >
                        <Strikethrough className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {isRevealedTutor && (
              <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-[11px] text-[var(--text-secondary)] space-y-1">
                <div>
                  <strong>Topic Path:</strong> {formatAscpBreadcrumb(currentQuestion.ascpPath)} •{' '}
                  <Badge className={cn('text-[10px]', BLOOM_META[currentQuestion.bloomLevel]?.className)}>
                    {currentQuestion.bloomLevel}
                  </Badge>
                </div>
                <div>
                  <strong>Running Adaptive Estimate:</strong> Score {currentItem.scaledAfter} (95% CI:{' '}
                  {currentItem.ciLowAfter}–{currentItem.ciHighAfter})
                </div>
              </div>
            )}

            {/* Navigation Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-color)]">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  disabled={attempt.currentIndex === 0}
                  onClick={() => handleJumpToIndex(attempt.currentIndex - 1)}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Previous
                </Button>
                {isExam && allQuestionsAnswered && (
                  <Button variant="ghost" size="sm" onClick={() => setStage('review')}>
                    Review Screen
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                {!isExam && !currentItem.locked ? (
                  <Button
                    variant="primary"
                    disabled={!currentItem.selectedOption}
                    onClick={handleTutorCheckAnswer}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Check Answer
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    disabled={questionLoading || !hasSelectedCurrent}
                    onClick={() => void handleNextOrReview()}
                  >
                    {isLastQuestion ? (
                      isExam ? (
                        <>
                          Review &amp; Submit
                          <ArrowRight className="h-4 w-4" />
                        </>
                      ) : (
                        <>
                          Finish &amp; View Score Report
                          <Award className="h-4 w-4" />
                        </>
                      )
                    ) : (
                      <>
                        Next
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </Card>
    </div>,
  );
}

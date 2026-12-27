import { useCallback, useEffect, useRef, useState } from 'react';
import { buildAdaptiveBucketMap } from '@/lib/adaptiveCatalog';
import {
  calibrateItemDifficulty,
  selectNextAdaptiveItem,
  thetaToScaledScore,
  type AdaptivePoolItem,
  type DifficultyPreference,
} from '@/lib/adaptiveEngine';
import type { AdaptiveAttemptItemRecord, AdaptiveAttemptRecord } from '@/lib/db';
import {
  fetchQuestionsByIds,
  queryAdaptivePoolIndex,
  resolveCandidateShards,
} from '@/lib/duckdb';
import type {
  AdaptiveQuizConfig,
  ManifestData,
  QuestionRecord,
  ShardManifest,
} from '@/types/question';

export function useAdaptiveExamPool(params: {
  manifest: ManifestData;
  catalogId: string;
  adaptiveConfig: AdaptiveQuizConfig;
  isMountedRef: React.RefObject<boolean>;
}) {
  const { manifest, catalogId, adaptiveConfig, isMountedRef } = params;

  const [poolLoading, setPoolLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [poolError, setPoolError] = useState<string | null>(null);

  const poolRef = useRef<AdaptivePoolItem[]>([]);
  const poolByIdRef = useRef<Map<string, AdaptivePoolItem>>(new Map());
  const shardsByTopicRef = useRef<Map<string, ShardManifest>>(new Map());
  const [questionsById, setQuestionsById] = useState<Map<string, QuestionRecord>>(() => new Map());
  const questionsByIdRef = useRef<Map<string, QuestionRecord>>(questionsById);
  questionsByIdRef.current = questionsById;

  useEffect(() => {
    poolRef.current = [];
    poolByIdRef.current = new Map();
    shardsByTopicRef.current = new Map();
    setQuestionsById(new Map());
  }, [catalogId]);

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
          if (!isMountedRef.current) return;
          const pct =
            total > 0 ? Math.min(95, Math.max(0, Math.round((loaded / total) * 95))) : 0;
          setLoadProgress(pct);
        },
        {
          guidelineCode: adaptiveConfig.guidelineCode,
          bucketByTopic,
          scopeFilter: adaptiveConfig.scopeFilter,
        },
      );
      if (isMountedRef.current) {
        setLoadProgress(95);
      }
      poolRef.current = res.items;
      poolByIdRef.current = new Map(res.items.map((p) => [p.id, p]));
      shardsByTopicRef.current = res.shardsByTopic;
      return res;
    } catch (err) {
      if (isMountedRef.current) {
        setLoadProgress(null);
      }
      throw err;
    } finally {
      if (isMountedRef.current) {
        setPoolLoading(false);
      }
    }
  }, [manifest, adaptiveConfig, isMountedRef]);

  const fetchSingleQuestion = useCallback(
    async (questionId: string, topicCode?: string): Promise<QuestionRecord | null> => {
      const cached = questionsByIdRef.current.get(questionId);
      if (cached) return cached;

      const shard = topicCode ? shardsByTopicRef.current.get(topicCode) : undefined;
      const fetched = await fetchQuestionsByIds(
        manifest,
        [questionId],
        shard ? [shard] : undefined,
      );
      if (fetched.length === 0) return null;
      const record = fetched[0];
      if (isMountedRef.current) {
        setQuestionsById((prev) => {
          const next = new Map(prev);
          next.set(record.id, record);
          return next;
        });
      }
      return record;
    },
    [manifest, isMountedRef],
  );

  const preloadAttemptQuestions = useCallback(
    async (saved: AdaptiveAttemptRecord) => {
      const ids = saved.items.map((i) => i.questionId);
      const candidateShards =
        typeof resolveCandidateShards === 'function'
          ? resolveCandidateShards(manifest, {
              topicCodes: saved.items.map((i) => i.topicCode),
              disciplineCodes: saved.items.map((i) => i.disciplineCode),
            })
          : undefined;
      const fetched = await fetchQuestionsByIds(manifest, ids, candidateShards);
      if (!isMountedRef.current) return false;
      setQuestionsById((prev) => {
        const next = new Map(prev);
        for (const q of fetched) next.set(q.id, q);
        return next;
      });
      return true;
    },
    [manifest, isMountedRef],
  );

  const buildNextItemRecord = useCallback(
    async (
      currentAttempt: AdaptiveAttemptRecord,
      targetIndex: number,
      theta: number,
      se: number,
      difficultyPreference?: DifficultyPreference,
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
        currentAttempt.disciplineSchedule[
          currentAttempt.disciplineSchedule.length > 0
            ? targetIndex % currentAttempt.disciplineSchedule.length
            : 0
        ] ??
        adaptiveConfig.allowedDisciplines[0] ??
        'BB';

      let picked = selectNextAdaptiveItem({
        pool,
        targetDiscipline,
        theta,
        usedIds,
        blockedEnemyIds,
        topicCounts,
        subtopicCounts,
        topK: adaptiveConfig.topKRandomization,
        cutDifficulty: adaptiveConfig.cutDifficulty,
        difficultyPreference,
      });
      if (!picked && currentAttempt.endless && pool.length > 0) {
        const lastId = currentAttempt.items[currentAttempt.items.length - 1]?.questionId;
        const cycleUsedIds = pool.length > 1 && lastId ? new Set([lastId]) : new Set<string>();
        picked = selectNextAdaptiveItem({
          pool,
          targetDiscipline,
          theta,
          usedIds: cycleUsedIds,
          blockedEnemyIds: new Set<string>(),
          topicCounts: new Map<string, number>(),
          subtopicCounts: new Map<string, number>(),
          topK: adaptiveConfig.topKRandomization,
          cutDifficulty: adaptiveConfig.cutDifficulty,
          difficultyPreference,
        });
      }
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

  return {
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
  };
}

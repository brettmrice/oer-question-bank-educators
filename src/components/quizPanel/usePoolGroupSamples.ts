import { useCallback, useEffect, useState } from 'react';
import { sampleDisciplineQuestions } from '@/lib/duckdb';
import type { QuizGroupNode } from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

export function usePoolGroupSamples(
  quizId: string | null,
  effectiveManifest: ManifestData | null | undefined,
  onConvertPoolGroupToFixed?: (
    quizId: string,
    groupId: string,
    multiplier: 1 | 2 | 3,
  ) => void | Promise<void>,
) {
  const [expandedPoolGroupIds, setExpandedPoolGroupIds] = useState<Set<string>>(() => new Set());
  const [poolSamplesByGroupId, setPoolSamplesByGroupId] = useState<
    Record<string, QuestionRecord[]>
  >({});
  const [poolLoadingGroupIds, setPoolLoadingGroupIds] = useState<Set<string>>(() => new Set());
  const [poolErrorByGroupId, setPoolErrorByGroupId] = useState<Record<string, string>>({});
  const [convertPickerGroupId, setConvertPickerGroupId] = useState<string | null>(null);
  const [convertingGroupId, setConvertingGroupId] = useState<string | null>(null);

  useEffect(() => {
    setExpandedPoolGroupIds(new Set());
    setPoolSamplesByGroupId({});
    setPoolLoadingGroupIds(new Set());
    setPoolErrorByGroupId({});
    setConvertPickerGroupId(null);
    setConvertingGroupId(null);
  }, [quizId]);

  const loadPoolGroupSample = useCallback(
    async (group: QuizGroupNode) => {
      const pq = group.poolQuery;
      if (!pq || !effectiveManifest) return;
      setPoolLoadingGroupIds((prev) => {
        const next = new Set(prev);
        next.add(group.id);
        return next;
      });
      setPoolErrorByGroupId((prev) => {
        if (!prev[group.id]) return prev;
        const next = { ...prev };
        delete next[group.id];
        return next;
      });
      try {
        const sampled = await sampleDisciplineQuestions(
          effectiveManifest,
          pq.disciplineCode,
          8,
          {
            guidelineCode: pq.guidelineCode,
            topicCodes: pq.topicCodes,
          },
        );
        setPoolSamplesByGroupId((prev) => ({
          ...prev,
          [group.id]: sampled,
        }));
      } catch (err) {
        setPoolErrorByGroupId((prev) => ({
          ...prev,
          [group.id]:
            err instanceof Error ? err.message : 'Failed to load sample questions.',
        }));
      } finally {
        setPoolLoadingGroupIds((prev) => {
          const next = new Set(prev);
          next.delete(group.id);
          return next;
        });
      }
    },
    [effectiveManifest],
  );

  const togglePoolGroupExpanded = useCallback(
    (group: QuizGroupNode) => {
      const willExpand = !expandedPoolGroupIds.has(group.id);
      setExpandedPoolGroupIds((prev) => {
        const next = new Set(prev);
        if (next.has(group.id)) next.delete(group.id);
        else next.add(group.id);
        return next;
      });
      if (
        willExpand &&
        !poolSamplesByGroupId[group.id] &&
        !poolLoadingGroupIds.has(group.id)
      ) {
        void loadPoolGroupSample(group);
      }
    },
    [expandedPoolGroupIds, poolSamplesByGroupId, poolLoadingGroupIds, loadPoolGroupSample],
  );

  const handleConvertPoolClick = useCallback(
    async (groupId: string, multiplier: 1 | 2 | 3) => {
      if (!quizId || !onConvertPoolGroupToFixed || convertingGroupId) return;
      setConvertingGroupId(groupId);
      try {
        await onConvertPoolGroupToFixed(quizId, groupId, multiplier);
        setConvertPickerGroupId(null);
      } finally {
        setConvertingGroupId(null);
      }
    },
    [quizId, onConvertPoolGroupToFixed, convertingGroupId],
  );

  return {
    expandedPoolGroupIds,
    poolSamplesByGroupId,
    poolLoadingGroupIds,
    poolErrorByGroupId,
    convertPickerGroupId,
    setConvertPickerGroupId,
    convertingGroupId,
    loadPoolGroupSample,
    togglePoolGroupExpanded,
    handleConvertPoolClick,
  };
}

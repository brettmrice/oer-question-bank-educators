import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Minus, Plus } from 'lucide-react';
import { Badge, Skeleton } from '@/components/ui/primitives';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import {
  hasPoolBackedGroups,
  isPoolBackedGroup,
  listQuizGroups,
  normalizeQuizStructure,
  resolveGroupPoolSize,
  type QuizGroupNode,
  type QuizSectionNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import { BLOOM_META, cn, formatDisciplineName } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';

const MLS_DISCIPLINE_ORDER = ['BB', 'UA', 'BF', 'CH', 'HE', 'IM', 'MI', 'LO', 'MB'];
const BLOOM_ORDER = ['RE', 'UN', 'AP', 'AN'] as const;
const DIFFICULTY_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

const THEME_BAR_CLASS = 'bg-indigo-500 dark:bg-indigo-400';

export interface DistributionBar {
  key: string;
  label: string;
  tooltipLabel: string;
  count: number;
  pct: number;
  barClassName: string;
}

export interface ScopeDistributions {
  totalWeight: number;
  rawCount: number;
  topics: DistributionBar[];
  bloom: DistributionBar[];
  difficulty: DistributionBar[];
  questionTypes: DistributionBar[];
}

export interface StructureScopeItem {
  key: string;
  kind: 'overall' | 'section' | 'group';
  title: string;
  subtitle?: string;
  badgeText: string;
  indent?: boolean;
  distributions: ScopeDistributions;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatPct(pct: number): string {
  if (pct <= 0) return '0%';
  const rounded = Math.round(pct);
  return `${rounded}%`;
}

function formatTooltipCount(count: number): string {
  return Number.isInteger(count) ? count.toLocaleString() : round1(count).toLocaleString();
}

function getNormalizedDisciplineCode(q: QuestionRecord): string {
  const code = (q.disciplineCode || 'OTHER').trim().toUpperCase() || 'OTHER';
  if (code === 'UABF') {
    const topicUpper = (q.topicCode || '').trim().toUpperCase();
    const pathLower = (q.ascpPath || '').toLowerCase();
    if (topicUpper.startsWith('BF') || pathLower.includes('body fluid')) return 'BF';
    if (topicUpper.startsWith('UA') || pathLower.includes('urinalysis')) return 'UA';
  }
  return code;
}

interface ScopeBuckets {
  totalWeight: number;
  rawCount: number;
  topicMap: Map<string, { label: string; count: number }>;
  bloomMap: Map<string, number>;
  diffMap: Map<number, number>;
  qTypeMap: Map<string, number>;
}

function createScopeBuckets(): ScopeBuckets {
  return {
    totalWeight: 0,
    rawCount: 0,
    topicMap: new Map(),
    bloomMap: new Map(),
    diffMap: new Map(),
    qTypeMap: new Map(),
  };
}

function addQuestionToBuckets(
  buckets: ScopeBuckets,
  q: QuestionRecord,
  weight: number,
): void {
  if (weight <= 0) return;
  buckets.totalWeight += weight;

  const discCode = getNormalizedDisciplineCode(q);
  const discName = formatDisciplineName(q.disciplineName || discCode) || discCode;
  const existingTopic = buckets.topicMap.get(discCode);
  if (existingTopic) {
    existingTopic.count += weight;
  } else {
    buckets.topicMap.set(discCode, { label: discName, count: weight });
  }

  const bloom = (q.bloomLevel || '').trim().toUpperCase();
  if (bloom) {
    buckets.bloomMap.set(bloom, (buckets.bloomMap.get(bloom) ?? 0) + weight);
  }

  const diff = Math.min(10, Math.max(1, Math.round(Number(q.difficulty) || 1)));
  buckets.diffMap.set(diff, (buckets.diffMap.get(diff) ?? 0) + weight);

  const qt = (q.questionType || 'Unknown').trim() || 'Unknown';
  buckets.qTypeMap.set(qt, (buckets.qTypeMap.get(qt) ?? 0) + weight);
}

interface PoolGroupHistogramAggregate {
  discCode: string;
  discLabel: string;
  poolSize: number;
  effectivePick: number;
  poolTotal: number;
  bloomCounts: Map<string, number>;
  diffCounts: Map<number, number>;
  qTypeCounts: Map<string, number>;
}

function aggregatePoolGroupShards(
  group: QuizGroupNode,
  manifest?: ManifestData | null,
): PoolGroupHistogramAggregate {
  const pq = group.poolQuery!;
  const discCode = (pq.disciplineCode || 'OTHER').trim().toUpperCase() || 'OTHER';
  const discLabel =
    formatDisciplineName(
      manifest?.disciplines?.[pq.disciplineCode]?.disciplineName ||
        group.title ||
        pq.disciplineCode,
    ) || pq.disciplineCode;
  const poolSize = resolveGroupPoolSize(group, manifest);
  const effectivePick =
    poolSize > 0 ? Math.min(Math.max(1, Math.floor(group.pickCount || 1)), poolSize) : 0;

  const bloomCounts = new Map<string, number>();
  const diffCounts = new Map<number, number>();
  const qTypeCounts = new Map<string, number>();
  let poolTotal = 0;

  if (manifest && Array.isArray(manifest.shards)) {
    const topicSet = pq.topicCodes && pq.topicCodes.length > 0 ? new Set(pq.topicCodes) : null;
    const gCode = pq.guidelineCode?.trim();

    for (const shard of manifest.shards) {
      if (shard.disciplineCode !== pq.disciplineCode) continue;
      if (topicSet && !topicSet.has(shard.topicCode)) continue;

      let shardWeightCount = shard.questionCount;
      let bloomHist = shard.bloomHistogram ?? {};
      let diffHist = shard.difficultyHistogram ?? {};

      if (gCode) {
        const gStats = shard.guidelineStats?.[gCode];
        const gHistCount = shard.guidelineHistogram?.[gCode];
        const hasGuidelineMeta = Boolean(shard.guidelineStats || shard.guidelineHistogram);
        shardWeightCount = gStats
          ? gStats.questionCount
          : gHistCount !== undefined
            ? gHistCount
            : hasGuidelineMeta
              ? 0
              : shard.questionCount;
        if (shardWeightCount <= 0) continue;
        if (gStats) {
          bloomHist = gStats.bloomHistogram ?? bloomHist;
          diffHist = gStats.difficultyHistogram ?? diffHist;
        }
      }

      if (shardWeightCount <= 0) continue;
      poolTotal += shardWeightCount;

      for (const [bCode, count] of Object.entries(bloomHist)) {
        const key = bCode.trim().toUpperCase();
        if (key && count > 0) {
          bloomCounts.set(key, (bloomCounts.get(key) ?? 0) + count);
        }
      }

      for (const [dStr, count] of Object.entries(diffHist)) {
        const level = Math.min(10, Math.max(1, Math.round(Number(dStr) || 1)));
        if (count > 0) {
          diffCounts.set(level, (diffCounts.get(level) ?? 0) + count);
        }
      }

      const qtScale =
        gCode && shard.questionCount > 0 ? shardWeightCount / shard.questionCount : 1;
      for (const [qt, count] of Object.entries(shard.questionTypeHistogram ?? {})) {
        const key = qt.trim() || 'Unknown';
        if (count > 0) {
          qTypeCounts.set(key, (qTypeCounts.get(key) ?? 0) + count * qtScale);
        }
      }
    }
  }

  return {
    discCode,
    discLabel,
    poolSize,
    effectivePick,
    poolTotal,
    bloomCounts,
    diffCounts,
    qTypeCounts,
  };
}

function addPoolGroupToBuckets(
  buckets: ScopeBuckets,
  agg: PoolGroupHistogramAggregate,
  weightedForParent: boolean,
): void {
  buckets.rawCount += agg.poolSize;

  if (!weightedForParent) {
    const weight = agg.poolTotal > 0 ? agg.poolTotal : agg.poolSize;
    if (weight <= 0) return;
    buckets.totalWeight += weight;

    const existingTopic = buckets.topicMap.get(agg.discCode);
    if (existingTopic) {
      existingTopic.count += weight;
    } else {
      buckets.topicMap.set(agg.discCode, { label: agg.discLabel, count: weight });
    }

    for (const [bCode, count] of agg.bloomCounts.entries()) {
      buckets.bloomMap.set(bCode, (buckets.bloomMap.get(bCode) ?? 0) + count);
    }
    for (const [level, count] of agg.diffCounts.entries()) {
      buckets.diffMap.set(level, (buckets.diffMap.get(level) ?? 0) + count);
    }
    for (const [qt, count] of agg.qTypeCounts.entries()) {
      buckets.qTypeMap.set(qt, (buckets.qTypeMap.get(qt) ?? 0) + count);
    }
    return;
  }

  if (agg.effectivePick <= 0) return;
  buckets.totalWeight += agg.effectivePick;

  const existingTopic = buckets.topicMap.get(agg.discCode);
  if (existingTopic) {
    existingTopic.count += agg.effectivePick;
  } else {
    buckets.topicMap.set(agg.discCode, { label: agg.discLabel, count: agg.effectivePick });
  }

  if (agg.poolTotal > 0) {
    const scale = agg.effectivePick / agg.poolTotal;
    for (const [bCode, count] of agg.bloomCounts.entries()) {
      buckets.bloomMap.set(bCode, (buckets.bloomMap.get(bCode) ?? 0) + count * scale);
    }
    for (const [level, count] of agg.diffCounts.entries()) {
      buckets.diffMap.set(level, (buckets.diffMap.get(level) ?? 0) + count * scale);
    }
    for (const [qt, count] of agg.qTypeCounts.entries()) {
      buckets.qTypeMap.set(qt, (buckets.qTypeMap.get(qt) ?? 0) + count * scale);
    }
  }
}

function finalizeScopeDistributions(buckets: ScopeBuckets): ScopeDistributions {
  const denom = buckets.totalWeight > 0 ? buckets.totalWeight : 1;

  const topics: DistributionBar[] = Array.from(buckets.topicMap.entries())
    .sort(([a], [b]) => {
      const idxA = MLS_DISCIPLINE_ORDER.indexOf(a);
      const idxB = MLS_DISCIPLINE_ORDER.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    })
    .map(([code, data]) => ({
      key: code,
      label: code,
      tooltipLabel: data.label,
      count: round1(data.count),
      pct: buckets.totalWeight > 0 ? round1((data.count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    }));

  const bloom: DistributionBar[] = BLOOM_ORDER.map((code) => {
    const count = buckets.bloomMap.get(code) ?? 0;
    return {
      key: code,
      label: code,
      tooltipLabel: BLOOM_META[code]?.label ?? code,
      count: round1(count),
      pct: buckets.totalWeight > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    };
  });

  const difficulty: DistributionBar[] = DIFFICULTY_LEVELS.map((level) => {
    const count = buckets.diffMap.get(level) ?? 0;
    return {
      key: String(level),
      label: String(level),
      tooltipLabel: `Difficulty ${level}`,
      count: round1(count),
      pct: buckets.totalWeight > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    };
  });

  const questionTypes: DistributionBar[] = Array.from(buckets.qTypeMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([qt, count]) => ({
      key: qt,
      label: qt,
      tooltipLabel: qt,
      count: round1(count),
      pct: buckets.totalWeight > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    }));

  return {
    totalWeight: round1(buckets.totalWeight),
    rawCount: buckets.rawCount,
    topics,
    bloom,
    difficulty,
    questionTypes,
  };
}

/**
 * Computes weighted percentage distributions for a set of (question, weight) entries.
 */
export function computeScopeDistributions(
  entries: Array<{ question: QuestionRecord; weight: number }>,
): ScopeDistributions {
  const buckets = createScopeBuckets();
  buckets.rawCount = entries.length;
  for (const { question, weight } of entries) {
    addQuestionToBuckets(buckets, question, weight);
  }
  return finalizeScopeDistributions(buckets);
}

function buildGroupEntries(
  group: QuizGroupNode,
  questionById: Map<string, QuestionRecord>,
  weightedForParent: boolean,
): Array<{ question: QuestionRecord; weight: number }> {
  const presentQuestions = group.questionIds
    .map((id) => questionById.get(id))
    .filter((q): q is QuestionRecord => Boolean(q));
  if (presentQuestions.length === 0) return [];

  if (!weightedForParent) {
    return presentQuestions.map((question) => ({ question, weight: 1 }));
  }

  const effectivePick = Math.min(
    Math.max(1, Math.floor(group.pickCount || 1)),
    presentQuestions.length,
  );
  const weight = effectivePick / presentQuestions.length;
  return presentQuestions.map((question) => ({ question, weight }));
}

function buildSectionDistributions(
  section: QuizSectionNode,
  questionById: Map<string, QuestionRecord>,
  poolAggByGroupId: Map<string, PoolGroupHistogramAggregate>,
): ScopeDistributions {
  const buckets = createScopeBuckets();
  for (const child of section.items) {
    if (child.type === 'question') {
      const q = questionById.get(child.questionId);
      if (q) {
        buckets.rawCount += 1;
        addQuestionToBuckets(buckets, q, 1);
      }
    } else if (isPoolBackedGroup(child)) {
      const agg = poolAggByGroupId.get(child.id);
      if (agg) addPoolGroupToBuckets(buckets, agg, true);
    } else {
      const entries = buildGroupEntries(child, questionById, true);
      buckets.rawCount += entries.length;
      for (const { question, weight } of entries) {
        addQuestionToBuckets(buckets, question, weight);
      }
    }
  }
  return finalizeScopeDistributions(buckets);
}

/**
 * Builds the Overall card plus Section and Question Group cards for the Structures tab.
 */
export function buildStructureScopeItems(
  questions: QuestionRecord[],
  structure?: QuizStructure | null,
  manifest?: ManifestData | null,
): StructureScopeItem[] {
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const normalized = normalizeQuizStructure(
    questions.map((q) => q.id),
    structure,
  );

  const weightById = new Map<string, number>();
  const poolAggByGroupId = new Map<string, PoolGroupHistogramAggregate>();

  for (const { group } of listQuizGroups(normalized)) {
    if (isPoolBackedGroup(group) && group.poolQuery) {
      poolAggByGroupId.set(group.id, aggregatePoolGroupShards(group, manifest));
      continue;
    }
    const presentIds = group.questionIds.filter((id) => questionById.has(id));
    if (presentIds.length === 0) continue;
    const effectivePick = Math.min(
      Math.max(1, Math.floor(group.pickCount || 1)),
      presentIds.length,
    );
    const weight = effectivePick / presentIds.length;
    for (const id of presentIds) {
      weightById.set(id, weight);
    }
  }

  const overallBuckets = createScopeBuckets();
  overallBuckets.rawCount = questions.length;
  for (const question of questions) {
    addQuestionToBuckets(overallBuckets, question, weightById.get(question.id) ?? 1);
  }
  for (const agg of poolAggByGroupId.values()) {
    addPoolGroupToBuckets(overallBuckets, agg, true);
  }
  const overallDist = finalizeScopeDistributions(overallBuckets);
  const overallBadge =
    overallDist.totalWeight !== overallDist.rawCount
      ? `${formatTooltipCount(overallDist.totalWeight)} / ${overallDist.rawCount.toLocaleString()}`
      : overallDist.rawCount.toLocaleString();

  const items: StructureScopeItem[] = [
    {
      key: 'overall',
      kind: 'overall',
      title: 'Overall',
      badgeText: overallBadge,
      distributions: overallDist,
    },
  ];

  let sectionIndex = 0;
  let groupIndex = 0;

  const buildPoolGroupScopeItem = (
    group: QuizGroupNode,
    idx: number,
    indent: boolean,
  ): StructureScopeItem => {
    const agg = poolAggByGroupId.get(group.id) ?? aggregatePoolGroupShards(group, manifest);
    const groupBuckets = createScopeBuckets();
    addPoolGroupToBuckets(groupBuckets, agg, false);
    const groupDist = finalizeScopeDistributions(groupBuckets);
    return {
      key: `group:${group.id}`,
      kind: 'group',
      title: group.title?.trim() || `Question Group ${idx}`,
      subtitle: `Pick ${agg.poolSize > 0 ? agg.effectivePick : group.pickCount} of ${agg.poolSize.toLocaleString()}`,
      badgeText: `${(agg.poolSize > 0 ? agg.effectivePick : 0).toLocaleString()} / ${agg.poolSize.toLocaleString()}`,
      ...(indent ? { indent: true } : {}),
      distributions: groupDist,
    };
  };

  for (const rootItem of normalized.items) {
    if (rootItem.type === 'section') {
      sectionIndex += 1;
      const sectionDist = buildSectionDistributions(rootItem, questionById, poolAggByGroupId);
      const sectionBadge =
        sectionDist.totalWeight !== sectionDist.rawCount
          ? `${formatTooltipCount(sectionDist.totalWeight)} / ${sectionDist.rawCount.toLocaleString()}`
          : sectionDist.rawCount.toLocaleString();

      items.push({
        key: `section:${rootItem.id}`,
        kind: 'section',
        title: rootItem.title.trim() || `Section ${sectionIndex}`,
        badgeText: sectionBadge,
        distributions: sectionDist,
      });

      for (const child of rootItem.items) {
        if (child.type === 'group') {
          groupIndex += 1;
          if (isPoolBackedGroup(child)) {
            items.push(buildPoolGroupScopeItem(child, groupIndex, true));
          } else {
            const groupEntries = buildGroupEntries(child, questionById, false);
            const groupDist = computeScopeDistributions(groupEntries);
            const effectivePick = Math.min(
              Math.max(1, Math.floor(child.pickCount || 1)),
              Math.max(1, groupEntries.length),
            );
            items.push({
              key: `group:${child.id}`,
              kind: 'group',
              title: child.title?.trim() || `Question Group ${groupIndex}`,
              subtitle: `Pick ${groupEntries.length > 0 ? effectivePick : child.pickCount} of ${groupEntries.length}`,
              badgeText: `${groupEntries.length > 0 ? effectivePick : 0} / ${groupEntries.length}`,
              indent: true,
              distributions: groupDist,
            });
          }
        }
      }
    } else if (rootItem.type === 'group') {
      groupIndex += 1;
      if (isPoolBackedGroup(rootItem)) {
        items.push(buildPoolGroupScopeItem(rootItem, groupIndex, false));
      } else {
        const groupEntries = buildGroupEntries(rootItem, questionById, false);
        const groupDist = computeScopeDistributions(groupEntries);
        const effectivePick = Math.min(
          Math.max(1, Math.floor(rootItem.pickCount || 1)),
          Math.max(1, groupEntries.length),
        );
        items.push({
          key: `group:${rootItem.id}`,
          kind: 'group',
          title: rootItem.title?.trim() || `Question Group ${groupIndex}`,
          subtitle: `Pick ${groupEntries.length > 0 ? effectivePick : rootItem.pickCount} of ${groupEntries.length}`,
          badgeText: `${groupEntries.length > 0 ? effectivePick : 0} / ${groupEntries.length}`,
          distributions: groupDist,
        });
      }
    }
  }

  return items;
}

/**
 * Builds the Overall structure scope item for an adaptive Pre-Built quiz using
 * its Blueprint Target % for topics and pool histograms for Bloom, Difficulty, and Question Type.
 */
export function buildAdaptiveStructureScopeItems(
  adaptivePrebuilt: PreBuiltQuizSummary,
  manifest?: ManifestData | null,
  targetQuestionCount?: number,
): StructureScopeItem[] {
  const cfg = adaptivePrebuilt.adaptiveConfig;
  if (!cfg) return [];

  const targetCount = targetQuestionCount ?? adaptivePrebuilt.questionCount;
  const quotas = allocateDisciplineQuotas(
    targetCount,
    cfg.disciplineWeights,
    new Set(cfg.disciplineWeights.map((w) => w.disciplineCode)),
    () => 0,
  );

  // Preserve cfg.disciplineWeights order so L-to-R bars match the top-down
  // order rendered in PrebuiltAdaptiveQuestionsPanel (middle section).
  const topics: DistributionBar[] = cfg.disciplineWeights.map((w) => {
    const discName =
      w.label ??
      (formatDisciplineName(
        manifest?.disciplines?.[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
      ) ||
        w.disciplineCode);
    return {
      key: w.disciplineCode,
      label: w.romanNumeral ?? w.disciplineCode,
      tooltipLabel: w.romanNumeral ? `${w.romanNumeral} | ${discName}` : discName,
      count: quotas[w.disciplineCode] ?? 0,
      pct: round1(w.targetPct),
      barClassName: THEME_BAR_CLASS,
    };
  });

  const poolTotal = cfg.poolQuestionCount > 0 ? cfg.poolQuestionCount : 0;
  const denom = poolTotal > 0 ? poolTotal : 1;

  const bloom: DistributionBar[] = BLOOM_ORDER.map((code) => {
    const count = adaptivePrebuilt.bloomCounts[code] ?? 0;
    return {
      key: code,
      label: code,
      tooltipLabel: BLOOM_META[code]?.label ?? code,
      count: round1(count),
      pct: poolTotal > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    };
  });

  const allowedSet = new Set(cfg.allowedDisciplines);
  const diffCounts = new Map<number, number>();
  const qTypeCounts = new Map<string, number>();

  if (manifest) {
    const gCode = cfg.guidelineCode;
    for (const s of manifest.shards) {
      if (!allowedSet.has(s.disciplineCode)) continue;
      if (gCode && s.guidelineHistogram && (s.guidelineHistogram[gCode] ?? 0) <= 0) {
        continue;
      }
      const gStats = gCode ? s.guidelineStats?.[gCode] : undefined;
      const diffHist = gStats?.difficultyHistogram ?? s.difficultyHistogram ?? {};
      for (const [dStr, count] of Object.entries(diffHist)) {
        const level = Math.min(10, Math.max(1, Math.round(Number(dStr) || 1)));
        if (count > 0) {
          diffCounts.set(level, (diffCounts.get(level) ?? 0) + count);
        }
      }
      const qTypeScale =
        gStats && s.questionCount > 0 ? gStats.questionCount / s.questionCount : 1;
      for (const [qt, count] of Object.entries(s.questionTypeHistogram ?? {})) {
        const key = qt.trim() || 'Unknown';
        const scaled = count * qTypeScale;
        if (scaled > 0) {
          qTypeCounts.set(key, (qTypeCounts.get(key) ?? 0) + scaled);
        }
      }
    }
  }

  const difficulty: DistributionBar[] = DIFFICULTY_LEVELS.map((level) => {
    const count = diffCounts.get(level) ?? 0;
    return {
      key: String(level),
      label: String(level),
      tooltipLabel: `Difficulty ${level}`,
      count: round1(count),
      pct: poolTotal > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    };
  });

  const questionTypes: DistributionBar[] = Array.from(qTypeCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([qt, count]) => ({
      key: qt,
      label: qt,
      tooltipLabel: qt,
      count: round1(count),
      pct: poolTotal > 0 ? round1((count / denom) * 100) : 0,
      barClassName: THEME_BAR_CLASS,
    }));

  return [
    {
      key: 'overall',
      kind: 'overall',
      title: 'Overall',
      badgeText: targetCount.toLocaleString(),
      distributions: {
        totalWeight: targetCount,
        rawCount: targetCount,
        topics,
        bloom,
        difficulty,
        questionTypes,
      },
    },
  ];
}

function ColumnDistributionChart({
  title,
  bars,
  compactLabels = false,
}: {
  title: string;
  bars: DistributionBar[];
  compactLabels?: boolean;
}): React.ReactElement {
  const maxPct = Math.max(...bars.map((b) => b.pct), 1);

  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-[var(--text-primary)]">{title}</div>
      {bars.length === 0 ? (
        <div className="text-[11px] text-[var(--text-secondary)]">No data</div>
      ) : (
        <div
          role="img"
          aria-label={`${title} column chart`}
          className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]/40 px-2 pt-2 pb-1.5"
        >
          <div className="flex items-end gap-1.5">
            {bars.map((bar) => {
              const heightPct = bar.pct > 0 ? Math.max(8, (bar.pct / maxPct) * 100) : 0;
              const tooltip = `${bar.tooltipLabel}: ${formatTooltipCount(bar.count)} (${round1(bar.pct)}%)`;

              return (
                <div
                  key={bar.key}
                  title={tooltip}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                >
                  <span
                    className={cn(
                      'tabular-nums leading-none text-[var(--text-secondary)]',
                      compactLabels ? 'text-[9px]' : 'text-[10px]',
                    )}
                  >
                    {bar.pct > 0 ? formatPct(bar.pct) : ''}
                  </span>
                  <div className="flex h-14 w-full items-end justify-center">
                    {bar.pct > 0 ? (
                      <div
                        className={cn(
                          'w-full rounded-t-xs transition-all',
                          bar.barClassName,
                        )}
                        style={{ height: `${heightPct}%` }}
                      />
                    ) : (
                      <div className="h-[2px] w-full rounded-full bg-slate-200 dark:bg-slate-700" />
                    )}
                  </div>
                  <span
                    title={bar.tooltipLabel}
                    className={cn(
                      'w-full truncate text-center font-medium leading-none text-[var(--text-primary)]',
                      compactLabels ? 'text-[9px]' : 'text-[10px]',
                    )}
                  >
                    {bar.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export interface QuizStructuresPanelProps {
  quizId: string | null;
  questions: QuestionRecord[];
  structure?: QuizStructure | null;
  manifest?: ManifestData | null;
  loading?: boolean;
  adaptivePrebuilt?: PreBuiltQuizSummary | null;
  adaptiveQuestionCount?: number;
}

export function QuizStructuresPanel({
  quizId,
  questions,
  structure,
  manifest,
  loading = false,
  adaptivePrebuilt = null,
  adaptiveQuestionCount,
}: QuizStructuresPanelProps): React.ReactElement {
  // Overall is expanded by default; Section/Group cards are collapsed by default.
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({ overall: true });

  useEffect(() => {
    setExpandedKeys({ overall: true });
  }, [quizId]);

  const showQuestionTypeChart = useMemo(() => {
    if (manifest) {
      const set = new Set<string>();
      for (const s of manifest.shards) {
        for (const qt of Object.keys(s.questionTypeHistogram ?? {})) {
          set.add(qt);
        }
      }
      if (set.size > 1) return true;
    }
    const quizTypes = new Set(
      questions.map((q) => (q.questionType || '').trim()).filter(Boolean),
    );
    return quizTypes.size > 1;
  }, [manifest, questions]);

  const isAdaptive = Boolean(adaptivePrebuilt?.adaptiveConfig);
  const hasPoolGroups = hasPoolBackedGroups(structure);

  const scopeItems = useMemo(
    () =>
      isAdaptive && adaptivePrebuilt
        ? buildAdaptiveStructureScopeItems(adaptivePrebuilt, manifest, adaptiveQuestionCount)
        : buildStructureScopeItems(questions, structure, manifest),
    [isAdaptive, adaptivePrebuilt, manifest, adaptiveQuestionCount, questions, structure],
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  if (!isAdaptive && loading && questions.length === 0 && !hasPoolGroups) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (!isAdaptive && questions.length === 0 && !hasPoolGroups) {
    return (
      <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
        No quiz questions yet. Add questions from the Question Bank to see structure distributions.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {scopeItems.map((item) => {
        const isExpanded = Boolean(expandedKeys[item.key]);
        const isGroup = item.kind === 'group';

        return (
          <div
            key={item.key}
            data-structure-card={item.key}
            className={cn(
              isGroup
                ? 'overflow-hidden rounded-lg border border-[var(--border-color)] border-l-[3px] border-l-indigo-500 dark:border-l-indigo-400 bg-[var(--bg-surface)] shadow-2xs'
                : 'rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]',
              item.indent && 'ml-3',
            )}
          >
            <div
              className={cn(
                'flex items-center justify-between gap-2 px-2.5 py-2',
                isGroup
                  ? isExpanded
                    ? 'bg-[var(--bg-surface)] border-b border-[var(--border-color)]'
                    : 'bg-[var(--bg-surface)]'
                  : isExpanded
                    ? 'rounded-t-lg'
                    : 'rounded-lg',
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-[var(--text-primary)]">
                  {isGroup && (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                      <Layers className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                  <span className="truncate">{item.title}</span>
                </div>
                {item.subtitle && (
                  <div className="truncate text-[10px] text-[var(--text-secondary)]">
                    {item.subtitle}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Badge
                  variant={isGroup ? 'accent' : 'default'}
                  className="text-[10px] px-1.5 py-0 tabular-nums"
                >
                  {item.badgeText}
                </Badge>
                <button
                  type="button"
                  aria-label={`Toggle ${item.title} distributions`}
                  aria-expanded={isExpanded}
                  onClick={() => toggleExpand(item.key)}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-300 bg-transparent text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] dark:border-slate-600 dark:bg-transparent cursor-pointer"
                >
                  {isExpanded ? (
                    <Minus className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Plus className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {isExpanded && (
              <div
                className={cn(
                  'border-t bg-[var(--bg-surface)] px-3 py-2.5 space-y-3',
                  isGroup
                    ? 'border-indigo-200/90 dark:border-indigo-800/70'
                    : 'border-[var(--border-color)] rounded-b-lg',
                )}
              >
                <ColumnDistributionChart
                  title="Top-Level Topics (%)"
                  bars={item.distributions.topics}
                  compactLabels={item.distributions.topics.length > 6}
                />
                <ColumnDistributionChart
                  title="Bloom's Taxonomy (%)"
                  bars={item.distributions.bloom}
                />
                <ColumnDistributionChart
                  title="Difficulty Level (%)"
                  bars={item.distributions.difficulty}
                  compactLabels
                />
                {showQuestionTypeChart && (
                  <ColumnDistributionChart
                    title="Question Type (%)"
                    bars={item.distributions.questionTypes}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

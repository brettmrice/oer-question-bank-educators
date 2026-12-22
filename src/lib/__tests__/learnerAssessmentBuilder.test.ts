import { describe, expect, it } from 'vitest';
import type { QuestionMasteryRecord } from '@/lib/db';
import {
  assembleCustomBuildQuestionIds,
  buildCustomizedAdaptivePrebuilt,
  computeCustomBuildDeliverySummary,
  distributeEvenGroupWeights,
  formatCompactLocalDateTime,
  rebalanceCustomGroupWeightsOnChange,
  rebalanceTopicWeights,
  resolveCustomBuildHistoryTitle,
  scaleCustomGroupWeightsOnAdd,
  scaleCustomGroupWeightsOnRemove,
  type CustomBuildGroup,
} from '@/lib/learnerAssessmentBuilder';
import type { AdaptiveDisciplineWeight, PreBuiltQuizSummary } from '@/types/question';

const MLS_WEIGHTS: AdaptiveDisciplineWeight[] = [
  { disciplineCode: 'BB', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'CH', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'HE', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'MI', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'IM', targetPct: 8, minPct: 5, maxPct: 10 },
  { disciplineCode: 'LO', targetPct: 8, minPct: 5, maxPct: 10 },
  { disciplineCode: 'BF', targetPct: 4, minPct: 3, maxPct: 5 },
  { disciplineCode: 'UA', targetPct: 4, minPct: 2, maxPct: 5 },
];

function makePrebuilt(quotaDimension: 'discipline' | 'topic'): PreBuiltQuizSummary {
  const isTopic = quotaDimension === 'topic';
  const weights: AdaptiveDisciplineWeight[] = isTopic
    ? [
        { disciplineCode: 'BB_01', label: 'Blood Products', targetPct: 20, minPct: 15, maxPct: 25 },
        { disciplineCode: 'BB_02', label: 'Blood Group Systems', targetPct: 30, minPct: 25, maxPct: 35 },
        { disciplineCode: 'BB_03', label: 'Serology', targetPct: 50, minPct: 45, maxPct: 55 },
      ]
    : MLS_WEIGHTS;

  return {
    id: isTopic ? 'ascp_bb_adaptive_cat' : 'ascp_mls_adaptive_cat',
    subsetKey: isTopic ? 'ASCP-BB-CAT' : 'ASCP-MLS-CAT',
    section: isTopic ? 'Scientist' : 'Generalist',
    kind: 'adaptive',
    title: isTopic ? 'BB | Scientist in Blood Banking' : 'MLS | Medical Laboratory Scientist',
    description: 'test',
    author: 'test',
    institution: 'test',
    license: 'CC0-1.0',
    tags: [],
    questionIds: [],
    questionCount: 100,
    disciplineCounts: isTopic
      ? { BB_01: 40, BB_02: 60, BB_03: 100 }
      : { BB: 100, CH: 100, HE: 100, MI: 100, IM: 50, LO: 50, BF: 25, UA: 25 },
    bloomCounts: {},
    avgDifficulty: 3.5,
    estimatedMinutes: 150,
    adaptiveConfig: {
      engine: 'rasch-1pl-eap',
      shortLabel: isTopic ? 'ASCP BB' : 'ASCP MLS',
      guidelineCode: isTopic ? 'BB' : 'MLS',
      quotaDimension,
      cutDifficulty: 3.5,
      passingScore: 400,
      scaleSlope: 100,
      allowedDisciplines: isTopic ? ['BB'] : MLS_WEIGHTS.map((w) => w.disciplineCode),
      firstHalfDisciplines: isTopic ? undefined : ['BB', 'CH', 'HE', 'MI'],
      disciplineWeights: weights,
      presets: [],
      defaultPresetId: 'full',
      defaultMode: 'exam',
      topKRandomization: 8,
      poolQuestionCount: isTopic ? 200 : 550,
      shardCount: 10,
    },
  };
}

describe('rebalanceTopicWeights', () => {
  it('preserves original weights when all topics are selected', () => {
    const all = new Set(MLS_WEIGHTS.map((w) => w.disciplineCode));
    const result = rebalanceTopicWeights(MLS_WEIGHTS, all);
    expect(result).toEqual(MLS_WEIGHTS);
  });

  it('gives 100% with 100/100 bounds when a single topic is selected', () => {
    const result = rebalanceTopicWeights(MLS_WEIGHTS, new Set(['BB']));
    expect(result).toEqual([{ disciplineCode: 'BB', targetPct: 100, minPct: 100, maxPct: 100 }]);
  });

  it('proportionally rebalances subset to sum to exactly 100', () => {
    const result = rebalanceTopicWeights(MLS_WEIGHTS, new Set(['BB', 'CH', 'IM']));
    const sum = result.reduce((acc, w) => acc + w.targetPct, 0);
    expect(sum).toBe(100);
    expect(result.map((w) => w.disciplineCode)).toEqual(['BB', 'CH', 'IM']);
    // BB and CH (19 each) should be equal and larger than IM (8)
    expect(result[0].targetPct).toBe(result[1].targetPct);
    expect(result[0].targetPct).toBeGreaterThan(result[2].targetPct);
    for (const w of result) {
      expect(w.minPct).toBe(Math.max(0, w.targetPct - 3));
      expect(w.maxPct).toBe(Math.min(100, w.targetPct + 3));
    }
  });
});

describe('buildCustomizedAdaptivePrebuilt', () => {
  it('returns base reference when all weights are selected', () => {
    const base = makePrebuilt('discipline');
    const all = new Set(MLS_WEIGHTS.map((w) => w.disciplineCode));
    expect(buildCustomizedAdaptivePrebuilt(base, all)).toBe(base);
  });

  it('updates allowedDisciplines and firstHalfDisciplines for discipline-dimension cert', () => {
    const base = makePrebuilt('discipline');
    const custom = buildCustomizedAdaptivePrebuilt(base, new Set(['BB', 'IM']));
    expect(custom.adaptiveConfig?.allowedDisciplines).toEqual(['BB', 'IM']);
    expect(custom.adaptiveConfig?.firstHalfDisciplines).toEqual(['BB']);
    expect(custom.adaptiveConfig?.poolQuestionCount).toBe(150);
    expect(
      custom.adaptiveConfig?.disciplineWeights.reduce((s, w) => s + w.targetPct, 0),
    ).toBe(100);
  });

  it('keeps parent allowedDisciplines for topic-dimension cert', () => {
    const base = makePrebuilt('topic');
    const custom = buildCustomizedAdaptivePrebuilt(base, new Set(['BB_01', 'BB_02']));
    expect(custom.adaptiveConfig?.allowedDisciplines).toEqual(['BB']);
    expect(custom.adaptiveConfig?.disciplineWeights.map((w) => w.disciplineCode)).toEqual([
      'BB_01',
      'BB_02',
    ]);
    expect(custom.adaptiveConfig?.poolQuestionCount).toBe(100);
    expect(
      custom.adaptiveConfig?.disciplineWeights.reduce((s, w) => s + w.targetPct, 0),
    ).toBe(100);
  });
});

describe('Custom Build group summary and assembly', () => {
  const groupA: CustomBuildGroup = {
    id: 'g1',
    title: 'Anemia',
    query: 'anemia',
    matchedIds: ['q1', 'q2', 'q3'],
    deliveryMode: 'all',
    pickCount: 2,
    disciplineBreakdown: [],
    topicBreakdown: [],
    matchSource: 'lexical',
  };

  const groupB: CustomBuildGroup = {
    id: 'g2',
    title: 'Hemolysis',
    query: 'hemolysis',
    matchedIds: ['q2', 'q3', 'q4', 'q5'],
    deliveryMode: 'all',
    pickCount: 2,
    disciplineBreakdown: [],
    topicBreakdown: [],
    matchSource: 'lexical',
  };

  it('computes overlap and unique counts accurately', () => {
    const summary = computeCustomBuildDeliverySummary([groupA, groupB]);
    expect(summary.uniquePoolTotal).toBe(5);
    expect(summary.overlapCount).toBe(2);
    expect(summary.requestedTotal).toBe(7);
    expect(summary.estimatedDeliverable).toBe(5);
  });

  it('deduplicates across groups and preserves group order when shuffleAll is false', () => {
    const ids = assembleCustomBuildQuestionIds([groupA, groupB], { shuffleAll: false });
    expect(ids).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
  });

  it('respects pickCount per group without duplicates', () => {
    const pickedA: CustomBuildGroup = { ...groupA, deliveryMode: 'count', pickCount: 2 };
    const pickedB: CustomBuildGroup = { ...groupB, deliveryMode: 'count', pickCount: 1 };
    const ids = assembleCustomBuildQuestionIds([pickedA, pickedB], {
      shuffleAll: false,
      rng: () => 0.1,
    });
    expect(ids.length).toBe(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('shuffles combined result when shuffleAll is true', () => {
    const ids = assembleCustomBuildQuestionIds([groupA, groupB], {
      shuffleAll: true,
      rng: () => 0.42,
    });
    expect(ids.length).toBe(5);
    expect(new Set(ids)).toEqual(new Set(['q1', 'q2', 'q3', 'q4', 'q5']));
  });

  it('distributes targetCount evenly across groups with spillover and deduplication', () => {
    const small: CustomBuildGroup = { ...groupA, matchedIds: ['q1'] };
    const large: CustomBuildGroup = {
      ...groupB,
      matchedIds: ['q1', 'q2', 'q3', 'q4', 'q5'],
    };
    const ids = assembleCustomBuildQuestionIds([small, large], {
      shuffleAll: false,
      targetCount: 4,
    });
    expect(ids).toEqual(['q1', 'q2', 'q3', 'q4']);
  });

  it('prioritizes unseen, then missed past review delay, then oldest seen when masteryMap is provided', () => {
    const nowMs = Date.parse('2026-12-21T12:00:00Z');
    const makeMastery = (
      questionId: string,
      overrides: Partial<QuestionMasteryRecord>,
    ): QuestionMasteryRecord => ({
      questionId,
      disciplineCode: 'HE',
      topicCode: 'HE_01',
      timesSeen: 1,
      timesCorrect: 0,
      consecutiveCorrect: 0,
      lastSeenAt: '2026-12-20T00:00:00Z',
      lastMissedAt: '2026-12-20T00:00:00Z',
      nextReviewAt: '2026-12-21T00:00:00Z',
      bookmarked: false,
      ...overrides,
    });

    const masteryMap = new Map<string, QuestionMasteryRecord>([
      // Seen & recently correct (newest)
      [
        'q_recent_ok',
        makeMastery('q_recent_ok', {
          timesCorrect: 1,
          consecutiveCorrect: 1,
          lastSeenAt: '2026-12-21T10:00:00Z',
          nextReviewAt: '2026-12-22T10:00:00Z',
        }),
      ],
      // Missed, still within 1-day cooldown (falls into otherSeen, oldest of the two)
      [
        'q_missed_cooldown',
        makeMastery('q_missed_cooldown', {
          timesCorrect: 0,
          consecutiveCorrect: 0,
          lastSeenAt: '2026-12-21T08:00:00Z',
          nextReviewAt: '2026-12-22T08:00:00Z',
        }),
      ],
      // Missed & past review delay
      [
        'q_missed_due',
        makeMastery('q_missed_due', {
          timesCorrect: 0,
          consecutiveCorrect: 0,
          lastSeenAt: '2026-12-19T00:00:00Z',
          nextReviewAt: '2026-12-20T00:00:00Z',
        }),
      ],
    ]);

    const pool: CustomBuildGroup = {
      ...groupA,
      matchedIds: ['q_recent_ok', 'q_missed_cooldown', 'q_missed_due', 'q_unseen'],
    };

    const allOrdered = assembleCustomBuildQuestionIds([pool], {
      shuffleAll: false,
      targetCount: 4,
      masteryMap,
      nowMs,
      rng: () => 0.5,
    });
    expect(allOrdered).toEqual(['q_unseen', 'q_missed_due', 'q_missed_cooldown', 'q_recent_ok']);

    const topTwo = assembleCustomBuildQuestionIds([pool], {
      shuffleAll: false,
      targetCount: 2,
      masteryMap,
      nowMs,
      rng: () => 0.5,
    });
    expect(topTwo).toEqual(['q_unseen', 'q_missed_due']);
  });
});

describe('resolveCustomBuildHistoryTitle', () => {
  it('returns trimmed title unchanged when not present in history', () => {
    expect(
      resolveCustomBuildHistoryTitle('  Hematology Review  ', ['Blood Bank Drill', 'MLS Mock']),
    ).toBe('Hematology Review');
  });

  it('appends compact local date/time when title matches history case-insensitively', () => {
    const fixed = new Date(2026, 11, 21, 9, 5);
    expect(formatCompactLocalDateTime(fixed)).toBe('2026-12-21 09:05');
    expect(
      resolveCustomBuildHistoryTitle('Hematology Review', ['  hematology review  '], fixed),
    ).toBe('Hematology Review - 2026-12-21 09:05');
  });

  it('defaults blank title to Custom Build and suffixes if Custom Build already exists', () => {
    const fixed = new Date(2026, 11, 21, 14, 30);
    expect(resolveCustomBuildHistoryTitle('   ', [])).toBe('Custom Build');
    expect(resolveCustomBuildHistoryTitle('   ', ['custom build'], fixed)).toBe(
      'Custom Build - 2026-12-21 14:30',
    );
  });
});

describe('Custom Build group weighting', () => {
  it('distributes 100% evenly across groups', () => {
    expect(distributeEvenGroupWeights(0)).toEqual([]);
    expect(distributeEvenGroupWeights(1)).toEqual([100]);
    expect(distributeEvenGroupWeights(2)).toEqual([50, 50]);
    expect(distributeEvenGroupWeights(3)).toEqual([34, 33, 33]);
    expect(distributeEvenGroupWeights(4)).toEqual([25, 25, 25, 25]);
  });

  it('scales existing weights proportionally when adding a group', () => {
    expect(scaleCustomGroupWeightsOnAdd([])).toEqual([100]);
    expect(scaleCustomGroupWeightsOnAdd([100])).toEqual([50, 50]);
    const afterThree = scaleCustomGroupWeightsOnAdd([70, 30]);
    expect(afterThree).toHaveLength(3);
    expect(afterThree.reduce((s, w) => s + w, 0)).toBe(100);
    // New group gets ~1/3 (33), existing 70/30 keeps its relative proportion
    expect(afterThree[2]).toBe(33);
    expect(afterThree[0]).toBeGreaterThan(afterThree[1]);
  });

  it('scales remaining weights proportionally when removing a group', () => {
    expect(scaleCustomGroupWeightsOnRemove([100], 0)).toEqual([]);
    expect(scaleCustomGroupWeightsOnRemove([60, 40], 1)).toEqual([100]);
    const afterRemove = scaleCustomGroupWeightsOnRemove([60, 30, 10], 2);
    expect(afterRemove).toHaveLength(2);
    expect(afterRemove.reduce((s, w) => s + w, 0)).toBe(100);
    expect(afterRemove[0]).toBeGreaterThan(afterRemove[1]);
  });

  it('rebalances other groups proportionally when one group weight changes', () => {
    expect(rebalanceCustomGroupWeightsOnChange([100], 0, 40)).toEqual([100]);
    expect(rebalanceCustomGroupWeightsOnChange([50, 50], 0, 80)).toEqual([80, 20]);
    const three = rebalanceCustomGroupWeightsOnChange([50, 30, 20], 0, 50);
    expect(three).toEqual([50, 30, 20]);
    const clamped = rebalanceCustomGroupWeightsOnChange([50, 30, 20], 0, 120);
    expect(clamped).toEqual([98, 1, 1]);
  });

  it('assembles targetCount proportionally by weightPct with deduplication and spillover', () => {
    const groupA: CustomBuildGroup = {
      id: 'ga',
      title: 'A',
      query: 'a',
      matchedIds: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'],
      deliveryMode: 'all',
      pickCount: 8,
      weightPct: 75,
      disciplineBreakdown: [],
      topicBreakdown: [],
      matchSource: 'lexical',
    };
    const groupB: CustomBuildGroup = {
      id: 'gb',
      title: 'B',
      query: 'b',
      matchedIds: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'],
      deliveryMode: 'all',
      pickCount: 8,
      weightPct: 25,
      disciplineBreakdown: [],
      topicBreakdown: [],
      matchSource: 'lexical',
    };

    const picked = assembleCustomBuildQuestionIds([groupA, groupB], {
      shuffleAll: false,
      targetCount: 8,
    });
    expect(picked).toHaveLength(8);
    expect(picked.filter((id) => id.startsWith('a'))).toHaveLength(6);
    expect(picked.filter((id) => id.startsWith('b'))).toHaveLength(2);

    // Spillover when weighted group pool is smaller than its quota
    const smallA: CustomBuildGroup = {
      ...groupA,
      matchedIds: ['a1', 'shared'],
    };
    const bigB: CustomBuildGroup = {
      ...groupB,
      matchedIds: ['shared', 'b1', 'b2', 'b3', 'b4', 'b5'],
    };
    const spilled = assembleCustomBuildQuestionIds([smallA, bigB], {
      shuffleAll: false,
      targetCount: 5,
    });
    expect(spilled).toHaveLength(5);
    expect(new Set(spilled).size).toBe(5);
  });
});

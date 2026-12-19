import { describe, expect, it, vi } from 'vitest';
import {
  ASCP_MLS_SNAPSHOT_PROFILE,
  buildStandardPresets,
} from '@/lib/adaptiveCatalog';
import type { AdaptivePoolItem } from '@/lib/adaptiveEngine';
import * as duckdb from '@/lib/duckdb';
import {
  buildStructureFromAdaptivePrebuilt,
  materializeQuizStructureForDelivery,
  samplePoolGroupQuestionIds,
} from '@/lib/poolGroupSampler';
import {
  computeQuizNumbering,
  convertPoolGroupToFixedInStructure,
  getQuizDeliveredAndPoolCounts,
  hasPoolBackedGroups,
  isPoolBackedGroup,
  normalizeQuizStructure,
  resolveGroupPoolSize,
} from '@/lib/quizStructure';
import type {
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

const mockManifest = {
  version: '1.0',
  generatedAt: '2026-01-01T00:00:00Z',
  totalQuestions: 81365,
  disciplines: {
    BB: { disciplineCode: 'BB', disciplineName: 'Blood Banking' },
    CH: { disciplineCode: 'CH', disciplineName: 'Chemistry' },
    MI: { disciplineCode: 'MI', disciplineName: 'Microbiology' },
  },
  shards: [
    {
      shardId: 'BB_01',
      disciplineCode: 'BB',
      topicCode: 'BB_01',
      topicName: 'Blood Products',
      questionCount: 14669,
      parquet: { path: 'bb_01.parquet', bytes: 1000, sha256: 'abc' },
    },
    {
      shardId: 'CH_01',
      disciplineCode: 'CH',
      topicCode: 'CH_01',
      topicName: 'General Chemistry',
      questionCount: 13359,
      parquet: { path: 'ch_01.parquet', bytes: 1000, sha256: 'def' },
    },
    {
      shardId: 'MI_01',
      disciplineCode: 'MI',
      topicCode: 'MI_01',
      topicName: 'Preanalytic',
      questionCount: 5000,
      guidelineHistogram: { M: 4000 },
      parquet: { path: 'mi_01.parquet', bytes: 1000, sha256: 'g1' },
    },
    {
      shardId: 'MI_03',
      disciplineCode: 'MI',
      topicCode: 'MI_03',
      topicName: 'Mycobacteriology',
      questionCount: 3000,
      guidelineHistogram: { M: 2500 },
      parquet: { path: 'mi_03.parquet', bytes: 1000, sha256: 'g2' },
    },
    {
      shardId: 'MI_04',
      disciplineCode: 'MI',
      topicCode: 'MI_04',
      topicName: 'Virology',
      questionCount: 2000,
      guidelineHistogram: { M: 1500 },
      parquet: { path: 'mi_04.parquet', bytes: 1000, sha256: 'g3' },
    },
  ],
} as unknown as ManifestData;

const mlsPrebuilt: PreBuiltQuizSummary = {
  id: 'ascp_mls_adaptive_cat',
  section: 'Generalist',
  kind: 'adaptive',
  title: 'Medical Laboratory Scientist (MLS)',
  description: 'Adaptive MLS',
  author: 'MLS OER',
  license: 'CC0-1.0',
  tags: ['Pre-Built', 'Adaptive'],
  questionIds: [],
  questionCount: 100,
  disciplineCounts: { BB: 14669, CH: 13359 },
  bloomCounts: {},
  avgDifficulty: 4,
  estimatedMinutes: 150,
  adaptiveConfig: {
    engine: 'rasch-1pl-eap',
    shortLabel: 'ASCP MLS',
    guidelineCode: 'MLS',
    quotaDimension: 'discipline',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['BB', 'CH'],
    disciplineWeights: [
      { disciplineCode: 'BB', targetPct: 50, minPct: 45, maxPct: 55 },
      { disciplineCode: 'CH', targetPct: 50, minPct: 45, maxPct: 55 },
    ],
    presets: buildStandardPresets('ASCP MLS'),
    defaultPresetId: 'full',
    defaultMode: 'exam',
    topKRandomization: 8,
    poolQuestionCount: 28028,
    shardCount: 2,
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
};

const microPrebuilt: PreBuiltQuizSummary = {
  id: 'ascp_m_adaptive_cat',
  section: 'Scientist',
  kind: 'adaptive',
  title: 'Scientist in Microbiology (M)',
  description: 'Adaptive M',
  author: 'MLS OER',
  license: 'CC0-1.0',
  tags: ['Pre-Built', 'Adaptive'],
  questionIds: [],
  questionCount: 100,
  disciplineCounts: { MI_01: 4000, MI_OTHER: 4000 },
  bloomCounts: {},
  avgDifficulty: 4,
  estimatedMinutes: 150,
  adaptiveConfig: {
    engine: 'rasch-1pl-eap',
    shortLabel: 'ASCP M',
    guidelineCode: 'M',
    quotaDimension: 'topic',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['MI'],
    disciplineWeights: [
      {
        disciplineCode: 'MI_01',
        label: 'Preanalytic Procedures',
        romanNumeral: 'I',
        targetPct: 50,
        minPct: 45,
        maxPct: 55,
      },
      {
        disciplineCode: 'MI_OTHER',
        label: 'Mycobacteriology & Virology',
        romanNumeral: 'III',
        topicCodes: ['MI_03', 'MI_04'],
        targetPct: 50,
        minPct: 45,
        maxPct: 55,
      },
    ],
    presets: buildStandardPresets('ASCP M'),
    defaultPresetId: 'full',
    defaultMode: 'exam',
    topKRandomization: 8,
    poolQuestionCount: 8000,
    shardCount: 3,
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
};

describe('poolGroupSampler & pool-backed QuizGroupNode', () => {
  it('builds discipline-based pool groups for Generalist prebuilts and computes numbering', () => {
    const built = buildStructureFromAdaptivePrebuilt(mlsPrebuilt, mockManifest, 'full');
    expect(built.targetCount).toBe(100);
    expect(built.structure.items).toHaveLength(2);
    expect(hasPoolBackedGroups(built.structure)).toBe(true);

    const g1 = built.structure.items[0];
    const g2 = built.structure.items[1];
    expect(g1.type).toBe('group');
    expect(g2.type).toBe('group');
    if (g1.type === 'group' && g2.type === 'group') {
      expect(isPoolBackedGroup(g1)).toBe(true);
      expect(g1.title).toBe('Blood Banking');
      expect(g1.pickCount).toBe(50);
      expect(g1.poolQuery?.disciplineCode).toBe('BB');
      expect(g1.poolQuery?.topicCodes).toBeUndefined();
      expect(resolveGroupPoolSize(g1, mockManifest)).toBe(14669);

      expect(g2.title).toBe('Chemistry');
      expect(g2.pickCount).toBe(50);
      expect(resolveGroupPoolSize(g2, mockManifest)).toBe(13359);
    }

    const numbering = computeQuizNumbering(built.structure, mockManifest);
    expect(numbering.deliveredCount).toBe(100);
    expect(numbering.poolCount).toBe(28028);
    if (g1.type === 'group' && g2.type === 'group') {
      expect(numbering.byGroupId[g1.id].slotLabel).toBe('1–50');
      expect(numbering.byGroupId[g2.id].slotLabel).toBe('51–100');
    }

    const counts = getQuizDeliveredAndPoolCounts(
      { questionIds: [], structure: built.structure },
      mockManifest,
    );
    expect(counts.deliveredCount).toBe(100);
    expect(counts.poolCount).toBe(28028);
  });

  it('builds topic-based pool groups with real shard disciplineCode and multi-topicCodes', () => {
    const built = buildStructureFromAdaptivePrebuilt(microPrebuilt, mockManifest, 'half');
    expect(built.targetCount).toBe(50);
    expect(built.structure.items).toHaveLength(2);

    const g1 = built.structure.items[0];
    const g2 = built.structure.items[1];
    if (g1.type === 'group' && g2.type === 'group') {
      expect(g1.title).toBe('I | Preanalytic Procedures');
      expect(g1.pickCount).toBe(25);
      expect(g1.poolQuery?.disciplineCode).toBe('MI');
      expect(g1.poolQuery?.topicCodes).toEqual(['MI_01']);
      expect(g1.poolQuery?.guidelineCode).toBe('M');
      expect(resolveGroupPoolSize(g1, mockManifest)).toBe(4000);

      expect(g2.title).toBe('III | Mycobacteriology & Virology');
      expect(g2.pickCount).toBe(25);
      expect(g2.poolQuery?.disciplineCode).toBe('MI');
      expect(g2.poolQuery?.topicCodes).toEqual(['MI_03', 'MI_04']);
      expect(resolveGroupPoolSize(g2, mockManifest)).toBe(4000);
    }
  });

  it('converts a pool-backed group to a fixed explicit group and strips poolQuery', () => {
    const built = buildStructureFromAdaptivePrebuilt(mlsPrebuilt, mockManifest, 'quick');
    const firstGroup = built.structure.items[0];
    expect(firstGroup.type).toBe('group');
    if (firstGroup.type !== 'group') return;

    const converted = convertPoolGroupToFixedInStructure(
      built.structure,
      firstGroup.id,
      ['q_bb_1', 'q_bb_2', 'q_bb_1'],
    );
    const normalized = normalizeQuizStructure([], converted);
    const updatedFirst = normalized.items[0];
    expect(updatedFirst.type).toBe('group');
    if (updatedFirst.type === 'group') {
      expect(isPoolBackedGroup(updatedFirst)).toBe(false);
      expect(updatedFirst.poolQuery).toBeUndefined();
      expect(updatedFirst.questionIds).toEqual(['q_bb_1', 'q_bb_2']);
    }
    expect(hasPoolBackedGroups(normalized)).toBe(true);
  });

  it('samples pool-backed groups respecting topicCodes, excludeIds, and lms_pool multiplier', async () => {
    const mockPool: AdaptivePoolItem[] = [
      { id: 'mi1_a', disciplineCode: 'MI', topicCode: 'MI_01', ascpSubtopic: 'S1', bloomLevel: 'AP', difficulty: 4, similarIds: [] },
      { id: 'mi1_b', disciplineCode: 'MI', topicCode: 'MI_01', ascpSubtopic: 'S2', bloomLevel: 'UN', difficulty: 3, similarIds: [] },
      { id: 'mi3_a', disciplineCode: 'MI', topicCode: 'MI_03', ascpSubtopic: 'S3', bloomLevel: 'AP', difficulty: 4, similarIds: [] },
      { id: 'mi3_b', disciplineCode: 'MI', topicCode: 'MI_03', ascpSubtopic: 'S4', bloomLevel: 'AN', difficulty: 5, similarIds: [] },
      { id: 'mi4_a', disciplineCode: 'MI', topicCode: 'MI_04', ascpSubtopic: 'S5', bloomLevel: 'RE', difficulty: 3, similarIds: [] },
    ];

    const querySpy = vi.spyOn(duckdb, 'queryAdaptivePoolIndex').mockResolvedValue({
      items: mockPool,
      shardsByTopic: new Map(),
    });
    const fetchSpy = vi.spyOn(duckdb, 'fetchQuestionsByIds').mockImplementation(async (_m, ids) =>
      ids.map(
        (id) =>
          ({
            id,
            displayId: id,
            disciplineCode: 'MI',
            disciplineName: 'Microbiology',
            topicCode: 'MI_01',
            topicName: 'Preanalytic',
            taxonomicCode: 'MI_01',
            ascpSubtopic: 'S1',
            leafTopic: 'L1',
            ascpPath: 'MI',
            guidelines: ['M'],
            subsetTags: [],
            bloomLevel: 'AP',
            difficulty: 4,
            difficultyRationale: '',
            questionType: 'MCQ',
            objective: '',
            questionText: `Question ${id}`,
            options: [
              { letter: 'A', text: 'Opt A', isCorrect: true, rationale: 'Right' },
              { letter: 'B', text: 'Opt B', isCorrect: false, rationale: 'Wrong' },
            ],
            hint: '',
            similarIds: [],
            sourceFiles: [],
          }) as unknown as QuestionRecord,
      ),
    );

    const structure = {
      items: [
        {
          type: 'group' as const,
          id: 'grp_mi_other',
          title: 'III | Mycobacteriology & Virology',
          pickCount: 1,
          points: 1,
          questionIds: [],
          poolQuery: {
            disciplineCode: 'MI',
            topicCodes: ['MI_03', 'MI_04'],
            guidelineCode: 'M',
            cachedPoolCount: 3,
          },
        },
      ],
    };

    const sampled = await samplePoolGroupQuestionIds(
      mockManifest,
      structure.items[0],
      2,
      new Set(['mi3_a']),
    );
    expect(sampled).toHaveLength(2);
    expect(sampled).not.toContain('mi3_a');
    expect(sampled.every((id) => id === 'mi3_b' || id === 'mi4_a')).toBe(true);

    const materialized = await materializeQuizStructureForDelivery(
      mockManifest,
      { questionIds: [], structure },
      [],
      { mode: 'lms_pool', lmsPoolMultiplier: 3 },
    );
    expect(hasPoolBackedGroups(materialized.structure)).toBe(false);
    expect(materialized.questions).toHaveLength(3);
    const matGroup = materialized.structure.items[0];
    expect(matGroup.type).toBe('group');
    if (matGroup.type === 'group') {
      expect(matGroup.questionIds).toHaveLength(3);
      expect(matGroup.questionIds.every((id) => id.startsWith('mi3_') || id.startsWith('mi4_'))).toBe(true);
    }

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const passedCandidateShards = fetchSpy.mock.calls[0]?.[2];
    expect(passedCandidateShards).toBeDefined();
    expect(passedCandidateShards?.map((s) => s.shardId)).toEqual(['MI_03', 'MI_04']);

    querySpy.mockRestore();
    fetchSpy.mockRestore();
  });
});

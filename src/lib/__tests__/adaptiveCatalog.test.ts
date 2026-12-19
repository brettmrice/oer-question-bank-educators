import { describe, expect, it } from 'vitest';
import {
  buildAdaptiveBucketMap,
  buildBuiltinAdaptivePrebuilts,
  formatAdaptiveBucketLabel,
} from '@/lib/adaptiveCatalog';
import { allocateDisciplineQuotas } from '@/lib/adaptiveEngine';
import type { ManifestData, ShardManifest } from '@/types/question';

function makeShard(
  shardId: string,
  disciplineCode: string,
  guidelines: Record<string, number>,
): ShardManifest {
  const total = Object.values(guidelines).reduce((a, b) => Math.max(a, b), 0) || 100;
  const guidelineStats: ShardManifest['guidelineStats'] = {};
  for (const [g, count] of Object.entries(guidelines)) {
    guidelineStats[g] = {
      questionCount: count,
      bloomHistogram: { RE: Math.floor(count / 4), UN: Math.floor(count / 4), AP: Math.floor(count / 4), AN: count - 3 * Math.floor(count / 4) },
      difficultyHistogram: { '3': Math.floor(count / 2), '4': count - Math.floor(count / 2) },
    };
  }
  return {
    shardId,
    topicCode: shardId,
    topicName: shardId,
    disciplineCode,
    disciplineName: disciplineCode,
    questionCount: total,
    parquet: { path: `topics/${shardId}.parquet`, bytes: 1000, sha256: 'abc' },
    vectors: { path: `vectors/${shardId}.vec.bin`, bytes: 1000, sha256: 'def' },
    ids: { path: `vectors/${shardId}.ids.json`, bytes: 100, sha256: 'ghi' },
    bloomHistogram: { RE: 25, UN: 25, AP: 25, AN: 25 },
    difficultyHistogram: { '3': 50, '4': 50 },
    questionTypeHistogram: { MC: total },
    guidelineHistogram: guidelines,
    guidelineStats,
    topKeywords: ['test'],
  };
}

const FULL_MOCK_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-12-09T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 5000,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'Xenova/bge-small-en-v1.5',
  sourceEmbeddingModel: 'BAAI/bge-small-en-v1.5',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'vectors/topic_centroids.bin', bytes: 100, sha256: 'x', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 2, sha256: 'y', count: 0 },
  disciplines: {},
  guidelines: ['MLS', 'MLT', 'BB', 'SBB', 'C', 'SC', 'CG', 'H', 'SH', 'M', 'SM', 'MB', 'SMB', 'SCYM', 'QLS'],
  shards: [
    makeShard('BB_01', 'BB', { MLT: 100, MLS: 100, BB: 100, SBB: 100 }),
    makeShard('BB_02', 'BB', { MLT: 90, MLS: 100, BB: 100, SBB: 100 }),
    makeShard('BB_03', 'BB', { MLT: 100, MLS: 100, BB: 100, SBB: 100 }),
    makeShard('BB_04', 'BB', { MLT: 90, MLS: 100, BB: 100, SBB: 100 }),
    makeShard('BB_05', 'BB', { MLT: 100, MLS: 100, BB: 100, SBB: 100 }),
    makeShard('BB_06', 'BB', { BB: 80, SBB: 120 }),
    makeShard('CH_01', 'CH', { MLT: 100, MLS: 100, C: 100, SC: 100 }),
    makeShard('CH_02', 'CH', { MLT: 100, MLS: 100, C: 100, SC: 100 }),
    makeShard('CH_03', 'CH', { MLT: 100, MLS: 100, C: 100, SC: 100 }),
    makeShard('CH_04', 'CH', { MLT: 100, MLS: 100, C: 100, SC: 100 }),
    makeShard('CH_05', 'CH', { C: 80, SC: 120 }),
    makeShard('HE_01', 'HE', { MLT: 100, MLS: 100, H: 100, SH: 100 }),
    makeShard('HE_02', 'HE', { MLT: 100, MLS: 100, H: 100, SH: 100 }),
    makeShard('HE_03', 'HE', { MLT: 90, MLS: 100, H: 100, SH: 100 }),
    makeShard('HE_04', 'HE', { MLT: 80, MLS: 100, H: 100, SH: 100 }),
    makeShard('HE_05', 'HE', { H: 80, SH: 120 }),
    makeShard('IM_01', 'IM', { MLT: 80, MLS: 100 }),
    makeShard('LO_01', 'LO', { MLT: 80, MLS: 100 }),
    makeShard('BF_02', 'BF', { MLT: 100, MLS: 100 }),
    makeShard('UA_01', 'UA', { MLT: 100, MLS: 100 }),
    makeShard('MI_01', 'MI', { MLT: 100, MLS: 100, M: 100, SM: 100 }),
    makeShard('MI_02', 'MI', { MLT: 100, MLS: 100, M: 100, SM: 100 }),
    makeShard('MI_03', 'MI', { MLT: 50, MLS: 70, M: 70, SM: 100 }),
    makeShard('MI_04', 'MI', { MLT: 80, MLS: 80, M: 80, SM: 100 }),
    makeShard('MI_05', 'MI', { MLT: 80, MLS: 80, M: 80, SM: 100 }),
    makeShard('MI_06', 'MI', { MLT: 80, MLS: 80, M: 80, SM: 100 }),
    makeShard('MI_07', 'MI', { MLT: 60, MLS: 80, M: 80, SM: 100 }),
    makeShard('MI_08', 'MI', { M: 80, SM: 120 }),
    makeShard('MB_01', 'MB', { MB: 100, SMB: 100 }),
    makeShard('MB_02', 'MB', { MB: 100, SMB: 100 }),
    makeShard('MB_03', 'MB', { MB: 100, SMB: 100 }),
    makeShard('MB_04', 'MB', { MB: 70, SMB: 100 }),
    makeShard('CG_01', 'CG', { CG: 100 }),
    makeShard('CG_02', 'CG', { CG: 100 }),
    makeShard('CG_03', 'CG', { CG: 100 }),
    makeShard('CG_04', 'CG', { CG: 100 }),
    makeShard('CYM_01', 'CYM', { SCYM: 100 }),
    makeShard('CYM_02', 'CYM', { SCYM: 100 }),
    makeShard('CYM_03', 'CYM', { SCYM: 100 }),
    makeShard('CYM_04', 'CYM', { SCYM: 100 }),
    makeShard('CYM_05', 'CYM', { SCYM: 100 }),
    makeShard('QLS_01', 'QLS', { QLS: 100 }),
    makeShard('QLS_02', 'QLS', { QLS: 100 }),
    makeShard('QLS_03', 'QLS', { QLS: 100 }),
    makeShard('QLS_04', 'QLS', { QLS: 100 }),
    makeShard('QLS_05', 'QLS', { QLS: 100 }),
  ],
  subsetTags: [],
  parseSummary: {},
};

describe('adaptiveCatalog', () => {
  it('builds 15 adaptive pre-builts across Generalist, Scientist, Specialist, and Qualification', () => {
    const prebuilts = buildBuiltinAdaptivePrebuilts(FULL_MOCK_MANIFEST);
    expect(prebuilts).toHaveLength(15);

    const bySection = prebuilts.reduce<Record<string, string[]>>((acc, p) => {
      const sec = p.section ?? 'Other';
      acc[sec] = [...(acc[sec] ?? []), p.adaptiveConfig?.guidelineCode ?? ''];
      return acc;
    }, {});

    expect(bySection.Generalist).toEqual(['MLS', 'MLT']);
    expect(bySection.Scientist).toEqual(['BB', 'C', 'CG', 'H', 'M', 'MB']);
    expect(bySection.Specialist).toEqual(['SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB']);
    expect(bySection.Qualification).toEqual(['QLS']);

    const mb = prebuilts.find((p) => p.id === 'ascp_mb_adaptive_cat');
    expect(mb?.title).toBe('MB | Scientist in Molecular Biology');
    const scientistTitles = prebuilts
      .filter((p) => p.section === 'Scientist')
      .map((p) => p.title);
    expect(scientistTitles.every((title) => /^[A-Z]+ \| Scientist in /.test(title))).toBe(true);
    for (const p of prebuilts) {
      const code = p.adaptiveConfig?.guidelineCode;
      expect(code).toBeTruthy();
      expect(p.title.startsWith(`${code} | `)).toBe(true);
      expect(p.title.endsWith(`(${code})`)).toBe(false);
    }
  });

  it('computes guideline-scoped pool counts (MLS excludes BB_06/CH_05/HE_05/MI_08/MB)', () => {
    const prebuilts = buildBuiltinAdaptivePrebuilts(FULL_MOCK_MANIFEST);
    const mls = prebuilts.find((p) => p.id === 'ascp_mls_adaptive_cat')!;
    const mlt = prebuilts.find((p) => p.id === 'ascp_mlt_adaptive_cat')!;

    expect(mls.disciplineCounts.MB).toBeUndefined();
    expect(mls.disciplineCounts.BB).toBe(500); // BB_01..BB_05 only, not BB_06
    expect(mlt.disciplineCounts.LO).toBe(80);
    expect(mls.disciplineCounts.LO).toBe(100);
    expect(mlt.adaptiveConfig!.poolQuestionCount).toBeLessThan(mls.adaptiveConfig!.poolQuestionCount);
  });

  it('validates targetPct sums to 100% and topic-bucket allocation for all adaptive exams', () => {
    const prebuilts = buildBuiltinAdaptivePrebuilts(FULL_MOCK_MANIFEST);
    for (const p of prebuilts) {
      const cfg = p.adaptiveConfig!;
      const sum = cfg.disciplineWeights.reduce((acc, w) => acc + w.targetPct, 0);
      expect(sum).toBe(100);

      for (const preset of cfg.presets) {
        const quotas = allocateDisciplineQuotas(
          preset.questionCount,
          cfg.disciplineWeights,
          new Set(cfg.disciplineWeights.map((w) => w.disciplineCode)),
          () => 0,
        );
        const qSum = Object.values(quotas).reduce((a, b) => a + b, 0);
        expect(qSum).toBe(preset.questionCount);
      }
    }

    const cg = prebuilts.find((p) => p.id === 'ascp_cg_adaptive_cat')!;
    expect(cg.adaptiveConfig?.cutDifficulty).toBe(3.0);
    expect(cg.adaptiveConfig?.snapshotProfile?.difficultyMu).toBe(3.2);

    const scym = prebuilts.find((p) => p.id === 'ascp_scym_adaptive_cat')!;
    expect(scym.adaptiveConfig?.cutDifficulty).toBe(3.5);
    expect(scym.adaptiveConfig?.snapshotProfile?.difficultyMu).toBe(3.8);

    const qls = prebuilts.find((p) => p.id === 'ascp_qls_adaptive_cat')!;
    expect(qls.questionCount).toBe(50);
    expect(qls.estimatedMinutes).toBe(90);
    expect(qls.adaptiveConfig?.cutDifficulty).toBe(3.0);
    expect(qls.adaptiveConfig?.snapshotProfile?.difficultyMu).toBe(3.0);
    expect(qls.adaptiveConfig?.presets.map((pr) => [pr.questionCount, pr.timeLimitMinutes])).toEqual([
      [50, 90],
      [25, 45],
      [15, 27],
    ]);

    const sm = prebuilts.find((p) => p.id === 'ascp_sm_adaptive_cat')!;
    const bucketMap = buildAdaptiveBucketMap(sm.adaptiveConfig!);
    expect(bucketMap?.MI_03).toBe('MI_OTHER');
    expect(bucketMap?.MI_06).toBe('MI_OTHER');
    expect(bucketMap?.MI_02).toBe('MI_02');
    expect(formatAdaptiveBucketLabel('MI_07', sm.adaptiveConfig!.disciplineWeights)).toBe(
      'Postanalytic Procedures',
    );
  });

  it('assigns sequential romanNumeral values to topic-based prebuilts and omits them for MLS/MLT', () => {
    const prebuilts = buildBuiltinAdaptivePrebuilts(FULL_MOCK_MANIFEST);
    const expectedNumerals = ['I', 'II', 'III', 'IV', 'V', 'VI'];

    const generalist = prebuilts.filter((p) => p.adaptiveConfig?.quotaDimension === 'discipline');
    expect(generalist).toHaveLength(2);
    for (const p of generalist) {
      for (const w of p.adaptiveConfig!.disciplineWeights) {
        expect(w.romanNumeral).toBeUndefined();
      }
    }

    const topicBased = prebuilts.filter((p) => p.adaptiveConfig?.quotaDimension === 'topic');
    expect(topicBased).toHaveLength(13);
    for (const p of topicBased) {
      const weights = p.adaptiveConfig!.disciplineWeights;
      expect(weights.map((w) => w.romanNumeral)).toEqual(expectedNumerals.slice(0, weights.length));
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  ASCP_MLS_ALLOWED_DISCIPLINES,
  ASCP_MLS_DISCIPLINE_WEIGHTS,
  ASCP_MLS_FIRST_HALF_DISCIPLINES,
  ASCP_MLS_SNAPSHOT_PROFILE,
  ASCP_MLT_ADAPTIVE_ID,
  ASCP_MLT_ALLOWED_DISCIPLINES,
  ASCP_MLT_DISCIPLINE_WEIGHTS,
  ASCP_MLT_SNAPSHOT_PROFILE,
  buildBuiltinAdaptivePrebuilts,
} from '@/lib/adaptiveCatalog';
import {
  allocateDisciplineQuotas,
  buildInterleavedDisciplineSchedule,
  calibrateItemDifficulty,
  estimateAbilityEAP,
  estimateAbilityTrajectoryEAP,
  fisherInformation,
  raschProbability,
  sampleStaticSnapshotForm,
  selectNextAdaptiveItem,
  selectNextEndlessPoolQuestion,
  thetaToDifficultyEquivalent,
  thetaToScaledScore,
  type AdaptivePoolItem,
} from '@/lib/adaptiveEngine';
import type { ManifestData } from '@/types/question';

function seededRng(seed = 12345): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makePool(): AdaptivePoolItem[] {
  const items: AdaptivePoolItem[] = [];
  const blooms = ['RE', 'UN', 'AP', 'AN'];
  let counter = 1;
  for (const disc of [...ASCP_MLS_ALLOWED_DISCIPLINES, 'MB']) {
    for (let d = 1; d <= 8; d += 1) {
      for (let rep = 0; rep < 5; rep += 1) {
        const id = `q_${disc}_${d}_${rep}_${counter++}`;
        items.push({
          id,
          disciplineCode: disc,
          topicCode: `${disc}_01`,
          ascpSubtopic: `Sub_${rep % 3}`,
          bloomLevel: blooms[(d + rep) % blooms.length],
          difficulty: d,
          similarIds: [],
        });
      }
    }
  }
  return items;
}

describe('adaptiveEngine', () => {
  it('calibrates default Cut = Difficulty 3.5 to b = 0 and applies Bloom tie-breaking', () => {
    const bRe = calibrateItemDifficulty(3.5, 'RE');
    const bAn = calibrateItemDifficulty(3.5, 'AN');
    expect(bRe).toBeLessThan(0);
    expect(bAn).toBeGreaterThan(0);
    expect(calibrateItemDifficulty(3.5, 'UNKNOWN')).toBe(0);
    expect(thetaToDifficultyEquivalent(0)).toBe(3.5);
    expect(thetaToScaledScore(0.7, 0.2).score).toBe(470);
    expect(raschProbability(0, 0)).toBeCloseTo(0.5, 6);
    expect(fisherInformation(0, 0)).toBeCloseTo(0.25, 6);
  });

  it('maintains numerical stability in EAP across 100 all-correct and all-incorrect items and narrows SE', () => {
    const allCorrect = Array.from({ length: 100 }, () => ({ b: 0, correct: true }));
    const estHigh = estimateAbilityEAP(allCorrect);
    expect(Number.isFinite(estHigh.theta)).toBe(true);
    expect(Number.isFinite(estHigh.se)).toBe(true);
    expect(estHigh.theta).toBeGreaterThan(2.0);
    expect(estHigh.se).toBeLessThan(0.5);

    const allWrong = Array.from({ length: 100 }, () => ({ b: 0, correct: false }));
    const estLow = estimateAbilityEAP(allWrong);
    expect(Number.isFinite(estLow.theta)).toBe(true);
    expect(estLow.theta).toBeLessThan(-2.0);

    // 95% CI narrows as more items are administered
    const est10 = estimateAbilityEAP(
      Array.from({ length: 10 }, (_, i) => ({ b: 0, correct: i % 2 === 0 })),
    );
    const est60 = estimateAbilityEAP(
      Array.from({ length: 60 }, (_, i) => ({ b: 0, correct: i % 2 === 0 })),
    );
    expect(est60.se).toBeLessThan(est10.se);
  });

  it('classifies scaled scores and 95% CI bands against 400 passing threshold', () => {
    const clearPass = thetaToScaledScore(1.2, 0.25, 140, 400);
    expect(clearPass.score).toBeGreaterThanOrEqual(400);
    expect(clearPass.ciLow).toBeGreaterThanOrEqual(400);
    expect(clearPass.band).toBe('clear_pass');

    const borderlinePass = thetaToScaledScore(0.2, 0.35, 140, 400);
    expect(borderlinePass.score).toBeGreaterThanOrEqual(400);
    expect(borderlinePass.ciLow).toBeLessThan(400);
    expect(borderlinePass.band).toBe('borderline_pass');

    const borderlineFail = thetaToScaledScore(-0.2, 0.35, 140, 400);
    expect(borderlineFail.score).toBeLessThan(400);
    expect(borderlineFail.ciHigh).toBeGreaterThanOrEqual(400);
    expect(borderlineFail.band).toBe('borderline_fail');

    const clearFail = thetaToScaledScore(-1.2, 0.25, 140, 400);
    expect(clearFail.ciHigh).toBeLessThan(400);
    expect(clearFail.band).toBe('clear_fail');
  });

  it('allocates exact ASCP MLS quotas for 25, 50, and 100 questions and excludes MB', () => {
    const allowedSet = new Set(ASCP_MLS_ALLOWED_DISCIPLINES);
    for (const total of [25, 50, 100]) {
      const quotas = allocateDisciplineQuotas(
        total,
        ASCP_MLS_DISCIPLINE_WEIGHTS,
        allowedSet,
        seededRng(42),
      );
      expect(quotas.MB).toBeUndefined();
      const sum = Object.values(quotas).reduce((a, b) => a + b, 0);
      expect(sum).toBe(total);
    }

    const q100 = allocateDisciplineQuotas(
      100,
      ASCP_MLS_DISCIPLINE_WEIGHTS,
      allowedSet,
      seededRng(42),
    );
    expect(q100).toEqual({
      BB: 19,
      CH: 19,
      HE: 19,
      MI: 19,
      IM: 8,
      LO: 8,
      BF: 4,
      UA: 4,
    });

    const schedule = buildInterleavedDisciplineSchedule(q100, seededRng(99));
    expect(schedule).toHaveLength(100);
  });

  it('excludes enemy items via similarIds and prefers high Fisher Information near theta', () => {
    const pool: AdaptivePoolItem[] = [
      {
        id: 'enemy_high_info',
        disciplineCode: 'BB',
        topicCode: 'BB_01',
        ascpSubtopic: 'Donors',
        bloomLevel: 'AP',
        difficulty: 4.5,
        similarIds: [],
      },
      {
        id: 'good_mid_info',
        disciplineCode: 'BB',
        topicCode: 'BB_02',
        ascpSubtopic: 'Rh',
        bloomLevel: 'UN',
        difficulty: 4,
        similarIds: [],
      },
      {
        id: 'far_easy',
        disciplineCode: 'BB',
        topicCode: 'BB_03',
        ascpSubtopic: 'ABO',
        bloomLevel: 'RE',
        difficulty: 1,
        similarIds: [],
      },
    ];

    const picked = selectNextAdaptiveItem({
      pool,
      targetDiscipline: 'BB',
      theta: 0,
      usedIds: new Set(),
      blockedEnemyIds: new Set(['enemy_high_info']),
      topicCounts: new Map(),
      subtopicCounts: new Map(),
      topK: 1,
      rng: () => 0,
    });
    expect(picked?.id).toBe('good_mid_info');
  });

  it('samples a non-duplicate, non-enemy static snapshot form excluding MB', () => {
    const pool = makePool();
    const mlsPool = pool.filter((p) => p.disciplineCode !== 'MB');
    const sampled = sampleStaticSnapshotForm(
      mlsPool,
      50,
      ASCP_MLS_DISCIPLINE_WEIGHTS,
      seededRng(7),
    );
    expect(sampled).toHaveLength(50);
    expect(new Set(sampled).size).toBe(50);
  });

  it('samples static snapshot with Bloom centered on AP and Difficulty centered around 3-5', () => {
    const blooms = ['RE', 'UN', 'AP', 'AN'] as const;
    const richPool: AdaptivePoolItem[] = [];
    let counter = 0;
    for (const w of ASCP_MLS_DISCIPLINE_WEIGHTS) {
      for (const b of blooms) {
        for (let d = 1; d <= 8; d += 1) {
          for (let rep = 0; rep < 3; rep += 1) {
            counter += 1;
            richPool.push({
              id: `${w.disciplineCode}-${b}-d${d}-${counter}`,
              disciplineCode: w.disciplineCode,
              topicCode: `${w.disciplineCode}_01`,
              ascpSubtopic: `Sub_${(counter % 6) + 1}`,
              bloomLevel: b,
              difficulty: d,
              similarIds: [],
            });
          }
        }
      }
    }

    const byId = new Map(richPool.map((item) => [item.id, item]));
    const sampledIds = sampleStaticSnapshotForm(
      richPool,
      100,
      ASCP_MLS_DISCIPLINE_WEIGHTS,
      seededRng(42),
    );
    expect(sampledIds).toHaveLength(100);
    expect(new Set(sampledIds).size).toBe(100);

    const bloomCounts: Record<string, number> = { RE: 0, UN: 0, AP: 0, AN: 0 };
    let midDiffCount = 0;
    let diffSum = 0;
    for (const id of sampledIds) {
      const item = byId.get(id)!;
      bloomCounts[item.bloomLevel] += 1;
      diffSum += item.difficulty;
      if (item.difficulty >= 3 && item.difficulty <= 5) {
        midDiffCount += 1;
      }
    }

    expect(bloomCounts.AP).toBeGreaterThan(bloomCounts.UN);
    expect(bloomCounts.AP).toBeGreaterThan(bloomCounts.AN);
    expect(bloomCounts.UN).toBeGreaterThan(bloomCounts.RE);
    expect(bloomCounts.AN).toBeGreaterThan(bloomCounts.RE);

    const avgDiff = diffSum / sampledIds.length;
    expect(avgDiff).toBeGreaterThanOrEqual(3.5);
    expect(avgDiff).toBeLessThanOrEqual(4.5);
    expect(midDiffCount).toBeGreaterThanOrEqual(70);
  });

  it('buildBuiltinAdaptivePrebuilts excludes MB from poolQuestionCount', () => {
    const mockManifest: ManifestData = {
      version: '1.0.0',
      generatedAt: '2026-12-01T00:00:00Z',
      license: 'CC0-1.0',
      totalQuestions: 300,
      questionsWithSiblings: 0,
      similarityThreshold: 0.9,
      embeddingModel: 'm',
      sourceEmbeddingModel: 'm',
      embeddingDim: 384,
      vectorQuantization: 'int8',
      centroids: { path: 'c', bytes: 1, sha256: 'a', dtype: 'float32', dim: 384, shardOrder: [] },
      prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 2, sha256: 'b', count: 0 },
      disciplines: {},
      shards: [
        {
          shardId: 'BB_01',
          topicCode: 'BB_01',
          topicName: 'Blood Products',
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          questionCount: 100,
          parquet: { path: 'topics/BB_01.parquet', bytes: 10, sha256: '1' },
          vectors: { path: 'vectors/BB_01.vec.bin', bytes: 10, sha256: '2' },
          ids: { path: 'vectors/BB_01.ids.json', bytes: 10, sha256: '3' },
          bloomHistogram: { RE: 25, UN: 25, AP: 25, AN: 25 },
          difficultyHistogram: { '4': 100 },
          questionTypeHistogram: { MC: 100 },
          topKeywords: [],
        },
        {
          shardId: 'MB_01',
          topicCode: 'MB_01',
          topicName: 'Molecular',
          disciplineCode: 'MB',
          disciplineName: 'Molecular Biology',
          questionCount: 200,
          parquet: { path: 'topics/MB_01.parquet', bytes: 10, sha256: '4' },
          vectors: { path: 'vectors/MB_01.vec.bin', bytes: 10, sha256: '5' },
          ids: { path: 'vectors/MB_01.ids.json', bytes: 10, sha256: '6' },
          bloomHistogram: { RE: 200 },
          difficultyHistogram: { '5': 200 },
          questionTypeHistogram: { MC: 200 },
          topKeywords: [],
        },
      ],
      subsetTags: [],
      parseSummary: {},
    };

    const built = buildBuiltinAdaptivePrebuilts(mockManifest);
    expect(built).toHaveLength(6); // MLS, MLT, BB, MB, SBB, SMB for BB_01 + MB_01 shards

    expect(built[0].adaptiveConfig?.cutDifficulty).toBe(3.5);
    expect(built[0].adaptiveConfig?.scaleSlope).toBe(100);
    expect(built[0].adaptiveConfig?.shortLabel).toBe('ASCP MLS');
    expect(built[0].adaptiveConfig?.snapshotProfile).toEqual(ASCP_MLS_SNAPSHOT_PROFILE);
    expect(built[0].adaptiveConfig?.poolQuestionCount).toBe(100);
    expect(built[0].adaptiveConfig?.allowedDisciplines).toEqual(['BB']);
    expect(built[0].disciplineCounts.MB).toBeUndefined();

    expect(built[1].id).toBe(ASCP_MLT_ADAPTIVE_ID);
    expect(built[1].section).toBe('Generalist');
    expect(built[1].adaptiveConfig?.cutDifficulty).toBe(2.5);
    expect(built[1].adaptiveConfig?.scaleSlope).toBe(115);
    expect(built[1].adaptiveConfig?.shortLabel).toBe('ASCP MLT');
    expect(built[1].adaptiveConfig?.snapshotProfile).toEqual(ASCP_MLT_SNAPSHOT_PROFILE);
    expect(built[1].adaptiveConfig?.poolQuestionCount).toBe(100);
    expect(built[1].adaptiveConfig?.allowedDisciplines).toEqual(['BB']);
    expect(built[1].disciplineCounts.MB).toBeUndefined();
  });

  it('allocates exact ASCP MLT quotas and calibrates MLT cut=2.5, slope=115', () => {
    const allowedSet = new Set(ASCP_MLT_ALLOWED_DISCIPLINES);
    const q100 = allocateDisciplineQuotas(
      100,
      ASCP_MLT_DISCIPLINE_WEIGHTS,
      allowedSet,
      seededRng(42),
    );
    expect(q100).toEqual({
      BB: 17,
      CH: 22,
      HE: 22,
      MI: 17,
      IM: 7,
      LO: 7,
      BF: 4,
      UA: 4,
    });

    expect(calibrateItemDifficulty(2.5, 'UNKNOWN', 2.5)).toBe(0);
    expect(thetaToScaledScore(0, 0.2, 115, 400).score).toBe(400);
    expect(thetaToScaledScore(1, 0.2, 115, 400).score).toBe(515);
  });

  it('samples MLT static snapshot with Bloom centered on UN and Difficulty centered around 2-3', () => {
    const blooms = ['RE', 'UN', 'AP', 'AN'] as const;
    const richPool: AdaptivePoolItem[] = [];
    let counter = 0;
    for (const w of ASCP_MLT_DISCIPLINE_WEIGHTS) {
      for (const b of blooms) {
        for (let d = 1; d <= 8; d += 1) {
          for (let rep = 0; rep < 3; rep += 1) {
            counter += 1;
            richPool.push({
              id: `mlt-${w.disciplineCode}-${b}-d${d}-${counter}`,
              disciplineCode: w.disciplineCode,
              topicCode: `${w.disciplineCode}_01`,
              ascpSubtopic: `Sub_${(counter % 6) + 1}`,
              bloomLevel: b,
              difficulty: d,
              similarIds: [],
            });
          }
        }
      }
    }

    const byId = new Map(richPool.map((item) => [item.id, item]));
    const sampledIds = sampleStaticSnapshotForm(
      richPool,
      100,
      ASCP_MLT_DISCIPLINE_WEIGHTS,
      seededRng(42),
      ASCP_MLT_SNAPSHOT_PROFILE,
    );
    expect(sampledIds).toHaveLength(100);
    expect(new Set(sampledIds).size).toBe(100);

    const bloomCounts: Record<string, number> = { RE: 0, UN: 0, AP: 0, AN: 0 };
    let lowMidDiffCount = 0;
    let diffSum = 0;
    for (const id of sampledIds) {
      const item = byId.get(id)!;
      bloomCounts[item.bloomLevel] += 1;
      diffSum += item.difficulty;
      if (item.difficulty >= 2 && item.difficulty <= 3) {
        lowMidDiffCount += 1;
      }
    }

    expect(bloomCounts.UN).toBeGreaterThan(bloomCounts.RE);
    expect(bloomCounts.UN).toBeGreaterThan(bloomCounts.AP);
    expect(bloomCounts.RE).toBeGreaterThan(bloomCounts.AN);
    expect(bloomCounts.AP).toBeGreaterThan(bloomCounts.AN);

    const avgDiff = diffSum / sampledIds.length;
    expect(avgDiff).toBeGreaterThanOrEqual(2.0);
    expect(avgDiff).toBeLessThanOrEqual(3.0);
    expect(lowMidDiffCount).toBeGreaterThanOrEqual(55);
  });

  it('schedules first 50% strictly from BB/CH/HE/MI and includes LO/UA/BF/IM in last 50%', () => {
    const allowedSet = new Set(ASCP_MLS_ALLOWED_DISCIPLINES);
    const firstHalfSet = new Set(ASCP_MLS_FIRST_HALF_DISCIPLINES);

    for (const total of [100, 50, 25]) {
      const rng = seededRng(total + 77);
      const quotas = allocateDisciplineQuotas(total, ASCP_MLS_DISCIPLINE_WEIGHTS, allowedSet, rng);
      const schedule = buildInterleavedDisciplineSchedule(quotas, rng, {
        firstHalfDisciplines: ASCP_MLS_FIRST_HALF_DISCIPLINES,
      });

      expect(schedule).toHaveLength(total);

      const midpoint = Math.floor(total * 0.5);
      const firstHalf = schedule.slice(0, midpoint);
      const secondHalf = schedule.slice(midpoint);

      // First 50% strictly BB/CH/HE/MI
      for (const disc of firstHalf) {
        expect(firstHalfSet.has(disc)).toBe(true);
      }

      // LO, UA, BF, IM appear only in the second half
      for (const minor of ['LO', 'UA', 'BF', 'IM']) {
        expect(firstHalf).not.toContain(minor);
        expect(secondHalf).toContain(minor);
      }

      // Exact blueprint quotas preserved
      const actualCounts: Record<string, number> = {};
      for (const disc of schedule) {
        actualCounts[disc] = (actualCounts[disc] ?? 0) + 1;
      }
      expect(actualCounts).toEqual(quotas);

      // No >2 consecutive identical disciplines anywhere, including across midpoint
      for (let i = 2; i < schedule.length; i += 1) {
        expect(schedule[i] === schedule[i - 1] && schedule[i - 1] === schedule[i - 2]).toBe(false);
      }
    }
  });

  it('computes incremental EAP trajectory matching prefix estimateAbilityEAP calls within 1e-12', () => {
    const responses = [
      { b: -0.8, correct: true },
      { b: -0.2, correct: true },
      { b: 0.4, correct: false },
      { b: 0.1, correct: true },
      { b: 0.9, correct: true },
      { b: 1.4, correct: false },
      { b: 0.6, correct: true },
    ];
    const trajectory = estimateAbilityTrajectoryEAP(responses);
    expect(trajectory).toHaveLength(responses.length);
    for (let k = 0; k < responses.length; k += 1) {
      const expected = estimateAbilityEAP(responses.slice(0, k + 1));
      expect(Math.abs(trajectory[k].theta - expected.theta)).toBeLessThan(1e-12);
      expect(Math.abs(trajectory[k].se - expected.se)).toBeLessThan(1e-12);
    }
    expect(estimateAbilityTrajectoryEAP([])).toEqual([]);
  });

  it('prefers strictly easier items on easier_first and same > closest easier on same_then_easier', () => {
    const pool: AdaptivePoolItem[] = [
      { id: 'd2', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'S1', bloomLevel: 'RE', difficulty: 2, similarIds: [] },
      { id: 'd4', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'S1', bloomLevel: 'AP', difficulty: 4, similarIds: [] },
      { id: 'd5a', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'S1', bloomLevel: 'AP', difficulty: 5, similarIds: [] },
      { id: 'd5b', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'S1', bloomLevel: 'AP', difficulty: 5, similarIds: [] },
      { id: 'd7', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'S1', bloomLevel: 'AN', difficulty: 7, similarIds: [] },
    ];

    const easierPick = selectNextAdaptiveItem({
      pool,
      targetDiscipline: 'BB',
      theta: 1.5,
      usedIds: new Set(['d5a']),
      blockedEnemyIds: new Set(),
      topicCounts: new Map(),
      subtopicCounts: new Map(),
      topK: 1,
      difficultyPreference: { currentDifficulty: 5, mode: 'easier_first' },
      rng: () => 0,
    });
    expect(easierPick).not.toBeNull();
    expect(easierPick!.difficulty).toBeLessThan(5);

    const samePick = selectNextAdaptiveItem({
      pool,
      targetDiscipline: 'BB',
      theta: 1.5,
      usedIds: new Set(['d5a']),
      blockedEnemyIds: new Set(),
      topicCounts: new Map(),
      subtopicCounts: new Map(),
      topK: 1,
      difficultyPreference: { currentDifficulty: 5, mode: 'same_then_easier' },
      rng: () => 0,
    });
    expect(samePick?.id).toBe('d5b');

    const fallbackEasierPick = selectNextAdaptiveItem({
      pool,
      targetDiscipline: 'BB',
      theta: 1.5,
      usedIds: new Set(['d5a', 'd5b']),
      blockedEnemyIds: new Set(),
      topicCounts: new Map(),
      subtopicCounts: new Map(),
      topK: 1,
      difficultyPreference: { currentDifficulty: 5, mode: 'same_then_easier' },
      rng: () => 0,
    });
    expect(fallbackEasierPick?.id).toBe('d4');

    // selectNextEndlessPoolQuestion helper
    const poolQs = [
      { id: 'q2', difficulty: 2 },
      { id: 'q4', difficulty: 4 },
      { id: 'q5a', difficulty: 5 },
      { id: 'q5b', difficulty: 5 },
      { id: 'q8', difficulty: 8 },
    ];
    expect(selectNextEndlessPoolQuestion(poolQs, 5, 'q5a', () => 0)?.id).toBe('q5b');
    expect(
      selectNextEndlessPoolQuestion(
        poolQs.filter((q) => q.id !== 'q5b'),
        5,
        'q5a',
        () => 0,
      )?.id,
    ).toBe('q4');
  });
});

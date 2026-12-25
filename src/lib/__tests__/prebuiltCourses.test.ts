import { describe, expect, it } from 'vitest';
import {
  buildAdaptiveQuizForCourseNode,
  buildPrebuiltCourseCatalog,
  computeCourseProgress,
  getTargetQuestionCountForNode,
  hydrateTopicNodeFromFacets,
  resolveCourseNodeQuizById,
} from '@/lib/prebuiltCourses';
import type {
  AscpPathFacet,
  ManifestData,
  PreBuiltQuizSummary,
  ShardManifest,
} from '@/types/question';

function makeShard(
  topicCode: string,
  disciplineCode: string,
  disciplineName: string,
  topicName: string,
  guidelineCounts: Record<string, number>,
): ShardManifest {
  const total = Object.values(guidelineCounts).reduce((a, b) => a + b, 0);
  return {
    shardId: topicCode,
    topicCode,
    topicName,
    disciplineCode,
    disciplineName,
    questionCount: total,
    parquet: { path: `topics/${topicCode}.parquet`, bytes: 100, sha256: 'abc' },
    vectors: { path: `vectors/${topicCode}.bin`, bytes: 100, sha256: 'abc' },
    ids: { path: `vectors/${topicCode}.json`, bytes: 100, sha256: 'abc' },
    bloomHistogram: { AP: total },
    difficultyHistogram: { '4': total },
    questionTypeHistogram: { MC: total },
    guidelineHistogram: guidelineCounts,
    topKeywords: [],
  };
}

function makeManifest(): ManifestData {
  return {
    version: '1.0.0',
    generatedAt: '2026-12-24T00:00:00Z',
    license: 'CC0-1.0',
    totalQuestions: 500,
    questionsWithSiblings: 0,
    similarityThreshold: 0.9,
    embeddingModel: 'test',
    sourceEmbeddingModel: 'test',
    embeddingDim: 384,
    vectorQuantization: 'int8',
    centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
    prebuiltCatalog: { path: 'prebuilt.json', bytes: 0, sha256: '', count: 0 },
    subsetTags: [],
    parseSummary: {},
    disciplines: {
      BB: {
        disciplineCode: 'BB',
        disciplineName: 'Blood Banking',
        blueprintWeights: {},
        totalMappedTopics: 2,
        level2Topics: {
          'Blood Products': {
            Donors: ['Qualification', 'Processing'],
          },
        },
      },
      QLS: {
        disciplineCode: 'QLS',
        disciplineName: 'Laboratory Safety',
        blueprintWeights: {},
        totalMappedTopics: 1,
        level2Topics: {
          Management: {
            Policies: ['Compliance'],
          },
        },
      },
    },
    shards: [
      makeShard('BB_01', 'BB', 'Blood Banking', 'Blood Products', {
        MLS: 120,
        MLT: 80,
        BB: 150,
        SBB: 200,
      }),
      makeShard('QLS_01', 'QLS', 'Laboratory Safety', 'Management', {
        QLS: 60,
      }),
    ],
  };
}

describe('prebuiltCourses', () => {
  it('returns depth-scaled adaptive question counts (50 for QLS course)', () => {
    expect(getTargetQuestionCountForNode('course', 'MLS')).toBe(100);
    expect(getTargetQuestionCountForNode('course', 'QLS')).toBe(50);
    expect(getTargetQuestionCountForNode('discipline', 'MLS')).toBe(50);
    expect(getTargetQuestionCountForNode('topic', 'MLS')).toBe(25);
    expect(getTargetQuestionCountForNode('subtopic', 'MLS')).toBe(15);
    expect(getTargetQuestionCountForNode('leaf', 'MLS')).toBe(10);
  });

  it('builds courses across Generalist, Scientist, Specialist, and Qualification categories', () => {
    const manifest = makeManifest();
    const catalog = buildPrebuiltCourseCatalog(manifest, []);
    const categories = new Set(catalog.map((c) => c.category));
    expect(categories.has('Generalist')).toBe(true);
    expect(categories.has('Scientist')).toBe(true);
    expect(categories.has('Specialist')).toBe(true);
    expect(categories.has('Qualification')).toBe(true);

    const mls = catalog.find((c) => c.guidelineCode === 'MLS');
    expect(mls).toBeDefined();
    expect(mls!.rootNode.children[0].level).toBe('discipline');
    expect(mls!.rootNode.children[0].children[0].level).toBe('topic');
    expect(mls!.rootNode.children[0].children[0].children[0].level).toBe('subtopic');
    expect(mls!.rootNode.children[0].children[0].children[0].children[0].level).toBe('leaf');
  });

  it('hydrates topic nodes from facets and drops 0-count leaves', () => {
    const manifest = makeManifest();
    const catalog = buildPrebuiltCourseCatalog(manifest, []);
    const mls = catalog.find((c) => c.guidelineCode === 'MLS')!;
    const topicNode = mls.rootNode.children[0].children[0];

    const facets: AscpPathFacet[] = [
      {
        topicCode: 'BB_01',
        ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
        count: 14,
      },
      {
        topicCode: 'BB_01',
        ascpPath: 'Blood Banking > Blood Products > Donors > Processing',
        count: 0,
      },
    ];

    const hydrated = hydrateTopicNodeFromFacets(mls, topicNode, facets);
    expect(hydrated.hydrated).toBe(true);
    expect(hydrated.questionCount).toBe(14);
    expect(hydrated.children).toHaveLength(1);
    expect(hydrated.children[0].label).toBe('Donors');
    expect(hydrated.children[0].children).toHaveLength(1);
    expect(hydrated.children[0].children[0].label).toBe('Qualification');
    expect(hydrated.children[0].children[0].questionCount).toBe(14);
  });

  it('builds scoped adaptive quiz for a leaf topic and round-trips via resolveCourseNodeQuizById', () => {
    const manifest = makeManifest();
    const catalog = buildPrebuiltCourseCatalog(manifest, []);
    const mls = catalog.find((c) => c.guidelineCode === 'MLS')!;
    const leaf = mls.rootNode.children[0].children[0].children[0].children[0];

    const quiz = buildAdaptiveQuizForCourseNode(manifest, [], mls, leaf);
    expect(quiz.kind).toBe('adaptive');
    expect(quiz.adaptiveConfig?.defaultMode).toBe('tutor');
    expect(quiz.questionCount).toBe(10);
    expect(quiz.adaptiveConfig?.guidelineCode).toBe('MLS');
    expect(quiz.adaptiveConfig?.quotaDimension).toBe('discipline');
    expect(quiz.adaptiveConfig?.disciplineWeights[0].disciplineCode).toBe('BB');
    expect(quiz.adaptiveConfig?.scopeFilter?.topicCodes).toEqual(['BB_01']);
    expect(quiz.adaptiveConfig?.scopeFilter?.ascpSubtopic).toBe('Donors');
    expect(quiz.adaptiveConfig?.scopeFilter?.leafTopic).toBe('Qualification');

    const resolved = resolveCourseNodeQuizById(manifest, [], leaf.id);
    expect(resolved?.id).toBe(leaf.id);
    expect(resolved?.adaptiveConfig?.scopeFilter?.leafTopic).toBe('Qualification');
  });

  it('computes per-node scores and rolled-up course progress', () => {
    const manifest = makeManifest();
    const catalog = buildPrebuiltCourseCatalog(manifest, []);
    const mls = catalog.find((c) => c.guidelineCode === 'MLS')!;
    const leaf = mls.rootNode.children[0].children[0].children[0].children[0];

    const progress = computeCourseProgress(mls, [
      {
        sourceId: leaf.id,
        status: 'completed',
        scorePct: 80,
        adaptiveScore: 460,
        completedAt: '2026-12-24T10:00:00Z',
      },
    ]);

    expect(progress.byNodeId[leaf.id].attemptsCount).toBe(1);
    expect(progress.byNodeId[leaf.id].bestScaledScore).toBe(460);
    expect(progress.byNodeId[leaf.id].passed).toBe(true);
    expect(progress.attemptedCount).toBe(1);
    expect(progress.totalCount).toBe(2);
    expect(progress.pct).toBe(50);
  });

  it('uses level2TopicsByGuideline when present so Specialist certs show more topics than Scientist certs', () => {
    const manifest = makeManifest();
    manifest.disciplines.BB.level2TopicsByGuideline = {
      BB: {
        'Blood Products': {
          Components: ['RBCs'],
        },
      },
      SBB: {
        'Blood Products': {
          Components: ['RBCs', 'Granulocytes'],
        },
      },
    };
    const bbShard = manifest.shards.find((s) => s.disciplineCode === 'BB')!;
    bbShard.guidelineHistogram = { MLS: 100, BB: 80, SBB: 120 };

    const prebuilts: PreBuiltQuizSummary[] = [
      {
        id: 'adaptive-bb',
        title: 'BB | Blood Bank Technologist',
        section: 'Scientist',
        description: '',
        category: 'adaptive',
        questionCount: 100,
        topicCodes: ['BB_01'],
        adaptiveConfig: {
          guidelineCode: 'BB',
          shortLabel: 'BB',
          quotaDimension: 'topic',
          disciplineWeights: [{ disciplineCode: 'BB_01', topicCodes: ['BB_01'], targetPct: 100 }],
        },
      } as unknown as PreBuiltQuizSummary,
      {
        id: 'adaptive-sbb',
        title: 'SBB | Specialist in Blood Banking',
        section: 'Specialist',
        description: '',
        category: 'adaptive',
        questionCount: 100,
        topicCodes: ['BB_01'],
        adaptiveConfig: {
          guidelineCode: 'SBB',
          shortLabel: 'SBB',
          quotaDimension: 'topic',
          disciplineWeights: [{ disciplineCode: 'BB_01', topicCodes: ['BB_01'], targetPct: 100 }],
        },
      } as unknown as PreBuiltQuizSummary,
    ];

    const catalog = buildPrebuiltCourseCatalog(manifest, prebuilts);
    const bb = catalog.find((c) => c.guidelineCode === 'BB')!;
    const sbb = catalog.find((c) => c.guidelineCode === 'SBB')!;
    expect(computeCourseProgress(bb, []).totalCount).toBe(1);
    expect(computeCourseProgress(sbb, []).totalCount).toBe(2);
  });
});

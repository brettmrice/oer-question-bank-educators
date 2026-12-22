import { describe, expect, it } from 'vitest';
import { VocabularyIndex } from '@/lib/fuzzySearch';
import {
  buildAscpPathFacetQuery,
  buildBankCountFacetQuery,
  buildBloomFacetQuery,
  buildFacetQuery,
  buildMatchingIdsQuery,
  buildOrderByClause,
  buildQuestionQuery,
  buildQuestionsByIdsQuery,
  buildSemanticCandidateQueries,
  buildVariantIndexQuery,
  buildWhereClause,
  EMPTY_BANK_SELECTION,
  MAX_KEYWORD_SEARCH_TOKENS,
  escapeSqlString,
  formatParquetSource,
  selectTargetShards,
} from '@/lib/queryBuilder';
import { DEFAULT_FILTERS, type ManifestData } from '@/types/question';

const MOCK_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-11-21T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 300,
  questionsWithSiblings: 50,
  similarityThreshold: 0.9,
  embeddingModel: 'Xenova/bge-small-en-v1.5',
  sourceEmbeddingModel: 'BAAI/bge-small-en-v1.5',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: {
    path: 'vectors/topic_centroids.bin',
    bytes: 3072,
    sha256: 'abc',
    dtype: 'float32',
    dim: 384,
    shardOrder: ['BB_01', 'CH_01'],
  },
  prebuiltCatalog: {
    path: 'prebuilt_quizzes.json',
    bytes: 100,
    sha256: 'def',
    count: 1,
  },
  disciplines: {},
  shards: [
    {
      shardId: 'BB_01',
      topicCode: 'BB_01',
      topicName: 'Blood Products',
      disciplineCode: 'BB',
      disciplineName: 'Blood Banking',
      questionCount: 150,
      parquet: { path: 'topics/BB_01.parquet', bytes: 1000, sha256: '1' },
      vectors: { path: 'vectors/BB_01.vec.bin', bytes: 1000, sha256: '2' },
      ids: { path: 'vectors/BB_01.ids.json', bytes: 500, sha256: '3' },
      bloomHistogram: { AN: 150 },
      difficultyHistogram: { '5': 150 },
      questionTypeHistogram: { MC: 150 },
      topKeywords: ['donor'],
    },
    {
      shardId: 'CH_01',
      topicCode: 'CH_01',
      topicName: 'General Chemistry',
      disciplineCode: 'CH',
      disciplineName: 'Clinical Chemistry',
      questionCount: 150,
      parquet: { path: 'topics/CH_01.parquet', bytes: 1000, sha256: '4' },
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: 1000, sha256: '5' },
      ids: { path: 'vectors/CH_01.ids.json', bytes: 500, sha256: '6' },
      bloomHistogram: { AP: 150 },
      difficultyHistogram: { '4': 150 },
      questionTypeHistogram: { MC: 150 },
      topKeywords: ['glucose'],
    },
  ],
  subsetTags: ['A1_EE-A1', 'Core_Pool'],
  parseSummary: {},
};

describe('queryBuilder', () => {
  it('escapes SQL single quotes and strips null bytes', () => {
    expect(escapeSqlString("patient's hgb")).toBe("patient''s hgb");
    expect(escapeSqlString("bad\0input's")).toBe("badinput''s");
  });

  it('prunes target shards by topicCodes first, then disciplines, else all', () => {
    expect(selectTargetShards(MOCK_MANIFEST, { disciplines: [], topicCodes: [] })).toHaveLength(2);
    expect(selectTargetShards(MOCK_MANIFEST, { disciplines: ['BB'], topicCodes: [] }).map((s) => s.shardId)).toEqual(['BB_01']);
    expect(selectTargetShards(MOCK_MANIFEST, { disciplines: ['BB', 'CH'], topicCodes: ['CH_01'] }).map((s) => s.shardId)).toEqual(['CH_01']);
  });

  it('formats single vs multi-file read_parquet sources', () => {
    expect(formatParquetSource(['topics/BB_01.parquet'])).toBe("read_parquet('topics/BB_01.parquet')");
    expect(formatParquetSource(['topics/BB_01.parquet', 'topics/CH_01.parquet'])).toBe(
      "read_parquet(['topics/BB_01.parquet', 'topics/CH_01.parquet'])",
    );
  });

  it('builds WHERE clause across all 4 ASCP levels, Bloom, difficulty, subset, and multi-word keyword', () => {
    const where = buildWhereClause({
      ...DEFAULT_FILTERS,
      disciplines: ['BB'],
      topicCodes: ['BB_01'],
      subtopics: ['Donors'],
      leafTopics: ['Qualification'],
      bloomLevels: ['AN', 'AP'],
      difficultyMin: 4,
      difficultyMax: 8,
      subsetTags: ['A1_EE-A1'],
      questionTypes: ['MC'],
      keyword: 'athlete bradycardia',
    });

    expect(where).toContain("discipline_code IN ('BB')");
    expect(where).toContain("topic_code IN ('BB_01')");
    expect(where).toContain("ascp_subtopic IN ('Donors')");
    expect(where).toContain("leaf_topic IN ('Qualification')");
    expect(where).toContain("bloom_level IN ('AN', 'AP')");
    expect(where).toContain('difficulty BETWEEN 4 AND 8');
    expect(where).toContain(`subset_tags_json ILIKE '%"A1\\_EE-A1"%' ESCAPE '\\'`);
    expect(where).toContain("question_text ILIKE '%athlete%'");
    expect(where).toContain("question_text ILIKE '%bradycardia%'");
  });

  it('excludes subtopics and leafTopics when building facet queries', () => {
    const sql = buildFacetQuery(['topics/BB_01.parquet'], {
      ...DEFAULT_FILTERS,
      disciplines: ['BB'],
      subtopics: ['Donors'],
      leafTopics: ['Qualification'],
    });
    expect(sql).toContain("discipline_code IN ('BB')");
    expect(sql).not.toContain('ascp_subtopic IN');
    expect(sql).not.toContain('leaf_topic IN');
  });

  it('applies sort allowlist and pagination LIMIT/OFFSET', () => {
    expect(buildOrderByClause(DEFAULT_FILTERS.sortBy)).toBe(
      'ORDER BY difficulty ASC, topic_code ASC, display_id ASC',
    );
    expect(buildOrderByClause('bloom_asc')).toContain(
      "CASE bloom_level WHEN 'RE' THEN 1 WHEN 'UN' THEN 2 WHEN 'AP' THEN 3 WHEN 'AN' THEN 4 ELSE 5 END ASC",
    );
    expect(buildOrderByClause('bloom_desc')).toContain("WHEN 'AN' THEN 4");
    expect(buildOrderByClause('topic_asc')).toContain('ORDER BY topic_code ASC');
    expect(buildOrderByClause('topic_desc')).toContain('ORDER BY topic_code DESC');
    const { countSql, rowsSql } = buildQuestionQuery(['topics/BB_01.parquet'], {
      ...DEFAULT_FILTERS,
      sortBy: 'difficulty_desc',
      page: 3,
      pageSize: 50,
    });
    expect(countSql).toContain('SELECT COUNT(*) AS total FROM read_parquet');
    expect(rowsSql).toContain('ORDER BY difficulty DESC');
    expect(rowsSql).toContain('LIMIT 50 OFFSET 100');
  });

  it('separates dense top-ID fetch from kw_hits-ordered keyword candidates', () => {
    const { denseSql, keywordSql } = buildSemanticCandidateQueries(
      ['topics/BB_01.parquet', 'topics/CH_01.parquet'],
      { ...DEFAULT_FILTERS, disciplines: ['BB'], bloomLevels: ['AN'] },
      ['q_111', 'q_222'],
      ['hemolytic', 'hba1c'],
      150,
    );

    expect(denseSql).toContain("id IN ('q_111', 'q_222')");
    expect(denseSql).toContain("bloom_level IN ('AN')");
    expect(denseSql).not.toContain('discipline_code IN');
    expect(denseSql).not.toContain('LIMIT');

    expect(keywordSql).toContain('AS kw_hits');
    expect(keywordSql).toContain('ORDER BY kw_hits DESC');
    expect(keywordSql).toContain('LIMIT 150');
  });

  it('weights field match quality and interleaves tied disciplines in keywordSql', () => {
    const { keywordSql } = buildSemanticCandidateQueries(
      ['topics/BB_01.parquet', 'topics/HE_02.parquet'],
      DEFAULT_FILTERS,
      [],
      ['agglutinin'],
      150,
    );

    expect(keywordSql).not.toBeNull();
    expect(keywordSql).toContain('AS kw_score');
    expect(keywordSql).toContain("leaf_topic ILIKE '%agglutinin%'");
    expect(keywordSql).toContain("ascp_path ILIKE '%agglutinin%'");
    expect(keywordSql).toContain("question_text ILIKE '%agglutinin%'");
    expect(keywordSql).toContain("objective ILIKE '%agglutinin%'");
    expect(keywordSql).toContain("options_json ILIKE '%agglutinin%'");
    expect(keywordSql).toContain('THEN 4 ELSE 0 END');
    expect(keywordSql).toContain('THEN 3 ELSE 0 END');
    expect(keywordSql).toContain('THEN 1 ELSE 0 END');
    expect(keywordSql).toContain(
      'PARTITION BY kw_hits, kw_score, discipline_code',
    );
    expect(keywordSql).toContain('AS disc_tier_rank');
    expect(keywordSql).toContain(
      'ORDER BY kw_hits DESC, kw_score DESC, disc_tier_rank ASC',
    );
  });

  it('omits LIMIT in keywordSql by default so all lexical matches are returned', () => {
    const { keywordSql } = buildSemanticCandidateQueries(
      ['topics/BB_01.parquet', 'topics/HE_02.parquet'],
      DEFAULT_FILTERS,
      [],
      ['agglutinin'],
    );

    expect(keywordSql).not.toBeNull();
    expect(keywordSql).not.toContain('LIMIT');
  });

  it('filters by scoped ascpPaths and builds ascp_path facet queries', () => {
    const shards = selectTargetShards(MOCK_MANIFEST, {
      disciplines: [],
      topicCodes: [],
      ascpPaths: ['Blood Banking > Blood Group Systems > ABO'],
    });
    expect(shards.map((s) => s.shardId)).toEqual(['BB_01']);

    const where = buildWhereClause({
      ...DEFAULT_FILTERS,
      ascpPaths: [
        'Body Fluids > Cerebrospinal > Chemical Testing',
        'Laboratory Operations > Safety > Programs/Practices',
      ],
    });
    expect(where).toContain(
      "(ascp_path = 'Body Fluids > Cerebrospinal > Chemical Testing' OR ascp_path LIKE 'Body Fluids > Cerebrospinal > Chemical Testing > %' ESCAPE '\\')",
    );
    expect(where).toContain(
      "(ascp_path = 'Laboratory Operations > Safety > Programs/Practices' OR ascp_path LIKE 'Laboratory Operations > Safety > Programs/Practices > %' ESCAPE '\\')",
    );

    const facetSql = buildAscpPathFacetQuery(['topics/BB_01.parquet'], {
      ...DEFAULT_FILTERS,
      disciplines: ['CH'],
      ascpPaths: ['Body Fluids > Cerebrospinal'],
      bloomLevels: ['AP'],
    });
    expect(facetSql).toContain('GROUP BY topic_code, ascp_path');
    expect(facetSql).toContain('ORDER BY topic_code ASC, MIN(taxonomic_code) ASC, ascp_path ASC');
    expect(facetSql).toContain("bloom_level IN ('AP')");
    expect(facetSql).not.toContain('discipline_code IN');
    expect(facetSql).not.toContain('ascp_path =');
  });

  it('builds Bloom facet query scoped to selected topics while ignoring non-topic filters', () => {
    const sql = buildBloomFacetQuery(['topics/BB_01.parquet'], {
      ...DEFAULT_FILTERS,
      disciplines: ['BB'],
      bloomLevels: ['AN'],
      difficultyMin: 3,
      difficultyMax: 8,
      questionTypes: ['MCQ'],
      keyword: 'antigen',
    });
    expect(sql).toContain('SELECT DISTINCT bloom_level');
    expect(sql).toContain("discipline_code IN ('BB')");
    expect(sql).not.toContain('bloom_level IN');
    expect(sql).not.toContain('difficulty BETWEEN');
    expect(sql).not.toContain('question_type IN');
    expect(sql).not.toContain('ILIKE');
  });

  it('builds variant index and ID-batch queries for deduplicated paging', () => {
    const indexSql = buildVariantIndexQuery(['topics/BB_01.parquet'], {
      ...DEFAULT_FILTERS,
      disciplines: ['BB'],
      sortBy: 'difficulty_desc',
    });
    expect(indexSql).toContain('SELECT\n      id,\n      similar_ids_json');
    expect(indexSql).toContain("discipline_code IN ('BB')");
    expect(indexSql).toContain('ORDER BY difficulty DESC');
    expect(indexSql).not.toContain('LIMIT');

    const rowsSql = buildQuestionsByIdsQuery(['topics/BB_01.parquet'], ['q_1', "q_'2"]);
    expect(rowsSql).toContain("WHERE id IN ('q_1', 'q_''2')");
  });

  it('applies markConstraint includeIds, excludeIds, and includeUnmarked in WHERE clause', () => {
    const emptyInclude = buildWhereClause({
      ...DEFAULT_FILTERS,
      markConstraint: { includeIds: [], excludeIds: ['q_h'] },
    });
    expect(emptyInclude).toContain('1 = 0');
    expect(emptyInclude).toContain("id NOT IN ('q_h')");

    const goodOrUnmarked = buildWhereClause({
      ...DEFAULT_FILTERS,
      markConstraint: {
        includeIds: ['q_1'],
        includeUnmarked: true,
        allMarkedIds: ['q_1', 'q_2'],
        excludeIds: ['q_2'],
      },
    });
    expect(goodOrUnmarked).toContain("(id IN ('q_1') OR id NOT IN ('q_1', 'q_2'))");
    expect(goodOrUnmarked).toContain("id NOT IN ('q_2')");
  });

  it('builds matching IDs query scoped by topic and non-mark filters while ignoring marks', () => {
    const sql = buildMatchingIdsQuery(
      ['topics/BB_01.parquet'],
      {
        ...DEFAULT_FILTERS,
        disciplines: ['BB'],
        bloomLevels: ['AP'],
        difficultyMin: 3,
        difficultyMax: 7,
        marks: ['good'],
        markConstraint: { includeIds: ['q_other'] },
      },
      ['q_1', 'q_2'],
    );
    expect(sql).toContain('SELECT DISTINCT id FROM');
    expect(sql).toContain("discipline_code IN ('BB')");
    expect(sql).toContain("bloom_level IN ('AP')");
    expect(sql).toContain('difficulty BETWEEN 3 AND 7');
    expect(sql).toContain("id IN ('q_1', 'q_2')");
    expect(sql).not.toContain('q_other');
  });

  it('builds bank count facet query ignoring topic scope and bloom levels while keeping keyword', () => {
    const sql = buildBankCountFacetQuery(['topics/BB_01.parquet', 'topics/CH_01.parquet'], {
      ...DEFAULT_FILTERS,
      disciplines: ['BB'],
      bloomLevels: ['RE'],
      keyword: 'hemoglobin',
    });
    expect(sql).toContain('GROUP BY discipline_code, topic_code, ascp_path');
    expect(sql).toContain("ILIKE '%hemoglobin%'");
    expect(sql).not.toContain("discipline_code IN ('BB')");
    expect(sql).not.toContain("bloom_level IN ('RE')");
  });

  it('includes keyword in Bloom facet query when includeKeyword option is true', () => {
    const sql = buildBloomFacetQuery(
      ['topics/CH_01.parquet'],
      { ...DEFAULT_FILTERS, keyword: 'hemoglobin' },
      { includeKeyword: true },
    );
    expect(sql).toContain("ILIKE '%hemoglobin%'");
  });

  it('returns no target shards when EMPTY_BANK_SELECTION sentinel is active', () => {
    const shards = selectTargetShards(MOCK_MANIFEST, {
      disciplines: [],
      topicCodes: [EMPTY_BANK_SELECTION],
      ascpPaths: [],
    });
    expect(shards).toHaveLength(0);
  });

  it('expands misspelled keyword tokens using VocabularyIndex in buildWhereClause', () => {
    const vocab = new VocabularyIndex([
      ['bacillus', 412],
      ['bacilli', 120],
    ]);
    const where = buildWhereClause(
      { ...DEFAULT_FILTERS, keyword: 'baccillus' },
      { vocab },
    );
    expect(where).toContain("ILIKE '%baccillus%'");
    expect(where).toContain("ILIKE '%bacillus%'");
  });

  it('filters shards and WHERE clause by content guidelines', () => {
    const manifestWithGuidelines: ManifestData = {
      ...MOCK_MANIFEST,
      shards: [
        { ...MOCK_MANIFEST.shards[0], guidelineHistogram: { MLT: 50, MLS: 60, BB: 60 } },
        { ...MOCK_MANIFEST.shards[1], guidelineHistogram: { C: 40, SC: 45 } },
      ],
    };

    const shards = selectTargetShards(manifestWithGuidelines, {
      disciplines: [],
      topicCodes: [],
      guidelines: ['MLS'],
    });
    expect(shards.map((s) => s.shardId)).toEqual(['BB_01']);

    const where = buildWhereClause({
      ...DEFAULT_FILTERS,
      guidelines: ['MLS', 'SBB'],
    });
    expect(where).toContain(`guidelines_json ILIKE '%"MLS"%' ESCAPE '\\'`);
    expect(where).toContain(`guidelines_json ILIKE '%"SBB"%' ESCAPE '\\'`);
  });

  it('caps keyword search tokens at MAX_KEYWORD_SEARCH_TOKENS in buildWhereClause', () => {
    const manyTokens = Array.from({ length: MAX_KEYWORD_SEARCH_TOKENS + 8 }, (_, i) => `tok${i + 1}`).join(' ');
    const where = buildWhereClause({ ...DEFAULT_FILTERS, keyword: manyTokens });
    expect(where).toContain("'%tok1%'");
    expect(where).toContain(`'%tok${MAX_KEYWORD_SEARCH_TOKENS}%'`);
    expect(where).not.toContain(`'%tok${MAX_KEYWORD_SEARCH_TOKENS + 1}%'`);
  });
});

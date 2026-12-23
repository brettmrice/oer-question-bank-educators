import { expandSearchToken, type VocabularyIndex } from '@/lib/fuzzySearch';
import type { FilterState, ManifestData, ShardManifest, SortOption } from '@/types/question';

export const EMPTY_BANK_SELECTION = '__NONE__';
export const EMPTY_BLOOM_SELECTION = '__NONE__';
export const MAX_KEYWORD_SEARCH_TOKENS = 12;

let activeSearchVocabulary: VocabularyIndex | null = null;

export function setSearchVocabulary(vocab: VocabularyIndex | null): void {
  activeSearchVocabulary = vocab;
}

export function getSearchVocabulary(): VocabularyIndex | null {
  return activeSearchVocabulary;
}

export function escapeSqlString(value: string): string {
  return value.replace(/\0/g, '').replace(/'/g, "''");
}

export function escapeSqlLike(value: string): string {
  return escapeSqlString(
    value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_'),
  );
}

export function selectTargetShards(
  manifest: ManifestData,
  filters: Pick<FilterState, 'disciplines' | 'topicCodes'> & {
    ascpPaths?: string[];
    guidelines?: string[];
  },
): ShardManifest[] {
  const hasGuidelines = (filters.guidelines?.length ?? 0) > 0;
  const matchesGuideline = (s: ShardManifest): boolean => {
    if (!hasGuidelines) return true;
    if (!s.guidelineHistogram) return true;
    return filters.guidelines!.some((g) => (s.guidelineHistogram?.[g] ?? 0) > 0);
  };

  const hasAscpPaths = (filters.ascpPaths?.length ?? 0) > 0;
  if (!hasAscpPaths) {
    if (filters.topicCodes.length > 0) {
      const allowed = new Set(filters.topicCodes);
      return manifest.shards.filter((s) => allowed.has(s.topicCode) && matchesGuideline(s));
    }
    if (filters.disciplines.length > 0) {
      const allowed = new Set(filters.disciplines);
      return manifest.shards.filter((s) => allowed.has(s.disciplineCode) && matchesGuideline(s));
    }
    return manifest.shards.filter(matchesGuideline);
  }

  const allowedTopics = new Set(filters.topicCodes);
  const allowedDiscs = new Set(filters.disciplines);
  const allowedDiscNames = new Set(
    (filters.ascpPaths ?? [])
      .map((p) => p.split(' > ')[0]?.trim())
      .filter((n): n is string => Boolean(n)),
  );
  return manifest.shards.filter(
    (s) =>
      (allowedTopics.has(s.topicCode) ||
        allowedDiscs.has(s.disciplineCode) ||
        allowedDiscNames.has(s.disciplineName)) &&
      matchesGuideline(s),
  );
}

export function formatParquetSource(parquetPaths: string[]): string {
  if (parquetPaths.length === 0) {
    throw new Error('At least one Parquet shard path is required');
  }
  if (parquetPaths.length === 1) {
    return `read_parquet('${escapeSqlString(parquetPaths[0])}')`;
  }
  const items = parquetPaths.map((p) => `'${escapeSqlString(p)}'`).join(', ');
  return `read_parquet([${items}])`;
}

function buildInClause(column: string, values: string[]): string | null {
  if (values.length === 0) return null;
  const quoted = values.map((v) => `'${escapeSqlString(v)}'`).join(', ');
  return `${column} IN (${quoted})`;
}

export function buildWhereClause(
  filters: FilterState,
  options: {
    excludeHierarchySubLevels?: boolean;
    excludeTopicScope?: boolean;
    excludeKeyword?: boolean;
    vocab?: VocabularyIndex | null;
  } = {},
): string {
  const clauses: string[] = [];

  let ascpPathClause: string | null = null;
  if (!options.excludeHierarchySubLevels && filters.ascpPaths.length > 0) {
    const branchClauses = filters.ascpPaths.map((path) => {
      const exact = `'${escapeSqlString(path)}'`;
      const prefix = `'${escapeSqlLike(path)} > %'`;
      return `(ascp_path = ${exact} OR ascp_path LIKE ${prefix} ESCAPE '\\')`;
    });
    ascpPathClause = `(${branchClauses.join(' OR ')})`;
  }

  if (!options.excludeTopicScope) {
    const discClause = buildInClause('discipline_code', filters.disciplines);
    const topicClause = buildInClause('topic_code', filters.topicCodes);
    if (ascpPathClause && (discClause || topicClause)) {
      const scopeParts = [discClause, topicClause, ascpPathClause].filter(Boolean);
      clauses.push(`(${scopeParts.join(' OR ')})`);
    } else {
      if (discClause) clauses.push(discClause);
      if (topicClause) clauses.push(topicClause);
      if (ascpPathClause) clauses.push(ascpPathClause);
    }
  } else if (ascpPathClause) {
    clauses.push(ascpPathClause);
  }

  if (!options.excludeHierarchySubLevels) {
    const subClause = buildInClause('ascp_subtopic', filters.subtopics);
    if (subClause) clauses.push(subClause);

    const leafClause = buildInClause('leaf_topic', filters.leafTopics);
    if (leafClause) clauses.push(leafClause);
  }

  const bloomClause = buildInClause('bloom_level', filters.bloomLevels);
  if (bloomClause) clauses.push(bloomClause);

  const qTypeClause = buildInClause('question_type', filters.questionTypes);
  if (qTypeClause) clauses.push(qTypeClause);

  if (filters.difficultyMin > 1 || filters.difficultyMax < 10) {
    const minVal = Math.max(1, Math.min(10, Math.floor(filters.difficultyMin)));
    const maxVal = Math.max(minVal, Math.min(10, Math.floor(filters.difficultyMax)));
    clauses.push(`difficulty BETWEEN ${minVal} AND ${maxVal}`);
  }

  if (filters.guidelines.length > 0) {
    const gMatches = filters.guidelines.map((g) => {
      const escaped = escapeSqlLike(JSON.stringify(g).slice(1, -1));
      return `guidelines_json ILIKE '%"${escaped}"%' ESCAPE '\\'`;
    });
    clauses.push(`(${gMatches.join(' OR ')})`);
  }

  if (filters.subsetTags.length > 0) {
    const tagMatches = filters.subsetTags.map((tag) => {
      const escaped = escapeSqlLike(JSON.stringify(tag).slice(1, -1));
      return `subset_tags_json ILIKE '%"${escaped}"%' ESCAPE '\\'`;
    });
    clauses.push(`(${tagMatches.join(' OR ')})`);
  }

  const trimmedKeyword = options.excludeKeyword ? '' : filters.keyword.trim();
  if (trimmedKeyword.length > 0) {
    const activeVocab = options.vocab !== undefined ? options.vocab : activeSearchVocabulary;
    const tokens = trimmedKeyword.split(/\s+/).filter(Boolean).slice(0, MAX_KEYWORD_SEARCH_TOKENS);
    for (const token of tokens) {
      const variants = expandSearchToken(token, activeVocab);
      const variantClauses = variants.map((variant) => {
        const escaped = escapeSqlLike(variant);
        return (
          `(` +
          `question_text ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `objective ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `ascp_path ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `leaf_topic ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `options_json ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `display_id ILIKE '%${escaped}%' ESCAPE '\\' OR ` +
          `id ILIKE '%${escaped}%' ESCAPE '\\'` +
          `)`
        );
      });
      clauses.push(
        variantClauses.length === 1
          ? variantClauses[0]
          : `(${variantClauses.join(' OR ')})`,
      );
    }
  }

  const mc = filters.markConstraint;
  if (mc) {
    if (mc.includeUnmarked) {
      const unmarkedClause =
        mc.allMarkedIds && mc.allMarkedIds.length > 0
          ? `id NOT IN (${mc.allMarkedIds.map((id) => `'${escapeSqlString(id)}'`).join(', ')})`
          : null;
      const includeClause =
        mc.includeIds && mc.includeIds.length > 0
          ? buildInClause('id', mc.includeIds)
          : null;
      if (includeClause && unmarkedClause) {
        clauses.push(`(${includeClause} OR ${unmarkedClause})`);
      } else if (unmarkedClause) {
        clauses.push(unmarkedClause);
      } else if (includeClause) {
        clauses.push(includeClause);
      }
    } else if (mc.includeIds !== undefined) {
      if (mc.includeIds.length === 0) {
        clauses.push('1 = 0');
      } else {
        const inc = buildInClause('id', mc.includeIds);
        if (inc) clauses.push(inc);
      }
    }

    if (mc.excludeIds && mc.excludeIds.length > 0) {
      const quoted = mc.excludeIds.map((id) => `'${escapeSqlString(id)}'`).join(', ');
      clauses.push(`id NOT IN (${quoted})`);
    }
  }

  const bc = filters.benchmarkConstraint;
  if (bc && bc.includeIds !== undefined) {
    if (bc.includeIds.length === 0) {
      clauses.push('1 = 0');
    } else {
      const inc = buildInClause('id', bc.includeIds);
      if (inc) clauses.push(inc);
    }
  }

  return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
}

export function buildOrderByClause(
  sortBy: SortOption,
  benchmarkOrderIds?: string[],
): string {
  switch (sortBy) {
    case 'empirical_hardest':
    case 'empirical_easiest':
    case 'discrimination_asc': {
      if (benchmarkOrderIds && benchmarkOrderIds.length > 0) {
        const cases = benchmarkOrderIds
          .slice(0, 2000)
          .map((id, idx) => `WHEN '${escapeSqlString(id)}' THEN ${idx}`)
          .join(' ');
        return `ORDER BY CASE id ${cases} ELSE 999999 END ASC, difficulty ASC, topic_code ASC, display_id ASC`;
      }
      return 'ORDER BY difficulty ASC, topic_code ASC, display_id ASC';
    }
    case 'difficulty_desc':
      return 'ORDER BY difficulty DESC, topic_code ASC, display_id ASC';
    case 'bloom_asc':
      return (
        "ORDER BY CASE bloom_level WHEN 'RE' THEN 1 WHEN 'UN' THEN 2 WHEN 'AP' THEN 3 WHEN 'AN' THEN 4 ELSE 5 END ASC, " +
        'difficulty ASC, topic_code ASC, display_id ASC'
      );
    case 'bloom_desc':
      return (
        "ORDER BY CASE bloom_level WHEN 'AN' THEN 4 WHEN 'AP' THEN 3 WHEN 'UN' THEN 2 WHEN 'RE' THEN 1 ELSE 0 END DESC, " +
        'difficulty DESC, topic_code ASC, display_id ASC'
      );
    case 'topic_asc':
      return (
        "ORDER BY topic_code ASC, CASE bloom_level WHEN 'RE' THEN 1 WHEN 'UN' THEN 2 WHEN 'AP' THEN 3 WHEN 'AN' THEN 4 ELSE 5 END ASC, " +
        'difficulty ASC, display_id ASC'
      );
    case 'topic_desc':
      return (
        "ORDER BY topic_code DESC, CASE bloom_level WHEN 'RE' THEN 1 WHEN 'UN' THEN 2 WHEN 'AP' THEN 3 WHEN 'AN' THEN 4 ELSE 5 END ASC, " +
        'difficulty ASC, display_id ASC'
      );
    case 'difficulty_asc':
    default:
      return 'ORDER BY difficulty ASC, topic_code ASC, display_id ASC';
  }
}

export function buildQuestionQuery(
  parquetPaths: string[],
  filters: FilterState,
): { countSql: string; rowsSql: string } {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause(filters);
  const orderBy = buildOrderByClause(filters.sortBy, filters.benchmarkConstraint?.sortOrderIds);
  const pageSize = Math.max(1, Math.min(200, Math.floor(filters.pageSize)));
  const page = Math.max(1, Math.floor(filters.page));
  const offset = (page - 1) * pageSize;

  const countSql = `SELECT COUNT(*) AS total FROM ${source} ${where}`;
  const rowsSql = `
    SELECT
      id,
      display_id,
      discipline_code,
      discipline_name,
      topic_code,
      topic_name,
      taxonomic_code,
      ascp_subtopic,
      leaf_topic,
      ascp_path,
      guidelines_json,
      subset_tags_json,
      bloom_level,
      difficulty,
      difficulty_rationale,
      question_type,
      objective,
      question_text,
      options_json,
      hint,
      similar_ids_json,
      source_files_json
    FROM ${source}
    ${where}
    ${orderBy}
    LIMIT ${pageSize} OFFSET ${offset}
  `.trim();

  return { countSql, rowsSql };
}

export function buildVariantIndexQuery(
  parquetPaths: string[],
  filters: FilterState,
): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause(filters);
  const orderBy = buildOrderByClause(filters.sortBy);
  return `
    SELECT
      id,
      similar_ids_json
    FROM ${source}
    ${where}
    ${orderBy}
  `.trim();
}

export function buildQuestionsByIdsQuery(
  parquetPaths: string[],
  ids: string[],
): string {
  if (ids.length === 0) {
    throw new Error('At least one question ID is required');
  }
  const source = formatParquetSource(parquetPaths);
  const inList = ids.map((id) => `'${escapeSqlString(id)}'`).join(', ');
  return `
    SELECT
      id,
      display_id,
      discipline_code,
      discipline_name,
      topic_code,
      topic_name,
      taxonomic_code,
      ascp_subtopic,
      leaf_topic,
      ascp_path,
      guidelines_json,
      subset_tags_json,
      bloom_level,
      difficulty,
      difficulty_rationale,
      question_type,
      objective,
      question_text,
      options_json,
      hint,
      similar_ids_json,
      source_files_json
    FROM ${source}
    WHERE id IN (${inList})
  `.trim();
}

export function buildFacetQuery(parquetPaths: string[], filters: FilterState): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause(filters, { excludeHierarchySubLevels: true });
  return `
    SELECT
      ascp_subtopic,
      leaf_topic,
      COUNT(*) AS cnt
    FROM ${source}
    ${where}
    GROUP BY ascp_subtopic, leaf_topic
    ORDER BY ascp_subtopic ASC, cnt DESC, leaf_topic ASC
  `.trim();
}

export function buildAscpPathFacetQuery(parquetPaths: string[], filters: FilterState): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause(filters, {
    excludeHierarchySubLevels: true,
    excludeTopicScope: true,
  });
  return `
    SELECT
      topic_code,
      ascp_path,
      COUNT(*) AS cnt
    FROM ${source}
    ${where}
    GROUP BY topic_code, ascp_path
    ORDER BY topic_code ASC, MIN(taxonomic_code) ASC, ascp_path ASC
  `.trim();
}

export function buildBloomFacetQuery(
  parquetPaths: string[],
  filters: FilterState,
  options: { includeKeyword?: boolean } = {},
): string {
  const source = formatParquetSource(parquetPaths);
  const topicOnlyFilters: FilterState = {
    ...filters,
    bloomLevels: [],
    difficultyMin: 1,
    difficultyMax: 10,
    questionTypes: [],
    subsetTags: [],
    keyword: options.includeKeyword ? filters.keyword : '',
  };
  const where = buildWhereClause(topicOnlyFilters);
  return `
    SELECT DISTINCT bloom_level
    FROM ${source}
    ${where}
  `.trim();
}

export function buildBankCountFacetQuery(parquetPaths: string[], filters: FilterState): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause(
    {
      ...filters,
      bloomLevels: [],
    },
    {
      excludeHierarchySubLevels: true,
      excludeTopicScope: true,
    },
  );
  return `
    SELECT
      discipline_code,
      topic_code,
      ascp_path,
      COUNT(*)::INTEGER AS cnt
    FROM ${source}
    ${where}
    GROUP BY discipline_code, topic_code, ascp_path
  `.trim();
}

export function buildBloomCountFacetQuery(
  parquetPaths: string[],
  filters: FilterState,
): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause({
    ...filters,
    bloomLevels: [],
  });
  return `
    SELECT bloom_level, COUNT(*)::INTEGER AS cnt
    FROM ${source}
    ${where}
    GROUP BY bloom_level
  `.trim();
}

export function buildMatchingIdsQuery(
  parquetPaths: string[],
  filters: FilterState,
  candidateIds: string[],
): string {
  const source = formatParquetSource(parquetPaths);
  const where = buildWhereClause({
    ...filters,
    marks: [],
    markConstraint: {
      includeIds: candidateIds,
      ...(filters.markConstraint?.excludeIds?.length
        ? { excludeIds: filters.markConstraint.excludeIds }
        : {}),
    },
  });
  return `SELECT DISTINCT id FROM ${source} ${where}`.trim();
}

const QUESTION_COLUMNS = `
  id,
  display_id,
  discipline_code,
  discipline_name,
  topic_code,
  topic_name,
  taxonomic_code,
  ascp_subtopic,
  leaf_topic,
  ascp_path,
  guidelines_json,
  subset_tags_json,
  bloom_level,
  difficulty,
  difficulty_rationale,
  question_type,
  objective,
  question_text,
  options_json,
  hint,
  similar_ids_json,
  source_files_json
`.trim();

function buildFieldLikePredicate(column: string, variants: string[]): string {
  const preds = variants.map(
    (variant) => `${column} ILIKE '%${escapeSqlLike(variant)}%' ESCAPE '\\'`,
  );
  return preds.length === 1 ? preds[0] : `(${preds.join(' OR ')})`;
}

export function buildSemanticCandidateQueries(
  parquetPaths: string[],
  filters: FilterState,
  denseTopIds: string[],
  clinicalTokens: string[],
  maxKeywordCandidates: number | null = null,
): { denseSql: string | null; keywordSql: string | null } {
  const source = formatParquetSource(parquetPaths);
  const baseWhere = buildWhereClause(filters, {
    excludeTopicScope: true,
    excludeKeyword: true,
  });

  let denseSql: string | null = null;
  if (denseTopIds.length > 0) {
    const inList = denseTopIds.map((id) => `'${escapeSqlString(id)}'`).join(', ');
    const denseWhere = baseWhere
      ? `${baseWhere} AND id IN (${inList})`
      : `WHERE id IN (${inList})`;
    denseSql = `SELECT ${QUESTION_COLUMNS} FROM ${source} ${denseWhere}`;
  }

  let keywordSql: string | null = null;
  const tokens = clinicalTokens.slice(0, 6);
  if (tokens.length > 0) {
    const hitParts: string[] = [];
    const scoreParts: string[] = [];
    for (const tok of tokens) {
      const variants = expandSearchToken(tok, activeSearchVocabulary);
      const topicPred = `(${buildFieldLikePredicate('leaf_topic', variants)} OR ${buildFieldLikePredicate('ascp_path', variants)})`;
      const stemPred = buildFieldLikePredicate('question_text', variants);
      const objectivePred = buildFieldLikePredicate('objective', variants);
      const optionsPred = buildFieldLikePredicate('options_json', variants);
      const anyPred = `(${stemPred} OR ${topicPred} OR ${objectivePred} OR ${optionsPred})`;
      hitParts.push(`CASE WHEN ${anyPred} THEN 1 ELSE 0 END`);
      scoreParts.push(
        `(CASE WHEN ${topicPred} THEN 4 ELSE 0 END + ` +
          `CASE WHEN ${stemPred} THEN 4 ELSE 0 END + ` +
          `CASE WHEN ${objectivePred} THEN 3 ELSE 0 END + ` +
          `CASE WHEN ${optionsPred} THEN 1 ELSE 0 END)`,
      );
    }
    const hitExpr = hitParts.join(' + ');
    const scoreExpr = scoreParts.join(' + ');
    const limitClause =
      maxKeywordCandidates != null && maxKeywordCandidates > 0
        ? `\n      LIMIT ${Math.max(1, Math.floor(maxKeywordCandidates))}`
        : '';
    keywordSql = `
      SELECT ${QUESTION_COLUMNS}, kw_hits, kw_score
      FROM (
        SELECT
          *,
          ROW_NUMBER() OVER (
            PARTITION BY kw_hits, kw_score, discipline_code
            ORDER BY topic_code ASC, id ASC
          ) AS disc_tier_rank
        FROM (
          SELECT ${QUESTION_COLUMNS}, (${hitExpr}) AS kw_hits, (${scoreExpr}) AS kw_score
          FROM ${source}
          ${baseWhere}
        ) AS kw_scored
        WHERE kw_hits > 0
      ) AS kw_ranked
      ORDER BY kw_hits DESC, kw_score DESC, disc_tier_rank ASC, discipline_code ASC, topic_code ASC, id ASC${limitClause}
    `.trim();
  }

  return { denseSql, keywordSql };
}

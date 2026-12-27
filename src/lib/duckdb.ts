import type * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

import { getRemixedQuestionsByIds } from '@/lib/remixStore';
import type { AdaptivePoolItem } from '@/lib/adaptiveEngine';
import { loadOrFetchParquetShard } from '@/lib/shardCache';
import {
  buildAscpPathFacetQuery,
  buildBankCountFacetQuery,
  buildBloomCountFacetQuery,
  buildBloomFacetQuery,
  buildMatchingIdsQuery,
  buildOrderByClause,
  buildQuestionsByIdsQuery,
  buildSemanticCandidateQueries,
  buildVariantIndexQuery,
  buildWhereClause,
  escapeSqlLike,
  escapeSqlString,
  formatParquetSource,
  selectTargetShards,
} from '@/lib/queryBuilder';
import { getDataBaseUrl } from '@/config/dataSource';
import {
  buildQuestionRanges,
  groupVariantItemsWithCounts,
  type QuestionRange,
} from '@/lib/variantGrouping';
import type {
  AdaptivePoolScopeFilter,
  AscpPathFacet,
  FilterState,
  ManifestData,
  QuestionOption,
  QuestionRecord,
  ShardManifest,
} from '@/types/question';

let dbInitPromise: Promise<{ db: duckdb.AsyncDuckDB; conn: duckdb.AsyncDuckDBConnection }> | null = null;
export const MAX_REGISTERED_PARQUET_SHARDS = 128;
const registeredShards = new Map<string, string>();
const inFlightRegistrations = new Map<string, Promise<void>>();
const activeShardReaders = new Map<string, number>();

export function resetRegisteredShardsCache(): void {
  registeredShards.clear();
  inFlightRegistrations.clear();
  activeShardReaders.clear();
}

function acquireShardLeases(shards: ShardManifest[]): () => void {
  const paths = Array.from(new Set(shards.map((s) => s.parquet.path)));
  for (const p of paths) {
    activeShardReaders.set(p, (activeShardReaders.get(p) ?? 0) + 1);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const p of paths) {
      const next = (activeShardReaders.get(p) ?? 0) - 1;
      if (next <= 0) {
        activeShardReaders.delete(p);
      } else {
        activeShardReaders.set(p, next);
      }
    }
  };
}

export async function getDuckDB(): Promise<{
  db: duckdb.AsyncDuckDB;
  conn: duckdb.AsyncDuckDBConnection;
}> {
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      const duckdbMod = await import('@duckdb/duckdb-wasm');
      const manualBundles: duckdb.DuckDBBundles = {
        mvp: {
          mainModule: duckdb_wasm,
          mainWorker: mvp_worker,
        },
        eh: {
          mainModule: duckdb_wasm_eh,
          mainWorker: eh_worker,
        },
      };
      const bundle = await duckdbMod.selectBundle(manualBundles);
      const worker = new Worker(bundle.mainWorker!);
      const logger = new duckdbMod.VoidLogger();
      const db = new duckdbMod.AsyncDuckDB(logger, worker);
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
      const conn = await db.connect();
      return { db, conn };
    })().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

export async function ensureShardsRegistered(
  db: duckdb.AsyncDuckDB,
  shards: ShardManifest[],
): Promise<void> {
  return ensureShardsRegisteredWithProgress(db, shards);
}

const MAX_CONCURRENT_SHARD_REGISTRATIONS = 8;

export async function ensureShardsRegisteredWithProgress(
  db: duckdb.AsyncDuckDB,
  shards: ShardManifest[],
  onProgress?: (loaded: number, total: number, shardId: string) => void,
): Promise<void> {
  const total = shards.length;
  let loaded = 0;
  const uncachedTasks: Array<() => Promise<void>> = [];

  for (const shard of shards) {
    const key = shard.parquet.path;
    const versionKey = `${getDataBaseUrl()}::${key}::${shard.parquet.sha256}`;
    if (registeredShards.has(versionKey)) {
      registeredShards.delete(versionKey);
      registeredShards.set(versionKey, key);
      loaded += 1;
      onProgress?.(loaded, total, shard.shardId);
      continue;
    }

    uncachedTasks.push(async () => {
      let regPromise = inFlightRegistrations.get(versionKey);
      if (!regPromise) {
        regPromise = (async () => {
          const buffer = await loadOrFetchParquetShard(shard);
          await db.registerFileBuffer(key, buffer);
          registeredShards.delete(versionKey);
          registeredShards.set(versionKey, key);
        })().finally(() => {
          inFlightRegistrations.delete(versionKey);
        });
        inFlightRegistrations.set(versionKey, regPromise);
      }
      await regPromise;
      loaded += 1;
      onProgress?.(loaded, total, shard.shardId);
    });
  }

  if (uncachedTasks.length > 0) {
    const workerCount = Math.min(MAX_CONCURRENT_SHARD_REGISTRATIONS, uncachedTasks.length);
    let cursor = 0;
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < uncachedTasks.length) {
        const nextIdx = cursor;
        cursor += 1;
        await uncachedTasks[nextIdx]();
      }
    });
    await Promise.all(workers);
  }

  if (registeredShards.size > MAX_REGISTERED_PARQUET_SHARDS) {
    const pinnedVersionKeys = new Set(
      shards.map((s) => `${getDataBaseUrl()}::${s.parquet.path}::${s.parquet.sha256}`),
    );
    const evictable: Array<[string, string]> = [];
    for (const [verKey, filePath] of registeredShards.entries()) {
      if (registeredShards.size - evictable.length <= MAX_REGISTERED_PARQUET_SHARDS) break;
      if (!pinnedVersionKeys.has(verKey) && (activeShardReaders.get(filePath) ?? 0) === 0) {
        evictable.push([verKey, filePath]);
      }
    }
    for (const [verKey, filePath] of evictable) {
      registeredShards.delete(verKey);
      const stillReferenced = Array.from(registeredShards.values()).includes(filePath);
      if (!stillReferenced && typeof db.dropFile === 'function') {
        await db.dropFile(filePath).catch(() => {});
      }
    }
  }
}

interface ArrowColumnLike {
  get(index: number): unknown;
}

function getArrowCol(table: unknown, name: string): ArrowColumnLike | null {
  if (!table || typeof table !== 'object') return null;
  const maybeGetChild = (table as { getChild?: (col: string) => ArrowColumnLike | null }).getChild;
  if (typeof maybeGetChild !== 'function') return null;
  return maybeGetChild.call(table, name) ?? null;
}

function normalizeTautologicalBloomFilters(
  shards: ShardManifest[],
  filters: FilterState,
): FilterState {
  if (filters.bloomLevels.length === 0 || filters.bloomLevels.includes('__NONE__')) {
    return filters;
  }
  if (shards.length === 0) return filters;
  const selected = new Set(filters.bloomLevels);
  for (const shard of shards) {
    const hist = shard.bloomHistogram;
    if (!hist || Object.keys(hist).length === 0) return filters;
    for (const [code, cnt] of Object.entries(hist)) {
      if (cnt > 0 && !selected.has(code)) {
        return filters;
      }
    }
  }
  return { ...filters, bloomLevels: [] };
}

function safeParseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapRowToQuestion(row: Record<string, unknown>): QuestionRecord {
  return {
    id: String(row.id ?? ''),
    displayId: String(row.display_id ?? ''),
    disciplineCode: String(row.discipline_code ?? ''),
    disciplineName: String(row.discipline_name ?? ''),
    topicCode: String(row.topic_code ?? ''),
    topicName: String(row.topic_name ?? ''),
    taxonomicCode: String(row.taxonomic_code ?? ''),
    ascpSubtopic: String(row.ascp_subtopic ?? ''),
    leafTopic: String(row.leaf_topic ?? ''),
    ascpPath: String(row.ascp_path ?? ''),
    guidelines: safeParseJsonArray<string>(row.guidelines_json),
    subsetTags: safeParseJsonArray<string>(row.subset_tags_json),
    bloomLevel: String(row.bloom_level ?? ''),
    difficulty: Number(row.difficulty ?? 5),
    difficultyRationale: String(row.difficulty_rationale ?? ''),
    questionType: String(row.question_type ?? 'MC'),
    objective: String(row.objective ?? ''),
    questionText: String(row.question_text ?? ''),
    options: safeParseJsonArray<QuestionOption>(row.options_json),
    hint: String(row.hint ?? ''),
    similarIds: safeParseJsonArray<string>(row.similar_ids_json),
    sourceFiles: safeParseJsonArray<string>(row.source_files_json),
  };
}

interface CachedVariantGroupIndex {
  representativeIds: string[];
  groupCounts: number[];
  variantIdsByIndex: string[][];
  rawTotal: number;
}

const MAX_VARIANT_INDEX_CACHE_ENTRIES = 12;
const variantGroupIndexCache = new Map<string, CachedVariantGroupIndex>();

function getCachedVariantGroupIndex(cacheKey: string): CachedVariantGroupIndex | undefined {
  const cached = variantGroupIndexCache.get(cacheKey);
  if (!cached) return undefined;
  variantGroupIndexCache.delete(cacheKey);
  variantGroupIndexCache.set(cacheKey, cached);
  return cached;
}

function setCachedVariantGroupIndex(cacheKey: string, entry: CachedVariantGroupIndex): void {
  if (variantGroupIndexCache.has(cacheKey)) {
    variantGroupIndexCache.delete(cacheKey);
  } else if (variantGroupIndexCache.size >= MAX_VARIANT_INDEX_CACHE_ENTRIES) {
    const oldestKey = variantGroupIndexCache.keys().next().value;
    if (oldestKey !== undefined) {
      variantGroupIndexCache.delete(oldestKey);
    }
  }
  variantGroupIndexCache.set(cacheKey, entry);
}

export async function queryQuestions(
  manifest: ManifestData,
  filters: FilterState,
): Promise<{
  total: number;
  rawTotal: number;
  items: QuestionRecord[];
  questionRanges: Record<string, QuestionRange>;
  selectedVariantIdsByRep: Record<string, string[]>;
  shardsQueried: number;
  elapsedMs: number;
}> {
  const start = performance.now();
  const targetShards = selectTargetShards(manifest, filters);
  if (targetShards.length === 0) {
    return {
      total: 0,
      rawTotal: 0,
      items: [],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 0,
      elapsedMs: 0,
    };
  }

  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(targetShards);
  try {
    await ensureShardsRegistered(db, targetShards);

    const parquetPaths = targetShards.map((s) => s.parquet.path);
    const queryFilters = normalizeTautologicalBloomFilters(targetShards, filters);
    const orderBy = buildOrderByClause(
      queryFilters.sortBy,
      queryFilters.benchmarkConstraint?.sortOrderIds,
    );
    const cacheKey = JSON.stringify({
      parquetPaths,
      where: buildWhereClause(queryFilters),
      orderBy,
    });

    const pageSize = Math.max(1, Math.min(200, Math.floor(filters.pageSize)));
    const page = Math.max(1, Math.floor(filters.page));
    const offset = (page - 1) * pageSize;

    // Fast SQL pagination path when the corpus has zero variant siblings (each row is its own group).
    if ((manifest.questionsWithSiblings ?? 1) === 0) {
      const source = formatParquetSource(parquetPaths);
      const where = buildWhereClause(queryFilters);
      const countTable = await conn.query(`SELECT COUNT(*) AS cnt FROM ${source} ${where}`.trim());
      const countRows = countTable.toArray();
      const totalExact =
        countRows.length > 0 ? Number((countRows[0].toJSON() as { cnt?: unknown }).cnt ?? 0) : 0;
      if (totalExact === 0 || offset >= totalExact) {
        return {
          total: totalExact,
          rawTotal: totalExact,
          items: [],
          questionRanges: {},
          selectedVariantIdsByRep: {},
          shardsQueried: targetShards.length,
          elapsedMs: Math.round(performance.now() - start),
        };
      }
      const pageTable = await conn.query(
        `SELECT id, display_id, discipline_code, discipline_name, topic_code, topic_name,
                taxonomic_code, ascp_subtopic, leaf_topic, ascp_path, guidelines_json,
                subset_tags_json, bloom_level, difficulty, difficulty_rationale,
                question_type, objective, question_text, options_json, hint,
                similar_ids_json, source_files_json
         FROM ${source} ${where} ${orderBy} LIMIT ${pageSize} OFFSET ${offset}`.trim(),
      );
      const items = pageTable
        .toArray()
        .map((r) => mapRowToQuestion(r.toJSON() as Record<string, unknown>));
      const pageIdsFast = items.map((q) => q.id);
      const questionRanges = buildQuestionRanges(
        pageIdsFast,
        pageIdsFast.map(() => 1),
        offset + 1,
      );
      const selectedVariantIdsByRep: Record<string, string[]> = {};
      for (const id of pageIdsFast) selectedVariantIdsByRep[id] = [];
      return {
        total: totalExact,
        rawTotal: totalExact,
        items,
        questionRanges,
        selectedVariantIdsByRep,
        shardsQueried: targetShards.length,
        elapsedMs: Math.round(performance.now() - start),
      };
    }

    let cachedIndex = getCachedVariantGroupIndex(cacheKey);
    if (!cachedIndex) {
      const indexSql = buildVariantIndexQuery(parquetPaths, queryFilters);
      const indexTable = await conn.query(indexSql);
      const idCol = getArrowCol(indexTable, 'id');
      const simCol = getArrowCol(indexTable, 'similar_ids_json');

      let groupedEntries: Array<{ item: number; count: number; variantIds: string[] }>;
      if (idCol && simCol && typeof indexTable.numRows === 'number') {
        const nRows = indexTable.numRows;
        const ids = Array.from<string>({ length: nRows });
        const sims = Array.from<string[]>({ length: nRows });
        for (let i = 0; i < nRows; i += 1) {
          ids[i] = String(idCol.get(i) ?? '');
          const raw = simCol.get(i);
          sims[i] =
            typeof raw !== 'string' || raw.length === 0 || raw === '[]'
              ? []
              : safeParseJsonArray<string>(raw);
        }
        groupedEntries = groupVariantItemsWithCounts(
          ids.map((_id, idx) => idx),
          (idx) => ids[idx],
          (idx) => sims[idx],
        );
        const groupCounts = groupedEntries.map((entry) => entry.count);
        const variantIdsByIndex = groupedEntries.map((entry) => entry.variantIds);
        cachedIndex = {
          representativeIds: groupedEntries.map((entry) => ids[entry.item]),
          groupCounts,
          variantIdsByIndex,
          rawTotal: groupCounts.reduce((sum, c) => sum + c, 0),
        };
      } else {
        const indexRows = indexTable.toArray().map((r) => r.toJSON() as Record<string, unknown>);
        const fallbackEntries = groupVariantItemsWithCounts(
          indexRows,
          (row) => String(row.id ?? ''),
          (row) => {
            const raw = row.similar_ids_json;
            if (typeof raw !== 'string' || raw.length === 0 || raw === '[]') {
              return [];
            }
            return safeParseJsonArray<string>(raw);
          },
        );
        const groupCounts = fallbackEntries.map((entry) => entry.count);
        const variantIdsByIndex = fallbackEntries.map((entry) => entry.variantIds);
        cachedIndex = {
          representativeIds: fallbackEntries.map((entry) => String(entry.item.id ?? '')),
          groupCounts,
          variantIdsByIndex,
          rawTotal: groupCounts.reduce((sum, c) => sum + c, 0),
        };
      }
      setCachedVariantGroupIndex(cacheKey, cachedIndex);
    }

    const { representativeIds, groupCounts, variantIdsByIndex, rawTotal } = cachedIndex;
    const getGroupCount = (index: number): number => groupCounts[index] ?? 1;
    const total = representativeIds.length;
    if (total === 0) {
      return {
        total: 0,
        rawTotal,
        items: [],
        questionRanges: {},
        selectedVariantIdsByRep: {},
        shardsQueried: targetShards.length,
        elapsedMs: Math.round(performance.now() - start),
      };
    }

    const pageIds = representativeIds.slice(offset, offset + pageSize);

    if (pageIds.length === 0) {
      return {
        total,
        rawTotal,
        items: [],
        questionRanges: {},
        selectedVariantIdsByRep: {},
        shardsQueried: targetShards.length,
        elapsedMs: Math.round(performance.now() - start),
      };
    }

    let pageStartPosition = 1;
    for (let i = 0; i < offset; i += 1) {
      pageStartPosition += getGroupCount(i);
    }
    const pageCounts = pageIds.map((_id, idx) => getGroupCount(offset + idx));
    const questionRanges = buildQuestionRanges(pageIds, pageCounts, pageStartPosition);
    const selectedVariantIdsByRep: Record<string, string[]> = {};
    for (let idx = 0; idx < pageIds.length; idx += 1) {
      selectedVariantIdsByRep[pageIds[idx]] = variantIdsByIndex[offset + idx] ?? [];
    }

    const rowsSql = buildQuestionsByIdsQuery(parquetPaths, pageIds);
    const rowsTable = await conn.query(rowsSql);
    const byId = new Map<string, QuestionRecord>();
    for (const r of rowsTable.toArray()) {
      const q = mapRowToQuestion(r.toJSON() as Record<string, unknown>);
      byId.set(q.id, q);
    }
    const items = pageIds
      .map((id) => byId.get(id))
      .filter((q): q is QuestionRecord => q !== undefined);

    return {
      total,
      rawTotal,
      items,
      questionRanges,
      selectedVariantIdsByRep,
      shardsQueried: targetShards.length,
      elapsedMs: Math.round(performance.now() - start),
    };
  } finally {
    releaseLeases();
  }
}

export async function queryCandidateQuestionsForBuilder(
  manifest: ManifestData,
  filters: FilterState,
  limit = 400,
): Promise<QuestionRecord[]> {
  const targetShards = selectTargetShards(manifest, filters);
  if (targetShards.length === 0) return [];
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(targetShards);
  try {
    await ensureShardsRegistered(db, targetShards);
    const source = formatParquetSource(targetShards.map((s) => s.parquet.path));
    const where = buildWhereClause({ ...filters, keyword: '' });
    const safeLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
    const sql = `
      SELECT
        id, display_id, discipline_code, discipline_name, topic_code, topic_name,
        taxonomic_code, ascp_subtopic, leaf_topic, ascp_path, guidelines_json,
        subset_tags_json, bloom_level, difficulty, difficulty_rationale,
        question_type, objective, question_text, options_json, hint,
        similar_ids_json, source_files_json
      FROM ${source}
      ${where}
      ORDER BY RANDOM()
      LIMIT ${safeLimit}
    `.trim();
    const table = await conn.query(sql);
    return table.toArray().map((r) => mapRowToQuestion(r.toJSON() as Record<string, unknown>));
  } finally {
    releaseLeases();
  }
}

export async function queryAscpPathFacets(
  shards: ShardManifest[],
  filters: FilterState,
): Promise<AscpPathFacet[]> {
  if (shards.length === 0) {
    return [];
  }
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(shards);
  try {
    await ensureShardsRegistered(db, shards);

    const sql = buildAscpPathFacetQuery(
      shards.map((s) => s.parquet.path),
      filters,
    );
    const table = await conn.query(sql);
    return table.toArray().map((r) => {
      const obj = r.toJSON() as Record<string, unknown>;
      return {
        topicCode: String(obj.topic_code ?? ''),
        ascpPath: String(obj.ascp_path ?? ''),
        count: Number(obj.cnt ?? 0),
      };
    });
  } finally {
    releaseLeases();
  }
}

const BLOOM_LEVEL_ORDER = ['RE', 'UN', 'AP', 'AN'] as const;

export async function queryAvailableBloomLevels(
  shards: ShardManifest[],
  filters: FilterState,
  options: { includeKeyword?: boolean } = {},
): Promise<string[]> {
  if (shards.length === 0) {
    return [];
  }
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(shards);
  try {
    await ensureShardsRegistered(db, shards);

    const sql = buildBloomFacetQuery(
      shards.map((s) => s.parquet.path),
      filters,
      options,
    );
    const table = await conn.query(sql);
    const present = new Set(
      table.toArray().map((r) => String((r.toJSON() as Record<string, unknown>).bloom_level ?? '').trim()),
    );
    return BLOOM_LEVEL_ORDER.filter((code) => present.has(code));
  } finally {
    releaseLeases();
  }
}

export async function queryBloomCounts(
  shards: ShardManifest[],
  filters: FilterState,
): Promise<Record<string, number>> {
  if (shards.length === 0) {
    return {};
  }
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(shards);
  try {
    await ensureShardsRegistered(db, shards);

    const sql = buildBloomCountFacetQuery(
      shards.map((s) => s.parquet.path),
      filters,
    );
    const table = await conn.query(sql);
    const counts: Record<string, number> = {};
    for (const row of table.toArray()) {
      const obj = row.toJSON() as Record<string, unknown>;
      const code = String(obj.bloom_level ?? '').trim();
      if (code) {
        counts[code] = Number(obj.cnt ?? 0);
      }
    }
    return counts;
  } finally {
    releaseLeases();
  }
}

export async function queryKeywordBankCounts(
  shards: ShardManifest[],
  filters: FilterState,
): Promise<{
  byDiscipline: Map<string, number>;
  byTopicCode: Map<string, number>;
  byAscpPath: Map<string, number>;
}> {
  const byDiscipline = new Map<string, number>();
  const byTopicCode = new Map<string, number>();
  const byAscpPath = new Map<string, number>();
  if (shards.length === 0) {
    return { byDiscipline, byTopicCode, byAscpPath };
  }
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(shards);
  try {
    await ensureShardsRegistered(db, shards);

    const sql = buildBankCountFacetQuery(
      shards.map((s) => s.parquet.path),
      filters,
    );
    const table = await conn.query(sql);
    for (const r of table.toArray()) {
      const obj = r.toJSON() as Record<string, unknown>;
      const discCode = String(obj.discipline_code ?? '').trim();
      const topicCode = String(obj.topic_code ?? '').trim();
      const ascpPath = String(obj.ascp_path ?? '').trim();
      const cnt = Number(obj.cnt ?? 0);
      if (cnt <= 0) continue;
      if (discCode) {
        byDiscipline.set(discCode, (byDiscipline.get(discCode) ?? 0) + cnt);
      }
      if (topicCode) {
        byTopicCode.set(topicCode, (byTopicCode.get(topicCode) ?? 0) + cnt);
      }
      if (ascpPath) {
        const segs = ascpPath
          .split(' > ')
          .map((s) => s.trim())
          .filter(Boolean);
        for (let i = 1; i <= segs.length; i++) {
          const prefix = segs.slice(0, i).join(' > ');
          byAscpPath.set(prefix, (byAscpPath.get(prefix) ?? 0) + cnt);
        }
      }
    }
    return { byDiscipline, byTopicCode, byAscpPath };
  } finally {
    releaseLeases();
  }
}

export async function queryMatchingQuestionIds(
  shards: ShardManifest[],
  filters: FilterState,
  candidateIds: string[],
): Promise<Set<string>> {
  if (shards.length === 0 || candidateIds.length === 0) {
    return new Set();
  }
  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(shards);
  try {
    await ensureShardsRegistered(db, shards);

    const sql = buildMatchingIdsQuery(
      shards.map((s) => s.parquet.path),
      filters,
      candidateIds,
    );
    const table = await conn.query(sql);
    return new Set(
      table.toArray().map((r) => String((r.toJSON() as Record<string, unknown>).id ?? '')),
    );
  } finally {
    releaseLeases();
  }
}

export function resolveCandidateShards(
  manifest: ManifestData,
  hints?: {
    topicCodes?: Iterable<string>;
    disciplineCodes?: Iterable<string>;
  },
): ShardManifest[] | undefined {
  if (!hints) return undefined;
  const topicSet = new Set<string>();
  if (hints.topicCodes) {
    for (const t of hints.topicCodes) {
      if (t) topicSet.add(t);
    }
  }
  const discSet = new Set<string>();
  if (hints.disciplineCodes) {
    for (const d of hints.disciplineCodes) {
      if (d) discSet.add(d);
    }
  }
  if (topicSet.size === 0 && discSet.size === 0) {
    return undefined;
  }
  const matched = manifest.shards.filter(
    (s) => topicSet.has(s.topicCode) || discSet.has(s.disciplineCode),
  );
  return matched.length > 0 && matched.length < manifest.shards.length ? matched : undefined;
}

export async function fetchQuestionsByIds(
  manifest: ManifestData,
  ids: string[],
  candidateShards?: ShardManifest[],
): Promise<QuestionRecord[]> {
  if (ids.length === 0) return [];

  const localRemixes = await getRemixedQuestionsByIds(ids);
  const foundMap = new Map<string, QuestionRecord>(localRemixes.map((q) => [q.id, q]));
  const remainingFromBank = ids.filter((id) => !foundMap.has(id));
  if (remainingFromBank.length === 0) {
    return ids.map((id) => foundMap.get(id)).filter((q): q is QuestionRecord => q !== undefined);
  }

  const { db, conn } = await getDuckDB();

  const searchShards =
    candidateShards && candidateShards.length > 0 ? candidateShards : manifest.shards;

  const queryBatch = async (shards: ShardManifest[], remainingIds: string[]): Promise<QuestionRecord[]> => {
    if (shards.length === 0 || remainingIds.length === 0) return [];
    const releaseLeases = acquireShardLeases(shards);
    try {
      await ensureShardsRegistered(db, shards);
      const source = formatParquetSource(shards.map((s) => s.parquet.path));
      const inList = remainingIds.map((id) => `'${escapeSqlString(id)}'`).join(', ');
      const sql = `
        SELECT
          id, display_id, discipline_code, discipline_name, topic_code, topic_name,
          taxonomic_code, ascp_subtopic, leaf_topic, ascp_path, guidelines_json, subset_tags_json,
          bloom_level, difficulty, difficulty_rationale, question_type, objective,
          question_text, options_json, hint, similar_ids_json, source_files_json
        FROM ${source}
        WHERE id IN (${inList})
      `.trim();
      const res = await conn.query(sql);
      return res.toArray().map((r) => mapRowToQuestion(r.toJSON() as Record<string, unknown>));
    } finally {
      releaseLeases();
    }
  };

  const found = await queryBatch(searchShards, remainingFromBank);
  for (const q of found) {
    foundMap.set(q.id, q);
  }

  // If any requested sibling IDs live in another topic shard, probe same-discipline shards first
  // before falling back to scanning the remaining bank.
  let missingIds = remainingFromBank.filter((id) => !foundMap.has(id));
  if (missingIds.length > 0 && candidateShards && candidateShards.length < manifest.shards.length) {
    const searchedSet = new Set(searchShards.map((s) => s.shardId));
    const candidateDiscs = new Set(searchShards.map((s) => s.disciplineCode));
    const sameDiscShards = manifest.shards.filter(
      (s) => !searchedSet.has(s.shardId) && candidateDiscs.has(s.disciplineCode),
    );
    if (sameDiscShards.length > 0) {
      const sameDiscExtra = await queryBatch(sameDiscShards, missingIds);
      for (const q of sameDiscExtra) {
        foundMap.set(q.id, q);
      }
      for (const s of sameDiscShards) {
        searchedSet.add(s.shardId);
      }
      missingIds = remainingFromBank.filter((id) => !foundMap.has(id));
    }

    if (missingIds.length > 0) {
      const restShards = manifest.shards.filter((s) => !searchedSet.has(s.shardId));
      const extra = await queryBatch(restShards, missingIds);
      for (const q of extra) {
        foundMap.set(q.id, q);
      }
    }
  }

  return ids.map((id) => foundMap.get(id)).filter((q): q is QuestionRecord => q !== undefined);
}

export const DEFAULT_MAX_KEYWORD_CANDIDATES = 800;

export async function querySemanticCandidates(
  manifest: ManifestData,
  activeShardIds: string[],
  filters: FilterState,
  denseTopIds: string[],
  clinicalTokens: string[],
  onBatch?: (batchQuestions: QuestionRecord[]) => void,
  options?: { maxKeywordCandidates?: number | null },
): Promise<QuestionRecord[]> {
  if (activeShardIds.length === 0) return [];
  const activeSet = new Set(activeShardIds);
  const shards = manifest.shards.filter((s) => activeSet.has(s.shardId));
  if (shards.length === 0) return [];

  const maxKeywordCandidates =
    options?.maxKeywordCandidates === undefined
      ? DEFAULT_MAX_KEYWORD_CANDIDATES
      : options.maxKeywordCandidates;

  const { db, conn } = await getDuckDB();

  if (!onBatch) {
    const releaseLeases = acquireShardLeases(shards);
    try {
      await ensureShardsRegistered(db, shards);

      const { denseSql, keywordSql } = buildSemanticCandidateQueries(
        shards.map((s) => s.parquet.path),
        filters,
        denseTopIds,
        clinicalTokens,
        maxKeywordCandidates,
      );

      const byId = new Map<string, QuestionRecord>();
      if (denseSql) {
        const denseTable = await conn.query(denseSql);
        for (const r of denseTable.toArray()) {
          const q = mapRowToQuestion(r.toJSON() as Record<string, unknown>);
          byId.set(q.id, q);
        }
      }
      if (keywordSql) {
        const kwTable = await conn.query(keywordSql);
        for (const r of kwTable.toArray()) {
          const q = mapRowToQuestion(r.toJSON() as Record<string, unknown>);
          if (!byId.has(q.id)) {
            byId.set(q.id, q);
          }
        }
      }

      return Array.from(byId.values());
    } finally {
      releaseLeases();
    }
  }

  // Group shards by discipline in manifest order, splitting large disciplines into chunks of up to 4
  const MAX_BATCH_SIZE = 4;
  const byDiscipline = new Map<string, ShardManifest[]>();
  for (const shard of shards) {
    const existing = byDiscipline.get(shard.disciplineCode);
    if (existing) {
      existing.push(shard);
    } else {
      byDiscipline.set(shard.disciplineCode, [shard]);
    }
  }

  const batches: ShardManifest[][] = [];
  for (const discShards of byDiscipline.values()) {
    for (let i = 0; i < discShards.length; i += MAX_BATCH_SIZE) {
      batches.push(discShards.slice(i, i + MAX_BATCH_SIZE));
    }
  }

  const byId = new Map<string, QuestionRecord>();
  for (const batchShards of batches) {
    const releaseLeases = acquireShardLeases(batchShards);
    const batchNew: QuestionRecord[] = [];
    try {
      await ensureShardsRegistered(db, batchShards);

      const { denseSql, keywordSql } = buildSemanticCandidateQueries(
        batchShards.map((s) => s.parquet.path),
        filters,
        denseTopIds,
        clinicalTokens,
        maxKeywordCandidates,
      );

      if (denseSql) {
        const denseTable = await conn.query(denseSql);
        for (const r of denseTable.toArray()) {
          const q = mapRowToQuestion(r.toJSON() as Record<string, unknown>);
          if (!byId.has(q.id)) {
            byId.set(q.id, q);
            batchNew.push(q);
          }
        }
      }
      if (keywordSql) {
        const kwTable = await conn.query(keywordSql);
        for (const r of kwTable.toArray()) {
          const q = mapRowToQuestion(r.toJSON() as Record<string, unknown>);
          if (!byId.has(q.id)) {
            byId.set(q.id, q);
            batchNew.push(q);
          }
        }
      }
    } finally {
      releaseLeases();
    }

    if (batchNew.length > 0) {
      onBatch(batchNew);
      await Promise.resolve();
    }
  }

  return Array.from(byId.values());
}

export async function queryAdaptivePoolIndex(
  manifest: ManifestData,
  allowedDisciplines: string[],
  onProgress?: (loaded: number, total: number, shardId: string) => void,
  options?: {
    guidelineCode?: string;
    bucketByTopic?: Record<string, string>;
    scopeFilter?: AdaptivePoolScopeFilter;
  },
): Promise<{
  items: AdaptivePoolItem[];
  shardsByTopic: Map<string, ShardManifest>;
}> {
  const allowedSet = new Set(allowedDisciplines);
  const guidelineCode = options?.guidelineCode?.trim();
  const scopeFilter = options?.scopeFilter;
  const scopeTopicSet =
    scopeFilter?.topicCodes && scopeFilter.topicCodes.length > 0
      ? new Set(scopeFilter.topicCodes)
      : null;
  const targetShards = manifest.shards.filter((s) => {
    if (!allowedSet.has(s.disciplineCode)) return false;
    if (scopeTopicSet && !scopeTopicSet.has(s.topicCode)) return false;
    if (guidelineCode && s.guidelineHistogram) {
      return (s.guidelineHistogram[guidelineCode] ?? 0) > 0;
    }
    return true;
  });
  const shardsByTopic = new Map<string, ShardManifest>();
  for (const s of targetShards) {
    shardsByTopic.set(s.topicCode, s);
  }
  if (targetShards.length === 0) {
    return { items: [], shardsByTopic };
  }

  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(targetShards);
  try {
    await ensureShardsRegisteredWithProgress(db, targetShards, onProgress);

    const source = formatParquetSource(targetShards.map((s) => s.parquet.path));
    const whereClauses: string[] = [];
    if (guidelineCode) {
      whereClauses.push(
        `guidelines_json ILIKE '%"${escapeSqlLike(guidelineCode.replace(/"/g, '\\"'))}"%' ESCAPE '\\'`,
      );
    }
    if (scopeFilter?.ascpPathPrefix) {
      const exact = escapeSqlString(scopeFilter.ascpPathPrefix);
      const prefix = escapeSqlLike(scopeFilter.ascpPathPrefix);
      whereClauses.push(`(ascp_path = '${exact}' OR ascp_path LIKE '${prefix} > %' ESCAPE '\\')`);
    }
    if (scopeFilter?.ascpSubtopic) {
      whereClauses.push(`ascp_subtopic = '${escapeSqlString(scopeFilter.ascpSubtopic)}'`);
    }
    if (scopeFilter?.leafTopic) {
      whereClauses.push(`leaf_topic = '${escapeSqlString(scopeFilter.leafTopic)}'`);
    }
    const whereClause = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const sql = `
      SELECT
        id,
        discipline_code,
        topic_code,
        ascp_subtopic,
        bloom_level,
        difficulty,
        similar_ids_json
      FROM ${source}
      ${whereClause}
    `.trim();

    const res = await conn.query(sql);
    const bucketByTopic = options?.bucketByTopic;
    const items: AdaptivePoolItem[] = [];
    const idCol = getArrowCol(res, 'id');
    const discCol = getArrowCol(res, 'discipline_code');
    const topicCol = getArrowCol(res, 'topic_code');
    const subCol = getArrowCol(res, 'ascp_subtopic');
    const bloomCol = getArrowCol(res, 'bloom_level');
    const diffCol = getArrowCol(res, 'difficulty');
    const simCol = getArrowCol(res, 'similar_ids_json');

    if (idCol && discCol && topicCol && subCol && bloomCol && diffCol && simCol && typeof res.numRows === 'number') {
      const nRows = res.numRows;
      for (let i = 0; i < nRows; i += 1) {
        const id = String(idCol.get(i) ?? '');
        if (!id) continue;
        const topicCode = String(topicCol.get(i) ?? '');
        const rawDisc = String(discCol.get(i) ?? '');
        const rawSim = simCol.get(i);
        items.push({
          id,
          disciplineCode: bucketByTopic ? (bucketByTopic[topicCode] ?? topicCode) : rawDisc,
          topicCode,
          ascpSubtopic: String(subCol.get(i) ?? ''),
          bloomLevel: String(bloomCol.get(i) ?? ''),
          difficulty: Number(diffCol.get(i) ?? 4),
          similarIds:
            typeof rawSim !== 'string' || rawSim.length === 0 || rawSim === '[]'
              ? []
              : safeParseJsonArray<string>(rawSim),
        });
      }
    } else {
      for (const r of res.toArray()) {
        const row = r.toJSON() as Record<string, unknown>;
        const id = String(row.id ?? '');
        if (!id) continue;
        const topicCode = String(row.topic_code ?? '');
        const rawDisc = String(row.discipline_code ?? '');
        items.push({
          id,
          disciplineCode: bucketByTopic ? (bucketByTopic[topicCode] ?? topicCode) : rawDisc,
          topicCode,
          ascpSubtopic: String(row.ascp_subtopic ?? ''),
          bloomLevel: String(row.bloom_level ?? ''),
          difficulty: Number(row.difficulty ?? 4),
          similarIds: safeParseJsonArray<string>(row.similar_ids_json),
        });
      }
    }

    return { items, shardsByTopic };
  } finally {
    releaseLeases();
  }
}

/**
 * Randomly sample up to `limit` questions from the shards belonging to `disciplineCode`
 * (or specific `topicCodes` / `guidelineCode` when provided).
 */
export async function sampleDisciplineQuestions(
  manifest: ManifestData,
  disciplineCode: string,
  limit = 8,
  options?: {
    guidelineCode?: string;
    topicCodes?: string[];
  },
): Promise<QuestionRecord[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const guidelineCode = options?.guidelineCode?.trim();
  const topicCodes = options?.topicCodes?.filter(Boolean) ?? [];
  const topicSet = topicCodes.length > 0 ? new Set(topicCodes) : null;

  const targetShards = manifest.shards.filter((s) => {
    if (topicSet) {
      if (!topicSet.has(s.topicCode)) return false;
    } else if (s.disciplineCode !== disciplineCode) {
      return false;
    }
    if (guidelineCode && s.guidelineHistogram) {
      return (s.guidelineHistogram[guidelineCode] ?? 0) > 0;
    }
    return true;
  });
  if (targetShards.length === 0) {
    return [];
  }

  const { db, conn } = await getDuckDB();
  const releaseLeases = acquireShardLeases(targetShards);
  try {
    await ensureShardsRegistered(db, targetShards);

    const whereParts: string[] = [];
    if (topicSet) {
      const inList = topicCodes.map((t) => `'${escapeSqlString(t)}'`).join(', ');
      whereParts.push(`topic_code IN (${inList})`);
    } else {
      whereParts.push(`discipline_code = '${escapeSqlString(disciplineCode)}'`);
    }
    if (guidelineCode) {
      whereParts.push(
        `guidelines_json ILIKE '%"${escapeSqlLike(guidelineCode.replace(/"/g, '\\"'))}"%' ESCAPE '\\'`,
      );
    }

    const source = formatParquetSource(targetShards.map((s) => s.parquet.path));
    const sql = `
      SELECT
        id, display_id, discipline_code, discipline_name, topic_code, topic_name,
        taxonomic_code, ascp_subtopic, leaf_topic, ascp_path, guidelines_json, subset_tags_json,
        bloom_level, difficulty, difficulty_rationale, question_type, objective,
        question_text, options_json, hint, similar_ids_json, source_files_json
      FROM ${source}
      WHERE ${whereParts.join(' AND ')}
      ORDER BY random()
      LIMIT ${safeLimit}
    `.trim();

    const res = await conn.query(sql);
    return res.toArray().map((r) => mapRowToQuestion(r.toJSON() as Record<string, unknown>));
  } finally {
    releaseLeases();
  }
}

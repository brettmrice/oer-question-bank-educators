import type {
  AttemptItemPayload,
  AttemptUpsertBody,
  D1DatabaseLike,
  D1PreparedStatementLike,
  LearnerApiEnv,
} from './types';
import {
  D1_IN_CHUNK_SIZE,
  checkRateLimit,
  getMinBenchmarkSample,
  json,
  parseJsonBodyOrError,
  safeParseJson,
  sha256Hex,
} from './utils';

const VALID_QUESTION_ID_RE = /^q_[a-z0-9_]{1,32}$/;
const VALID_OPTION_RE = /^[A-H]$/;
const KNOWN_DISCIPLINE_CODES = new Set([
  'BB', 'CH', 'HE', 'IM', 'LO', 'MB', 'MI', 'UA', 'BF', 'CG', 'CYM', 'QLS',
]);
const VALID_TOPIC_RE = /^[A-Z]{2,6}_\d{2}$/;
const VALID_SOURCE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_BENCHMARK_ITEMS = 250;
const MAX_ITEM_TIME_MS = 3_600_000;
const MAX_SUMMARY_BUCKETS = 500;

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function scoreBucketKey(scorePct: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(scorePct)));
  const start = Math.min(90, Math.floor(clamped / 10) * 10);
  return `${start}-${start + 10}`;
}

export async function recordBenchmarksForCompletedAttempt(
  db: D1DatabaseLike,
  attemptId: string,
  body: AttemptUpsertBody,
  learnerGithubId?: number,
  dedupSalt?: string,
): Promise<void> {
  // Atomically claim benchmark recording so concurrent PUTs cannot double-count.
  const claim = await db
    .prepare(`UPDATE learner_attempts SET benchmark_recorded = 1 WHERE id = ? AND benchmark_recorded = 0`)
    .bind(attemptId)
    .run();
  if ((claim.meta?.changes ?? 1) === 0) {
    return;
  }

  const now = new Date().toISOString();
  const rawItems = (
    Array.isArray(body.items)
      ? body.items
      : Array.isArray(body.payload?.items)
        ? (body.payload.items as AttemptItemPayload[])
        : []
  ).slice(0, MAX_BENCHMARK_ITEMS);

  // Aggregate per-question increments in memory first (prevents intra-attempt double reads).
  const qAgg = new Map<
    string,
    {
      disciplineCode: string;
      topicCode: string;
      attempts: number;
      correct: number;
      timeMs: number;
      options: Record<string, number>;
    }
  >();
  const disciplineScores = new Map<string, { correct: number; total: number }>();

  for (const item of rawItems) {
    if (!item || typeof item.questionId !== 'string' || typeof item.selectedOption !== 'string') {
      continue;
    }
    const qId = item.questionId.trim();
    const selOpt = item.selectedOption.trim().toUpperCase();
    // Never pollute global benchmarks with educator-local remixed IDs or malformed identifiers.
    if (!VALID_QUESTION_ID_RE.test(qId) || qId.startsWith('remix_') || qId.startsWith('rmx_')) {
      continue;
    }
    if (!VALID_OPTION_RE.test(selOpt)) continue;

    const disc =
      typeof item.disciplineCode === 'string' ? item.disciplineCode.trim().toUpperCase() : '';
    if (!KNOWN_DISCIPLINE_CODES.has(disc)) continue;
    const topic =
      typeof item.topicCode === 'string' && VALID_TOPIC_RE.test(item.topicCode)
        ? item.topicCode
        : 'UNKNOWN';
    const correctInc = item.isCorrect === true ? 1 : 0;
    const rawTime = typeof item.timeSpentMs === 'number' && Number.isFinite(item.timeSpentMs) ? item.timeSpentMs : 0;
    const timeInc = Math.max(0, Math.min(MAX_ITEM_TIME_MS, Math.round(rawTime)));

    const curr = qAgg.get(qId) ?? {
      disciplineCode: disc,
      topicCode: topic,
      attempts: 0,
      correct: 0,
      timeMs: 0,
      options: {},
    };
    curr.attempts += 1;
    curr.correct += correctInc;
    curr.timeMs += timeInc;
    curr.options[selOpt] = (curr.options[selOpt] ?? 0) + 1;
    qAgg.set(qId, curr);

    const dEntry = disciplineScores.get(disc) ?? { correct: 0, total: 0 };
    dEntry.total += 1;
    dEntry.correct += correctInc;
    disciplineScores.set(disc, dEntry);
  }

  const bucketUpdates: Array<{ key: string; type: string; scorePct: number }> = [];
  const rawOverall =
    typeof body.scorePct === 'number' && Number.isFinite(body.scorePct)
      ? body.scorePct
      : body.totalQuestions > 0
        ? (body.correctCount / body.totalQuestions) * 100
        : null;

  if (rawOverall !== null) {
    const safeOverall = clampPct(rawOverall);
    const hasSafeSourceId =
      typeof body.sourceId === 'string' && VALID_SOURCE_ID_RE.test(body.sourceId);
    if (body.kind === 'adaptive' && hasSafeSourceId) {
      const adaptivePct =
        typeof body.adaptiveScore === 'number' && Number.isFinite(body.adaptiveScore)
          ? Number(clampPct((body.adaptiveScore / 999) * 100).toFixed(2))
          : safeOverall;
      bucketUpdates.push({ key: `adaptive:${body.sourceId}`, type: 'adaptive', scorePct: adaptivePct });
    } else if (body.sourceType === 'prebuilt' && hasSafeSourceId) {
      bucketUpdates.push({ key: `prebuilt:${body.sourceId}`, type: 'prebuilt', scorePct: safeOverall });
    }
  }

  for (const [disc, counts] of disciplineScores.entries()) {
    if (counts.total > 0) {
      bucketUpdates.push({
        key: `discipline:${disc}`,
        type: 'discipline',
        scorePct: clampPct((counts.correct / counts.total) * 100),
      });
    }
  }

  // Batch voter deduplication claims using a non-PII keyed SHA-256 voter_hash
  // so DELETE /api/me cannot erase dedup history and allow repeat-vote poisoning.
  const claimedKeys = new Set<string>();
  const allStatKeys = [
    ...Array.from(qAgg.keys(), (qId) => `q:${qId}`),
    ...bucketUpdates.map((b) => `b:${b.key}`),
  ];

  if (typeof learnerGithubId === 'number' && allStatKeys.length > 0) {
    const voterHash = await sha256Hex(`${dedupSalt || 'oer-bench-dedup-v1'}:${learnerGithubId}`);
    const claimStmts = allStatKeys.map((statKey) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO benchmark_voter_dedup (voter_hash, stat_key, recorded_at)
           VALUES (?, ?, ?)`,
        )
        .bind(voterHash, statKey, now),
    );
    try {
      for (let i = 0; i < claimStmts.length; i += 50) {
        const chunkKeys = allStatKeys.slice(i, i + 50);
        const batchResults = (await db.batch(
          claimStmts.slice(i, i + 50),
        )) as Array<{ meta?: { changes?: number } }>;
        for (let j = 0; j < chunkKeys.length; j += 1) {
          if ((batchResults[j]?.meta?.changes ?? 1) > 0) {
            claimedKeys.add(chunkKeys[j]);
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/no such table|no such column/i.test(msg)) {
        for (const k of allStatKeys) claimedKeys.add(k);
      } else {
        throw err;
      }
    }
  } else {
    for (const k of allStatKeys) claimedKeys.add(k);
  }

  const statements: D1PreparedStatementLike[] = [];
  for (const [qId, agg] of qAgg.entries()) {
    if (!claimedKeys.has(`q:${qId}`)) continue;
    const optEntries = Object.entries(agg.options).filter(
      ([opt, count]) => VALID_OPTION_RE.test(opt) && count > 0,
    );
    const jsonObjArgs: string[] = [];
    const jsonObjParams: unknown[] = [];
    let jsonSetExpr = `COALESCE(global_question_stats.option_counts_json, '{}')`;
    const jsonSetParams: unknown[] = [];

    for (const [opt, count] of optEntries) {
      const pathKey = `$.${opt}`;
      jsonObjArgs.push('?', '?');
      jsonObjParams.push(opt, count);
      jsonSetExpr = `json_set(${jsonSetExpr}, ?, COALESCE(json_extract(global_question_stats.option_counts_json, ?), 0) + ?)`;
      jsonSetParams.push(pathKey, pathKey, count);
    }

    const insertOptExpr = jsonObjArgs.length > 0 ? `json_object(${jsonObjArgs.join(', ')})` : `'{}'`;
    const updateOptExpr = optEntries.length > 0 ? jsonSetExpr : `COALESCE(global_question_stats.option_counts_json, '{}')`;

    statements.push(
      db
        .prepare(
          `INSERT INTO global_question_stats
             (question_id, discipline_code, topic_code, attempt_count, correct_count, total_time_ms, option_counts_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ${insertOptExpr}, ?)
           ON CONFLICT(question_id) DO UPDATE SET
             attempt_count = global_question_stats.attempt_count + excluded.attempt_count,
             correct_count = global_question_stats.correct_count + excluded.correct_count,
             total_time_ms = global_question_stats.total_time_ms + excluded.total_time_ms,
             option_counts_json = ${updateOptExpr},
             updated_at = excluded.updated_at`,
        )
        .bind(
          qId,
          agg.disciplineCode,
          agg.topicCode,
          agg.attempts,
          agg.correct,
          agg.timeMs,
          ...jsonObjParams,
          now,
          ...jsonSetParams,
        ),
    );
  }

  for (const b of bucketUpdates) {
    if (!claimedKeys.has(`b:${b.key}`)) continue;
    const bKey = scoreBucketKey(b.scorePct);
    const jsonPath = `$."${bKey}"`;
    statements.push(
      db
        .prepare(
          `INSERT INTO global_bucket_stats
             (bucket_key, bucket_type, attempt_count, score_sum, histogram_json, updated_at)
           VALUES (?, ?, 1, ?, json_object(?, 1), ?)
           ON CONFLICT(bucket_key) DO UPDATE SET
             attempt_count = global_bucket_stats.attempt_count + 1,
             score_sum = global_bucket_stats.score_sum + excluded.score_sum,
             histogram_json = json_set(
               COALESCE(global_bucket_stats.histogram_json, '{}'),
               ?,
               COALESCE(json_extract(global_bucket_stats.histogram_json, ?), 0) + 1
             ),
             updated_at = excluded.updated_at`,
        )
        .bind(b.key, b.type, b.scorePct, bKey, now, jsonPath, jsonPath),
    );
  }

  for (let i = 0; i < statements.length; i += 50) {
    await db.batch(statements.slice(i, i + 50));
  }
}

export async function handleBenchmarksRoute(
  request: Request,
  path: string,
  env: LearnerApiEnv,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (request.method === 'POST' && path === '/api/benchmarks/questions') {
    if (!(await checkRateLimit(env, request, 'benchmarks', null, 60, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const parsed = await parseJsonBodyOrError<{ questionIds?: unknown } | null>(
      request,
      corsHeaders,
      65_536,
    );
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const rawIds = Array.isArray(body?.questionIds) ? body.questionIds : [];
    const questionIds = Array.from(
      new Set(rawIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)),
    ).slice(0, 250);
    const minSample = getMinBenchmarkSample(env);
    const results: Record<
      string,
      {
        insufficientSample: boolean;
        attemptCount: number;
        correctPct?: number;
        avgTimeMs?: number;
        optionPcts?: Record<string, number>;
      }
    > = {};

    const rowMap = new Map<
      string,
      {
        question_id: string;
        attempt_count: number;
        correct_count: number;
        total_time_ms: number;
        option_counts_json: string;
      }
    >();
    for (let i = 0; i < questionIds.length; i += D1_IN_CHUNK_SIZE) {
      const chunk = questionIds.slice(i, i + D1_IN_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const { results: rows } = await env.DB.prepare(
        `SELECT question_id, attempt_count, correct_count, total_time_ms, option_counts_json
         FROM global_question_stats WHERE question_id IN (${placeholders})`,
      )
        .bind(...chunk)
        .all<{
          question_id: string;
          attempt_count: number;
          correct_count: number;
          total_time_ms: number;
          option_counts_json: string;
        }>();
      for (const r of rows) {
        rowMap.set(r.question_id, r);
      }
    }

    for (const qId of questionIds) {
      const row = rowMap.get(qId);
      if (!row || row.attempt_count < minSample) {
        results[qId] = {
          insufficientSample: true,
          attemptCount: row?.attempt_count ?? 0,
        };
      } else {
        const optionCounts = safeParseJson<Record<string, number>>(row.option_counts_json, {});
        const optionPcts: Record<string, number> = {};
        for (const [opt, count] of Object.entries(optionCounts)) {
          optionPcts[opt] = Number(((count / row.attempt_count) * 100).toFixed(1));
        }
        results[qId] = {
          insufficientSample: false,
          attemptCount: row.attempt_count,
          correctPct: Number(((row.correct_count / row.attempt_count) * 100).toFixed(1)),
          avgTimeMs: Math.round(row.total_time_ms / row.attempt_count),
          optionPcts,
        };
      }
    }

    return json(
      { minSample, questions: results },
      200,
      corsHeaders,
      { 'Cache-Control': 'public, max-age=600' },
    );
  }

  if (request.method === 'GET' && path === '/api/benchmarks/summary') {
    if (!(await checkRateLimit(env, request, 'benchmarks', null, 60, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }
    const minSample = getMinBenchmarkSample(env);
    const { results: rows } = await env.DB.prepare(
      `SELECT bucket_key, bucket_type, attempt_count, score_sum, histogram_json
       FROM global_bucket_stats
       WHERE attempt_count >= ?
       ORDER BY attempt_count DESC
       LIMIT ?`,
    )
      .bind(minSample, MAX_SUMMARY_BUCKETS)
      .all<{
      bucket_key: string;
      bucket_type: string;
      attempt_count: number;
      score_sum: number;
      histogram_json: string;
    }>();

    const disciplines: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};
    const prebuilts: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};
    const adaptives: Record<string, { attemptCount: number; meanPct: number; histogram: Record<string, number> }> = {};

    for (const row of rows) {
      if (row.attempt_count < minSample) continue;
      const entry = {
        attemptCount: row.attempt_count,
        meanPct: Number((row.score_sum / row.attempt_count).toFixed(1)),
        histogram: safeParseJson<Record<string, number>>(row.histogram_json, {}),
      };
      if (row.bucket_type === 'discipline') {
        disciplines[row.bucket_key.replace(/^discipline:/, '')] = entry;
      } else if (row.bucket_type === 'prebuilt') {
        prebuilts[row.bucket_key.replace(/^prebuilt:/, '')] = entry;
      } else if (row.bucket_type === 'adaptive') {
        adaptives[row.bucket_key.replace(/^adaptive:/, '')] = entry;
      }
    }

    return json(
      { minSample, disciplines, prebuilts, adaptives },
      200,
      corsHeaders,
      { 'Cache-Control': 'public, max-age=600' },
    );
  }

  return null;
}

import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import type { DisciplinePracticeStat, PracticeStats } from './types';

const SSM_TOKEN_CACHE_TTL_MS = 20 * 60 * 1000;

let cachedToken: string | null = null;
let cachedTokenParam: string | null = null;
let cachedTokenExpiresAt = 0;

export function invalidateLearnerTokenCache(): void {
  cachedToken = null;
  cachedTokenParam = null;
  cachedTokenExpiresAt = 0;
}

function parseFiniteNonNegativeInt(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
}

function parseFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseDisciplineStatsList(raw: unknown): DisciplinePracticeStat[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: DisciplinePracticeStat[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const code =
      typeof rec.disciplineCode === 'string'
        ? rec.disciplineCode.trim().toUpperCase()
        : '';
    if (!code) continue;
    const count = parseFiniteNumber(rec.questionsAnswered);
    if (count === null || Math.round(count) <= 0) continue;
    const rawPct = parseFiniteNumber(rec.percentCorrect);
    const percentCorrect =
      rawPct === null ? null : Math.max(0, Math.min(100, Math.round(rawPct)));
    out.push({
      disciplineCode: code,
      questionsAnswered: Math.round(count),
      percentCorrect,
    });
  }
  out.sort(
    (a, b) =>
      b.questionsAnswered - a.questionsAnswered ||
      a.disciplineCode.localeCompare(b.disciplineCode),
  );
  return out;
}

async function getBearerToken(
  paramName: string,
  ssm: SSMClient = new SSMClient({}),
): Promise<string | null> {
  const now = Date.now();
  if (cachedToken && cachedTokenParam === paramName && now < cachedTokenExpiresAt) {
    return cachedToken;
  }
  const res = await ssm.send(
    new GetParameterCommand({
      Name: paramName,
      WithDecryption: true,
    }),
  );
  const value = res.Parameter?.Value?.trim() ?? '';
  if (!value) {
    invalidateLearnerTokenCache();
    return null;
  }
  cachedToken = value;
  cachedTokenParam = paramName;
  cachedTokenExpiresAt = now + SSM_TOKEN_CACHE_TTL_MS;
  return value;
}

export async function fetchPracticeStats(
  summaryUrl: string | undefined,
  tokenParamName: string | undefined,
  options: {
    ssm?: SSMClient;
    fetchFn?: typeof fetch;
    tokenOverride?: string;
  } = {},
): Promise<PracticeStats | null> {
  const url = summaryUrl?.trim();
  if (!url) return null;

  try {
    const token =
      options.tokenOverride?.trim() ||
      (tokenParamName?.trim()
        ? await getBearerToken(tokenParamName.trim(), options.ssm)
        : null);

    if (!token) {
      console.warn(
        JSON.stringify({
          event: 'learner_api_summary_skipped',
          reason: 'missing_token',
        }),
      );
      return null;
    }

    const fetchFn = options.fetchFn ?? fetch;
    const response = await fetchFn(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      const isAuthFailure = response.status === 401 || response.status === 403;
      if (isAuthFailure) {
        invalidateLearnerTokenCache();
      }
      console.warn(
        JSON.stringify({
          event: 'learner_api_summary_failed',
          status: response.status,
          tokenEvicted: isAuthFailure,
        }),
      );
      return null;
    }

    const data = (await response.json()) as Partial<PracticeStats>;
    const rawRanges = data.questionsAnsweredRanges;
    const r7 = parseFiniteNumber(rawRanges?.['7d']);
    const r30 = parseFiniteNumber(rawRanges?.['30d']);
    const r90 = parseFiniteNumber(rawRanges?.['90d']);
    const rAll = parseFiniteNumber(rawRanges?.allTime);
    const questionsAnsweredRanges =
      rawRanges &&
      typeof rawRanges === 'object' &&
      r7 !== null &&
      r30 !== null &&
      r90 !== null &&
      rAll !== null
        ? {
            '7d': Math.max(0, Math.round(r7)),
            '30d': Math.max(0, Math.round(r30)),
            '90d': Math.max(0, Math.round(r90)),
            allTime: Math.max(0, Math.round(rAll)),
          }
        : undefined;

    const rawPctRanges = data.questionsPercentCorrectRanges;
    const questionsPercentCorrectRanges =
      rawPctRanges && typeof rawPctRanges === 'object'
        ? {
            '7d': parseFiniteNumber(rawPctRanges['7d']),
            '30d': parseFiniteNumber(rawPctRanges['30d']),
            '90d': parseFiniteNumber(rawPctRanges['90d']),
            allTime: parseFiniteNumber(rawPctRanges.allTime),
          }
        : undefined;
    const questionsPercentCorrect = parseFiniteNumber(data.questionsPercentCorrect);
    const disciplineStats = parseDisciplineStatsList(data.disciplineStats);
    const rawDiscRanges = data.disciplineStatsByRange;
    const disciplineStatsByRange =
      rawDiscRanges && typeof rawDiscRanges === 'object'
        ? {
            '7d': parseDisciplineStatsList(rawDiscRanges['7d']) ?? [],
            '30d': parseDisciplineStatsList(rawDiscRanges['30d']) ?? [],
            '90d': parseDisciplineStatsList(rawDiscRanges['90d']) ?? [],
            allTime: parseDisciplineStatsList(rawDiscRanges.allTime) ?? [],
          }
        : undefined;

    return {
      generatedAt:
        typeof data.generatedAt === 'string'
          ? data.generatedAt
          : new Date().toISOString(),
      questionsAnswered: parseFiniteNonNegativeInt(data.questionsAnswered, 0),
      ...(questionsAnsweredRanges ? { questionsAnsweredRanges } : {}),
      ...(questionsPercentCorrect !== undefined ? { questionsPercentCorrect } : {}),
      ...(questionsPercentCorrectRanges ? { questionsPercentCorrectRanges } : {}),
      ...(disciplineStats ? { disciplineStats } : {}),
      ...(disciplineStatsByRange ? { disciplineStatsByRange } : {}),
      distinctQuestionsPracticed: parseFiniteNonNegativeInt(data.distinctQuestionsPracticed, 0),
      completedExams: parseFiniteNonNegativeInt(data.completedExams, 0),
      examQuestionsCompleted: parseFiniteNonNegativeInt(data.examQuestionsCompleted, 0),
      activeCourses: parseFiniteNonNegativeInt(data.activeCourses, 0),
      telemetryConfigured: Boolean(data.telemetryConfigured),
      quizExports: parseFiniteNonNegativeInt(data.quizExports, 0),
      telemetrySessions: parseFiniteNonNegativeInt(data.telemetrySessions, 0),
      telemetryEvents: parseFiniteNonNegativeInt(data.telemetryEvents, 0),
    };
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'learner_api_summary_error',
        message: err instanceof Error ? err.message : String(err),
      }),
    );
    return null;
  }
}

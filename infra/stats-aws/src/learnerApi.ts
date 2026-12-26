import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import type { PracticeStats } from './types';

let cachedToken: string | null = null;
let cachedTokenParam: string | null = null;

async function getBearerToken(
  paramName: string,
  ssm: SSMClient = new SSMClient({}),
): Promise<string | null> {
  if (cachedToken && cachedTokenParam === paramName) {
    return cachedToken;
  }
  const res = await ssm.send(
    new GetParameterCommand({
      Name: paramName,
      WithDecryption: true,
    }),
  );
  const value = res.Parameter?.Value?.trim() ?? '';
  if (!value) return null;
  cachedToken = value;
  cachedTokenParam = paramName;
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
      console.warn(
        JSON.stringify({
          event: 'learner_api_summary_failed',
          status: response.status,
        }),
      );
      return null;
    }

    const data = (await response.json()) as Partial<PracticeStats>;
    const rawRanges = data.questionsAnsweredRanges;
    const questionsAnsweredRanges =
      rawRanges &&
      typeof rawRanges === 'object' &&
      typeof rawRanges['7d'] === 'number' &&
      typeof rawRanges['30d'] === 'number' &&
      typeof rawRanges['90d'] === 'number' &&
      typeof rawRanges.allTime === 'number'
        ? {
            '7d': Number(rawRanges['7d']),
            '30d': Number(rawRanges['30d']),
            '90d': Number(rawRanges['90d']),
            allTime: Number(rawRanges.allTime),
          }
        : undefined;

    const rawPctRanges = data.questionsPercentCorrectRanges;
    const parseNullableNum = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    const questionsPercentCorrectRanges =
      rawPctRanges && typeof rawPctRanges === 'object'
        ? {
            '7d': parseNullableNum(rawPctRanges['7d']),
            '30d': parseNullableNum(rawPctRanges['30d']),
            '90d': parseNullableNum(rawPctRanges['90d']),
            allTime: parseNullableNum(rawPctRanges.allTime),
          }
        : undefined;
    const questionsPercentCorrect = parseNullableNum(data.questionsPercentCorrect);

    return {
      generatedAt:
        typeof data.generatedAt === 'string'
          ? data.generatedAt
          : new Date().toISOString(),
      questionsAnswered: Number(data.questionsAnswered ?? 0),
      ...(questionsAnsweredRanges ? { questionsAnsweredRanges } : {}),
      ...(questionsPercentCorrect !== undefined ? { questionsPercentCorrect } : {}),
      ...(questionsPercentCorrectRanges ? { questionsPercentCorrectRanges } : {}),
      distinctQuestionsPracticed: Number(data.distinctQuestionsPracticed ?? 0),
      completedExams: Number(data.completedExams ?? 0),
      examQuestionsCompleted: Number(data.examQuestionsCompleted ?? 0),
      activeCourses: Number(data.activeCourses ?? 0),
      telemetryConfigured: Boolean(data.telemetryConfigured),
      quizExports: Number(data.quizExports ?? 0),
      telemetrySessions: Number(data.telemetrySessions ?? 0),
      telemetryEvents: Number(data.telemetryEvents ?? 0),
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

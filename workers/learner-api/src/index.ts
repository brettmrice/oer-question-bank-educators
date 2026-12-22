import { isVerifiedEducatorEmail } from './allowedEducatorDomains';
import { handleAttemptsRoute } from './attempts';
import { authenticateGitHub, clearAuthCacheForTests, ensureLearnerRow } from './auth';
import { handleBenchmarksRoute } from './benchmarks';
import { handleEducatorRoute } from './educator';
import { handleEnrollmentsAndProfileRoute } from './enrollments';
import type {
  D1DatabaseLike,
  D1PreparedStatementLike,
  ExecutionContextLike,
  LearnerApiEnv,
  WorkerExportedHandler,
} from './types';
import { clearRateLimitsForTests, json, resolveCorsHeaders } from './utils';

export {
  clearAuthCacheForTests,
  clearRateLimitsForTests,
  isVerifiedEducatorEmail,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type ExecutionContextLike,
  type LearnerApiEnv,
};

const MAX_REQUEST_CONTENT_LENGTH = 524_288;

export async function handleLearnerApiRequest(
  request: Request,
  env: LearnerApiEnv,
  fetchFn: typeof fetch = fetch,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const corsHeaders = resolveCorsHeaders(request, env);

  if (request.method === 'GET' && path === '/health') {
    if (request.headers.get('Origin') && !corsHeaders) {
      return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return json(
      { ok: true, service: 'oer-learner-api' },
      200,
      corsHeaders ?? { 'Access-Control-Allow-Origin': '*' },
    );
  }

  if (!corsHeaders) {
    return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const parsedLen = Number(contentLengthHeader);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_REQUEST_CONTENT_LENGTH) {
      return json({ error: 'payload_too_large' }, 413, corsHeaders);
    }
  }

  try {
    // Public / edge-cacheable Anonymous Global Benchmarks
    const benchmarkRes = await handleBenchmarksRoute(request, path, env, corsHeaders);
    if (benchmarkRes) return benchmarkRes;

    // Authenticated Routes
    const user = await authenticateGitHub(request, env, fetchFn);
    if (!user) {
      return json({ error: 'unauthorized' }, 401, corsHeaders);
    }
    await ensureLearnerRow(env.DB, user);

    const enrollmentRes = await handleEnrollmentsAndProfileRoute(
      request,
      url,
      path,
      env,
      user,
      corsHeaders,
    );
    if (enrollmentRes) return enrollmentRes;

    const attemptRes = await handleAttemptsRoute(request, path, env, user, corsHeaders, ctx);
    if (attemptRes) return attemptRes;

    const educatorRes = await handleEducatorRoute(request, path, env, user, corsHeaders);
    if (educatorRes) return educatorRes;

    return json({ error: 'not_found' }, 404, corsHeaders);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'unhandled_error',
        path,
        method: request.method,
        message: err instanceof Error ? err.message : String(err),
      }),
    );
    return json({ error: 'internal_error' }, 500, corsHeaders);
  }
}

export default {
  async fetch(
    request: Request,
    env: LearnerApiEnv,
    ctx?: ExecutionContextLike,
  ): Promise<Response> {
    return handleLearnerApiRequest(request, env, fetch, ctx);
  },
} satisfies WorkerExportedHandler<LearnerApiEnv>;

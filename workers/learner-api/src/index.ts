import { isVerifiedEducatorEmail } from './allowedEducatorDomains';
import { handleAttemptsRoute } from './attempts';
import { authenticateGitHub, clearAuthCacheForTests, ensureLearnerRow } from './auth';
import { handleAuthenticatedBenchmarksRoute, handleBenchmarksRoute } from './benchmarks';
import { handleEducatorRoute } from './educator';
import { handleEnrollmentsAndProfileRoute } from './enrollments';
import { handlePublicTelemetryRoute, handleTelemetryRepoAccessRoute } from './telemetry';
import { handleWorkspaceRoute, MAX_WORKSPACE_PAYLOAD_BYTES } from './workspace';
import type {
  D1DatabaseLike,
  D1PreparedStatementLike,
  ExecutionContextLike,
  LearnerApiEnv,
  WorkerExportedHandler,
} from './types';
import {
  checkRateLimit,
  clearRateLimitsForTests,
  json,
  parsePositiveIntEnv,
  resolveCorsHeaders,
} from './utils';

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

  // Server-to-server telemetry export and impact summary (e.g., GitHub Actions, AWS Lambda) do not send an Origin header.
  if (
    request.method === 'GET' &&
    (path === '/api/telemetry/export' || path === '/api/telemetry/impact-summary')
  ) {
    if (request.headers.get('Origin') && !corsHeaders) {
      return new Response(JSON.stringify({ error: 'origin_not_allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const apiIpLimit = parsePositiveIntEnv(env.API_IP_RATE_LIMIT, 600, 10, 5000);
    if (!(await checkRateLimit(env, request, 'api-ip', null, apiIpLimit, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders ?? {});
    }
    const exportRes = await handlePublicTelemetryRoute(
      request,
      url,
      path,
      env,
      corsHeaders ?? {},
    );
    if (exportRes) return exportRes;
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
    const maxLen = path === '/api/workspace' ? MAX_WORKSPACE_PAYLOAD_BYTES : MAX_REQUEST_CONTENT_LENGTH;
    if (Number.isFinite(parsedLen) && parsedLen > maxLen) {
      return json({ error: 'payload_too_large' }, 413, corsHeaders);
    }
  }

  try {
    // Pre-auth IP rate limit protects upstream GitHub auth checks and D1 from flooding.
    const apiIpLimit = parsePositiveIntEnv(env.API_IP_RATE_LIMIT, 600, 10, 5000);
    if (path.startsWith('/api/') && !(await checkRateLimit(env, request, 'api-ip', null, apiIpLimit, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }

    // Public / edge-cacheable Anonymous Global Benchmarks
    const benchmarkRes = await handleBenchmarksRoute(request, path, env, corsHeaders);
    if (benchmarkRes) return benchmarkRes;

    // Public anonymous telemetry ingestion & secret-token export
    const publicTelemetryRes = await handlePublicTelemetryRoute(
      request,
      url,
      path,
      env,
      corsHeaders,
    );
    if (publicTelemetryRes) return publicTelemetryRes;

    // Authenticated Routes
    const forceAuthRefresh =
      request.method === 'GET' && path === '/api/me' && url.searchParams.get('refresh') === '1';
    const authResult = await authenticateGitHub(request, env, fetchFn, {
      forceRefresh: forceAuthRefresh,
    });
    if (!authResult.ok) {
      if (authResult.reason === 'rate_limited') {
        return json({ error: 'rate_limited' }, 429, corsHeaders);
      }
      return json({ error: 'unauthorized' }, 401, corsHeaders);
    }
    const user = authResult.user;
    if (!(request.method === 'DELETE' && path === '/api/me')) {
      await ensureLearnerRow(env.DB, user);
    }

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

    const authBenchmarkRes = await handleAuthenticatedBenchmarksRoute(
      request,
      path,
      env,
      user,
      corsHeaders,
    );
    if (authBenchmarkRes) return authBenchmarkRes;

    const workspaceRes = await handleWorkspaceRoute(request, path, env, user, corsHeaders);
    if (workspaceRes) return workspaceRes;

    const educatorRes = await handleEducatorRoute(request, path, env, user, corsHeaders);
    if (educatorRes) return educatorRes;

    const repoAccessRes = await handleTelemetryRepoAccessRoute(
      request,
      path,
      env,
      user,
      corsHeaders,
      fetchFn,
    );
    if (repoAccessRes) return repoAccessRes;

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

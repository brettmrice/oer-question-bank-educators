import type { LearnerApiEnv, VerifiedGitHubUser } from './types';
import { checkRateLimit, json, parseJsonBodyOrError, safeParseJson } from './utils';

export const MAX_WORKSPACE_PAYLOAD_BYTES = 2_097_152; // 2 MB

const textEncoder = new TextEncoder();

export async function handleWorkspaceRoute(
  request: Request,
  path: string,
  env: LearnerApiEnv,
  user: VerifiedGitHubUser,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (path !== '/api/workspace') return null;

  // GET /api/workspace
  if (request.method === 'GET') {
    const row = await env.DB.prepare(
      'SELECT payload_json, updated_at FROM educator_workspaces WHERE github_id = ?',
    )
      .bind(user.githubId)
      .first<{ payload_json: string; updated_at: string }>();

    if (!row) {
      return json({ workspace: null, updatedAt: null }, 200, corsHeaders);
    }

    const parsed = safeParseJson<Record<string, unknown> | null>(row.payload_json, null);
    return json({ workspace: parsed, updatedAt: row.updated_at }, 200, corsHeaders);
  }

  // PUT /api/workspace
  if (request.method === 'PUT') {
    if (!user.isVerifiedEducator) {
      return json(
        {
          error: 'educator_verification_required',
          message:
            'Educator workspace sync requires a verified .edu or allowlisted GitHub email address.',
        },
        403,
        corsHeaders,
      );
    }
    if (!(await checkRateLimit(env, request, 'workspace-write', `u:${user.githubId}`, 60, 60_000))) {
      return json({ error: 'rate_limited' }, 429, corsHeaders);
    }

    const bodyRes = await parseJsonBodyOrError<Record<string, unknown>>(
      request,
      corsHeaders,
      MAX_WORKSPACE_PAYLOAD_BYTES,
    );
    if (!bodyRes.ok) return bodyRes.response;

    const workspace = bodyRes.data?.workspace;
    if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace)) {
      return json({ error: 'invalid_workspace_payload' }, 400, corsHeaders);
    }

    const serialized = JSON.stringify(workspace);
    if (textEncoder.encode(serialized).byteLength > MAX_WORKSPACE_PAYLOAD_BYTES) {
      return json({ error: 'payload_too_large' }, 413, corsHeaders);
    }

    const updatedAt = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO educator_workspaces (github_id, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(github_id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
    )
      .bind(user.githubId, serialized, updatedAt)
      .run();

    return json({ ok: true, updatedAt }, 200, corsHeaders);
  }

  return json({ error: 'method_not_allowed' }, 405, corsHeaders);
}

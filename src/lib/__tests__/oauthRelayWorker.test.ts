import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../../../workers/github-oauth-relay/worker';

const BASE_ENV: Env = {
  GITHUB_CLIENT_ID: 'client-id-123',
  GITHUB_CLIENT_SECRET: 'client-secret-456',
  ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,http://localhost:5173',
};

describe('github-oauth-relay worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('allows originless GET /health checks while rejecting disallowed origins', async () => {
    const okRes = await worker.fetch(new Request('https://relay.example.com/health'), BASE_ENV);
    expect(okRes.status).toBe(200);
    await expect(okRes.json()).resolves.toEqual({
      ok: true,
      service: 'mls-oer-github-oauth-relay',
    });

    const blockedRes = await worker.fetch(
      new Request('https://relay.example.com/health', {
        headers: { Origin: 'https://evil.example.com' },
      }),
      BASE_ENV,
    );
    expect(blockedRes.status).toBe(403);
  });

  it('rejects oversized OAuth codes (>256 chars) with 400 invalid_code', async () => {
    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'x'.repeat(257) }),
      }),
      BASE_ENV,
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://educators.mlsascp.prof');
    await expect(res.json()).resolves.toEqual({ error: 'invalid_code' });
  });

  it('returns 502 with CORS headers when GitHub returns non-JSON HTML', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'valid-code-123' }),
      }),
      BASE_ENV,
    );
    expect(res.status).toBe(502);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    await expect(res.json()).resolves.toEqual({ error: 'upstream_invalid_response', status: 502 });
  });

  it('streams valid JSON upstream responses directly with CORS headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ access_token: 'gho_abc', token_type: 'bearer' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      ),
    );

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'valid-code-123' }),
      }),
      BASE_ENV,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://educators.mlsascp.prof');
    await expect(res.json()).resolves.toEqual({ access_token: 'gho_abc', token_type: 'bearer' });
  });

  it('routes learner app exchanges to LEARNER_GITHUB_CLIENT_ID when configured', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'gho_learner', token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const multiEnv: Env = {
      ...BASE_ENV,
      LEARNER_GITHUB_CLIENT_ID: 'learner-id-999',
      LEARNER_GITHUB_CLIENT_SECRET: 'learner-secret-888',
      ALLOWED_ORIGINS:
        'https://educators.mlsascp.prof,https://learners.mlsascp.prof,http://localhost:5174',
    };

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'learner-code-123', app: 'learner' }),
      }),
      multiEnv,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://learners.mlsascp.prof');
    const sentBody = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(sentBody.client_id).toBe('learner-id-999');
    expect(sentBody.client_secret).toBe('learner-secret-888');
  });

  it('rejects originless POST /oauth/exchange and disallowed redirect_uri origins', async () => {
    const noOrigin = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'abc' }),
      }),
      BASE_ENV,
    );
    expect(noOrigin.status).toBe(403);

    const badRedirect = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'abc', redirect_uri: 'https://evil.example.com/cb' }),
      }),
      BASE_ENV,
    );
    expect(badRedirect.status).toBe(400);
    await expect(badRedirect.json()).resolves.toEqual({ error: 'invalid_redirect_uri' });
  });
});

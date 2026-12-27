import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, {
  clearRelayRateLimitsForTests,
  type Env,
} from '../../../workers/github-oauth-relay/worker';
import { handleLambdaEvent as lambdaHandler } from '../../../workers/github-oauth-relay/lambda';

const BASE_ENV: Env = {
  GITHUB_CLIENT_ID: 'client-id-123',
  GITHUB_CLIENT_SECRET: 'client-secret-456',
  ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,http://localhost:5173',
};

describe('github-oauth-relay worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearRelayRateLimitsForTests();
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
    const sentBody = JSON.parse(((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body) as string);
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

  it('sets encrypted HttpOnly .mlsascp.prof SSO cookie on exchange, hydrates via /oauth/session, and clears on /oauth/logout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: 'gho_sso_token',
            scope: 'read:user user:email',
            token_type: 'bearer',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          },
        ),
      ),
    );

    const ssoEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
      SESSION_COOKIE_DOMAIN: '.mlsascp.prof',
    };

    const exchangeRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'sso-code-123', app: 'learner' }),
      }),
      ssoEnv,
    );
    expect(exchangeRes.status).toBe(200);
    expect(exchangeRes.headers.get('Access-Control-Allow-Credentials')).toBe('true');

    const setCookie = exchangeRes.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('mls_oer_sso=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('Domain=.mlsascp.prof');

    const cookiePair = setCookie.split(';')[0];

    const sessionRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Cookie: cookiePair,
        },
      }),
      ssoEnv,
    );
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://educators.mlsascp.prof',
    );
    expect(sessionRes.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    await expect(sessionRes.json()).resolves.toEqual({
      access_token: 'gho_sso_token',
      scope: 'read:user user:email',
      app: 'learner',
      sso_configured: true,
    });

    const missingRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: { Origin: 'https://educators.mlsascp.prof' },
      }),
      ssoEnv,
    );
    await expect(missingRes.json()).resolves.toEqual({
      access_token: null,
      sso_configured: true,
    });

    const tamperedRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Cookie: 'mls_oer_sso=not-a-valid-encrypted-cookie',
        },
      }),
      ssoEnv,
    );
    await expect(tamperedRes.json()).resolves.toEqual({
      access_token: null,
      sso_configured: true,
    });

    const logoutRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/logout', {
        method: 'POST',
        headers: { Origin: 'https://educators.mlsascp.prof' },
      }),
      ssoEnv,
    );
    expect(logoutRes.status).toBe(200);
    await expect(logoutRes.json()).resolves.toMatchObject({ ok: true });
    const clearCookie = logoutRes.headers.get('Set-Cookie') ?? '';
    expect(clearCookie).toContain('mls_oer_sso=');
    expect(clearCookie).toContain('Max-Age=0');
    expect(clearCookie).toContain('Domain=.mlsascp.prof');
  });

  it('clears SSO cookie on shared_device exchange, supports CloudFront proxied Origin, and omits Domain on localhost', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () =>
        new Response(JSON.stringify({ access_token: 'gho_shared', scope: 'gist' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      ),
    );

    const ssoEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,http://localhost:5173',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
      SESSION_COOKIE_DOMAIN: '.mlsascp.prof',
    };

    const sharedRes = await worker.fetch(
      new Request('https://mls-oer-github-oauth-relay.example.workers.dev/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'shared-code', shared_device: true }),
      }),
      ssoEnv,
    );
    expect(sharedRes.status).toBe(200);
    const sharedCookie = sharedRes.headers.get('Set-Cookie') ?? '';
    expect(sharedCookie).toContain('Max-Age=0');
    expect(sharedCookie).toContain('Domain=.mlsascp.prof');

    const localRes = await worker.fetch(
      new Request('http://localhost:8787/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'local-code' }),
      }),
      ssoEnv,
    );
    expect(localRes.status).toBe(200);
    const localCookie = localRes.headers.get('Set-Cookie') ?? '';
    expect(localCookie).toContain('mls_oer_sso=');
    expect(localCookie).not.toContain('Domain=');
  });

  it('forwards valid PKCE code_verifier and rejects invalid code_verifier with 400', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'gho_pkce',
          token_type: 'bearer',
          scope: 'read:user user:email',
          refresh_token: 'should_be_stripped',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const badVerifierRes = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'abc', code_verifier: 'too-short' }),
      }),
      BASE_ENV,
    );
    expect(badVerifierRes.status).toBe(400);
    await expect(badVerifierRes.json()).resolves.toEqual({ error: 'invalid_code_verifier' });

    const validVerifier = 'a'.repeat(43);
    const okRes = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'abc', code_verifier: validVerifier }),
      }),
      BASE_ENV,
    );
    expect(okRes.status).toBe(200);
    const sent = JSON.parse(((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body) as string);
    expect(sent.code_verifier).toBe(validVerifier);
    const data = await okRes.json();
    expect(data.access_token).toBe('gho_pkce');
    expect(data.refresh_token).toBeUndefined();
  });

  it('uses v2 HKDF cookie format, supports secret rotation, and blocks elevated scopes on Learner origin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: 'gho_elevated',
            scope: 'read:user user:email gist public_repo',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const oldEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      SESSION_COOKIE_SECRET: 'old-secret-key-at-least-32-chars-long!',
      SESSION_COOKIE_DOMAIN: '.mlsascp.prof',
    };
    const rotatedEnv: Env = {
      ...oldEnv,
      SESSION_COOKIE_SECRET:
        'new-secret-key-at-least-32-chars-long!,old-secret-key-at-least-32-chars-long!',
    };

    const exRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'elevated-code' }),
      }),
      oldEnv,
    );
    const setCookie = exRes.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('mls_oer_sso=v2.');
    const cookiePair = setCookie.split(';')[0];

    // Educator origin hydrates using rotated secret list (old secret still accepted)
    const educatorHydrate = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Cookie: cookiePair,
        },
      }),
      rotatedEnv,
    );
    expect(await educatorHydrate.json()).toEqual({
      access_token: 'gho_elevated',
      scope: 'read:user user:email gist public_repo',
      app: 'educator',
      sso_configured: true,
    });

    // Learner origin must NOT receive elevated gist/public_repo token
    const learnerHydrate = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          Cookie: cookiePair,
        },
      }),
      rotatedEnv,
    );
    expect(await learnerHydrate.json()).toEqual({
      access_token: null,
      sso_configured: true,
      scope_restricted: true,
    });
  });

  it('forces learner origin exchanges onto learner credentials even if app=educator is spoofed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'gho_lrn', token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const multiEnv: Env = {
      ...BASE_ENV,
      LEARNER_GITHUB_CLIENT_ID: 'learner-id-999',
      LEARNER_GITHUB_CLIENT_SECRET: 'learner-secret-888',
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
    };

    const res = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'abc123', app: 'educator' }),
      }),
      multiEnv,
    );
    expect(res.status).toBe(200);
    const upstreamBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(upstreamBody.client_id).toBe('learner-id-999');
  });

  it('revokes OAuth token upstream on POST /oauth/logout and clears SSO cookie', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ access_token: 'gho_revoke_me', app: 'educator' }),
      }),
      BASE_ENV,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, revoked: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/applications/client-id-123/token',
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('returns 413 for streaming chunked body exceeding 16 KB without Content-Length', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ code: 'a'.repeat(20_000) })));
        controller.close();
      },
    });
    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: stream,
        duplex: 'half',
      } as RequestInit),
      BASE_ENV,
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'payload_too_large' });
  });

  it('defaults to host-only __Host-mls_oer_sso cookie on HTTPS when SESSION_COOKIE_DOMAIN is unset and clears legacy cookie on logout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: 'gho_host_only',
            scope: 'read:user user:email',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
        ),
      ),
    );
    const hostOnlyEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      SESSION_COOKIE_SECRET: 'host-only-secret-key-32-bytes!!!',
    };
    const exRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/exchange', {
        method: 'POST',
        headers: { Origin: 'https://educators.mlsascp.prof', 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'host-only-code' }),
      }),
      hostOnlyEnv,
    );
    expect(exRes.status).toBe(200);
    const setCookie = exRes.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('__Host-mls_oer_sso=');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toContain('Domain=');

    const cookiePair = setCookie.split(';')[0];
    const sessRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/session', {
        method: 'GET',
        headers: { Origin: 'https://learners.mlsascp.prof', Cookie: cookiePair },
      }),
      hostOnlyEnv,
    );
    expect((await sessRes.json()).access_token).toBe('gho_host_only');

    const logoutRes = await worker.fetch(
      new Request('https://auth.mlsascp.prof/oauth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          Cookie: `${cookiePair}; mls_oer_sso=old_legacy`,
        },
      }),
      hostOnlyEnv,
    );
    expect(logoutRes.status).toBe(200);
    const clearHeader = logoutRes.headers.get('Set-Cookie') ?? '';
    expect(clearHeader).toContain('__Host-mls_oer_sso=');
    expect(clearHeader).toContain('mls_oer_sso=');
    expect(clearHeader).toContain('Max-Age=0');
  });

  it('strictly parses learner origins (rejects substring spoofs) and rate-limits POST /oauth/logout', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'gho_edu', scope: 'gist' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const spoofEnv: Env = {
      ...BASE_ENV,
      LEARNER_GITHUB_CLIENT_ID: 'learner-id',
      LEARNER_GITHUB_CLIENT_SECRET: 'learner-secret',
      ALLOWED_ORIGINS: 'https://evil-learners.mlsascp.prof.attacker.example',
    };
    await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://evil-learners.mlsascp.prof.attacker.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'abc123' }),
      }),
      spoofEnv,
    );
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}'));
    expect(sentBody.client_id).toBe('client-id-123');

    for (let i = 0; i < 120; i += 1) {
      const okLogout = await worker.fetch(
        new Request('https://relay.example.com/oauth/logout', {
          method: 'POST',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            'CF-Connecting-IP': '198.51.100.77',
          },
        }),
        BASE_ENV,
      );
      expect(okLogout.status).toBe(200);
    }
    const limitedLogout = await worker.fetch(
      new Request('https://relay.example.com/oauth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.77',
        },
      }),
      BASE_ENV,
    );
    expect(limitedLogout.status).toBe(429);
    expect(limitedLogout.headers.get('Retry-After')).toBe('60');
    await expect(limitedLogout.json()).resolves.toEqual({ error: 'rate_limited' });
  });

  it('never reflects arbitrary origins with Allow-Credentials when ALLOWED_ORIGINS is wildcard', async () => {
    const wildcardEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: '*',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };
    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: { Origin: 'https://untrusted.example.com' },
      }),
      wildcardEnv,
    );
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('rate-limits GET /oauth/session after 240 requests per minute per IP by default', async () => {
    const ssoEnv: Env = {
      ...BASE_ENV,
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };
    for (let i = 0; i < 240; i += 1) {
      const okRes = await worker.fetch(
        new Request('https://relay.example.com/oauth/session', {
          method: 'GET',
          headers: {
            Origin: 'https://educators.mlsascp.prof',
            'CF-Connecting-IP': '203.0.113.55',
          },
        }),
        ssoEnv,
      );
      expect(okRes.status).toBe(200);
    }
    const limited = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://educators.mlsascp.prof',
          'CF-Connecting-IP': '203.0.113.55',
        },
      }),
      ssoEnv,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    await expect(limited.json()).resolves.toEqual({ error: 'rate_limited' });
  });

  it('uses CloudFront-Viewer-Address and X-Forwarded-For when TRUST_CLOUDFRONT_VIEWER_IP is true and X-Origin-Verify matches CLOUDFRONT_ORIGIN_SECRET', async () => {
    const cfEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      CLOUDFRONT_ORIGIN_SECRET: 'relay-origin-secret',
      RELAY_SESSION_RATE_LIMIT: '2',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };
    // Learner A (IPv4:port) uses up its 2-request bucket
    for (let i = 0; i < 2; i += 1) {
      const res = await worker.fetch(
        new Request('https://relay.example.com/oauth/session', {
          method: 'GET',
          headers: {
            Origin: 'https://learners.mlsascp.prof',
            'CF-Connecting-IP': '198.51.100.1',
            'X-Origin-Verify': 'relay-origin-secret',
            'CloudFront-Viewer-Address': '203.0.113.10:51234',
          },
        }),
        cfEnv,
      );
      expect(res.status).toBe(200);
    }
    const limitedA = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'relay-origin-secret',
          'CloudFront-Viewer-Address': '203.0.113.10:60000',
        },
      }),
      cfEnv,
    );
    expect(limitedA.status).toBe(429);

    // Learner B (IPv6:port) behind the exact same CloudFront edge IP is not limited
    const learnerB = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'relay-origin-secret',
          'CloudFront-Viewer-Address': '[2001:db8:abcd:0001::5]:44321',
        },
      }),
      cfEnv,
    );
    expect(learnerB.status).toBe(200);

    // Learner C falls back to first X-Forwarded-For IP when CloudFront-Viewer-Address is absent
    const learnerC = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'relay-origin-secret',
          'X-Forwarded-For': '192.0.2.42, 198.51.100.1',
        },
      }),
      cfEnv,
    );
    expect(learnerC.status).toBe(200);
  });

  it('fails closed and ignores forwarded viewer IP headers when TRUST_CLOUDFRONT_VIEWER_IP is true without CLOUDFRONT_ORIGIN_SECRET', async () => {
    const failClosedEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      RELAY_SESSION_RATE_LIMIT: '1',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };
    const first = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.7',
          'X-CF-Viewer-IP': '203.0.113.10',
        },
      }),
      failClosedEnv,
    );
    expect(first.status).toBe(200);

    const spoofedSecond = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.7',
          'X-CF-Viewer-IP': '203.0.113.99',
          'CloudFront-Viewer-Address': '203.0.113.88:1234',
          'X-Forwarded-For': '192.0.2.88',
        },
      }),
      failClosedEnv,
    );
    expect(spoofedSecond.status).toBe(429);
  });

  it('ignores CloudFront-Viewer-Address and X-Forwarded-For when TRUST_CLOUDFRONT_VIEWER_IP is unset', async () => {
    const strictEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      RELAY_SESSION_RATE_LIMIT: '1',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };
    const first = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.9',
          'CloudFront-Viewer-Address': '203.0.113.20:11111',
        },
      }),
      strictEnv,
    );
    expect(first.status).toBe(200);

    const second = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.9',
          'CloudFront-Viewer-Address': '203.0.113.99:22222',
          'X-Forwarded-For': '192.0.2.99',
        },
      }),
      strictEnv,
    );
    expect(second.status).toBe(429);
  });

  it('retries upstream GitHub 429 on /oauth/exchange and succeeds on subsequent 200', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 429,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'gho_retry_ok', scope: 'read:user user:email' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code: 'code_retry',
          redirect_uri: 'https://learners.mlsascp.prof/',
          app: 'learner',
        }),
      }),
      {
        ...BASE_ENV,
        ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ access_token: 'gho_retry_ok' });
  });

  it('cancels unconsumed upstream retry response body before retrying 429/5xx', async () => {
    const retryResponse = new Response('rate limited', {
      status: 429,
      headers: { 'Content-Type': 'text/plain' },
    });
    const cancelSpy = vi.spyOn(retryResponse.body!, 'cancel');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(retryResponse)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'gho_after_cancel', scope: 'read:user' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code: 'code_cancel_body',
          redirect_uri: 'https://learners.mlsascp.prof/',
          app: 'learner',
        }),
      }),
      {
        ...BASE_ENV,
        ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      },
    );
    expect(res.status).toBe(200);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('returns clear github_rate_limited error when upstream GitHub keeps returning 429', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('rate limited', {
        status: 429,
        headers: {
          'Content-Type': 'text/plain',
          'Retry-After': '12',
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('https://relay.example.com/oauth/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code: 'code_429',
          redirect_uri: 'https://learners.mlsascp.prof/',
          app: 'learner',
        }),
      }),
      {
        ...BASE_ENV,
        ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('12');
    expect(res.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
    await expect(res.json()).resolves.toEqual({
      error: 'github_rate_limited',
      error_description:
        'GitHub temporarily rate-limited sign-in. Please wait a few seconds and try again.',
      retry_after: 12,
    });
  });

  it('requires matching X-Origin-Verify before trusting X-CF-Viewer-IP when CLOUDFRONT_ORIGIN_SECRET is set', async () => {
    const secretEnv: Env = {
      ...BASE_ENV,
      ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
      TRUST_CLOUDFRONT_VIEWER_IP: 'true',
      CLOUDFRONT_ORIGIN_SECRET: 'test-origin-verify-secret',
      RELAY_SESSION_RATE_LIMIT: '1',
      SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    };

    // Valid X-Origin-Verify trusts X-CF-Viewer-IP (distinct buckets behind same CF-Connecting-IP)
    const okA = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'test-origin-verify-secret',
          'X-CF-Viewer-IP': '203.0.113.10',
        },
      }),
      secretEnv,
    );
    expect(okA.status).toBe(200);

    const okB = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'test-origin-verify-secret',
          'X-CF-Viewer-IP': '203.0.113.11',
        },
      }),
      secretEnv,
    );
    expect(okB.status).toBe(200);

    // Missing or wrong X-Origin-Verify ignores X-CF-Viewer-IP / CloudFront-Viewer-Address / X-Forwarded-For
    const badFirst = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-CF-Viewer-IP': '203.0.113.50',
        },
      }),
      secretEnv,
    );
    expect(badFirst.status).toBe(200);

    const badSecond = await worker.fetch(
      new Request('https://relay.example.com/oauth/session', {
        method: 'GET',
        headers: {
          Origin: 'https://learners.mlsascp.prof',
          'CF-Connecting-IP': '198.51.100.1',
          'X-Origin-Verify': 'wrong-secret',
          'X-CF-Viewer-IP': '203.0.113.99',
          'CloudFront-Viewer-Address': '203.0.113.88:1234',
          'X-Forwarded-For': '203.0.113.77',
        },
      }),
      secretEnv,
    );
    expect(badSecond.status).toBe(429);
  });
});

describe('lambda Function URL adapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearRelayRateLimitsForTests();
  });

  const LAMBDA_ENV: Env = {
    GITHUB_CLIENT_ID: 'client-id-123',
    GITHUB_CLIENT_SECRET: 'client-secret-456',
    ALLOWED_ORIGINS: 'https://educators.mlsascp.prof,https://learners.mlsascp.prof',
    SESSION_COOKIE_SECRET: 'super-secret-32-byte-encryption-key!',
    REQUIRE_REDIRECT_URI: 'true',
    TRUST_CLOUDFRONT_VIEWER_IP: 'true',
    CLOUDFRONT_ORIGIN_SECRET: 'test-origin-verify-secret',
    RELAY_SESSION_RATE_LIMIT: '1',
  };

  it('handles GET /health with 200 JSON response', async () => {
    const result = await lambdaHandler(
      {
        rawPath: '/health',
        rawQueryString: '',
        headers: { host: 'auth.mlsascp.prof' },
        requestContext: { http: { method: 'GET', path: '/health', sourceIp: '203.0.113.1' } },
      },
      LAMBDA_ENV,
    );

    expect(result.statusCode).toBe(200);
    expect(result.isBase64Encoded).toBe(false);
    expect(JSON.parse(result.body)).toEqual({
      ok: true,
      service: 'mls-oer-github-oauth-relay',
    });
  });

  it('forwards POST /oauth/exchange and emits Set-Cookie via result.cookies (and reads event.cookies on /oauth/session)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: 'gho_lambda_token_abc',
            token_type: 'bearer',
            scope: 'read:user user:email',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          },
        ),
      ),
    );

    const exchangeRes = await lambdaHandler(
      {
        rawPath: '/oauth/exchange',
        rawQueryString: '',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://educators.mlsascp.prof',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          code: 'valid_code_123',
          redirect_uri: 'https://educators.mlsascp.prof/',
          app: 'educator',
        }),
        requestContext: { http: { method: 'POST', path: '/oauth/exchange', sourceIp: '203.0.113.2' } },
      },
      LAMBDA_ENV,
    );

    expect(exchangeRes.statusCode).toBe(200);
    expect(JSON.parse(exchangeRes.body)).toMatchObject({ access_token: 'gho_lambda_token_abc' });
    expect(exchangeRes.headers['set-cookie']).toBeUndefined();
    expect(Array.isArray(exchangeRes.cookies)).toBe(true);
    expect(exchangeRes.cookies?.[0]).toContain('__Host-mls_oer_sso=');

    const cookiePair = exchangeRes.cookies![0].split(';')[0];
    const sessionRes = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        rawQueryString: 'app=educator',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://educators.mlsascp.prof',
        },
        cookies: [cookiePair],
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '203.0.113.2' } },
      },
      LAMBDA_ENV,
    );

    expect(sessionRes.statusCode).toBe(200);
    expect(JSON.parse(sessionRes.body)).toMatchObject({
      access_token: 'gho_lambda_token_abc',
      app: 'educator',
      sso_configured: true,
    });
  });

  it('respects X-Origin-Verify and X-CF-Viewer-IP rate-limit buckets through the Lambda adapter', async () => {
    const okA = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://learners.mlsascp.prof',
          'cf-connecting-ip': '198.51.100.1',
          'x-origin-verify': 'test-origin-verify-secret',
          'x-cf-viewer-ip': '203.0.113.10',
        },
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '198.51.100.1' } },
      },
      LAMBDA_ENV,
    );
    expect(okA.statusCode).toBe(200);

    const okB = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://learners.mlsascp.prof',
          'cf-connecting-ip': '198.51.100.1',
          'x-origin-verify': 'test-origin-verify-secret',
          'x-cf-viewer-ip': '203.0.113.11',
        },
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '198.51.100.1' } },
      },
      LAMBDA_ENV,
    );
    expect(okB.statusCode).toBe(200);

    const limitedA = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://learners.mlsascp.prof',
          'cf-connecting-ip': '198.51.100.1',
          'x-origin-verify': 'test-origin-verify-secret',
          'x-cf-viewer-ip': '203.0.113.10',
        },
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '198.51.100.1' } },
      },
      LAMBDA_ENV,
    );
    expect(limitedA.statusCode).toBe(429);
  });

  it('unconditionally overwrites spoofed cf-connecting-ip with requestContext.http.sourceIp', async () => {
    const first = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://learners.mlsascp.prof',
          'cf-connecting-ip': '198.51.100.111',
        },
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '203.0.113.55' } },
      },
      LAMBDA_ENV,
    );
    expect(first.statusCode).toBe(200);

    const spoofed = await lambdaHandler(
      {
        rawPath: '/oauth/session',
        headers: {
          host: 'auth.mlsascp.prof',
          origin: 'https://learners.mlsascp.prof',
          'cf-connecting-ip': '198.51.100.222',
        },
        requestContext: { http: { method: 'GET', path: '/oauth/session', sourceIp: '203.0.113.55' } },
      },
      LAMBDA_ENV,
    );
    expect(spoofed.statusCode).toBe(429);
  });
});

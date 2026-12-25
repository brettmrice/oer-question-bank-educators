import { isInstitutionalEmail, isVerifiedEducatorEmail } from './allowedEducatorDomains';
import type { D1DatabaseLike, LearnerApiEnv, VerifiedGitHubUser } from './types';
import { checkRateLimit, parseAllowlist, parsePositiveIntEnv, sha256Hex } from './utils';

const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 500;
const NEGATIVE_AUTH_TTL_MS = 60 * 1000;
const NEGATIVE_AUTH_MAX_ENTRIES = 1_000;
const GITHUB_TIMEOUT_MS = 8_000;
const authCache = new Map<string, { expiresAt: number; user: VerifiedGitHubUser }>();
const negativeAuthCache = new Map<string, number>();

export type AuthResult =
  | { ok: true; user: VerifiedGitHubUser }
  | { ok: false; reason: 'unauthorized' | 'rate_limited' };

export function clearAuthCacheForTests(): void {
  authCache.clear();
  negativeAuthCache.clear();
}

export function evictUserFromAuthCache(githubId: number): void {
  for (const [k, entry] of authCache.entries()) {
    if (entry.user.githubId === githubId) {
      authCache.delete(k);
    }
  }
}

function recordNegativeAuth(tokenHash: string): void {
  const now = Date.now();
  if (negativeAuthCache.size >= NEGATIVE_AUTH_MAX_ENTRIES) {
    for (const [k, exp] of negativeAuthCache.entries()) {
      if (exp <= now) negativeAuthCache.delete(k);
    }
    if (negativeAuthCache.size >= NEGATIVE_AUTH_MAX_ENTRIES) {
      const oldestKey = negativeAuthCache.keys().next().value;
      if (oldestKey !== undefined) negativeAuthCache.delete(oldestKey);
    }
  }
  negativeAuthCache.set(tokenHash, now + NEGATIVE_AUTH_TTL_MS);
}

export async function authenticateGitHub(
  request: Request,
  env: LearnerApiEnv,
  fetchFn: typeof fetch,
  options?: { forceRefresh?: boolean },
): Promise<AuthResult> {
  const authHeader = request.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return { ok: false, reason: 'unauthorized' };
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { ok: false, reason: 'unauthorized' };

  const tokenHash = await sha256Hex(token);
  const nowMs = Date.now();
  const negExp = negativeAuthCache.get(tokenHash);
  if (negExp !== undefined) {
    if (negExp > nowMs) {
      return { ok: false, reason: 'unauthorized' };
    }
    negativeAuthCache.delete(tokenHash);
  }

  const forceRefresh = options?.forceRefresh === true;
  if (forceRefresh) {
    const ipAllowed = await checkRateLimit(env, request, 'gh-auth-refresh-ip', null, 20, 60_000);
    const tokenAllowed = ipAllowed
      ? await checkRateLimit(env, request, 'gh-auth-refresh', tokenHash, 10, 60_000)
      : false;
    if (!ipAllowed || !tokenAllowed) {
      return { ok: false, reason: 'rate_limited' };
    }
  }

  const cacheKey = await sha256Hex(
    `${token}|${env.EDUCATOR_EMAIL_ALLOWLIST ?? ''}|${env.EDUCATOR_AUTO_ALLOW_EDU ?? ''}|${env.EDUCATOR_REQUIRE_APPROVAL ?? ''}`,
  );
  if (!forceRefresh) {
    const cached = authCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > nowMs) {
        return { ok: true, user: cached.user };
      }
      authCache.delete(cacheKey);
    }
  }

  const authVerifyLimit = parsePositiveIntEnv(env.AUTH_VERIFY_RATE_LIMIT, 150, 10, 2000);
  if (!(await checkRateLimit(env, request, 'gh-auth-verify', null, authVerifyLimit, 60_000))) {
    return { ok: false, reason: 'rate_limited' };
  }

  const ghHeaders = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'oer-learner-api',
  };

  let userRes: Response;
  let emailsRes: Response | null = null;
  try {
    [userRes, emailsRes] = await Promise.all([
      fetchFn('https://api.github.com/user', {
        headers: ghHeaders,
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      }),
      fetchFn('https://api.github.com/user/emails', {
        headers: ghHeaders,
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      }).catch(() => null),
    ]);
  } catch {
    return { ok: false, reason: 'unauthorized' };
  }

  if (!userRes.ok) {
    if (userRes.status === 401 || userRes.status === 403) {
      recordNegativeAuth(tokenHash);
    }
    return { ok: false, reason: 'unauthorized' };
  }
  const userData = (await userRes.json()) as {
    id?: unknown;
    login?: unknown;
    name?: unknown;
  };
  if (typeof userData.id !== 'number' || typeof userData.login !== 'string') {
    return { ok: false, reason: 'unauthorized' };
  }

  const emailsDegraded =
    !emailsRes || emailsRes.status >= 500 || emailsRes.status === 429;
  const verifiedEmails: string[] = [];
  if (emailsRes && emailsRes.ok) {
    try {
      const emailRows = (await emailsRes.json()) as Array<{
        email?: unknown;
        verified?: unknown;
      }>;
      if (Array.isArray(emailRows)) {
        for (const row of emailRows) {
          if (row?.verified === true && typeof row.email === 'string') {
            verifiedEmails.push(row.email.trim().toLowerCase());
          }
        }
      }
    } catch {
      // ignore email parse errors
    }
  }

  const allowlist = parseAllowlist(env.EDUCATOR_EMAIL_ALLOWLIST);
  const autoAllowEdu = env.EDUCATOR_AUTO_ALLOW_EDU !== 'false';
  const requireApproval = env.EDUCATOR_REQUIRE_APPROVAL === 'true';
  const explicitEmailAllowlist = new Set(
    (env.EDUCATOR_EMAIL_ALLOWLIST ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@')),
  );
  const domainEducatorEmail =
    verifiedEmails.find((e) => isVerifiedEducatorEmail(e, allowlist, { autoAllowEdu })) ?? null;
  const exactAllowlistedEmail =
    verifiedEmails.find((e) => explicitEmailAllowlist.has(e)) ?? null;
  const educatorEmail = requireApproval ? exactAllowlistedEmail : domainEducatorEmail;
  const isInstitutionalLearner = verifiedEmails.some((e) => isInstitutionalEmail(e, allowlist));

  let isVerifiedEducator = educatorEmail !== null;
  let resolvedEducatorEmail = educatorEmail;
  try {
    const overrideRow = await env.DB.prepare(
      `SELECT status FROM educator_overrides WHERE github_id = ?`,
    )
      .bind(userData.id)
      .first<{ status: string }>();
    if (overrideRow?.status === 'revoked') {
      isVerifiedEducator = false;
      resolvedEducatorEmail = null;
    } else if (overrideRow?.status === 'approved') {
      isVerifiedEducator = true;
      resolvedEducatorEmail =
        educatorEmail ??
        domainEducatorEmail ??
        verifiedEmails[0] ??
        `${userData.login}@users.noreply.github.com`;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/no such table/i.test(msg)) {
      throw err;
    }
    // Allow graceful fallback only if migration 0003 has not been applied yet.
  }

  const verified: VerifiedGitHubUser = {
    githubId: userData.id,
    githubLogin: userData.login,
    displayName: typeof userData.name === 'string' ? userData.name : null,
    verifiedEmails,
    isInstitutionalLearner,
    isVerifiedEducator,
    educatorEmail: resolvedEducatorEmail,
  };

  if (!emailsDegraded) {
    if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) {
      const oldestKey = authCache.keys().next().value;
      if (oldestKey !== undefined) {
        authCache.delete(oldestKey);
      }
    }
    authCache.set(cacheKey, { expiresAt: Date.now() + AUTH_CACHE_TTL_MS, user: verified });
  }
  return { ok: true, user: verified };
}

export async function ensureLearnerRow(db: D1DatabaseLike, user: VerifiedGitHubUser): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO learners (github_id, github_login, display_name, contribute_benchmarks, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(github_id) DO UPDATE SET
         github_login = excluded.github_login,
         display_name = COALESCE(learners.display_name, excluded.display_name),
         updated_at = excluded.updated_at`,
    )
    .bind(user.githubId, user.githubLogin, user.displayName, now)
    .run();
}

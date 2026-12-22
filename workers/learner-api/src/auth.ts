import { isInstitutionalEmail, isVerifiedEducatorEmail } from './allowedEducatorDomains';
import type { D1DatabaseLike, LearnerApiEnv, VerifiedGitHubUser } from './types';
import { parseAllowlist, sha256Hex } from './utils';

const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 500;
const GITHUB_TIMEOUT_MS = 8_000;
const authCache = new Map<string, { expiresAt: number; user: VerifiedGitHubUser }>();

export function clearAuthCacheForTests(): void {
  authCache.clear();
}

export async function authenticateGitHub(
  request: Request,
  env: LearnerApiEnv,
  fetchFn: typeof fetch,
): Promise<VerifiedGitHubUser | null> {
  const authHeader = request.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const cacheKey = await sha256Hex(
    `${token}|${env.EDUCATOR_EMAIL_ALLOWLIST ?? ''}|${env.EDUCATOR_AUTO_ALLOW_EDU ?? ''}|${env.EDUCATOR_REQUIRE_APPROVAL ?? ''}`,
  );
  const nowMs = Date.now();
  const cached = authCache.get(cacheKey);
  if (cached) {
    if (cached.expiresAt > nowMs) {
      return cached.user;
    }
    authCache.delete(cacheKey);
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
    return null;
  }

  if (!userRes.ok) return null;
  const userData = (await userRes.json()) as {
    id?: unknown;
    login?: unknown;
    name?: unknown;
  };
  if (typeof userData.id !== 'number' || typeof userData.login !== 'string') {
    return null;
  }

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
  } catch {
    // Allow graceful fallback if migration 0003 has not been applied yet.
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

  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) {
    const oldestKey = authCache.keys().next().value;
    if (oldestKey !== undefined) {
      authCache.delete(oldestKey);
    }
  }
  authCache.set(cacheKey, { expiresAt: Date.now() + AUTH_CACHE_TTL_MS, user: verified });
  return verified;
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

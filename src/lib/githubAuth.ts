import { getAppMode } from '@/config/appMode';
import { isInstitutionalEmail, isVerifiedEducatorEmail } from '@/config/allowedEducatorDomains';
import { getGitHubConfig } from '@/config/github';
import {
  captureOAuthReturnSnapshot,
  stripOAuthQueryParamsFromSearch,
} from '@/lib/authReturnState';
import { sanitizeExternalHttpsUrl } from '@/lib/urlSafety';
import {
  clearUserWorkspaceDb,
  localDb,
  setActiveWorkspaceScope,
} from './db';

export interface GitHubSession {
  accessToken: string;
  githubId?: number;
  username: string;
  name: string | null;
  avatarUrl: string | null;
  authMethod: 'oauth' | 'pat';
  scopes: string[];
  verifiedEmails?: string[];
  connectedAt: string;
  sharedDevice?: boolean;
}

const SESSION_KEY = 'githubSession';
const SESSION_STORAGE_KEY = 'mls_oer_github_session';
const LEARNER_SESSION_KEY = 'githubSession_learner';
const LEARNER_SESSION_STORAGE_KEY = 'mls_oer_github_session_learner';
const OAUTH_STATE_STORAGE_KEY = 'mls_oer_github_oauth_state';
const OAUTH_PKCE_VERIFIER_KEY = 'mls_oer_github_pkce_verifier';
const OAUTH_SHARED_DEVICE_KEY = 'mls_oer_oauth_shared_device';
const PENDING_JOIN_CODE_KEY = 'mls_oer_pending_join_code';
const SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const ELEVATED_SCOPES = new Set(['gist', 'public_repo', 'repo']);

function sessionHasElevatedScope(scopes: readonly string[]): boolean {
  return scopes.some((s) => ELEVATED_SCOPES.has(s.trim().toLowerCase()));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string } | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle || typeof crypto.getRandomValues !== 'function') {
    return null;
  }
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const verifier = bytesToBase64Url(raw);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = bytesToBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

function getModeSessionKeys(): { idbKey: string; storageKey: string } {
  return getAppMode() === 'learner'
    ? { idbKey: LEARNER_SESSION_KEY, storageKey: LEARNER_SESSION_STORAGE_KEY }
    : { idbKey: SESSION_KEY, storageKey: SESSION_STORAGE_KEY };
}

function clearTransientOAuthStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    window.sessionStorage.removeItem(OAUTH_SHARED_DEVICE_KEY);
    window.sessionStorage.removeItem(OAUTH_PKCE_VERIFIER_KEY);
    window.sessionStorage.removeItem(PENDING_JOIN_CODE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function consumePendingJoinCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    const code = window.sessionStorage.getItem(PENDING_JOIN_CODE_KEY) ?? '';
    if (code) {
      window.sessionStorage.removeItem(PENDING_JOIN_CODE_KEY);
    }
    return code.trim().toUpperCase();
  } catch {
    return '';
  }
}

export function getUserScopeKey(session: Pick<GitHubSession, 'githubId' | 'username'>): string {
  if (typeof session.githubId === 'number' && Number.isFinite(session.githubId)) {
    return `gh_id_${session.githubId}`;
  }
  return `gh_${session.username.trim().toLowerCase()}`;
}

function generateOAuthState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function fetchVerifiedGitHubEmails(token: string): Promise<string[]> {
  try {
    const response = await fetch('https://api.github.com/user/emails', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      return [];
    }
    const data = (await response.json()) as Array<{
      email?: unknown;
      verified?: unknown;
    }>;
    if (!Array.isArray(data)) {
      return [];
    }
    const verified = new Set<string>();
    for (const entry of data) {
      if (entry?.verified === true && typeof entry.email === 'string') {
        const normalized = entry.email.trim().toLowerCase();
        if (normalized.includes('@')) {
          verified.add(normalized);
        }
      }
    }
    return Array.from(verified);
  } catch {
    return [];
  }
}

async function fetchGitHubViewer(token: string): Promise<{
  id?: number;
  login: string;
  name: string | null;
  avatar_url: string | null;
  scopes: string[];
  verifiedEmails: string[];
}> {
  const [response, verifiedEmails] = await Promise.all([
    fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }),
    fetchVerifiedGitHubEmails(token),
  ]);

  if (!response.ok) {
    let message = `GitHub authentication failed (${response.status}).`;
    try {
      const payload = (await response.json()) as { message?: string };
      if (payload?.message) {
        message = `GitHub authentication failed (${response.status}): ${payload.message}`;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  const rawScopes = response.headers?.get?.('x-oauth-scopes') ?? '';
  const scopes = rawScopes
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const data = (await response.json()) as {
    id?: number;
    login?: string;
    name?: string | null;
    avatar_url?: string | null;
  };

  if (!data.login) {
    throw new Error('GitHub user response did not include a login username.');
  }

  return {
    id: typeof data.id === 'number' ? data.id : undefined,
    login: data.login,
    name: data.name ?? null,
    avatar_url: data.avatar_url ?? null,
    scopes,
    verifiedEmails,
  };
}

export function isEmailAllowed(email: string, allowlist: string[]): boolean {
  return isVerifiedEducatorEmail(email, allowlist, { autoAllowEdu: false });
}

export function isEducatorContributor(
  session: GitHubSession | null | undefined,
  allowlist: string[] = getGitHubConfig().educatorEmailAllowlist,
): boolean {
  if (!session || !Array.isArray(session.verifiedEmails) || session.verifiedEmails.length === 0) {
    return false;
  }
  return session.verifiedEmails.some((email) => isEmailAllowed(email, allowlist));
}

export function isInstitutionalLearnerSession(
  session: GitHubSession | null | undefined,
  allowlist: string[] = getGitHubConfig().educatorEmailAllowlist,
): boolean {
  if (!session || !Array.isArray(session.verifiedEmails) || session.verifiedEmails.length === 0) {
    return false;
  }
  return session.verifiedEmails.some((email) => isInstitutionalEmail(email, allowlist));
}

export function hasGitHubScope(
  session: GitHubSession | null | undefined,
  requiredScope: string,
): boolean {
  if (!session || !Array.isArray(session.scopes)) {
    return false;
  }
  const target = requiredScope.trim().toLowerCase();
  if (!target) return false;
  const normalized = session.scopes.map((s) => s.trim().toLowerCase());
  if (target === 'public_repo') {
    return normalized.includes('public_repo') || normalized.includes('repo');
  }
  return normalized.includes(target);
}

export function hasGistScope(session: GitHubSession | null | undefined): boolean {
  return hasGitHubScope(session, 'gist');
}

export function hasPublicRepoScope(session: GitHubSession | null | undefined): boolean {
  return hasGitHubScope(session, 'public_repo');
}

export function hasFullEducatorScopes(session: GitHubSession | null | undefined): boolean {
  return hasGistScope(session) && hasPublicRepoScope(session);
}

function normalizeStoredSession(raw: unknown): GitHubSession | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const session = raw as Partial<GitHubSession>;
  if (!session.accessToken || !session.username) {
    return null;
  }
  const connectedAt = session.connectedAt ?? new Date().toISOString();
  const connectedMs = Date.parse(connectedAt);
  if (Number.isFinite(connectedMs) && Date.now() - connectedMs > SESSION_MAX_AGE_MS) {
    return null;
  }
  return {
    accessToken: session.accessToken,
    githubId: typeof session.githubId === 'number' ? session.githubId : undefined,
    username: session.username,
    name: session.name ?? null,
    avatarUrl: sanitizeExternalHttpsUrl(session.avatarUrl) ?? null,
    authMethod: session.authMethod === 'oauth' ? 'oauth' : 'pat',
    scopes: Array.isArray(session.scopes) ? session.scopes : [],
    verifiedEmails: Array.isArray(session.verifiedEmails)
      ? session.verifiedEmails.filter((e): e is string => typeof e === 'string')
      : [],
    connectedAt,
    sharedDevice: Boolean(session.sharedDevice),
  };
}

export async function getGitHubSession(): Promise<GitHubSession | null> {
  const appMode = getAppMode();
  const modeKeys = getModeSessionKeys();
  const candidates: Array<{ idbKey: string; storageKey: string; isFallback?: boolean }> =
    appMode === 'learner'
      ? [modeKeys, { idbKey: SESSION_KEY, storageKey: SESSION_STORAGE_KEY, isFallback: true }]
      : [modeKeys];

  for (const keys of candidates) {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(keys.storageKey);
        if (raw) {
          const parsed = normalizeStoredSession(JSON.parse(raw));
          if (parsed) {
            if (keys.isFallback && sessionHasElevatedScope(parsed.scopes)) {
              continue;
            }
            return parsed;
          }
          window.sessionStorage.removeItem(keys.storageKey);
        }
      } catch {
        // ignore sessionStorage read/parse errors
      }
    }
    const record = await localDb.appState.get(keys.idbKey);
    if (record?.value) {
      const parsed = normalizeStoredSession(record.value);
      if (parsed) {
        if (keys.isFallback && sessionHasElevatedScope(parsed.scopes)) {
          continue;
        }
        return parsed;
      }
      await localDb.appState.delete(keys.idbKey);
    }
  }
  return null;
}

export async function saveGitHubSession(session: GitHubSession): Promise<void> {
  const { idbKey, storageKey } = getModeSessionKeys();
  if (session.sharedDevice && typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(session));
      await localDb.appState.delete(idbKey);
      return;
    } catch {
      // fall through to IndexedDB if sessionStorage is unavailable
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // ignore sessionStorage errors
    }
  }
  await localDb.appState.put({
    key: idbKey,
    value: session,
  });
}

async function clearSharedSsoCookie(session?: GitHubSession | null): Promise<void> {
  const cfg = getGitHubConfig();
  if (!cfg.oauthRelayUrl) return;
  try {
    const shouldRevoke = session && session.authMethod === 'oauth' && session.accessToken;
    await fetch(`${cfg.oauthRelayUrl}/oauth/logout`, {
      method: 'POST',
      credentials: 'include',
      ...(shouldRevoke
        ? {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              access_token: session.accessToken,
              app: getAppMode() === 'learner' ? 'learner' : 'educator',
            }),
          }
        : {}),
    });
  } catch {
    // ignore network errors when clearing optional SSO cookie
  }
}

export async function hydrateSharedGitHubSession(): Promise<GitHubSession | null> {
  const cfg = getGitHubConfig();
  if (!cfg.oauthRelayUrl) {
    return null;
  }
  let res: Response;
  const appMode = getAppMode();
  try {
    res = await fetch(`${cfg.oauthRelayUrl}/oauth/session?app=${encodeURIComponent(appMode)}`, {
      method: 'GET',
      credentials: 'include',
    });
  } catch {
    return null;
  }
  if (!res.ok) {
    return null;
  }
  let payload: {
    access_token?: string | null;
    scope?: string;
    scope_restricted?: boolean;
    sharedDevice?: unknown;
  };
  try {
    payload = (await res.json()) as {
      access_token?: string | null;
      scope?: string;
      scope_restricted?: boolean;
      sharedDevice?: unknown;
    };
  } catch {
    return null;
  }
  const accessToken =
    typeof payload?.access_token === 'string' ? payload.access_token.trim() : '';
  if (!accessToken || payload.scope_restricted) {
    return null;
  }
  let viewer: Awaited<ReturnType<typeof fetchGitHubViewer>>;
  try {
    viewer = await fetchGitHubViewer(accessToken);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/\b401\b/.test(msg) || /unauthorized|invalid|expired/i.test(msg)) {
      await clearSharedSsoCookie();
    }
    return null;
  }
  const parsedScopes =
    typeof payload.scope === 'string' && payload.scope.trim().length > 0
      ? payload.scope.split(/[,\s]+/).filter(Boolean)
      : viewer.scopes;

  if (appMode === 'learner' && sessionHasElevatedScope(parsedScopes)) {
    return null;
  }

  const session: GitHubSession = {
    accessToken,
    githubId: viewer.id,
    username: viewer.login,
    name: viewer.name,
    avatarUrl: viewer.avatar_url,
    authMethod: 'oauth',
    scopes: parsedScopes,
    verifiedEmails: viewer.verifiedEmails,
    connectedAt: new Date().toISOString(),
    sharedDevice: Boolean((payload as { sharedDevice?: unknown }).sharedDevice),
  };
  await saveGitHubSession(session);
  return session;
}

export async function restoreGitHubSession(): Promise<{
  session: GitHubSession | null;
  inheritedFromSso: boolean;
}> {
  const local = await getGitHubSession();
  if (local) {
    return { session: local, inheritedFromSso: false };
  }
  const shared = await hydrateSharedGitHubSession();
  if (shared) {
    return { session: shared, inheritedFromSso: true };
  }
  return { session: null, inheritedFromSso: false };
}

export async function signOutGitHub(
  options: { clearUserCache?: boolean } = {},
): Promise<void> {
  const current = await getGitHubSession();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(LEARNER_SESSION_STORAGE_KEY);
      clearTransientOAuthStorage();
      window.localStorage.removeItem('giscus-session');
    } catch {
      // ignore storage errors
    }
  }
  await Promise.all([
    localDb.appState.delete(SESSION_KEY),
    localDb.appState.delete(LEARNER_SESSION_KEY),
    clearSharedSsoCookie(current),
  ]);
  setActiveWorkspaceScope('local');

  const shouldClearUserCache = options.clearUserCache ?? Boolean(current?.sharedDevice);
  if (shouldClearUserCache && current) {
    await clearUserWorkspaceDb(getUserScopeKey(current));
  }
}

export async function signInWithPersonalToken(
  rawToken: string,
  options: { sharedDevice?: boolean } = {},
): Promise<GitHubSession> {
  const token = rawToken.trim();
  if (!token) {
    throw new Error('Please paste a GitHub Personal Access Token.');
  }
  const viewer = await fetchGitHubViewer(token);
  const session: GitHubSession = {
    accessToken: token,
    githubId: viewer.id,
    username: viewer.login,
    name: viewer.name,
    avatarUrl: viewer.avatar_url,
    authMethod: 'pat',
    scopes: viewer.scopes,
    verifiedEmails: viewer.verifiedEmails,
    connectedAt: new Date().toISOString(),
    sharedDevice: Boolean(options.sharedDevice),
  };
  await saveGitHubSession(session);
  return session;
}

export function buildGitHubAuthorizeUrl(options: {
  elevateScopes?: boolean;
  codeChallenge?: string;
} = {}): { url: string; state: string; redirectUri: string } {
  const cfg = getGitHubConfig();
  if (!cfg.clientId || !cfg.oauthRelayUrl) {
    throw new Error(
      'GitHub OAuth relay is not configured in this environment. Use a Personal Access Token or deploy the Cloudflare Worker relay.',
    );
  }
  const state = generateOAuthState();
  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  try {
    window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, state);
    const joinCode = new URLSearchParams(window.location.search).get('join')?.trim().toUpperCase();
    if (joinCode) {
      window.sessionStorage.setItem(PENDING_JOIN_CODE_KEY, joinCode);
    }
  } catch {
    // ignore storage restriction errors
  }

  // Least-privilege default: only request repo/gist scopes when user explicitly opts in.
  const scope =
    options.elevateScopes && getAppMode() !== 'learner'
      ? 'gist public_repo user:email'
      : 'read:user user:email';
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    scope,
    state,
  });
  if (options.codeChallenge) {
    params.set('code_challenge', options.codeChallenge);
    params.set('code_challenge_method', 'S256');
  }
  return {
    url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    state,
    redirectUri,
  };
}

export async function startGitHubOAuthFlow(options: {
  sharedDevice?: boolean;
  elevateScopes?: boolean;
  onError?: (message: string) => void;
} = {}): Promise<void> {
  const navigate = (url: string) => {
    window.location.assign(url);
  };
  if (typeof window !== 'undefined') {
    captureOAuthReturnSnapshot();
    try {
      if (options.sharedDevice) {
        window.sessionStorage.setItem(OAUTH_SHARED_DEVICE_KEY, '1');
      } else {
        window.sessionStorage.removeItem(OAUTH_SHARED_DEVICE_KEY);
      }
      window.sessionStorage.removeItem(OAUTH_PKCE_VERIFIER_KEY);
    } catch {
      // ignore storage restriction errors
    }
  }
  try {
    const pkce = await createPkcePair();
    if (!pkce) {
      throw new Error(
        'GitHub sign-in requires browser WebCrypto PKCE support (HTTPS or localhost).',
      );
    }
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(OAUTH_PKCE_VERIFIER_KEY, pkce.verifier);
      } catch {
        // ignore storage restriction errors
      }
    }
    const { url } = buildGitHubAuthorizeUrl({
      elevateScopes: options.elevateScopes,
      codeChallenge: pkce.challenge,
    });
    navigate(url);
  } catch (err) {
    clearTransientOAuthStorage();
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to initialize secure GitHub OAuth PKCE flow.';
    if (options.onError) {
      options.onError(message);
      return;
    }
    throw new Error(message);
  }
}

export interface OAuthCallbackResult {
  handled: boolean;
  session?: GitHubSession;
  error?: string;
}

let pendingOAuthCallback: { search: string; promise: Promise<OAuthCallbackResult> } | null = null;

export async function completeGitHubOAuthCallback(
  searchString?: string,
): Promise<OAuthCallbackResult> {
  if (typeof window === 'undefined') {
    return { handled: false };
  }

  const rawSearch = searchString ?? window.location.search;
  if (!rawSearch) {
    return { handled: false };
  }

  const params = new URLSearchParams(rawSearch);
  const oauthError = params.get('error')?.trim();
  const oauthErrorDesc = params.get('error_description')?.trim();
  const code = params.get('code')?.trim();
  const state = params.get('state')?.trim();

  if (!code && !oauthError) {
    return { handled: false };
  }

  // Deduplicate concurrent calls (e.g. React StrictMode double-mount) for the same callback query.
  if (pendingOAuthCallback && pendingOAuthCallback.search === rawSearch) {
    return pendingOAuthCallback.promise;
  }

  const run = async (): Promise<OAuthCallbackResult> => {
    const remainingSearch = stripOAuthQueryParamsFromSearch(window.location.search);
    const cleanUrl = `${window.location.pathname}${remainingSearch}${window.location.hash}`;
    const clearQueryParams = () => {
      try {
        window.history.replaceState(null, '', cleanUrl || '/');
      } catch {
        // ignore history errors in test runners
      }
    };

    if (oauthError) {
      clearTransientOAuthStorage();
      clearQueryParams();
      return {
        handled: true,
        error: oauthErrorDesc || `GitHub sign-in failed (${oauthError}).`,
      };
    }

    if (!code) {
      return { handled: false };
    }

    let expectedState: string | null = null;
    try {
      expectedState = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
      window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    } catch {
      expectedState = null;
    }

    if (!expectedState || !state || state !== expectedState) {
      clearTransientOAuthStorage();
      clearQueryParams();
      return {
        handled: true,
        error: 'GitHub OAuth state mismatch. Please try signing in again.',
      };
    }

    const cfg = getGitHubConfig();
    if (!cfg.oauthRelayUrl) {
      clearTransientOAuthStorage();
      clearQueryParams();
      return {
        handled: true,
        error: 'OAuth relay URL is not configured; cannot exchange GitHub authorization code.',
      };
    }

    let sharedDevice = false;
    let codeVerifier: string | undefined;
    try {
      sharedDevice = window.sessionStorage.getItem(OAUTH_SHARED_DEVICE_KEY) === '1';
      window.sessionStorage.removeItem(OAUTH_SHARED_DEVICE_KEY);
      codeVerifier = window.sessionStorage.getItem(OAUTH_PKCE_VERIFIER_KEY) ?? undefined;
      window.sessionStorage.removeItem(OAUTH_PKCE_VERIFIER_KEY);
    } catch {
      sharedDevice = false;
      codeVerifier = undefined;
    }

    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    try {
      const relayRes = await fetch(`${cfg.oauthRelayUrl}/oauth/exchange`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code,
          redirect_uri: redirectUri,
          ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
          app: getAppMode(),
          shared_device: sharedDevice,
        }),
      });

      const tokenPayload = (await relayRes.json()) as {
        access_token?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (!relayRes.ok || !tokenPayload.access_token) {
        clearTransientOAuthStorage();
        clearQueryParams();
        return {
          handled: true,
          error:
            tokenPayload.error_description ||
            tokenPayload.error ||
            `OAuth token exchange failed (${relayRes.status}).`,
        };
      }

      const viewer = await fetchGitHubViewer(tokenPayload.access_token);
      const parsedScopes = tokenPayload.scope
        ? tokenPayload.scope.split(/[,\s]+/).filter(Boolean)
        : viewer.scopes;

      const session: GitHubSession = {
        accessToken: tokenPayload.access_token,
        githubId: viewer.id,
        username: viewer.login,
        name: viewer.name,
        avatarUrl: viewer.avatar_url,
        authMethod: 'oauth',
        scopes: parsedScopes,
        verifiedEmails: viewer.verifiedEmails,
        connectedAt: new Date().toISOString(),
        sharedDevice,
      };
      await saveGitHubSession(session);
      clearQueryParams();
      return { handled: true, session };
    } catch (err) {
      clearTransientOAuthStorage();
      clearQueryParams();
      return {
        handled: true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const promise = run();
  pendingOAuthCallback = { search: rawSearch, promise };
  try {
    return await promise;
  } finally {
    if (pendingOAuthCallback?.promise === promise) {
      pendingOAuthCallback = null;
    }
  }
}

/**
 * Re-fetches the authenticated GitHub viewer profile and verified email list,
 * persisting the updated session without resetting auth metadata.
 */
export async function refreshGitHubSessionEmails(
  session: GitHubSession,
): Promise<GitHubSession> {
  const viewer = await fetchGitHubViewer(session.accessToken);
  const updated: GitHubSession = {
    ...session,
    githubId: viewer.id ?? session.githubId,
    username: viewer.login,
    name: viewer.name,
    avatarUrl: viewer.avatar_url,
    scopes: viewer.scopes.length > 0 ? viewer.scopes : session.scopes,
    verifiedEmails: viewer.verifiedEmails,
  };
  await saveGitHubSession(updated);
  return updated;
}

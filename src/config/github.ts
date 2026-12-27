import { isLearnerMode } from './appMode';
import { ALLOWED_EDUCATOR_DOMAINS } from './allowedEducatorDomains';

export interface GitHubConfig {
  repo: `${string}/${string}`;
  clientId: string | null;
  oauthRelayUrl: string | null;
  giscusRepoId: string | null;
  giscusCategory: string;
  giscusCategoryId: string | null;
  educatorEmailAllowlist: string[];
  isOAuthConfigured: boolean;
  isGiscusConfigured: boolean;
}

const DEFAULT_GITHUB_REPO = 'brettmrice/mls-oer-question-bank';
const DEFAULT_EDUCATOR_ALLOWLIST = ['edu'];

function isEduAutoAllowed(): boolean {
  return String(import.meta.env.VITE_EDUCATOR_AUTO_ALLOW_EDU ?? '').trim().toLowerCase() !== 'false';
}

function cleanEnv(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseEducatorEmailAllowlist(raw: unknown): string[] {
  const cleaned = cleanEnv(raw);
  const customEntries = cleaned
    ? cleaned
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0)
    : [];
  const defaultAllowlist = isEduAutoAllowed() ? DEFAULT_EDUCATOR_ALLOWLIST : [];
  return Array.from(
    new Set([...customEntries, ...defaultAllowlist, ...ALLOWED_EDUCATOR_DOMAINS]),
  );
}

export function getGitHubConfig(): GitHubConfig {
  const rawRepo = cleanEnv(import.meta.env.VITE_GITHUB_REPO) ?? DEFAULT_GITHUB_REPO;
  const repo = (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(rawRepo) ? rawRepo : DEFAULT_GITHUB_REPO) as `${string}/${string}`;
  const clientId = isLearnerMode()
    ? (cleanEnv(import.meta.env.VITE_LEARNER_GITHUB_CLIENT_ID) ??
        cleanEnv(import.meta.env.VITE_GITHUB_CLIENT_ID))
    : cleanEnv(import.meta.env.VITE_GITHUB_CLIENT_ID);
  const rawRelay = cleanEnv(import.meta.env.VITE_OAUTH_RELAY_URL);
  const oauthRelayUrl = rawRelay ? rawRelay.replace(/\/+$/, '') : null;
  const giscusRepoId = cleanEnv(import.meta.env.VITE_GISCUS_REPO_ID);
  const giscusCategory = cleanEnv(import.meta.env.VITE_GISCUS_CATEGORY) ?? 'Question Discussions';
  const giscusCategoryId = cleanEnv(import.meta.env.VITE_GISCUS_CATEGORY_ID);
  const educatorEmailAllowlist = parseEducatorEmailAllowlist(import.meta.env.VITE_EDUCATOR_EMAIL_ALLOWLIST);

  return {
    repo,
    clientId,
    oauthRelayUrl,
    giscusRepoId,
    giscusCategory,
    giscusCategoryId,
    educatorEmailAllowlist,
    isOAuthConfigured: Boolean(clientId && oauthRelayUrl),
    isGiscusConfigured: Boolean(giscusRepoId && giscusCategoryId),
  };
}

export function getRepoOwnerAndName(repo: string): { owner: string; name: string } {
  const [owner = 'brettmrice', name = 'mls-oer-question-bank'] = repo.split('/');
  return { owner, name };
}

import type { QuizSidebarMode } from '@/components/QuizBuilderSidebar';
import type { AssessmentsSessionState } from '@/learner/assessmentsSessionState';
import type { FilterState } from '@/types/question';

export type EducatorUrlView = 'explore' | 'courses';
export type LearnerUrlTab = 'assessments' | 'history' | 'stats' | 'educators';

export type EducatorOpenModalSnapshot =
  | { type: 'sync' }
  | { type: 'feedback' }
  | { type: 'errata'; questionId: string }
  | {
      type: 'remix';
      sourceQuestionId: string | null;
      parentQuestionId: string | null;
      editingRemixId: string | null;
    }
  | null;

export interface EducatorOAuthReturnSnapshot {
  appMode: 'educator';
  savedAt: number;
  urlHash: string;
  urlSearch: string;
  activeView: EducatorUrlView;
  sidebarMode: 'explore' | 'search';
  filtersByMode: {
    explore: FilterState;
    search: FilterState;
  };
  quizBuilderMode: QuizSidebarMode;
  managedQuizId: string | null;
  managedPrebuiltId: string | null;
  openModal: EducatorOpenModalSnapshot;
}

export interface LearnerOAuthReturnSnapshot {
  appMode: 'learner';
  savedAt: number;
  urlHash: string;
  urlSearch: string;
  activeTab: LearnerUrlTab;
  assessmentsSession: AssessmentsSessionState;
}

export type OAuthReturnSnapshot = EducatorOAuthReturnSnapshot | LearnerOAuthReturnSnapshot;

export type OAuthReturnSnapshotPayload =
  | Omit<EducatorOAuthReturnSnapshot, 'savedAt' | 'urlHash' | 'urlSearch'>
  | Omit<LearnerOAuthReturnSnapshot, 'savedAt' | 'urlHash' | 'urlSearch'>;

const OAUTH_RETURN_STATE_KEY = 'mls_oer_oauth_return_state';
const OAUTH_RETURN_TTL_MS = 15 * 60 * 1000;
const OAUTH_TRANSIENT_PARAMS = ['code', 'state', 'error', 'error_description'] as const;

let snapshotProvider: (() => OAuthReturnSnapshotPayload) | null = null;

function stripOAuthParams(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of OAUTH_TRANSIENT_PARAMS) {
    params.delete(key);
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

export function stripOAuthQueryParamsFromSearch(search: string): string {
  return stripOAuthParams(search);
}

export function readEducatorViewFromUrl(search?: string): EducatorUrlView {
  const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!raw) return 'explore';
  const view = new URLSearchParams(raw).get('view')?.trim().toLowerCase();
  return view === 'courses' ? 'courses' : 'explore';
}

export function syncEducatorViewToUrl(
  view: EducatorUrlView,
  options: { replace?: boolean } = {},
): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (view === 'explore') {
    params.delete('view');
  } else {
    params.set('view', view);
  }
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;
  try {
    if (options.replace) {
      window.history.replaceState(null, '', nextUrl);
    } else {
      window.history.pushState(null, '', nextUrl);
    }
  } catch {
    // ignore history errors in restricted environments / test runners
  }
}

export function readLearnerTabFromUrl(search?: string): LearnerUrlTab {
  const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!raw) return 'assessments';
  const tab = new URLSearchParams(raw).get('tab')?.trim().toLowerCase();
  if (tab === 'history' || tab === 'stats' || tab === 'educators') {
    return tab;
  }
  return 'assessments';
}

export function syncLearnerTabToUrl(
  tab: LearnerUrlTab,
  options: { replace?: boolean } = {},
): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (tab === 'assessments') {
    params.delete('tab');
  } else {
    params.set('tab', tab);
  }
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;
  try {
    if (options.replace) {
      window.history.replaceState(null, '', nextUrl);
    } else {
      window.history.pushState(null, '', nextUrl);
    }
  } catch {
    // ignore history errors in restricted environments / test runners
  }
}

export function registerOAuthReturnSnapshotProvider(
  provider: (() => OAuthReturnSnapshotPayload) | null,
): void {
  snapshotProvider = provider;
}

function trimLearnerSnapshotForQuota(snapshot: LearnerOAuthReturnSnapshot): LearnerOAuthReturnSnapshot {
  return {
    ...snapshot,
    assessmentsSession: {
      ...snapshot.assessmentsSession,
      customBuild: {
        ...snapshot.assessmentsSession.customBuild,
        preview: null,
        groups: snapshot.assessmentsSession.customBuild.groups.map((g) => ({
          ...g,
          poolQuestions: [],
          isRefining: false,
        })),
      },
    },
  };
}

export function captureOAuthReturnSnapshot(): void {
  if (typeof window === 'undefined' || !snapshotProvider) return;
  let payload: OAuthReturnSnapshotPayload;
  try {
    payload = snapshotProvider();
  } catch {
    return;
  }
  const snapshot: OAuthReturnSnapshot = {
    ...payload,
    savedAt: Date.now(),
    urlHash: window.location.hash || '',
    urlSearch: stripOAuthParams(window.location.search),
  };
  try {
    window.sessionStorage.setItem(OAUTH_RETURN_STATE_KEY, JSON.stringify(snapshot));
  } catch {
    if (snapshot.appMode === 'learner') {
      try {
        window.sessionStorage.setItem(
          OAUTH_RETURN_STATE_KEY,
          JSON.stringify(trimLearnerSnapshotForQuota(snapshot)),
        );
      } catch {
        // ignore storage quota errors
      }
    }
  }
}

export function peekOAuthReturnSnapshot<M extends 'educator' | 'learner'>(
  expectedAppMode: M,
): Extract<OAuthReturnSnapshot, { appMode: M }> | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(OAUTH_RETURN_STATE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearOAuthReturnSnapshot();
    return null;
  }
  if (!parsed || typeof parsed !== 'object') {
    clearOAuthReturnSnapshot();
    return null;
  }
  const candidate = parsed as Partial<OAuthReturnSnapshot>;
  if (
    candidate.appMode !== expectedAppMode ||
    typeof candidate.savedAt !== 'number' ||
    !Number.isFinite(candidate.savedAt) ||
    Date.now() - candidate.savedAt > OAUTH_RETURN_TTL_MS ||
    Date.now() - candidate.savedAt < -60_000
  ) {
    clearOAuthReturnSnapshot();
    return null;
  }
  return candidate as Extract<OAuthReturnSnapshot, { appMode: M }>;
}

export function clearOAuthReturnSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(OAUTH_RETURN_STATE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function restoreUrlFromOAuthSnapshot(
  snapshot: Pick<OAuthReturnSnapshot, 'urlHash' | 'urlSearch'>,
): void {
  if (typeof window === 'undefined') return;
  const currentParams = new URLSearchParams(window.location.search);
  const savedParams = new URLSearchParams(stripOAuthParams(snapshot.urlSearch || ''));
  let changed = false;

  for (const [key, value] of savedParams.entries()) {
    if (!currentParams.has(key)) {
      currentParams.set(key, value);
      changed = true;
    }
  }

  let nextHash = window.location.hash;
  if (!nextHash && snapshot.urlHash) {
    nextHash = snapshot.urlHash;
    changed = true;
  }

  if (!changed) return;
  const nextSearch = currentParams.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
  try {
    window.history.replaceState(null, '', nextUrl || '/');
  } catch {
    // ignore history errors in restricted environments / test runners
  }
}

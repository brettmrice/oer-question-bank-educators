import { getLearnerApiBaseUrl } from '@/config/appMode';

export const TELEMETRY_CONSENT_VERSION = '2026-12-v1';
export const TELEMETRY_LOCAL_MAX_EVENTS = 2_000;
export const TELEMETRY_LOCAL_MAX_AGE_DAYS = 30;
export const TELEMETRY_BATCH_SIZE = 30;
export const TELEMETRY_FLUSH_INTERVAL_MS = 15_000;
export const TELEMETRY_MAX_ISSUE_EVENTS = 250;
export const TELEMETRY_DEFAULT_ISSUE_EVENTS = 50;

export interface TelemetryConfig {
  /** Whether cloud telemetry uploads are enabled for this build. */
  enabled: boolean;
  /** Base URL for the Cloudflare Worker hosting /api/telemetry/*. */
  apiBaseUrl: string | null;
  /** Optional public display URL for the private research dataset GitHub repo. */
  datasetRepoUrl: string | null;
  /** Whether dev/localhost builds may send events to the cloud endpoint. */
  allowDevCloud: boolean;
}

function cleanUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, '');
}

function isLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function getTelemetryConfig(): TelemetryConfig {
  const rawEnabled = String(import.meta.env.VITE_TELEMETRY_ENABLED ?? '').trim().toLowerCase();
  const explicitDisabled = rawEnabled === 'false' || rawEnabled === '0';
  const explicitEnabled = rawEnabled === 'true' || rawEnabled === '1';
  const allowDevCloud =
    String(import.meta.env.VITE_TELEMETRY_ALLOW_DEV ?? '').trim().toLowerCase() === 'true';

  const apiBaseUrl =
    cleanUrl(import.meta.env.VITE_TELEMETRY_API_URL) ?? getLearnerApiBaseUrl();
  const datasetRepoUrl = cleanUrl(import.meta.env.VITE_TELEMETRY_DATASET_REPO_URL);

  const enabled =
    !explicitDisabled &&
    Boolean(apiBaseUrl) &&
    (explicitEnabled || !import.meta.env.DEV) &&
    (!isLocalhost() || allowDevCloud);

  return {
    enabled,
    apiBaseUrl,
    datasetRepoUrl,
    allowDevCloud,
  };
}

export const STUDY_DISCLOSURE_COPY = {
  title: 'Help Improve This Open Educational Resource',
  shortSummary:
    'Join our optional usage research study by sharing anonymous interaction metadata from your session. Zero personal information or typed text is ever collected.',
  purpose:
    'Aggregated interaction patterns (navigation paths, search mode & latency, item dwell time, answer changes, and UX friction events) and de-identified question accuracy/option selection counts help educators and developers refine the question bank, search, and practice tools.',
  collected: [
    'Workflow & navigation events (views, tabs, filter codes, export formats, exam lifecycle)',
    'Item-level study timing & global benchmarks (de-identified accuracy, option selections, response timing, flag toggles, rationale views)',
    'Search diagnostics (keyword vs. semantic mode, query length, word count, latency, result count)',
    'UX friction & performance (error categories, shard/model load timing, viewport class, theme)',
    'Coarse pointer & scroll signals (25/50/75/100% scroll milestones, tagged hover dwell >=500ms, rage clicks)',
  ],
  neverCollected: [
    'Names, email addresses, GitHub handles, IP addresses, or browser fingerprints',
    'Raw search queries, custom quiz titles, course names, or remixed question text',
    'Any cloud events before you click Participate',
  ],
  retentionNote:
    'You can pause or opt out at any time in Settings. Because shared research snapshots are anonymous and may already be copied by participants, previously contributed anonymous events cannot be retroactively removed.',
  repoAccessNote:
    'When signed in with GitHub and opted in, you will automatically receive a read-only collaborator invite to the private research dataset repository. Opting out revokes that repository access.',
  localLogNote:
    'A local on-device diagnostic log (up to 2,000 events / 30 days) is kept privately in your browser so you can inspect it, optionally include it when joining the study, or attach recent events to bug reports.',
} as const;

import type { PortalKey } from './types';

export function sanitizeLabel(
  value: string | null | undefined,
  fallback = 'Unknown',
): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower === '(not set)' || lower === '(other)' || lower === 'not set' || lower === 'unknown') {
    return fallback;
  }
  return trimmed;
}

/**
 * Enforces small-cell suppression for public reporting.
 * Rows with `users < minCount` are excluded from individual display and rolled
 * into `otherLabel` ONLY if their combined sum is itself `>= minCount`,
 * preventing single-cell subtraction inference.
 */
export function suppressSmallCells<T extends { label: string; users: number }>(
  rows: T[],
  minCount = 5,
  otherLabel = 'Other',
): { items: Array<{ label: string; users: number }>; suppressedBuckets: number } {
  const merged = new Map<string, number>();
  for (const row of rows) {
    const label = sanitizeLabel(row.label, otherLabel);
    const count = Number.isFinite(row.users) ? Math.max(0, Math.round(row.users)) : 0;
    if (count === 0) continue;
    merged.set(label, (merged.get(label) ?? 0) + count);
  }

  const kept: Array<{ label: string; users: number }> = [];
  let suppressedSum = 0;
  let suppressedBuckets = 0;

  for (const [label, users] of merged.entries()) {
    if (label === otherLabel) {
      suppressedSum += users;
      suppressedBuckets += 1;
      continue;
    }
    if (users < minCount) {
      suppressedSum += users;
      suppressedBuckets += 1;
    } else {
      kept.push({ label, users });
    }
  }

  kept.sort((a, b) => b.users - a.users || a.label.localeCompare(b.label));

  if (suppressedSum >= minCount) {
    kept.push({ label: otherLabel, users: suppressedSum });
  }

  return { items: kept, suppressedBuckets };
}

export function classifyPortal(
  appMode: string | null | undefined,
  hostName: string | null | undefined,
): PortalKey {
  const mode = (appMode ?? '').trim().toLowerCase();
  if (mode === 'landing') return 'landing';
  if (mode === 'educator' || mode === 'educators') return 'educator';
  if (mode === 'learner' || mode === 'learners') return 'learner';

  const host = (hostName ?? '').trim().toLowerCase();
  if (host.startsWith('educators.')) return 'educator';
  if (host.startsWith('learners.')) return 'learner';
  if (host === 'mlsascp.prof' || host === 'www.mlsascp.prof') return 'landing';
  return 'other';
}

export function stripQueryString(pagePath: string | null | undefined): string {
  const raw = (pagePath ?? '').trim();
  if (!raw) return '/';
  const qIdx = raw.indexOf('?');
  const hIdx = raw.indexOf('#');
  let end = raw.length;
  if (qIdx >= 0 && qIdx < end) end = qIdx;
  if (hIdx >= 0 && hIdx < end) end = hIdx;
  const cleaned = raw.slice(0, end) || '/';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

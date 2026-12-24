import Dexie, { type Table } from 'dexie';
import {
  TELEMETRY_LOCAL_MAX_AGE_DAYS,
  TELEMETRY_LOCAL_MAX_EVENTS,
} from '@/config/telemetry';

export type TelemetryEventFamily =
  | 'consent'
  | 'workflow'
  | 'item'
  | 'search'
  | 'friction'
  | 'pointer';

export type CloudConsentState = 'undecided' | 'opted_in' | 'opted_out';

export type TelemetryViewportClass = 'mobile' | 'tablet' | 'desktop';

export interface TelemetryEventRecord {
  id: string;
  participantId: string;
  sessionId: string;
  appMode: 'educator' | 'learner';
  consentVersion: string;
  eventName: string;
  eventFamily: TelemetryEventFamily;
  clientTs: string;
  backfilled: boolean;
  viewportClass: TelemetryViewportClass;
  theme: 'light' | 'dark';
  appVersion: string;
  payload: Record<string, unknown>;
}

export interface LocalTelemetryRow extends TelemetryEventRecord {
  seq?: number;
  /** 0 = not yet uploaded to cloud research DB, 1 = uploaded */
  uploaded: 0 | 1;
}

export interface TelemetryPreferences {
  localEnabled: boolean;
  cloudConsent: CloudConsentState;
  consentVersion: string | null;
  consentUpdatedAt: string | null;
  linkAcrossCycles: boolean;
  participantId: string | null;
}

const PREFS_STORAGE_KEY = 'oer_telemetry_prefs_v1';
const CONSENT_COOKIE_NAME = 'oer_telemetry_consent_v1';
const SESSION_STORAGE_KEY = 'oer_telemetry_session_id';

const DEFAULT_PREFS: TelemetryPreferences = {
  localEnabled: true,
  cloudConsent: 'undecided',
  consentVersion: null,
  consentUpdatedAt: null,
  linkAcrossCycles: false,
  participantId: null,
};

type PrefListener = (prefs: TelemetryPreferences) => void;
const prefListeners = new Set<PrefListener>();
let crossTabListenersAttached = false;

function getSharedTelemetryCookieDomain(): string | null {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname.toLowerCase();
  if (host === 'mlsascp.prof' || host.endsWith('.mlsascp.prof')) {
    return '.mlsascp.prof';
  }
  return null;
}

function readSharedConsentCookie(): {
  cloudConsent: CloudConsentState;
  consentUpdatedAt: string;
  consentVersion?: string | null;
} | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  try {
    const parts = document.cookie.split(';');
    const prefix = `${CONSENT_COOKIE_NAME}=`;
    let rawValue: string | null = null;
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        rawValue = trimmed.slice(prefix.length);
        break;
      }
    }
    if (!rawValue) return null;
    const parsed = JSON.parse(decodeURIComponent(rawValue)) as {
      c?: unknown;
      t?: unknown;
      v?: unknown;
    };
    const c = parsed?.c;
    const t = parsed?.t;
    if (c !== 'opted_in' && c !== 'opted_out' && c !== 'undecided') return null;
    if (typeof t !== 'string' || !Number.isFinite(Date.parse(t))) return null;
    return {
      cloudConsent: c,
      consentUpdatedAt: t,
      consentVersion: typeof parsed?.v === 'string' ? parsed.v : undefined,
    };
  } catch {
    return null;
  }
}

function writeSharedConsentCookie(
  cloudConsent: CloudConsentState,
  consentUpdatedAt: string,
  consentVersion: string | null,
): void {
  if (typeof document === 'undefined') return;
  try {
    const payload: { c: CloudConsentState; t: string; v?: string } = {
      c: cloudConsent,
      t: consentUpdatedAt,
    };
    if (consentVersion) payload.v = consentVersion;
    const encoded = encodeURIComponent(JSON.stringify(payload));
    const domain = getSharedTelemetryCookieDomain();
    const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const attrs = [
      `${CONSENT_COOKIE_NAME}=${encoded}`,
      'Path=/',
      'Max-Age=31536000',
      'SameSite=Lax',
    ];
    if (domain) attrs.push(`Domain=${domain}`);
    if (isHttps) attrs.push('Secure');
    document.cookie = attrs.join('; ');
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateTelemetryId(prefix: string): string {
  return `${prefix}_${createUuid().replace(/-/g, '')}`;
}

function notifyPrefListeners(prefs: TelemetryPreferences): void {
  for (const listener of prefListeners) {
    listener(prefs);
  }
}

function handleCrossTabRefresh(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  notifyPrefListeners(readTelemetryPrefs());
}

export function readTelemetryPrefs(): TelemetryPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  let local: TelemetryPreferences = { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TelemetryPreferences>;
      const cloudConsent: CloudConsentState =
        parsed.cloudConsent === 'opted_in' || parsed.cloudConsent === 'opted_out'
          ? parsed.cloudConsent
          : 'undecided';
      const consentUpdatedAt =
        typeof parsed.consentUpdatedAt === 'string' &&
        Number.isFinite(Date.parse(parsed.consentUpdatedAt))
          ? parsed.consentUpdatedAt
          : null;
      local = {
        localEnabled: typeof parsed.localEnabled === 'boolean' ? parsed.localEnabled : true,
        cloudConsent,
        consentVersion: typeof parsed.consentVersion === 'string' ? parsed.consentVersion : null,
        consentUpdatedAt,
        linkAcrossCycles: Boolean(parsed.linkAcrossCycles),
        participantId:
          typeof parsed.participantId === 'string' && parsed.participantId.trim()
            ? parsed.participantId.trim()
            : null,
      };
    }
  } catch {
    local = { ...DEFAULT_PREFS };
  }

  const cookie = readSharedConsentCookie();
  if (cookie) {
    const localTs = local.consentUpdatedAt ? Date.parse(local.consentUpdatedAt) : NaN;
    const cookieTs = Date.parse(cookie.consentUpdatedAt);
    if (!Number.isFinite(localTs) || cookieTs > localTs) {
      local = {
        ...local,
        cloudConsent: cookie.cloudConsent,
        consentUpdatedAt: cookie.consentUpdatedAt,
        ...(cookie.consentVersion !== undefined ? { consentVersion: cookie.consentVersion } : {}),
      };
    }
  }

  return local;
}

export function writeTelemetryPrefs(next: TelemetryPreferences): TelemetryPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private-mode failures
    }
    if (next.consentUpdatedAt || next.cloudConsent !== 'undecided') {
      writeSharedConsentCookie(
        next.cloudConsent,
        next.consentUpdatedAt ?? new Date().toISOString(),
        next.consentVersion,
      );
    }
  }
  notifyPrefListeners(next);
  return next;
}

export function updateTelemetryPrefs(
  patch: Partial<TelemetryPreferences>,
): TelemetryPreferences {
  const current = readTelemetryPrefs();
  const next: TelemetryPreferences = {
    ...current,
    ...patch,
    ...(patch.cloudConsent !== undefined && patch.consentUpdatedAt === undefined
      ? { consentUpdatedAt: new Date().toISOString() }
      : {}),
  };
  return writeTelemetryPrefs(next);
}

export function reconcileTelemetryConsentFromRemote(remote: {
  cloudConsent?: CloudConsentState | null;
  consentUpdatedAt?: string | null;
}): { winner: 'remote' | 'local' | 'equal'; prefs: TelemetryPreferences } {
  const current = readTelemetryPrefs();
  const remoteTs = remote.consentUpdatedAt ? Date.parse(remote.consentUpdatedAt) : NaN;
  const localTs = current.consentUpdatedAt ? Date.parse(current.consentUpdatedAt) : NaN;

  if (
    (remote.cloudConsent === 'opted_in' || remote.cloudConsent === 'opted_out') &&
    Number.isFinite(remoteTs) &&
    (!Number.isFinite(localTs) || remoteTs > localTs)
  ) {
    const updated = writeTelemetryPrefs({
      ...current,
      cloudConsent: remote.cloudConsent,
      consentUpdatedAt: remote.consentUpdatedAt!,
    });
    return { winner: 'remote', prefs: updated };
  }

  if (
    current.cloudConsent !== 'undecided' &&
    Number.isFinite(localTs) &&
    (!Number.isFinite(remoteTs) || localTs > remoteTs)
  ) {
    return { winner: 'local', prefs: current };
  }

  return { winner: 'equal', prefs: current };
}

export function subscribeTelemetryPrefs(listener: PrefListener): () => void {
  prefListeners.add(listener);
  if (typeof window !== 'undefined' && !crossTabListenersAttached) {
    crossTabListenersAttached = true;
    window.addEventListener('focus', handleCrossTabRefresh);
    document.addEventListener('visibilitychange', handleCrossTabRefresh);
  }
  return () => {
    prefListeners.delete(listener);
    if (typeof window !== 'undefined' && prefListeners.size === 0 && crossTabListenersAttached) {
      crossTabListenersAttached = false;
      window.removeEventListener('focus', handleCrossTabRefresh);
      document.removeEventListener('visibilitychange', handleCrossTabRefresh);
    }
  };
}

export function getOrCreateParticipantId(): string {
  const prefs = readTelemetryPrefs();
  if (prefs.participantId) return prefs.participantId;
  const fresh = generateTelemetryId('p');
  updateTelemetryPrefs({ participantId: fresh });
  return fresh;
}

export function getOrCreateTelemetrySessionId(): string {
  if (typeof window === 'undefined') return generateTelemetryId('s');
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const fresh = generateTelemetryId('s');
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateTelemetryId('s');
  }
}

class OerLocalTelemetryDb extends Dexie {
  events!: Table<LocalTelemetryRow, number>;

  constructor() {
    super('oer-telemetry-local');
    this.version(1).stores({
      events: '++seq, id, clientTs, uploaded, eventFamily, eventName',
    });
  }
}

let dbInstance: OerLocalTelemetryDb | null = null;

export function getTelemetryDb(): OerLocalTelemetryDb {
  if (!dbInstance) {
    dbInstance = new OerLocalTelemetryDb();
  }
  return dbInstance;
}

/** Test helper to reset cached DB handle when switching IndexedDB mocks. */
export async function resetTelemetryDbForTests(): Promise<void> {
  if (dbInstance) {
    try {
      await dbInstance.delete();
    } catch {
      // ignore
    }
    dbInstance.close();
    dbInstance = null;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PREFS_STORAGE_KEY);
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  prefListeners.clear();
}

export async function pruneLocalTelemetryEvents(): Promise<number> {
  const db = getTelemetryDb();
  const cutoffIso = new Date(
    Date.now() - TELEMETRY_LOCAL_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  let removed = 0;
  try {
    removed += await db.events.where('clientTs').below(cutoffIso).delete();
    const count = await db.events.count();
    if (count > TELEMETRY_LOCAL_MAX_EVENTS) {
      const excess = count - TELEMETRY_LOCAL_MAX_EVENTS;
      const oldest = await db.events.orderBy('seq').limit(excess).primaryKeys();
      if (oldest.length > 0) {
        await db.events.bulkDelete(oldest);
        removed += oldest.length;
      }
    }
  } catch {
    // Ignore IndexedDB errors on restricted browsers
  }
  return removed;
}

let appendsSincePrune = 0;

export async function appendLocalTelemetryEvent(
  event: TelemetryEventRecord,
  uploaded: 0 | 1 = 0,
): Promise<void> {
  const db = getTelemetryDb();
  try {
    await db.events.add({
      ...event,
      uploaded,
    });
    appendsSincePrune += 1;
    if (appendsSincePrune >= 25) {
      appendsSincePrune = 0;
      await pruneLocalTelemetryEvents();
    }
  } catch {
    // Ignore IndexedDB errors on restricted browsers
  }
}

export async function getRecentLocalTelemetryEvents(limit: number): Promise<LocalTelemetryRow[]> {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];
  try {
    const rows = await getTelemetryDb().events.orderBy('seq').reverse().limit(safeLimit).toArray();
    return rows.reverse();
  } catch {
    return [];
  }
}

export async function getUnsyncedLocalTelemetryEvents(): Promise<LocalTelemetryRow[]> {
  try {
    return await getTelemetryDb().events.where('uploaded').equals(0).sortBy('seq');
  } catch {
    return [];
  }
}

export async function markLocalTelemetryEventsUploaded(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const idSet = new Set(ids);
    await getTelemetryDb()
      .events.where('id')
      .anyOf(Array.from(idSet))
      .modify({ uploaded: 1 });
  } catch {
    // ignore
  }
}

export async function countLocalTelemetryEvents(): Promise<number> {
  try {
    return await getTelemetryDb().events.count();
  } catch {
    return 0;
  }
}

export async function countUnsyncedLocalTelemetryEvents(): Promise<number> {
  try {
    return await getTelemetryDb().events.where('uploaded').equals(0).count();
  } catch {
    return 0;
  }
}

export async function clearLocalTelemetryEvents(): Promise<void> {
  try {
    await getTelemetryDb().events.clear();
  } catch {
    // ignore
  }
}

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
  linkAcrossCycles: boolean;
  participantId: string | null;
}

const PREFS_STORAGE_KEY = 'oer_telemetry_prefs_v1';
const SESSION_STORAGE_KEY = 'oer_telemetry_session_id';

const DEFAULT_PREFS: TelemetryPreferences = {
  localEnabled: true,
  cloudConsent: 'undecided',
  consentVersion: null,
  linkAcrossCycles: false,
  participantId: null,
};

type PrefListener = (prefs: TelemetryPreferences) => void;
const prefListeners = new Set<PrefListener>();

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

export function readTelemetryPrefs(): TelemetryPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<TelemetryPreferences>;
    const cloudConsent: CloudConsentState =
      parsed.cloudConsent === 'opted_in' || parsed.cloudConsent === 'opted_out'
        ? parsed.cloudConsent
        : 'undecided';
    return {
      localEnabled: typeof parsed.localEnabled === 'boolean' ? parsed.localEnabled : true,
      cloudConsent,
      consentVersion: typeof parsed.consentVersion === 'string' ? parsed.consentVersion : null,
      linkAcrossCycles: Boolean(parsed.linkAcrossCycles),
      participantId:
        typeof parsed.participantId === 'string' && parsed.participantId.trim()
          ? parsed.participantId.trim()
          : null,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writeTelemetryPrefs(next: TelemetryPreferences): TelemetryPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }
  for (const listener of prefListeners) {
    listener(next);
  }
  return next;
}

export function updateTelemetryPrefs(
  patch: Partial<TelemetryPreferences>,
): TelemetryPreferences {
  const current = readTelemetryPrefs();
  return writeTelemetryPrefs({ ...current, ...patch });
}

export function subscribeTelemetryPrefs(listener: PrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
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

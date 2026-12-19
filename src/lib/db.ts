import Dexie, { type Table } from 'dexie';
import type { QuizStructure } from '@/lib/quizStructure';
import type {
  AdaptiveMode,
  AdaptivePresetId,
  FilterState,
  PassFailBand,
  QuestionRecord,
} from '@/types/question';

export interface DownloadedShardRecord {
  shardId: string;
  topicCode: string;
  vecSha256: string;
  idsSha256: string;
  totalBytes: number;
  cachedAt: string;
}

export interface QuizRemixProvenance {
  title: string;
  author?: string;
  shareUrl?: string;
  remixedAt: string;
}

export interface QuizWorkspaceRecord {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  questionIds: string[];
  topicCodes?: string[];
  customPoints: Record<string, number>;
  structure?: QuizStructure;
  tags?: string[];
  sourcePrebuiltId?: string;
  remixedFrom?: QuizRemixProvenance;
  lastSyncedAt?: string;
  localSessionId?: string;
  importedFromLocalAt?: string;
  importBatchId?: string;
}

export type QuestionRating = 'good' | 'bad';

export interface SavedQuestionRecord {
  questionId: string;
  bookmarkedAt: string;
  personalNote: string;
  rating?: QuestionRating | null;
  localSessionId?: string;
  importedFromLocalAt?: string;
  importBatchId?: string;
}

export interface AppStateRecord {
  key: string;
  value: unknown;
}

export interface RemixedQuestionRecord {
  id: string;
  parentQuestionId: string;
  remixedFromId: string;
  createdAt: string;
  updatedAt: string;
  rationaleNote?: string;
  submittedIssueUrl?: string;
  submittedIssueNumber?: number;
  question: QuestionRecord;
  localSessionId?: string;
  importedFromLocalAt?: string;
  importBatchId?: string;
}

export interface SemanticSearchHistoryRecord {
  id: string;
  kind?: 'semantic' | 'keyword';
  prompt: string;
  resultCount: number;
  filters: FilterState;
  activeSemanticShards: string[];
  timestamp: number;
  locked?: boolean;
  linkedQuizIds?: string[];
  note?: string;
  localSessionId?: string;
  importedFromLocalAt?: string;
  importBatchId?: string;
}

export interface AdaptiveAttemptItemRecord {
  index: number;
  questionId: string;
  topicCode: string;
  disciplineCode: string;
  bloomLevel: string;
  difficulty: number;
  b: number;
  selectedOption: string | null;
  correctOption: string;
  isCorrect: boolean | null;
  flagged: boolean;
  eliminatedOptions: string[];
  locked: boolean;
  thetaAfter: number;
  seAfter: number;
  scaledAfter: number;
  ciLowAfter: number;
  ciHighAfter: number;
}

export interface AdaptiveAttemptRecord {
  id: string;
  catalogId: string;
  title: string;
  mode: AdaptiveMode;
  presetId: AdaptivePresetId;
  totalQuestions: number;
  timeLimitSeconds: number | null;
  remainingSeconds: number | null;
  elapsedSeconds: number;
  status: 'in_progress' | 'completed';
  disciplineSchedule: string[];
  items: AdaptiveAttemptItemRecord[];
  currentIndex: number;
  currentTheta: number;
  currentSe: number;
  finalScore?: number;
  finalCiLow?: number;
  finalCiHigh?: number;
  finalBand?: PassFailBand;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  localSessionId?: string;
  importedFromLocalAt?: string;
  importBatchId?: string;
}

export class MlsOerDb extends Dexie {
  downloadedShards!: Table<DownloadedShardRecord, string>;
  quizzes!: Table<QuizWorkspaceRecord, string>;
  savedQuestions!: Table<SavedQuestionRecord, string>;
  appState!: Table<AppStateRecord, string>;
  remixedQuestions!: Table<RemixedQuestionRecord, string>;
  semanticSearchHistory!: Table<SemanticSearchHistoryRecord, string>;
  adaptiveAttempts!: Table<AdaptiveAttemptRecord, string>;

  constructor(dbName = 'MlsOerQuestionBankDB') {
    super(dbName);
    this.version(1).stores({
      downloadedShards: 'shardId, topicCode, vecSha256, cachedAt',
      quizzes: 'id, name, updatedAt',
      savedQuestions: 'questionId, bookmarkedAt',
      appState: 'key',
    });
    this.version(2).stores({
      downloadedShards: 'shardId, topicCode, vecSha256, cachedAt',
      quizzes: 'id, name, updatedAt',
      savedQuestions: 'questionId, bookmarkedAt',
      appState: 'key',
      remixedQuestions: 'id, parentQuestionId, updatedAt',
    });
    this.version(3).stores({
      downloadedShards: 'shardId, topicCode, vecSha256, cachedAt',
      quizzes: 'id, name, updatedAt',
      savedQuestions: 'questionId, bookmarkedAt',
      appState: 'key',
      remixedQuestions: 'id, parentQuestionId, updatedAt',
      semanticSearchHistory: 'id, timestamp',
    });
    this.version(4).stores({
      downloadedShards: 'shardId, topicCode, vecSha256, cachedAt',
      quizzes: 'id, name, updatedAt',
      savedQuestions: 'questionId, bookmarkedAt',
      appState: 'key',
      remixedQuestions: 'id, parentQuestionId, updatedAt',
      semanticSearchHistory: 'id, timestamp',
      adaptiveAttempts: 'id, catalogId, status, updatedAt, completedAt',
    });
    this.version(5).stores({
      downloadedShards: 'shardId, topicCode, vecSha256, cachedAt',
      quizzes: 'id, name, updatedAt, importBatchId',
      savedQuestions: 'questionId, bookmarkedAt, importBatchId',
      appState: 'key',
      remixedQuestions: 'id, parentQuestionId, updatedAt, importBatchId',
      semanticSearchHistory: 'id, timestamp, *linkedQuizIds, importBatchId',
      adaptiveAttempts:
        'id, catalogId, [catalogId+updatedAt], status, updatedAt, completedAt, importBatchId',
    });
  }
}

export type WorkspaceScope = 'local' | `user:${string}`;

const LOCAL_SESSION_STORAGE_KEY = 'mls_oer_local_session_id';

export const localDb = new MlsOerDb('MlsOerQuestionBankDB');

const userDbCache = new Map<string, MlsOerDb>();
let activeWorkspaceScope: WorkspaceScope = 'local';
let fallbackLocalSessionId: string | null = null;

function generateLocalSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ls_${crypto.randomUUID()}`;
  }
  return `ls_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getCurrentLocalSessionId(): string {
  if (typeof window !== 'undefined') {
    try {
      const existing = window.sessionStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
      if (existing && existing.trim().length > 0) {
        return existing;
      }
      const created = generateLocalSessionId();
      window.sessionStorage.setItem(LOCAL_SESSION_STORAGE_KEY, created);
      return created;
    } catch {
      // ignore sessionStorage restrictions and fall back to in-memory ID
    }
  }
  if (!fallbackLocalSessionId) {
    fallbackLocalSessionId = generateLocalSessionId();
  }
  return fallbackLocalSessionId;
}

export function resetCurrentLocalSessionIdForTests(nextId?: string): void {
  const resolved = nextId && nextId.trim().length > 0 ? nextId.trim() : generateLocalSessionId();
  fallbackLocalSessionId = resolved;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(LOCAL_SESSION_STORAGE_KEY, resolved);
    } catch {
      // ignore sessionStorage restrictions
    }
  }
}

export function getUserDb(scopeKey: string): MlsOerDb {
  const normalized = scopeKey.trim();
  const existing = userDbCache.get(normalized);
  if (existing) {
    return existing;
  }
  const instance = new MlsOerDb(`MlsOerQuestionBankDB_user_${normalized}`);
  userDbCache.set(normalized, instance);
  return instance;
}

export function getActiveWorkspaceScope(): WorkspaceScope {
  return activeWorkspaceScope;
}

export function getActiveDb(): MlsOerDb {
  if (activeWorkspaceScope === 'local') {
    return localDb;
  }
  const scopeKey = activeWorkspaceScope.slice('user:'.length);
  return getUserDb(scopeKey);
}

export function setActiveWorkspaceScope(scope: WorkspaceScope): MlsOerDb {
  activeWorkspaceScope = scope;
  return getActiveDb();
}

export async function clearUserWorkspaceDb(scopeKey: string): Promise<void> {
  const targetDb = getUserDb(scopeKey);
  await Promise.all([
    targetDb.quizzes.clear(),
    targetDb.savedQuestions.clear(),
    targetDb.remixedQuestions.clear(),
    targetDb.semanticSearchHistory.clear(),
    targetDb.adaptiveAttempts.clear(),
    targetDb.appState.clear(),
  ]);
}

export async function clearLocalGuestWorkspace(): Promise<void> {
  await Promise.all([
    localDb.quizzes.clear(),
    localDb.savedQuestions.clear(),
    localDb.remixedQuestions.clear(),
    localDb.semanticSearchHistory.clear(),
    localDb.adaptiveAttempts.clear(),
    localDb.appState.bulkDelete([
      'activeQuizId',
      'lastBackupAt',
      'lastGistSyncAt',
      'syncGistId',
      'lastLocalImportBatch',
    ]),
  ]);
}

export const db: MlsOerDb = new Proxy(localDb, {
  get(_target, prop, _receiver) {
    const active = getActiveDb();
    const value = Reflect.get(active, prop, active);
    if (typeof value === 'function') {
      return value.bind(active);
    }
    return value;
  },
  set(_target, prop, value) {
    const active = getActiveDb();
    return Reflect.set(active, prop, value, active);
  },
});

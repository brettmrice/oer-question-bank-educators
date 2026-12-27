import Dexie from 'dexie';
import {
  clearWorkspaceDirty,
  db,
  getActiveWorkspaceScope,
  getCurrentLocalSessionId,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
  type AdaptiveAttemptRecord,
} from '@/lib/db';

export {
  clearWorkspaceDirty,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
};

export async function listAdaptiveAttempts(
  catalogId?: string,
): Promise<AdaptiveAttemptRecord[]> {
  if (catalogId) {
    return db.adaptiveAttempts
      .where('[catalogId+updatedAt]')
      .between([catalogId, Dexie.minKey], [catalogId, Dexie.maxKey])
      .reverse()
      .toArray();
  }
  return db.adaptiveAttempts.orderBy('updatedAt').reverse().toArray();
}

export async function getInProgressAdaptiveAttempt(
  catalogId: string,
): Promise<AdaptiveAttemptRecord | null> {
  const matches = await db.adaptiveAttempts
    .where('catalogId')
    .equals(catalogId)
    .filter((a) => a.status === 'in_progress')
    .toArray();
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return matches[0];
}

const adaptiveListeners = new Set<() => void>();

export function subscribeAdaptiveAttemptsChanged(listener: () => void): () => void {
  adaptiveListeners.add(listener);
  return () => {
    adaptiveListeners.delete(listener);
  };
}

function notifyAdaptiveAttemptsChanged(): void {
  for (const listener of adaptiveListeners) {
    listener();
  }
}

export async function saveAdaptiveAttempt(attempt: AdaptiveAttemptRecord): Promise<void> {
  const record: AdaptiveAttemptRecord =
    getActiveWorkspaceScope() === 'local'
      ? { ...attempt, localSessionId: getCurrentLocalSessionId() }
      : attempt;
  await db.adaptiveAttempts.put(record);
  await markWorkspaceDirty();
  notifyAdaptiveAttemptsChanged();
}

export async function deleteAdaptiveAttempt(id: string): Promise<void> {
  await db.adaptiveAttempts.delete(id);
  await markWorkspaceDirty();
  notifyAdaptiveAttemptsChanged();
}

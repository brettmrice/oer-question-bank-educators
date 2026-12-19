import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalGuestWorkspace,
  clearUserWorkspaceDb,
  db,
  getActiveWorkspaceScope,
  localDb,
  resetCurrentLocalSessionIdForTests,
  setActiveWorkspaceScope,
} from '@/lib/db';
import {
  getGitHubSession,
  getUserScopeKey,
  signInWithPersonalToken,
  signOutGitHub,
} from '@/lib/githubAuth';
import {
  getLastLocalImportBatch,
  importSelectedLocalDataToActiveUser,
  inspectLocalGuestWorkspace,
  undoLastLocalImport,
} from '@/lib/localImport';
import { createQuiz, listQuizzes, toggleSavedQuestion } from '@/lib/quizStore';

describe('workspaceIsolation & localImport', () => {
  beforeEach(async () => {
    setActiveWorkspaceScope('local');
    window.sessionStorage.clear();
    resetCurrentLocalSessionIdForTests('session_current');
    await clearLocalGuestWorkspace();
    await localDb.appState.clear();
    await clearUserWorkspaceDb('gh_id_101');
    await clearUserWorkspaceDb('gh_id_202');
  });

  afterEach(() => {
    setActiveWorkspaceScope('local');
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('isolates local guest storage and multiple authenticated user DBs', async () => {
    await createQuiz('Local Guest Quiz', 'Anonymous work', { questionIds: ['q_local_1'] });
    expect(await listQuizzes()).toHaveLength(1);

    // Switch to User A
    setActiveWorkspaceScope('user:gh_id_101');
    expect(await listQuizzes()).toHaveLength(0);
    await createQuiz('User A Quiz', '', { questionIds: ['q_a_1'] });
    expect((await listQuizzes()).map((q) => q.name)).toEqual(['User A Quiz']);

    // Switch to User B
    setActiveWorkspaceScope('user:gh_id_202');
    expect(await listQuizzes()).toHaveLength(0);
    await createQuiz('User B Quiz', '', { questionIds: ['q_b_1'] });
    expect((await listQuizzes()).map((q) => q.name)).toEqual(['User B Quiz']);

    // Switch back to Local
    setActiveWorkspaceScope('local');
    expect((await listQuizzes()).map((q) => q.name)).toEqual(['Local Guest Quiz']);
  });

  it('classifies current-session vs earlier-session items in inspectLocalGuestWorkspace', async () => {
    // Write an earlier-session quiz and bookmark
    resetCurrentLocalSessionIdForTests('session_earlier');
    await createQuiz('Earlier Student Quiz', '', { questionIds: ['q_1'] });
    await toggleSavedQuestion('q_earlier_bm');

    // Switch to current tab session
    resetCurrentLocalSessionIdForTests('session_now');
    await createQuiz('My Current Quiz', '', { questionIds: ['q_2'] });

    const snapshot = await inspectLocalGuestWorkspace();
    expect(snapshot.currentSessionId).toBe('session_now');
    expect(snapshot.totalCount).toBe(3);
    expect(snapshot.currentSessionCount).toBe(1);
    expect(snapshot.earlierSessionCount).toBe(2);
    expect(snapshot.quizzes.find((q) => q.name === 'My Current Quiz')?.localSessionId).toBe(
      'session_now',
    );
    expect(snapshot.quizzes.find((q) => q.name === 'Earlier Student Quiz')?.localSessionId).toBe(
      'session_earlier',
    );
  });

  it('selectively imports local data with duplicate name resolution, clears local items, and supports undo', async () => {
    resetCurrentLocalSessionIdForTests('session_now');
    const localQuizA = await createQuiz('Shared Name Quiz', '', { questionIds: ['q_10'] });
    const localQuizB = await createQuiz('Other Student Quiz', '', { questionIds: ['q_20'] });
    await toggleSavedQuestion('q_bm_1');

    // User already has a synced quiz with the same name
    setActiveWorkspaceScope('user:gh_id_101');
    await createQuiz('Shared Name Quiz', '', { questionIds: ['q_existing'] });

    const result = await importSelectedLocalDataToActiveUser({
      quizIds: [localQuizA.id],
      savedQuestionIds: ['q_bm_1'],
      remixIds: [],
      searchHistoryIds: [],
      adaptiveAttemptIds: [],
      clearImportedFromLocal: true,
    });

    expect(result.importedQuizzes).toBe(1);
    expect(result.importedBookmarks).toBe(1);

    const userQuizzes = await listQuizzes();
    expect(userQuizzes).toHaveLength(2);
    expect(userQuizzes.map((q) => q.name).sort()).toEqual([
      'Shared Name Quiz',
      'Shared Name Quiz (2)',
    ]);
    const importedQuiz = userQuizzes.find((q) => q.id === localQuizA.id);
    expect(importedQuiz?.importBatchId).toBe(result.importBatchId);
    expect(importedQuiz?.importedFromLocalAt).toBeTruthy();

    // Only selected items were removed from localDb; Other Student Quiz remains local
    const remainingLocal = await localDb.quizzes.toArray();
    expect(remainingLocal.map((q) => q.id)).toEqual([localQuizB.id]);
    expect(await localDb.savedQuestions.count()).toBe(0);

    // Undo last local import removes only the imported batch and preserves pre-existing synced quiz
    const batch = await getLastLocalImportBatch();
    expect(batch?.batchId).toBe(result.importBatchId);

    const undoRes = await undoLastLocalImport();
    expect(undoRes.removedCount).toBe(2);
    expect((await listQuizzes()).map((q) => q.name)).toEqual(['Shared Name Quiz']);
    expect(await db.savedQuestions.count()).toBe(0);
    expect(await getLastLocalImportBatch()).toBeNull();
  });

  it('stores shared-device sessions in sessionStorage and wipes user DB cache on signOutGitHub', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/user')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'x-oauth-scopes': 'gist' }),
          json: async () => ({ id: 101, login: 'student_a', name: 'Student A', avatar_url: null }),
        } as Response;
      }
      if (String(url).endsWith('/user/emails')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      throw new Error(`Unexpected URL ${String(url)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const session = await signInWithPersonalToken('ghp_shared_123', { sharedDevice: true });
    expect(session.sharedDevice).toBe(true);
    expect(getUserScopeKey(session)).toBe('gh_id_101');

    // Token is in sessionStorage, NOT localDb.appState
    expect(window.sessionStorage.getItem('mls_oer_github_session')).toContain('student_a');
    expect(await localDb.appState.get('githubSession')).toBeUndefined();
    expect((await getGitHubSession())?.username).toBe('student_a');

    // Write user data in isolated DB
    setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
    await createQuiz('Temp Lab Quiz', '', { questionIds: ['q_lab'] });
    expect(await listQuizzes()).toHaveLength(1);

    // Sign out wipes the user's isolated DB cache and switches back to local
    await signOutGitHub();
    expect(getActiveWorkspaceScope()).toBe('local');
    expect(await getGitHubSession()).toBeNull();
    setActiveWorkspaceScope('user:gh_id_101');
    expect(await listQuizzes()).toHaveLength(0);
  });
});

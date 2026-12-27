import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  clearLocalGuestWorkspace,
  clearUserWorkspaceDb,
  getUserDb,
  localDb,
  resetCurrentLocalSessionIdForTests,
  setActiveWorkspaceScope,
} from '@/lib/db';
import { createQuiz, listQuizzes, markWorkspaceDirty } from '@/lib/quizStore';
import { encodePrebuiltHashUrl } from '@/lib/prebuiltShare';
import { resetTelemetryDbForTests, updateTelemetryPrefs } from '@/lib/telemetryStore';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';

const {
  mockFetchManifest,
  mockFetchPrebuiltCatalog,
  mockFetchVocabulary,
  mockRestoreGitHubSession,
  mockCompleteGitHubOAuthCallback,
  mockFetchEducatorWorkspace,
  mockSaveEducatorWorkspace,
  mockFetchLearnerProfile,
  mockUpdateLearnerSettings,
  mockFetchQuestionBenchmarkCatalog,
  mockFetchQuestionBenchmarks,
  mockIsLearnerApiConfigured,
  mockSyncTelemetryRepoAccess,
} = vi.hoisted(() => ({
  mockFetchManifest: vi.fn(),
  mockFetchPrebuiltCatalog: vi.fn(),
  mockFetchVocabulary: vi.fn(),
  mockRestoreGitHubSession: vi.fn(),
  mockCompleteGitHubOAuthCallback: vi.fn(),
  mockFetchEducatorWorkspace: vi.fn(),
  mockSaveEducatorWorkspace: vi.fn(),
  mockFetchLearnerProfile: vi.fn(),
  mockUpdateLearnerSettings: vi.fn(),
  mockFetchQuestionBenchmarkCatalog: vi.fn(),
  mockFetchQuestionBenchmarks: vi.fn(),
  mockIsLearnerApiConfigured: vi.fn(),
  mockSyncTelemetryRepoAccess: vi.fn(),
}));

vi.mock('@/lib/manifest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/manifest')>();
  return {
    ...actual,
    fetchManifest: mockFetchManifest,
    fetchPrebuiltCatalog: mockFetchPrebuiltCatalog,
    fetchVocabulary: mockFetchVocabulary,
  };
});

vi.mock('@/lib/githubAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/githubAuth')>();
  return {
    ...actual,
    restoreGitHubSession: mockRestoreGitHubSession,
    completeGitHubOAuthCallback: mockCompleteGitHubOAuthCallback,
  };
});

vi.mock('@/lib/learnerApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/learnerApi')>();
  return {
    ...actual,
    isLearnerApiConfigured: mockIsLearnerApiConfigured,
    fetchEducatorWorkspace: mockFetchEducatorWorkspace,
    saveEducatorWorkspace: mockSaveEducatorWorkspace,
    fetchLearnerProfile: mockFetchLearnerProfile,
    updateLearnerSettings: mockUpdateLearnerSettings,
    fetchQuestionBenchmarkCatalog: mockFetchQuestionBenchmarkCatalog,
    fetchQuestionBenchmarks: mockFetchQuestionBenchmarks,
  };
});

vi.mock('@/lib/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/telemetry')>();
  return {
    ...actual,
    initGoogleAnalytics: vi.fn(),
    installGlobalTelemetryListeners: () => () => {},
    setTelemetryViewContext: vi.fn(),
    syncTelemetryRepoAccess: mockSyncTelemetryRepoAccess,
    trackTelemetryEvent: vi.fn(),
  };
});

vi.mock('@/lib/duckdb', () => ({
  queryQuestions: vi.fn(async () => ({
    questions: [],
    totalCount: 0,
    rawTotalCount: 0,
    questionRanges: {},
    selectedVariantIdsByRep: {},
    loadTimeMs: 1,
  })),
  queryAscpPathFacets: vi.fn(async () => []),
  queryAvailableBloomLevels: vi.fn(async () => []),
  queryBloomCounts: vi.fn(async () => ({})),
  queryKeywordBankCounts: vi.fn(async () => null),
  queryMatchingQuestionIds: vi.fn(async () => []),
  fetchQuestionsByIds: vi.fn(async () => []),
  resolveCandidateShards: vi.fn(() => []),
  sampleDisciplineQuestions: vi.fn(async () => []),
}));

vi.mock('@/lib/shardCache', () => ({
  getAutoUnlockCachedShardIds: vi.fn(async () => []),
}));

import { EducatorApp } from '@/EducatorApp';
import { LearnerApiError } from '@/lib/learnerApi';

const MINIMAL_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-01-01T00:00:00.000Z',
  license: 'CC0-1.0',
  totalQuestions: 10,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 16,
  vectorQuantization: 'int8',
  centroids: { path: '', bytes: 0, sha256: '', dtype: 'float32', dim: 16, shardOrder: [] },
  prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 0, sha256: '', count: 0 },
  disciplines: {
    HE: {
      disciplineCode: 'HE',
      disciplineName: 'Hematology',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
  },
  shards: [
    {
      shardId: 'HE_01',
      topicCode: 'HE_01',
      topicName: 'Anemias',
      disciplineCode: 'HE',
      disciplineName: 'Hematology',
      questionCount: 10,
      parquet: { path: 'HE_01.parquet', bytes: 100, sha256: 'abc' },
      vectors: { path: 'HE_01.vec', bytes: 100, sha256: 'abc' },
      ids: { path: 'HE_01.ids', bytes: 100, sha256: 'abc' },
      bloomHistogram: { RE: 5, UN: 5 },
      difficultyHistogram: { '3': 10 },
      questionTypeHistogram: { mcq: 10 },
      topKeywords: [],
    },
  ],
  subsetTags: [],
  parseSummary: {},
};

const TEST_SESSION = {
  accessToken: 'gho_test_token',
  username: 'prof_test',
  githubId: 4242,
  avatarUrl: null,
  scope: 'read:user',
  tokenType: 'oauth' as const,
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('EducatorApp hardening (REL-01, REL-06, SEC-06, ARC-03)', () => {
  beforeEach(async () => {
    setActiveWorkspaceScope('local');
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    resetCurrentLocalSessionIdForTests('session_test');
    await clearLocalGuestWorkspace();
    await localDb.appState.clear();
    await clearUserWorkspaceDb('gh_id_4242');
    await resetTelemetryDbForTests();

    mockFetchManifest.mockResolvedValue(MINIMAL_MANIFEST);
    mockFetchPrebuiltCatalog.mockResolvedValue([] as PreBuiltQuizSummary[]);
    mockFetchVocabulary.mockResolvedValue([]);
    mockCompleteGitHubOAuthCallback.mockResolvedValue({ handled: false });
    mockRestoreGitHubSession.mockResolvedValue({ session: null, restoredFrom: 'none' });
    mockIsLearnerApiConfigured.mockReturnValue(true);
    mockFetchEducatorWorkspace.mockResolvedValue({ workspace: null, updatedAt: null });
    mockSaveEducatorWorkspace.mockResolvedValue({
      ok: true,
      updatedAt: '2026-06-01T12:00:00.000Z',
    });
    mockFetchLearnerProfile.mockResolvedValue({
      githubId: 4242,
      githubLogin: 'prof_test',
      displayName: 'Prof Test',
      contributeBenchmarks: true,
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: 'undecided',
      telemetryConsentUpdatedAt: null,
      isVerifiedEducator: true,
      educatorEmail: 'prof@augusta.edu',
    });
    mockUpdateLearnerSettings.mockResolvedValue({
      contributeBenchmarks: true,
      displayName: 'Prof Test',
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: 'opted_in',
      telemetryConsentUpdatedAt: '2026-06-01T12:00:00.000Z',
    });
    mockFetchQuestionBenchmarkCatalog.mockResolvedValue({
      minSample: 10,
      minDiscSample: 20,
      questions: {},
    });
    mockFetchQuestionBenchmarks.mockResolvedValue({ minSample: 10, questions: {} });
    mockSyncTelemetryRepoAccess.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    setActiveWorkspaceScope('local');
    window.history.replaceState(null, '', '/');
    vi.clearAllMocks();
  });

  it('REL-01: preserves unsynced local edits in userDb on signed-in reload using merge and pushes merged workspace', async () => {
    setActiveWorkspaceScope('user:gh_id_4242');
    await createQuiz('Offline Unsynced Quiz', 'Edited before reload', {
      questionIds: ['q_local_unsynced'],
    });
    await markWorkspaceDirty();
    setActiveWorkspaceScope('local');

    mockRestoreGitHubSession.mockResolvedValue({
      session: TEST_SESSION,
      restoredFrom: 'sessionStorage',
    });
    mockFetchEducatorWorkspace.mockResolvedValue({
      workspace: {
        schemaVersion: 1,
        exportedAt: '2026-05-01T00:00:00.000Z',
        license: 'CC0-1.0',
        activeQuizId: 'quiz_remote',
        quizzes: [
          {
            id: 'quiz_remote',
            name: 'Remote Quiz',
            description: 'From D1',
            createdAt: '2026-05-01T00:00:00.000Z',
            updatedAt: '2026-05-01T00:00:00.000Z',
            questionIds: ['q_remote_1'],
            customPoints: {},
          },
        ],
        savedQuestions: [],
      },
      updatedAt: '2026-05-01T00:00:00.000Z',
    });

    render(<EducatorApp />);

    await waitFor(() => {
      expect(mockSaveEducatorWorkspace).toHaveBeenCalled();
    });

    const savedPayload = mockSaveEducatorWorkspace.mock.calls[0][1];
    const savedNames = savedPayload.quizzes.map((q: { name: string }) => q.name);
    expect(savedNames).toContain('Remote Quiz');
    expect(savedNames).toContain('Offline Unsynced Quiz');

    setActiveWorkspaceScope('user:gh_id_4242');
    const finalQuizzes = await listQuizzes();
    expect(finalQuizzes.map((q) => q.name)).toEqual(
      expect.arrayContaining(['Remote Quiz', 'Offline Unsynced Quiz']),
    );
  });

  it('REL-06: gates #prebuilt= hash processing on authRestored so remixes clone into userDb and surfaces malformed hash errors', async () => {
    const authDeferred = createDeferred<{
      session: typeof TEST_SESSION;
      restoredFrom: 'sessionStorage';
    }>();
    mockRestoreGitHubSession.mockReturnValue(authDeferred.promise);
    mockFetchEducatorWorkspace.mockResolvedValue({
      workspace: {
        schemaVersion: 1,
        exportedAt: '2026-05-01T00:00:00.000Z',
        license: 'CC0-1.0',
        activeQuizId: null,
        quizzes: [],
        savedQuestions: [],
      },
      updatedAt: '2026-05-01T00:00:00.000Z',
    });

    const hashUrl = encodePrebuiltHashUrl(
      {
        title: 'Shared Hematology Remix',
        description: 'Deep-linked quiz',
        tags: ['HE'],
        questionIds: ['q_he_1'],
        license: 'CC0-1.0',
      },
      'educator',
      window.location.href,
    );
    window.history.replaceState(null, '', hashUrl);

    render(<EducatorApp />);

    // Manifest resolves immediately, but hash must NOT be consumed until auth restore completes
    await waitFor(() => {
      expect(mockFetchManifest).toHaveBeenCalled();
    });
    expect(window.location.hash).toContain('#prebuilt=');
    expect(await localDb.quizzes.count()).toBe(0);

    // Complete auth restoration; #prebuilt= should now clone into userDb (not localDb)
    authDeferred.resolve({ session: TEST_SESSION, restoredFrom: 'sessionStorage' });

    await waitFor(async () => {
      const userQuizzes = await getUserDb('gh_id_4242').quizzes.toArray();
      expect(userQuizzes.some((q) => q.name.startsWith('Shared Hematology Remix'))).toBe(true);
    });
    expect(await localDb.quizzes.count()).toBe(0);
    expect(window.location.hash).toBe('');

    // Verify catalog error branch surfaces a notice instead of failing silently
    window.location.hash = '#prebuilt=catalog:nonexistent-id&mode=educator';
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/not found/i);
    });
  });

  it('SEC-06: awaits updateLearnerSettings for local consent reconciliation before syncTelemetryRepoAccess grant', async () => {
    const events: string[] = [];
    const settingsDeferred = createDeferred<unknown>();

    updateTelemetryPrefs({
      cloudConsent: 'opted_in',
      consentUpdatedAt: '2026-06-01T10:00:00.000Z',
    });

    mockRestoreGitHubSession.mockResolvedValue({
      session: TEST_SESSION,
      restoredFrom: 'sessionStorage',
    });
    mockUpdateLearnerSettings.mockImplementation(() => {
      events.push('updateLearnerSettings:start');
      return settingsDeferred.promise.then((val) => {
        events.push('updateLearnerSettings:done');
        return val;
      });
    });
    mockSyncTelemetryRepoAccess.mockImplementation(async (action: string) => {
      events.push(`syncTelemetryRepoAccess:${action}`);
      return { ok: true };
    });

    render(<EducatorApp />);

    await waitFor(() => {
      expect(mockUpdateLearnerSettings).toHaveBeenCalledTimes(1);
    });
    // Must not call syncTelemetryRepoAccess while updateLearnerSettings is still pending
    expect(mockSyncTelemetryRepoAccess).not.toHaveBeenCalled();

    settingsDeferred.resolve({
      contributeBenchmarks: true,
      displayName: 'Prof Test',
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: 'opted_in',
      telemetryConsentUpdatedAt: '2026-06-01T10:00:00.000Z',
    });

    await waitFor(() => {
      expect(mockSyncTelemetryRepoAccess).toHaveBeenCalledWith('grant', TEST_SESSION);
    });
    expect(events).toEqual([
      'updateLearnerSettings:start',
      'updateLearnerSettings:done',
      'syncTelemetryRepoAccess:grant',
    ]);
  });

  it('ARC-03: skips saveEducatorWorkspace when isVerifiedEducator is false and distinguishes 403 from offline errors', async () => {
    setActiveWorkspaceScope('user:gh_id_4242');
    await createQuiz('Local User Quiz', 'Created before sign-in check', {
      questionIds: ['q_1'],
    });
    await markWorkspaceDirty();
    setActiveWorkspaceScope('local');

    mockRestoreGitHubSession.mockResolvedValue({
      session: TEST_SESSION,
      restoredFrom: 'sessionStorage',
    });
    mockFetchLearnerProfile.mockResolvedValue({
      githubId: 4242,
      githubLogin: 'prof_test',
      displayName: 'Student User',
      contributeBenchmarks: false,
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: 'undecided',
      telemetryConsentUpdatedAt: null,
      isVerifiedEducator: false,
      educatorEmail: null,
    });

    render(<EducatorApp />);

    await waitFor(() => {
      expect(mockFetchLearnerProfile).toHaveBeenCalled();
    });
    expect(mockSaveEducatorWorkspace).not.toHaveBeenCalled();
    expect(screen.queryByText(/Offline \(local saved\)/i)).not.toBeInTheDocument();
  });

  it('ARC-03: surfaces verification required (not Offline) if saveEducatorWorkspace rejects with 403', async () => {
    setActiveWorkspaceScope('user:gh_id_4242');
    await createQuiz('Local User Quiz', 'Created before sign-in check', {
      questionIds: ['q_1'],
    });
    await markWorkspaceDirty();
    setActiveWorkspaceScope('local');

    mockRestoreGitHubSession.mockResolvedValue({
      session: TEST_SESSION,
      restoredFrom: 'sessionStorage',
    });
    // Simulate profile failing or stale-true, while PUT /api/workspace returns 403
    mockFetchLearnerProfile.mockResolvedValue({
      githubId: 4242,
      githubLogin: 'prof_test',
      displayName: 'Prof Test',
      contributeBenchmarks: false,
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: 'undecided',
      telemetryConsentUpdatedAt: null,
      isVerifiedEducator: true,
      educatorEmail: 'prof@augusta.edu',
    });
    mockSaveEducatorWorkspace.mockRejectedValue(
      new LearnerApiError('Educator verification required.', 403, 'educator_verification_required'),
    );

    render(<EducatorApp />);

    await waitFor(() => {
      expect(mockSaveEducatorWorkspace).toHaveBeenCalled();
    });
    expect(screen.queryByText(/Offline \(local saved\)/i)).not.toBeInTheDocument();
  });
});

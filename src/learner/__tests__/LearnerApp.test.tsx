import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { LearnerApp } from '@/learner/LearnerApp';
import { useLearnerBootAndSync } from '@/learner/app/useLearnerBootAndSync';
import {
  createInitialAssessmentsSessionState,
  type AssessmentsSessionState,
} from '@/learner/assessmentsSessionState';
import type { LearnerTab } from '@/learner/LearnerNavbar';
import { encodeCatalogHashUrl, encodePrebuiltHashUrl } from '@/lib/prebuiltShare';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';

const mockFetchManifest = vi.fn();
const mockFetchPrebuiltCatalog = vi.fn();
const mockFetchQuestionIndex = vi.fn();
const mockFetchVocabulary = vi.fn();
const mockFetchQuestionsByIds = vi.fn();
const mockResolveCandidateShards = vi.fn();
const mockFetchPrebuiltFromGist = vi.fn();
const mockCompleteGitHubOAuthCallback = vi.fn();
const mockRestoreGitHubSession = vi.fn();
const mockSignOutGitHub = vi.fn();
const mockFetchLearnerProfile = vi.fn();
const mockFetchEnrollments = vi.fn();
const mockFetchBenchmarkSummary = vi.fn();
const mockFetchQuestionBenchmarks = vi.fn();
const mockUpdateLearnerSettings = vi.fn();
const mockIsLearnerApiConfigured = vi.fn();
const mockSyncAttemptsFromRemote = vi.fn();
const mockListLearnerAttempts = vi.fn();
const mockListQuestionMastery = vi.fn();
const mockListJoinedPrebuiltCourses = vi.fn();
const mockGetLocalGuestCount = vi.fn();
const mockSyncTelemetryRepoAccess = vi.fn();
const mockReconcileConsent = vi.fn();
const mockReadTelemetryPrefs = vi.fn();

let activeWorkspaceScope = 'local';

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    getActiveWorkspaceScope: () => activeWorkspaceScope,
    setActiveWorkspaceScope: (scope: string) => {
      activeWorkspaceScope = scope;
    },
  };
});

vi.mock('@/lib/manifest', () => ({
  fetchManifest: (...args: unknown[]) => mockFetchManifest(...args),
  fetchPrebuiltCatalog: (...args: unknown[]) => mockFetchPrebuiltCatalog(...args),
  fetchQuestionIndex: (...args: unknown[]) => mockFetchQuestionIndex(...args),
  fetchVocabulary: (...args: unknown[]) => mockFetchVocabulary(...args),
}));

vi.mock('@/lib/duckdb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/duckdb')>();
  return {
    ...actual,
    fetchQuestionsByIds: (...args: unknown[]) => mockFetchQuestionsByIds(...args),
    resolveCandidateShards: (...args: unknown[]) => mockResolveCandidateShards(...args),
  };
});

vi.mock('@/lib/githubApi', () => ({
  fetchPrebuiltFromGist: (...args: unknown[]) => mockFetchPrebuiltFromGist(...args),
}));

vi.mock('@/lib/githubAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/githubAuth')>();
  return {
    ...actual,
    completeGitHubOAuthCallback: (...args: unknown[]) => mockCompleteGitHubOAuthCallback(...args),
    restoreGitHubSession: (...args: unknown[]) => mockRestoreGitHubSession(...args),
    signOutGitHub: (...args: unknown[]) => mockSignOutGitHub(...args),
    startGitHubOAuthFlow: vi.fn(),
  };
});

vi.mock('@/lib/learnerApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/learnerApi')>();
  return {
    ...actual,
    isLearnerApiConfigured: () => mockIsLearnerApiConfigured(),
    fetchLearnerProfile: (...args: unknown[]) => mockFetchLearnerProfile(...args),
    fetchEnrollments: (...args: unknown[]) => mockFetchEnrollments(...args),
    fetchBenchmarkSummary: (...args: unknown[]) => mockFetchBenchmarkSummary(...args),
    fetchQuestionBenchmarks: (...args: unknown[]) => mockFetchQuestionBenchmarks(...args),
    updateLearnerSettings: (...args: unknown[]) => mockUpdateLearnerSettings(...args),
  };
});

vi.mock('@/lib/learnerAttemptStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/learnerAttemptStore')>();
  return {
    ...actual,
    listLearnerAttempts: (...args: unknown[]) => mockListLearnerAttempts(...args),
    listQuestionMastery: (...args: unknown[]) => mockListQuestionMastery(...args),
    syncAttemptsFromRemote: (...args: unknown[]) => mockSyncAttemptsFromRemote(...args),
    getLocalGuestLearnerAttemptCount: (...args: unknown[]) => mockGetLocalGuestCount(...args),
  };
});

vi.mock('@/lib/prebuiltCourseStore', () => ({
  listJoinedPrebuiltCourses: (...args: unknown[]) => mockListJoinedPrebuiltCourses(...args),
  joinPrebuiltCourse: vi.fn(async () => []),
  leavePrebuiltCourse: vi.fn(async () => []),
}));

vi.mock('@/lib/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/telemetry')>();
  return {
    ...actual,
    installGlobalTelemetryListeners: () => () => undefined,
    setTelemetryViewContext: vi.fn(),
    trackTelemetryEvent: vi.fn(),
    syncTelemetryRepoAccess: (...args: unknown[]) => mockSyncTelemetryRepoAccess(...args),
  };
});

vi.mock('@/lib/telemetryStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/telemetryStore')>();
  return {
    ...actual,
    reconcileTelemetryConsentFromRemote: (...args: unknown[]) => mockReconcileConsent(...args),
    readTelemetryPrefs: (...args: unknown[]) => mockReadTelemetryPrefs(...args),
    subscribeTelemetryPrefs: () => () => undefined,
  };
});

const SAMPLE_MANIFEST = {
  version: '1.0',
  totalQuestions: 2,
  disciplines: { HE: { disciplineName: 'Hematology' } },
  shards: [],
} as unknown as ManifestData;

const SAMPLE_QUESTION: QuestionRecord = {
  id: 'q_boot_1',
  displayId: 'QB1',
  disciplineCode: 'HE',
  disciplineName: 'Hematology',
  topicCode: 'HE_01',
  topicName: 'Anemias',
  taxonomicCode: '1.1',
  ascpSubtopic: 'Iron',
  leafTopic: 'IDA',
  ascpPath: 'HE > Anemias',
  guidelines: ['MLS'],
  subsetTags: [],
  bloomLevel: 'Apply',
  difficulty: 3,
  difficultyRationale: 'Standard recall',
  questionType: 'MC',
  objective: 'Identify IDA',
  questionText: 'Deep link loaded question stem?',
  options: [
    { label: 'A', text: 'Low ferritin', weight: 100, feedback: 'Correct!' },
    { label: 'B', text: 'High ferritin', weight: 0, feedback: 'Wrong.' },
  ],
  hint: 'Think iron.',
  similarIds: [],
  sourceFiles: [],
};

const CATALOG_FIXED_QUIZ: PreBuiltQuizSummary = {
  id: 'cat_fixed_1',
  subsetKey: 'cat_fixed_1',
  section: 'Generalist',
  kind: 'static',
  title: 'Catalog Fixed Quiz',
  description: 'Fixed catalog assessment',
  author: 'OER',
  institution: 'AU',
  license: 'CC0-1.0',
  tags: [],
  questionIds: ['q_boot_1'],
  questionCount: 1,
  disciplineCounts: { HE: 1 },
  bloomCounts: {},
  avgDifficulty: 3,
  estimatedMinutes: 5,
};

describe('LearnerApp deep links, preparing screen cleanup, and sync staleness guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activeWorkspaceScope = 'local';
    window.history.replaceState(null, '', '/');
    mockFetchManifest.mockResolvedValue(SAMPLE_MANIFEST);
    mockFetchPrebuiltCatalog.mockResolvedValue([CATALOG_FIXED_QUIZ]);
    mockFetchQuestionIndex.mockResolvedValue(null);
    mockFetchVocabulary.mockResolvedValue([]);
    mockResolveCandidateShards.mockReturnValue(undefined);
    mockFetchQuestionsByIds.mockImplementation(async (manifest: ManifestData | null) =>
      manifest ? [SAMPLE_QUESTION] : [],
    );
    mockCompleteGitHubOAuthCallback.mockResolvedValue({ handled: false });
    mockRestoreGitHubSession.mockResolvedValue({ session: null, inheritedFromSso: false });
    mockSignOutGitHub.mockResolvedValue(undefined);
    mockIsLearnerApiConfigured.mockReturnValue(false);
    mockFetchBenchmarkSummary.mockResolvedValue({
      minSample: 10,
      disciplines: {},
      prebuilts: {},
      adaptives: {},
    });
    mockFetchQuestionBenchmarks.mockResolvedValue({ minSample: 10, questions: {} });
    mockListLearnerAttempts.mockResolvedValue([]);
    mockListQuestionMastery.mockResolvedValue([]);
    mockListJoinedPrebuiltCourses.mockResolvedValue([]);
    mockGetLocalGuestCount.mockResolvedValue(0);
    mockReadTelemetryPrefs.mockReturnValue({
      cloudConsent: 'undecided',
      consentUpdatedAt: null,
      participantId: 'part_1',
    });
    mockReconcileConsent.mockReturnValue({
      winner: 'none',
      prefs: { cloudConsent: 'undecided', consentUpdatedAt: null },
    });
    mockSyncTelemetryRepoAccess.mockResolvedValue(undefined);
    mockUpdateLearnerSettings.mockResolvedValue({});
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('launches #prebuilt=catalog deep link using initial boot manifest instead of stale manifest === null', async () => {
    window.location.hash = encodeCatalogHashUrl('cat_fixed_1', 'practice').split('#')[1];

    render(<LearnerApp />);

    expect(await screen.findByText('Deep link loaded question stem?')).toBeInTheDocument();
    expect(mockFetchQuestionsByIds).toHaveBeenCalledWith(
      SAMPLE_MANIFEST,
      ['q_boot_1'],
      undefined,
    );
  });

  it('launches #prebuilt=lz deep link using initial boot manifest', async () => {
    const hashUrl = encodePrebuiltHashUrl(
      {
        title: 'Shared LZ Quiz',
        description: 'Shared via URL',
        tags: [],
        questionIds: ['q_boot_1'],
        license: 'CC0-1.0',
      },
      'practice',
    );
    window.location.hash = hashUrl.split('#')[1];

    render(<LearnerApp />);

    expect(await screen.findByText('Deep link loaded question stem?')).toBeInTheDocument();
    expect(mockFetchQuestionsByIds).toHaveBeenCalledWith(
      SAMPLE_MANIFEST,
      ['q_boot_1'],
      undefined,
    );
  });

  it('launches #prebuilt=gist deep link and wires a working Retry callback when fetchPrebuiltFromGist fails once', async () => {
    const user = userEvent.setup();
    window.location.hash = 'prebuilt=gist:gist_abc123&mode=practice';
    mockFetchPrebuiltFromGist
      .mockRejectedValueOnce(new Error('Temporary Gist outage'))
      .mockResolvedValueOnce({
        title: 'Gist Shared Quiz',
        description: 'From Gist',
        tags: [],
        questionIds: ['q_boot_1'],
        license: 'CC0-1.0',
      });

    render(<LearnerApp />);

    expect(await screen.findByText('Temporary Gist outage')).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /Retry/i });
    await user.click(retryBtn);

    expect(await screen.findByText('Deep link loaded question stem?')).toBeInTheDocument();
    expect(mockFetchPrebuiltFromGist).toHaveBeenCalledTimes(2);
    expect(mockFetchPrebuiltFromGist).toHaveBeenCalledWith('gist_abc123');
  });

  it('clears preparingSession when runWithPreparingScreen task returns null', async () => {
    const showNotice = vi.fn();
    const { result } = renderHook(() => {
      const [, setActiveTab] = useState<LearnerTab>('assessments');
      const [, setAssessmentsSession] = useState<AssessmentsSessionState>(
        createInitialAssessmentsSessionState,
      );
      const [, setInitialInviteCode] = useState('');
      return useLearnerBootAndSync({
        showNotice,
        setActiveTab,
        setAssessmentsSession,
        setInitialInviteCode,
      });
    });

    await waitFor(() => {
      expect(result.current.loadingInit).toBe(false);
    });

    await act(async () => {
      await result.current.runWithPreparingScreen({
        action: 'preparing',
        title: 'Cancelled Load',
        retry: vi.fn(),
        task: async () => null,
      });
    });

    expect(result.current.preparingSession).toBeNull();
    expect(result.current.activeRunner).toBeNull();
    expect(result.current.isBuilding).toBe(false);
  });

  it('discards stale refreshRemoteState responses after workspace scope or session changes', async () => {
    mockIsLearnerApiConfigured.mockReturnValue(true);

    let resolveEnrollments!: (val: { enrollments: unknown[]; serverTime?: string }) => void;
    mockFetchLearnerProfile.mockResolvedValue({
      githubId: 42,
      githubLogin: 'learner_one',
      displayName: 'Learner One',
      contributeBenchmarks: true,
      dailyGoal: { questionsPerDay: 20 },
      isInstitutionalLearner: true,
      isVerifiedEducator: false,
      educatorEmail: null,
    });
    mockFetchEnrollments.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveEnrollments = resolve;
        }),
    );
    mockSyncAttemptsFromRemote.mockResolvedValue([]);

    const showNotice = vi.fn();
    const { result } = renderHook(() => {
      const [, setActiveTab] = useState<LearnerTab>('assessments');
      const [, setAssessmentsSession] = useState<AssessmentsSessionState>(
        createInitialAssessmentsSessionState,
      );
      const [, setInitialInviteCode] = useState('');
      return useLearnerBootAndSync({
        showNotice,
        setActiveTab,
        setAssessmentsSession,
        setInitialInviteCode,
      });
    });

    await waitFor(() => {
      expect(result.current.loadingInit).toBe(false);
    });

    const session = {
      accessToken: 'gho_token_1',
      githubId: 42,
      username: 'learner_one',
      name: 'Learner One',
      avatarUrl: null,
      authMethod: 'oauth' as const,
      scopes: ['read:user'],
      connectedAt: new Date().toISOString(),
    };

    act(() => {
      activeWorkspaceScope = 'user:gh_id_42';
      result.current.applyGithubSession(session);
    });

    let remotePromise!: Promise<void>;
    act(() => {
      remotePromise = result.current.refreshRemoteState(session);
    });

    // Simulate user signing out before remote response resolves
    act(() => {
      activeWorkspaceScope = 'local';
      result.current.applyGithubSession(null);
    });

    await act(async () => {
      resolveEnrollments({
        enrollments: [
          {
            enrollmentId: 'enr_stale',
            courseId: 'c1',
            courseTitle: 'Stale Course',
            term: null,
            educatorLogin: 'prof',
            courseDisplayName: null,
            studentIdentifier: null,
            joinedAt: new Date().toISOString(),
            assignments: [],
            sharedAttempts: [],
          },
        ],
        serverTime: new Date().toISOString(),
      });
      await remotePromise;
    });

    expect(result.current.enrollments).toEqual([]);
    expect(result.current.consentSyncReady).toBe(false);
  });

  it('awaits local telemetry consent update to D1 before marking consentSyncReady and calling syncTelemetryRepoAccess', async () => {
    mockIsLearnerApiConfigured.mockReturnValue(true);
    mockRestoreGitHubSession.mockResolvedValue({
      session: {
        accessToken: 'gho_consent_token',
        githubId: 77,
        username: 'consent_user',
        name: 'Consent User',
        avatarUrl: null,
        authMethod: 'oauth',
        scopes: ['read:user'],
        verifiedEmails: [],
        connectedAt: new Date().toISOString(),
      },
      inheritedFromSso: false,
    });
    mockFetchLearnerProfile.mockResolvedValue({
      githubId: 77,
      githubLogin: 'consent_user',
      displayName: 'Consent User',
      contributeBenchmarks: true,
      dailyGoal: { questionsPerDay: 20 },
      telemetryConsent: null,
      telemetryConsentUpdatedAt: null,
      isInstitutionalLearner: false,
      isVerifiedEducator: false,
      educatorEmail: null,
    });
    mockFetchEnrollments.mockResolvedValue({
      enrollments: [],
      serverTime: new Date().toISOString(),
    });
    mockSyncAttemptsFromRemote.mockResolvedValue([]);
    mockReadTelemetryPrefs.mockReturnValue({
      cloudConsent: 'opted_in',
      consentUpdatedAt: '2026-12-27T18:00:00.000Z',
      participantId: 'part_77',
    });
    mockReconcileConsent.mockReturnValue({
      winner: 'local',
      prefs: {
        cloudConsent: 'opted_in',
        consentUpdatedAt: '2026-12-27T18:00:00.000Z',
      },
    });

    const callOrder: string[] = [];
    let resolveSettings!: () => void;
    mockUpdateLearnerSettings.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          callOrder.push('updateLearnerSettings:start');
          resolveSettings = () => {
            callOrder.push('updateLearnerSettings:done');
            resolve();
          };
        }),
    );
    mockSyncTelemetryRepoAccess.mockImplementation(async () => {
      callOrder.push('syncTelemetryRepoAccess');
    });

    render(<LearnerApp />);

    await waitFor(() => {
      expect(mockUpdateLearnerSettings).toHaveBeenCalledTimes(1);
    });
    // Must not have called syncTelemetryRepoAccess while updateLearnerSettings is still pending
    expect(mockSyncTelemetryRepoAccess).not.toHaveBeenCalled();

    await act(async () => {
      resolveSettings();
    });

    await waitFor(() => {
      expect(mockSyncTelemetryRepoAccess).toHaveBeenCalledTimes(1);
    });
    expect(callOrder).toEqual([
      'updateLearnerSettings:start',
      'updateLearnerSettings:done',
      'syncTelemetryRepoAccess',
    ]);
  });
});

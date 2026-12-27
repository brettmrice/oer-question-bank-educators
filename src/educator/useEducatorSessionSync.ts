import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuizSidebarMode } from '@/components/QuizBuilderSidebar';
import type { SidebarMode } from '@/components/FilterSidebar';
import {
  clearOAuthReturnSnapshot,
  peekOAuthReturnSnapshot,
  registerOAuthReturnSnapshotProvider,
  restoreUrlFromOAuthSnapshot,
  type EducatorOpenModalSnapshot,
} from '@/lib/authReturnState';
import { subscribeAdaptiveAttemptsChanged } from '@/lib/adaptiveStore';
import {
  clearLocalGuestWorkspace,
  setActiveWorkspaceScope,
  type QuizWorkspaceRecord,
  type RemixedQuestionRecord,
  type SavedQuestionRecord,
} from '@/lib/db';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import {
  completeGitHubOAuthCallback,
  getUserScopeKey,
  restoreGitHubSession,
  signOutGitHub,
  type GitHubSession,
} from '@/lib/githubAuth';
import {
  getLastLocalImportBatch,
  importSelectedLocalDataToActiveUser,
  inspectLocalGuestWorkspace,
  isFromCurrentLocalSession,
  undoLastLocalImport,
  type LastLocalImportBatch,
  type LocalGuestSnapshot,
  type LocalImportSelection,
} from '@/lib/localImport';
import {
  fetchEducatorWorkspace,
  fetchLearnerProfile,
  isLearnerApiConfigured,
  LearnerApiError,
  saveEducatorWorkspace,
  updateLearnerSettings,
} from '@/lib/learnerApi';
import { fetchPrebuiltCatalog } from '@/lib/manifest';
import {
  clearWorkspaceDirty,
  exportWorkspacePayload,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  importWorkspacePayload,
  listQuizzes,
  markWorkspaceDirty,
} from '@/lib/quizStore';
import { listAllRemixes } from '@/lib/remixStore';
import {
  reconcileTelemetryConsentFromRemote,
  subscribeTelemetryPrefs,
} from '@/lib/telemetryStore';
import type {
  FilterState,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

const VERIFICATION_REQUIRED_SYNC_LABEL = 'Educator verification required (local saved)';

function hasNewerLocalTimestamps(
  localPayload: Awaited<ReturnType<typeof exportWorkspacePayload>>,
  refIso: string | null,
): boolean {
  const hasLocalData =
    localPayload.quizzes.length > 0 ||
    localPayload.savedQuestions.length > 0 ||
    (localPayload.remixedQuestions?.length ?? 0) > 0 ||
    (localPayload.semanticSearchHistory?.length ?? 0) > 0 ||
    (localPayload.adaptiveAttempts?.length ?? 0) > 0;
  if (!hasLocalData) return false;
  const refMs = refIso ? Date.parse(refIso) : NaN;
  if (!Number.isFinite(refMs)) {
    return true;
  }
  return (
    localPayload.quizzes.some((q) => Date.parse(q.updatedAt) > refMs) ||
    localPayload.savedQuestions.some(
      (s) => Date.parse(s.updatedAt ?? s.bookmarkedAt) > refMs,
    ) ||
    (localPayload.remixedQuestions ?? []).some((r) => Date.parse(r.updatedAt) > refMs) ||
    (localPayload.adaptiveAttempts ?? []).some((a) => Date.parse(a.updatedAt) > refMs)
  );
}

interface UseEducatorSessionSyncOptions {
  manifest: ManifestData | null;
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  sidebarMode: SidebarMode;
  setSidebarMode: React.Dispatch<React.SetStateAction<SidebarMode>>;
  filtersByMode: { explore: FilterState; search: FilterState };
  setFiltersByMode: React.Dispatch<
    React.SetStateAction<{ explore: FilterState; search: FilterState }>
  >;
  quizBuilderMode: QuizSidebarMode;
  setQuizBuilderMode: React.Dispatch<React.SetStateAction<QuizSidebarMode>>;
  managedQuizId: string | null;
  setManagedQuizId: React.Dispatch<React.SetStateAction<string | null>>;
  setDisplayManagedQuizId: React.Dispatch<React.SetStateAction<string | null>>;
  managedPrebuilt: PreBuiltQuizSummary | null;
  setManagedPrebuilt: React.Dispatch<React.SetStateAction<PreBuiltQuizSummary | null>>;
  setDisplayManagedPrebuilt: React.Dispatch<React.SetStateAction<PreBuiltQuizSummary | null>>;
  syncBackupOpen: boolean;
  setSyncBackupOpen: React.Dispatch<React.SetStateAction<boolean>>;
  feedbackDrawerOpen: boolean;
  setFeedbackDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  errataQuestion: QuestionRecord | null;
  setErrataQuestion: React.Dispatch<React.SetStateAction<QuestionRecord | null>>;
  remixModalState: {
    sourceQuestion: QuestionRecord;
    parentQuestionId: string;
    editingRemix?: RemixedQuestionRecord;
  } | null;
  setRemixModalState: React.Dispatch<
    React.SetStateAction<{
      sourceQuestion: QuestionRecord;
      parentQuestionId: string;
      editingRemix?: RemixedQuestionRecord;
    } | null>
  >;
  quizzes: QuizWorkspaceRecord[];
  activeQuizId: string | null;
  savedMarksById: Map<string, SavedQuestionRecord>;
  remixesByParent: Record<string, RemixedQuestionRecord[]>;
  semanticSearchHistory: unknown[];
  refreshWorkspace: (preferredActiveId?: string | null) => Promise<void>;
  setLocalGuestSnapshot: React.Dispatch<React.SetStateAction<LocalGuestSnapshot | null>>;
  setLastLocalImportBatch: React.Dispatch<React.SetStateAction<LastLocalImportBatch | null>>;
  showNotice: (msg: string) => void;
}

export function useEducatorSessionSync({
  manifest,
  activeView,
  setActiveView,
  sidebarMode,
  setSidebarMode,
  filtersByMode,
  setFiltersByMode,
  quizBuilderMode,
  setQuizBuilderMode,
  managedQuizId,
  setManagedQuizId,
  setDisplayManagedQuizId,
  managedPrebuilt,
  setManagedPrebuilt,
  setDisplayManagedPrebuilt,
  syncBackupOpen,
  setSyncBackupOpen,
  feedbackDrawerOpen,
  setFeedbackDrawerOpen,
  errataQuestion,
  setErrataQuestion,
  remixModalState,
  setRemixModalState,
  quizzes,
  activeQuizId,
  savedMarksById,
  remixesByParent,
  semanticSearchHistory,
  refreshWorkspace,
  setLocalGuestSnapshot,
  setLastLocalImportBatch,
  showNotice,
}: UseEducatorSessionSyncOptions) {
  const [githubSession, setGithubSession] = useState<GitHubSession | null>(null);
  const [githubAuthBusy, setGithubAuthBusy] = useState<boolean>(false);
  const [authRestored, setAuthRestored] = useState<boolean>(false);
  const [consentSyncReady, setConsentSyncReady] = useState<boolean>(
    () => !isLearnerApiConfigured(),
  );
  const [isVerifiedEducator, setIsVerifiedEducator] = useState<boolean | null>(null);
  const isVerifiedEducatorRef = useRef<boolean | null>(null);
  isVerifiedEducatorRef.current = isVerifiedEducator;
  const [syncStatusLabel, setSyncStatusLabel] = useState<string | null>(null);
  const [adaptiveRevision, setAdaptiveRevision] = useState<number>(0);

  const [localOnlyModalOpen, setLocalOnlyModalOpen] = useState<boolean>(false);
  const [localImportModalOpen, setLocalImportModalOpen] = useState<boolean>(false);
  const [localImportBusy, setLocalImportBusy] = useState<boolean>(false);

  const workspaceHydratedRef = useRef<boolean>(false);
  const lastSyncedWorkspaceSigRef = useRef<string | null>(null);
  const lastPushedConsentTsRef = useRef<string | null>(null);
  const autoSyncInFlightRef = useRef<boolean>(false);
  const autoSyncFailedSigRef = useRef<string | null>(null);

  const pendingRestorePrebuiltIdRef = useRef<string | null>(null);
  const pendingRestoreErrataIdRef = useRef<string | null>(null);
  const pendingRestoreRemixRef = useRef<{
    sourceQuestionId: string | null;
    parentQuestionId: string | null;
    editingRemixId: string | null;
  } | null>(null);
  const [pendingRestoreTick, setPendingRestoreTick] = useState<number>(0);

  const activateAuthenticatedSession = useCallback(
    async (session: GitHubSession, options: { isFreshLogin: boolean }): Promise<number> => {
      workspaceHydratedRef.current = false;
      setConsentSyncReady(!isLearnerApiConfigured());
      setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
      setGithubSession(session);

      let autoImportedCount = 0;
      const snapshotBeforeImport = await inspectLocalGuestWorkspace();
      if (options.isFreshLogin && snapshotBeforeImport.currentSessionCount > 0) {
        const curSessionId = snapshotBeforeImport.currentSessionId;
        try {
          const imported = await importSelectedLocalDataToActiveUser({
            quizIds: snapshotBeforeImport.quizzes
              .filter((q) => isFromCurrentLocalSession(q, curSessionId))
              .map((q) => q.id),
            savedQuestionIds: snapshotBeforeImport.savedQuestions
              .filter((b) => isFromCurrentLocalSession(b, curSessionId))
              .map((b) => b.questionId),
            remixIds: snapshotBeforeImport.remixedQuestions
              .filter((r) => isFromCurrentLocalSession(r, curSessionId))
              .map((r) => r.id),
            searchHistoryIds: snapshotBeforeImport.semanticSearchHistory
              .filter((s) => isFromCurrentLocalSession(s, curSessionId))
              .map((s) => s.id),
            adaptiveAttemptIds: snapshotBeforeImport.adaptiveAttempts
              .filter((a) => isFromCurrentLocalSession(a, curSessionId))
              .map((a) => a.id),
            clearImportedFromLocal: true,
          });
          autoImportedCount =
            imported.importedQuizzes +
            imported.importedBookmarks +
            imported.importedRemixes +
            imported.importedSearchHistory +
            imported.importedAdaptiveAttempts;
        } catch {
          // Continue signing in even if local auto-import fails
        }
      }

      if (isLearnerApiConfigured()) {
        setSyncStatusLabel('Syncing...');
        try {
          const [remote, profile] = await Promise.all([
            fetchEducatorWorkspace(session.accessToken),
            fetchLearnerProfile(session.accessToken).catch(() => null),
          ]);

          let verifiedEducator: boolean | null = null;
          if (profile) {
            verifiedEducator = Boolean(profile.isVerifiedEducator);
            setIsVerifiedEducator(verifiedEducator);
            isVerifiedEducatorRef.current = verifiedEducator;

            const reconciled = reconcileTelemetryConsentFromRemote({
              cloudConsent: profile.telemetryConsent,
              consentUpdatedAt: profile.telemetryConsentUpdatedAt,
            });
            if (reconciled.winner === 'remote') {
              lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
            } else if (reconciled.winner === 'local' && reconciled.prefs.consentUpdatedAt) {
              lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
              await updateLearnerSettings(session.accessToken, {
                telemetryConsent: reconciled.prefs.cloudConsent,
                telemetryConsentUpdatedAt: reconciled.prefs.consentUpdatedAt,
              }).catch(() => undefined);
            }
          } else {
            setIsVerifiedEducator(null);
            isVerifiedEducatorRef.current = null;
          }
          setConsentSyncReady(true);

          const [localPayload, dirtyFlag, lastSyncedRemoteAt] = await Promise.all([
            exportWorkspacePayload(),
            hasUnsyncedWorkspaceEdits(),
            getLastSyncedRemoteAt(),
          ]);
          const hasLocalData =
            localPayload.quizzes.length > 0 ||
            localPayload.savedQuestions.length > 0 ||
            (localPayload.remixedQuestions?.length ?? 0) > 0 ||
            (localPayload.semanticSearchHistory?.length ?? 0) > 0 ||
            (localPayload.adaptiveAttempts?.length ?? 0) > 0;
          const hasUnsyncedLocal =
            autoImportedCount > 0 ||
            dirtyFlag ||
            (!options.isFreshLogin &&
              hasNewerLocalTimestamps(
                localPayload,
                lastSyncedRemoteAt ?? remote.updatedAt ?? null,
              ));

          const canPushRemote = verifiedEducator !== false;

          if (remote.workspace && Array.isArray(remote.workspace.quizzes)) {
            const importMode = hasUnsyncedLocal ? 'merge' : 'replace';
            await importWorkspacePayload(remote.workspace, importMode);
            if (hasUnsyncedLocal) {
              const merged = await exportWorkspacePayload();
              if (canPushRemote) {
                const saved = await saveEducatorWorkspace(session.accessToken, merged);
                await clearWorkspaceDirty(saved.updatedAt);
                const { exportedAt: _ignored, ...rest } = merged;
                lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
                setSyncStatusLabel('Synced');
              } else {
                await markWorkspaceDirty();
                setSyncStatusLabel(VERIFICATION_REQUIRED_SYNC_LABEL);
              }
            } else {
              await clearWorkspaceDirty(remote.updatedAt ?? null);
              const hydrated = await exportWorkspacePayload();
              const { exportedAt: _ignored, ...rest } = hydrated;
              lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
              setSyncStatusLabel(
                canPushRemote ? 'Synced' : VERIFICATION_REQUIRED_SYNC_LABEL,
              );
            }
          } else if (hasLocalData) {
            if (canPushRemote) {
              const saved = await saveEducatorWorkspace(session.accessToken, localPayload);
              await clearWorkspaceDirty(saved.updatedAt);
              const { exportedAt: _ignored, ...rest } = localPayload;
              lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
              setSyncStatusLabel('Synced');
            } else {
              await markWorkspaceDirty();
              setSyncStatusLabel(VERIFICATION_REQUIRED_SYNC_LABEL);
            }
          } else {
            await clearWorkspaceDirty(remote.updatedAt ?? null);
            const { exportedAt: _ignored, ...rest } = localPayload;
            lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
            setSyncStatusLabel(
              canPushRemote ? 'Synced' : VERIFICATION_REQUIRED_SYNC_LABEL,
            );
          }
          autoSyncFailedSigRef.current = null;
        } catch (err) {
          if (err instanceof LearnerApiError && err.status === 403) {
            setIsVerifiedEducator(false);
            isVerifiedEducatorRef.current = false;
            setSyncStatusLabel(VERIFICATION_REQUIRED_SYNC_LABEL);
          } else {
            setSyncStatusLabel('Offline (local saved)');
          }
        } finally {
          setConsentSyncReady(true);
        }
      } else {
        setConsentSyncReady(true);
      }

      await refreshWorkspace();
      workspaceHydratedRef.current = true;
      const [batch, snapshot] = await Promise.all([
        getLastLocalImportBatch(),
        inspectLocalGuestWorkspace(),
      ]);
      setLastLocalImportBatch(batch);
      setLocalGuestSnapshot(snapshot);
      return autoImportedCount;
    },
    [refreshWorkspace, setLastLocalImportBatch, setLocalGuestSnapshot],
  );

  const handleGitHubLogout = useCallback(
    async (options?: { clearUserCache?: boolean }) => {
      workspaceHydratedRef.current = false;
      lastSyncedWorkspaceSigRef.current = null;
      autoSyncFailedSigRef.current = null;
      setSyncStatusLabel(null);
      setIsVerifiedEducator(null);
      isVerifiedEducatorRef.current = null;
      setConsentSyncReady(true);
      await signOutGitHub(options);
      setGithubSession(null);
      setLocalImportModalOpen(false);
      setLastLocalImportBatch(null);
      await refreshWorkspace();
      showNotice('Signed out of GitHub. Switched to Local Only workspace.');
    },
    [refreshWorkspace, setLastLocalImportBatch, showNotice],
  );

  const handleGitHubSessionChange = useCallback(
    (session: GitHubSession | null) => {
      if (session) {
        void activateAuthenticatedSession(session, { isFreshLogin: true });
      } else {
        void handleGitHubLogout();
      }
    },
    [activateAuthenticatedSession, handleGitHubLogout],
  );

  const handleImportLocalData = useCallback(
    async (selection: LocalImportSelection) => {
      setLocalImportBusy(true);
      try {
        const res = await importSelectedLocalDataToActiveUser(selection);
        await refreshWorkspace();
        setLocalImportModalOpen(false);
        const total =
          res.importedQuizzes +
          res.importedBookmarks +
          res.importedRemixes +
          res.importedSearchHistory +
          res.importedAdaptiveAttempts;
        showNotice(
          `Imported ${total} local item(s) into your synced workspace (${res.importedQuizzes} quiz(zes), ${res.importedBookmarks} bookmark(s)).`,
        );
      } catch (err) {
        showNotice(err instanceof Error ? err.message : String(err));
      } finally {
        setLocalImportBusy(false);
      }
    },
    [refreshWorkspace, showNotice],
  );

  const handleUndoLocalImport = useCallback(async () => {
    try {
      const res = await undoLastLocalImport();
      await refreshWorkspace();
      showNotice(
        res.removedCount > 0
          ? `Removed ${res.removedCount} imported local item(s) from your synced workspace.`
          : 'No recent local import batch to undo.',
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  }, [refreshWorkspace, showNotice]);

  const handleClearLocalData = useCallback(async () => {
    try {
      await clearLocalGuestWorkspace({ includeLearnerData: true });
      setLocalImportModalOpen(false);
      await refreshWorkspace();
      showNotice('Cleared Local Only workspace data from this browser.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  }, [refreshWorkspace, showNotice]);

  const oauthReturnStateRef = useRef({
    activeView,
    sidebarMode,
    filtersByMode,
    quizBuilderMode,
    managedQuizId,
    managedPrebuilt,
    syncBackupOpen,
    feedbackDrawerOpen,
    errataQuestion,
    remixModalState,
  });
  oauthReturnStateRef.current = {
    activeView,
    sidebarMode,
    filtersByMode,
    quizBuilderMode,
    managedQuizId,
    managedPrebuilt,
    syncBackupOpen,
    feedbackDrawerOpen,
    errataQuestion,
    remixModalState,
  };

  useEffect(() => {
    registerOAuthReturnSnapshotProvider(() => {
      const s = oauthReturnStateRef.current;
      let openModal: EducatorOpenModalSnapshot = null;
      if (s.syncBackupOpen) {
        openModal = { type: 'sync' };
      } else if (s.feedbackDrawerOpen) {
        openModal = { type: 'feedback' };
      } else if (s.errataQuestion) {
        openModal = { type: 'errata', questionId: s.errataQuestion.id };
      } else if (s.remixModalState) {
        openModal = {
          type: 'remix',
          sourceQuestionId: s.remixModalState.sourceQuestion.id,
          parentQuestionId: s.remixModalState.parentQuestionId,
          editingRemixId: s.remixModalState.editingRemix?.id ?? null,
        };
      }
      return {
        appMode: 'educator',
        activeView: s.activeView === 'courses' ? 'courses' : 'explore',
        sidebarMode: s.sidebarMode,
        filtersByMode: s.filtersByMode,
        quizBuilderMode: s.quizBuilderMode,
        managedQuizId: s.managedQuizId,
        managedPrebuiltId: s.managedPrebuilt?.id ?? null,
        openModal,
      };
    });
    return () => {
      registerOAuthReturnSnapshotProvider(null);
    };
  }, []);

  useEffect(() => {
    if (!manifest) return;
    const prebuiltId = pendingRestorePrebuiltIdRef.current;
    const errataId = pendingRestoreErrataIdRef.current;
    const remixPayload = pendingRestoreRemixRef.current;
    if (!prebuiltId && !errataId && !remixPayload) return;

    let cancelled = false;
    pendingRestorePrebuiltIdRef.current = null;
    pendingRestoreErrataIdRef.current = null;
    pendingRestoreRemixRef.current = null;

    (async () => {
      if (prebuiltId) {
        try {
          const catalog = await fetchPrebuiltCatalog(manifest);
          if (!cancelled) {
            const match = catalog.find((p) => p.id === prebuiltId);
            if (match) {
              setManagedQuizId(null);
              setDisplayManagedQuizId(null);
              setManagedPrebuilt(match);
              setDisplayManagedPrebuilt(match);
            }
          }
        } catch {
          // ignore prebuilt restore errors
        }
      }

      if (errataId) {
        try {
          const found = await fetchQuestionsByIds(manifest, [errataId]);
          if (!cancelled && found.length > 0) {
            setErrataQuestion(found[0]);
          }
        } catch {
          // ignore errata restore errors
        }
      }

      if (remixPayload) {
        try {
          const [sourceQuestions, allRemixes] = await Promise.all([
            remixPayload.sourceQuestionId
              ? fetchQuestionsByIds(manifest, [remixPayload.sourceQuestionId])
              : Promise.resolve([]),
            remixPayload.editingRemixId ? listAllRemixes() : Promise.resolve([]),
          ]);
          if (!cancelled && sourceQuestions.length > 0) {
            const editingRemix = remixPayload.editingRemixId
              ? allRemixes.find((r) => r.id === remixPayload.editingRemixId)
              : undefined;
            setRemixModalState({
              sourceQuestion: sourceQuestions[0],
              parentQuestionId: remixPayload.parentQuestionId ?? sourceQuestions[0].id,
              editingRemix,
            });
          }
        } catch {
          // ignore remix restore errors
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    manifest,
    pendingRestoreTick,
    setDisplayManagedPrebuilt,
    setDisplayManagedQuizId,
    setErrataQuestion,
    setManagedPrebuilt,
    setManagedQuizId,
    setRemixModalState,
  ]);

  useEffect(() => {
    let active = true;
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const hasOAuthParams = Boolean(search && (search.includes('code=') || search.includes('error=')));
    if (hasOAuthParams) {
      setGithubAuthBusy(true);
    }
    const applyOAuthReturnSnapshot = async () => {
      const snap = peekOAuthReturnSnapshot('educator');
      if (!snap || !active) return;
      restoreUrlFromOAuthSnapshot(snap);
      setActiveView(snap.activeView);
      setSidebarMode(snap.sidebarMode);
      setFiltersByMode(snap.filtersByMode);
      setQuizBuilderMode(snap.quizBuilderMode);

      if (snap.managedQuizId) {
        const availableQuizzes = await listQuizzes();
        if (active && availableQuizzes.some((q) => q.id === snap.managedQuizId)) {
          setManagedPrebuilt(null);
          setDisplayManagedPrebuilt(null);
          setManagedQuizId(snap.managedQuizId);
          setDisplayManagedQuizId(snap.managedQuizId);
        }
      } else if (snap.managedPrebuiltId) {
        pendingRestorePrebuiltIdRef.current = snap.managedPrebuiltId;
        setPendingRestoreTick((n) => n + 1);
      }

      if (snap.openModal) {
        if (snap.openModal.type === 'sync') {
          setSyncBackupOpen(true);
        } else if (snap.openModal.type === 'feedback') {
          setFeedbackDrawerOpen(true);
        } else if (snap.openModal.type === 'errata') {
          pendingRestoreErrataIdRef.current = snap.openModal.questionId;
          setPendingRestoreTick((n) => n + 1);
        } else if (snap.openModal.type === 'remix') {
          pendingRestoreRemixRef.current = {
            sourceQuestionId: snap.openModal.sourceQuestionId,
            parentQuestionId: snap.openModal.parentQuestionId,
            editingRemixId: snap.openModal.editingRemixId,
          };
          setPendingRestoreTick((n) => n + 1);
        }
      }

      clearOAuthReturnSnapshot();
    };

    (async () => {
      try {
        const oauthRes = await completeGitHubOAuthCallback();
        if (!active) return;
        if (oauthRes.handled) {
          if (oauthRes.session) {
            const importedCount = await activateAuthenticatedSession(oauthRes.session, {
              isFreshLogin: true,
            });
            await applyOAuthReturnSnapshot();
            if (active) {
              showNotice(
                importedCount > 0
                  ? `Signed in with GitHub as @${oauthRes.session.username}. Synced ${importedCount} local item(s).`
                  : `Signed in with GitHub as @${oauthRes.session.username}.`,
              );
            }
          } else {
            await applyOAuthReturnSnapshot();
            if (oauthRes.error) {
              showNotice(oauthRes.error);
            }
          }
          return;
        }
        const { session: existing } = await restoreGitHubSession();
        if (active && existing) {
          await activateAuthenticatedSession(existing, { isFreshLogin: false });
        }
        if (active) {
          await applyOAuthReturnSnapshot();
        }
      } catch {
        // Ignore boot auth errors; finally ensures busy & authRestored flags settle
      } finally {
        if (active) {
          if (hasOAuthParams) {
            setGithubAuthBusy(false);
          }
          setAuthRestored(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [
    activateAuthenticatedSession,
    showNotice,
    setActiveView,
    setSidebarMode,
    setFiltersByMode,
    setQuizBuilderMode,
    setManagedPrebuilt,
    setDisplayManagedPrebuilt,
    setManagedQuizId,
    setDisplayManagedQuizId,
    setSyncBackupOpen,
    setFeedbackDrawerOpen,
  ]);

  // Subscribe to adaptive attempt IndexedDB changes so workspace auto-sync picks them up
  useEffect(() => subscribeAdaptiveAttemptsChanged(() => setAdaptiveRevision((r) => r + 1)), []);

  // Push local Usage Study consent changes to D1 profile so Educator/Learner & devices stay synced
  useEffect(() => {
    if (!githubSession || !isLearnerApiConfigured()) return;
    return subscribeTelemetryPrefs((prefs) => {
      if (prefs.cloudConsent === 'undecided' || !prefs.consentUpdatedAt) return;
      if (prefs.consentUpdatedAt === lastPushedConsentTsRef.current) return;
      lastPushedConsentTsRef.current = prefs.consentUpdatedAt;
      void updateLearnerSettings(githubSession.accessToken, {
        telemetryConsent: prefs.cloudConsent,
        telemetryConsentUpdatedAt: prefs.consentUpdatedAt,
      }).catch(() => {
        if (lastPushedConsentTsRef.current === prefs.consentUpdatedAt) {
          lastPushedConsentTsRef.current = null;
        }
      });
    });
  }, [githubSession]);

  // Debounced auto-sync of full Educator workspace to Cloudflare D1 when signed in
  useEffect(() => {
    if (!githubSession || !isLearnerApiConfigured() || !workspaceHydratedRef.current) {
      autoSyncFailedSigRef.current = null;
      return;
    }
    if (isVerifiedEducator === false) {
      setSyncStatusLabel(VERIFICATION_REQUIRED_SYNC_LABEL);
      return;
    }
    const timer = window.setTimeout(async () => {
      if (
        autoSyncInFlightRef.current ||
        !workspaceHydratedRef.current ||
        isVerifiedEducatorRef.current === false
      ) {
        return;
      }
      let sig: string | null = null;
      try {
        const payload = await exportWorkspacePayload();
        const { exportedAt: _ignored, ...rest } = payload;
        sig = JSON.stringify(rest);
        if (sig === lastSyncedWorkspaceSigRef.current || sig === autoSyncFailedSigRef.current) {
          return;
        }
        autoSyncInFlightRef.current = true;
        setSyncStatusLabel('Syncing...');
        const saved = await saveEducatorWorkspace(githubSession.accessToken, payload);
        await clearWorkspaceDirty(saved.updatedAt);
        lastSyncedWorkspaceSigRef.current = sig;
        autoSyncFailedSigRef.current = null;
        setSyncStatusLabel('Synced');
      } catch (err) {
        if (sig) autoSyncFailedSigRef.current = sig;
        if (err instanceof LearnerApiError && err.status === 403) {
          setIsVerifiedEducator(false);
          isVerifiedEducatorRef.current = false;
          setSyncStatusLabel(VERIFICATION_REQUIRED_SYNC_LABEL);
        } else {
          setSyncStatusLabel('Offline (local saved)');
        }
      } finally {
        autoSyncInFlightRef.current = false;
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [
    githubSession,
    isVerifiedEducator,
    quizzes,
    activeQuizId,
    savedMarksById,
    remixesByParent,
    semanticSearchHistory,
    adaptiveRevision,
  ]);

  return {
    githubSession,
    setGithubSession,
    githubAuthBusy,
    authRestored,
    consentSyncReady,
    isVerifiedEducator,
    syncStatusLabel,
    localOnlyModalOpen,
    setLocalOnlyModalOpen,
    localImportModalOpen,
    setLocalImportModalOpen,
    localImportBusy,
    handleGitHubLogout,
    handleGitHubSessionChange,
    handleImportLocalData,
    handleUndoLocalImport,
    handleClearLocalData,
  };
}

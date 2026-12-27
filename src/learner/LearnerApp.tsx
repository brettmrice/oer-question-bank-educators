import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdaptiveExamView } from '@/components/AdaptiveExamView';
import {
  AssessmentDeliveryLayout,
  AssessmentPreparingCard,
} from '@/components/AssessmentDeliveryShell';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { TelemetryConsentBanner } from '@/components/TelemetryConsentBanner';
import { TelemetrySettingsModal } from '@/components/TelemetrySettingsModal';
import { Card } from '@/components/ui/primitives';
import { useTelemetryLifecycle } from '@/hooks/useTelemetryLifecycle';
import { useThemePreference } from '@/hooks/useThemePreference';
import { useLearnerActions } from '@/learner/app/useLearnerActions';
import { useLearnerBootAndSync } from '@/learner/app/useLearnerBootAndSync';
import {
  AssessmentsHubView,
  type AdaptiveLaunchOptions,
} from '@/learner/AssessmentsHubView';
import {
  createInitialAssessmentsSessionState,
  createInitialCustomBuildSessionState,
  type AssessmentsSessionState,
} from '@/learner/assessmentsSessionState';
import { AttemptHistoryView } from '@/learner/AttemptHistoryView';
import { LearnerExamRunner } from '@/learner/LearnerExamRunner';
import { LearnerGuestImportBanner } from '@/learner/LearnerGuestImportBanner';
import {
  LearnerHeaderNoticeOverlay,
  type LearnerNotice,
  type LearnerNoticeTone,
} from '@/learner/LearnerHeaderNoticeOverlay';
import { LearnerNavbar, type LearnerTab } from '@/learner/LearnerNavbar';
import { LearnerStatsView } from '@/learner/LearnerStatsView';
import { MyCoursesView } from '@/learner/MyCoursesView';
import { readLearnerTabFromUrl, syncLearnerTabToUrl } from '@/lib/authReturnState';
import { getActiveDb } from '@/lib/db';
import {
  consumePendingJoinCode,
  isInstitutionalLearnerSession,
  signOutGitHub,
  startGitHubOAuthFlow,
} from '@/lib/githubAuth';
import {
  deleteLearnerAccount,
  isLearnerApiConfigured,
  joinCourseByInviteCode,
  previewCourseByInviteCode,
  revokeSharedAttempt,
  shareAttemptsWithCourses,
  unlinkEnrollment,
  updateEnrollmentIdentity,
  updateLearnerSettings,
} from '@/lib/learnerApi';
import {
  importLocalLearnerAttemptsToAccount,
  recordAdaptiveAttemptAsLearnerAttempt,
  recordAdaptiveCompletionAsLearnerAttempt,
  saveLearnerAttempt,
} from '@/lib/learnerAttemptStore';
import { buildAdaptiveQuizForCourseNode } from '@/lib/prebuiltCourses';
import { joinPrebuiltCourse, leavePrebuiltCourse } from '@/lib/prebuiltCourseStore';
import { cn } from '@/lib/utils';
import type { PreBuiltQuizSummary } from '@/types/question';

export function LearnerApp(): React.ReactElement {
  const { theme, toggleTheme } = useThemePreference({
    storageKey: 'oer_theme',
    legacyStorageKey: 'mls_oer_theme',
    preferSystemDark: true,
  });
  const [activeTab, setActiveTab] = useState<LearnerTab>(() => readLearnerTabFromUrl());
  const urlTabSyncedOnceRef = useRef(false);

  useEffect(() => {
    if (!urlTabSyncedOnceRef.current) {
      urlTabSyncedOnceRef.current = true;
      syncLearnerTabToUrl(activeTab, { replace: true });
      return;
    }
    syncLearnerTabToUrl(activeTab, { replace: false });
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setActiveTab(readLearnerTabFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [telemetrySettingsOpen, setTelemetrySettingsOpen] = useState(false);
  const [assessmentsSession, setAssessmentsSession] = useState<AssessmentsSessionState>(
    createInitialAssessmentsSessionState,
  );
  const [githubAuthBusy, setGithubAuthBusy] = useState(false);
  const [localOnlyOpen, setLocalOnlyOpen] = useState(false);
  const [notice, setNotice] = useState<LearnerNotice | null>(null);
  const noticeIdRef = useRef(0);

  const showNotice = useCallback((message: string, tone: LearnerNoticeTone = 'info') => {
    noticeIdRef.current += 1;
    setNotice({ id: noticeIdRef.current, message, tone });
  }, []);

  const [initialInviteCode, setInitialInviteCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join')?.trim().toUpperCase() || '';
    if (joinParam) {
      params.delete('join');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      return joinParam;
    }
    return consumePendingJoinCode();
  });

  const boot = useLearnerBootAndSync({
    showNotice,
    setActiveTab,
    setAssessmentsSession,
    setInitialInviteCode,
  });

  const {
    manifest,
    manifestRef,
    prebuilts,
    loadingInit,
    initError,
    githubSession,
    applyGithubSession,
    remoteInstitutionalAllowed,
    setRemoteInstitutionalAllowed,
    consentSyncReady,
    contributeBenchmarks,
    setContributeBenchmarks,
    dailyGoalQuestions,
    syncStatusLabel,
    setSyncStatusLabel,
    guestImportCount,
    setGuestImportCount,
    attempts,
    joinedPrebuiltCourseIds,
    setJoinedPrebuiltCourseIds,
    mastery,
    enrollments,
    setEnrollments,
    benchmarks,
    questionBenchmarks,
    setQuestionBenchmarks,
    activeRunner,
    setActiveRunner,
    preparingSession,
    setPreparingSession,
    activeAdaptive,
    setActiveAdaptive,
    isBuilding,
    serverSkewMsRef,
    refreshLocalState,
    refreshRemoteState,
    loadQuestionsWithBenchmarks,
    resolveDeliveredQuizQuestions,
    runWithPreparingScreen,
  } = boot;

  useTelemetryLifecycle({
    viewKey: activeAdaptive ? 'adaptive' : activeRunner ? 'runner' : activeTab,
    githubSession,
    consentSyncReady,
  });

  const actions = useLearnerActions({
    manifest,
    manifestRef,
    prebuilts,
    githubSession,
    attempts,
    mastery,
    enrollments,
    serverSkewMsRef,
    showNotice,
    setQuestionBenchmarks,
    setActiveAdaptive,
    refreshLocalState,
    refreshRemoteState,
    loadQuestionsWithBenchmarks,
    resolveDeliveredQuizQuestions,
    runWithPreparingScreen,
  });

  const {
    exitedCustomBuild,
    setExitedCustomBuild,
    handleStartAssignment,
    handleLaunchCustomBuild,
    handlePracticeWeakTopic,
    handleToggleBookmark,
    handleRetakeAttempt,
    handleResumeAttempt,
    handleDiscardAttempt,
    handleArchiveAttempt,
    handleReviewAttempt,
  } = actions;

  const canAccessCourses = useMemo(
    () =>
      isInstitutionalLearnerSession(githubSession) ||
      remoteInstitutionalAllowed ||
      Boolean(initialInviteCode),
    [githubSession, remoteInstitutionalAllowed, initialInviteCode],
  );

  const handleAdaptiveNotice = useCallback(
    (msg: string) => {
      const tone: LearnerNoticeTone = /time expired/i.test(msg) ? 'info' : 'error';
      showNotice(msg, tone);
    },
    [showNotice],
  );

  const startOAuthWithErrorHandling = useCallback(
    (options: { sharedDevice?: boolean } = {}) => {
      setGithubAuthBusy(true);
      void startGitHubOAuthFlow({
        ...options,
        onError: (msg) => {
          setGithubAuthBusy(false);
          showNotice(msg, 'error');
        },
      });
    },
    [showNotice],
  );

  useEffect(() => {
    if (loadingInit || !initialInviteCode) return;
    if (canAccessCourses) {
      setActiveTab('courses');
      return;
    }
    showNotice(
      githubSession
        ? 'Course enrollment requires a verified institutional email on your GitHub account.'
        : 'Sign in with a GitHub account that has a verified institutional email to join a course.',
      'info',
    );
  }, [loadingInit, initialInviteCode, canAccessCourses, githubSession, showNotice]);

  const bookmarkedIds = useMemo(
    () => new Set(mastery.filter((m) => m.bookmarked).map((m) => m.questionId)),
    [mastery],
  );
  const pendingAssignmentCount = useMemo(() => {
    let count = 0;
    for (const enr of enrollments) {
      for (const asg of enr.assignments) {
        const done = attempts.some((a) => a.assignmentId === asg.id && a.status === 'completed');
        if (!done) count += 1;
      }
    }
    return count;
  }, [enrollments, attempts]);

  if (loadingInit) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] text-[var(--text-secondary)]">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading MLSASCP Learners...
        </div>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] p-4">
        <Card className="max-w-md space-y-3 p-6 text-center">
          <h1 className="text-lg font-bold text-[var(--text-primary)]">Unable to load data</h1>
          <p className="text-sm text-[var(--text-secondary)]">{initError}</p>
        </Card>
      </div>
    );
  }

  const showLoginBanner = Boolean(
    !githubSession && !preparingSession && !activeRunner && !activeAdaptive,
  );
  const showGuestImportBanner = Boolean(
    githubSession &&
      guestImportCount > 0 &&
      !preparingSession &&
      !activeRunner &&
      !activeAdaptive,
  );
  const hasBottomBanner = showLoginBanner || showGuestImportBanner;

  const assessmentsHubProps = {
    manifest,
    prebuilts,
    mastery,
    sessionState: assessmentsSession,
    onSessionStateChange: setAssessmentsSession,
    isLaunching: isBuilding,
    isSignedIn: Boolean(githubSession),
    hideLoginBanner: true,
    hasBottomBanner,
    githubAuthBusy,
    onOpenSignIn: () => setLocalOnlyOpen(true),
    onStartAdaptive: (quiz: PreBuiltQuizSummary, options: AdaptiveLaunchOptions) =>
      setActiveAdaptive({
        quiz,
        questionCount: options.questionCount,
        mode: options.mode,
        endless: Boolean(options.endless),
        autoStart: true,
      }),
    onLaunchCustomBuild: handleLaunchCustomBuild,
    exitedCustomBuild: exitedCustomBuild
      ? {
          title: exitedCustomBuild.title,
          savedToHistory: exitedCustomBuild.savedToHistory,
        }
      : null,
    onEditExistingCustomBuild: () => {
      setExitedCustomBuild(null);
      setAssessmentsSession((prev) => ({
        ...prev,
        subView: 'custom',
        customBuild: { ...prev.customBuild, step: 'build' },
      }));
    },
    onStartNewCustomBuild: async () => {
      if (exitedCustomBuild && !exitedCustomBuild.savedToHistory) {
        await saveLearnerAttempt(exitedCustomBuild.attemptRecord, {
          githubToken: githubSession?.accessToken,
          syncRemote: false,
        });
        await refreshLocalState();
        showNotice(`"${exitedCustomBuild.historyTitle}" saved to your history.`, 'success');
      }
      setExitedCustomBuild(null);
      setAssessmentsSession((prev) => ({
        ...prev,
        subView: 'custom',
        customBuild: createInitialCustomBuildSessionState(),
      }));
    },
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] transition-colors">
      <LearnerNavbar
        manifest={manifest}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveRunner(null);
          setActiveAdaptive(null);
          setActiveTab(tab);
        }}
        hideNavigation={Boolean(activeRunner || activeAdaptive)}
        pendingAssignmentCount={pendingAssignmentCount}
        localAttemptCount={attempts.length}
        localBookmarkCount={bookmarkedIds.size}
        onLocalDataChanged={refreshLocalState}
        onNotice={showNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
        githubSession={githubSession}
        githubAuthBusy={githubAuthBusy}
        onGitHubLogin={startOAuthWithErrorHandling}
        onGitHubLogout={async (options) => {
          await signOutGitHub(options);
          applyGithubSession(null);
          setEnrollments([]);
          setSyncStatusLabel(null);
          await refreshLocalState();
        }}
        contributeBenchmarks={contributeBenchmarks}
        onToggleBenchmarks={async (next) => {
          setContributeBenchmarks(next);
          if (githubSession && isLearnerApiConfigured()) {
            try {
              await updateLearnerSettings(githubSession.accessToken, { contributeBenchmarks: next });
              showNotice(
                next
                  ? 'Anonymous global benchmark contribution enabled.'
                  : 'Opted out of anonymous global benchmarks.',
                next ? 'success' : 'info',
              );
            } catch {
              showNotice('Could not update benchmark preference.', 'error');
            }
          }
        }}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        settingsModalOpen={telemetrySettingsOpen}
        syncStatusLabel={syncStatusLabel}
        localOnlyOpen={localOnlyOpen}
        onLocalOnlyOpenChange={setLocalOnlyOpen}
      />

      <LearnerHeaderNoticeOverlay
        notice={notice}
        onDismissNotice={(id) => setNotice((curr) => (curr?.id === id ? null : curr))}
      />

      <main
        className={cn(
          'mx-auto max-w-[1600px] px-4 sm:px-6',
          preparingSession || activeRunner || activeAdaptive
            ? ''
            : activeTab === 'assessments' || activeTab === 'history' || activeTab === 'courses'
              ? hasBottomBanner
                ? 'pt-1 pb-32'
                : 'pt-1 pb-20'
              : hasBottomBanner
                ? 'py-6 pb-36'
                : 'py-6 pb-24',
        )}
      >
        {preparingSession ? (
          <AssessmentDeliveryLayout>
            <AssessmentPreparingCard
              action={preparingSession.action}
              title={preparingSession.title}
              progress={preparingSession.progress}
              error={preparingSession.error}
              onBack={() => setPreparingSession(null)}
              onRetry={preparingSession.retry}
            />
          </AssessmentDeliveryLayout>
        ) : activeAdaptive && manifest ? (
          <AdaptiveExamView
            key={`${activeAdaptive.quiz.id}:${activeAdaptive.resumeAttempt?.id ?? 'new'}`}
            manifest={manifest}
            catalogItem={activeAdaptive.quiz}
            initialMode={activeAdaptive.mode}
            initialQuestionCount={activeAdaptive.questionCount}
            endless={activeAdaptive.endless}
            autoStart={activeAdaptive.autoStart}
            resumeAttempt={activeAdaptive.resumeAttempt}
            isEducatorPreview={false}
            isAuthenticated={Boolean(githubSession)}
            githubAuthBusy={githubAuthBusy}
            onOpenLocalOnlyModal={() => setLocalOnlyOpen(true)}
            onPause={async (paused) => {
              await recordAdaptiveAttemptAsLearnerAttempt(paused, {
                githubToken: githubSession?.accessToken,
              });
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
              setActiveTab('history');
            }}
            onComplete={async (completed) => {
              await recordAdaptiveCompletionAsLearnerAttempt(completed, {
                githubToken: githubSession?.accessToken,
              });
              await refreshLocalState();
              if (githubSession) void refreshRemoteState(githubSession);
            }}
            onExit={() => {
              setActiveAdaptive(null);
              void refreshLocalState();
            }}
            onNotice={handleAdaptiveNotice}
          />
        ) : activeRunner ? (
          <LearnerExamRunner
            attemptId={activeRunner.attemptId}
            title={activeRunner.title}
            mode={activeRunner.mode}
            sourceType={activeRunner.sourceType}
            sourceId={activeRunner.sourceId}
            assignmentId={activeRunner.assignmentId}
            courseId={activeRunner.courseId}
            courseTitle={activeRunner.courseTitle}
            feedbackPolicy={activeRunner.feedbackPolicy}
            dueAt={activeRunner.dueAt}
            timeLimitSeconds={activeRunner.timeLimitSeconds}
            questions={activeRunner.questions}
            endless={activeRunner.endless}
            resumeAttempt={activeRunner.resumeAttempt}
            reviewMode={activeRunner.reviewMode}
            bookmarkedIds={bookmarkedIds}
            questionBenchmarks={questionBenchmarks}
            onToggleBookmark={handleToggleBookmark}
            onSaveProgress={async (record) => {
              await saveLearnerAttempt(
                { ...record, title: activeRunner.historyTitle ?? record.title },
                {
                  githubToken: githubSession?.accessToken,
                  syncRemote: false,
                },
              );
            }}
            onComplete={async (record) => {
              try {
                const saved = await saveLearnerAttempt(
                  { ...record, title: activeRunner.historyTitle ?? record.title },
                  { githubToken: githubSession?.accessToken },
                );
                await refreshLocalState();
                if (githubSession) void refreshRemoteState(githubSession);
                showNotice(
                  record.assignmentId
                    ? 'Assignment submitted and shared with your course!'
                    : 'Assessment saved to your history.',
                  'success',
                );
                return saved;
              } catch (err) {
                await refreshLocalState();
                const msg =
                  err instanceof Error ? err.message : 'Failed to submit assessment.';
                showNotice(msg, 'error');
                throw err;
              }
            }}
            onExit={(info) => {
              const exitingRunner = activeRunner;
              if (
                exitingRunner?.fromCustomBuilder &&
                !info?.completed &&
                info?.attemptRecord
              ) {
                setExitedCustomBuild({
                  title: exitingRunner.title,
                  historyTitle: exitingRunner.historyTitle ?? exitingRunner.title,
                  savedToHistory: info.savedToHistory,
                  attemptRecord: {
                    ...info.attemptRecord,
                    title: exitingRunner.historyTitle ?? info.attemptRecord.title,
                  },
                });
              }
              setActiveRunner(null);
              void refreshLocalState();
            }}
          />
        ) : activeTab === 'assessments' || activeTab === 'history' ? (
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center">
            <div className="w-full overflow-x-clip">
              <div
                className={cn(
                  'flex w-[200%] items-start transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                  activeTab === 'history' ? '-translate-x-1/2' : 'translate-x-0',
                )}
              >
                <div
                  aria-hidden={activeTab !== 'assessments'}
                  inert={activeTab !== 'assessments'}
                  className={cn(
                    'w-1/2 shrink-0',
                    activeTab !== 'assessments' && 'pointer-events-none',
                  )}
                >
                  <AssessmentsHubView {...assessmentsHubProps} />
                </div>
                <div
                  aria-hidden={activeTab !== 'history'}
                  inert={activeTab !== 'history'}
                  className={cn(
                    'w-1/2 shrink-0',
                    activeTab !== 'history' && 'pointer-events-none',
                  )}
                >
                  <AttemptHistoryView
                    attempts={attempts}
                    enrollments={enrollments}
                    isSignedIn={Boolean(githubSession)}
                    hideLoginBanner={true}
                    hasBottomBanner={hasBottomBanner}
                    githubAuthBusy={githubAuthBusy}
                    onOpenSignIn={() => setLocalOnlyOpen(true)}
                    onShareAttempts={async (attemptIds, courseIds) => {
                      if (!githubSession) return;
                      await shareAttemptsWithCourses(githubSession.accessToken, attemptIds, courseIds);
                      await refreshRemoteState(githubSession);
                      showNotice('Selected attempt(s) shared with educator course.', 'success');
                    }}
                    onUnshareAttempt={async (shareId) => {
                      if (!githubSession) return;
                      await revokeSharedAttempt(githubSession.accessToken, shareId);
                      await refreshRemoteState(githubSession);
                      showNotice('Attempt share revoked.', 'info');
                    }}
                    onRetakeAttempt={handleRetakeAttempt}
                    onReviewAttempt={(a) => void handleReviewAttempt(a)}
                    onResumeAttempt={(a) => void handleResumeAttempt(a)}
                    onDiscardAttempt={handleDiscardAttempt}
                    onArchiveAttempt={handleArchiveAttempt}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'stats' ? (
          <LearnerStatsView
            attempts={attempts}
            manifest={manifest}
            benchmarks={benchmarks}
            dailyGoalQuestions={dailyGoalQuestions}
            hasLinkedCourses={enrollments.length > 0}
            learnerUserInfo={
              githubSession
                ? { name: githubSession.name ?? null, username: githubSession.username }
                : null
            }
            isSignedIn={Boolean(githubSession)}
            hideLoginBanner={true}
            githubAuthBusy={githubAuthBusy}
            onOpenSignIn={() => setLocalOnlyOpen(true)}
            onPracticeWeakTopic={(disciplineCode, topicCode) => {
              void handlePracticeWeakTopic(disciplineCode, topicCode);
            }}
          />
        ) : activeTab === 'courses' ? (
          <div data-tour-id="learner-courses-root" className="contents">
            <MyCoursesView
              isSignedIn={Boolean(githubSession)}
              canJoinEducatorCourses={canAccessCourses}
              hasBottomBanner={hasBottomBanner}
              manifest={manifest}
              prebuilts={prebuilts}
              joinedPrebuiltCourseIds={joinedPrebuiltCourseIds}
              enrollments={enrollments}
              attempts={attempts}
              initialInviteCode={initialInviteCode}
              onGitHubLogin={() => startOAuthWithErrorHandling()}
              onJoinPrebuiltCourse={async (courseId) => {
                const updated = await joinPrebuiltCourse(courseId);
                setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
                showNotice('Course added to My Courses.', 'success');
              }}
              onLeavePrebuiltCourse={async (courseId) => {
                const updated = await leavePrebuiltCourse(courseId);
                setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
                showNotice('Removed course from My Courses.', 'info');
              }}
              onStartPrebuiltCourseNode={(course, node, options) => {
                if (!manifest) return;
                const quiz = buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, node);
                setActiveAdaptive({
                  quiz,
                  mode: options?.mode ?? 'tutor',
                  questionCount: options?.questionCount ?? node.targetQuestionCount,
                  endless: options?.endless ?? false,
                  autoStart: true,
                });
              }}
              onPreviewCourse={
                githubSession && isLearnerApiConfigured()
                  ? async (code) => {
                      const res = await previewCourseByInviteCode(githubSession.accessToken, code);
                      return res.course;
                    }
                  : undefined
              }
              onJoinCourse={async (input) => {
                if (!githubSession) return;
                await joinCourseByInviteCode(githubSession.accessToken, input);
                await refreshRemoteState(githubSession);
              }}
              onUpdateIdentity={async (enrollmentId, input) => {
                if (!githubSession) return;
                await updateEnrollmentIdentity(githubSession.accessToken, enrollmentId, input);
                await refreshRemoteState(githubSession);
                showNotice('Course roster details updated.', 'success');
              }}
              onUnlinkCourse={async (enrollmentId, revokeShares) => {
                if (!githubSession) return;
                await unlinkEnrollment(githubSession.accessToken, enrollmentId, revokeShares);
                await refreshRemoteState(githubSession);
                showNotice('Course unlinked.', 'info');
              }}
              onUnshareAttempt={async (shareId) => {
                if (!githubSession) return;
                await revokeSharedAttempt(githubSession.accessToken, shareId);
                await refreshRemoteState(githubSession);
                showNotice('Attempt share revoked.', 'info');
              }}
              onStartAssignment={(enr, asg) => void handleStartAssignment(enr, asg)}
              onResumeAttempt={(a) => void handleResumeAttempt(a)}
              onReviewAttempt={(a) => void handleReviewAttempt(a)}
              onDeleteAccount={
                githubSession && isLearnerApiConfigured()
                  ? async () => {
                      try {
                        const userDb = getActiveDb();
                        await userDb.learnerSyncQueue.clear();
                        await deleteLearnerAccount(githubSession.accessToken);
                        await signOutGitHub({ clearUserCache: true });
                        applyGithubSession(null);
                        setRemoteInstitutionalAllowed(false);
                        setEnrollments([]);
                        setSyncStatusLabel(null);
                        await refreshLocalState();
                        showNotice('Your cloud sync account and data have been deleted.', 'info');
                      } catch (err) {
                        showNotice(
                          err instanceof Error ? err.message : 'Could not delete cloud account.',
                          'error',
                        );
                      }
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <AssessmentsHubView {...assessmentsHubProps} />
        )}
      </main>

      {showLoginBanner && (
        <div
          data-testid="learner-login-banner"
          className="fixed bottom-[4.625rem] left-1/2 z-30 w-fit max-w-[calc(100vw-2rem)] -translate-x-1/2 print:hidden"
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2 text-xs text-amber-900 shadow-md backdrop-blur-md dark:border-amber-900 dark:bg-amber-950/90 dark:text-amber-200">
            <span>Not signed in — sign in to sync progress and track trends in Stats.</span>
            <LocalOnlyGitHubButton
              onClick={() => setLocalOnlyOpen(true)}
              githubAuthBusy={githubAuthBusy}
            />
          </div>
        </div>
      )}
      {showGuestImportBanner && (
        <LearnerGuestImportBanner
          guestImportCount={guestImportCount}
          onDismiss={() => setGuestImportCount(0)}
          onImport={async () => {
            if (!githubSession) return;
            const res = await importLocalLearnerAttemptsToAccount(githubSession.accessToken);
            setGuestImportCount(0);
            await refreshLocalState();
            showNotice(`Imported ${res.imported} local attempt(s).`, 'success');
          }}
        />
      )}
      <TelemetryConsentBanner
        githubSession={githubSession}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        onNotice={(msg) => showNotice(msg, 'info')}
      />

      <TelemetrySettingsModal
        open={telemetrySettingsOpen}
        onClose={() => setTelemetrySettingsOpen(false)}
        githubSession={githubSession}
        onNotice={(msg) => showNotice(msg, 'info')}
      />
    </div>
  );
}

export default LearnerApp;

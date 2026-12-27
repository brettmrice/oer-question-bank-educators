import React, { Suspense, lazy } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  AssessmentDeliveryLayout,
  AssessmentPreparingCard,
} from '@/components/AssessmentDeliveryShell';
import { Navbar } from '@/components/Navbar';
import { Card } from '@/components/ui/primitives';
import { getDataBaseUrl } from '@/config/dataSource';
import { getGitHubConfig } from '@/config/github';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { startGitHubOAuthFlow, type GitHubSession } from '@/lib/githubAuth';
import { createQuiz, makeUniqueQuizName, type BackupStatus } from '@/lib/quizStore';
import type { ManifestData } from '@/types/question';
import type {
  AdaptiveSessionState,
  PracticeSessionState,
  PreparingPracticeState,
} from './useEducatorPrebuiltAndDelivery';

const AdaptiveExamView = lazy(() =>
  import('@/components/AdaptiveExamView').then((m) => ({ default: m.AdaptiveExamView })),
);
const StudentPracticeView = lazy(() =>
  import('@/components/StudentPracticeView').then((m) => ({ default: m.StudentPracticeView })),
);
const FeedbackDrawer = lazy(() =>
  import('@/components/FeedbackDrawer').then((m) => ({ default: m.FeedbackDrawer })),
);
const CoursesLearnersView = lazy(() =>
  import('@/components/courses/CoursesLearnersView').then((m) => ({
    default: m.CoursesLearnersView,
  })),
);

interface EducatorManifestErrorViewProps {
  manifestError: string;
  quizCount: number;
  activeQuizQuestionCount: number;
  backupStatus: BackupStatus | null;
  githubSession: GitHubSession | null;
  githubAuthBusy: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setSyncBackupOpen: React.Dispatch<React.SetStateAction<boolean>>;
  refreshWorkspace: (preferredActiveId?: string | null) => Promise<void>;
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  feedbackDrawerOpen: boolean;
  setFeedbackDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  telemetrySettingsOpen: boolean;
  setTelemetrySettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  syncStatusLabel: string | null;
  handleGitHubLogout: (options?: { clearUserCache?: boolean }) => Promise<void>;
  handleClearLocalData: () => Promise<void>;
  handleGitHubSessionChange: (session: GitHubSession | null) => void;
  localOnlyModalOpen: boolean;
  setLocalOnlyModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showNotice: (msg: string) => void;
}

export function EducatorManifestErrorView({
  manifestError,
  quizCount,
  activeQuizQuestionCount,
  backupStatus,
  githubSession,
  githubAuthBusy,
  theme,
  toggleTheme,
  setSyncBackupOpen,
  refreshWorkspace,
  setActiveView,
  feedbackDrawerOpen,
  setFeedbackDrawerOpen,
  telemetrySettingsOpen,
  setTelemetrySettingsOpen,
  syncStatusLabel,
  handleGitHubLogout,
  handleClearLocalData,
  handleGitHubSessionChange,
  localOnlyModalOpen,
  setLocalOnlyModalOpen,
  showNotice,
}: EducatorManifestErrorViewProps): React.ReactElement {
  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex flex-col">
      <Navbar
        manifest={null}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={quizCount}
        activeQuizQuestionCount={activeQuizQuestionCount}
        backupStatus={backupStatus}
        githubSession={githubSession}
        githubAuthBusy={githubAuthBusy}
        githubUsername={githubSession?.username ?? null}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSelectView={() => {}}
        onOpenSemanticModal={() => {}}
        onOpenSyncBackup={() => setSyncBackupOpen(true)}
        onWorkspaceChanged={refreshWorkspace}
        onOpenCourses={() => setActiveView('courses')}
        onOpenFeedback={() => setFeedbackDrawerOpen(true)}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        settingsModalOpen={telemetrySettingsOpen}
        syncStatusLabel={syncStatusLabel}
        onGitHubLogin={(options) => {
          if (githubSession) {
            setFeedbackDrawerOpen(true);
            return;
          }
          if (getGitHubConfig().isOAuthConfigured) {
            void startGitHubOAuthFlow({
              ...options,
              onError: (msg) => {
                showNotice(msg);
                setFeedbackDrawerOpen(true);
              },
            });
          } else {
            setFeedbackDrawerOpen(true);
          }
        }}
        onGitHubLogout={(options) => {
          void handleGitHubLogout(options);
        }}
        onClearLocalData={handleClearLocalData}
        onNotice={showNotice}
        localOnlyOpen={localOnlyModalOpen}
        onLocalOnlyOpenChange={setLocalOnlyModalOpen}
      />
      <main className="mx-auto max-w-2xl px-4 py-16">
        <Card className="p-6 border-rose-200 bg-rose-50/60">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-2 text-sm text-rose-950">
              <h2 className="font-semibold">Unable to connect to Question Bank Data Source</h2>
              <p className="text-rose-800">{manifestError}</p>
              <p className="text-xs text-rose-800">
                Data Base URL: <code className="font-mono">{getDataBaseUrl()}</code>
              </p>
              <p className="text-xs text-rose-800">
                For local testing, run{' '}
                <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono">
                  python local.py --skip-etl
                </code>{' '}
                to serve <code className="font-mono">./local_data</code> with HTTP 206 Range + CORS.
              </p>
            </div>
          </div>
        </Card>
      </main>
      <Suspense fallback={null}>
        <FeedbackDrawer
          open={feedbackDrawerOpen}
          onClose={() => setFeedbackDrawerOpen(false)}
          githubSession={githubSession}
          onSessionChange={handleGitHubSessionChange}
          onNotice={showNotice}
        />
      </Suspense>
    </div>
  );
}

interface EducatorDeliveryViewProps {
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  manifest: ManifestData | null;
  githubSession: GitHubSession | null;
  setGithubSession: React.Dispatch<React.SetStateAction<GitHubSession | null>>;
  githubAuthBusy: boolean;
  setLocalOnlyModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  adaptiveSession: AdaptiveSessionState | null;
  setAdaptiveSession: React.Dispatch<React.SetStateAction<AdaptiveSessionState | null>>;
  preparingPractice: PreparingPracticeState | null;
  setPreparingPractice: React.Dispatch<React.SetStateAction<PreparingPracticeState | null>>;
  practiceSession: PracticeSessionState | null;
  setPracticeSession: React.Dispatch<React.SetStateAction<PracticeSessionState | null>>;
  quizzesRef: React.MutableRefObject<QuizWorkspaceRecord[]>;
  refreshQuizzesOnly: (preferredActiveId?: string | null) => Promise<void>;
  showNotice: (msg: string) => void;
}

export function EducatorDeliveryView({
  activeView,
  setActiveView,
  manifest,
  githubSession,
  setGithubSession,
  githubAuthBusy,
  setLocalOnlyModalOpen,
  adaptiveSession,
  setAdaptiveSession,
  preparingPractice,
  setPreparingPractice,
  practiceSession,
  setPracticeSession,
  quizzesRef,
  refreshQuizzesOnly,
  showNotice,
}: EducatorDeliveryViewProps): React.ReactElement | null {
  if (activeView === 'courses') {
    return (
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
            Loading Courses &amp; Learners…
          </div>
        }
      >
        <div data-tour-id="educator-courses-root" className="contents">
          <CoursesLearnersView
            githubToken={githubSession?.accessToken ?? null}
            githubSession={githubSession}
            onSessionChange={setGithubSession}
            githubAuthBusy={githubAuthBusy}
            onOpenSignIn={() => setLocalOnlyModalOpen(true)}
            manifest={manifest}
            onStartAdaptivePreview={(quiz, options) => {
              setAdaptiveSession({
                catalogItem: quiz,
                initialMode: options.mode,
                initialQuestionCount: options.questionCount,
                autoStart: options.autoStart,
                isEducatorPreview: true,
                returnView: 'courses',
              });
              setActiveView('adaptive');
            }}
            onExit={() => setActiveView('explore')}
            onNotice={showNotice}
          />
        </div>
      </Suspense>
    );
  }

  if (activeView === 'adaptive' && adaptiveSession && manifest) {
    return (
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
            Loading adaptive exam…
          </div>
        }
      >
        <AdaptiveExamView
          key={adaptiveSession.catalogItem.id}
          manifest={manifest}
          catalogItem={adaptiveSession.catalogItem}
          initialPresetId={adaptiveSession.presetId}
          initialMode={adaptiveSession.initialMode}
          initialQuestionCount={adaptiveSession.initialQuestionCount}
          autoStart={adaptiveSession.autoStart}
          isEducatorPreview={adaptiveSession.isEducatorPreview ?? true}
          isAuthenticated={Boolean(githubSession)}
          githubAuthBusy={githubAuthBusy}
          onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
          onExit={() => {
            const nextView = adaptiveSession.returnView ?? 'explore';
            setAdaptiveSession(null);
            setActiveView(nextView);
          }}
          onCreateRemediationQuiz={async (missedIds, suggestedTitle) => {
            const examLabel = adaptiveSession.catalogItem.adaptiveConfig?.shortLabel ?? 'ASCP MLS';
            const examTag = examLabel.replace(/\s+/g, '-');
            const uniqueName = makeUniqueQuizName(
              suggestedTitle,
              quizzesRef.current.map((q) => q.name),
            );
            const created = await createQuiz(
              uniqueName,
              `Remediation quiz generated from missed questions in the ${examLabel} Adaptive CAT simulation.`,
              {
                questionIds: missedIds,
                tags: [examTag, 'remediation'],
                activate: true,
              },
            );
            await refreshQuizzesOnly(created.id);
            showNotice(
              `Created "${created.name}" (${missedIds.length} missed questions) in My Quizzes.`,
            );
          }}
          onNotice={showNotice}
        />
      </Suspense>
    );
  }

  if (preparingPractice) {
    return (
      <AssessmentDeliveryLayout>
        <AssessmentPreparingCard
          action="preparing"
          title={preparingPractice.title}
          progress={preparingPractice.progress}
          error={preparingPractice.error}
          onBack={() => {
            const target = preparingPractice.returnView ?? 'explore';
            setPreparingPractice(null);
            setActiveView(target);
          }}
          onRetry={preparingPractice.retry}
        />
      </AssessmentDeliveryLayout>
    );
  }

  if (activeView === 'practice' && practiceSession) {
    return (
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
            Loading practice session…
          </div>
        }
      >
        <StudentPracticeView
          title={practiceSession.title}
          subtitle={practiceSession.subtitle}
          questions={practiceSession.questions}
          structure={practiceSession.structure}
          customPoints={practiceSession.customPoints}
          isEducatorPreview={practiceSession.isEducatorPreview}
          onExit={() => {
            const nextView = practiceSession.returnView ?? 'explore';
            setPracticeSession(null);
            setActiveView(nextView);
          }}
        />
      </Suspense>
    );
  }

  return null;
}

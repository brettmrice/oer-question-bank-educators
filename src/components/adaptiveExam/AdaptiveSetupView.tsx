import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronsRight,
  Loader2,
  PauseCircle,
  Play,
  Trash2,
} from 'lucide-react';
import { AdaptiveHistoryStatsCard } from '@/components/AdaptiveHistoryStatsCard';
import {
  formatClock,
  type HistorySubView,
  type SetupPane,
} from '@/components/adaptiveExam/adaptiveExamHelpers';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { ReturnChevronsIcon, ReturnFinishLine } from '@/components/ReturnChevronsIcon';
import { StatsBarsIcon } from '@/components/StatsBarsIcon';
import { Badge, Button, Card, Separator } from '@/components/ui/primitives';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import { cn } from '@/lib/utils';
import type {
  AdaptiveMode,
  AdaptivePresetId,
  AdaptiveQuizConfig,
  ManifestData,
  PreBuiltQuizSummary,
} from '@/types/question';

export interface AdaptiveSetupViewProps {
  manifest: ManifestData;
  catalogItem: PreBuiltQuizSummary;
  adaptiveConfig: AdaptiveQuizConfig;
  includedCategoriesText: string;
  selectedPresetId: AdaptivePresetId;
  onSelectPresetId: (id: AdaptivePresetId) => void;
  selectedMode: AdaptiveMode;
  onSelectMode: (mode: AdaptiveMode) => void;
  setupPane: SetupPane;
  setupPaneTransition: {
    from: SetupPane;
    to: SetupPane;
    slid: boolean;
  } | null;
  onSetupPaneChange: (nextPane: SetupPane) => void;
  historySubView: HistorySubView;
  historySubViewTransition: {
    from: HistorySubView;
    to: HistorySubView;
    slid: boolean;
  } | null;
  onHistorySubViewChange: (nextView: HistorySubView) => void;
  inProgressAttempts: AdaptiveAttemptRecord[];
  completedAttempts: AdaptiveAttemptRecord[];
  historyLoading: boolean;
  poolLoading: boolean;
  questionLoading: boolean;
  loadProgress: number | null;
  poolError: string | null;
  isAuthenticated: boolean;
  githubAuthBusy: boolean;
  onOpenLocalOnlyModal?: () => void;
  exitLabel: string;
  beginLabel: string;
  onExit: () => void;
  onStartNewExam: () => void;
  onResumeAttempt: (saved: AdaptiveAttemptRecord) => void;
  onDiscardInProgress: (attemptId: string) => void;
  onViewPastReport: (saved: AdaptiveAttemptRecord) => void;
  onDeletePastAttempt: (attemptId: string) => void;
}

export function AdaptiveSetupView({
  manifest,
  catalogItem,
  adaptiveConfig,
  includedCategoriesText,
  selectedPresetId,
  onSelectPresetId,
  selectedMode,
  onSelectMode,
  setupPane,
  setupPaneTransition,
  onSetupPaneChange,
  historySubView,
  historySubViewTransition,
  onHistorySubViewChange,
  inProgressAttempts,
  completedAttempts,
  historyLoading,
  poolLoading,
  questionLoading,
  loadProgress,
  poolError,
  isAuthenticated,
  githubAuthBusy,
  onOpenLocalOnlyModal,
  exitLabel,
  beginLabel,
  onExit,
  onStartNewExam,
  onResumeAttempt,
  onDiscardInProgress,
  onViewPastReport,
  onDeletePastAttempt,
}: AdaptiveSetupViewProps): React.ReactElement {
  const [exitHovered, setExitHovered] = useState(false);
  const [exitRacing, setExitRacing] = useState(false);
  const [historyReturnHovered, setHistoryReturnHovered] = useState(false);
  const [historyReturnRacing, setHistoryReturnRacing] = useState(false);
  const [historyStatsHovered, setHistoryStatsHovered] = useState(false);

  const selectedPreset =
    adaptiveConfig.presets.find((p) => p.id === selectedPresetId) ??
    adaptiveConfig.presets[0];

  const setupExitButton = (
    <button
      type="button"
      onMouseEnter={() => setExitHovered(true)}
      onMouseLeave={() => setExitHovered(false)}
      onClick={onExit}
      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-[200px] return-card"
    >
      <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
        <ReturnChevronsIcon
          hovered={exitHovered}
          active={true}
          onRacingChange={setExitRacing}
          className="h-4 w-4 shrink-0"
        />
      </span>
      <span className="relative inline-flex items-center">
        {exitLabel}
        <ReturnFinishLine visible={exitRacing} />
      </span>
    </button>
  );

  const beginAssessmentButton = (
    <button
      type="button"
      disabled={poolLoading || questionLoading}
      onClick={onStartNewExam}
      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)] sm:w-[200px]"
    >
      {beginLabel}
      {poolLoading || questionLoading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Play className="h-4 w-4" />
      )}
    </button>
  );

  const totalHistoryCount = inProgressAttempts.length + completedAttempts.length;
  const historyStatParts: string[] = [];
  if (inProgressAttempts.length > 0) {
    historyStatParts.push(`${inProgressAttempts.length} in progress`);
  }
  if (completedAttempts.length > 0) {
    historyStatParts.push(`${completedAttempts.length} completed`);
  }
  const historyStatsText = historyLoading
    ? 'Loading...'
    : historyStatParts.length === 0
      ? 'No attempts yet'
      : historyStatParts.join(' • ');

  const progressAndErrorBlock = (
    <>
      {loadProgress !== null && (
        <div className="space-y-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
            <span className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              Loading all questions...
            </span>
            <span className="font-mono tabular-nums">{loadProgress}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Loading all questions"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={loadProgress}
            className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-200"
              style={{ width: `${loadProgress}%` }}
            />
          </div>
        </div>
      )}

      {poolError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {poolError}
        </div>
      )}
    </>
  );

  const showSignInBar =
    !isAuthenticated && setupPane === 'config' && (historyLoading || totalHistoryCount === 0);

  const isSetupPaneTransitioning = setupPaneTransition !== null;
  const showSetupConfigPane = setupPane === 'config' || isSetupPaneTransitioning;
  const showSetupHistoryPane = setupPane === 'history' || isSetupPaneTransitioning;
  const setupPaneTrack: SetupPane = setupPaneTransition
    ? setupPaneTransition.slid
      ? setupPaneTransition.to
      : setupPaneTransition.from
    : setupPane;

  const historyStatsDiv = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-[var(--text-primary)]">History</span>
      <span aria-hidden="true" className="text-[var(--border-color)]">|</span>
      <span className="text-xs text-[var(--text-secondary)]">{historyStatsText}</span>
    </div>
  );

  const isHistorySubViewTransitioning = historySubViewTransition !== null;
  const showHistoryListCard = historySubView === 'list' || isHistorySubViewTransitioning;
  const showHistoryStatsCard = historySubView === 'stats' || isHistorySubViewTransitioning;
  const historyTrack: HistorySubView = historySubViewTransition
    ? historySubViewTransition.slid
      ? historySubViewTransition.to
      : historySubViewTransition.from
    : historySubView;
  const hasCompletedAttempts = completedAttempts.length > 0;

  const historyReturnButton = (
    <button
      type="button"
      onMouseEnter={() => setHistoryReturnHovered(true)}
      onMouseLeave={() => setHistoryReturnHovered(false)}
      onClick={() => {
        if (historySubView === 'stats' || historySubViewTransition?.to === 'stats') {
          onHistorySubViewChange('list');
        } else {
          onSetupPaneChange('config');
        }
      }}
      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:w-[200px] return-card"
    >
      <span className="inline-flex items-center justify-center shrink-0 return-chevron-hover">
        <ReturnChevronsIcon
          hovered={historyReturnHovered}
          active={setupPane === 'history'}
          onRacingChange={setHistoryReturnRacing}
          className="h-4 w-4 shrink-0"
        />
      </span>
      <span className="relative inline-flex items-center">
        Return
        <ReturnFinishLine visible={historyReturnRacing} />
      </span>
    </button>
  );

  const historyStatsButton = (
    <button
      type="button"
      disabled={!hasCompletedAttempts}
      title={
        hasCompletedAttempts
          ? 'View progress stats from completed attempts'
          : 'Complete at least one attempt to view progress stats'
      }
      onMouseEnter={() => {
        if (hasCompletedAttempts) setHistoryStatsHovered(true);
      }}
      onMouseLeave={() => setHistoryStatsHovered(false)}
      onClick={() => {
        setHistoryStatsHovered(false);
        onHistorySubViewChange('stats');
      }}
      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] disabled:hover:border-[var(--border-color)] sm:w-[200px]"
    >
      <span>Stats</span>
      <StatsBarsIcon
        hovered={historyStatsHovered}
        disabled={!hasCompletedAttempts}
        className="h-4 w-4 shrink-0"
      />
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col -mx-1 overflow-x-hidden">
          <div
            data-setup-track={setupPaneTrack}
            className={cn(
              'flex h-full min-h-0 flex-1 items-stretch',
              setupPaneTransition?.slid
                ? 'transition-transform duration-300 ease-in-out'
                : 'transition-none',
              isSetupPaneTransitioning ? 'w-[200%]' : 'w-full',
              isSetupPaneTransitioning && setupPaneTrack === 'history'
                ? '-translate-x-1/2'
                : 'translate-x-0',
            )}
          >
            {showSetupConfigPane && (
              <div
                inert={setupPane !== 'config'}
                className={cn(
                  'flex h-full min-h-0 flex-col gap-4 px-1',
                  isSetupPaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                  setupPane !== 'config' && 'pointer-events-none',
                )}
              >
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="flex w-full flex-col gap-4">
                    <Card className="px-5 py-4 space-y-1">
                      <h2 className="text-xl font-bold text-[var(--text-primary)]">
                        {catalogItem.title}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Live pool: {adaptiveConfig.poolQuestionCount.toLocaleString()} questions
                        across {includedCategoriesText}
                      </p>
                    </Card>

                    {/* Preset & Mode Selection */}
                    <Card className="p-5 sm:p-6 space-y-4">
                      <div className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Exam Length &amp; Timing Preset
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-3">
                          {adaptiveConfig.presets.map((preset) => {
                            const active = selectedPresetId === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => onSelectPresetId(preset.id)}
                                className={cn(
                                  'flex min-h-[76px] items-center justify-center rounded-xl border p-4 text-center text-base font-bold shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                                  active
                                    ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                    : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                                )}
                              >
                                <span>
                                  {preset.questionCount} Qs | {preset.timeLimitMinutes} min
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <Separator />

                      <div className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Delivery Mode
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => onSelectMode('exam')}
                            className={cn(
                              'rounded-xl border p-3.5 text-left shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                              selectedMode === 'exam'
                                ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                            )}
                          >
                            <div
                              className={cn(
                                'text-sm font-bold',
                                selectedMode === 'exam'
                                  ? 'text-[var(--cream-text)]'
                                  : 'text-[var(--text-primary)]',
                              )}
                            >
                              Exam Simulation
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-secondary)]">
                              Timed countdown ({selectedPreset.timeLimitMinutes} min), no hints or
                              immediate feedback, flag &amp; revisit to change answers before final
                              submission.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => onSelectMode('tutor')}
                            className={cn(
                              'rounded-xl border p-3.5 text-left shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                              selectedMode === 'tutor'
                                ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)] hover:bg-[var(--cream-surface-hover)]'
                                : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)]',
                            )}
                          >
                            <div
                              className={cn(
                                'text-sm font-bold',
                                selectedMode === 'tutor'
                                  ? 'text-[var(--cream-text)]'
                                  : 'text-[var(--text-primary)]',
                              )}
                            >
                              Tutor Mode
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-secondary)]">
                              Untimed study mode with optional hints and immediate per-option
                              rationales after checking each adaptive question (answer locks once
                              revealed).
                            </p>
                          </button>
                        </div>
                      </div>

                      {progressAndErrorBlock}
                    </Card>

                    <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                      {setupExitButton}
                      {beginAssessmentButton}
                    </div>
                  </div>
                </div>

                {/* Pinned Bottom History Bar (slides out with the Config pane) */}
                <div className="shrink-0">
                  <Card className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    {showSignInBar ? (
                      <>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-[var(--text-primary)]">
                            History
                          </span>
                          <span aria-hidden="true" className="text-[var(--border-color)]">
                            |
                          </span>
                          <span className="text-xs text-[var(--text-secondary)]">
                            Sign in to view attempt history for this assessment
                          </span>
                        </div>
                        <LocalOnlyGitHubButton
                          onClick={onOpenLocalOnlyModal}
                          githubAuthBusy={githubAuthBusy}
                        />
                      </>
                    ) : (
                      <>
                        {historyStatsDiv}
                        {!historyLoading && totalHistoryCount > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onSetupPaneChange('history')}
                          >
                            View
                            <ChevronsRight className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </>
                    )}
                  </Card>
                </div>
              </div>
            )}

            {showSetupHistoryPane && (
              <div
                inert={setupPane !== 'history'}
                className={cn(
                  'flex h-full min-h-0 flex-col gap-4 px-1',
                  isSetupPaneTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                  setupPane !== 'history' && 'pointer-events-none',
                )}
              >
                {/* Pinned Top History Title Card */}
                <Card className="shrink-0 px-5 py-4 space-y-1">
                  <h2 className="text-xl font-bold text-[var(--text-primary)]">
                    {catalogItem.title}
                  </h2>
                  {historyStatsDiv}
                </Card>

                {/* Middle sliding track swapping the History Card and Stats Card */}
                <div className="flex min-h-0 flex-1 flex-col -mx-1 overflow-x-hidden">
                  <div
                    data-history-track={historyTrack}
                    className={cn(
                      'flex h-full min-h-0 flex-1 items-stretch',
                      historySubViewTransition?.slid
                        ? 'transition-transform duration-300 ease-in-out'
                        : 'transition-none',
                      isHistorySubViewTransitioning ? 'w-[200%]' : 'w-full',
                      isHistorySubViewTransitioning && historyTrack === 'stats'
                        ? '-translate-x-1/2'
                        : 'translate-x-0',
                    )}
                  >
                    {showHistoryListCard && (
                      <div
                        inert={historySubView !== 'list'}
                        className={cn(
                          'flex h-full min-h-0 flex-col px-1',
                          isHistorySubViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                          historySubView !== 'list' && 'pointer-events-none',
                        )}
                      >
                        <Card className="flex min-h-0 flex-1 flex-col gap-4 p-5 sm:p-6">
                          {!isAuthenticated && (
                            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/70 px-4 py-3">
                              <p className="text-xs text-[var(--text-secondary)]">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  Local Only History
                                </span>
                                {' — '}Viewing local attempts only. Sign in with GitHub to view all
                                attempts.
                              </p>
                              <LocalOnlyGitHubButton
                                onClick={onOpenLocalOnlyModal}
                                githubAuthBusy={githubAuthBusy}
                              />
                            </div>
                          )}
                          {progressAndErrorBlock}

                          <div className="min-h-0 flex-1 overflow-y-auto pr-1 space-y-5">
                            <section className="space-y-2.5">
                              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                In Progress ({inProgressAttempts.length})
                              </h3>
                              {inProgressAttempts.length > 0 ? (
                                <div className="space-y-2.5">
                                  {inProgressAttempts.map((inProg) => (
                                    <div
                                      key={inProg.id}
                                      className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 flex flex-wrap items-center justify-between gap-3"
                                    >
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                                          <PauseCircle className="h-4 w-4 text-amber-600" />
                                          Saved In-Progress Attempt
                                        </div>
                                        <p className="text-xs text-[var(--text-secondary)]">
                                          {inProg.mode === 'exam' ? 'Exam Simulation' : 'Tutor Mode'} •{' '}
                                          {inProg.items.filter((i) => i.selectedOption !== null).length} /{' '}
                                          {inProg.totalQuestions} answered
                                          {inProg.remainingSeconds !== null
                                            ? ` • ${formatClock(inProg.remainingSeconds)} remaining`
                                            : ''}{' '}
                                          • {new Date(inProg.updatedAt).toLocaleString()}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          onClick={() => onDiscardInProgress(inProg.id)}
                                        >
                                          Discard
                                        </Button>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          disabled={poolLoading || questionLoading}
                                          className="hover:bg-indigo-600 hover:text-white hover:border-indigo-600 dark:hover:bg-indigo-500 dark:hover:text-white dark:hover:border-indigo-500"
                                          onClick={() => onResumeAttempt(inProg)}
                                        >
                                          <Play className="h-3.5 w-3.5" />
                                          Resume Attempt
                                        </Button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-[var(--text-secondary)]">
                                  No in-progress attempts.
                                </p>
                              )}
                            </section>

                            <Separator />

                            <section className="space-y-2.5">
                              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                Completed ({completedAttempts.length})
                              </h3>
                              {completedAttempts.length > 0 ? (
                                <div className="space-y-2.5">
                                  {completedAttempts.map((past) => {
                                    const correctCnt = past.items.filter(
                                      (i) => i.isCorrect === true,
                                    ).length;
                                    return (
                                      <div
                                        key={past.id}
                                        className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 flex flex-wrap items-center justify-between gap-3"
                                      >
                                        <div className="space-y-0.5">
                                          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                                            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                            <span>
                                              Score: {past.finalScore ?? '—'} (95% CI:{' '}
                                              {past.finalCiLow ?? '—'}–{past.finalCiHigh ?? '—'})
                                            </span>
                                            <Badge variant="outline" className="text-[10px] font-medium">
                                              {past.mode === 'exam' ? 'Exam Sim' : 'Tutor'} •{' '}
                                              {past.totalQuestions} Qs
                                            </Badge>
                                          </div>
                                          <p className="text-xs text-[var(--text-secondary)]">
                                            {new Date(past.completedAt ?? past.updatedAt).toLocaleString()}{' '}
                                            • {correctCnt}/{past.items.length} correct
                                          </p>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={questionLoading}
                                            onClick={() => onViewPastReport(past)}
                                          >
                                            <Award className="h-3.5 w-3.5" />
                                            View Report
                                          </Button>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Delete past attempt"
                                            onClick={() => onDeletePastAttempt(past.id)}
                                          >
                                            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                          </Button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-xs text-[var(--text-secondary)]">
                                  No completed attempts.
                                </p>
                              )}
                            </section>
                          </div>
                        </Card>
                      </div>
                    )}

                    {showHistoryStatsCard && (
                      <div
                        inert={historySubView !== 'stats'}
                        className={cn(
                          'flex h-full min-h-0 flex-col px-1',
                          isHistorySubViewTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                          historySubView !== 'stats' && 'pointer-events-none',
                        )}
                      >
                        <AdaptiveHistoryStatsCard
                          completedAttempts={completedAttempts}
                          manifest={manifest}
                          adaptiveConfig={adaptiveConfig}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom action row pinned below the sliding middle cards */}
                <div className="shrink-0 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                  {historyReturnButton}
                  {historySubView === 'list' && historyStatsButton}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

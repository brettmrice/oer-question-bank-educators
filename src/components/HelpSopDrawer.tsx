import React from 'react';
import {
  BarChart3,
  BookOpen,
  ExternalLink,
  FlaskConical,
  GraduationCap,
  HelpCircle,
  MessageCircle,
  UserPlus,
  X,
} from 'lucide-react';
import { Badge, ModalDialog } from '@/components/ui/primitives';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { getEducatorAppBaseUrl, getLearnerAppBaseUrl, getStatsAppBaseUrl } from '@/config/appMode';
import { getGitHubConfig } from '@/config/github';
import { cn } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

const CC0_LICENSE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

const GITHUB_REPO_LINKS = [
  { label: 'Learners', href: 'https://github.com/brettmrice/oer-question-bank-learners' },
  { label: 'Educators', href: 'https://github.com/brettmrice/oer-question-bank-educators' },
  { label: 'Impact', href: 'https://github.com/brettmrice/oer-impact-pages' },
] as const;

export interface HelpSopDrawerProps {
  open: boolean;
  onClose: () => void;
  appMode: 'educator' | 'learner';
  manifest: ManifestData | null;
  tutorialEnabled: boolean;
  onToggleTutorial: (next: boolean) => void;
  onOpenSettings?: () => void;
  onOpenFeedback?: () => void;
  onOpenContributorSignIn?: () => void;
  isContributorSignedIn?: boolean;
}

export function HelpSopDrawer({
  open,
  onClose,
  appMode,
  manifest,
  tutorialEnabled,
  onToggleTutorial,
  onOpenSettings,
  onOpenFeedback,
  onOpenContributorSignIn,
  isContributorSignedIn = false,
}: HelpSopDrawerProps): React.ReactElement | null {
  const githubIssuesUrl = `https://github.com/${getGitHubConfig().repo}/issues`;
  const educatorUrl = getEducatorAppBaseUrl();
  const learnerUrl = getLearnerAppBaseUrl();
  const statsUrl = getStatsAppBaseUrl();

  if (!open) return null;

  const isEducator = appMode === 'educator';

  const handleToggleSwitch = () => {
    const next = !tutorialEnabled;
    onToggleTutorial(next);
    if (next) {
      onClose();
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="About OER Question Bank"
      lockBodyScroll
      panelClassName="max-w-lg"
    >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-bold text-[var(--text-primary)]">
                About OER Question Bank
              </h2>
              <a
                href={CC0_LICENSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="View official CC0 1.0 Universal Public Domain Dedication"
                aria-label={`${manifest?.license ?? 'CC0-1.0'} license details (opens in new tab)`}
                className="inline-flex rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Badge
                  variant="outline"
                  className="gap-1 border-[var(--cream-border)] bg-[var(--cream-icon-surface)] font-mono text-[11px] text-[var(--cream-text)] transition-colors hover:bg-[var(--cream-icon-surface-hover)]"
                >
                  <span>{manifest?.license ?? 'CC0-1.0'}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-80" aria-hidden="true" />
                </Badge>
              </a>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs text-[var(--text-secondary)] sm:text-sm">
          <p className="leading-relaxed text-[var(--text-primary)]">
            An Open Educational Resource (OER) question bank for laboratory science educators and
            students, aligned with laboratory science certification content guidelines
          </p>

          {manifest && (
            <p className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
              Currently loaded:{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {manifest.totalQuestions.toLocaleString()}
              </strong>{' '}
              questions across{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {manifest.shards.length}
              </strong>{' '}
              topics
            </p>
          )}

          {/* Tutorial Mode Toggle Card */}
          <button
            type="button"
            role="switch"
            aria-checked={tutorialEnabled}
            aria-label="Tutorial Mode"
            onClick={handleToggleSwitch}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--cream-border)] bg-[var(--cream-surface-soft)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--cream-surface)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
          >
            <span className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="block min-w-0 space-y-0.5">
                <span className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
                  Interactive Tutorial Overlay
                </span>
                <span className="block text-[11px] leading-snug text-[var(--text-secondary)]">
                  Show <span className="font-semibold text-[var(--text-primary)]">?</span> help
                  icons over controls on screen. Hover or click any icon for guidance while using
                  the app
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors',
                tutorialEnabled
                  ? 'border-indigo-600 bg-indigo-600'
                  : 'border-slate-300 bg-slate-200 dark:border-slate-600 dark:bg-slate-700',
              )}
            >
              <span
                className={cn(
                  'inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform',
                  tutorialEnabled ? 'translate-x-5.5' : 'translate-x-1',
                )}
              />
            </span>
          </button>

          {/* Help Improve This App */}
          <div className="space-y-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-primary)]">
              Help Improve This App
            </p>
            <ul className="space-y-2 text-xs leading-snug">
              <li className="flex items-start gap-2">
                <FlaskConical
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">Usage Telemetry:</strong> Opt into
                  the anonymous usage study via the header Settings toggle to help us improve
                  questions and workflows
                  {onOpenSettings && (
                    <>
                      {' '}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSettings();
                        }}
                        className="font-semibold text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
                      >
                        Open Settings
                      </button>
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <MessageCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                {isEducator ? (
                  <span>
                    <strong className="text-[var(--text-primary)]">Feedback Everywhere:</strong>{' '}
                    Report bugs, feature ideas, taxonomy issues, and pre-built quizzes via Feedback
                    &amp; My Activity, flag errata on any card, or submit question variants &amp;
                    discussions
                    {onOpenFeedback && (
                      <>
                        {' '}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenFeedback();
                          }}
                          className="font-semibold text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
                        >
                          Open Feedback
                        </button>
                      </>
                    )}
                  </span>
                ) : (
                  <span>
                    <strong className="text-[var(--text-primary)]">Feedback Everywhere:</strong>{' '}
                    Contribute anonymous global benchmarks in Settings and share bug reports,
                    question issues, or ideas on{' '}
                    <a
                      href={githubIssuesUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                    >
                      GitHub Issues
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  </span>
                )}
              </li>
              {isEducator && (
                <li className="flex items-start gap-2">
                  <UserPlus
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="text-[var(--text-primary)]">
                      Sign In as a Contributor:
                    </strong>{' '}
                    Connect GitHub with contributor access to submit errata, variants, feedback, and
                    community pre-built quizzes directly
                    {!isContributorSignedIn && onOpenContributorSignIn && (
                      <>
                        {' '}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenContributorSignIn();
                          }}
                          className="font-semibold text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
                        >
                          Sign in / Upgrade
                        </button>
                      </>
                    )}
                  </span>
                </li>
              )}
            </ul>
          </div>

          {/* Side-by-side Educator & Learner Mini Cards + Centered Impact Card */}
          <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {isEducator ? (
              <div
                aria-current="page"
                className="flex flex-col gap-1 rounded-xl border border-[var(--cream-border)] bg-[var(--cream-surface)] p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cream-text)]">
                    <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Educator
                  </span>
                  <Badge
                    variant="outline"
                    className="border-[var(--cream-border)] bg-[var(--bg-surface)] px-1.5 py-0 text-[10px] font-semibold text-[var(--cream-text)]"
                  >
                    Current
                  </Badge>
                </div>
                <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                  Build quizzes, remix &amp; export
                </p>
              </div>
            ) : (
              <a
                href={educatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--cream-border)] hover:bg-[var(--cream-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <BookOpen
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                      aria-hidden="true"
                    />
                    Educator
                  </span>
                  <ExternalLink
                    className="h-3 w-3 shrink-0 text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                  Build quizzes, remix &amp; export
                </p>
              </a>
            )}

            {!isEducator ? (
              <div
                aria-current="page"
                className="flex flex-col gap-1 rounded-xl border border-[var(--cream-border)] bg-[var(--cream-surface)] p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cream-text)]">
                    <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Learner
                  </span>
                  <Badge
                    variant="outline"
                    className="border-[var(--cream-border)] bg-[var(--bg-surface)] px-1.5 py-0 text-[10px] font-semibold text-[var(--cream-text)]"
                  >
                    Current
                  </Badge>
                </div>
                <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                  Practice exams, stats &amp; mastery
                </p>
              </div>
            ) : (
              <a
                href={learnerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--cream-border)] hover:bg-[var(--cream-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <GraduationCap
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                      aria-hidden="true"
                    />
                    Learner
                  </span>
                  <ExternalLink
                    className="h-3 w-3 shrink-0 text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                  Practice exams, stats &amp; mastery
                </p>
              </a>
            )}
          </div>

          <div className="flex justify-center">
            <a
              href={statsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex w-[calc(50%-0.3125rem)] flex-col gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--cream-border)] hover:bg-[var(--cream-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <BarChart3
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                  Impact
                </span>
                <ExternalLink
                  className="h-3 w-3 shrink-0 text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
                  aria-hidden="true"
                />
              </div>
              <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                Live activity, reach &amp; usage
              </p>
            </a>
          </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-center border-t border-[var(--border-color)] px-5 py-3.5">
          <nav
            aria-label="GitHub repositories"
            className="grid w-full max-w-[420px] grid-cols-1 gap-2 min-[361px]:grid-cols-3"
          >
            {GITHUB_REPO_LINKS.map((repo) => (
              <a
                key={repo.label}
                href={repo.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--cream-border)] hover:bg-[var(--cream-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <GitHubIcon className="h-[13px] w-[13px]" />
                <span>{repo.label}</span>
                <ExternalLink
                  className="h-3 w-3 shrink-0 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
              </a>
            ))}
          </nav>
        </div>
    </ModalDialog>
  );
}

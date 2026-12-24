import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ClipboardList,
  Cloud,
  ExternalLink,
  FlaskConical,
  GraduationCap,
  HelpCircle,
  LogOut,
  MessageCircle,
  Moon,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  CoursesTabSwitcher,
  type CoursesTabOption,
} from '@/components/courses/CoursesTabSwitcher';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { LocalOnlyModal } from '@/components/LocalOnlyModal';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Badge, Button, Separator } from '@/components/ui/primitives';
import { getGitHubConfig } from '@/config/github';
import { readTelemetryPrefs, subscribeTelemetryPrefs } from '@/lib/telemetryStore';
import {
  hasFullEducatorScopes,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import type { BackupStatus } from '@/lib/quizStore';
import type { ManifestData } from '@/types/question';

const EDUCATOR_VIEW_OPTIONS: ReadonlyArray<CoursesTabOption<'explore' | 'courses'>> = [
  { id: 'explore', label: 'Explore' },
  { id: 'courses', label: 'Courses' },
];

export interface NavbarProps {
  manifest: ManifestData | null;
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  activeSemanticShardCount: number;
  quizCount: number;
  activeQuizQuestionCount: number;
  backupStatus: BackupStatus | null;
  githubSession?: GitHubSession | null;
  githubAuthBusy?: boolean;
  githubUsername?: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onSelectView: (view: 'explore') => void;
  onOpenSemanticModal: () => void;
  onOpenSyncBackup: () => void;
  onOpenCourses?: () => void;
  onOpenFeedback: () => void;
  onOpenSettings?: () => void;
  settingsModalOpen?: boolean;
  onGitHubLogin?: (options?: { sharedDevice?: boolean }) => void;
  onGitHubLogout?: (options?: { clearUserCache?: boolean }) => void;
  onClearLocalData?: () => Promise<void> | void;
  onWorkspaceChanged?: () => Promise<void> | void;
  onOpenMobileQuizBuilder?: () => void;
  onNotice?: (message: string) => void;
  localOnlyOpen?: boolean;
  onLocalOnlyOpenChange?: (open: boolean) => void;
}

export function Navbar({
  manifest,
  activeView,
  backupStatus,
  githubSession = null,
  githubAuthBusy = false,
  githubUsername = null,
  theme = 'light',
  onToggleTheme,
  onSelectView,
  onOpenSyncBackup,
  onOpenCourses,
  onOpenFeedback,
  onOpenSettings,
  settingsModalOpen = false,
  onGitHubLogin,
  onGitHubLogout,
  onClearLocalData,
  onWorkspaceChanged,
  onOpenMobileQuizBuilder,
  onNotice,
  localOnlyOpen: controlledLocalOnlyOpen,
  onLocalOnlyOpenChange,
}: NavbarProps): React.ReactElement {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [internalLocalOnlyOpen, setInternalLocalOnlyOpen] = useState(false);
  const [telemetryPrefs, setTelemetryPrefs] = useState(() => readTelemetryPrefs());
  const [pendingOptIn, setPendingOptIn] = useState(false);
  const localOnlyOpen = controlledLocalOnlyOpen ?? internalLocalOnlyOpen;

  useEffect(() => subscribeTelemetryPrefs(setTelemetryPrefs), []);

  useEffect(() => {
    if (!settingsModalOpen || telemetryPrefs.cloudConsent !== 'opted_out') {
      setPendingOptIn(false);
    }
  }, [settingsModalOpen, telemetryPrefs.cloudConsent]);

  const showOptOutToggle = telemetryPrefs.cloudConsent === 'opted_out';
  const toggleChecked = pendingOptIn;

  const handleOpenSettingsClick = () => {
    if (showOptOutToggle) {
      setPendingOptIn(true);
    }
    onOpenSettings?.();
  };
  const setLocalOnlyOpen = (open: boolean) => {
    setInternalLocalOnlyOpen(open);
    onLocalOnlyOpenChange?.(open);
  };
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const effectiveUsername = githubSession?.username ?? githubUsername ?? null;
  const activeNavTab: 'explore' | 'courses' = activeView === 'courses' ? 'courses' : 'explore';
  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);
  const unsyncedTooltip =
    unsyncedCount > 0 ? `${unsyncedCount} unsaved change(s) since last backup` : null;

  useEffect(() => {
    if (!aboutOpen && !profileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAboutOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [aboutOpen, profileOpen]);

  useEffect(() => {
    if (!profileOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [profileOpen]);

  useEffect(() => {
    if (effectiveUsername) {
      setLocalOnlyOpen(false);
    } else {
      setProfileOpen(false);
    }
  }, [effectiveUsername]);

  return (
    <>
    <header className="sticky top-0 z-30 border-b border-[var(--border-color)] bg-[var(--bg-surface-blur)] backdrop-blur-sm transition-colors">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setAboutOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setAboutOpen(true);
            }
          }}
          aria-label="About OER Question Bank"
          title="About OER Question Bank"
          className="group flex cursor-pointer items-center gap-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)] shadow-xs transition-colors group-hover:bg-[var(--cream-icon-surface-hover)]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] sm:text-lg">
              OER Question Bank
            </h1>
            <HelpCircle
              className="h-[18px] w-[18px] text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
              aria-hidden="true"
            />
          </div>
          <span
            aria-hidden="true"
            className="h-4 w-px shrink-0 bg-[var(--border-color)]"
          />
          <span className="text-sm font-medium text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)] sm:text-base">
            Educator
          </span>
        </div>

        <nav className="flex flex-wrap items-center gap-2" aria-label="Primary navigation">
          {onOpenMobileQuizBuilder && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenMobileQuizBuilder}
              className="lg:hidden"
            >
              <ClipboardList className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              Quiz Builder
              {unsyncedTooltip && (
                <span
                  title={unsyncedTooltip}
                  className="ml-0.5 h-2 w-2 rounded-full bg-amber-500"
                />
              )}
            </Button>
          )}
          {onOpenCourses && (
            <CoursesTabSwitcher
              options={EDUCATOR_VIEW_OPTIONS}
              value={activeNavTab}
              onChange={(next) => {
                if (next === activeNavTab) return;
                if (next === 'courses') {
                  onOpenCourses();
                } else {
                  onSelectView('explore');
                }
              }}
              ariaLabel="Educator view"
              size="sm"
              className="flex-nowrap"
            />
          )}
          {onGitHubLogin && (
            <div className="relative flex items-center gap-1.5" ref={profileMenuRef}>
              {effectiveUsername ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    data-telemetry-settings-target="true"
                    onClick={() => setProfileOpen((prev) => !prev)}
                    aria-expanded={profileOpen}
                    aria-haspopup="menu"
                    title={
                      unsyncedTooltip
                        ? `Signed in to GitHub as @${effectiveUsername} — ${unsyncedTooltip}`
                        : `Signed in to GitHub as @${effectiveUsername}`
                    }
                    className="border-emerald-300/80 bg-emerald-50/50 hover:bg-emerald-50 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50"
                  >
                    <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                      {githubSession?.avatarUrl ? (
                        <img
                          src={githubSession.avatarUrl}
                          alt={`@${effectiveUsername}`}
                          className="h-5 w-5 rounded-full object-cover border border-[var(--border-color)]"
                        />
                      ) : (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                          <User className="h-3 w-3" />
                        </span>
                      )}
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-[var(--bg-surface)]"
                      />
                    </span>
                    <span className="max-w-[140px] truncate font-medium">
                      @{effectiveUsername}
                    </span>
                    {unsyncedCount > 0 && (
                      <span
                        title={unsyncedTooltip ?? undefined}
                        aria-label={`${unsyncedCount} unsaved changes`}
                        className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                      />
                    )}
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  </Button>

                  {profileOpen && (
                    <div
                      role="menu"
                      aria-label="GitHub profile menu"
                      className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3.5 shadow-xl space-y-3"
                    >
                      <div className="flex items-start gap-3">
                        {githubSession?.avatarUrl ? (
                          <img
                            src={githubSession.avatarUrl}
                            alt={`@${effectiveUsername}`}
                            className="h-10 w-10 rounded-full object-cover border border-[var(--border-color)] shrink-0"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200 shrink-0">
                            <GitHubIcon className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {githubSession?.name || `@${effectiveUsername}`}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] truncate">
                            @{effectiveUsername}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="text-[10px] border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            >
                              Connected
                            </Badge>
                            {githubSession?.authMethod && (
                              <Badge variant="accent" className="text-[10px] uppercase">
                                {githubSession.authMethod}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      {githubSession && (
                        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-2 text-[11px] text-[var(--text-secondary)] space-y-1">
                          <div>
                            <span className="font-medium text-[var(--text-primary)]">Scopes:</span>{' '}
                            {githubSession.scopes.length > 0
                              ? githubSession.scopes.join(', ')
                              : 'default'}
                          </div>
                          <div>
                            <span className="font-medium text-[var(--text-primary)]">
                              Signed in:
                            </span>{' '}
                            {new Date(githubSession.connectedAt).toLocaleString()}
                          </div>
                        </div>
                      )}

                      {githubSession && !hasFullEducatorScopes(githubSession) && (
                        <div className="rounded-lg border border-amber-300/80 bg-amber-50/90 dark:border-amber-800/80 dark:bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-950 dark:text-amber-200 space-y-1.5">
                          <p>Signed in with basic permissions (inherited from Learner).</p>
                          {getGitHubConfig().isOAuthConfigured && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setProfileOpen(false);
                                startGitHubOAuthFlow({
                                  sharedDevice: githubSession.sharedDevice,
                                  elevateScopes: true,
                                });
                              }}
                              className="w-full h-7 text-[11px] bg-[var(--bg-surface)]"
                            >
                              Grant Gist &amp; Contribution Access
                            </Button>
                          )}
                        </div>
                      )}

                      <Separator />

                      <div className="space-y-1">
                        <a
                          href={`https://github.com/${encodeURIComponent(effectiveUsername)}`}
                          target="_blank"
                          rel="noreferrer"
                          role="menuitem"
                          onClick={() => setProfileOpen(false)}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <GitHubIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                            View GitHub Profile
                          </span>
                          <ExternalLink className="h-3 w-3 text-[var(--text-secondary)]" />
                        </a>
                        {manifest && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileOpen(false);
                              onOpenSyncBackup();
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <Cloud className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                              Sync &amp; Backup
                            </span>
                            {unsyncedCount > 0 && (
                              <span
                                title={unsyncedTooltip ?? undefined}
                                aria-label={`${unsyncedCount} unsaved changes`}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              >
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                                />
                                {unsyncedCount}
                              </span>
                            )}
                          </button>
                        )}
                        {onOpenCourses && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileOpen(false);
                              onOpenCourses();
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <GraduationCap className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                              Courses &amp; Learners
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setProfileOpen(false);
                            onOpenFeedback();
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] transition-colors cursor-pointer"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                          Feedback &amp; My Activity
                        </button>
                        {onOpenSettings && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileOpen(false);
                              handleOpenSettingsClick();
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <FlaskConical className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                              Settings &amp; Usage Study
                            </span>
                            {showOptOutToggle && (
                              <span
                                role="presentation"
                                data-testid="study-opt-out-toggle"
                                data-checked={toggleChecked ? 'true' : 'false'}
                                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                                  toggleChecked
                                    ? 'bg-indigo-600'
                                    : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                                    toggleChecked ? 'translate-x-3.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </span>
                            )}
                          </button>
                        )}
                      </div>

                      {onGitHubLogout && (
                        <>
                          <Separator />
                          <div className="space-y-1">
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setProfileOpen(false);
                                onGitHubLogout({ clearUserCache: true });
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              Clear Device Cache &amp; Disconnect
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setProfileOpen(false);
                                onGitHubLogout();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              Sign Out
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <LocalOnlyGitHubButton
                  onClick={() => setLocalOnlyOpen(true)}
                  githubAuthBusy={githubAuthBusy}
                  unsyncedCount={unsyncedCount}
                  unsyncedTooltip={unsyncedTooltip}
                />
              )}
            </div>
          )}
          {!effectiveUsername && onOpenSettings && (
            <Button
              variant="outline"
              size={showOptOutToggle ? 'sm' : 'icon'}
              data-telemetry-settings-target="true"
              onClick={handleOpenSettingsClick}
              aria-label="Settings and usage study"
              title={
                showOptOutToggle
                  ? 'Usage study opted out — click to review and participate'
                  : 'Settings & Usage Study'
              }
              className={showOptOutToggle ? 'gap-1.5 px-2.5' : undefined}
            >
              <FlaskConical className="h-4 w-4 text-[var(--text-secondary)]" />
              {showOptOutToggle && (
                <span
                  role="presentation"
                  data-testid="study-opt-out-toggle"
                  data-checked={toggleChecked ? 'true' : 'false'}
                  className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                    toggleChecked ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                      toggleChecked ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              )}
            </Button>
          )}
          {onToggleTheme && (
            <Button
              variant="outline"
              size="icon"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#EFE1CE]" />
              ) : (
                <Moon className="h-4 w-4 text-[#363945]" />
              )}
            </Button>
          )}
        </nav>
      </div>
    </header>

    {aboutOpen && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label="About OER Question Bank"
      >
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
          onClick={() => setAboutOpen(false)}
          aria-hidden="true"
        />
        <div className="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
                <BookOpen className="h-4 w-4" />
              </div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  About OER Question Bank
                </h2>
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]"
                >
                  {manifest?.license ?? 'CC0-1.0'}
                </Badge>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAboutOpen(false)}
              aria-label="Close modal"
              className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto px-6 py-4 text-sm text-[var(--text-secondary)]">
            <p className="text-[var(--text-primary)]">
              An Open Educational Resource (OER) question bank for laboratory science educators
              and students, aligned with laboratory science certification content guidelines.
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
                topics.
              </p>
            )}
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-[var(--text-primary)]">Explore Bank:</strong> Browse and
                filter questions by topic, difficulty, and keywords.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Pre-Built Quizzes:</strong> Practice
                with curated topic and blueprint quizzes.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">My Quizzes:</strong> Build custom
                quizzes, remix questions, and export to Word (.docx), QTI, or JSON.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Local-First Privacy:</strong> Your
                quizzes and bookmarks stay in your browser&apos;s IndexedDB with optional JSON backup
                or GitHub Gist sync.
              </li>
            </ul>
          </div>

          <div className="flex justify-end border-t border-[var(--border-color)] px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => setAboutOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </div>
    )}

    {onGitHubLogin && (
      <LocalOnlyModal
        open={localOnlyOpen && !effectiveUsername}
        onClose={() => setLocalOnlyOpen(false)}
        backupStatus={backupStatus}
        githubAuthBusy={githubAuthBusy}
        onGitHubLogin={(options) => {
          setLocalOnlyOpen(false);
          onGitHubLogin(options);
        }}
        onClearLocalData={onClearLocalData}
        onWorkspaceChanged={onWorkspaceChanged}
        onNotice={onNotice}
      />
    )}
    </>
  );
}

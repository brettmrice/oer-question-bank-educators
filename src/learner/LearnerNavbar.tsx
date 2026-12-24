import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  Cloud,
  Download,
  ExternalLink,
  FlaskConical,
  GraduationCap,
  HardDrive,
  HelpCircle,
  History,
  LogIn,
  LogOut,
  Moon,
  Sun,
  Upload,
  User,
  X,
} from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Badge, Button, Separator } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import { triggerTextDownload } from '@/lib/exporters/download';
import { isInstitutionalLearnerSession, type GitHubSession } from '@/lib/githubAuth';
import { exportLearnerBackupJson, importLearnerBackupJson } from '@/lib/learnerAttemptStore';
import { readTelemetryPrefs, subscribeTelemetryPrefs } from '@/lib/telemetryStore';
import { cn } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

export type LearnerTab = 'assessments' | 'history' | 'stats' | 'educators';

export interface LearnerNavbarProps {
  manifest?: ManifestData | null;
  activeTab: LearnerTab;
  onSelectTab: (tab: LearnerTab) => void;
  hideNavigation?: boolean;
  pendingAssignmentCount: number;
  localAttemptCount?: number;
  localBookmarkCount?: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  githubSession: GitHubSession | null;
  githubAuthBusy: boolean;
  onGitHubLogin: (options?: { sharedDevice?: boolean }) => void;
  onGitHubLogout: (options?: { clearUserCache?: boolean }) => void;
  contributeBenchmarks: boolean;
  onToggleBenchmarks: (next: boolean) => void;
  onOpenSettings?: () => void;
  settingsModalOpen?: boolean;
  syncStatusLabel?: string | null;
  localOnlyOpen?: boolean;
  onLocalOnlyOpenChange?: (open: boolean) => void;
  onLocalDataChanged?: () => Promise<void> | void;
  onNotice?: (msg: string, tone?: 'info' | 'error') => void;
}

const NAV_ITEMS: Array<{ id: LearnerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'assessments', label: 'Assessments', icon: ClipboardCheck },
  { id: 'history', label: 'History', icon: History },
  { id: 'stats', label: 'Statistics', icon: BarChart3 },
  { id: 'educators', label: 'My Educators', icon: GraduationCap },
];

export function LearnerNavbar({
  manifest = null,
  activeTab,
  onSelectTab,
  hideNavigation = false,
  pendingAssignmentCount,
  localAttemptCount = 0,
  localBookmarkCount = 0,
  theme,
  onToggleTheme,
  githubSession,
  githubAuthBusy,
  onGitHubLogin,
  onGitHubLogout,
  contributeBenchmarks,
  onToggleBenchmarks,
  onOpenSettings,
  settingsModalOpen = false,
  syncStatusLabel,
  localOnlyOpen: controlledLocalOnlyOpen,
  onLocalOnlyOpenChange,
  onLocalDataChanged,
  onNotice,
}: LearnerNavbarProps): React.ReactElement {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [internalLocalOnlyOpen, setInternalLocalOnlyOpen] = useState(false);
  const [sharedDevice, setSharedDevice] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [telemetryPrefs, setTelemetryPrefs] = useState(() => readTelemetryPrefs());
  const [pendingOptIn, setPendingOptIn] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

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
  const canAccessEducators = isInstitutionalLearnerSession(githubSession);
  const visibleNavItems = canAccessEducators
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id !== 'educators');
  const navSlider = useSlidingIndicator<HTMLElement>(hideNavigation ? null : activeTab, [
    pendingAssignmentCount,
    canAccessEducators,
  ]);

  const localOnlyOpen = controlledLocalOnlyOpen ?? internalLocalOnlyOpen;
  const setLocalOnlyOpen = (open: boolean) => {
    setInternalLocalOnlyOpen(open);
    onLocalOnlyOpenChange?.(open);
  };

  useEffect(() => {
    if (localOnlyOpen) {
      setSharedDevice(false);
    }
  }, [localOnlyOpen]);

  useEffect(() => {
    if (!aboutOpen && !profileOpen && !localOnlyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAboutOpen(false);
        setProfileOpen(false);
        setLocalOnlyOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aboutOpen, profileOpen, localOnlyOpen]);

  useEffect(() => {
    if (!profileOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [profileOpen]);

  useEffect(() => {
    if (githubSession) {
      setLocalOnlyOpen(false);
    } else {
      setProfileOpen(false);
    }
  }, [githubSession]);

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
              Learner
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex items-center gap-1.5" ref={menuRef}>
              {githubSession ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    data-telemetry-settings-target="true"
                    onClick={() => setProfileOpen((v) => !v)}
                    aria-expanded={profileOpen}
                    aria-haspopup="menu"
                    title={`Signed in to GitHub as @${githubSession.username}`}
                    className="border-emerald-300/80 bg-emerald-50/50 hover:bg-emerald-50 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50"
                  >
                    <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                      {githubSession.avatarUrl ? (
                        <img
                          src={githubSession.avatarUrl}
                          alt={`@${githubSession.username}`}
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
                      @{githubSession.username}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  </Button>

                  {profileOpen && (
                    <div
                      role="menu"
                      aria-label="GitHub profile menu"
                      className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3.5 shadow-xl space-y-3"
                    >
                      <div className="flex items-start gap-3">
                        {githubSession.avatarUrl ? (
                          <img
                            src={githubSession.avatarUrl}
                            alt={`@${githubSession.username}`}
                            className="h-10 w-10 rounded-full object-cover border border-[var(--border-color)] shrink-0"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200 shrink-0">
                            <GitHubIcon className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {githubSession.name || `@${githubSession.username}`}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] truncate">
                            @{githubSession.username}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="text-[10px] border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            >
                              Connected
                            </Badge>
                            {githubSession.authMethod && (
                              <Badge variant="accent" className="text-[10px] uppercase">
                                {githubSession.authMethod}
                              </Badge>
                            )}
                            {syncStatusLabel && (
                              <Badge
                                variant="outline"
                                className="text-[10px] border-[var(--border-color)] text-[var(--text-secondary)]"
                              >
                                {syncStatusLabel}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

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

                      <Separator />

                      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 text-xs hover:bg-[var(--bg-primary)]">
                        <input
                          type="checkbox"
                          checked={contributeBenchmarks}
                          onChange={(e) => onToggleBenchmarks(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="flex flex-col">
                          <span className="font-medium text-[var(--text-primary)]">
                            Anonymous Global Benchmarks
                          </span>
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Contribute de-identified scores to help peers compare progress.
                          </span>
                        </span>
                      </label>

                      <Separator />

                      <div className="space-y-1">
                        <a
                          href={`https://github.com/${encodeURIComponent(githubSession.username)}`}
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
                    </div>
                  )}
                </>
              ) : (
                <LocalOnlyGitHubButton
                  onClick={() => setLocalOnlyOpen(true)}
                  githubAuthBusy={githubAuthBusy}
                />
              )}
            </div>

            {!githubSession && onOpenSettings && (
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
          </div>
        </div>
      </header>

      {!hideNavigation && (
        <nav
          ref={navSlider.containerRef}
          aria-label="Learner Navigation"
          className="fixed bottom-4 left-1/2 z-30 flex w-fit max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface-blur)] p-1.5 shadow-lg backdrop-blur-md"
        >
          <SlidingPillIndicator
            style={navSlider.indicatorStyle}
            animated={navSlider.isAnimated}
            className="rounded-xl bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
          />
          {visibleNavItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                ref={navSlider.setItemRef(id)}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors sm:px-3.5 sm:text-sm cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                  active
                    ? cn(
                        'text-[var(--cream-text)]',
                        !navSlider.hasIndicator &&
                          'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                      )
                    : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
                {id === 'educators' && pendingAssignmentCount > 0 && (
                  <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
                    {pendingAssignmentCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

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
                  <strong className="text-[var(--text-primary)]">Assessments:</strong> Launch
                  Pre-Built certification exams with customizable topic weights or use Custom Build
                  to search topics semantically and assemble tailored question groups.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">History &amp; Stats:</strong> Review
                  past attempts, retake missed items, and track mastery across disciplines.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">Local-First Privacy:</strong> Your
                  practice attempts, mastery, and bookmarks stay in your browser&apos;s IndexedDB
                  with optional GitHub sign-in for cross-device sync and educator courses.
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

      {localOnlyOpen && !githubSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="learner-local-only-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setLocalOnlyOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
                  <HardDrive className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="learner-local-only-modal-title"
                    className="text-base font-bold text-[var(--text-primary)]"
                  >
                    Local Only Mode
                  </h2>
                  <Badge
                    variant="outline"
                    className="text-[11px] border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]"
                  >
                    Browser Storage
                  </Badge>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLocalOnlyOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto px-6 py-4 text-sm text-[var(--text-secondary)]">
              <p className="leading-relaxed text-[var(--text-primary)]">
                You are currently practicing in <strong>Local Only</strong> mode. Your practice
                attempts, mastery progress, and bookmarked questions are stored strictly in this
                browser&apos;s IndexedDB. Clearing browser data, using private browsing, or switching
                devices will not carry your progress over unless you sign in with GitHub.
              </p>

              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                {localAttemptCount === 0 && localBookmarkCount === 0 ? (
                  <p className="font-medium text-[var(--text-primary)]">
                    No local practice attempts or bookmarks saved yet.
                  </p>
                ) : (
                  <p className="font-medium text-[var(--text-primary)]">
                    Stored locally: {localAttemptCount} attempt(s), {localBookmarkCount} bookmark(s).
                  </p>
                )}
              </div>

              {/* Local-Only Sync (JSON Backup & Import) */}
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3.5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Local-Only Sync
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={backupBusy}
                      onClick={async () => {
                        setBackupBusy(true);
                        setImportError(null);
                        try {
                          const json = await exportLearnerBackupJson();
                          const dateStr = new Date().toISOString().slice(0, 10);
                          triggerTextDownload(
                            json,
                            `mls-oer-learner-backup-${dateStr}.json`,
                            'application/json',
                          );
                          onNotice?.('Downloaded learner backup JSON.');
                        } catch (err) {
                          setImportError(
                            err instanceof Error ? err.message : 'Failed to export backup JSON.',
                          );
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className="w-full justify-center bg-[var(--bg-surface)]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Backup JSON
                    </Button>
                    <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      Download your local attempts, mastery, and bookmarks as a portable JSON file.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <input
                      ref={backupFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setBackupBusy(true);
                        setImportError(null);
                        try {
                          const text = await file.text();
                          const res = await importLearnerBackupJson(text);
                          await onLocalDataChanged?.();
                          onNotice?.(
                            `Imported ${res.importedAttempts} attempt(s) and ${res.importedMastery} mastery record(s).`,
                          );
                        } catch (err) {
                          setImportError(
                            err instanceof Error ? err.message : 'Failed to import backup JSON.',
                          );
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className="hidden"
                      aria-label="Import learner backup JSON file"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={backupBusy}
                      onClick={() => backupFileInputRef.current?.click()}
                      className="w-full justify-center bg-[var(--bg-surface)]"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Import JSON
                    </Button>
                    <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      Merge a saved learner backup JSON file into this browser without losing progress.
                    </p>
                  </div>
                </div>
                {importError && (
                  <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                    {importError}
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Signing in with GitHub unlocks:
                </h3>
                <ul className="space-y-2 text-xs">
                  <li className="flex items-start gap-2.5">
                    <Cloud
                      className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-[var(--text-primary)]">
                        Cross-Device History &amp; Mastery Sync:
                      </strong>{' '}
                      Keep your completed attempts, spaced repetition queue, and topic stats synced
                      across browsers and devices.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <GraduationCap
                      className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-[var(--text-primary)]">
                        Educator Courses &amp; Assignments:
                      </strong>{' '}
                      Join courses with an invite code, complete assigned quizzes, and share
                      selected attempts with your instructor.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <BarChart3
                      className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-[var(--text-primary)]">
                        Anonymous Global Benchmarks:
                      </strong>{' '}
                      Optionally contribute de-identified scores and compare your progress with
                      peers.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sharedDevice}
                    onChange={(e) => setSharedDevice(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                  />
                  <span>
                    <strong>This is a shared / public computer</strong>
                    <span className="block text-[11px] text-[var(--text-secondary)]">
                      Keep your GitHub session in this tab only and clear your cached account data
                      on sign-out.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-color)] px-6 py-3.5">
              <Button variant="ghost" size="sm" onClick={() => setLocalOnlyOpen(false)}>
                Continue Local Only
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setLocalOnlyOpen(false);
                  onGitHubLogin({ sharedDevice });
                }}
                disabled={githubAuthBusy}
              >
                <GitHubIcon className="h-3.5 w-3.5" />
                <span>Sign in with GitHub</span>
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  History,
  LogOut,
  Moon,
  SlidersHorizontal,
  Sun,
  User,
} from 'lucide-react';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Badge, Button, Separator } from '@/components/ui/primitives';
import type { GitHubSession } from '@/lib/githubAuth';
import { cn } from '@/lib/utils';

export type LearnerTab = 'assessments' | 'build' | 'history' | 'stats' | 'educators';

export interface LearnerNavbarProps {
  activeTab: LearnerTab;
  onSelectTab: (tab: LearnerTab) => void;
  pendingAssignmentCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  githubSession: GitHubSession | null;
  githubAuthBusy: boolean;
  onGitHubLogin: () => void;
  onGitHubLogout: () => void;
  contributeBenchmarks: boolean;
  onToggleBenchmarks: (next: boolean) => void;
  syncStatusLabel?: string | null;
}

const NAV_ITEMS: Array<{ id: LearnerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'assessments', label: 'Assessments', icon: ClipboardCheck },
  { id: 'build', label: 'Build', icon: SlidersHorizontal },
  { id: 'history', label: 'History', icon: History },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'educators', label: 'My Educators', icon: GraduationCap },
];

export function LearnerNavbar({
  activeTab,
  onSelectTab,
  pendingAssignmentCount,
  theme,
  onToggleTheme,
  githubSession,
  githubAuthBusy,
  onGitHubLogin,
  onGitHubLogout,
  contributeBenchmarks,
  onToggleBenchmarks,
  syncStatusLabel,
}: LearnerNavbarProps): React.ReactElement {
  const [profileOpen, setProfileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profileOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-color)] bg-[var(--bg-surface-blur)] backdrop-blur-sm transition-colors">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--theme-first-color)] text-[#EFE1CE] shadow-sm">
            <BookOpen className="h-5 w-5" />
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] sm:text-base">
                MLSASCP Learners
              </span>
              <Badge variant="outline" className="hidden text-[10px] font-semibold uppercase sm:inline-flex">
                OER Practice
              </Badge>
            </div>
            <span className="text-[11px] text-[var(--text-secondary)]">
              learners.mlsascp.prof
            </span>
          </div>
        </div>

        <nav
          aria-label="Learner Navigation"
          className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1 sm:order-2 sm:w-auto"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm',
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-color)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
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

        <div className="order-2 flex items-center gap-2 sm:order-3">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {!githubSession ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={githubAuthBusy}
              onClick={onGitHubLogin}
              className="gap-1.5"
            >
              <GitHubIcon className="h-4 w-4" />
              <span>{githubAuthBusy ? 'Signing in...' : 'Sign in'}</span>
            </Button>
          ) : (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-primary)]"
              >
                {githubSession.avatarUrl ? (
                  <img
                    src={githubSession.avatarUrl}
                    alt={githubSession.username}
                    className="h-5 w-5 rounded-full"
                  />
                ) : (
                  <User className="h-4 w-4 text-[var(--text-secondary)]" />
                )}
                <span className="hidden max-w-[110px] truncate sm:inline">{githubSession.username}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 shadow-xl">
                  <div className="flex flex-col gap-0.5 px-1 pb-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {githubSession.name || githubSession.username}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      @{githubSession.username}
                    </span>
                    {syncStatusLabel && (
                      <span className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        {syncStatusLabel}
                      </span>
                    )}
                  </div>
                  <Separator className="my-2" />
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
                  <Separator className="my-2" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onGitHubLogout();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

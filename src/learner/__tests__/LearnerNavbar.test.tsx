import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LearnerNavbar } from '@/learner/LearnerNavbar';
import type { GitHubSession } from '@/lib/githubAuth';
import type { ManifestData } from '@/types/question';

const SAMPLE_SESSION: GitHubSession = {
  accessToken: 'gho_learner_token',
  username: 'alex_mls',
  name: 'Alex Student',
  avatarUrl: 'https://avatars.githubusercontent.com/u/99999?v=4',
  authMethod: 'oauth',
  scopes: ['read:user'],
  verifiedEmails: ['alex@augusta.edu'],
  connectedAt: '2026-12-20T12:00:00.000Z',
};

const SAMPLE_MANIFEST = {
  totalQuestions: 1234,
  shards: [{ shardId: 's1' }, { shardId: 's2' }],
  license: 'CC0-1.0',
} as unknown as ManifestData;

describe('LearnerNavbar', () => {
  it('renders Educator-mirrored brand block and opens Learner About modal with manifest counts', async () => {
    const user = userEvent.setup();

    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={null}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    const brand = screen.getByRole('button', { name: /About OER Question Bank/i });
    expect(within(brand).getByText('OER Question Bank')).toBeInTheDocument();
    expect(within(brand).getByText('Learner')).toBeInTheDocument();

    await user.click(brand);
    const dialog = screen.getByRole('dialog', { name: /About OER Question Bank/i });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('1,234')).toBeInTheDocument();
    expect(within(dialog).getByText('2')).toBeInTheDocument();
    expect(within(dialog).getByText('CC0-1.0')).toBeInTheDocument();

    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close modal' }));
    expect(screen.queryByRole('dialog', { name: /About OER Question Bank/i })).not.toBeInTheDocument();

    await user.click(brand);
    expect(screen.getByRole('dialog', { name: /About OER Question Bank/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /About OER Question Bank/i })).not.toBeInTheDocument();
  });

  it('renders 4 learner tabs in floating bottom-center dock outside header with active state and pending assignment badge', async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();

    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={onSelectTab}
        pendingAssignmentCount={3}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={SAMPLE_SESSION}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    const header = screen.getByRole('banner');
    const nav = screen.getByRole('navigation', { name: /Learner Navigation/i });
    const navDock = nav.parentElement as HTMLElement;
    expect(header.contains(nav)).toBe(false);
    expect(navDock).toHaveAttribute('data-tour-id', 'learner-bottom-nav');
    expect(navDock.className).toContain('fixed');
    expect(navDock.className).toContain('bottom-4');
    expect(navDock.className).toContain('w-fit');
    expect(navDock.className).toContain('left-1/2');
    expect(navDock.className).toContain('print:hidden');

    expect(within(nav).getByRole('button', { name: /Assessments/i })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('button', { name: /^Build$/i })).not.toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /History/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /Statistics/i })).toBeInTheDocument();

    const coursesTab = within(nav).getByRole('button', { name: /Courses/i });
    expect(within(coursesTab).getByText('3')).toBeInTheDocument();

    await user.click(coursesTab);
    expect(onSelectTab).toHaveBeenCalledWith('courses');
  });

  it('shows Courses tab for guests and non-institutional accounts so all learners can browse Pre-Built Courses', () => {
    const { rerender } = render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={null}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    const nav = screen.getByRole('navigation', { name: /Learner Navigation/i });
    expect(within(nav).getByRole('button', { name: /Assessments/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /History/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /Statistics/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /Courses/i })).toBeInTheDocument();

    rerender(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={{ ...SAMPLE_SESSION, verifiedEmails: ['alex@gmail.com'] }}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    expect(within(nav).getByRole('button', { name: /Courses/i })).toBeInTheDocument();
  });

  it('hides the floating bottom navigation dock when hideNavigation is true', () => {
    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        hideNavigation={true}
        pendingAssignmentCount={0}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={null}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    expect(screen.queryByRole('navigation', { name: /Learner Navigation/i })).not.toBeInTheDocument();
  });

  it('opens Learner Local Only modal when signed out and forwards sharedDevice option on sign-in', async () => {
    const user = userEvent.setup();
    const onGitHubLogin = vi.fn();

    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        localAttemptCount={4}
        localBookmarkCount={2}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={null}
        githubAuthBusy={false}
        onGitHubLogin={onGitHubLogin}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    const localBtn = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    await user.click(localBtn);

    const dialog = screen.getByRole('dialog', { name: /Local Only Mode/i });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/4 attempt\(s\), 2 bookmark\(s\)/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Backup JSON$/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Import JSON$/i })).toBeInTheDocument();

    const sharedCheckbox = within(dialog).getByRole('checkbox', {
      name: /This is a shared \/ public computer/i,
    });
    await user.click(sharedCheckbox);
    await user.click(within(dialog).getByRole('button', { name: /Sign in with GitHub/i }));

    expect(onGitHubLogin).toHaveBeenCalledWith({ sharedDevice: true });
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).not.toBeInTheDocument();
  });

  it('renders @username profile trigger before theme toggle and exposes rich GitHub profile menu', async () => {
    const user = userEvent.setup();
    const onToggleBenchmarks = vi.fn();
    const onGitHubLogout = vi.fn();
    const onToggleTheme = vi.fn();

    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        theme="dark"
        onToggleTheme={onToggleTheme}
        githubSession={SAMPLE_SESSION}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={onGitHubLogout}
        contributeBenchmarks={true}
        onToggleBenchmarks={onToggleBenchmarks}
        syncStatusLabel="Synced"
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@alex_mls/i });
    const themeToggle = screen.getByRole('button', { name: /Switch to light mode/i });

    // Auth trigger appears before theme toggle in DOM order
    expect(
      profileTrigger.compareDocumentPosition(themeToggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(themeToggle);
    expect(onToggleTheme).toHaveBeenCalledTimes(1);

    await user.click(profileTrigger);
    const menu = screen.getByRole('menu', { name: /GitHub profile menu/i });
    expect(within(menu).getByText('Alex Student')).toBeInTheDocument();
    expect(within(menu).getByText('Connected')).toBeInTheDocument();
    expect(within(menu).queryByText('oauth')).not.toBeInTheDocument();
    expect(within(menu).getByText('Synced')).toBeInTheDocument();
    expect(within(menu).queryByText(/Scopes:/i)).not.toBeInTheDocument();
    expect(within(menu).queryByText(/Signed in:/i)).not.toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /View GitHub Profile/i })).toHaveAttribute(
      'href',
      'https://github.com/alex_mls',
    );

    const benchCheckbox = within(menu).getByRole('checkbox', {
      name: /Anonymous Global Benchmarks/i,
    });
    expect(benchCheckbox).toBeChecked();
    await user.click(benchCheckbox);
    expect(onToggleBenchmarks).toHaveBeenCalledWith(false);

    await user.click(within(menu).getByRole('menuitem', { name: /Sign Out/i }));
    expect(onGitHubLogout).toHaveBeenCalledTimes(1);
  });

  it('toggles Tutorial Mode on from About modal, shows Tutorial On pill next to Learner, and turns off on click', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();

    render(
      <LearnerNavbar
        manifest={SAMPLE_MANIFEST}
        activeTab="assessments"
        onSelectTab={vi.fn()}
        pendingAssignmentCount={0}
        theme="light"
        onToggleTheme={vi.fn()}
        githubSession={null}
        githubAuthBusy={false}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        contributeBenchmarks={true}
        onToggleBenchmarks={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Turn off Tutorial Mode' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /About OER Question Bank/i }));
    await user.click(screen.getByRole('switch', { name: 'Tutorial Mode' }));

    // About modal closes automatically and Tutorial pill appears in header
    expect(screen.queryByRole('dialog', { name: /About OER Question Bank/i })).not.toBeInTheDocument();
    const pill = screen.getByRole('button', { name: 'Turn off Tutorial Mode' });
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    expect(within(pill).getByText('Tutorial')).toBeInTheDocument();
    expect(within(pill).getByTestId('tutorial-header-toggle')).toHaveAttribute('data-checked', 'true');
    expect(screen.getByLabelText('Tutorial help overlay')).toBeInTheDocument();

    // Clicking pill turns Tutorial Mode OFF, overlay hides, pill stays visible to re-enable
    await user.click(pill);
    expect(screen.queryByLabelText('Tutorial help overlay')).not.toBeInTheDocument();
    const offPill = screen.getByRole('button', { name: 'Turn on Tutorial Mode' });
    expect(offPill).toHaveAttribute('aria-pressed', 'false');
    expect(within(offPill).getByTestId('tutorial-header-toggle')).toHaveAttribute('data-checked', 'false');

    // Clicking pill again turns Tutorial Mode back ON
    await user.click(offPill);
    expect(screen.getByRole('button', { name: 'Turn off Tutorial Mode' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Tutorial help overlay')).toBeInTheDocument();

    // Turn OFF then interact elsewhere in the window to hide the pill
    await user.click(screen.getByRole('button', { name: 'Turn off Tutorial Mode' }));
    expect(screen.getByRole('button', { name: 'Turn on Tutorial Mode' })).toBeInTheDocument();
    await user.click(document.body);
    expect(screen.queryByRole('button', { name: /Tutorial Mode/i })).not.toBeInTheDocument();
  });
});

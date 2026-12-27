import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HelpSopDrawer } from '@/components/HelpSopDrawer';
import type { ManifestData } from '@/types/question';

const SAMPLE_MANIFEST = {
  totalQuestions: 2450,
  shards: [{ shardId: 's1' }, { shardId: 's2' }, { shardId: 's3' }],
  license: 'CC0-1.0',
} as unknown as ManifestData;

describe('HelpSopDrawer', () => {
  it('renders centered About modal with CC0 link, manifest counts, and Tutorial Mode toggle', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onToggleTutorial = vi.fn();

    render(
      <HelpSopDrawer
        open={true}
        onClose={onClose}
        appMode="educator"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={onToggleTutorial}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: /About OER Question Bank/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog.className).toContain('items-center');
    expect(dialog.className).toContain('justify-center');

    const licenseLink = within(dialog).getByRole('link', { name: /CC0-1.0 license details/i });
    expect(licenseLink).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/');
    expect(licenseLink).toHaveAttribute('target', '_blank');

    expect(within(dialog).getByText('2,450')).toBeInTheDocument();
    expect(within(dialog).getByText('3')).toBeInTheDocument();

    // Toggling Tutorial Mode ON calls onToggleTutorial(true) and closes modal
    const toggle = within(dialog).getByRole('switch', { name: 'Tutorial Mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(onToggleTutorial).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close modal' }));
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('keeps modal open when toggling Tutorial Mode OFF', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onToggleTutorial = vi.fn();

    render(
      <HelpSopDrawer
        open={true}
        onClose={onClose}
        appMode="learner"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={true}
        onToggleTutorial={onToggleTutorial}
      />,
    );

    const toggle = screen.getByRole('switch', { name: 'Tutorial Mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(onToggleTutorial).toHaveBeenCalledWith(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows contributor sign-in guidance ONLY in educator mode', async () => {
    const user = userEvent.setup();
    const onOpenContributorSignIn = vi.fn();

    const { rerender } = render(
      <HelpSopDrawer
        open={true}
        onClose={vi.fn()}
        appMode="educator"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={vi.fn()}
        onOpenContributorSignIn={onOpenContributorSignIn}
        isContributorSignedIn={false}
      />,
    );

    expect(screen.getByText(/Sign In as a Contributor:/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in / Upgrade' }));
    expect(onOpenContributorSignIn).toHaveBeenCalledTimes(1);

    rerender(
      <HelpSopDrawer
        open={true}
        onClose={vi.fn()}
        appMode="learner"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Sign In as a Contributor:/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /GitHub Issues/i })).toHaveAttribute('target', '_blank');
  });

  it('renders Educator and Learner mini cards with Current badge on active app and external link on sibling app', () => {
    const { rerender } = render(
      <HelpSopDrawer
        open={true}
        onClose={vi.fn()}
        appMode="educator"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={vi.fn()}
      />,
    );

    const currentEducator = screen.getByText('Current').closest('[aria-current="page"]');
    expect(currentEducator).not.toBeNull();
    expect(within(currentEducator as HTMLElement).getByText('Educator')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Practice exams, stats & mastery/i })).toHaveAttribute(
      'target',
      '_blank',
    );
    const educatorImpactLink = screen.getByRole('link', {
      name: /Impact.*Live activity, reach & usage/i,
    });
    expect(educatorImpactLink).toHaveAttribute('href', 'https://impact.mlsascp.prof');
    expect(educatorImpactLink).toHaveAttribute('target', '_blank');
    expect(educatorImpactLink).toHaveAttribute('rel', 'noopener noreferrer');

    rerender(
      <HelpSopDrawer
        open={true}
        onClose={vi.fn()}
        appMode="learner"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={vi.fn()}
      />,
    );

    const currentLearner = screen.getByText('Current').closest('[aria-current="page"]');
    expect(currentLearner).not.toBeNull();
    expect(within(currentLearner as HTMLElement).getByText('Learner')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Build quizzes, remix & export/i })).toHaveAttribute(
      'target',
      '_blank',
    );
    const learnerImpactLink = screen.getByRole('link', {
      name: /Impact.*Live activity, reach & usage/i,
    });
    expect(learnerImpactLink).toHaveAttribute('href', 'https://impact.mlsascp.prof');
    expect(learnerImpactLink).toHaveAttribute('target', '_blank');
    expect(learnerImpactLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders the three GitHub repo links in the footer for both educator and learner modes', () => {
    const expectedLinks = [
      { label: 'Learners', href: 'https://github.com/brettmrice/oer-question-bank-learners' },
      { label: 'Educators', href: 'https://github.com/brettmrice/oer-question-bank-educators' },
      { label: 'Impact', href: 'https://github.com/brettmrice/oer-impact-pages' },
    ];

    const { rerender } = render(
      <HelpSopDrawer
        open={true}
        onClose={vi.fn()}
        appMode="educator"
        manifest={SAMPLE_MANIFEST}
        tutorialEnabled={false}
        onToggleTutorial={vi.fn()}
      />,
    );

    for (const mode of ['educator', 'learner'] as const) {
      rerender(
        <HelpSopDrawer
          open={true}
          onClose={vi.fn()}
          appMode={mode}
          manifest={SAMPLE_MANIFEST}
          tutorialEnabled={false}
          onToggleTutorial={vi.fn()}
        />,
      );

      const dialog = screen.getByRole('dialog', { name: /About OER Question Bank/i });
      const repoNav = within(dialog).getByRole('navigation', { name: 'GitHub repositories' });
      const links = within(repoNav).getAllByRole('link');
      expect(links).toHaveLength(3);

      for (const { label, href } of expectedLinks) {
        const link = within(repoNav).getByRole('link', { name: label });
        expect(link).toHaveAttribute('href', href);
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    }
  });
});

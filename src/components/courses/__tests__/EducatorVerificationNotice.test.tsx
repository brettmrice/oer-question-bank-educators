import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EducatorVerificationNotice } from '@/components/courses/EducatorVerificationNotice';
import { getEligibleRequestDomains } from '@/config/allowedEducatorDomains';
import type { GitHubSession } from '@/lib/githubAuth';

const createGitHubIssueMock = vi.fn();
vi.mock('@/lib/githubApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/githubApi')>();
  return {
    ...actual,
    createGitHubIssue: (...args: unknown[]) => createGitHubIssueMock(...args),
  };
});

function makeSession(overrides: Partial<GitHubSession> = {}): GitHubSession {
  return {
    accessToken: 'gho_test_token',
    username: 'faculty_user',
    name: 'Faculty User',
    avatarUrl: null,
    authMethod: 'oauth',
    scopes: ['read:user', 'user:email', 'public_repo'],
    verifiedEmails: ['faculty@gmail.com'],
    connectedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('getEligibleRequestDomains', () => {
  it('excludes consumer, noreply, student subdomains, and already-allowlisted domains', () => {
    expect(
      getEligibleRequestDomains([
        'me@gmail.com',
        'me@outlook.com',
        'me@tuta.com',
        'me@hey.com',
        'me@comcast.net',
        'me@yandex.ru',
        '1234+me@users.noreply.github.com',
        'prof@augusta.edu',
        'learner@student.augusta.edu',
        'grad@alumni.newcollege.org',
        'prof@mycollege.edu',
        'director@newmlshospital.org',
        'director@newmlshospital.org',
        'chair@alpha-clinic.org',
      ]),
    ).toEqual(['alpha-clinic.org', 'newmlshospital.org']);
  });
});

describe('EducatorVerificationNotice', () => {
  beforeEach(() => {
    createGitHubIssueMock.mockReset();
  });

  it('renders signed-out notice with NAACLS search and GitHub Docs links', () => {
    render(<EducatorVerificationNotice githubSession={null} />);
    expect(
      screen.getByRole('link', { name: /NAACLS-accredited program/i }),
    ).toHaveAttribute('href', 'https://naacls.org/naacls-program-search/');
    expect(
      screen.getByRole('link', { name: /add and verify an email on GitHub/i }),
    ).toHaveAttribute(
      'href',
      'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account',
    );
    expect(
      screen.getByRole('link', { name: /Open GitHub Email Settings/i }),
    ).toHaveAttribute('href', 'https://github.com/settings/emails');
  });

  it('shows unverified state, Check again action, and excludes personal domains from requests', async () => {
    const onCheckAgain = vi.fn(async () => ({
      verified: false,
      message: 'Still not verified yet.',
    }));
    render(
      <EducatorVerificationNotice
        githubSession={makeSession({ verifiedEmails: ['personal@gmail.com'] })}
        onCheckAgain={onCheckAgain}
      />,
    );

    expect(screen.getByTestId('educator-unverified-notice')).toBeInTheDocument();
    expect(screen.getByText('personal@gmail.com')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Open GitHub Email Settings/i }),
    ).toHaveAttribute('href', 'https://github.com/settings/emails');

    fireEvent.click(screen.getByRole('button', { name: /Check again/i }));
    await waitFor(() => {
      expect(onCheckAgain).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Still not verified yet.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request domain allowlist/i }));
    expect(
      screen.getByText(/consumer domains like/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Verified Email Domain/i)).not.toBeInTheDocument();
  });

  it('offers only eligible verified domains, validates https evidence URL, and submits a GitHub issue', async () => {
    createGitHubIssueMock.mockResolvedValue({
      number: 42,
      html_url: 'https://github.com/org/repo/issues/42',
      title: '[Educator Domain Request] newcollege.org',
      state: 'open',
    });
    const onNotice = vi.fn();

    render(
      <EducatorVerificationNotice
        githubSession={makeSession({
          verifiedEmails: ['personal@gmail.com', 'faculty@newcollege.org'],
        })}
        onNotice={onNotice}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Request domain allowlist/i }));
    expect(
      screen.getByText(/No domain will be allowed that is not associated with a NAACLS-accredited program/i),
    ).toBeInTheDocument();

    const select = screen.getByLabelText(/Verified Email Domain/i) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['newcollege.org']);

    const evidenceInput = screen.getByLabelText(/Supporting Evidence URL/i);
    for (const badUrl of [
      'http://insecure.example.org/program',
      'https://user:pass@example.org/program',
      'https://localhost/program',
      'https://127.0.0.1/program',
    ]) {
      fireEvent.change(evidenceInput, { target: { value: badUrl } });
      fireEvent.submit(evidenceInput.closest('form')!);
      expect(screen.getByText(/valid https:\/\/ URL/i)).toBeInTheDocument();
    }
    expect(createGitHubIssueMock).not.toHaveBeenCalled();

    fireEvent.change(evidenceInput, {
      target: { value: 'https://naacls.org/naacls-program-search/?q=newcollege' },
    });
    fireEvent.change(screen.getByLabelText(/Program \/ Institution Note/i), {
      target: { value: 'New College MLS Program @admin' },
    });
    fireEvent.submit(evidenceInput.closest('form')!);

    await waitFor(() => {
      expect(createGitHubIssueMock).toHaveBeenCalledTimes(1);
    });
    const [token, payload] = createGitHubIssueMock.mock.calls[0];
    expect(token).toBe('gho_test_token');
    expect(payload.title).toBe('[Educator Domain Request] newcollege.org');
    expect(payload.labels).toEqual(['educator-domain-request']);
    expect(payload.body).toContain('newcollege.org');
    expect(payload.body).toContain('not server-attested');
    expect(payload.body).toContain('NAACLS-accredited and locatable on the NAACLS website');
    expect(payload.body).toContain('https://naacls.org/naacls-program-search/?q=newcollege');
    expect(payload.body).toContain('New College MLS Program [@]admin');
    expect(payload.body).not.toContain(' @admin');
    expect(onNotice).toHaveBeenCalledWith('Domain allowlist request submitted for newcollege.org.');
    expect(screen.getByRole('link', { name: /View GitHub issue/i })).toHaveAttribute(
      'href',
      'https://github.com/org/repo/issues/42',
    );
  });

  it('uses fallback GitHub issue URL when session lacks public_repo scope', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(
      <EducatorVerificationNotice
        githubSession={makeSession({
          scopes: ['read:user', 'user:email'],
          verifiedEmails: ['faculty@newcollege.org'],
        })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Request domain allowlist/i }));
    const evidenceInput = screen.getByLabelText(/Supporting Evidence URL/i);
    fireEvent.change(evidenceInput, {
      target: { value: 'https://naacls.org/naacls-program-search/' },
    });
    fireEvent.submit(evidenceInput.closest('form')!);

    expect(createGitHubIssueMock).not.toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Open pre-filled GitHub issue to submit/i })).toHaveAttribute(
      'href',
      expect.stringContaining('issues/new?'),
    );
    openSpy.mockRestore();
  });
});

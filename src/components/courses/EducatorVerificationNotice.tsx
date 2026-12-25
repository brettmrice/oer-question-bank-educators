import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Send,
} from 'lucide-react';
import { Button, Input } from '@/components/ui/primitives';
import { getEligibleRequestDomains } from '@/config/allowedEducatorDomains';
import { getGitHubConfig } from '@/config/github';
import { buildFallbackIssueUrl, createGitHubIssue } from '@/lib/githubApi';
import { hasPublicRepoScope, type GitHubSession } from '@/lib/githubAuth';
import { sanitizeGitHubUrl } from '@/lib/urlSafety';

const NAACLS_SEARCH_URL = 'https://naacls.org/naacls-program-search/';
const GITHUB_EMAIL_DOCS_URL =
  'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account';
const GITHUB_EMAIL_SETTINGS_URL = 'https://github.com/settings/emails';

export interface EducatorVerificationNoticeProps {
  githubSession: GitHubSession | null;
  verifiedEmails?: string[];
  onCheckAgain?: () => Promise<{ verified: boolean; message?: string }>;
  onNotice?: (message: string) => void;
  compact?: boolean;
  contextActionText?: string;
}

const MAX_EVIDENCE_URL_LENGTH = 500;
const MAX_PROGRAM_NOTE_LENGTH = 300;
const IPV4_LITERAL_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EVIDENCE_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.')) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (IPV4_LITERAL_RE.test(host) || host.startsWith('[') || host.includes(':')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeIssueNote(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, MAX_PROGRAM_NOTE_LENGTH)
    .replace(/@/g, '[@]')
    .replace(/`/g, "'");
}

export function EducatorVerificationNotice({
  githubSession,
  verifiedEmails,
  onCheckAgain,
  onNotice,
  compact = false,
  contextActionText = 'create courses and view linked learners',
}: EducatorVerificationNoticeProps): React.ReactElement {
  const effectiveVerifiedEmails = useMemo(() => {
    const source = verifiedEmails ?? githubSession?.verifiedEmails ?? [];
    return Array.from(
      new Set(source.map((e) => e.trim().toLowerCase()).filter(Boolean)),
    );
  }, [verifiedEmails, githubSession?.verifiedEmails]);

  const eligibleDomains = useMemo(
    () =>
      getEligibleRequestDomains(
        effectiveVerifiedEmails,
        getGitHubConfig().educatorEmailAllowlist,
      ),
    [effectiveVerifiedEmails],
  );

  const [checking, setChecking] = useState(false);
  const [checkFeedback, setCheckFeedback] = useState<{
    verified: boolean;
    message: string;
  } | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<string>('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [programNote, setProgramNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedIssueUrl, setSubmittedIssueUrl] = useState<string | null>(null);
  const [fallbackIssueUrl, setFallbackIssueUrl] = useState<string | null>(null);

  useEffect(() => {
    if (eligibleDomains.length === 0) {
      setSelectedDomain('');
    } else if (!eligibleDomains.includes(selectedDomain)) {
      setSelectedDomain(eligibleDomains[0]);
    }
  }, [eligibleDomains, selectedDomain]);

  if (!githubSession) {
    return (
      <div
        className={
          compact
            ? 'space-y-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-3.5 text-center text-xs text-[var(--text-secondary)]'
            : 'space-y-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-5 text-center text-sm text-[var(--text-secondary)]'
        }
      >
        <p>
          Sign in with GitHub using a{' '}
          <strong className="font-semibold text-[var(--text-primary)]">
            verified email domain associated with a{' '}
            <a
              href={NAACLS_SEARCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline dark:text-indigo-400"
            >
              NAACLS-accredited program
              <ExternalLink className="h-3 w-3" />
            </a>
          </strong>{' '}
          (or a verified <code>.edu</code> address) to {contextActionText}.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
          <a
            href={GITHUB_EMAIL_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Learn how to add and verify an email on GitHub
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={GITHUB_EMAIL_SETTINGS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Open GitHub Email Settings
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  }

  const handleCheckClick = async () => {
    if (!onCheckAgain || checking) return;
    setChecking(true);
    setCheckFeedback(null);
    try {
      const result = await onCheckAgain();
      if (result.message) {
        setCheckFeedback({ verified: result.verified, message: result.message });
      }
    } catch (err) {
      setCheckFeedback({
        verified: false,
        message:
          err instanceof Error
            ? err.message
            : 'Unable to re-check your GitHub verified emails right now.',
      });
    } finally {
      setChecking(false);
    }
  };

  const canDirectSubmit = hasPublicRepoScope(githubSession);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmittedIssueUrl(null);
    setFallbackIssueUrl(null);

    const domain = selectedDomain.trim().toLowerCase();
    if (!domain || !eligibleDomains.includes(domain)) {
      setSubmitError('Select one of your GitHub-verified institutional domains.');
      return;
    }

    const trimmedEvidence = evidenceUrl.trim();
    if (!isValidHttpsUrl(trimmedEvidence)) {
      setSubmitError(
        'Provide a valid https:// URL supporting this program (e.g., NAACLS program search or school program page).',
      );
      return;
    }

    const title = `[Educator Domain Request] ${domain}`;
    const note = sanitizeIssueNote(programNote);
    const bodyLines = [
      '### Educator Email Domain Allowlist Request',
      '',
      `- **Requested domain:** \`${domain}\``,
      `- **GitHub user:** @${githubSession.username || 'unknown'}`,
      "- **Submission source:** Self-submitted from the web app's GitHub email list (not server-attested — maintainer must independently verify domain ownership and NAACLS accreditation)",
      '- **Eligibility requirement:** Program must be NAACLS-accredited and locatable on the NAACLS website (https://naacls.org/naacls-program-search/). Domains not associated with a NAACLS-accredited program will not be approved.',
      `- **Supporting evidence:** ${trimmedEvidence}`,
    ];
    if (note) {
      bodyLines.push(`- **Program / institution note:** ${note}`);
    }
    const body = bodyLines.join('\n');
    const labels = ['educator-domain-request'];

    if (!canDirectSubmit) {
      const url = buildFallbackIssueUrl({ title, body, labels });
      setFallbackIssueUrl(url);
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createGitHubIssue(githubSession.accessToken, {
        title,
        body,
        labels,
      });
      setSubmittedIssueUrl(sanitizeGitHubUrl(created.html_url) ?? null);
      onNotice?.(`Domain allowlist request submitted for ${domain}.`);
    } catch (err) {
      const url = buildFallbackIssueUrl({ title, body, labels });
      setFallbackIssueUrl(url);
      setSubmitError(
        err instanceof Error
          ? `Could not submit directly (${err.message}). Use the pre-filled GitHub issue link below instead.`
          : 'Could not submit directly. Use the pre-filled GitHub issue link below instead.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="educator-unverified-notice"
      className={
        compact
          ? 'space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-[var(--text-secondary)] dark:border-amber-900/70 dark:bg-amber-950/30'
          : 'space-y-4 rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-sm text-[var(--text-secondary)] dark:border-amber-900/70 dark:bg-amber-950/30'
      }
    >
      <div className="space-y-1.5 text-center">
        <p>
          You are signed in
          {githubSession.username ? (
            <>
              {' '}
              as <strong className="font-semibold text-[var(--text-primary)]">@{githubSession.username}</strong>
            </>
          ) : null}
          , but none of the verified email address(es) currently on your GitHub account are
          associated with an allowlisted{' '}
          <strong className="font-semibold text-[var(--text-primary)]">
            <a
              href={NAACLS_SEARCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline dark:text-indigo-400"
            >
              NAACLS-accredited program
              <ExternalLink className="h-3 w-3" />
            </a>
          </strong>{' '}
          (or a verified <code>.edu</code> address).
        </p>

        {effectiveVerifiedEmails.length > 0 ? (
          <p className="text-xs">
            Current verified email(s):{' '}
            {effectiveVerifiedEmails.map((email, idx) => (
              <React.Fragment key={email}>
                {idx > 0 ? ', ' : ''}
                <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] border border-[var(--border-color)]">
                  {email}
                </code>
              </React.Fragment>
            ))}
          </p>
        ) : (
          <p className="text-xs">
            No verified emails were returned from GitHub. If email access was not granted when
            signing in, try signing out and signing back in.
          </p>
        )}
      </div>

      {/* Step 1: Add & verify email, then Check again */}
      <div className="space-y-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 text-xs">
        <p className="text-[var(--text-primary)]">
          Add and verify your institutional email in GitHub Settings, then click{' '}
          <strong>Check again</strong> so this app refreshes your account and unlocks{' '}
          {contextActionText}.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={GITHUB_EMAIL_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Learn how to add and verify an email on GitHub
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={GITHUB_EMAIL_SETTINGS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Open GitHub Email Settings
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {onCheckAgain && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCheckClick}
              disabled={checking}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking…' : 'Check again'}
            </Button>
          )}
        </div>
        {checkFeedback && (
          <p
            className={
              checkFeedback.verified
                ? 'flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300'
                : 'text-amber-800 dark:text-amber-200'
            }
          >
            {checkFeedback.verified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
            <span>{checkFeedback.message}</span>
          </p>
        )}
      </div>

      {/* Step 2: Expandable domain allowlist request */}
      <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]">
        <button
          type="button"
          onClick={() => setRequestOpen((prev) => !prev)}
          aria-expanded={requestOpen}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-primary)]/50 rounded-lg"
        >
          <span>Request domain allowlist</span>
          {requestOpen ? (
            <ChevronUp className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          )}
        </button>

        {requestOpen && (
          <div className="border-t border-[var(--border-color)] p-3 text-xs space-y-3">
            <p className="text-[var(--text-secondary)]">
              <strong className="font-semibold text-[var(--text-primary)]">Eligibility policy:</strong>{' '}
              The program must be NAACLS-accredited and locatable on the{' '}
              <a
                href={NAACLS_SEARCH_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                NAACLS website
                <ExternalLink className="h-3 w-3" />
              </a>
              . No domain will be allowed that is not associated with a NAACLS-accredited program.
            </p>
            {eligibleDomains.length === 0 ? (
              <p className="text-[var(--text-secondary)]">
                Only non-personal institutional email domains verified on your GitHub account can
                be requested (consumer domains like <code>gmail.com</code> or{' '}
                <code>outlook.com</code> are not eligible). Add and verify your institutional email
                on GitHub first, then click <strong>Check again</strong> above.
              </p>
            ) : (
              <form onSubmit={handleRequestSubmit} className="space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="educator-request-domain"
                    className="block font-medium text-[var(--text-primary)]"
                  >
                    Verified Email Domain
                  </label>
                  <select
                    id="educator-request-domain"
                    value={selectedDomain}
                    onChange={(e) => setSelectedDomain(e.target.value)}
                    required
                    className="h-9 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {eligibleDomains.map((domain) => (
                      <option key={domain} value={domain}>
                        {domain}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="educator-request-evidence"
                    className="block font-medium text-[var(--text-primary)]"
                  >
                    Supporting Evidence URL
                  </label>
                  <Input
                    id="educator-request-evidence"
                    type="url"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    placeholder="https://naacls.org/naacls-program-search/ or school program page"
                    maxLength={MAX_EVIDENCE_URL_LENGTH}
                    required
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="educator-request-note"
                    className="block font-medium text-[var(--text-primary)]"
                  >
                    Program / Institution Note (optional)
                  </label>
                  <Input
                    id="educator-request-note"
                    type="text"
                    value={programNote}
                    onChange={(e) => setProgramNote(e.target.value)}
                    placeholder="Institution name and NAACLS-accredited program"
                    maxLength={MAX_PROGRAM_NOTE_LENGTH}
                    className="h-9 text-xs"
                  />
                </div>

                {submitError && (
                  <p className="text-rose-600 dark:text-rose-400">{submitError}</p>
                )}

                {submittedIssueUrl && (
                  <p className="flex flex-wrap items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Request submitted!</span>
                    <a
                      href={submittedIssueUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-medium underline"
                    >
                      View GitHub issue
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </p>
                )}

                {fallbackIssueUrl && !submittedIssueUrl && (
                  <p className="flex flex-wrap items-center gap-1.5 text-indigo-700 dark:text-indigo-300">
                    <a
                      href={fallbackIssueUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium underline"
                    >
                      Open pre-filled GitHub issue to submit
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </p>
                )}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submitting}
                    className="gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitting
                      ? 'Submitting…'
                      : canDirectSubmit
                        ? 'Submit Request'
                        : 'Open GitHub Issue'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

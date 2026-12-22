/**
 * Shared URL validation helpers to prevent unsafe schemes (`javascript:`, `data:`, etc.)
 * and restrict GitHub-specific links to trusted GitHub hostnames.
 */

const GITHUB_ALLOWED_HOSTS: readonly string[] = [
  'github.com',
  'www.github.com',
  'gist.github.com',
];

export function sanitizeExternalHttpsUrl(
  raw: unknown,
  allowedHosts?: readonly string[],
  options?: { allowLocalhostHttp?: boolean },
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return undefined;
    }
    const host = parsed.hostname.toLowerCase();
    const isLocalhost = host === 'localhost' || host === '127.0.0.1';
    if (parsed.protocol === 'https:') {
      if (allowedHosts && !allowedHosts.includes(host)) {
        return undefined;
      }
      return parsed.toString();
    }
    if (options?.allowLocalhostHttp && parsed.protocol === 'http:' && isLocalhost) {
      if (allowedHosts && !allowedHosts.includes(host)) {
        return undefined;
      }
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeGitHubUrl(raw: unknown): string | undefined {
  return sanitizeExternalHttpsUrl(raw, GITHUB_ALLOWED_HOSTS);
}

export type AppMode = 'educator' | 'learner';

function cleanEnvUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, '');
}

export function getAppMode(): AppMode {
  return import.meta.env.VITE_APP_MODE === 'learner' ? 'learner' : 'educator';
}

export function isLearnerMode(): boolean {
  return getAppMode() === 'learner';
}

export function getLearnerApiBaseUrl(): string | null {
  return cleanEnvUrl(import.meta.env.VITE_LEARNER_API_URL);
}

export function getEducatorAppBaseUrl(): string {
  return (
    cleanEnvUrl(import.meta.env.VITE_EDUCATOR_APP_URL) ??
    (import.meta.env.DEV ? 'http://localhost:5173' : 'https://educators.mlsascp.prof')
  );
}

export function getLearnerAppBaseUrl(): string {
  return (
    cleanEnvUrl(import.meta.env.VITE_LEARNER_APP_URL) ??
    (import.meta.env.DEV ? 'http://localhost:5174' : 'https://learners.mlsascp.prof')
  );
}

export function getStatsAppBaseUrl(): string {
  return cleanEnvUrl(import.meta.env.VITE_STATS_APP_URL) ?? 'https://impact.mlsascp.prof';
}

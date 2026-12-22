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

export function getLearnerAppBaseUrl(): string {
  return (
    cleanEnvUrl(import.meta.env.VITE_LEARNER_APP_URL) ??
    (import.meta.env.DEV ? 'http://localhost:5174' : 'https://learners.mlsascp.prof')
  );
}

import { getAppMode, getLearnerApiBaseUrl } from '@/config/appMode';

const FLUSH_DEBOUNCE_MS = 5_000;
const MAX_BATCH_COUNT = 100;
const MAX_SEEN_KEYS = 5_000;

interface SeenEntry {
  flushed: boolean;
  isCorrect: boolean;
}

const seenEntries = new Map<string, SeenEntry>();
let pendingCount = 0;
let pendingCorrect = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let listenersInstalled = false;

function isLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function getEndpointUrl(): string | null {
  const baseUrl = getLearnerApiBaseUrl();
  if (!baseUrl) return null;
  const allowDev =
    String(import.meta.env.VITE_TELEMETRY_ALLOW_DEV ?? '').trim().toLowerCase() === 'true';
  if (isLocalhost() && !allowDev) return null;
  return `${baseUrl}/api/telemetry/question-responses`;
}

function installFlushListeners(): void {
  if (listenersInstalled || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  listenersInstalled = true;

  const onPageHide = () => {
    void flushQuestionResponses();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushQuestionResponses();
    }
  };

  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushQuestionResponses();
  }, FLUSH_DEBOUNCE_MS);
}

/**
 * Flush any buffered learner question response counts to the zero-PII aggregate endpoint.
 * Never throws; network errors are silently ignored.
 */
export async function flushQuestionResponses(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingCount <= 0) return;

  const endpoint = getEndpointUrl();
  if (!endpoint) {
    pendingCount = 0;
    pendingCorrect = 0;
    return;
  }

  const count = Math.min(pendingCount, MAX_BATCH_COUNT);
  const correctCount = Math.min(Math.max(0, pendingCorrect), count);
  pendingCount -= count;
  pendingCorrect = Math.max(0, pendingCorrect - correctCount);

  for (const entry of seenEntries.values()) {
    entry.flushed = true;
  }

  try {
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count, correctCount }),
      keepalive: true,
    });
  } catch {
    // Best-effort anonymous counter; never disrupt user study flow.
  }

  if (pendingCount > 0) {
    scheduleFlush();
  }
}

/**
 * Record a single unique question response within a Learners-view attempt/session.
 * Changing the selected option for the same `(attemptKey, questionId)` only counts once;
 * if changed before flushing, `correctCount` is updated accordingly.
 */
export function recordQuestionResponse(
  attemptKey: string,
  questionId: string,
  isCorrect = false,
): void {
  if (getAppMode() !== 'learner') return;
  if (!attemptKey || !questionId) return;
  const endpoint = getEndpointUrl();
  if (!endpoint) return;

  const key = `${attemptKey}:${questionId}`;
  const existing = seenEntries.get(key);
  if (existing) {
    if (!existing.flushed && existing.isCorrect !== isCorrect) {
      pendingCorrect += isCorrect ? 1 : -1;
      existing.isCorrect = isCorrect;
    }
    return;
  }

  if (seenEntries.size >= MAX_SEEN_KEYS) {
    seenEntries.clear();
  }
  seenEntries.set(key, { flushed: false, isCorrect });
  pendingCount += 1;
  if (isCorrect) {
    pendingCorrect += 1;
  }

  installFlushListeners();
  if (pendingCount >= MAX_BATCH_COUNT) {
    void flushQuestionResponses();
  } else {
    scheduleFlush();
  }
}

/** Test helper to clear in-memory counter state between unit tests. */
export function resetQuestionResponseCounterForTests(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  seenEntries.clear();
  pendingCount = 0;
  pendingCorrect = 0;
}

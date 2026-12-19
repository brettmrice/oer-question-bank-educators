import { memo, useEffect, useState } from 'react';

export interface QueryStatusLabelProps {
  mode: 'explore' | 'search';
  isRunning: boolean;
  startedAt: number | null;
  completedMs: number | null;
  runId: number;
}

/**
 * Isolated elapsed-time status label for active DuckDB / semantic queries so
 * live timer ticks never re-render the root App component.
 */
export const QueryStatusLabel = memo(function QueryStatusLabel({
  mode,
  isRunning,
  startedAt,
  completedMs,
  runId,
}: QueryStatusLabelProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isRunning || startedAt === null) {
      setElapsedMs(0);
      return;
    }

    setElapsedMs(performance.now() - startedAt);
    const intervalId = window.setInterval(() => {
      setElapsedMs(performance.now() - startedAt);
    }, 40);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [isRunning, startedAt, runId]);

  let statusLabel: string | null = null;
  if (mode === 'explore') {
    if (isRunning) {
      statusLabel = `Loading… ${(elapsedMs / 1000).toFixed(2)}s`;
    } else if (completedMs !== null) {
      statusLabel = `Loaded in ${(completedMs / 1000).toFixed(1)}s`;
    }
  } else {
    if (isRunning) {
      statusLabel = `Searching… ${(elapsedMs / 1000).toFixed(2)}s`;
    } else if (completedMs !== null) {
      statusLabel = `Search Complete in ${(completedMs / 1000).toFixed(1)}s`;
    }
  }

  if (!statusLabel) {
    return null;
  }

  return (
    <span className="text-xs tabular-nums text-[var(--text-secondary)]">
      {statusLabel}
    </span>
  );
});

import React, { useSyncExternalStore } from 'react';
import { Clock } from 'lucide-react';
import { formatDeliveryClock } from '@/components/AssessmentDeliveryShell';
import { Badge } from '@/components/ui/primitives';
import {
  estimateAbilityTrajectoryEAP,
  thetaToScaledScore,
} from '@/lib/adaptiveEngine';
import type { AdaptiveAttemptItemRecord } from '@/lib/db';
import { cn } from '@/lib/utils';
import type { AdaptiveQuizConfig } from '@/types/question';

export type ViewStage = 'setup' | 'running' | 'review' | 'report';
export type SetupPane = 'config' | 'history';
export type HistorySubView = 'list' | 'stats';

export const formatClock = formatDeliveryClock;

export function createAttemptId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `cat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface AdaptiveClockSnapshot {
  elapsedSeconds: number;
  remainingSeconds: number | null;
}

export function createAdaptiveClockStore() {
  let snapshot: AdaptiveClockSnapshot = { elapsedSeconds: 0, remainingSeconds: null };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (elapsedSeconds: number, remainingSeconds: number | null) => {
      if (
        snapshot.elapsedSeconds === elapsedSeconds &&
        snapshot.remainingSeconds === remainingSeconds
      ) {
        return;
      }
      snapshot = { elapsedSeconds, remainingSeconds };
      for (const listener of listeners) listener();
    },
  };
}

export type AdaptiveClockStore = ReturnType<typeof createAdaptiveClockStore>;

export const AdaptiveClockBadge = React.memo(function AdaptiveClockBadge({
  store,
  mode,
  suffix,
}: {
  store: AdaptiveClockStore;
  mode: 'remaining' | 'elapsed';
  suffix?: string;
}) {
  const { elapsedSeconds, remainingSeconds } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );

  if (mode === 'remaining' && remainingSeconds !== null) {
    const timerWarnClass =
      remainingSeconds <= 300
        ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
        : remainingSeconds <= 900
          ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
          : '';
    return (
      <Badge variant="outline" className={cn('font-mono text-xs', timerWarnClass)}>
        <Clock className="h-3.5 w-3.5" />
        {formatClock(remainingSeconds)}
        {suffix ?? ''}
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="font-mono text-xs">
      <Clock className="h-3.5 w-3.5" />
      {formatClock(elapsedSeconds)}
      {suffix ?? ''}
    </Badge>
  );
});

/** Recompute EAP ability trajectory across all answered items in order (O(121 * M)). */
export function recomputeTrajectory(
  items: AdaptiveAttemptItemRecord[],
  config: AdaptiveQuizConfig,
  treatUnansweredAsIncorrectBeforeIndex?: number,
): {
  items: AdaptiveAttemptItemRecord[];
  theta: number;
  se: number;
} {
  const responses: Array<{ b: number; correct: boolean }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.selectedOption !== null && item.isCorrect !== null) {
      responses.push({ b: item.b, correct: item.isCorrect });
    } else if (
      treatUnansweredAsIncorrectBeforeIndex !== undefined &&
      i <= treatUnansweredAsIncorrectBeforeIndex
    ) {
      responses.push({ b: item.b, correct: false });
    }
  }
  const trajectory = estimateAbilityTrajectoryEAP(responses);

  let latestTheta = 0;
  let latestSe = 1.25;
  let trajIdx = 0;

  const updated = items.map((item, idx) => {
    const countsForTrajectory =
      (item.selectedOption !== null && item.isCorrect !== null) ||
      (treatUnansweredAsIncorrectBeforeIndex !== undefined &&
        idx <= treatUnansweredAsIncorrectBeforeIndex);
    if (countsForTrajectory) {
      const est = trajectory[trajIdx];
      trajIdx += 1;
      latestTheta = est.theta;
      latestSe = est.se;
    }
    const scaled = thetaToScaledScore(
      latestTheta,
      latestSe,
      config.scaleSlope,
      config.passingScore,
    );
    return {
      ...item,
      thetaAfter: latestTheta,
      seAfter: latestSe,
      scaledAfter: scaled.score,
      ciLowAfter: scaled.ciLow,
      ciHighAfter: scaled.ciHigh,
    };
  });

  return { items: updated, theta: latestTheta, se: latestSe };
}

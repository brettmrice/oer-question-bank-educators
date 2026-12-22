import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface StatsBarsIconProps {
  hovered: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export interface StatsBarsFrame {
  heights: [number, number, number];
  sparkleOpacity: number;
}

export const STATS_BARS_REST: StatsBarsFrame = {
  heights: [7, 11.5, 16],
  sparkleOpacity: 0,
};

const CYCLE_MS = 2400;
const SHUFFLE_END_MS = 1000;
const LOCK_END_MS = 1650;

const LOCKED_HEIGHTS: [number, number, number] = [6.5, 11.5, 17];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function computeStatsBarsFrame(elapsedMs: number): StatsBarsFrame {
  const t = ((elapsedMs % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;

  if (t < SHUFFLE_END_MS) {
    const p = t / SHUFFLE_END_MS;
    const h1 = 9.5 + Math.sin(p * Math.PI * 4) * 5.2;
    const h2 = 10.5 + Math.sin(p * Math.PI * 4 + 2.1) * 5.5;
    const h3 = 10 + Math.sin(p * Math.PI * 4 + 4.2) * 5.8;
    return {
      heights: [
        Math.max(3.5, Math.min(16.5, h1)),
        Math.max(3.5, Math.min(16.5, h2)),
        Math.max(3.5, Math.min(16.5, h3)),
      ],
      sparkleOpacity: 0,
    };
  }

  if (t < LOCK_END_MS) {
    const local = t - SHUFFLE_END_MS;
    const duration = LOCK_END_MS - SHUFFLE_END_MS;

    // Starting heights at the end of shuffle (p = 1)
    const start1 = Math.max(3.5, Math.min(16.5, 9.5 + Math.sin(Math.PI * 4) * 5.2));
    const start2 = Math.max(3.5, Math.min(16.5, 10.5 + Math.sin(Math.PI * 4 + 2.1) * 5.5));
    const start3 = Math.max(3.5, Math.min(16.5, 10 + Math.sin(Math.PI * 4 + 4.2) * 5.8));

    const p1 = easeOutBack(clamp01(local / (duration * 0.65)));
    const p2 = easeOutBack(clamp01((local - duration * 0.14) / (duration * 0.68)));
    const p3 = easeOutBack(clamp01((local - duration * 0.28) / (duration * 0.72)));

    const h1 = Math.max(3, Math.min(17.5, lerp(start1, LOCKED_HEIGHTS[0], p1)));
    const h2 = Math.max(3, Math.min(17.5, lerp(start2, LOCKED_HEIGHTS[1], p2)));
    const h3 = Math.max(3, Math.min(17.5, lerp(start3, LOCKED_HEIGHTS[2], p3)));

    const sparkleT = clamp01((local - duration * 0.55) / (duration * 0.45));
    const sparkleOpacity = Math.sin(sparkleT * Math.PI);

    return {
      heights: [h1, h2, h3],
      sparkleOpacity,
    };
  }

  const holdP = clamp01((t - LOCK_END_MS) / (CYCLE_MS - LOCK_END_MS));
  const subtleFade = Math.max(0, 1 - holdP * 2.2);
  return {
    heights: [...LOCKED_HEIGHTS] as [number, number, number],
    sparkleOpacity: subtleFade * 0.35,
  };
}

export function StatsBarsIcon({
  hovered,
  disabled = false,
  className,
  style,
}: StatsBarsIconProps): React.ReactElement {
  const [frame, setFrame] = useState<StatsBarsFrame>(STATS_BARS_REST);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);

  useEffect(() => {
    const cancel = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      startTimeRef.current = null;
    };

    if (!hovered || disabled || prefersReducedMotion()) {
      cancel();
      setFrame(STATS_BARS_REST);
      return cancel;
    }

    const tick = (now: number) => {
      if (startTimeRef.current === null) {
        startTimeRef.current = now;
      }
      setFrame(computeStatsBarsFrame(now - startTimeRef.current));
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return cancel;
  }, [hovered, disabled]);

  const [h1, h2, h3] = frame.heights;
  const baselineY = 20;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('shrink-0', className)}
      style={style}
    >
      {/* Baseline */}
      <line x1="3" y1={baselineY} x2="21" y2={baselineY} />
      {/* 3 animated bars */}
      <line x1="6.5" y1={baselineY} x2="6.5" y2={Number((baselineY - h1).toFixed(2))} />
      <line x1="12" y1={baselineY} x2="12" y2={Number((baselineY - h2).toFixed(2))} />
      <line x1="17.5" y1={baselineY} x2="17.5" y2={Number((baselineY - h3).toFixed(2))} />
      {/* Peak highlight dot when locking into staircase */}
      {frame.sparkleOpacity > 0.01 && (
        <circle
          cx="17.5"
          cy="1.75"
          r="1.15"
          fill="currentColor"
          stroke="none"
          opacity={Number(frame.sparkleOpacity.toFixed(2))}
        />
      )}
    </svg>
  );
}

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface MyQuizzesClipboardIconProps {
  hovered: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

export interface ChecklistRowState {
  check: number;
  line: number;
}

const CHECK_DURATION_MS = 950;
const PAUSE_DURATION_MS = 950;
const REVERSE_DURATION_MS = 420;
const HOVER_SCALE = 1.24;
const CHECK_PATH_LEN = 4.4;
const ROW_WINDOWS: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.36],
  [0.28, 0.64],
  [0.56, 0.92],
];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Computes normalized check and line animation progress in [0, 1]
 * for each of the three clipboard rows given overall progress in [0, 1].
 */
export function getChecklistRowStates(progress: number): [
  ChecklistRowState,
  ChecklistRowState,
  ChecklistRowState,
] {
  const p = clamp01(progress);
  const states = ROW_WINDOWS.map(([start, end]) => {
    const local = clamp01((p - start) / (end - start));
    const eased = easeOutCubic(local);
    return {
      check: eased,
      line: eased,
    };
  });
  return [states[0], states[1], states[2]];
}

const REST_STATES = getChecklistRowStates(0);

const ROW_GEOMETRY = [
  {
    dotD: 'M 8 10.5 h 0.01',
    checkD: 'M 7.1 10.6 l 0.95 0.95 l 1.75 -1.9',
    lineD: 'M 11.2 10.5 h 5.3',
  },
  {
    dotD: 'M 8 14 h 0.01',
    checkD: 'M 7.1 14.1 l 0.95 0.95 l 1.75 -1.9',
    lineD: 'M 11.2 14 h 5.3',
  },
  {
    dotD: 'M 8 17.5 h 0.01',
    checkD: 'M 7.1 17.6 l 0.95 0.95 l 1.75 -1.9',
    lineD: 'M 11.2 17.5 h 5.3',
  },
] as const;

export function MyQuizzesClipboardIcon({
  hovered,
  isSelected = false,
  disabled = false,
  active = true,
  className,
}: MyQuizzesClipboardIconProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dotRefs = useRef<Array<SVGPathElement | null>>([null, null, null]);
  const checkRefs = useRef<Array<SVGPathElement | null>>([null, null, null]);
  const lineRefs = useRef<Array<SVGPathElement | null>>([null, null, null]);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  const enabled = active && !disabled && !prefersReducedMotion;

  const animStateRef = useRef({
    hovered: false,
    enabled: false,
    phase: 'idle' as 'idle' | 'checking' | 'paused' | 'reversing',
    progress: 0,
    scale: 1,
    lastFrameTime: 0,
    pauseTimerId: null as number | null,
    rafId: null as number | null,
  });

  const controlsRef = useRef<{
    startCheck: () => void;
    clearPauseTimer: () => void;
    ensureRafRunning: () => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const applyProgress = (progress: number) => {
      const rows = getChecklistRowStates(progress);
      rows.forEach((row, idx) => {
        const dotEl = dotRefs.current[idx];
        const checkEl = checkRefs.current[idx];
        const lineEl = lineRefs.current[idx];

        if (dotEl) {
          const dotOpacity = 1 - clamp01(row.check * 2.5);
          dotEl.setAttribute(
            'opacity',
            dotOpacity >= 0.999 ? '1' : dotOpacity <= 0.001 ? '0' : dotOpacity.toFixed(2),
          );
        }

        if (checkEl) {
          const offset = CHECK_PATH_LEN * (1 - row.check);
          checkEl.setAttribute('stroke-dashoffset', offset.toFixed(2));
          checkEl.setAttribute('opacity', row.check > 0.02 ? '1' : '0');
        }

        if (lineEl) {
          const lineOpacity = 0.72 + 0.28 * row.line;
          lineEl.setAttribute('opacity', lineOpacity.toFixed(2));
        }
      });
    };

    const applyScale = (scale: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      if (Math.abs(scale - 1) < 0.004) {
        svg.style.transform = '';
      } else {
        svg.style.transform = `scale(${scale.toFixed(3)})`;
      }
    };

    const clearPauseTimer = () => {
      if (state.pauseTimerId !== null) {
        window.clearTimeout(state.pauseTimerId);
        state.pauseTimerId = null;
      }
    };

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastFrameTime = 0;
    };

    const scheduleNextCycle = () => {
      clearPauseTimer();
      if (!state.enabled || !state.hovered) return;
      state.phase = 'paused';
      state.pauseTimerId = window.setTimeout(() => {
        state.pauseTimerId = null;
        if (!state.enabled || !state.hovered) return;
        state.progress = 0;
        applyProgress(0);
        state.phase = 'checking';
        ensureRafRunning();
      }, PAUSE_DURATION_MS);
    };

    const tick = (now: number) => {
      if (!state.enabled) {
        state.rafId = null;
        state.lastFrameTime = 0;
        return;
      }

      const dt = state.lastFrameTime > 0 ? Math.min(now - state.lastFrameTime, 64) : 16;
      state.lastFrameTime = now;

      const targetScale = state.hovered ? HOVER_SCALE : 1;
      const scaleAlpha = 1 - Math.exp(-dt / 140);
      state.scale += (targetScale - state.scale) * scaleAlpha;
      const scaleSettled = Math.abs(targetScale - state.scale) < 0.004;
      if (scaleSettled) {
        state.scale = targetScale;
      }
      applyScale(state.scale);

      if (state.phase === 'checking') {
        state.progress = Math.min(1, state.progress + dt / CHECK_DURATION_MS);
        applyProgress(state.progress);

        if (state.progress >= 1) {
          state.progress = 1;
          applyProgress(1);
          if (state.hovered && state.enabled) {
            scheduleNextCycle();
          } else {
            state.phase = 'reversing';
          }
        }
      } else if (state.phase === 'reversing') {
        state.progress = Math.max(0, state.progress - dt / REVERSE_DURATION_MS);
        applyProgress(state.progress);

        if (state.progress <= 0) {
          state.progress = 0;
          state.phase = 'idle';
          applyProgress(0);
        }
      }

      if (state.phase === 'checking' || state.phase === 'reversing' || !scaleSettled) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        stopRaf();
      }
    };

    const ensureRafRunning = () => {
      if (state.rafId === null && state.enabled) {
        state.lastFrameTime = 0;
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    const startCheck = () => {
      if (!state.enabled || !state.hovered) return;
      clearPauseTimer();
      state.phase = 'checking';
      ensureRafRunning();
    };

    controlsRef.current = { startCheck, clearPauseTimer, ensureRafRunning };

    if (!enabled) {
      clearPauseTimer();
      stopRaf();
      state.phase = 'idle';
      state.progress = 0;
      state.scale = 1;
      applyProgress(0);
      applyScale(1);
      return;
    }

    return () => {
      clearPauseTimer();
      stopRaf();
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (!enabled || !controlsRef.current) return;

    const { startCheck, clearPauseTimer, ensureRafRunning } = controlsRef.current;
    if (hovered) {
      if (state.phase === 'idle' && state.pauseTimerId === null) {
        state.progress = 0;
        startCheck();
      } else if (state.phase === 'reversing') {
        state.phase = 'checking';
        ensureRafRunning();
      } else {
        ensureRafRunning();
      }
    } else {
      clearPauseTimer();
      if (state.progress > 0 || state.phase === 'paused' || state.phase === 'checking') {
        state.phase = 'reversing';
      }
      ensureRafRunning();
    }
  }, [hovered, enabled]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-selected={isSelected ? 'true' : undefined}
      className={cn('lucide lucide-clipboard-list origin-center overflow-visible', className)}
    >
      <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      {ROW_GEOMETRY.map((row, idx) => (
        <g key={row.dotD}>
          <path
            ref={(el) => {
              dotRefs.current[idx] = el;
            }}
            d={row.dotD}
            opacity={1 - clamp01(REST_STATES[idx].check * 2.5)}
          />
          <path
            ref={(el) => {
              checkRefs.current[idx] = el;
            }}
            d={row.checkD}
            strokeDasharray={CHECK_PATH_LEN}
            strokeDashoffset={CHECK_PATH_LEN}
            opacity="0"
          />
          <path
            ref={(el) => {
              lineRefs.current[idx] = el;
            }}
            d={row.lineD}
            opacity="0.72"
          />
        </g>
      ))}
    </svg>
  );
}

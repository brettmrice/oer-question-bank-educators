import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface ExploreBookIconProps {
  hovered: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

const FLIP_DURATION_MS = 1250;
const FLIP_PAUSE_MIN_MS = 950;
const FLIP_PAUSE_RANGE_MS = 1150;
const REVERSE_THRESHOLD_MS = 180;
const HOVER_SCALE = 1.3;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function fmt(value: number): string {
  return value.toFixed(2);
}

/**
 * Computes the SVG path and opacity for a turning page sweeping from the
 * right side of the open book over the spine to the left side.
 */
export function getTurningPagePath(progress: number): { d: string; opacity: number } {
  const raw = clamp01(progress);
  const eased = easeInOutCubic(raw);

  const tipX = lerp(21.5, 2.5, eased);
  const arcLift = Math.sin(eased * Math.PI);
  const tipTopY = 3.5 - arcLift * 2.1;
  const tipBotY = 17.5 - arcLift * 1.9;

  // Smooth quadratic curl control points anchored to spine (12, 7) and (12, 21)
  const topCtrlX = lerp(12, tipX, 0.55);
  const topCtrlY = lerp(7, tipTopY, 0.5) - arcLift * 1.1;
  const sideCtrlX = tipX + (eased < 0.5 ? 0.9 : -0.9) * arcLift;
  const sideCtrlY = (tipTopY + tipBotY) / 2;
  const botCtrlX = lerp(tipX, 12, 0.45);
  const botCtrlY = lerp(tipBotY, 21, 0.5) - arcLift * 0.9;

  const d =
    `M 12 7 ` +
    `Q ${fmt(topCtrlX)} ${fmt(topCtrlY)} ${fmt(tipX)} ${fmt(tipTopY)} ` +
    `Q ${fmt(sideCtrlX)} ${fmt(sideCtrlY)} ${fmt(tipX)} ${fmt(tipBotY)} ` +
    `Q ${fmt(botCtrlX)} ${fmt(botCtrlY)} 12 21 Z`;

  if (raw <= 0 || raw >= 1) {
    return { d, opacity: 0 };
  }

  return { d, opacity: 1 };
}

const REST_PAGE = getTurningPagePath(0);

export function ExploreBookIcon({
  hovered,
  isSelected = false,
  disabled = false,
  active = true,
  className,
}: ExploreBookIconProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pageGroupRef = useRef<SVGGElement | null>(null);
  const pageFillRef = useRef<SVGPathElement | null>(null);
  const pageRef = useRef<SVGPathElement | null>(null);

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
    phase: 'idle' as 'idle' | 'flipping' | 'reversing',
    progress: 0,
    scale: 1,
    lastFrameTime: 0,
    pauseTimerId: null as number | null,
    rafId: null as number | null,
  });

  const controlsRef = useRef<{
    startFlip: () => void;
    clearPauseTimer: () => void;
    ensureRafRunning: () => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const applyPageProgress = (progress: number) => {
      const { d, opacity } = getTurningPagePath(progress);
      pageFillRef.current?.setAttribute('d', d);
      pageRef.current?.setAttribute('d', d);
      pageGroupRef.current?.setAttribute('opacity', String(opacity));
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

    const scheduleNextFlip = () => {
      clearPauseTimer();
      if (!state.enabled || !state.hovered) return;
      const pauseMs = FLIP_PAUSE_MIN_MS + Math.random() * FLIP_PAUSE_RANGE_MS;
      state.pauseTimerId = window.setTimeout(() => {
        state.pauseTimerId = null;
        if (!state.enabled || !state.hovered) return;
        startFlip();
      }, pauseMs);
    };

    const tick = (now: number) => {
      if (!state.enabled) {
        state.rafId = null;
        state.lastFrameTime = 0;
        return;
      }

      const dt = state.lastFrameTime > 0 ? Math.min(now - state.lastFrameTime, 50) : 16;
      state.lastFrameTime = now;

      // Smoothly ease hover scale toward 1.3 (hovered) or 1.0 (at rest)
      const targetScale = state.hovered ? HOVER_SCALE : 1;
      const scaleAlpha = 1 - Math.exp(-dt / 140);
      state.scale += (targetScale - state.scale) * scaleAlpha;
      const scaleSettled = Math.abs(targetScale - state.scale) < 0.004;
      if (scaleSettled) {
        state.scale = targetScale;
      }
      applyScale(state.scale);

      if (state.phase === 'flipping') {
        state.progress = Math.min(1, state.progress + dt / FLIP_DURATION_MS);
        applyPageProgress(state.progress);

        if (state.progress >= 1) {
          state.progress = 0;
          state.phase = 'idle';
          applyPageProgress(0);
          if (state.hovered && state.enabled) {
            scheduleNextFlip();
          }
        }
      } else if (state.phase === 'reversing') {
        state.progress = Math.max(0, state.progress - dt / (FLIP_DURATION_MS * 0.6));
        applyPageProgress(state.progress);

        if (state.progress <= 0) {
          state.progress = 0;
          state.phase = 'idle';
          applyPageProgress(0);
        }
      }

      if (state.phase !== 'idle' || !scaleSettled) {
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

    const startFlip = () => {
      if (!state.enabled || !state.hovered) return;
      clearPauseTimer();
      state.phase = 'flipping';
      state.progress = 0;
      ensureRafRunning();
    };

    controlsRef.current = { startFlip, clearPauseTimer, ensureRafRunning };

    if (!enabled) {
      clearPauseTimer();
      stopRaf();
      state.phase = 'idle';
      state.progress = 0;
      state.scale = 1;
      applyPageProgress(0);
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

    const { startFlip, clearPauseTimer, ensureRafRunning } = controlsRef.current;
    if (hovered) {
      if (state.phase === 'idle' && state.pauseTimerId === null) {
        startFlip();
      } else if (state.phase === 'reversing') {
        state.phase = 'flipping';
        ensureRafRunning();
      } else {
        ensureRafRunning();
      }
    } else {
      clearPauseTimer();
      if (state.phase === 'flipping') {
        const elapsedApprox = state.progress * FLIP_DURATION_MS;
        if (elapsedApprox < REVERSE_THRESHOLD_MS) {
          state.phase = 'reversing';
        }
        // Otherwise let the current flip finish gracefully to progress = 1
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
      className={cn('lucide lucide-book-open origin-center overflow-visible', className)}
    >
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
      <g ref={pageGroupRef} opacity={REST_PAGE.opacity}>
        <path ref={pageFillRef} d={REST_PAGE.d} fill="var(--bg-surface)" stroke="none" />
        <path
          ref={pageRef}
          d={REST_PAGE.d}
          fill={isSelected ? 'var(--cream-surface-hover)' : 'var(--cream-surface-soft)'}
        />
      </g>
    </svg>
  );
}

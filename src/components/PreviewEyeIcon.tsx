import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface PreviewEyeIconProps {
  hovered: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

const MAX_PUPIL_X = 2.4;
const MAX_PUPIL_Y = 1.3;
const INITIAL_BLINK_DELAY_MS = 300;
const BLINK_CLOSE_MS = 75;
const BLINK_HOLD_MS = 95;
const BLINK_TOTAL_MS = 200;
const DOUBLE_BLINK_CHANCE = 0.22;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function formatCoord(value: number): string {
  return value.toFixed(2);
}

/**
 * Computes SVG path strings for the upper lid, lower lid, and almond clip region
 * given a blink closure progress in [0, 1].
 */
export function getLidPaths(closeProgress: number): {
  upper: string;
  lower: string;
  clip: string;
} {
  const t = clamp01(closeProgress);

  const upperOuterY = lerp(6.3, 13.2, t);
  const upperInnerY = lerp(5.0, 13.6, t);
  const lowerOuterY = lerp(17.7, 13.2, t);
  const lowerInnerY = lerp(19.0, 13.6, t);

  const uo = formatCoord(upperOuterY);
  const ui = formatCoord(upperInnerY);
  const lo = formatCoord(lowerOuterY);
  const li = formatCoord(lowerInnerY);

  const upper = `M 2.06 12 C 4.9 ${uo} 8.4 ${ui} 12 ${ui} C 15.6 ${ui} 19.1 ${uo} 21.94 12`;
  const lower = `M 2.06 12 C 4.9 ${lo} 8.4 ${li} 12 ${li} C 15.6 ${li} 19.1 ${lo} 21.94 12`;
  const clip = `${upper} C 19.1 ${lo} 15.6 ${li} 12 ${li} C 8.4 ${li} 4.9 ${lo} 2.06 12 Z`;

  return { upper, lower, clip };
}

function getBlinkProgress(elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  if (elapsedMs < BLINK_CLOSE_MS) {
    return easeInOutQuad(elapsedMs / BLINK_CLOSE_MS);
  }
  if (elapsedMs < BLINK_HOLD_MS) {
    return 1;
  }
  if (elapsedMs < BLINK_TOTAL_MS) {
    const reopenT = (elapsedMs - BLINK_HOLD_MS) / (BLINK_TOTAL_MS - BLINK_HOLD_MS);
    return 1 - easeOutCubic(reopenT);
  }
  return 0;
}

const INITIAL_PATHS = getLidPaths(0);

export function PreviewEyeIcon({
  hovered,
  disabled = false,
  active = true,
  className,
}: PreviewEyeIconProps) {
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const upperLidRef = useRef<SVGPathElement | null>(null);
  const lowerLidRef = useRef<SVGPathElement | null>(null);
  const clipPathRef = useRef<SVGPathElement | null>(null);
  const pupilRef = useRef<SVGCircleElement | null>(null);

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
    isBlinking: false,
    blinkStartTime: 0,
    isSecondOfDouble: false,
    blinkTimerId: null as number | null,
    rafId: null as number | null,
    lastFrameTime: 0,
    currentX: 0,
    currentY: 0,
    targetX: 0,
    targetY: 0,
  });

  const helpersRef = useRef<{
    clearBlinkTimer: () => void;
    scheduleNextBlink: (delayMs: number, isSecondOfDouble: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const applyLidProgress = (progress: number) => {
      const { upper, lower, clip } = getLidPaths(progress);
      upperLidRef.current?.setAttribute('d', upper);
      lowerLidRef.current?.setAttribute('d', lower);
      clipPathRef.current?.setAttribute('d', clip);
    };

    const applyPupilOffset = (x: number, y: number) => {
      if (!pupilRef.current) return;
      if (x === 0 && y === 0) {
        pupilRef.current.removeAttribute('transform');
      } else {
        pupilRef.current.setAttribute('transform', `translate(${x.toFixed(3)} ${y.toFixed(3)})`);
      }
    };

    const clearBlinkTimer = () => {
      if (state.blinkTimerId !== null) {
        window.clearTimeout(state.blinkTimerId);
        state.blinkTimerId = null;
      }
    };

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastFrameTime = 0;
    };

    const tick = (now: number) => {
      if (!state.enabled) {
        state.rafId = null;
        return;
      }

      const dt = state.lastFrameTime > 0 ? now - state.lastFrameTime : 16;
      state.lastFrameTime = now;

      // Update blink animation
      if (state.isBlinking) {
        const elapsed = now - state.blinkStartTime;
        if (elapsed >= BLINK_TOTAL_MS) {
          state.isBlinking = false;
          applyLidProgress(0);
          if (state.hovered && state.enabled) {
            const shouldDoubleBlink =
              !state.isSecondOfDouble && Math.random() < DOUBLE_BLINK_CHANCE;
            if (shouldDoubleBlink) {
              const gapMs = 110 + Math.random() * 60;
              scheduleNextBlink(gapMs, true);
            } else {
              const pauseMs = 1500 + Math.random() * 2500;
              scheduleNextBlink(pauseMs, false);
            }
          }
        } else {
          applyLidProgress(getBlinkProgress(elapsed));
        }
      }

      // Smoothly ease pupil toward target
      const alpha = 1 - Math.exp(-Math.min(dt, 50) / 55);
      state.currentX += (state.targetX - state.currentX) * alpha;
      state.currentY += (state.targetY - state.currentY) * alpha;

      const dx = Math.abs(state.targetX - state.currentX);
      const dy = Math.abs(state.targetY - state.currentY);
      const pupilSettled = dx < 0.01 && dy < 0.01;

      if (pupilSettled) {
        state.currentX = state.targetX;
        state.currentY = state.targetY;
      }
      applyPupilOffset(state.currentX, state.currentY);

      if (state.isBlinking || !pupilSettled) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        state.rafId = null;
        state.lastFrameTime = 0;
      }
    };

    const ensureRafRunning = () => {
      if (state.rafId === null && state.enabled) {
        state.lastFrameTime = 0;
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    const scheduleNextBlink = (delayMs: number, isSecondOfDouble: boolean) => {
      clearBlinkTimer();
      if (!state.enabled || !state.hovered) return;
      state.blinkTimerId = window.setTimeout(() => {
        state.blinkTimerId = null;
        if (!state.enabled || !state.hovered) return;
        state.isBlinking = true;
        state.blinkStartTime = performance.now();
        state.isSecondOfDouble = isSecondOfDouble;
        ensureRafRunning();
      }, delayMs);
    };

    helpersRef.current = { clearBlinkTimer, scheduleNextBlink };

    if (!enabled) {
      clearBlinkTimer();
      stopRaf();
      state.isBlinking = false;
      state.isSecondOfDouble = false;
      state.currentX = 0;
      state.targetX = 0;
      state.currentY = 0;
      state.targetY = 0;
      applyLidProgress(0);
      applyPupilOffset(0, 0);
      return;
    }

    // Pupil tracking listeners
    const handleMouseMove = (event: MouseEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const dx = event.clientX - centerX;
      const dy = event.clientY - centerY;
      const dist = Math.hypot(dx, dy);

      if (dist === 0) {
        state.targetX = 0;
        state.targetY = 0;
      } else {
        const strength = 1 - Math.exp(-dist / 24);
        const nx = dx / dist;
        const ny = dy / dist;
        state.targetX = nx * MAX_PUPIL_X * strength;
        state.targetY = ny * MAX_PUPIL_Y * strength;
      }
      ensureRafRunning();
    };

    const recenterPupil = () => {
      state.targetX = 0;
      state.targetY = 0;
      ensureRafRunning();
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', recenterPupil);
    window.addEventListener('blur', recenterPupil);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', recenterPupil);
      window.removeEventListener('blur', recenterPupil);
      clearBlinkTimer();
      stopRaf();
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (!enabled || !helpersRef.current) return;

    const { clearBlinkTimer, scheduleNextBlink } = helpersRef.current;
    if (hovered) {
      if (!state.isBlinking && state.blinkTimerId === null) {
        scheduleNextBlink(INITIAL_BLINK_DELAY_MS, false);
      }
    } else {
      // Unhovered: cancel future blinks, but let an in-progress blink finish gracefully
      clearBlinkTimer();
      state.isSecondOfDouble = false;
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
      className={cn('lucide lucide-eye', className)}
    >
      <defs>
        <clipPath id={clipId}>
          <path ref={clipPathRef} d={INITIAL_PATHS.clip} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <circle ref={pupilRef} cx="12" cy="12" r="3" />
      </g>
      <path ref={upperLidRef} d={INITIAL_PATHS.upper} />
      <path ref={lowerLidRef} d={INITIAL_PATHS.lower} />
    </svg>
  );
}

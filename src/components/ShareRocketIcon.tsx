import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface ShareRocketIconProps {
  hovered: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

export interface CycleTrajectory {
  direction: 1 | -1;
  arcY: number;
  exitDx: number;
}

export interface RocketFrame {
  dx: number;
  dy: number;
  angleDeg: number;
  flameScale: number;
  flameOpacity: number;
  smokeScale: number;
  smokeOpacity: number;
}

const IGNITION_END_MS = 320;
const LAUNCH_END_MS = 920;
const GAP_END_MS = 1570;
const DESCENT_END_MS = 2570;
export const CYCLE_TOTAL_MS = 3850;
export const DEFAULT_EXIT_DX = 72;

const LAUNCH_SMOKE_START_MS = 120;
const LAUNCH_SMOKE_END_MS = 820;
const LANDING_SMOKE_START_MS = 2070;
const LANDING_SMOKE_END_MS = 2920;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function createRandomTrajectory(exitDx = DEFAULT_EXIT_DX): CycleTrajectory {
  return {
    direction: Math.random() < 0.5 ? -1 : 1,
    arcY: 10 + Math.random() * 12,
    exitDx: Math.max(28, exitDx),
  };
}

/**
 * Computes the billowing box-filling/overflowing smoke scale and opacity
 * during the launch and landing windows.
 */
export function getSmokeState(elapsedMs: number): { smokeScale: number; smokeOpacity: number } {
  let p = -1;
  if (elapsedMs > LAUNCH_SMOKE_START_MS && elapsedMs < LAUNCH_SMOKE_END_MS) {
    p = (elapsedMs - LAUNCH_SMOKE_START_MS) / (LAUNCH_SMOKE_END_MS - LAUNCH_SMOKE_START_MS);
  } else if (elapsedMs > LANDING_SMOKE_START_MS && elapsedMs < LANDING_SMOKE_END_MS) {
    p = (elapsedMs - LANDING_SMOKE_START_MS) / (LANDING_SMOKE_END_MS - LANDING_SMOKE_START_MS);
  }

  if (p <= 0 || p >= 1) {
    return { smokeScale: 0, smokeOpacity: 0 };
  }

  const smokeScale = 0.45 + 1.2 * (1 - Math.pow(1 - p, 2.2));
  const smokeOpacity =
    p < 0.22
      ? p / 0.22
      : p < 0.4
        ? 1
        : Math.pow(1 - (p - 0.4) / 0.6, 1.5);

  return { smokeScale, smokeOpacity };
}

/**
 * Computes the arrow translation (`dx`, `dy`), pitch (`angleDeg`), thruster
 * flame state, and billowing smoke state for a single cycle.
 */
export function getRocketFrame(elapsedMs: number, trajectory: CycleTrajectory): RocketFrame {
  if (elapsedMs <= 0 || elapsedMs >= CYCLE_TOTAL_MS) {
    return {
      dx: 0,
      dy: 0,
      angleDeg: 0,
      flameScale: 0,
      flameOpacity: 0,
      smokeScale: 0,
      smokeOpacity: 0,
    };
  }

  const { smokeScale, smokeOpacity } = getSmokeState(elapsedMs);

  // Phase 1: Ignition rumble inside the box + flame buildup
  if (elapsedMs < IGNITION_END_MS) {
    const t = clamp01(elapsedMs / IGNITION_END_MS);
    const dx = Math.sin(elapsedMs * 0.12) * 0.45;
    const dy = Math.cos(elapsedMs * 0.17) * 0.45;
    const flameScale = (0.45 + 0.55 * t) * (0.85 + 0.25 * Math.sin(elapsedMs * 0.19));
    const flameOpacity = clamp01(t / 0.25);
    return { dx, dy, angleDeg: 0, flameScale, flameOpacity, smokeScale, smokeOpacity };
  }

  // Phase 2: Curved rocket launch to the right edge of the button (no fade-out)
  if (elapsedMs < LAUNCH_END_MS) {
    const t = clamp01((elapsedMs - IGNITION_END_MS) / (LAUNCH_END_MS - IGNITION_END_MS));
    const progress = Math.pow(t, 2.35);
    const dx = trajectory.exitDx * progress;
    const dy = trajectory.direction * trajectory.arcY * Math.pow(progress, 1.45);
    const angleDeg =
      progress === 0
        ? 0
        : Math.atan2(
            trajectory.direction * trajectory.arcY * 1.45 * Math.pow(progress, 0.45),
            trajectory.exitDx,
          ) *
          (180 / Math.PI);
    const flameScale = 1.05 + 0.28 * Math.sin(elapsedMs * 0.21);
    return { dx, dy, angleDeg, flameScale, flameOpacity: 1, smokeScale, smokeOpacity };
  }

  // Phase 3: Off-edge delay between leaving and re-entering the button
  if (elapsedMs < GAP_END_MS) {
    return {
      dx: trajectory.exitDx + 8,
      dy: trajectory.direction * trajectory.arcY,
      angleDeg: 0,
      flameScale: 0,
      flameOpacity: 0,
      smokeScale,
      smokeOpacity,
    };
  }

  // Phase 4: SpaceX-style controlled retro-burn descent on the opposite curve
  if (elapsedMs < DESCENT_END_MS) {
    const t = clamp01((elapsedMs - GAP_END_MS) / (DESCENT_END_MS - GAP_END_MS));
    const u = Math.pow(1 - t, 3.2);
    const dx = trajectory.exitDx * u;
    const dy = -trajectory.direction * trajectory.arcY * Math.pow(u, 1.45);
    const angleDeg =
      u === 0
        ? 0
        : Math.atan2(
            -trajectory.direction * trajectory.arcY * 1.45 * Math.pow(u, 0.45),
            trajectory.exitDx,
          ) *
          (180 / Math.PI);
    const burnEnvelope =
      t < 0.04 || t >= 0.92
        ? 0
        : t < 0.14
          ? (t - 0.04) / 0.1
          : t > 0.72
            ? (0.92 - t) / 0.2
            : 1;
    const flameScale = burnEnvelope * (0.85 + 0.22 * Math.sin(elapsedMs * 0.2));
    return {
      dx,
      dy,
      angleDeg,
      flameScale,
      flameOpacity: burnEnvelope,
      smokeScale,
      smokeOpacity,
    };
  }

  // Phase 5: Rest hold while landing smoke finishes overflowing and fading out
  return {
    dx: 0,
    dy: 0,
    angleDeg: 0,
    flameScale: 0,
    flameOpacity: 0,
    smokeScale,
    smokeOpacity,
  };
}

export function ShareRocketIcon({
  hovered,
  disabled = false,
  active = true,
  className,
}: ShareRocketIconProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const smokeGroupRef = useRef<SVGGElement | null>(null);
  const arrowGroupRef = useRef<SVGGElement | null>(null);
  const flameGroupRef = useRef<SVGGElement | null>(null);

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

  const animStateRef = useRef<{
    hovered: boolean;
    enabled: boolean;
    isAnimating: boolean;
    cycleStartTime: number;
    trajectory: CycleTrajectory;
    rafId: number | null;
  }>({
    hovered: false,
    enabled: false,
    isAnimating: false,
    cycleStartTime: 0,
    trajectory: { direction: -1, arcY: 14, exitDx: DEFAULT_EXIT_DX },
    rafId: null,
  });

  const startLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const measureExitDx = (): number => {
      const svg = svgRef.current;
      if (!svg) return DEFAULT_EXIT_DX;
      const svgRect = svg.getBoundingClientRect();
      const btnRect = svg.closest('button')?.getBoundingClientRect();
      if (!btnRect || svgRect.width <= 0) return DEFAULT_EXIT_DX;
      return Math.max(28, ((btnRect.right - svgRect.left) / svgRect.width) * 24 + 4);
    };

    const applyFrame = ({
      dx,
      dy,
      angleDeg,
      flameScale,
      flameOpacity,
      smokeScale,
      smokeOpacity,
    }: RocketFrame) => {
      const smokeGroup = smokeGroupRef.current;
      if (smokeGroup) {
        if (smokeOpacity <= 0.001 || smokeScale <= 0.001) {
          smokeGroup.setAttribute('opacity', '0');
          smokeGroup.removeAttribute('transform');
        } else {
          smokeGroup.setAttribute('opacity', smokeOpacity.toFixed(3));
          smokeGroup.setAttribute(
            'transform',
            `translate(7.5 12) scale(${smokeScale.toFixed(3)}) translate(-7.5 -12)`,
          );
        }
      }

      const arrowGroup = arrowGroupRef.current;
      if (arrowGroup) {
        arrowGroup.removeAttribute('opacity');
        if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001 && Math.abs(angleDeg) < 0.001) {
          arrowGroup.removeAttribute('transform');
        } else {
          arrowGroup.setAttribute(
            'transform',
            `translate(${dx.toFixed(3)} ${dy.toFixed(3)}) rotate(${angleDeg.toFixed(2)} 15 12)`,
          );
        }
      }

      const flameGroup = flameGroupRef.current;
      if (flameGroup) {
        if (flameOpacity <= 0.001 || flameScale <= 0.001) {
          flameGroup.setAttribute('opacity', '0');
          flameGroup.removeAttribute('transform');
        } else {
          flameGroup.setAttribute('opacity', flameOpacity.toFixed(3));
          flameGroup.setAttribute(
            'transform',
            `translate(8.5 12) scale(${flameScale.toFixed(3)} ${(0.75 + 0.25 * flameScale).toFixed(3)}) translate(-8.5 -12)`,
          );
        }
      }
    };

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    };

    const restFrame: RocketFrame = {
      dx: 0,
      dy: 0,
      angleDeg: 0,
      flameScale: 0,
      flameOpacity: 0,
      smokeScale: 0,
      smokeOpacity: 0,
    };

    const tick = (now: number) => {
      if (!state.enabled || !state.isAnimating) {
        state.rafId = null;
        return;
      }

      const elapsed = now - state.cycleStartTime;
      if (elapsed >= CYCLE_TOTAL_MS) {
        if (state.hovered && state.enabled) {
          state.cycleStartTime = now;
          state.trajectory = createRandomTrajectory(measureExitDx());
          applyFrame(restFrame);
          state.rafId = window.requestAnimationFrame(tick);
        } else {
          state.isAnimating = false;
          state.rafId = null;
          applyFrame(restFrame);
        }
        return;
      }

      applyFrame(getRocketFrame(elapsed, state.trajectory));
      state.rafId = window.requestAnimationFrame(tick);
    };

    const startCycle = () => {
      if (!state.enabled || state.isAnimating) return;
      state.isAnimating = true;
      state.cycleStartTime = performance.now();
      state.trajectory = createRandomTrajectory(measureExitDx());
      if (state.rafId === null) {
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    startLoopRef.current = startCycle;

    if (!enabled) {
      stopRaf();
      state.isAnimating = false;
      applyFrame(restFrame);
      return;
    }

    if (state.hovered && !state.isAnimating) {
      startCycle();
    }

    return () => {
      stopRaf();
      startLoopRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (hovered && enabled && !state.isAnimating) {
      startLoopRef.current?.();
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
      className={cn('lucide lucide-share overflow-visible', className)}
    >
      <g ref={smokeGroupRef} data-rocket-part="smoke" opacity="0" fill="var(--rocket-smoke)" stroke="none">
        <circle cx="6.5" cy="12" r="3.4" />
        <circle cx="5.5" cy="8.2" r="2.8" />
        <circle cx="5.5" cy="15.8" r="2.8" />
        <circle cx="10.2" cy="8.8" r="3.0" />
        <circle cx="10.2" cy="15.2" r="3.0" />
        <circle cx="12.2" cy="12" r="3.2" />
      </g>
      <path d="M12 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8" />
      <g ref={arrowGroupRef} data-rocket-part="arrow">
        <g ref={flameGroupRef} data-rocket-part="flame" opacity="0">
          <line x1="8" y1="12" x2="2.5" y2="12" stroke="var(--cream-flame-outer)" strokeWidth={2} />
          <line
            x1="8"
            y1="10.8"
            x2="4.5"
            y2="9.6"
            stroke="var(--cream-flame-outer)"
            strokeWidth={1.5}
          />
          <line
            x1="8"
            y1="13.2"
            x2="4.5"
            y2="14.4"
            stroke="var(--cream-flame-outer)"
            strokeWidth={1.5}
          />
          <line
            x1="8.2"
            y1="12"
            x2="5.2"
            y2="12"
            stroke="var(--cream-flame-inner)"
            strokeWidth={1.25}
          />
        </g>
        <polyline points="18 8 22 12 18 16" />
        <line x1="9" y1="12" x2="22" y2="12" />
      </g>
    </svg>
  );
}

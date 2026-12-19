import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface ReturnChevronsIconProps {
  hovered: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onRacingChange?: (racing: boolean) => void;
}

export const BOUNCE_INTRO_MS = 2100;
export const LEFT_SPRINT_END_MS = 900;
export const WRAP_GAP_END_MS = 1140;
export const LAP_ACTIVE_END_MS = 3000;
export const LAP_TOTAL_MS = 3750;
export const DEFAULT_LEFT_EXIT_X = -60;
export const DEFAULT_RIGHT_ENTRY_X = 110;

export const LEAD_HOME_X = 8.5;
export const TRAIL_HOME_X = 15.5;
export const HOME_Y = 12;

export const MIN_SEP_X = 7.0;
export const MIN_SEP_Y = 12.2;

export interface TrackMetrics {
  leftExitX: number;
  rightEntryX: number;
}

export interface LapConfig {
  mode: 'split' | 'same-side';
  leadTakesHigh: boolean;
  swapOnLeftSprint: boolean;
  swapFinish: boolean;
  laneY: number;
  apexShiftLead: number;
  apexShiftTrail: number;
  waveAmp: number;
  midBattleDelta: number;
  leftExitX: number;
  rightEntryX: number;
}

export interface ChevronCarFrame {
  dx: number;
  dy: number;
  angleDeg: number;
  streakOpacity: number;
  streakScale: number;
}

export interface RaceFrame {
  lead: ChevronCarFrame;
  trail: ChevronCarFrame;
}

const REST_CAR: ChevronCarFrame = {
  dx: 0,
  dy: 0,
  angleDeg: 0,
  streakOpacity: 0,
  streakScale: 0,
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createRandomLapConfig(metrics?: TrackMetrics): LapConfig {
  return {
    mode: Math.random() < 0.6 ? 'split' : 'same-side',
    leadTakesHigh: Math.random() < 0.5,
    swapOnLeftSprint: Math.random() < 0.55,
    swapFinish: Math.random() < 0.5,
    laneY: 20 + Math.random() * 5,
    apexShiftLead: (Math.random() - 0.5) * 0.14,
    apexShiftTrail: (Math.random() - 0.5) * 0.14,
    waveAmp: 1.5 + Math.random() * 2.5,
    midBattleDelta: (Math.random() - 0.5) * 16,
    leftExitX: Math.min(-36, metrics?.leftExitX ?? DEFAULT_LEFT_EXIT_X),
    rightEntryX: Math.max(72, metrics?.rightEntryX ?? DEFAULT_RIGHT_ENTRY_X),
  };
}

function enforceNoOverlap(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tieSign: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const ddx = x1 - x2;
  const ddy = y1 - y2;
  const distSq = (ddx / MIN_SEP_X) ** 2 + (ddy / MIN_SEP_Y) ** 2;

  if (distSq >= 1) {
    return { x1, y1, x2, y2 };
  }

  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;

  if (distSq < 1e-6) {
    const halfY = (MIN_SEP_Y / 2) * (tieSign >= 0 ? -1 : 1);
    return {
      x1: midX,
      y1: midY + halfY,
      x2: midX,
      y2: midY - halfY,
    };
  }

  const scale = 1 / Math.sqrt(distSq);
  return {
    x1: midX + (ddx * scale) / 2,
    y1: midY + (ddy * scale) / 2,
    x2: midX - (ddx * scale) / 2,
    y2: midY - (ddy * scale) / 2,
  };
}

function computeRawPairState(
  elapsedMs: number,
  lap: LapConfig,
): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  streakOpacity: number;
  streakScale: number;
} {
  if (elapsedMs <= 0 || elapsedMs >= LAP_ACTIVE_END_MS) {
    return {
      x1: LEAD_HOME_X,
      y1: HOME_Y,
      x2: TRAIL_HOME_X,
      y2: HOME_Y,
      streakOpacity: 0,
      streakScale: 0,
    };
  }

  // Phase 1: Leftward sprint off the left edge with side-by-side battle & optional pass
  if (elapsedMs < LEFT_SPRINT_END_MS) {
    const t = clamp01(elapsedMs / LEFT_SPRINT_END_MS);
    const prog = Math.pow(t, 1.85);

    const leadTargetX = lap.swapOnLeftSprint
      ? LEAD_HOME_X + lap.leftExitX + 5
      : LEAD_HOME_X + lap.leftExitX;
    const trailTargetX = lap.swapOnLeftSprint
      ? LEAD_HOME_X + lap.leftExitX - 4
      : LEAD_HOME_X + lap.leftExitX + 8.5;

    const rawX1 = LEAD_HOME_X + (leadTargetX - LEAD_HOME_X) * prog;
    const rawX2 = TRAIL_HOME_X + (trailTargetX - TRAIL_HOME_X) * prog;

    const passBell = Math.sin(Math.PI * t);
    const laneOffset = lap.swapOnLeftSprint ? 7.5 : 3.5;
    const wave = Math.sin(Math.PI * 2 * t) * lap.waveAmp * passBell;
    const highSign = lap.leadTakesHigh ? -1 : 1;

    const rawY1 = HOME_Y + highSign * laneOffset * passBell + wave;
    const rawY2 = HOME_Y - highSign * laneOffset * passBell - wave;

    const sep = enforceNoOverlap(rawX1, rawY1, rawX2, rawY2, highSign);
    return {
      ...sep,
      streakOpacity: clamp01(t / 0.16),
      streakScale: 0.7 + 0.5 * t,
    };
  }

  // Phase 2: Brief off-edge wrap gap
  if (elapsedMs < WRAP_GAP_END_MS) {
    return {
      x1: LEAD_HOME_X + lap.leftExitX - 18,
      y1: HOME_Y,
      x2: LEAD_HOME_X + lap.leftExitX - 10,
      y2: HOME_Y,
      streakOpacity: 0,
      streakScale: 0,
    };
  }

  // Phase 3: Re-enter from right edge, organic racing lines around text, & photo finish
  const t = clamp01((elapsedMs - WRAP_GAP_END_MS) / (LAP_ACTIVE_END_MS - WRAP_GAP_END_MS));
  const p = 1 - Math.pow(1 - t, 2.05);

  const firstStart = LEAD_HOME_X + lap.rightEntryX;
  const secondStart = LEAD_HOME_X + lap.rightEntryX + 9.5;
  const startX1 = lap.swapOnLeftSprint ? secondStart : firstStart;
  const startX2 = lap.swapOnLeftSprint ? firstStart : secondStart;

  const finishX1 = lap.swapFinish ? TRAIL_HOME_X : LEAD_HOME_X;
  const finishX2 = lap.swapFinish ? LEAD_HOME_X : TRAIL_HOME_X;

  const battleSurge =
    Math.sin(Math.PI * t) * lap.midBattleDelta * (1 - 0.3 * t) * (1 - Math.pow(t, 3));
  const rawX1 = startX1 + (finishX1 - startX1) * p + battleSurge;
  const rawX2 = startX2 + (finishX2 - startX2) * p - battleSurge;

  let rawY1 = HOME_Y;
  let rawY2 = HOME_Y;
  const highSign = lap.leadTakesHigh ? -1 : 1;

  if (t > 0.06 && t < 0.94) {
    const u = clamp01((t - 0.06) / 0.88);
    const u1 = clamp01(u + lap.apexShiftLead * Math.sin(Math.PI * u));
    const u2 = clamp01(u + lap.apexShiftTrail * Math.sin(Math.PI * u));

    const env1 = Math.pow(Math.sin(Math.PI * u1), 1.1);
    const env2 = Math.pow(Math.sin(Math.PI * u2), 1.1);

    const drift1 = Math.sin(Math.PI * 2 * u1) * lap.waveAmp * env1;
    const drift2 = Math.sin(Math.PI * 2 * u2) * lap.waveAmp * env2;

    if (lap.mode === 'split') {
      rawY1 = HOME_Y + highSign * lap.laneY * env1 + drift1;
      rawY2 = HOME_Y - highSign * lap.laneY * env2 - drift2;
    } else {
      const innerMag = 18.5;
      const outerMag = 31.5;
      rawY1 = HOME_Y + highSign * innerMag * env1 + drift1 * 0.6;
      rawY2 = HOME_Y + highSign * outerMag * env2 - drift2 * 0.6;
    }
  }

  const sep = enforceNoOverlap(rawX1, rawY1, rawX2, rawY2, highSign);

  const streakOpacity =
    t < 0.09
      ? t / 0.09
      : t <= 0.82
        ? 1
        : t < 0.95
          ? 1 - (t - 0.82) / 0.13
          : 0;
  const streakScale = 0.65 + 0.55 * streakOpacity;

  return {
    ...sep,
    streakOpacity,
    streakScale,
  };
}

/**
 * Computes the head-to-head racing frame for both individual chevrons at a given
 * elapsed millisecond offset within a single lap, guaranteeing zero overlap.
 */
export function getRaceFrame(elapsedMs: number, lap: LapConfig): RaceFrame {
  if (elapsedMs <= 0 || elapsedMs >= LAP_ACTIVE_END_MS) {
    return { lead: REST_CAR, trail: REST_CAR };
  }

  const cur = computeRawPairState(elapsedMs, lap);

  if (elapsedMs >= LEFT_SPRINT_END_MS && elapsedMs < WRAP_GAP_END_MS) {
    return {
      lead: {
        dx: cur.x1 - LEAD_HOME_X,
        dy: cur.y1 - HOME_Y,
        angleDeg: 0,
        streakOpacity: 0,
        streakScale: 0,
      },
      trail: {
        dx: cur.x2 - TRAIL_HOME_X,
        dy: cur.y2 - HOME_Y,
        angleDeg: 0,
        streakOpacity: 0,
        streakScale: 0,
      },
    };
  }

  const dt = 10;
  const tPrev =
    elapsedMs >= WRAP_GAP_END_MS
      ? Math.max(WRAP_GAP_END_MS, elapsedMs - dt)
      : Math.max(0, elapsedMs - dt);
  const tNext =
    elapsedMs < LEFT_SPRINT_END_MS
      ? Math.min(LEFT_SPRINT_END_MS, elapsedMs + dt)
      : Math.min(LAP_ACTIVE_END_MS, elapsedMs + dt);

  const prev = computeRawPairState(tPrev, lap);
  const next = computeRawPairState(tNext, lap);

  const computeAngle = (vx: number, vy: number) =>
    Math.hypot(vx, vy) < 0.001 ? 0 : clamp(Math.atan2(-vy, -vx) * (180 / Math.PI), -35, 35);

  return {
    lead: {
      dx: cur.x1 - LEAD_HOME_X,
      dy: cur.y1 - HOME_Y,
      angleDeg: computeAngle(next.x1 - prev.x1, next.y1 - prev.y1),
      streakOpacity: cur.streakOpacity,
      streakScale: cur.streakScale,
    },
    trail: {
      dx: cur.x2 - TRAIL_HOME_X,
      dy: cur.y2 - HOME_Y,
      angleDeg: computeAngle(next.x2 - prev.x2, next.y2 - prev.y2),
      streakOpacity: cur.streakOpacity,
      streakScale: cur.streakScale,
    },
  };
}

export function ReturnFinishLine({ visible }: { visible: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-return-finish-line={visible ? 'visible' : 'hidden'}
      style={{
        backgroundImage: 'repeating-conic-gradient(currentColor 0% 25%, transparent 0% 50%)',
        backgroundSize: '6px 6px',
      }}
      className={cn(
        'pointer-events-none absolute left-full top-1/2 ml-2.5 h-[48px] w-[6px] -translate-y-1/2 overflow-hidden rounded-[1px] transition-opacity duration-200',
        visible ? 'opacity-65' : 'opacity-0',
      )}
    />
  );
}

export function ReturnChevronsIcon({
  hovered,
  disabled = false,
  active = true,
  className,
  style,
  onRacingChange,
}: ReturnChevronsIconProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const leadGroupRef = useRef<SVGGElement | null>(null);
  const leadStreakRef = useRef<SVGGElement | null>(null);
  const trailGroupRef = useRef<SVGGElement | null>(null);
  const trailStreakRef = useRef<SVGGElement | null>(null);
  const onRacingChangeRef = useRef(onRacingChange);
  onRacingChangeRef.current = onRacingChange;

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
    isRacing: boolean;
    introTimerId: number | null;
    lapStartTime: number;
    lap: LapConfig;
    rafId: number | null;
  }>({
    hovered: false,
    enabled: false,
    isRacing: false,
    introTimerId: null,
    lapStartTime: 0,
    lap: {
      mode: 'split',
      leadTakesHigh: true,
      swapOnLeftSprint: false,
      swapFinish: false,
      laneY: 22,
      apexShiftLead: 0,
      apexShiftTrail: 0,
      waveAmp: 2,
      midBattleDelta: 0,
      leftExitX: DEFAULT_LEFT_EXIT_X,
      rightEntryX: DEFAULT_RIGHT_ENTRY_X,
    },
    rafId: null,
  });

  const controlsRef = useRef<{
    clearIntroTimer: () => void;
    scheduleRaceAfterIntro: () => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const measureTrackMetrics = (): TrackMetrics => {
      const svg = svgRef.current;
      if (!svg) {
        return { leftExitX: DEFAULT_LEFT_EXIT_X, rightEntryX: DEFAULT_RIGHT_ENTRY_X };
      }
      const svgRect = svg.getBoundingClientRect();
      const btnRect = svg.closest('button')?.getBoundingClientRect();
      if (!btnRect || svgRect.width <= 0) {
        return { leftExitX: DEFAULT_LEFT_EXIT_X, rightEntryX: DEFAULT_RIGHT_ENTRY_X };
      }
      const scale = 24 / svgRect.width;
      const leftExitX = Math.min(-36, (btnRect.left - svgRect.left) * scale - 16);
      const rightEntryX = Math.max(72, (btnRect.right - svgRect.left) * scale + 10);
      return { leftExitX, rightEntryX };
    };

    const applyCar = (
      group: SVGGElement | null,
      streak: SVGGElement | null,
      frame: ChevronCarFrame,
      pivotX: number,
      streakOriginX: number,
    ) => {
      if (group) {
        if (
          Math.abs(frame.dx) < 0.001 &&
          Math.abs(frame.dy) < 0.001 &&
          Math.abs(frame.angleDeg) < 0.001
        ) {
          group.removeAttribute('transform');
        } else {
          group.setAttribute(
            'transform',
            `translate(${frame.dx.toFixed(3)} ${frame.dy.toFixed(3)}) rotate(${frame.angleDeg.toFixed(2)} ${pivotX} 12)`,
          );
        }
      }

      if (streak) {
        if (frame.streakOpacity <= 0.001 || frame.streakScale <= 0.001) {
          streak.setAttribute('opacity', '0');
          streak.removeAttribute('transform');
        } else {
          streak.setAttribute('opacity', frame.streakOpacity.toFixed(3));
          streak.setAttribute(
            'transform',
            `translate(${streakOriginX} 12) scale(${frame.streakScale.toFixed(3)} 1) translate(-${streakOriginX} -12)`,
          );
        }
      }
    };

    const applyRaceFrame = (frame: RaceFrame) => {
      applyCar(leadGroupRef.current, leadStreakRef.current, frame.lead, LEAD_HOME_X, 11.5);
      applyCar(trailGroupRef.current, trailStreakRef.current, frame.trail, TRAIL_HOME_X, 18.5);
    };

    const clearIntroTimer = () => {
      if (state.introTimerId !== null) {
        window.clearTimeout(state.introTimerId);
        state.introTimerId = null;
      }
    };

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    };

    const restRaceFrame: RaceFrame = { lead: REST_CAR, trail: REST_CAR };

    const notifyRacing = (racing: boolean) => {
      if (state.isRacing !== racing) {
        state.isRacing = racing;
        onRacingChangeRef.current?.(racing);
      }
    };

    const tick = (now: number) => {
      if (!state.enabled || !state.isRacing) {
        state.rafId = null;
        return;
      }

      const elapsed = now - state.lapStartTime;
      if (elapsed >= LAP_TOTAL_MS) {
        if (state.hovered && state.enabled) {
          state.lapStartTime = now;
          state.lap = createRandomLapConfig(measureTrackMetrics());
          applyRaceFrame(restRaceFrame);
          state.rafId = window.requestAnimationFrame(tick);
        } else {
          notifyRacing(false);
          state.rafId = null;
          applyRaceFrame(restRaceFrame);
        }
        return;
      }

      applyRaceFrame(getRaceFrame(elapsed, state.lap));
      state.rafId = window.requestAnimationFrame(tick);
    };

    const startLap = () => {
      if (!state.enabled || state.isRacing) return;
      notifyRacing(true);
      state.lapStartTime = performance.now();
      state.lap = createRandomLapConfig(measureTrackMetrics());
      if (state.rafId === null) {
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    const scheduleRaceAfterIntro = () => {
      if (!state.enabled || state.isRacing || state.introTimerId !== null) return;
      state.introTimerId = window.setTimeout(() => {
        state.introTimerId = null;
        if (!state.enabled || !state.hovered) return;
        startLap();
      }, BOUNCE_INTRO_MS);
    };

    controlsRef.current = { clearIntroTimer, scheduleRaceAfterIntro };

    if (!enabled) {
      clearIntroTimer();
      stopRaf();
      notifyRacing(false);
      applyRaceFrame(restRaceFrame);
      return;
    }

    if (state.hovered && !state.isRacing && state.introTimerId === null) {
      scheduleRaceAfterIntro();
    }

    return () => {
      clearIntroTimer();
      stopRaf();
      notifyRacing(false);
      controlsRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (!enabled || !controlsRef.current) return;

    if (hovered) {
      controlsRef.current.scheduleRaceAfterIntro();
    } else {
      // Unhovering during the 3-bounce intro cancels the pending race;
      // an active lap continues gracefully to rest.
      controlsRef.current.clearIntroTimer();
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
      style={style}
      className={cn('lucide lucide-chevrons-left overflow-visible', className)}
    >
      <g ref={leadGroupRef} data-chevron-car="lead">
        <g ref={leadStreakRef} data-chevron-streak="lead" opacity="0">
          <line x1="12.5" y1="9.6" x2="17.5" y2="9.6" stroke="var(--cream-flame-outer)" strokeWidth={1.35} />
          <line x1="11.5" y1="12" x2="16.2" y2="12" stroke="var(--cream-flame-inner)" strokeWidth={1.2} />
          <line x1="12.5" y1="14.4" x2="17.5" y2="14.4" stroke="var(--cream-flame-outer)" strokeWidth={1.35} />
        </g>
        <path d="m11 17-5-5 5-5" />
      </g>
      <g ref={trailGroupRef} data-chevron-car="trail">
        <g ref={trailStreakRef} data-chevron-streak="trail" opacity="0">
          <line x1="19.5" y1="9.6" x2="24.5" y2="9.6" stroke="var(--cream-flame-outer)" strokeWidth={1.35} />
          <line x1="18.5" y1="12" x2="23.2" y2="12" stroke="var(--cream-flame-inner)" strokeWidth={1.2} />
          <line x1="19.5" y1="14.4" x2="24.5" y2="14.4" stroke="var(--cream-flame-outer)" strokeWidth={1.35} />
        </g>
        <path d="m18 17-5-5 5-5" />
      </g>
    </svg>
  );
}

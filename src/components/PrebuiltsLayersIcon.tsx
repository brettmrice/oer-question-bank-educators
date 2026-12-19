import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface PrebuiltsLayersIconProps {
  hovered: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

export interface LayerOffsets {
  topY: number;
  midY: number;
  botY: number;
}

const HOVER_SCALE = 1.22;
const BASE_FAN_OFFSET = 1.75;
const BREATHE_AMPLITUDE = 0.35;
const BREATHE_SPEED = 0.0038;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Computes vertical SVG translation offsets for the three stacked layers
 * given a normalized fan amount in [0, 1] and a breathing phase in radians.
 */
export function getLayerOffsets(fanAmount: number, breathePhase: number): LayerOffsets {
  const fan = easeOutCubic(clamp01(fanAmount));
  if (fan <= 0.002) {
    return { topY: 0, midY: 0, botY: 0 };
  }
  const breathe = Math.sin(breathePhase) * BREATHE_AMPLITUDE * fan;
  const topY = -(BASE_FAN_OFFSET * fan + breathe);
  const midY = 0.2 * Math.sin(breathePhase * 0.85) * fan;
  const botY = BASE_FAN_OFFSET * fan + breathe;
  return { topY, midY, botY };
}

export function PrebuiltsLayersIcon({
  hovered,
  isSelected = false,
  disabled = false,
  active = true,
  className,
}: PrebuiltsLayersIconProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const topLayerRef = useRef<SVGGElement | null>(null);
  const midLayerRef = useRef<SVGGElement | null>(null);
  const botLayerRef = useRef<SVGGElement | null>(null);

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
    fanAmount: 0,
    breathePhase: 0,
    scale: 1,
    lastFrameTime: 0,
    rafId: null as number | null,
  });

  const controlsRef = useRef<{
    ensureRafRunning: () => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const applyLayerGroupTransform = (el: SVGGElement | null, yOffset: number) => {
      if (!el) return;
      if (Math.abs(yOffset) < 0.004) {
        el.removeAttribute('transform');
      } else {
        el.setAttribute('transform', `translate(0, ${yOffset.toFixed(2)})`);
      }
    };

    const applyOffsets = (fanAmount: number, breathePhase: number) => {
      const { topY, midY, botY } = getLayerOffsets(fanAmount, breathePhase);
      applyLayerGroupTransform(topLayerRef.current, topY);
      applyLayerGroupTransform(midLayerRef.current, midY);
      applyLayerGroupTransform(botLayerRef.current, botY);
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

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastFrameTime = 0;
    };

    const tick = (now: number) => {
      if (!state.enabled) {
        stopRaf();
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

      const targetFan = state.hovered ? 1 : 0;
      const fanAlpha = 1 - Math.exp(-dt / 160);
      state.fanAmount += (targetFan - state.fanAmount) * fanAlpha;
      const fanSettled = Math.abs(targetFan - state.fanAmount) < 0.004;
      if (fanSettled) {
        state.fanAmount = targetFan;
      }

      if (state.hovered || state.fanAmount > 0.004) {
        state.breathePhase += dt * BREATHE_SPEED;
      } else {
        state.breathePhase = 0;
      }

      applyOffsets(state.fanAmount, state.breathePhase);

      if (state.hovered || !scaleSettled || !fanSettled) {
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

    controlsRef.current = { ensureRafRunning };

    if (!enabled) {
      stopRaf();
      state.fanAmount = 0;
      state.breathePhase = 0;
      state.scale = 1;
      applyOffsets(0, 0);
      applyScale(1);
      return;
    }

    return () => {
      stopRaf();
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (!enabled || !controlsRef.current) return;
    controlsRef.current.ensureRafRunning();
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
      className={cn('lucide lucide-layers origin-center overflow-visible', className)}
    >
      <g ref={topLayerRef}>
        <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" />
      </g>
      <g ref={midLayerRef}>
        <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
      </g>
      <g ref={botLayerRef}>
        <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />
      </g>
    </svg>
  );
}

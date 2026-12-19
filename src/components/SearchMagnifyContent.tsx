import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface SearchMagnifyContentProps {
  hovered: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

const BASE_TARGET_SCALE = 1.87;
const CLIP_PAD_PX = 20; // matches -inset-5 (1.25rem = 20px)
const ICON_SIZE_PX = 16; // h-4 w-4

export interface LensGeometry {
  lensCenterX: number;
  lensCenterY: number;
  lensRadius: number;
  clipCenterX: number;
  clipCenterY: number;
  textOriginX: number;
  textOriginY: number;
}

/**
 * Computes the exact lens center, inner ring radius, clip-path coordinates,
 * and magnified text transform-origin from the glass transform state.
 */
export function computeLensGeometry(params: {
  slotLeft: number;
  slotTop: number;
  textLeft: number;
  textTop: number;
  tx: number;
  ty: number;
  scale: number;
  rotationDeg: number;
}): LensGeometry {
  const { slotLeft, slotTop, textLeft, textTop, tx, ty, scale, rotationDeg } = params;
  const halfIcon = ICON_SIZE_PX / 2;
  // Lucide Search circle center is (11, 11) in a 24x24 viewBox -> (-1, -1) from center (12, 12)
  const localOffset = (-1 / 24) * ICON_SIZE_PX * scale;
  const rad = (rotationDeg * Math.PI) / 180;
  const rx = localOffset * Math.cos(rad) - localOffset * Math.sin(rad);
  const ry = localOffset * Math.sin(rad) + localOffset * Math.cos(rad);

  const lensCenterX = slotLeft + tx + halfIcon + rx;
  const lensCenterY = slotTop + ty + halfIcon + ry;
  const lensRadius = Math.max(0, (8 / 24) * ICON_SIZE_PX * scale - 0.8);

  return {
    lensCenterX,
    lensCenterY,
    lensRadius,
    clipCenterX: lensCenterX + CLIP_PAD_PX,
    clipCenterY: lensCenterY + CLIP_PAD_PX,
    textOriginX: lensCenterX - textLeft,
    textOriginY: lensCenterY - textTop,
  };
}

/**
 * Picks an organic next waypoint across the "Search" label, alternating
 * between left and right halves so the lens sweeps back and forth naturally.
 */
export function pickNextWaypoint(params: {
  minTx: number;
  maxTx: number;
  goRight: boolean;
  rand?: () => number;
}): { x: number; y: number; dwellMs: number; targetScale: number; nextGoRight: boolean } {
  const { minTx, maxTx, goRight, rand = Math.random } = params;
  const span = Math.max(8, maxTx - minTx);
  const mid = minTx + span * 0.5;
  const x = goRight
    ? mid + rand() * (maxTx - mid)
    : minTx + rand() * (mid - minTx);
  const y = (rand() - 0.5) * 6; // +/- 3px organic vertical drift
  const dwellMs = 300 + rand() * 420;
  const targetScale = 1.72 + rand() * 0.31; // slight in-and-out zoom [1.72, 2.03]
  return {
    x,
    y,
    dwellMs,
    targetScale,
    nextGoRight: !goRight,
  };
}

export function SearchMagnifyContent({
  hovered,
  isSelected: _isSelected = false,
  disabled = false,
  active = true,
  className,
}: SearchMagnifyContentProps) {
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const iconSlotRef = useRef<HTMLSpanElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const lensClipRef = useRef<HTMLSpanElement | null>(null);
  const magnifiedTextRef = useRef<HTMLSpanElement | null>(null);
  const glassRef = useRef<SVGSVGElement | null>(null);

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
    tx: 0,
    ty: 0,
    vx: 0,
    vy: 0,
    scale: 1,
    rot: 0,
    targetX: 0,
    targetY: 0,
    targetScale: BASE_TARGET_SCALE,
    goRight: true,
    dwellUntil: 0,
    hoverStartTime: 0,
    lastFrameTime: 0,
    rafId: null as number | null,
  });

  const controlsRef = useRef<{
    ensureRafRunning: () => void;
    pickInitialTarget: () => void;
  } | null>(null);

  useEffect(() => {
    const state = animStateRef.current;
    state.enabled = enabled;

    const measureLayout = () => {
      const slot = iconSlotRef.current;
      const text = textRef.current;
      const slotLeft = slot ? slot.offsetLeft : 0;
      const slotTop = slot ? slot.offsetTop : 2;
      const textLeft = text && text.offsetWidth > 0 ? text.offsetLeft : slotLeft + 22;
      const textTop = text && text.offsetWidth > 0 ? text.offsetTop : 0;
      const textWidth = text && text.offsetWidth > 0 ? text.offsetWidth : 46;
      return { slotLeft, slotTop, textLeft, textTop, textWidth };
    };

    const applyVisuals = () => {
      const glass = glassRef.current;
      const lensClip = lensClipRef.current;
      const magText = magnifiedTextRef.current;
      const { slotLeft, slotTop, textLeft, textTop } = measureLayout();

      if (glass) {
        if (
          Math.abs(state.tx) < 0.01 &&
          Math.abs(state.ty) < 0.01 &&
          Math.abs(state.scale - 1) < 0.005 &&
          Math.abs(state.rot) < 0.05
        ) {
          glass.style.transform = `translate(${slotLeft}px, ${slotTop}px) scale(1) rotate(0deg)`;
        } else {
          glass.style.transform = `translate(${(slotLeft + state.tx).toFixed(2)}px, ${(slotTop + state.ty).toFixed(2)}px) scale(${state.scale.toFixed(3)}) rotate(${state.rot.toFixed(2)}deg)`;
        }
      }

      const scaleProgress = Math.max(0, Math.min(1, (state.scale - 1) / (BASE_TARGET_SCALE - 1)));
      const text = textRef.current;
      if (lensClip && magText) {
        if (scaleProgress <= 0.01) {
          lensClip.style.opacity = '0';
          lensClip.style.clipPath = 'circle(0px at 0px 0px)';
          if (text) {
            text.style.maskImage = '';
            text.style.webkitMaskImage = '';
          }
        } else {
          const geom = computeLensGeometry({
            slotLeft,
            slotTop,
            textLeft,
            textTop,
            tx: state.tx,
            ty: state.ty,
            scale: state.scale,
            rotationDeg: state.rot,
          });
          lensClip.style.opacity = '1';
          lensClip.style.clipPath = `circle(${geom.lensRadius.toFixed(2)}px at ${geom.clipCenterX.toFixed(2)}px ${geom.clipCenterY.toFixed(2)}px)`;
          magText.style.left = `${textLeft + CLIP_PAD_PX}px`;
          magText.style.top = `${textTop + CLIP_PAD_PX}px`;
          magText.style.transformOrigin = `${geom.textOriginX.toFixed(2)}px ${geom.textOriginY.toFixed(2)}px`;
          magText.style.transform = `scale(${state.scale.toFixed(3)})`;
          if (text) {
            const mask = `radial-gradient(circle at ${geom.textOriginX.toFixed(2)}px ${geom.textOriginY.toFixed(2)}px, transparent ${geom.lensRadius.toFixed(2)}px, black ${(geom.lensRadius + 0.5).toFixed(2)}px)`;
            text.style.maskImage = mask;
            text.style.webkitMaskImage = mask;
          }
        }
      }
    };

    const stopRaf = () => {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastFrameTime = 0;
    };

    const getSweepBounds = () => {
      const { slotLeft, textLeft, textWidth } = measureLayout();
      const minTx = textLeft - slotLeft + 1;
      const maxTx = textLeft - slotLeft + textWidth - 7;
      return { minTx, maxTx: Math.max(minTx + 10, maxTx) };
    };

    const pickInitialTarget = () => {
      const { minTx, maxTx } = getSweepBounds();
      const wp = pickNextWaypoint({
        minTx,
        maxTx,
        goRight: true,
      });
      state.targetX = wp.x;
      state.targetY = wp.y;
      state.targetScale = wp.targetScale;
      state.goRight = wp.nextGoRight;
      state.dwellUntil = 0;
      state.hoverStartTime = performance.now();
    };

    const tick = (now: number) => {
      if (!state.enabled) {
        state.rafId = null;
        state.lastFrameTime = 0;
        return;
      }

      const dt = state.lastFrameTime > 0 ? Math.min(now - state.lastFrameTime, 50) : 16;
      state.lastFrameTime = now;

      const elapsed = state.hoverStartTime > 0 ? Math.max(0, now - state.hoverStartTime) : 0;
      const breathingScale = state.hovered ? Math.sin(elapsed * 0.0021) * 0.07 : 0;
      const swayX = state.hovered ? Math.sin(elapsed * 0.0017) * 1.2 : 0;
      const swayY = state.hovered ? Math.cos(elapsed * 0.0023) * 1.1 : 0;

      const targetScale = state.hovered ? state.targetScale + breathingScale : 1;
      const targetX = state.hovered ? state.targetX + swayX : 0;
      const targetY = state.hovered ? state.targetY + swayY : 0;

      const posAlpha = 1 - Math.exp(-dt / (state.hovered ? 340 : 140));
      const scaleAlpha = 1 - Math.exp(-dt / (state.hovered ? 220 : 120));

      const prevX = state.tx;
      const prevY = state.ty;
      state.tx += (targetX - state.tx) * posAlpha;
      state.ty += (targetY - state.ty) * posAlpha;
      state.scale += (targetScale - state.scale) * scaleAlpha;

      const dtSec = Math.max(dt / 1000, 0.001);
      state.vx = (state.tx - prevX) / dtSec;
      state.vy = (state.ty - prevY) / dtSec;

      const targetRot = state.hovered
        ? Math.max(-8, Math.min(8, state.vx * 0.045))
        : 0;
      const rotAlpha = 1 - Math.exp(-dt / 180);
      state.rot += (targetRot - state.rot) * rotAlpha;

      if (state.hovered) {
        const distToTarget = Math.hypot(state.targetX - state.tx, state.targetY - state.ty);
        if (distToTarget < 2.4) {
          if (state.dwellUntil === 0) {
            const { minTx, maxTx } = getSweepBounds();
            const wp = pickNextWaypoint({
              minTx,
              maxTx,
              goRight: state.goRight,
            });
            state.dwellUntil = now + wp.dwellMs;
            if (wp.dwellMs <= 10) {
              state.targetX = wp.x;
              state.targetY = wp.y;
              state.targetScale = wp.targetScale;
              state.goRight = wp.nextGoRight;
              state.dwellUntil = 0;
            }
          } else if (now >= state.dwellUntil) {
            const { minTx, maxTx } = getSweepBounds();
            const wp = pickNextWaypoint({
              minTx,
              maxTx,
              goRight: state.goRight,
            });
            state.targetX = wp.x;
            state.targetY = wp.y;
            state.targetScale = wp.targetScale;
            state.goRight = wp.nextGoRight;
            state.dwellUntil = 0;
          }
        }
        applyVisuals();
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        const settled =
          Math.abs(state.tx) < 0.05 &&
          Math.abs(state.ty) < 0.05 &&
          Math.abs(state.scale - 1) < 0.005 &&
          Math.abs(state.rot) < 0.1;

        if (settled) {
          state.tx = 0;
          state.ty = 0;
          state.vx = 0;
          state.vy = 0;
          state.scale = 1;
          state.rot = 0;
          state.dwellUntil = 0;
          applyVisuals();
          stopRaf();
          return;
        }

        applyVisuals();
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    const ensureRafRunning = () => {
      if (state.rafId === null && state.enabled) {
        state.lastFrameTime = 0;
        state.rafId = window.requestAnimationFrame(tick);
      }
    };

    controlsRef.current = { ensureRafRunning, pickInitialTarget };

    if (!enabled) {
      stopRaf();
      state.tx = 0;
      state.ty = 0;
      state.vx = 0;
      state.vy = 0;
      state.scale = 1;
      state.rot = 0;
      state.dwellUntil = 0;
      applyVisuals();
      return;
    }

    applyVisuals();

    return () => {
      stopRaf();
    };
  }, [enabled]);

  useEffect(() => {
    const state = animStateRef.current;
    state.hovered = hovered;
    if (!enabled || !controlsRef.current) return;

    if (hovered) {
      controlsRef.current.pickInitialTarget();
      controlsRef.current.ensureRafRunning();
    } else {
      state.dwellUntil = 0;
      controlsRef.current.ensureRafRunning();
    }
  }, [hovered, enabled]);

  return (
    <span
      ref={containerRef}
      className={cn('relative inline-flex items-center justify-center gap-1.5', className)}
    >
      <span ref={iconSlotRef} className="relative h-4 w-4 shrink-0" aria-hidden="true" />
      <span ref={textRef} className="relative inline-block select-none">
        Search
      </span>

      {/* Magnified lens overlay: scaled text clipped to the lens ring (base text is masked out inside the circle) */}
      <span
        ref={lensClipRef}
        aria-hidden="true"
        className="pointer-events-none absolute -inset-5 overflow-hidden select-none"
        style={{ opacity: 0, clipPath: 'circle(0px at 0px 0px)' }}
      >
        <span
          ref={magnifiedTextRef}
          className="pointer-events-none absolute whitespace-nowrap select-none"
        >
          Search
        </span>
      </span>

      {/* Floating magnifying glass */}
      <svg
        ref={glassRef}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="lucide lucide-search pointer-events-none absolute left-0 top-0 h-4 w-4 shrink-0 origin-center"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
    </span>
  );
}

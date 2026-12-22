import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface IndicatorState {
  rect: IndicatorRect | null;
  animated: boolean;
}

function rectsEqual(a: IndicatorRect | null, b: IndicatorRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

export interface UseSlidingIndicatorResult<T extends HTMLElement = HTMLDivElement> {
  containerRef: React.RefObject<T | null>;
  setItemRef: (key: string | number) => (el: HTMLElement | null) => void;
  indicatorStyle: React.CSSProperties | null;
  isAnimated: boolean;
  hasIndicator: boolean;
}

export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>(
  activeKey: string | number | null,
  layoutDeps: readonly unknown[] = [],
): UseSlidingIndicatorResult<T> {
  const containerRef = useRef<T | null>(null);
  const itemRefs = useRef<Map<string | number, HTMLElement>>(new Map());
  const refCallbacks = useRef<Map<string | number, (el: HTMLElement | null) => void>>(new Map());
  const prevActiveKeyRef = useRef<string | number | null>(null);

  const [state, setState] = useState<IndicatorState>({
    rect: null,
    animated: false,
  });

  const setItemRef = useCallback((key: string | number) => {
    let cb = refCallbacks.current.get(key);
    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) {
          itemRefs.current.set(key, el);
        } else {
          itemRefs.current.delete(key);
        }
      };
      refCallbacks.current.set(key, cb);
    }
    return cb;
  }, []);

  const updateState = useCallback((nextRect: IndicatorRect | null, nextAnimated: boolean) => {
    setState((prev) => {
      if (rectsEqual(prev.rect, nextRect) && prev.animated === nextAnimated) {
        return prev;
      }
      return { rect: nextRect, animated: nextAnimated };
    });
  }, []);

  useLayoutEffect(() => {
    const measure = (allowAnimation: boolean) => {
      if (activeKey === null) {
        prevActiveKeyRef.current = null;
        updateState(null, false);
        return;
      }

      const activeEl = itemRefs.current.get(activeKey);
      if (!activeEl) {
        updateState(null, false);
        return;
      }

      const width = activeEl.offsetWidth;
      const height = activeEl.offsetHeight;
      if (width === 0 && height === 0) {
        updateState(null, false);
        return;
      }

      const nextRect: IndicatorRect = {
        left: activeEl.offsetLeft,
        top: activeEl.offsetTop,
        width,
        height,
      };

      const shouldAnimate =
        allowAnimation && prevActiveKeyRef.current !== null && prevActiveKeyRef.current !== activeKey;

      prevActiveKeyRef.current = activeKey;
      updateState(nextRect, shouldAnimate);
    };

    measure(true);

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => {
      measure(false);
    });

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    if (activeKey !== null) {
      const activeEl = itemRefs.current.get(activeKey);
      if (activeEl) {
        observer.observe(activeEl);
      }
    }

    return () => {
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, updateState, ...layoutDeps]);

  const indicatorStyle = useMemo<React.CSSProperties | null>(() => {
    if (!state.rect) return null;
    return {
      width: `${state.rect.width}px`,
      height: `${state.rect.height}px`,
      transform: `translate3d(${state.rect.left}px, ${state.rect.top}px, 0)`,
    };
  }, [state.rect]);

  return {
    containerRef,
    setItemRef,
    indicatorStyle,
    isAnimated: state.animated,
    hasIndicator: indicatorStyle !== null,
  };
}

export interface SlidingPillIndicatorProps {
  style: React.CSSProperties | null;
  animated: boolean;
  className?: string;
}

export function SlidingPillIndicator({
  style,
  animated,
  className,
}: SlidingPillIndicatorProps): React.ReactElement | null {
  if (!style) return null;

  return (
    <span
      aria-hidden="true"
      data-sliding-indicator="true"
      style={style}
      className={cn(
        'pointer-events-none absolute top-0 left-0 z-0 sliding-pill-indicator',
        animated && 'sliding-pill-indicator-animated',
        className,
      )}
    />
  );
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface OverflowBlurScrollAreaProps {
  children: React.ReactNode;
  className?: string;
  scrollClassName?: string;
  contentClassName?: string;
  fadeClassName?: string;
  fadeSurface?: 'primary' | 'surface';
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScrollAreaClick?: React.MouseEventHandler<HTMLDivElement>;
}

/**
 * Scrollable container that renders blurred top/bottom edge indicators
 * whenever content overflows above or below the visible viewport.
 */
export function OverflowBlurScrollArea({
  children,
  className,
  scrollClassName,
  contentClassName,
  fadeClassName = 'h-8',
  fadeSurface = 'primary',
  scrollRef: externalScrollRef,
  onScrollAreaClick,
}: OverflowBlurScrollAreaProps) {
  const internalScrollRef = useRef<HTMLDivElement>(null);
  const scrollRef = externalScrollRef ?? internalScrollRef;
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const nextUp = scrollTop > 1;
    const nextDown = scrollTop + clientHeight < scrollHeight - 1;
    setCanScrollUp((prev) => (prev === nextUp ? prev : nextUp));
    setCanScrollDown((prev) => (prev === nextDown ? prev : nextDown));
  }, [scrollRef]);

  const handleScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      updateOverflow();
    });
  }, [updateOverflow]);

  useEffect(() => {
    updateOverflow();
    const scrollEl = scrollRef.current;
    const contentEl = contentRef.current;

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateOverflow);
      return () => {
        window.removeEventListener('resize', updateOverflow);
        if (scrollRafRef.current !== null) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
      };
    }

    const observer = new ResizeObserver(() => {
      updateOverflow();
    });
    if (scrollEl) observer.observe(scrollEl);
    if (contentEl) observer.observe(contentEl);

    return () => {
      observer.disconnect();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [updateOverflow, scrollRef]);

  const topFadeSurfaceClass =
    fadeSurface === 'surface'
      ? 'from-[var(--bg-surface)] via-[var(--bg-surface)]/70 to-transparent'
      : 'from-[var(--bg-primary)] via-[var(--bg-primary)]/70 to-transparent';
  const bottomFadeSurfaceClass =
    fadeSurface === 'surface'
      ? 'from-[var(--bg-surface)] via-[var(--bg-surface)]/70 to-transparent'
      : 'from-[var(--bg-primary)] via-[var(--bg-primary)]/70 to-transparent';

  return (
    <div className={cn('relative min-h-0', className)}>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onClick={onScrollAreaClick}
        className={cn('h-full w-full overflow-y-auto', scrollClassName)}
      >
        <div ref={contentRef} className={contentClassName}>
          {children}
        </div>
      </div>

      {canScrollUp && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b',
            topFadeSurfaceClass,
            fadeClassName,
          )}
        />
      )}
      {canScrollDown && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t',
            bottomFadeSurfaceClass,
            fadeClassName,
          )}
        />
      )}
    </div>
  );
}

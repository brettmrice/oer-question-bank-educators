import React, { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';

interface BoxMetrics {
  left: number;
  top: number;
  width: number;
  height: number;
}

const metricsMap = new Map<HTMLElement, BoxMetrics>();

function setElementMetrics(el: HTMLElement, metrics: BoxMetrics): void {
  metricsMap.set(el, metrics);
}

function SegmentedHarness({
  initial = 'a',
  assignMetrics = false,
}: {
  initial?: 'a' | 'b';
  assignMetrics?: boolean;
}): React.ReactElement {
  const [selected, setSelected] = useState<'a' | 'b'>(initial);
  const slider = useSlidingIndicator(selected);

  return (
    <div ref={slider.containerRef} className="relative inline-flex">
      <SlidingPillIndicator
        style={slider.indicatorStyle}
        animated={slider.isAnimated}
        className="rounded-lg bg-[var(--cream-icon-surface)]"
      />
      <button
        ref={(el) => {
          if (el && assignMetrics) {
            setElementMetrics(el, { left: 4, top: 4, width: 80, height: 32 });
          }
          slider.setItemRef('a')(el);
        }}
        type="button"
        onClick={() => setSelected('a')}
      >
        Alpha
      </button>
      <button
        ref={(el) => {
          if (el && assignMetrics) {
            setElementMetrics(el, { left: 88, top: 4, width: 100, height: 32 });
          }
          slider.setItemRef('b')(el);
        }}
        type="button"
        onClick={() => setSelected('b')}
      >
        Beta
      </button>
    </div>
  );
}

describe('SlidingIndicator', () => {
  const originalOffsetLeft = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft');
  const originalOffsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
  const originalOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const originalResizeObserver = globalThis.ResizeObserver;

  let resizeCallback: ResizeObserverCallback | null = null;

  beforeEach(() => {
    metricsMap.clear();
    resizeCallback = null;

    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
      configurable: true,
      get(this: HTMLElement) {
        return metricsMap.get(this)?.left ?? 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get(this: HTMLElement) {
        return metricsMap.get(this)?.top ?? 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return metricsMap.get(this)?.width ?? 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return metricsMap.get(this)?.height ?? 0;
      },
    });

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    if (originalOffsetLeft) {
      Object.defineProperty(HTMLElement.prototype, 'offsetLeft', originalOffsetLeft);
    }
    if (originalOffsetTop) {
      Object.defineProperty(HTMLElement.prototype, 'offsetTop', originalOffsetTop);
    }
    if (originalOffsetWidth) {
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', originalOffsetWidth);
    }
    if (originalOffsetHeight) {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalOffsetHeight);
    }
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('does not render the indicator when layout dimensions are 0x0', () => {
    const { container } = render(<SegmentedHarness assignMetrics={false} />);
    expect(container.querySelector('[data-sliding-indicator="true"]')).toBeNull();
  });

  it('snaps into place on initial mount without animation, then slides on selection change', async () => {
    const user = userEvent.setup();
    const { container } = render(<SegmentedHarness assignMetrics={true} />);

    const indicator = container.querySelector('[data-sliding-indicator="true"]') as HTMLElement;
    expect(indicator).toBeInTheDocument();
    expect(indicator).not.toHaveClass('sliding-pill-indicator-animated');
    expect(indicator.style.width).toBe('80px');
    expect(indicator.style.height).toBe('32px');
    expect(indicator.style.transform).toMatch(/^translate3d\(4px,\s*4px,\s*0(px)?\)$/);

    await user.click(screen.getByRole('button', { name: 'Beta' }));
    expect(indicator).toHaveClass('sliding-pill-indicator-animated');
    expect(indicator.style.width).toBe('100px');
    expect(indicator.style.height).toBe('32px');
    expect(indicator.style.transform).toMatch(/^translate3d\(88px,\s*4px,\s*0(px)?\)$/);
  });

  it('snaps without animation when ResizeObserver fires with updated geometry', async () => {
    const user = userEvent.setup();
    const { container } = render(<SegmentedHarness assignMetrics={true} />);

    const betaButton = screen.getByRole('button', { name: 'Beta' });
    await user.click(betaButton);

    const indicator = container.querySelector('[data-sliding-indicator="true"]') as HTMLElement;
    expect(indicator).toHaveClass('sliding-pill-indicator-animated');

    setElementMetrics(betaButton, { left: 12, top: 44, width: 120, height: 36 });
    expect(resizeCallback).not.toBeNull();
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });

    expect(indicator).not.toHaveClass('sliding-pill-indicator-animated');
    expect(indicator.style.width).toBe('120px');
    expect(indicator.style.height).toBe('36px');
    expect(indicator.style.transform).toMatch(/^translate3d\(12px,\s*44px,\s*0(px)?\)$/);
  });
});

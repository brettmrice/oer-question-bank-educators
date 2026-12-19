import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExploreBookIcon, getTurningPagePath } from '@/components/ExploreBookIcon';

const REST_PAGE = getTurningPagePath(0);

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const group = svg!.querySelector('g');
  expect(group).not.toBeNull();
  const groupPaths = group!.querySelectorAll('path');
  expect(groupPaths.length).toBe(2);
  return {
    svg: svg!,
    turningGroup: group!,
    pageUnderlay: groupPaths[0],
    turningPage: groupPaths[1],
  };
}

describe('ExploreBookIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes expected boundary and mid-flip turning page paths', () => {
    expect(getTurningPagePath(0).opacity).toBe(0);
    expect(getTurningPagePath(1).opacity).toBe(0);

    // Turning page is fully opaque (no transparency) throughout the turn
    expect(getTurningPagePath(0.05).opacity).toBe(1);
    expect(getTurningPagePath(0.95).opacity).toBe(1);

    const mid = getTurningPagePath(0.5);
    expect(mid.opacity).toBe(1);
    expect(mid.d).not.toBe(REST_PAGE.d);
  });

  it('renders open book SVG with aria-hidden="true", solid underlay fill, and hidden turning page at rest', () => {
    const { container } = render(<ExploreBookIcon hovered={false} />);
    const { svg, turningGroup, pageUnderlay, turningPage } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg.style.transform).toBe('');
    expect(turningGroup).toHaveAttribute('opacity', '0');
    expect(turningPage).toHaveAttribute('d', REST_PAGE.d);
    expect(pageUnderlay).toHaveAttribute('fill', 'var(--bg-surface)');
    expect(pageUnderlay).toHaveAttribute('stroke', 'none');
  });

  it('scales up 30% and turns pages with randomized delay while hovered, then settles smoothly on unhover', () => {
    // Pause = 950 + 0.5 * 1150 = 1525ms
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { container, rerender } = render(<ExploreBookIcon hovered={true} />);
    const { svg, turningGroup, pageUnderlay, turningPage } = getSvgParts(container);

    // Advance partway through the 1250ms flip
    act(() => {
      vi.advanceTimersByTime(550);
    });

    const scaleMatch = /scale\(([\d.]+)\)/.exec(svg.style.transform);
    expect(scaleMatch).not.toBeNull();
    expect(Number(scaleMatch![1])).toBeGreaterThan(1.15);
    expect(Number(scaleMatch![1])).toBeLessThanOrEqual(1.3);

    expect(turningGroup).toHaveAttribute('opacity', '1');
    expect(turningPage.getAttribute('d')).not.toBe(REST_PAGE.d);
    expect(pageUnderlay.getAttribute('d')).toBe(turningPage.getAttribute('d'));

    // Finish the first flip -> rests during the 1525ms randomized pause
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(turningGroup).toHaveAttribute('opacity', '0');

    // Still resting partway through the pause
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(turningGroup).toHaveAttribute('opacity', '0');

    // Crosses 1525ms pause -> second flip starts
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(turningGroup).toHaveAttribute('opacity', '1');

    // Unhover mid-flip and let both page turn and scale settle back to rest
    rerender(<ExploreBookIcon hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(turningGroup).toHaveAttribute('opacity', '0');
    expect(turningPage).toHaveAttribute('d', REST_PAGE.d);
    expect(svg.style.transform).toBe('');

    // Advancing further keeps it at rest (no idle loop)
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(turningGroup).toHaveAttribute('opacity', '0');
    expect(svg.style.transform).toBe('');
  });

  it('stays static when disabled, inactive, or prefers-reduced-motion is enabled', () => {
    const disabledRender = render(<ExploreBookIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(disabledParts.turningGroup).toHaveAttribute('opacity', '0');
    expect(disabledParts.svg.style.transform).toBe('');
    disabledRender.unmount();

    const inactiveRender = render(<ExploreBookIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(inactiveParts.turningGroup).toHaveAttribute('opacity', '0');
    expect(inactiveParts.svg.style.transform).toBe('');
    inactiveRender.unmount();

    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      const reducedRender = render(<ExploreBookIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(reducedParts.turningGroup).toHaveAttribute('opacity', '0');
      expect(reducedParts.svg.style.transform).toBe('');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

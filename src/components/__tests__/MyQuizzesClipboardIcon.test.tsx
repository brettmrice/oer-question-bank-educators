import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getChecklistRowStates,
  MyQuizzesClipboardIcon,
} from '@/components/MyQuizzesClipboardIcon';

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const rowGroups = Array.from(svg!.querySelectorAll('g'));
  expect(rowGroups.length).toBe(3);

  const rows = rowGroups.map((group) => {
    const paths = group.querySelectorAll('path');
    expect(paths.length).toBe(3);
    return {
      dot: paths[0],
      check: paths[1],
      line: paths[2],
    };
  });

  return {
    svg: svg!,
    rows,
  };
}

describe('MyQuizzesClipboardIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes expected boundary and staggered mid-animation row states', () => {
    const rest = getChecklistRowStates(0);
    expect(rest.every((r) => r.check === 0 && r.line === 0)).toBe(true);

    const mid = getChecklistRowStates(0.42);
    expect(mid[0].check).toBe(1);
    expect(mid[1].check).toBeGreaterThan(0);
    expect(mid[1].check).toBeLessThan(1);
    expect(mid[2].check).toBe(0);

    const complete = getChecklistRowStates(1);
    expect(complete.every((r) => r.check === 1 && r.line === 1)).toBe(true);
  });

  it('renders clipboard SVG with aria-hidden="true" and static rest rows', () => {
    const { container } = render(<MyQuizzesClipboardIcon hovered={false} />);
    const { svg, rows } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg.style.transform).toBe('');

    for (const row of rows) {
      expect(row.dot).toHaveAttribute('opacity', '1');
      expect(row.check).toHaveAttribute('opacity', '0');
    }
  });

  it('scales up and sequentially checks off rows while hovered, then settles smoothly on unhover', () => {
    const { container, rerender } = render(<MyQuizzesClipboardIcon hovered={true} />);
    const { svg, rows } = getSvgParts(container);

    // Advance partway through the 950ms check cycle (~450ms: row 0 checked, row 1 checking, row 2 still rest)
    act(() => {
      vi.advanceTimersByTime(450);
    });

    const scaleMatch = /scale\(([\d.]+)\)/.exec(svg.style.transform);
    expect(scaleMatch).not.toBeNull();
    expect(Number(scaleMatch![1])).toBeGreaterThan(1.1);
    expect(Number(scaleMatch![1])).toBeLessThanOrEqual(1.24);

    expect(rows[0].check).toHaveAttribute('opacity', '1');
    expect(Number(rows[0].check.getAttribute('stroke-dashoffset'))).toBe(0);
    expect(rows[2].check).toHaveAttribute('opacity', '0');

    // Finish the check cycle -> all 3 rows checked
    act(() => {
      vi.advanceTimersByTime(600);
    });
    for (const row of rows) {
      expect(row.check).toHaveAttribute('opacity', '1');
      expect(Number(row.check.getAttribute('stroke-dashoffset'))).toBe(0);
    }

    // Unhover and let both checkmarks and scale settle back to rest
    rerender(<MyQuizzesClipboardIcon hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(svg.style.transform).toBe('');
    for (const row of rows) {
      expect(row.dot).toHaveAttribute('opacity', '1');
      expect(row.check).toHaveAttribute('opacity', '0');
    }

    // Advancing further keeps it at rest (no idle loop)
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(svg.style.transform).toBe('');
    for (const row of rows) {
      expect(row.check).toHaveAttribute('opacity', '0');
    }
  });

  it('stays static when disabled, inactive, or prefers-reduced-motion is enabled', () => {
    const disabledRender = render(<MyQuizzesClipboardIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(disabledParts.svg.style.transform).toBe('');
    expect(disabledParts.rows[0].check).toHaveAttribute('opacity', '0');
    disabledRender.unmount();

    const inactiveRender = render(<MyQuizzesClipboardIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(inactiveParts.svg.style.transform).toBe('');
    expect(inactiveParts.rows[0].check).toHaveAttribute('opacity', '0');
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
      const reducedRender = render(<MyQuizzesClipboardIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(reducedParts.svg.style.transform).toBe('');
      expect(reducedParts.rows[0].check).toHaveAttribute('opacity', '0');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

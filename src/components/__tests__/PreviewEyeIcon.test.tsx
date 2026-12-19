import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PreviewEyeIcon, getLidPaths } from '@/components/PreviewEyeIcon';

const OPEN_PATHS = getLidPaths(0);

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const paths = svg!.querySelectorAll('path');
  // paths[0] = clipPath path, paths[1] = upper lid, paths[2] = lower lid
  const clipPath = paths[0];
  const upperLid = paths[1];
  const lowerLid = paths[2];
  const pupil = svg!.querySelector('circle');
  expect(clipPath).toBeDefined();
  expect(upperLid).toBeDefined();
  expect(lowerLid).toBeDefined();
  expect(pupil).not.toBeNull();
  return {
    svg: svg!,
    clipPath,
    upperLid,
    lowerLid,
    pupil: pupil!,
  };
}

function parsePupilTransform(pupil: SVGCircleElement): { x: number; y: number } {
  const transform = pupil.getAttribute('transform');
  if (!transform) return { x: 0, y: 0 };
  const match = /translate\(([-\d.]+)\s+([-\d.]+)\)/.exec(transform);
  if (!match) return { x: 0, y: 0 };
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe('PreviewEyeIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders open eye SVG with aria-hidden="true" and centered pupil', () => {
    const { container } = render(<PreviewEyeIcon hovered={false} />);
    const { svg, upperLid, lowerLid, pupil } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(upperLid).toHaveAttribute('d', OPEN_PATHS.upper);
    expect(lowerLid).toHaveAttribute('d', OPEN_PATHS.lower);
    expect(pupil.getAttribute('transform')).toBeNull();
  });

  it('waits ~300ms after hover before blinking, animates lids, and schedules subsequent blinks', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // no double-blink; pause = 1500 + 0.5*2500 = 2750ms
    const { container } = render(<PreviewEyeIcon hovered={true} />);
    const { upperLid, lowerLid } = getSvgParts(container);

    // Before 300ms initial delay, eye remains open
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(upperLid).toHaveAttribute('d', OPEN_PATHS.upper);

    // Cross 300ms delay and advance into the blink (~80ms into blink -> near closed)
    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(upperLid.getAttribute('d')).not.toBe(OPEN_PATHS.upper);
    expect(lowerLid.getAttribute('d')).not.toBe(OPEN_PATHS.lower);

    // Finish the 200ms blink -> eye returns open
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(upperLid).toHaveAttribute('d', OPEN_PATHS.upper);

    // Advance past the 2750ms pause into the next blink
    act(() => {
      vi.advanceTimersByTime(2830);
    });
    expect(upperLid.getAttribute('d')).not.toBe(OPEN_PATHS.upper);
  });

  it('gracefully finishes an in-progress blink on unhover without scheduling further blinks', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { container, rerender } = render(<PreviewEyeIcon hovered={true} />);
    const { upperLid } = getSvgParts(container);

    // Trigger initial blink and advance partway through closing (e.g. 300 + 60ms)
    act(() => {
      vi.advanceTimersByTime(360);
    });
    const midBlinkPath = upperLid.getAttribute('d');
    expect(midBlinkPath).not.toBe(OPEN_PATHS.upper);

    // Unhover mid-blink
    rerender(<PreviewEyeIcon hovered={false} />);
    expect(upperLid.getAttribute('d')).toBe(midBlinkPath);

    // Advance enough for the in-progress 200ms blink to finish opening
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(upperLid).toHaveAttribute('d', OPEN_PATHS.upper);

    // Advance well past any possible next-blink pause -> stays open
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(upperLid).toHaveAttribute('d', OPEN_PATHS.upper);
  });

  it('tracks window mousemove within elliptical bounds and recenters on mouseleave and blur', () => {
    const { container } = render(<PreviewEyeIcon hovered={false} />);
    const { svg, pupil } = getSvgParts(container);

    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 100,
      width: 14,
      height: 14,
      right: 114,
      bottom: 114,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });

    // Move cursor far to the bottom-right
    act(() => {
      fireEvent(window, new MouseEvent('mousemove', { clientX: 600, clientY: 400 }));
      vi.advanceTimersByTime(400);
    });

    const moved = parsePupilTransform(pupil);
    expect(moved.x).toBeGreaterThan(0.5);
    expect(moved.y).toBeGreaterThan(0.3);
    expect(Math.abs(moved.x)).toBeLessThanOrEqual(2.4);
    expect(Math.abs(moved.y)).toBeLessThanOrEqual(1.3);

    // Recenter on document mouseleave
    act(() => {
      fireEvent(document, new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(500);
    });
    expect(pupil.getAttribute('transform')).toBeNull();

    // Move cursor up-left, then recenter on window blur
    act(() => {
      fireEvent(window, new MouseEvent('mousemove', { clientX: 10, clientY: 10 }));
      vi.advanceTimersByTime(400);
    });
    const movedUpLeft = parsePupilTransform(pupil);
    expect(movedUpLeft.x).toBeLessThan(-0.5);
    expect(movedUpLeft.y).toBeLessThan(-0.3);

    act(() => {
      fireEvent(window, new Event('blur'));
      vi.advanceTimersByTime(500);
    });
    expect(pupil.getAttribute('transform')).toBeNull();
  });

  it('disables blinking and pupil tracking when disabled, inactive, or prefers-reduced-motion is set', () => {
    const setupRect = (svg: SVGSVGElement) => {
      vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
        left: 100,
        top: 100,
        width: 14,
        height: 14,
        right: 114,
        bottom: 114,
        x: 100,
        y: 100,
        toJSON: () => ({}),
      });
    };

    // 1. disabled={true}
    const disabledRender = render(<PreviewEyeIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    setupRect(disabledParts.svg);
    act(() => {
      fireEvent(window, new MouseEvent('mousemove', { clientX: 500, clientY: 500 }));
      vi.advanceTimersByTime(500);
    });
    expect(disabledParts.upperLid).toHaveAttribute('d', OPEN_PATHS.upper);
    expect(disabledParts.pupil.getAttribute('transform')).toBeNull();
    disabledRender.unmount();

    // 2. active={false}
    const inactiveRender = render(<PreviewEyeIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    setupRect(inactiveParts.svg);
    act(() => {
      fireEvent(window, new MouseEvent('mousemove', { clientX: 500, clientY: 500 }));
      vi.advanceTimersByTime(500);
    });
    expect(inactiveParts.upperLid).toHaveAttribute('d', OPEN_PATHS.upper);
    expect(inactiveParts.pupil.getAttribute('transform')).toBeNull();
    inactiveRender.unmount();

    // 3. prefers-reduced-motion: reduce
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
      const reducedRender = render(<PreviewEyeIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      setupRect(reducedParts.svg);
      act(() => {
        fireEvent(window, new MouseEvent('mousemove', { clientX: 500, clientY: 500 }));
        vi.advanceTimersByTime(500);
      });
      expect(reducedParts.upperLid).toHaveAttribute('d', OPEN_PATHS.upper);
      expect(reducedParts.pupil.getAttribute('transform')).toBeNull();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

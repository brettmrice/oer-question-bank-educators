import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getLayerOffsets,
  PrebuiltsLayersIcon,
} from '@/components/PrebuiltsLayersIcon';

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const groups = svg!.querySelectorAll('g');
  expect(groups.length).toBe(3);
  return {
    svg: svg!,
    topLayer: groups[0],
    midLayer: groups[1],
    botLayer: groups[2],
  };
}

describe('PrebuiltsLayersIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes expected boundary and fanned layer offsets', () => {
    const rest = getLayerOffsets(0, 0);
    expect(rest).toEqual({ topY: 0, midY: 0, botY: 0 });

    const fanned = getLayerOffsets(1, 0);
    expect(fanned.topY).toBeLessThan(0);
    expect(fanned.midY).toBe(0);
    expect(fanned.botY).toBeGreaterThan(0);
    expect(Math.abs(fanned.topY)).toBeCloseTo(fanned.botY, 5);

    const breathingPeak = getLayerOffsets(1, Math.PI / 2);
    expect(breathingPeak.topY).toBeLessThan(fanned.topY);
    expect(breathingPeak.botY).toBeGreaterThan(fanned.botY);
  });

  it('renders layers SVG with aria-hidden="true" and no transforms at rest', () => {
    const { container } = render(<PrebuiltsLayersIcon hovered={false} />);
    const { svg, topLayer, midLayer, botLayer } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg.style.transform).toBe('');
    expect(topLayer).not.toHaveAttribute('transform');
    expect(midLayer).not.toHaveAttribute('transform');
    expect(botLayer).not.toHaveAttribute('transform');
  });

  it('scales up and fans layers apart while hovered, then settles smoothly on unhover', () => {
    const { container, rerender } = render(<PrebuiltsLayersIcon hovered={true} />);
    const { svg, topLayer, botLayer } = getSvgParts(container);

    act(() => {
      vi.advanceTimersByTime(450);
    });

    const scaleMatch = /scale\(([\d.]+)\)/.exec(svg.style.transform);
    expect(scaleMatch).not.toBeNull();
    expect(Number(scaleMatch![1])).toBeGreaterThan(1.1);
    expect(Number(scaleMatch![1])).toBeLessThanOrEqual(1.22);

    const topTransform = topLayer.getAttribute('transform') ?? '';
    const botTransform = botLayer.getAttribute('transform') ?? '';
    const topYMatch = /translate\(0,\s*([-\d.]+)\)/.exec(topTransform);
    const botYMatch = /translate\(0,\s*([-\d.]+)\)/.exec(botTransform);
    expect(topYMatch).not.toBeNull();
    expect(botYMatch).not.toBeNull();
    expect(Number(topYMatch![1])).toBeLessThan(-1);
    expect(Number(botYMatch![1])).toBeGreaterThan(1);

    // Unhover and let both layer fan and scale settle back to rest
    rerender(<PrebuiltsLayersIcon hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(svg.style.transform).toBe('');
    expect(topLayer).not.toHaveAttribute('transform');
    expect(botLayer).not.toHaveAttribute('transform');

    // Advancing further keeps it at rest (no idle loop)
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(svg.style.transform).toBe('');
    expect(topLayer).not.toHaveAttribute('transform');
    expect(botLayer).not.toHaveAttribute('transform');
  });

  it('stays static when disabled, inactive, or prefers-reduced-motion is enabled', () => {
    const disabledRender = render(<PrebuiltsLayersIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(disabledParts.svg.style.transform).toBe('');
    expect(disabledParts.topLayer).not.toHaveAttribute('transform');
    disabledRender.unmount();

    const inactiveRender = render(<PrebuiltsLayersIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(inactiveParts.svg.style.transform).toBe('');
    expect(inactiveParts.topLayer).not.toHaveAttribute('transform');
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
      const reducedRender = render(<PrebuiltsLayersIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(reducedParts.svg.style.transform).toBe('');
      expect(reducedParts.topLayer).not.toHaveAttribute('transform');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

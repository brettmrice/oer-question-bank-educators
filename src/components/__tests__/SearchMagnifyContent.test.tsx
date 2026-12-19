import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SearchMagnifyContent,
  computeLensGeometry,
  pickNextWaypoint,
} from '@/components/SearchMagnifyContent';

function getParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  const lensClip = container.querySelector('[style*="clip-path"]') as HTMLElement | null;
  const magText = lensClip?.querySelector('span') as HTMLElement | null;
  const baseText = Array.from(container.querySelectorAll('span')).find(
    (el) => el.textContent === 'Search' && !el.closest('[aria-hidden="true"]'),
  ) as HTMLElement | undefined;
  expect(svg).not.toBeNull();
  expect(lensClip).not.toBeNull();
  expect(magText).not.toBeNull();
  expect(baseText).toBeDefined();
  return { svg: svg!, lensClip: lensClip!, magText: magText!, baseText: baseText! };
}

describe('SearchMagnifyContent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes lens geometry and alternating organic waypoints deterministically', () => {
    const geom = computeLensGeometry({
      slotLeft: 0,
      slotTop: 2,
      textLeft: 22,
      textTop: 0,
      tx: 30,
      ty: 0,
      scale: 1.45,
      rotationDeg: 0,
    });
    expect(geom.lensRadius).toBeGreaterThan(6);
    expect(geom.lensCenterX).toBeGreaterThan(35);

    const wpRight = pickNextWaypoint({
      minTx: 23,
      maxTx: 61,
      goRight: true,
      rand: () => 0.5,
    });
    expect(wpRight.x).toBeGreaterThan(40);
    expect(wpRight.targetScale).toBeGreaterThanOrEqual(1.72);
    expect(wpRight.targetScale).toBeLessThanOrEqual(2.03);
    expect(wpRight.nextGoRight).toBe(false);

    const wpLeft = pickNextWaypoint({
      minTx: 23,
      maxTx: 61,
      goRight: wpRight.nextGoRight,
      rand: () => 0.5,
    });
    expect(wpLeft.x).toBeLessThan(42);
    expect(wpLeft.nextGoRight).toBe(true);
  });

  it('exposes a single accessible "Search" label while hiding the magnified overlay', () => {
    const { container } = render(
      <button type="button" role="tab" aria-selected={false}>
        <SearchMagnifyContent hovered={false} />
      </button>,
    );

    expect(screen.getByRole('tab', { name: 'Search' })).toBeInTheDocument();
    const { svg, lensClip } = getParts(container);
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(lensClip).toHaveAttribute('aria-hidden', 'true');
    expect(lensClip.style.opacity).toBe('0');
    expect(svg.style.transform).toContain('scale(1)');
  });

  it('scales up, slides across "Search", magnifies letters inside the lens on hover, and resets on leave', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { container, rerender } = render(<SearchMagnifyContent hovered={true} />);
    const { svg, lensClip, magText, baseText } = getParts(container);

    act(() => {
      vi.advanceTimersByTime(650);
    });

    const scaleMatch = /scale\(([\d.]+)\)/.exec(svg.style.transform);
    expect(scaleMatch).not.toBeNull();
    expect(Number(scaleMatch![1])).toBeGreaterThan(1.2);

    const translateMatch = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(svg.style.transform);
    expect(translateMatch).not.toBeNull();
    expect(Number(translateMatch![1])).toBeGreaterThan(10);

    expect(Number(lensClip.style.opacity)).toBe(1);
    expect(lensClip.style.clipPath).toContain('circle(');
    expect(magText.style.transform).toContain('scale(');
    expect(baseText.style.maskImage).toContain('radial-gradient(');

    // Unhover and let it smoothly return to rest
    rerender(<SearchMagnifyContent hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1400);
    });

    expect(lensClip.style.opacity).toBe('0');
    expect(svg.style.transform).toContain('scale(1)');
    expect(baseText.style.maskImage).toBe('');
  });

  it('stays static when prefers-reduced-motion: reduce is active', () => {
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
      const { container } = render(<SearchMagnifyContent hovered={true} />);
      const { svg, lensClip } = getParts(container);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(lensClip.style.opacity).toBe('0');
      expect(svg.style.transform).toContain('scale(1)');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

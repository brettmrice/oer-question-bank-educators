import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CYCLE_TOTAL_MS,
  DEFAULT_EXIT_DX,
  ShareRocketIcon,
  createRandomTrajectory,
  getRocketFrame,
  type CycleTrajectory,
} from '@/components/ShareRocketIcon';

const UP_TRAJECTORY: CycleTrajectory = {
  direction: -1,
  arcY: 16,
  exitDx: DEFAULT_EXIT_DX,
};

const DOWN_TRAJECTORY: CycleTrajectory = {
  direction: 1,
  arcY: 16,
  exitDx: DEFAULT_EXIT_DX,
};

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const boxPath = svg!.querySelector('path');
  const smokeGroup = svg!.querySelector('g[data-rocket-part="smoke"]') as SVGGElement | null;
  const arrowGroup = svg!.querySelector('g[data-rocket-part="arrow"]') as SVGGElement | null;
  const flameGroup = svg!.querySelector('g[data-rocket-part="flame"]') as SVGGElement | null;
  expect(boxPath).not.toBeNull();
  expect(smokeGroup).not.toBeNull();
  expect(arrowGroup).not.toBeNull();
  expect(flameGroup).not.toBeNull();
  return {
    svg: svg!,
    boxPath: boxPath!,
    smokeGroup: smokeGroup!,
    arrowGroup: arrowGroup!,
    flameGroup: flameGroup!,
  };
}

function parseArrowTransform(arrowGroup: SVGGElement): {
  dx: number;
  dy: number;
  angleDeg: number;
} {
  const transform = arrowGroup.getAttribute('transform');
  if (!transform) return { dx: 0, dy: 0, angleDeg: 0 };
  const match =
    /translate\(([-\d.]+)\s+([-\d.]+)\)(?:\s+rotate\(([-\d.]+)\s+15\s+12\))?/.exec(transform);
  if (!match) return { dx: 0, dy: 0, angleDeg: 0 };
  return {
    dx: Number(match[1]),
    dy: Number(match[2]),
    angleDeg: match[3] ? Number(match[3]) : 0,
  };
}

describe('getRocketFrame', () => {
  it('returns rest state at 0ms and >= CYCLE_TOTAL_MS', () => {
    const rest = {
      dx: 0,
      dy: 0,
      angleDeg: 0,
      flameScale: 0,
      flameOpacity: 0,
      smokeScale: 0,
      smokeOpacity: 0,
    };
    expect(getRocketFrame(0, UP_TRAJECTORY)).toEqual(rest);
    expect(getRocketFrame(-50, UP_TRAJECTORY)).toEqual(rest);
    expect(getRocketFrame(CYCLE_TOTAL_MS, UP_TRAJECTORY)).toEqual(rest);
    expect(getRocketFrame(CYCLE_TOTAL_MS + 200, UP_TRAJECTORY)).toEqual(rest);
  });

  it('rumbles in place and ignites thruster flame during ignition phase', () => {
    const early = getRocketFrame(100, UP_TRAJECTORY);
    const late = getRocketFrame(280, UP_TRAJECTORY);
    expect(Math.abs(early.dx)).toBeLessThan(1);
    expect(Math.abs(early.dy)).toBeLessThan(1);
    expect(early.angleDeg).toBe(0);
    expect(early.flameOpacity).toBeGreaterThan(0);
    expect(early.flameScale).toBeGreaterThan(0);
    expect(late.flameOpacity).toBe(1);
  });

  it('launches along a curved trajectory toward exitDx with billowing launch smoke that fades out', () => {
    const midUp = getRocketFrame(520, UP_TRAJECTORY);
    const lateUp = getRocketFrame(880, UP_TRAJECTORY);
    expect(midUp.dx).toBeGreaterThan(0);
    expect(lateUp.dx).toBeGreaterThan(midUp.dx);
    expect(lateUp.dx).toBeLessThanOrEqual(UP_TRAJECTORY.exitDx);
    expect(lateUp.dy).toBeLessThan(0);
    expect(lateUp.angleDeg).toBeLessThan(0);
    expect(lateUp.flameOpacity).toBe(1);

    // Launch smoke fills and overflows the box (> 1) and then fades out by 820ms
    const peakSmoke = getRocketFrame(360, UP_TRAJECTORY);
    expect(peakSmoke.smokeOpacity).toBe(1);
    expect(peakSmoke.smokeScale).toBeGreaterThan(1);
    expect(lateUp.smokeOpacity).toBe(0);

    const lateDown = getRocketFrame(880, DOWN_TRAJECTORY);
    expect(lateDown.dy).toBeGreaterThan(0);
    expect(lateDown.angleDeg).toBeGreaterThan(0);
  });

  it('holds off-edge delay between leaving and re-entering the button with no flame or smoke', () => {
    const gapStart = getRocketFrame(960, UP_TRAJECTORY);
    const gapEnd = getRocketFrame(1520, UP_TRAJECTORY);
    expect(gapStart.dx).toBeGreaterThan(UP_TRAJECTORY.exitDx);
    expect(gapStart.flameOpacity).toBe(0);
    expect(gapStart.smokeOpacity).toBe(0);
    expect(gapEnd.dx).toBeGreaterThan(UP_TRAJECTORY.exitDx);
    expect(gapEnd.flameOpacity).toBe(0);
    expect(gapEnd.smokeOpacity).toBe(0);
  });

  it('performs SpaceX controlled descent on the opposite curve with landing smoke synced to box entry', () => {
    const times = [1700, 1900, 2100, 2300, 2480];
    const samples = times.map((t) => getRocketFrame(t, UP_TRAJECTORY));
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i].dx).toBeLessThan(samples[i - 1].dx);
      expect(Math.abs(samples[i].angleDeg)).toBeLessThanOrEqual(
        Math.abs(samples[i - 1].angleDeg),
      );
    }
    // Opposite vertical curve to UP_TRAJECTORY (direction === -1 -> descent dy > 0)
    expect(samples[0].dy).toBeGreaterThan(0);
    expect(samples[0].flameOpacity).toBeGreaterThan(0);

    // Landing smoke begins filling as the arrow enters the box and peaks as it settles
    const entrySmoke = getRocketFrame(2150, UP_TRAJECTORY);
    expect(entrySmoke.smokeOpacity).toBeGreaterThan(0);

    const touchdownSmoke = getRocketFrame(2350, UP_TRAJECTORY);
    expect(touchdownSmoke.smokeOpacity).toBe(1);
    expect(touchdownSmoke.smokeScale).toBeGreaterThan(1);

    const smokeFading = getRocketFrame(2750, UP_TRAJECTORY);
    expect(smokeFading.smokeOpacity).toBeLessThan(1);
    expect(smokeFading.smokeOpacity).toBeGreaterThan(0);

    const settled = getRocketFrame(2960, UP_TRAJECTORY);
    expect(settled.smokeOpacity).toBe(0);
    expect(settled.flameOpacity).toBe(0);
  });
});

describe('createRandomTrajectory', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('randomizes direction and steepness', () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.5);
    const up = createRandomTrajectory(80);
    expect(up.direction).toBe(-1);
    expect(up.arcY).toBe(16);
    expect(up.exitDx).toBe(80);

    vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.0);
    const down = createRandomTrajectory(60);
    expect(down.direction).toBe(1);
    expect(down.arcY).toBe(10);
    expect(down.exitDx).toBe(60);
  });
});

describe('ShareRocketIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders static icon at rest with overflow-visible and hidden flame/smoke', () => {
    const { container } = render(<ShareRocketIcon hovered={false} />);
    const { svg, smokeGroup, arrowGroup, flameGroup } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveClass('overflow-visible');
    expect(arrowGroup.getAttribute('transform')).toBeNull();
    expect(arrowGroup.getAttribute('opacity')).toBeNull();
    expect(flameGroup).toHaveAttribute('opacity', '0');
    expect(smokeGroup).toHaveAttribute('opacity', '0');
  });

  it('animates with smoke, no arrow fade-out, and randomizes trajectory on each new cycle', () => {
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.1) // cycle 1: direction -1 (up)
      .mockReturnValueOnce(0.5) // cycle 1: arcY 16
      .mockReturnValueOnce(0.9) // cycle 2: direction +1 (down)
      .mockReturnValueOnce(0.5); // cycle 2: arcY 16

    const { container } = render(<ShareRocketIcon hovered={true} />);
    const { smokeGroup, arrowGroup, flameGroup } = getSvgParts(container);

    // Ignition + early launch smoke (~220ms): flame and smoke are visible
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(Number(flameGroup.getAttribute('opacity'))).toBeGreaterThan(0);
    expect(Number(smokeGroup.getAttribute('opacity'))).toBeGreaterThan(0);
    expect(arrowGroup.getAttribute('opacity')).toBeNull();

    // Launch phase (~700ms): arrow curves upward (dy < 0) and never fades out
    act(() => {
      vi.advanceTimersByTime(480);
    });
    const cycle1Launch = parseArrowTransform(arrowGroup);
    expect(cycle1Launch.dx).toBeGreaterThan(0);
    expect(cycle1Launch.dy).toBeLessThan(0);
    expect(cycle1Launch.angleDeg).toBeLessThan(0);
    expect(arrowGroup.getAttribute('opacity')).toBeNull();

    // Advance into cycle 2's launch phase (2700 + 700 = 3400ms total -> +2700ms)
    act(() => {
      vi.advanceTimersByTime(CYCLE_TOTAL_MS);
    });
    const cycle2Launch = parseArrowTransform(arrowGroup);
    expect(cycle2Launch.dx).toBeGreaterThan(0);
    expect(cycle2Launch.dy).toBeGreaterThan(0);
    expect(cycle2Launch.angleDeg).toBeGreaterThan(0);
    expect(arrowGroup.getAttribute('opacity')).toBeNull();
  });

  it('dynamically measures parent button right edge so arrow travels all the way across the button', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { container } = render(
      <button type="button">
        Share
        <ShareRocketIcon hovered={true} />
      </button>,
    );
    const button = container.querySelector('button')!;
    const { svg, arrowGroup } = getSvgParts(container);

    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 80,
      right: 96,
      top: 10,
      bottom: 26,
      width: 16,
      height: 16,
      x: 80,
      y: 10,
      toJSON: () => ({}),
    });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 160,
      top: 0,
      bottom: 58,
      width: 160,
      height: 58,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Advance into second cycle's late launch (~880ms into cycle 2) so measureExitDx() has run
    act(() => {
      vi.advanceTimersByTime(CYCLE_TOTAL_MS + 880);
    });
    const nearExit = parseArrowTransform(arrowGroup);
    expect(nearExit.dx).toBeGreaterThan(40);
  });

  it('gracefully finishes the current cycle on unhover and then stops at rest', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { container, rerender } = render(<ShareRocketIcon hovered={true} />);
    const { smokeGroup, arrowGroup, flameGroup } = getSvgParts(container);

    // Advance into ignition (~200ms)
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(Number(flameGroup.getAttribute('opacity'))).toBeGreaterThan(0);

    // Unhover mid-cycle
    rerender(<ShareRocketIcon hovered={false} />);

    // Cycle continues through launch (~700ms total)
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(parseArrowTransform(arrowGroup).dx).toBeGreaterThan(0);

    // Advance past end of 3850ms cycle -> settles cleanly at rest and does not start another cycle
    act(() => {
      vi.advanceTimersByTime(3300);
    });
    expect(arrowGroup.getAttribute('transform')).toBeNull();
    expect(arrowGroup.getAttribute('opacity')).toBeNull();
    expect(flameGroup).toHaveAttribute('opacity', '0');
    expect(smokeGroup).toHaveAttribute('opacity', '0');

    // Stays at rest
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(arrowGroup.getAttribute('transform')).toBeNull();
  });

  it('resets immediately and does not animate when disabled, inactive, or prefers-reduced-motion is set', () => {
    // 1. disabled={true}
    const disabledRender = render(<ShareRocketIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(disabledParts.arrowGroup.getAttribute('transform')).toBeNull();
    expect(disabledParts.flameGroup).toHaveAttribute('opacity', '0');
    expect(disabledParts.smokeGroup).toHaveAttribute('opacity', '0');
    disabledRender.unmount();

    // 2. active={false}
    const inactiveRender = render(<ShareRocketIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(inactiveParts.arrowGroup.getAttribute('transform')).toBeNull();
    inactiveRender.unmount();

    // 3. Becoming disabled mid-animation resets immediately (including smoke)
    const dynamicRender = render(<ShareRocketIcon hovered={true} disabled={false} />);
    const dynamicParts = getSvgParts(dynamicRender.container);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(parseArrowTransform(dynamicParts.arrowGroup).dx).toBeGreaterThan(0);
    expect(Number(dynamicParts.smokeGroup.getAttribute('opacity'))).toBeGreaterThan(0);
    dynamicRender.rerender(<ShareRocketIcon hovered={true} disabled={true} />);
    expect(dynamicParts.arrowGroup.getAttribute('transform')).toBeNull();
    expect(dynamicParts.flameGroup).toHaveAttribute('opacity', '0');
    expect(dynamicParts.smokeGroup).toHaveAttribute('opacity', '0');
    dynamicRender.unmount();

    // 4. prefers-reduced-motion: reduce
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
      const reducedRender = render(<ShareRocketIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(reducedParts.arrowGroup.getAttribute('transform')).toBeNull();
      expect(reducedParts.smokeGroup).toHaveAttribute('opacity', '0');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

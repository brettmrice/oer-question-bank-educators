import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BOUNCE_INTRO_MS,
  DEFAULT_LEFT_EXIT_X,
  DEFAULT_RIGHT_ENTRY_X,
  HOME_Y,
  LAP_ACTIVE_END_MS,
  LAP_TOTAL_MS,
  LEAD_HOME_X,
  MIN_SEP_X,
  MIN_SEP_Y,
  ReturnChevronsIcon,
  ReturnFinishLine,
  TRAIL_HOME_X,
  getRaceFrame,
  type LapConfig,
} from '@/components/ReturnChevronsIcon';

const SPLIT_LAP: LapConfig = {
  mode: 'split',
  leadTakesHigh: true,
  swapOnLeftSprint: false,
  swapFinish: false,
  laneY: 22,
  apexShiftLead: 0.03,
  apexShiftTrail: -0.03,
  waveAmp: 2,
  midBattleDelta: 5,
  leftExitX: DEFAULT_LEFT_EXIT_X,
  rightEntryX: DEFAULT_RIGHT_ENTRY_X,
};

const SAME_SIDE_SWAP_LAP: LapConfig = {
  mode: 'same-side',
  leadTakesHigh: true,
  swapOnLeftSprint: true,
  swapFinish: true,
  laneY: 22,
  apexShiftLead: -0.04,
  apexShiftTrail: 0.05,
  waveAmp: 2.5,
  midBattleDelta: -6,
  leftExitX: DEFAULT_LEFT_EXIT_X,
  rightEntryX: DEFAULT_RIGHT_ENTRY_X,
};

function getSvgParts(container: HTMLElement) {
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  const leadGroup = svg!.querySelector('g[data-chevron-car="lead"]') as SVGGElement | null;
  const trailGroup = svg!.querySelector('g[data-chevron-car="trail"]') as SVGGElement | null;
  const leadStreak = svg!.querySelector('g[data-chevron-streak="lead"]') as SVGGElement | null;
  const trailStreak = svg!.querySelector('g[data-chevron-streak="trail"]') as SVGGElement | null;
  expect(leadGroup).not.toBeNull();
  expect(trailGroup).not.toBeNull();
  expect(leadStreak).not.toBeNull();
  expect(trailStreak).not.toBeNull();
  return {
    svg: svg!,
    leadGroup: leadGroup!,
    trailGroup: trailGroup!,
    leadStreak: leadStreak!,
    trailStreak: trailStreak!,
  };
}

function parseCarTransform(group: SVGGElement): {
  dx: number;
  dy: number;
  angleDeg: number;
} {
  const transform = group.getAttribute('transform');
  if (!transform) return { dx: 0, dy: 0, angleDeg: 0 };
  const match =
    /translate\(([-\d.]+)\s+([-\d.]+)\)(?:\s+rotate\(([-\d.]+)\s+[-\d.]+\s+12\))?/.exec(
      transform,
    );
  if (!match) return { dx: 0, dy: 0, angleDeg: 0 };
  return {
    dx: Number(match[1]),
    dy: Number(match[2]),
    angleDeg: match[3] ? Number(match[3]) : 0,
  };
}

describe('getRaceFrame', () => {
  it('returns rest state at 0ms and >= LAP_ACTIVE_END_MS', () => {
    const rest = { dx: 0, dy: 0, angleDeg: 0, streakOpacity: 0, streakScale: 0 };
    expect(getRaceFrame(0, SPLIT_LAP)).toEqual({ lead: rest, trail: rest });
    expect(getRaceFrame(-40, SPLIT_LAP)).toEqual({ lead: rest, trail: rest });
    expect(getRaceFrame(LAP_ACTIVE_END_MS, SPLIT_LAP)).toEqual({ lead: rest, trail: rest });
    expect(getRaceFrame(LAP_TOTAL_MS, SPLIT_LAP)).toEqual({ lead: rest, trail: rest });
  });

  it('sprints both chevrons leftward off the edge with active slipstream streaks', () => {
    const midSprint = getRaceFrame(450, SPLIT_LAP);
    const lateSprint = getRaceFrame(820, SPLIT_LAP);
    expect(midSprint.lead.dx).toBeLessThan(0);
    expect(midSprint.trail.dx).toBeLessThan(0);
    expect(lateSprint.lead.dx).toBeLessThan(midSprint.lead.dx);
    expect(lateSprint.trail.dx).toBeLessThan(midSprint.trail.dx);
    expect(midSprint.lead.streakOpacity).toBeGreaterThan(0);
    expect(midSprint.trail.streakOpacity).toBeGreaterThan(0);
  });

  it('parks both chevrons past leftExitX with hidden streaks during wrap gap', () => {
    const gap = getRaceFrame(1000, SPLIT_LAP);
    expect(gap.lead.dx).toBeLessThan(SPLIT_LAP.leftExitX);
    expect(gap.trail.dx).toBeLessThan(SPLIT_LAP.leftExitX);
    expect(gap.lead.streakOpacity).toBe(0);
    expect(gap.trail.streakOpacity).toBe(0);
  });

  it('supports split high/low racing lines around text with steering rotation', () => {
    const earlyEntry = getRaceFrame(1260, SPLIT_LAP);
    const midChicane = getRaceFrame(2000, SPLIT_LAP);
    const lateFinish = getRaceFrame(2850, SPLIT_LAP);

    expect(earlyEntry.lead.dx).toBeGreaterThan(midChicane.lead.dx);
    expect(midChicane.lead.dx).toBeGreaterThan(lateFinish.lead.dx);
    expect(Math.sign(midChicane.lead.dy)).toBe(-Math.sign(midChicane.trail.dy));
    expect(Math.abs(midChicane.lead.dy)).toBeGreaterThan(10);
    expect(Math.abs(midChicane.trail.dy)).toBeGreaterThan(10);
    expect(midChicane.lead.angleDeg).not.toBe(0);
    expect(midChicane.trail.angleDeg).not.toBe(0);
  });

  it('supports same-side slipstream overtakes and real photo-finish position swaps', () => {
    const midSameSide = getRaceFrame(2000, SAME_SIDE_SWAP_LAP);
    // Both on the same side (negative dy for leadTakesHigh: true), distinct inner/outer lanes
    expect(midSameSide.lead.dy).toBeLessThan(0);
    expect(midSameSide.trail.dy).toBeLessThan(0);
    expect(Math.abs(midSameSide.trail.dy - midSameSide.lead.dy)).toBeGreaterThan(8);

    // Near finish with swapFinish: true -> trail finishes in LEAD_HOME_X (dx ≈ -7), lead in TRAIL_HOME_X (dx ≈ +7)
    const preFinish = getRaceFrame(LAP_ACTIVE_END_MS - 15, SAME_SIDE_SWAP_LAP);
    expect(preFinish.trail.dx).toBeLessThan(-6);
    expect(preFinish.lead.dx).toBeGreaterThan(6);
  });

  it('guarantees zero chevron overlap across every 20ms sample for all racing configurations', () => {
    const configs: LapConfig[] = [
      SPLIT_LAP,
      SAME_SIDE_SWAP_LAP,
      { ...SPLIT_LAP, swapOnLeftSprint: true, swapFinish: true, leadTakesHigh: false },
      { ...SAME_SIDE_SWAP_LAP, swapOnLeftSprint: false, swapFinish: false, leadTakesHigh: false },
    ];

    for (const cfg of configs) {
      for (let t = 0; t <= LAP_ACTIVE_END_MS; t += 20) {
        const frame = getRaceFrame(t, cfg);
        const xLead = LEAD_HOME_X + frame.lead.dx;
        const yLead = HOME_Y + frame.lead.dy;
        const xTrail = TRAIL_HOME_X + frame.trail.dx;
        const yTrail = HOME_Y + frame.trail.dy;
        const distSq = ((xLead - xTrail) / MIN_SEP_X) ** 2 + ((yLead - yTrail) / MIN_SEP_Y) ** 2;
        expect(distSq).toBeGreaterThanOrEqual(0.99);
      }
    }
  });
});

describe('ReturnChevronsIcon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders static chevrons at rest with overflow-visible and hidden streaks', () => {
    const { container } = render(<ReturnChevronsIcon hovered={false} />);
    const { svg, leadGroup, trailGroup, leadStreak, trailStreak } = getSvgParts(container);

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveClass('overflow-visible');
    expect(leadGroup.getAttribute('transform')).toBeNull();
    expect(trailGroup.getAttribute('transform')).toBeNull();
    expect(leadStreak).toHaveAttribute('opacity', '0');
    expect(trailStreak).toHaveAttribute('opacity', '0');
  });

  it('waits BOUNCE_INTRO_MS before starting Lap 1, and cancels if unhovered before intro ends', () => {
    const { container, rerender } = render(<ReturnChevronsIcon hovered={true} />);
    const { leadGroup, trailGroup } = getSvgParts(container);

    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS - 200);
    });
    expect(leadGroup.getAttribute('transform')).toBeNull();
    expect(trailGroup.getAttribute('transform')).toBeNull();

    rerender(<ReturnChevronsIcon hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(leadGroup.getAttribute('transform')).toBeNull();
    expect(trailGroup.getAttribute('transform')).toBeNull();
  });

  it('loops continuously into Lap 2 with a freshly randomized LapConfig without repeating intro', () => {
    // createRandomLapConfig calls Math.random 9 times per lap:
    // [mode, leadTakesHigh, swapOnLeftSprint, swapFinish, laneY, apexLead, apexTrail, waveAmp, midBattleDelta]
    const randomMock = vi.spyOn(Math, 'random');
    // Lap 1: split (<0.6), leadTakesHigh=true (<0.5), no swaps
    [0.1, 0.1, 0.9, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5].forEach((v) =>
      randomMock.mockReturnValueOnce(v),
    );
    // Lap 2: split (<0.6), leadTakesHigh=false (>=0.5), no swaps
    [0.1, 0.9, 0.9, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5].forEach((v) =>
      randomMock.mockReturnValueOnce(v),
    );

    const { container } = render(<ReturnChevronsIcon hovered={true} />);
    const { leadGroup, trailGroup } = getSvgParts(container);

    // Cross 2100ms bounce intro + 2000ms into Lap 1's chicane
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 2000);
    });
    const lap1Lead = parseCarTransform(leadGroup);
    const lap1Trail = parseCarTransform(trailGroup);
    expect(lap1Lead.dy).toBeLessThan(0);
    expect(lap1Trail.dy).toBeGreaterThan(0);

    // Advance by one full lap (3750ms) -> Lap 2 starts directly with opposite lanes
    act(() => {
      vi.advanceTimersByTime(LAP_TOTAL_MS);
    });
    const lap2Lead = parseCarTransform(leadGroup);
    const lap2Trail = parseCarTransform(trailGroup);
    expect(lap2Lead.dy).toBeGreaterThan(0);
    expect(lap2Trail.dy).toBeLessThan(0);
  });

  it('gracefully finishes an in-progress lap on unhover and stops at rest', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { container, rerender } = render(<ReturnChevronsIcon hovered={true} />);
    const { leadGroup, trailGroup, leadStreak } = getSvgParts(container);

    // Start Lap 1 and advance into left sprint (~450ms into lap)
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 450);
    });
    expect(parseCarTransform(leadGroup).dx).toBeLessThan(0);
    expect(Number(leadStreak.getAttribute('opacity'))).toBeGreaterThan(0);

    // Unhover mid-lap -> lap continues through right-to-left chicane
    rerender(<ReturnChevronsIcon hovered={false} />);
    act(() => {
      vi.advanceTimersByTime(1550);
    });
    expect(parseCarTransform(leadGroup).dx).toBeGreaterThan(0);

    // Finish the 3750ms lap -> settles cleanly at rest and does not start Lap 2
    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(leadGroup.getAttribute('transform')).toBeNull();
    expect(trailGroup.getAttribute('transform')).toBeNull();
    expect(leadStreak).toHaveAttribute('opacity', '0');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(leadGroup.getAttribute('transform')).toBeNull();
  });

  it('dynamically measures parent button edges via getBoundingClientRect', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { container } = render(
      <button type="button">
        <span>
          <ReturnChevronsIcon hovered={true} />
        </span>
        Return
      </button>,
    );
    const button = container.querySelector('button')!;
    const { svg, leadGroup } = getSvgParts(container);

    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 116,
      top: 20,
      bottom: 36,
      width: 16,
      height: 16,
      x: 100,
      y: 20,
      toJSON: () => ({}),
    });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 220,
      top: 0,
      bottom: 58,
      width: 220,
      height: 58,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Advance past intro + into late left sprint (~860ms)
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 860);
    });
    expect(parseCarTransform(leadGroup).dx).toBeLessThan(-80);
  });

  it('resets immediately and does not animate when disabled, inactive, or prefers-reduced-motion is set', () => {
    // 1. disabled={true}
    const disabledRender = render(<ReturnChevronsIcon hovered={true} disabled={true} />);
    const disabledParts = getSvgParts(disabledRender.container);
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 450);
    });
    expect(disabledParts.leadGroup.getAttribute('transform')).toBeNull();
    disabledRender.unmount();

    // 2. active={false}
    const inactiveRender = render(<ReturnChevronsIcon hovered={true} active={false} />);
    const inactiveParts = getSvgParts(inactiveRender.container);
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 450);
    });
    expect(inactiveParts.leadGroup.getAttribute('transform')).toBeNull();
    inactiveRender.unmount();

    // 3. Becoming disabled mid-race resets immediately
    const dynamicRender = render(<ReturnChevronsIcon hovered={true} disabled={false} />);
    const dynamicParts = getSvgParts(dynamicRender.container);
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 450);
    });
    expect(parseCarTransform(dynamicParts.leadGroup).dx).toBeLessThan(0);
    dynamicRender.rerender(<ReturnChevronsIcon hovered={true} disabled={true} />);
    expect(dynamicParts.leadGroup.getAttribute('transform')).toBeNull();
    expect(dynamicParts.trailGroup.getAttribute('transform')).toBeNull();
    expect(dynamicParts.leadStreak).toHaveAttribute('opacity', '0');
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
      const reducedRender = render(<ReturnChevronsIcon hovered={true} />);
      const reducedParts = getSvgParts(reducedRender.container);
      act(() => {
        vi.advanceTimersByTime(BOUNCE_INTRO_MS + 450);
      });
      expect(reducedParts.leadGroup.getAttribute('transform')).toBeNull();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('notifies onRacingChange only when racing starts and stops', () => {
    const onRacingChange = vi.fn();
    const { rerender } = render(
      <ReturnChevronsIcon hovered={true} onRacingChange={onRacingChange} />,
    );

    // During the 2100ms bounce intro, racing has not started
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS - 100);
    });
    expect(onRacingChange).not.toHaveBeenCalled();

    // Crossing BOUNCE_INTRO_MS starts Lap 1 -> true
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(onRacingChange).toHaveBeenCalledTimes(1);
    expect(onRacingChange).toHaveBeenLastCalledWith(true);

    // Unhover mid-lap -> stays true until lap finishes, then notifies false
    rerender(<ReturnChevronsIcon hovered={false} onRacingChange={onRacingChange} />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onRacingChange).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(LAP_TOTAL_MS);
    });
    expect(onRacingChange).toHaveBeenCalledTimes(2);
    expect(onRacingChange).toHaveBeenLastCalledWith(false);

    // Re-hover, enter race, then disable -> immediately notifies false
    rerender(<ReturnChevronsIcon hovered={true} onRacingChange={onRacingChange} />);
    act(() => {
      vi.advanceTimersByTime(BOUNCE_INTRO_MS + 100);
    });
    expect(onRacingChange).toHaveBeenLastCalledWith(true);

    rerender(<ReturnChevronsIcon hovered={true} disabled={true} onRacingChange={onRacingChange} />);
    expect(onRacingChange).toHaveBeenLastCalledWith(false);
  });
});

describe('ReturnFinishLine', () => {
  it('renders hidden when visible={false} and visible checkered line when visible={true}', () => {
    const { container, rerender } = render(<ReturnFinishLine visible={false} />);
    const line = container.querySelector('[data-return-finish-line]') as HTMLElement | null;
    expect(line).not.toBeNull();
    expect(line).toHaveAttribute('aria-hidden', 'true');
    expect(line).toHaveAttribute('data-return-finish-line', 'hidden');
    expect(line).toHaveClass('opacity-0');

    rerender(<ReturnFinishLine visible={true} />);
    expect(line).toHaveAttribute('data-return-finish-line', 'visible');
    expect(line).toHaveClass('opacity-65');
  });
});

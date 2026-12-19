import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopicSelectionPromptCarousel } from '@/components/TopicSelectionPromptCarousel';

describe('TopicSelectionPromptCarousel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    let nextRafId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      window.setTimeout(() => cb(performance.now()), 0);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      window.clearTimeout(id);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('slides between Explore and Search cards when both modes are empty', () => {
    const onOpenMobileFilters = vi.fn();
    const { rerender } = render(
      <TopicSelectionPromptCarousel
        sidebarMode="explore"
        bothModesEmpty={true}
        onOpenMobileFilters={onOpenMobileFilters}
      />,
    );

    expect(screen.getByText('Select one or more topics')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Choose a discipline or topic from the Question Bank filter to view matching questions.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Search the Question Bank')).not.toBeInTheDocument();

    rerender(
      <TopicSelectionPromptCarousel
        sidebarMode="search"
        bothModesEmpty={true}
        onOpenMobileFilters={onOpenMobileFilters}
      />,
    );

    const track = screen.getByTestId('topic-prompt-carousel-track');
    expect(track.className).toContain('w-[calc(200%+1.5rem)]');
    expect(track.className).toContain('gap-6');
    expect(track.className).toContain('translate-x-0');
    expect(track.className).toContain('transition-none');
    expect(screen.getByText('Select one or more topics')).toBeInTheDocument();
    expect(screen.getByText('Search the Question Bank')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(track.className).toContain('-translate-x-[calc(50%+0.75rem)]');
    expect(track.className).toContain('transition-transform');

    act(() => {
      vi.advanceTimersByTime(350);
    });

    expect(track.className).toContain('w-full');
    expect(screen.queryByText('Select one or more topics')).not.toBeInTheDocument();
    expect(screen.getByText('Search the Question Bank')).toBeInTheDocument();
  });

  it('switches immediately without sliding when the other mode is not empty', () => {
    const { rerender } = render(
      <TopicSelectionPromptCarousel
        sidebarMode="explore"
        bothModesEmpty={false}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    rerender(
      <TopicSelectionPromptCarousel
        sidebarMode="search"
        bothModesEmpty={false}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    const track = screen.getByTestId('topic-prompt-carousel-track');
    expect(track.className).toContain('w-full');
    expect(track.className).toContain('transition-none');
    expect(screen.queryByText('Select one or more topics')).not.toBeInTheDocument();
    expect(screen.getByText('Search the Question Bank')).toBeInTheDocument();
  });

  it('scales down and fades out before swapping to Use a Pre-Built Quiz and scaling back in', () => {
    const { rerender } = render(
      <TopicSelectionPromptCarousel
        sidebarMode="explore"
        bothModesEmpty={true}
        isPrebuiltsMode={false}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    rerender(
      <TopicSelectionPromptCarousel
        sidebarMode="explore"
        bothModesEmpty={true}
        isPrebuiltsMode={true}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    // Phase 1: outgoing copy remains while card scales down and content fades out
    expect(screen.getByText('Select one or more topics')).toBeInTheDocument();
    expect(screen.queryByText('Use a Pre-Built Quiz')).not.toBeInTheDocument();
    const outgoingCard = screen.getByTestId('topic-prompt-card-explore').firstElementChild as HTMLElement;
    expect(outgoingCard.className).toContain('min-h-[14rem]');
    expect(outgoingCard.className).toContain('lg:min-h-[12rem]');
    expect(outgoingCard.className).toContain('flex');
    expect(outgoingCard.className).toContain('items-center');
    expect(outgoingCard.className).toContain('justify-center');
    expect(outgoingCard.className).toContain('origin-center');
    expect(outgoingCard.className).toContain('scale-[0.97]');
    expect((outgoingCard.firstElementChild as HTMLElement).className).toContain('opacity-0');

    // Phase 2: after 150ms, copy swaps to Pre-Builts in entering state, then rAF scales/fades back in
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(screen.queryByText('Select one or more topics')).not.toBeInTheDocument();
    expect(screen.getByText('Use a Pre-Built Quiz')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Select a Generalist, Scientist, Specialist, or Qualification quiz from the Pre-Builts panel to preview, practice, clone, or share.',
      ),
    ).toBeInTheDocument();

    const enteringCard = screen.getByTestId('topic-prompt-card-prebuilts').firstElementChild as HTMLElement;
    expect(enteringCard.className).toContain('min-h-[14rem]');
    expect(enteringCard.className).toContain('lg:min-h-[12rem]');
    expect(enteringCard.className).toContain('flex');
    expect(enteringCard.className).toContain('items-center');
    expect(enteringCard.className).toContain('justify-center');
    expect(enteringCard.className).toContain('origin-center');
    expect(enteringCard.className).toContain('scale-[0.97]');
    expect((enteringCard.firstElementChild as HTMLElement).className).toContain('opacity-0');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(enteringCard.className).toContain('scale-100');
    expect((enteringCard.firstElementChild as HTMLElement).className).toContain('opacity-100');
  });

  it('reverses the scale and fade transition when returning from Pre-Builts to Explore/Search', () => {
    const { rerender } = render(
      <TopicSelectionPromptCarousel
        sidebarMode="search"
        bothModesEmpty={true}
        isPrebuiltsMode={true}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('Use a Pre-Built Quiz')).toBeInTheDocument();

    rerender(
      <TopicSelectionPromptCarousel
        sidebarMode="search"
        bothModesEmpty={true}
        isPrebuiltsMode={false}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    expect(screen.getByText('Use a Pre-Built Quiz')).toBeInTheDocument();
    const outgoingCard = screen.getByTestId('topic-prompt-card-prebuilts').firstElementChild as HTMLElement;
    expect(outgoingCard.className).toContain('scale-[0.97]');
    expect((outgoingCard.firstElementChild as HTMLElement).className).toContain('opacity-0');

    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(screen.queryByText('Use a Pre-Built Quiz')).not.toBeInTheDocument();
    expect(screen.getByText('Search the Question Bank')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    act(() => {
      vi.advanceTimersByTime(1);
    });

    const restoredCard = screen.getByTestId('topic-prompt-card-search').firstElementChild as HTMLElement;
    expect(restoredCard.className).toContain('scale-100');
    expect((restoredCard.firstElementChild as HTMLElement).className).toContain('opacity-100');
  });

  it('animates in cleanly when mounted directly with isPrebuiltsMode=true', () => {
    render(
      <TopicSelectionPromptCarousel
        sidebarMode="explore"
        bothModesEmpty={false}
        isPrebuiltsMode={true}
        onOpenMobileFilters={vi.fn()}
      />,
    );

    const card = screen.getByTestId('topic-prompt-card-prebuilts').firstElementChild as HTMLElement;
    expect(card.className).toContain('scale-[0.97]');
    expect((card.firstElementChild as HTMLElement).className).toContain('opacity-0');

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(card.className).toContain('scale-100');
    expect((card.firstElementChild as HTMLElement).className).toContain('opacity-100');
  });
});

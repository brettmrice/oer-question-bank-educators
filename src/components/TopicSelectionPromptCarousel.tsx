import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Layers, Search, SlidersHorizontal } from 'lucide-react';
import type { SidebarMode } from '@/components/FilterSidebar';
import { Button, Card } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

interface TopicSelectionPromptCarouselProps {
  sidebarMode: SidebarMode;
  bothModesEmpty: boolean;
  onOpenMobileFilters: () => void;
  isPrebuiltsMode?: boolean;
}

const PROMPT_COPY_BY_MODE: Record<
  SidebarMode,
  {
    icon: typeof BookOpen;
    heading: string;
    description: string;
    mobileButtonLabel: string;
  }
> = {
  explore: {
    icon: BookOpen,
    heading: 'Select one or more topics',
    description:
      'Choose a discipline or topic from the Question Bank filter to view matching questions.',
    mobileButtonLabel: 'Select Topics',
  },
  search: {
    icon: Search,
    heading: 'Search the Question Bank',
    description:
      'Enter a keyword or run a semantic search to view matching questions.',
    mobileButtonLabel: 'Open Search',
  },
};

const PREBUILTS_PROMPT_COPY = {
  icon: Layers,
  heading: 'Use a Pre-Built Quiz',
  description:
    'Select a Generalist, Scientist, Specialist, or Qualification quiz from the Pre-Builts panel to preview, practice, clone, or share.',
};

/**
 * Centered empty-state prompt card that slides horizontally between Explore and
 * Search variants when both modes are empty, matching FilterSidebar's carousel.
 */
export function TopicSelectionPromptCarousel({
  sidebarMode,
  bothModesEmpty,
  onOpenMobileFilters,
  isPrebuiltsMode = false,
}: TopicSelectionPromptCarouselProps) {
  const prevModeRef = useRef<SidebarMode>(sidebarMode);
  const [transitionState, setTransitionState] = useState<{
    from: SidebarMode;
    to: SidebarMode;
    slid: boolean;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);

  const prevPrebuiltsModeRef = useRef<boolean>(isPrebuiltsMode);
  const [displayedPrebuiltsMode, setDisplayedPrebuiltsMode] =
    useState<boolean>(isPrebuiltsMode);
  const [prebuiltsPhase, setPrebuiltsPhase] = useState<'idle' | 'out' | 'entering'>(() =>
    isPrebuiltsMode ? 'entering' : 'idle',
  );
  const prebuiltsTimerRef = useRef<number | null>(null);
  const prebuiltsRaf1Ref = useRef<number | null>(null);
  const prebuiltsRaf2Ref = useRef<number | null>(null);

  const clearTransitionTimers = () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  };

  const clearPrebuiltsTimers = () => {
    if (prebuiltsTimerRef.current !== null) {
      window.clearTimeout(prebuiltsTimerRef.current);
      prebuiltsTimerRef.current = null;
    }
    if (prebuiltsRaf1Ref.current !== null) {
      window.cancelAnimationFrame(prebuiltsRaf1Ref.current);
      prebuiltsRaf1Ref.current = null;
    }
    if (prebuiltsRaf2Ref.current !== null) {
      window.cancelAnimationFrame(prebuiltsRaf2Ref.current);
      prebuiltsRaf2Ref.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTransitionTimers();
      clearPrebuiltsTimers();
    };
  }, []);

  useEffect(() => {
    if (!isPrebuiltsMode) return;
    prebuiltsRaf1Ref.current = window.requestAnimationFrame(() => {
      prebuiltsRaf1Ref.current = null;
      prebuiltsRaf2Ref.current = window.requestAnimationFrame(() => {
        prebuiltsRaf2Ref.current = null;
        setPrebuiltsPhase('idle');
      });
    });
    return () => {
      clearPrebuiltsTimers();
    };
    // Only run on initial mount when Pre-Builts replaces a loaded question list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const prevPrebuilts = prevPrebuiltsModeRef.current;
    prevPrebuiltsModeRef.current = isPrebuiltsMode;
    if (prevPrebuilts === isPrebuiltsMode) return;

    clearTransitionTimers();
    setTransitionState(null);
    clearPrebuiltsTimers();

    setPrebuiltsPhase('out');
    prebuiltsTimerRef.current = window.setTimeout(() => {
      prebuiltsTimerRef.current = null;
      setDisplayedPrebuiltsMode(isPrebuiltsMode);
      setPrebuiltsPhase('entering');
      prebuiltsRaf1Ref.current = window.requestAnimationFrame(() => {
        prebuiltsRaf1Ref.current = null;
        prebuiltsRaf2Ref.current = window.requestAnimationFrame(() => {
          prebuiltsRaf2Ref.current = null;
          setPrebuiltsPhase('idle');
        });
      });
    }, 150);
  }, [isPrebuiltsMode]);

  useLayoutEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = sidebarMode;
    if (prevMode === sidebarMode) return;
    if (isPrebuiltsMode) return;

    clearTransitionTimers();
    if (!bothModesEmpty) {
      setTransitionState(null);
      return;
    }

    setTransitionState({ from: prevMode, to: sidebarMode, slid: false });
    // Double-rAF ensures the browser paints the initial transform before enabling the CSS transition.
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf1Ref.current = null;
      raf2Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = null;
        setTransitionState((prev) => (prev ? { ...prev, slid: true } : null));
      });
    });
    transitionTimerRef.current = window.setTimeout(() => {
      setTransitionState(null);
      transitionTimerRef.current = null;
    }, 340);
  }, [sidebarMode, bothModesEmpty, isPrebuiltsMode]);

  const isTransitioning = !displayedPrebuiltsMode && transitionState !== null;
  const showExploreCard = sidebarMode === 'explore' || isTransitioning;
  const showSearchCard = sidebarMode === 'search' || isTransitioning;
  const trackMode = transitionState
    ? transitionState.slid
      ? transitionState.to
      : transitionState.from
    : sidebarMode;
  const isScaledOut = prebuiltsPhase === 'out' || prebuiltsPhase === 'entering';

  const renderPrebuiltsCard = () => {
    const { icon: Icon, heading, description } = PREBUILTS_PROMPT_COPY;

    return (
      <div data-testid="topic-prompt-card-prebuilts" className="w-full">
        <Card
          className={cn(
            'flex min-h-[14rem] lg:min-h-[12rem] items-center justify-center p-8 text-center origin-center transition-transform duration-150',
            isScaledOut ? 'scale-[0.97] ease-in' : 'scale-100 ease-out',
          )}
        >
          <div
            className={cn(
              'w-full space-y-3 transition-opacity duration-150',
              isScaledOut ? 'opacity-0 ease-in' : 'opacity-100 ease-out',
            )}
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-subtle,rgba(148,163,184,0.12))] text-[var(--text-secondary)]">
              <Icon className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{heading}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{description}</p>
            </div>
          </div>
        </Card>
      </div>
    );
  };

  const renderPromptCard = (mode: SidebarMode) => {
    const { icon: Icon, heading, description, mobileButtonLabel } = PROMPT_COPY_BY_MODE[mode];
    const isInactive = sidebarMode !== mode;

    return (
      <div
        aria-hidden={isInactive}
        data-testid={`topic-prompt-card-${mode}`}
        className={cn(
          isTransitioning ? 'w-[calc(50%-0.75rem)] shrink-0' : 'w-full',
          isInactive && 'pointer-events-none',
        )}
      >
        <Card
          className={cn(
            'flex min-h-[14rem] lg:min-h-[12rem] items-center justify-center p-8 text-center origin-center transition-transform duration-150',
            isScaledOut ? 'scale-[0.97] ease-in' : 'scale-100 ease-out',
          )}
        >
          <div
            className={cn(
              'w-full space-y-3 transition-opacity duration-150',
              isScaledOut ? 'opacity-0 ease-in' : 'opacity-100 ease-out',
            )}
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-subtle,rgba(148,163,184,0.12))] text-[var(--text-secondary)]">
              <Icon className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{heading}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{description}</p>
            </div>
            <div className="pt-1 lg:hidden">
              <Button
                variant="outline"
                size="sm"
                tabIndex={isInactive ? -1 : undefined}
                onClick={onOpenMobileFilters}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {mobileButtonLabel}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
      <div className={cn('w-full max-w-md', isTransitioning && '-mx-1 px-1 py-1 overflow-x-hidden')}>
        {displayedPrebuiltsMode ? (
          renderPrebuiltsCard()
        ) : (
          <div
            data-testid="topic-prompt-carousel-track"
            onTransitionEnd={(e) => {
              if (
                e.target === e.currentTarget &&
                e.propertyName === 'transform' &&
                transitionState?.slid
              ) {
                clearTransitionTimers();
                setTransitionState(null);
              }
            }}
            className={cn(
              'flex items-center',
              transitionState?.slid
                ? 'transition-transform duration-300 ease-in-out'
                : 'transition-none',
              isTransitioning ? 'w-[calc(200%+1.5rem)] gap-6' : 'w-full',
              isTransitioning && trackMode === 'search'
                ? '-translate-x-[calc(50%+0.75rem)]'
                : 'translate-x-0',
            )}
          >
            {showExploreCard && renderPromptCard('explore')}
            {showSearchCard && renderPromptCard('search')}
          </div>
        )}
      </div>
    </div>
  );
}

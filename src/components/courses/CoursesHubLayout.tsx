import React from 'react';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import { cn } from '@/lib/utils';

export type CoursesHubTab = 'my-courses' | 'prebuilts';

export interface CoursesHubLayoutProps {
  activeTab: CoursesHubTab;
  onSelectTab: (tab: CoursesHubTab) => void;
  ariaLabel: string;
  variant: 'learner' | 'educator';
  hasBottomBanner?: boolean;
  detailView?: React.ReactNode;
  myCoursesContent: React.ReactNode;
  prebuiltsContent: React.ReactNode;
}

export function CoursesHubLayout({
  activeTab,
  onSelectTab,
  ariaLabel,
  variant,
  hasBottomBanner = false,
  detailView,
  myCoursesContent,
  prebuiltsContent,
}: CoursesHubLayoutProps): React.ReactElement {
  const slider = useSlidingIndicator(activeTab);

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-4xl flex-col items-center',
        variant === 'educator' && 'h-full min-h-0',
      )}
    >
      {/* Pinned top segmented pill switcher: My Courses | Pre-Builts */}
      <div
        className={cn(
          'z-20 flex w-full justify-center py-2.5',
          variant === 'learner' ? 'sticky top-[61px]' : 'shrink-0',
        )}
      >
        <div
          ref={slider.containerRef}
          role="tablist"
          aria-label={ariaLabel}
          data-tour-id="courses-tab-toggle"
          className="relative inline-flex items-center gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface-blur)] p-1 shadow-xs backdrop-blur-md"
        >
          <SlidingPillIndicator
            style={slider.indicatorStyle}
            animated={slider.isAnimated}
            className="rounded-xl bg-[var(--cream-icon-surface)] shadow-xs"
          />
          <button
            ref={slider.setItemRef('my-courses')}
            type="button"
            role="tab"
            aria-selected={activeTab === 'my-courses'}
            onClick={() => onSelectTab('my-courses')}
            className={cn(
              'relative z-10 rounded-xl px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              activeTab === 'my-courses'
                ? cn(
                    'text-[var(--cream-text)]',
                    !slider.hasIndicator && 'bg-[var(--cream-icon-surface)] shadow-xs',
                  )
                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
            )}
          >
            My Courses
          </button>
          <button
            ref={slider.setItemRef('prebuilts')}
            type="button"
            role="tab"
            aria-selected={activeTab === 'prebuilts'}
            onClick={() => onSelectTab('prebuilts')}
            className={cn(
              'relative z-10 rounded-xl px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              activeTab === 'prebuilts'
                ? cn(
                    'text-[var(--cream-text)]',
                    !slider.hasIndicator && 'bg-[var(--cream-icon-surface)] shadow-xs',
                  )
                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
            )}
          >
            Pre-Builts
          </button>
        </div>
      </div>

      {/* Viewport-fitted centered card */}
      <div
        className={cn(
          'relative mt-1 flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-sm',
          variant === 'educator'
            ? 'min-h-0 flex-1'
            : hasBottomBanner
              ? 'h-[calc(100dvh-16.5rem)] min-h-[480px]'
              : 'h-[calc(100dvh-13.5rem)] min-h-[520px]',
        )}
      >
        {detailView ? (
          <div
            data-testid="course-detail-panel"
            className="relative flex h-full w-full flex-col overflow-hidden"
          >
            {detailView}
          </div>
        ) : (
          <div
            className={cn(
              'flex h-full w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              activeTab === 'prebuilts' ? '-translate-x-1/2' : 'translate-x-0',
            )}
          >
            <div
              data-testid="my-courses-panel"
              data-tour-id="courses-my-panel"
              inert={activeTab !== 'my-courses'}
              aria-hidden={activeTab !== 'my-courses'}
              className={cn(
                'relative h-full w-1/2 shrink-0 overflow-y-auto px-6 py-5 sm:px-8',
                activeTab !== 'my-courses' && 'pointer-events-none',
              )}
            >
              {myCoursesContent}
            </div>
            <div
              data-testid="prebuilts-courses-panel"
              data-tour-id="courses-prebuilts-panel"
              inert={activeTab !== 'prebuilts'}
              aria-hidden={activeTab !== 'prebuilts'}
              className={cn(
                'relative flex h-full w-1/2 shrink-0 flex-col overflow-hidden',
                activeTab !== 'prebuilts' && 'pointer-events-none',
              )}
            >
              {prebuiltsContent}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

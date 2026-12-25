import React from 'react';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import { cn } from '@/lib/utils';

export interface CoursesTabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface CoursesTabSwitcherProps<T extends string> {
  options: ReadonlyArray<CoursesTabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'md' | 'sm';
  className?: string;
}

export function CoursesTabSwitcher<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className,
}: CoursesTabSwitcherProps<T>): React.ReactElement {
  const slider = useSlidingIndicator(value, [options.length]);

  return (
    <div
      ref={slider.containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex flex-wrap items-center justify-center border border-[var(--border-color)] bg-[var(--bg-primary)]',
        size === 'md' ? 'gap-1 rounded-xl p-1' : 'h-8 gap-0.5 rounded-lg p-0.5',
        className,
      )}
    >
      <SlidingPillIndicator
        style={slider.indicatorStyle}
        animated={slider.isAnimated}
        className={cn(
          'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
          size === 'md' ? 'rounded-lg' : 'rounded-md',
        )}
      />
      {options.map((opt) => {
        const isActive = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={slider.setItemRef(opt.id)}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.id)}
            className={cn(
              'relative z-10 inline-flex items-center gap-1.5 font-semibold transition-colors cursor-pointer',
              size === 'md' ? 'rounded-lg px-4 py-1.5 text-sm' : 'h-full rounded-md px-2.5 py-0 text-xs',
              isActive
                ? cn(
                    'text-[var(--cream-text)]',
                    !slider.hasIndicator &&
                      'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                  )
                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
            )}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums',
                  isActive
                    ? 'bg-[var(--cream-surface-soft)] text-[var(--cream-text)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                )}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Optional custom node rendered inside the option row */
  renderLabel?: React.ReactNode;
  /** Optional override for whether the option renders with active/selected styling */
  selected?: boolean;
  disabled?: boolean;
  /** Keep the dropdown menu open after selecting this option (e.g. collapsible group headers) */
  keepOpen?: boolean;
  /** Optional native tooltip for the option row */
  title?: string;
}

export type SelectCloseReason = 'trigger' | 'select' | 'outside' | 'escape' | 'scroll' | 'tab';

export interface SelectProps<T extends string = string> {
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  /**
   * - 'default': clean surface trigger with inline rotating ChevronDown
   * - 'splitCap': signature split right-hand cream chevron cap (FilterSidebar / Sort)
   * - 'splitButton': compact icon-only trigger attached to an adjacent button (QuestionCard)
   */
  variant?: 'default' | 'splitCap' | 'splitButton';
  /** Applies warm cream accent to splitCap chevron & trigger hover when questions are loaded */
  accented?: boolean;
  /** 'sm' (h-8 text-xs, default) or 'md' (h-9 text-sm, for modal form fields) */
  size?: 'sm' | 'md';
  /** Horizontal popup alignment relative to trigger */
  align?: 'start' | 'end';
  /** Extra classes for the portal listbox container */
  menuClassName?: string;
  /** Wrapper element className */
  className?: string;
  /** Trigger button className */
  triggerClassName?: string;
  /** Show trailing Check icon for selected option (defaults to true) */
  showCheckmark?: boolean;
  /** Apply highlighted background fill to selected options (defaults to true) */
  highlightSelected?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onOpenChange?: (open: boolean, reason?: SelectCloseReason) => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  ignoreOutsideClickRef?: React.RefObject<HTMLElement | null>;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

const DEFAULT_MENU_POSITION: MenuPosition = {
  top: 0,
  left: 0,
  minWidth: 0,
  maxHeight: 256,
};

export function Select<T extends string = string>({
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  value,
  onChange,
  options,
  variant = 'default',
  accented = false,
  size = 'sm',
  align = 'start',
  menuClassName,
  className,
  triggerClassName,
  showCheckmark = true,
  highlightSelected = true,
  disabled = false,
  placeholder = '',
  onOpenChange,
  triggerRef: externalTriggerRef,
  ignoreOutsideClickRef,
}: SelectProps<T>): React.ReactElement {
  const internalTriggerRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = externalTriggerRef ?? internalTriggerRef;
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const typeaheadBufferRef = useRef('');
  const typeaheadTimerRef = useRef<number | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const listboxId = useId();

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>(DEFAULT_MENU_POSITION);

  const selectedIndex = options.findIndex((opt) => opt.value === value && !opt.disabled);
  const selectedOption = options.find((opt) => opt.value === value);
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  const findNextEnabledIndex = useCallback(
    (startIndex: number, step: 1 | -1): number => {
      if (options.length === 0) return -1;
      for (let i = 0; i < options.length; i++) {
        const idx = (startIndex + step * i + options.length) % options.length;
        if (!options[idx].disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const findFirstEnabledIndex = useCallback(
    () => options.findIndex((opt) => !opt.disabled),
    [options],
  );

  const findLastEnabledIndex = useCallback(() => {
    for (let i = options.length - 1; i >= 0; i--) {
      if (!options[i].disabled) return i;
    }
    return -1;
  }, [options]);

  const openMenu = useCallback(
    (initialIdx?: number) => {
      if (disabled || options.length === 0) return;
      const fallbackIdx = selectedIndex >= 0 ? selectedIndex : findFirstEnabledIndex();
      setHighlightedIndex(initialIdx !== undefined && initialIdx >= 0 ? initialIdx : fallbackIdx);
      setOpen(true);
      onOpenChangeRef.current?.(true);
    },
    [disabled, options.length, selectedIndex, findFirstEnabledIndex],
  );

  const closeMenu = useCallback((restoreFocus = false, reason?: SelectCloseReason) => {
    setOpen(false);
    setHighlightedIndex(-1);
    onOpenChangeRef.current?.(false, reason);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const commitSelection = useCallback(
    (opt: SelectOption<T>) => {
      if (opt.disabled) return;
      onChange(opt.value);
      if (!opt.keepOpen) {
        closeMenu(true, 'select');
      }
    },
    [onChange, closeMenu],
  );

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth || 1024;
    const viewportH = window.innerHeight || 768;
    const edgePadding = 8;
    const gap = 4;

    const menuEl = listboxRef.current;
    const estimatedHeight = Math.min(256, Math.max(40, options.length * 32 + 10));
    const measuredWidth = menuEl?.offsetWidth ?? 0;
    const minWidth = variant === 'splitButton' ? Math.max(180, rect.width) : rect.width;
    const effectiveWidth = Math.max(minWidth, measuredWidth);

    const spaceBelow = Math.max(0, viewportH - rect.bottom - edgePadding - gap);
    const spaceAbove = Math.max(0, rect.top - edgePadding - gap);
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(256, openUpward ? spaceAbove : spaceBelow));

    let left = align === 'end' ? rect.right - effectiveWidth : rect.left;
    if (left + effectiveWidth > viewportW - edgePadding) {
      left = Math.max(edgePadding, viewportW - edgePadding - effectiveWidth);
    }
    if (left < edgePadding) {
      left = edgePadding;
    }

    if (openUpward) {
      setMenuPosition({
        bottom: viewportH - rect.top + gap,
        left,
        minWidth,
        maxHeight,
      });
    } else {
      setMenuPosition({
        top: rect.bottom + gap,
        left,
        minWidth,
        maxHeight,
      });
    }
  }, [align, options.length, variant]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    // Re-measure once portal listbox has mounted so align="end" uses actual width
    const raf = requestAnimationFrame(updateMenuPosition);

    const handleResize = () => updateMenuPosition();
    const handleScroll = (e: Event) => {
      if (listboxRef.current && e.target instanceof Node && listboxRef.current.contains(e.target)) {
        return;
      }
      closeMenu(false, 'scroll');
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, updateMenuPosition, closeMenu]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        listboxRef.current?.contains(target) ||
        ignoreOutsideClickRef?.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false, 'outside');
    };

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true, 'escape');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown, true);
    };
  }, [open, closeMenu, triggerRef, ignoreOutsideClickRef]);

  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    const activeEl = listboxRef.current?.children[highlightedIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [open, highlightedIndex]);

  useEffect(() => {
    return () => {
      if (typeaheadTimerRef.current !== null) {
        window.clearTimeout(typeaheadTimerRef.current);
      }
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const base = highlightedIndex >= 0 ? highlightedIndex + 1 : 0;
      setHighlightedIndex(findNextEnabledIndex(base, 1));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const base = highlightedIndex >= 0 ? highlightedIndex - 1 : options.length - 1;
      setHighlightedIndex(findNextEnabledIndex(base, -1));
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      setHighlightedIndex(findFirstEnabledIndex());
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      setHighlightedIndex(findLastEnabledIndex());
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightedIndex >= 0 && options[highlightedIndex]) {
        commitSelection(options[highlightedIndex]);
      }
      return;
    }

    if (e.key === 'Tab') {
      closeMenu(false, 'tab');
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const nextBuffer = (typeaheadBufferRef.current + e.key).toLowerCase();
      typeaheadBufferRef.current = nextBuffer;
      if (typeaheadTimerRef.current !== null) {
        window.clearTimeout(typeaheadTimerRef.current);
      }
      typeaheadTimerRef.current = window.setTimeout(() => {
        typeaheadBufferRef.current = '';
      }, 500);

      const matchIdx = options.findIndex(
        (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(nextBuffer),
      );
      if (matchIdx >= 0) {
        setHighlightedIndex(matchIdx);
      }
    }
  };

  const focusRingClasses =
    'focus-visible:outline-none focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20';

  const openRingClasses = open ? 'border-indigo-500/60 ring-2 ring-indigo-500/15' : '';

  const resolvedTriggerClass =
    variant === 'splitCap'
      ? cn(
          'h-8 w-full flex items-center justify-between rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] pl-2.5 pr-8 text-xs font-medium text-[var(--text-primary)] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
          accented ? 'hover:bg-[var(--cream-surface-soft)]' : 'hover:bg-[var(--bg-surface)]',
          focusRingClasses,
          openRingClasses,
          triggerClassName,
        )
      : variant === 'splitButton'
        ? cn(
            'h-8 px-1.5 rounded-r-md border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] transition cursor-pointer inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed',
            focusRingClasses,
            openRingClasses,
            triggerClassName,
          )
        : cn(
            size === 'md'
              ? 'h-9 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]'
              : 'h-8 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] pl-2.5 pr-2 text-xs font-medium text-[var(--text-primary)]',
            'hover:bg-[var(--cream-surface-soft)] transition cursor-pointer inline-flex items-center justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed',
            focusRingClasses,
            openRingClasses,
            triggerClassName,
          );

  const chevronCapClassName = cn(
    'pointer-events-none absolute inset-y-[1px] right-[1px] flex w-6 items-center justify-center rounded-r-[7px] border-l border-[var(--border-color)] transition-colors',
    accented
      ? 'bg-[#EFE1CE] text-[#363945] dark:bg-[#363945] dark:text-[#EFE1CE]'
      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]',
  );

  const wrapperClass =
    variant === 'splitCap'
      ? cn('relative', className)
      : variant === 'splitButton'
        ? cn('relative inline-flex', className)
        : cn('relative inline-block', className);

  const optionSizeClass = size === 'md' ? 'text-sm py-1.5 px-2.5' : 'text-xs py-1.5 px-2.5';

  return (
    <div className={wrapperClass}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu(false, 'trigger') : openMenu())}
        onKeyDown={handleKeyDown}
        className={resolvedTriggerClass}
      >
        {variant === 'splitButton' ? (
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        ) : (
          <>
            <span className="truncate">{displayLabel}</span>
            {variant === 'default' && (
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-150',
                  open && 'rotate-180',
                )}
              />
            )}
          </>
        )}
      </button>

      {variant === 'splitCap' && (
        <span aria-hidden="true" className={chevronCapClassName}>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        </span>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            style={{
              top: menuPosition.top,
              bottom: menuPosition.bottom,
              left: menuPosition.left,
              minWidth: menuPosition.minWidth,
              maxHeight: menuPosition.maxHeight,
            }}
            className={cn(
              'fixed z-[80] overflow-y-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-xl animate-card-enter',
              menuClassName,
            )}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.selected !== undefined ? opt.selected : opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  title={opt.title}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    commitSelection(opt);
                  }}
                  onMouseEnter={() => {
                    if (!opt.disabled) setHighlightedIndex(idx);
                  }}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg transition-colors select-none',
                    optionSizeClass,
                    opt.disabled
                      ? isSelected
                        ? highlightSelected
                          ? 'bg-[#EFE1CE]/70 font-medium text-[#363945] dark:bg-[#363945]/70 dark:text-[#EFE1CE] cursor-default'
                          : 'font-medium text-[var(--text-primary)] cursor-default'
                        : 'opacity-45 cursor-not-allowed text-[var(--text-secondary)]'
                      : cn(
                          'cursor-pointer',
                          highlightSelected && isSelected
                            ? 'bg-[#EFE1CE] font-medium text-[#363945] dark:bg-[#363945] dark:text-[#EFE1CE]'
                            : cn(
                                isSelected && 'font-medium',
                                isHighlighted
                                  ? 'bg-[var(--cream-surface-soft)] text-[var(--text-primary)]'
                                  : 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                              ),
                        ),
                  )}
                >
                  {opt.renderLabel ?? <span className="truncate">{opt.label}</span>}
                  {showCheckmark && isSelected && (
                    <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  )}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Input } from '@/components/ui/primitives';
import {
  applyAutocompleteSuggestion,
  getAutocompleteSuggestions,
  type VocabularyIndex,
} from '@/lib/fuzzySearch';
import { cn } from '@/lib/utils';

export interface AutocompleteSearchInputProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  className?: string;
  vocabulary?: VocabularyIndex | null;
  leftIcon?: React.ReactNode;
  maxSuggestions?: number;
}

interface DropdownRect {
  top: number;
  left: number;
  width: number;
}

export function AutocompleteSearchInput({
  id,
  ariaLabel,
  value,
  onChange,
  placeholder,
  className,
  vocabulary = null,
  leftIcon,
  maxSuggestions = 8,
}: AutocompleteSearchInputProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const listboxId = useId();
  const [focused, setFocused] = useState(false);
  const [dismissedForValue, setDismissedForValue] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState(value.length);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [dropdownRect, setDropdownRect] = useState<DropdownRect | null>(null);

  const { start, end, suggestions } = useMemo(
    () => getAutocompleteSuggestions(value, cursorPos, vocabulary, maxSuggestions),
    [value, cursorPos, vocabulary, maxSuggestions],
  );

  const isOpen =
    focused &&
    suggestions.length > 0 &&
    dismissedForValue !== value &&
    !(suggestions.length === 1 && suggestions[0] === value.slice(start, end).toLowerCase());

  const updateDropdownRect = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setDropdownRect({
      top: rect.bottom + 4,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) {
      setDropdownRect(null);
      return;
    }
    updateDropdownRect();
    window.addEventListener('resize', updateDropdownRect);
    window.addEventListener('scroll', updateDropdownRect, true);
    return () => {
      window.removeEventListener('resize', updateDropdownRect);
      window.removeEventListener('scroll', updateDropdownRect, true);
    };
  }, [isOpen, value, updateDropdownRect]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [value, suggestions.length]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const listEl = listboxRef.current;
    const activeEl = listEl?.children[highlightedIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  const closeDropdown = () => {
    setDismissedForValue(value);
    setHighlightedIndex(-1);
  };

  const handleSelect = (suggestion: string) => {
    const { nextValue, nextCursorPos } = applyAutocompleteSuggestion(value, start, end, suggestion);
    setDismissedForValue(nextValue);
    setHighlightedIndex(-1);
    onChange(nextValue);
    setCursorPos(nextCursorPos);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursorPos, nextCursorPos);
      }
    });
  };

  const syncCursor = (el: HTMLInputElement) => {
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown();
      return;
    }
    if (e.key === 'Tab' && suggestions.length > 0) {
      e.preventDefault();
      const idx = highlightedIndex >= 0 ? highlightedIndex : 0;
      handleSelect(suggestions[idx]);
      return;
    }
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return;
      if (highlightedIndex >= 0) {
        e.preventDefault();
        handleSelect(suggestions[highlightedIndex]);
      } else {
        closeDropdown();
      }
    }
  };

  return (
    <div className="relative">
      {leftIcon}
      <Input
        ref={inputRef}
        id={id}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={
          isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined
        }
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setDismissedForValue(null);
          setCursorPos(e.target.selectionStart ?? e.target.value.length);
          onChange(e.target.value);
        }}
        onFocus={(e) => {
          setFocused(true);
          syncCursor(e.currentTarget);
        }}
        onBlur={() => {
          setFocused(false);
          setHighlightedIndex(-1);
        }}
        onClick={(e) => syncCursor(e.currentTarget)}
        onKeyUp={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== 'Escape') {
            syncCursor(e.currentTarget);
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={className}
      />
      {isOpen &&
        dropdownRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[70] bg-transparent"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                closeDropdown();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            />
            <ul
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              onMouseLeave={() => setHighlightedIndex(-1)}
              style={{
                top: dropdownRect.top,
                left: dropdownRect.left,
                width: dropdownRect.width,
              }}
              className="fixed z-[71] max-h-[94px] overflow-y-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-xl animate-card-enter"
            >
              {suggestions.map((suggestion, idx) => {
                const active = idx === highlightedIndex;
                return (
                  <li
                    key={suggestion}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSelect(suggestion);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={cn(
                      'cursor-pointer rounded-lg px-2.5 py-1.5 text-xs transition-colors',
                      active
                        ? 'bg-[#EFE1CE] font-medium text-[#363945] dark:bg-[#363945] dark:text-[#EFE1CE]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                    )}
                  >
                    {suggestion}
                  </li>
                );
              })}
            </ul>
          </>,
          document.body,
        )}
    </div>
  );
}

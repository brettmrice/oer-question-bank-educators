import type React from 'react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { QuizSidebarMode, QuizSidebarView, QuizTimeSortMode } from './types';

export function useTimeSortMenu(
  activeMode: QuizSidebarMode,
  sidebarView: QuizSidebarView,
  onResetQuizSort: () => void,
) {
  const [timeSortMode, setTimeSortMode] = useState<QuizTimeSortMode>('updated');
  const [timeSortMenuOpen, setTimeSortMenuOpen] = useState(false);
  const [timeSortMenuPos, setTimeSortMenuPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const timeSortPinnedRef = useRef(false);
  const timeSortCloseTimerRef = useRef<number | null>(null);
  const timeSortTriggerRef = useRef<HTMLButtonElement | null>(null);
  const timeSortMenuRef = useRef<HTMLDivElement | null>(null);
  const timeSortMenuId = useId();

  const clearTimeSortCloseTimer = useCallback(() => {
    if (timeSortCloseTimerRef.current !== null) {
      window.clearTimeout(timeSortCloseTimerRef.current);
      timeSortCloseTimerRef.current = null;
    }
  }, []);

  const closeTimeSortMenu = useCallback(() => {
    clearTimeSortCloseTimer();
    timeSortPinnedRef.current = false;
    setTimeSortMenuOpen(false);
  }, [clearTimeSortCloseTimer]);

  const updateTimeSortMenuPosition = useCallback(() => {
    const rect = timeSortTriggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    setTimeSortMenuPos({
      top: rect.bottom,
      left: Math.max(8, Math.min(rect.left, viewportW - 168)),
    });
  }, []);

  const handleTimeSortMouseEnter = () => {
    clearTimeSortCloseTimer();
    if (!timeSortMenuOpen) {
      updateTimeSortMenuPosition();
      setTimeSortMenuOpen(true);
    }
  };

  const handleTimeSortMouseLeave = () => {
    if (timeSortPinnedRef.current) return;
    clearTimeSortCloseTimer();
    timeSortCloseTimerRef.current = window.setTimeout(() => {
      timeSortCloseTimerRef.current = null;
      setTimeSortMenuOpen(false);
    }, 150);
  };

  const handleTimeSortTriggerClick = () => {
    clearTimeSortCloseTimer();
    if (timeSortMenuOpen && timeSortPinnedRef.current) {
      closeTimeSortMenu();
      return;
    }
    updateTimeSortMenuPosition();
    timeSortPinnedRef.current = true;
    setTimeSortMenuOpen(true);
  };

  const handleSelectTimeSort = (mode: QuizTimeSortMode) => {
    setTimeSortMode(mode);
    onResetQuizSort();
    closeTimeSortMenu();
  };

  const focusTimeSortMenuItem = (index: number) => {
    const items =
      timeSortMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    if (!items || items.length === 0) return;
    const clamped = ((index % items.length) + items.length) % items.length;
    items[clamped]?.focus();
  };

  const handleTimeSortTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      clearTimeSortCloseTimer();
      updateTimeSortMenuPosition();
      timeSortPinnedRef.current = true;
      setTimeSortMenuOpen(true);
      const targetIdx = e.key === 'ArrowUp' ? 1 : 0;
      window.requestAnimationFrame(() => focusTimeSortMenuItem(targetIdx));
    } else if (e.key === 'Escape' && timeSortMenuOpen) {
      e.preventDefault();
      closeTimeSortMenu();
    }
  };

  const handleTimeSortMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      timeSortMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [],
    );
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusTimeSortMenuItem(currentIdx === -1 ? 0 : currentIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusTimeSortMenuItem(currentIdx === -1 ? items.length - 1 : currentIdx - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeTimeSortMenu();
      timeSortTriggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      closeTimeSortMenu();
    }
  };

  useEffect(() => {
    return () => {
      clearTimeSortCloseTimer();
    };
  }, [clearTimeSortCloseTimer]);

  useEffect(() => {
    if (activeMode !== 'myQuizzes' || sidebarView !== 'list') {
      closeTimeSortMenu();
    }
  }, [activeMode, sidebarView, closeTimeSortMenu]);

  useEffect(() => {
    if (!timeSortMenuOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        (target && timeSortTriggerRef.current?.contains(target)) ||
        (target && timeSortMenuRef.current?.contains(target))
      ) {
        return;
      }
      closeTimeSortMenu();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeTimeSortMenu();
        timeSortTriggerRef.current?.focus();
      }
    };

    const handleViewportChange = () => {
      closeTimeSortMenu();
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [timeSortMenuOpen, closeTimeSortMenu]);

  return {
    timeSortMode,
    timeSortMenuOpen,
    timeSortMenuPos,
    timeSortTriggerRef,
    timeSortMenuRef,
    timeSortMenuId,
    handleTimeSortMouseEnter,
    handleTimeSortMouseLeave,
    handleTimeSortTriggerClick,
    handleSelectTimeSort,
    handleTimeSortTriggerKeyDown,
    handleTimeSortMenuKeyDown,
  };
}

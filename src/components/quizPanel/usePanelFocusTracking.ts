import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { findQuestionLocation, type QuizStructure } from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';
import {
  JUMP_HIGHLIGHT_STEPS,
  type FocusedQuestionStore,
  type JumpHighlightState,
  type PanelTargetEntry,
} from './types';

interface UsePanelFocusTrackingOptions {
  quizId: string | null;
  visibleItems: Array<{ question: QuestionRecord; originalIndex: number }>;
  hasGroups: boolean;
  hasContainerStructure: boolean;
  normalizedStructure: QuizStructure | null;
  expandedQuestionIds: Set<string>;
  collapsedContainerIds: Set<string>;
  setCollapsedContainerIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  activeTopicFilter: QuizTopicFilter | null;
  scrollToQuestionRequest: { questionId: string; seq: number } | null;
  onActiveGroupChange?: (groupId: string | null) => void;
  onFocusedQuestionChange?: (questionId: string | null) => void;
  quizListRef: React.RefObject<HTMLDivElement | null>;
  cardRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
  panelTargetRefs: React.MutableRefObject<Map<string, PanelTargetEntry>>;
  isDraggingAnyRef: React.MutableRefObject<boolean>;
  effectiveFocusedQuestionIdRef: React.MutableRefObject<string | null>;
  focusedQuestionStore: FocusedQuestionStore;
  virtualScrollToQuestionRef: React.MutableRefObject<((questionId: string) => void) | null>;
}

export function usePanelFocusTracking({
  quizId,
  visibleItems,
  hasGroups,
  hasContainerStructure,
  normalizedStructure,
  expandedQuestionIds,
  collapsedContainerIds,
  setCollapsedContainerIds,
  activeTopicFilter,
  scrollToQuestionRequest,
  onActiveGroupChange,
  onFocusedQuestionChange,
  quizListRef,
  cardRefs,
  panelTargetRefs,
  isDraggingAnyRef,
  effectiveFocusedQuestionIdRef,
  focusedQuestionStore,
  virtualScrollToQuestionRef,
}: UsePanelFocusTrackingOptions) {
  const highlightTimerRef = useRef<number | null>(null);
  const jumpCountRef = useRef(0);
  const lastActiveGroupRef = useRef<string | null>(null);
  const lastFocusedQuestionRef = useRef<string | null>(null);
  const jumpTargetLockRef = useRef<{ questionId: string; expiresAt: number } | null>(null);
  const focusedQuestionIdRef = useRef<string | null>(null);
  const hoveredQuestionIdRef = useRef<string | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const [highlightState, setHighlightState] = useState<JumpHighlightState | null>(null);

  const visibleItemsRef = useRef(visibleItems);
  visibleItemsRef.current = visibleItems;
  const onFocusedQuestionChangeRef = useRef(onFocusedQuestionChange);
  onFocusedQuestionChangeRef.current = onFocusedQuestionChange;
  const computeActiveGroupRef = useRef<(() => void) | null>(null);

  const clearHighlightTimer = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const syncEffectiveFocusedQuestion = useCallback(() => {
    const hovered = hoveredQuestionIdRef.current;
    const items = visibleItemsRef.current;
    const next =
      !isDraggingAnyRef.current &&
      hovered &&
      items.some(({ question }) => question.id === hovered)
        ? hovered
        : focusedQuestionIdRef.current;

    if (next !== effectiveFocusedQuestionIdRef.current) {
      effectiveFocusedQuestionIdRef.current = next;
      focusedQuestionStore.notify();
      if (onFocusedQuestionChangeRef.current && lastFocusedQuestionRef.current !== next) {
        lastFocusedQuestionRef.current = next;
        onFocusedQuestionChangeRef.current(next);
      }
      computeActiveGroupRef.current?.();
    }
  }, [focusedQuestionStore, isDraggingAnyRef]);

  const resetFocusForQuiz = useCallback(() => {
    hoveredQuestionIdRef.current = null;
    syncEffectiveFocusedQuestion();
    pointerPosRef.current = null;
    clearHighlightTimer();
    jumpTargetLockRef.current = null;
    setHighlightState(null);
    jumpCountRef.current = 0;
  }, [clearHighlightTimer, syncEffectiveFocusedQuestion]);

  useEffect(() => {
    resetFocusForQuiz();
  }, [quizId, resetFocusForQuiz]);

  useEffect(() => {
    if (visibleItems.length === 0) {
      focusedQuestionIdRef.current = null;
      syncEffectiveFocusedQuestion();
      return;
    }
    if (visibleItems.length === 1) {
      focusedQuestionIdRef.current = visibleItems[0].question.id;
      syncEffectiveFocusedQuestion();
      return;
    }

    const container = quizListRef.current;
    if (!container) {
      focusedQuestionIdRef.current = visibleItems[0].question.id;
      syncEffectiveFocusedQuestion();
      return;
    }

    const computeFocusedQuestion = () => {
      const containerRect = container.getBoundingClientRect();
      const hasViewportBounds = containerRect.height > 0;

      const computeBestId = (): string => {
        const { scrollTop, clientHeight, scrollHeight } = container;
        if (scrollHeight <= clientHeight || scrollTop <= 2) {
          return visibleItems[0].question.id;
        }
        if (scrollTop + clientHeight >= scrollHeight - 2) {
          return visibleItems[visibleItems.length - 1].question.id;
        }

        const containerCenter = (containerRect.top + containerRect.bottom) / 2;

        let bestId = visibleItems[0].question.id;
        let bestFullyVisible = false;
        let bestVisible = -1;
        let bestDistance = Number.POSITIVE_INFINITY;
        let seenVisible = false;

        for (const { question } of visibleItems) {
          const el = cardRefs.current.get(question.id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (hasViewportBounds) {
            if (rect.bottom < containerRect.top) continue;
            if (rect.top > containerRect.bottom) {
              if (seenVisible || !hasContainerStructure) break;
              continue;
            }
          }
          seenVisible = true;
          const visibleHeight = Math.max(
            0,
            Math.min(rect.bottom, containerRect.bottom) - Math.max(rect.top, containerRect.top),
          );
          const isFullyVisible = rect.height > 0 && visibleHeight >= rect.height - 1;
          const centerDistance = Math.abs((rect.top + rect.bottom) / 2 - containerCenter);

          const beatsBest =
            isFullyVisible !== bestFullyVisible
              ? isFullyVisible
              : isFullyVisible
                ? centerDistance < bestDistance
                : visibleHeight > bestVisible + 1 ||
                  (Math.abs(visibleHeight - bestVisible) <= 1 && centerDistance < bestDistance);

          if (beatsBest) {
            bestId = question.id;
            bestFullyVisible = isFullyVisible;
            bestVisible = visibleHeight;
            bestDistance = centerDistance;
          }
        }

        return bestId;
      };

      const bestId = computeBestId();
      const lock = jumpTargetLockRef.current;
      if (lock) {
        if (Date.now() >= lock.expiresAt || bestId === lock.questionId) {
          jumpTargetLockRef.current = null;
        } else {
          focusedQuestionIdRef.current = lock.questionId;
          syncEffectiveFocusedQuestion();
          return;
        }
      }

      focusedQuestionIdRef.current = bestId;

      const pointerPos = pointerPosRef.current;
      if (pointerPos) {
        const { x, y } = pointerPos;
        let hitId: string | null = null;
        if (
          x >= containerRect.left &&
          x <= containerRect.right &&
          y >= containerRect.top &&
          y <= containerRect.bottom
        ) {
          for (const { question } of visibleItems) {
            const el = cardRefs.current.get(question.id);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (hasViewportBounds) {
              if (rect.bottom < containerRect.top) continue;
              if (rect.top > containerRect.bottom && !hasContainerStructure) break;
            }
            if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
              hitId = question.id;
              break;
            }
          }
        }
        hoveredQuestionIdRef.current = hitId;
      }

      syncEffectiveFocusedQuestion();
    };

    const clearJumpLock = () => {
      jumpTargetLockRef.current = null;
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointerPosRef.current = { x: e.clientX, y: e.clientY };
    };

    const handleMouseLeave = () => {
      pointerPosRef.current = null;
      hoveredQuestionIdRef.current = null;
      syncEffectiveFocusedQuestion();
    };

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeFocusedQuestion();
      });
    };

    computeFocusedQuestion();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });
    container.addEventListener('wheel', clearJumpLock, { passive: true });
    container.addEventListener('touchstart', clearJumpLock, { passive: true });
    container.addEventListener('pointerdown', clearJumpLock, { passive: true });
    container.addEventListener('mousemove', handleMouseMove, { passive: true });
    container.addEventListener('mouseleave', handleMouseLeave);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', scheduleUpdate);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', scheduleUpdate);
      container.removeEventListener('wheel', clearJumpLock);
      container.removeEventListener('touchstart', clearJumpLock);
      container.removeEventListener('pointerdown', clearJumpLock);
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mouseleave', handleMouseLeave);
      pointerPosRef.current = null;
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [
    visibleItems,
    expandedQuestionIds,
    collapsedContainerIds,
    hasContainerStructure,
    quizListRef,
    cardRefs,
    syncEffectiveFocusedQuestion,
  ]);

  useEffect(() => {
    syncEffectiveFocusedQuestion();
    if (
      onFocusedQuestionChange &&
      lastFocusedQuestionRef.current !== effectiveFocusedQuestionIdRef.current
    ) {
      lastFocusedQuestionRef.current = effectiveFocusedQuestionIdRef.current;
      onFocusedQuestionChange(effectiveFocusedQuestionIdRef.current);
    }
  }, [visibleItems, onFocusedQuestionChange, syncEffectiveFocusedQuestion]);

  useEffect(() => {
    if (!onActiveGroupChange) return;

    const emitActiveGroup = (groupId: string | null) => {
      if (lastActiveGroupRef.current !== groupId) {
        lastActiveGroupRef.current = groupId;
        onActiveGroupChange(groupId);
      }
    };

    if (!hasGroups || !normalizedStructure) {
      emitActiveGroup(null);
      return;
    }

    const container = quizListRef.current;
    const computeActiveGroup = () => {
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const anchorY = containerRect.top + 32;
        for (const entry of panelTargetRefs.current.values()) {
          if (entry.kind !== 'group' || !entry.groupId) continue;
          const rect = entry.el.getBoundingClientRect();
          if (rect.top <= anchorY && rect.bottom > anchorY) {
            emitActiveGroup(entry.groupId);
            return;
          }
        }
      }

      const currentFocusedId = effectiveFocusedQuestionIdRef.current;
      if (currentFocusedId) {
        const loc = findQuestionLocation(normalizedStructure, currentFocusedId);
        if (loc?.groupId) {
          emitActiveGroup(loc.groupId);
          return;
        }
      }

      emitActiveGroup(null);
    };

    computeActiveGroupRef.current = computeActiveGroup;

    if (!container) {
      computeActiveGroup();
      return () => {
        computeActiveGroupRef.current = null;
      };
    }

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeActiveGroup();
      });
    };

    computeActiveGroup();
    container.addEventListener('scroll', scheduleUpdate, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', scheduleUpdate);
    }

    return () => {
      computeActiveGroupRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', scheduleUpdate);
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [
    quizId,
    hasGroups,
    normalizedStructure,
    collapsedContainerIds,
    activeTopicFilter,
    onActiveGroupChange,
    quizListRef,
    panelTargetRefs,
  ]);

  useEffect(() => {
    return () => {
      lastActiveGroupRef.current = null;
      onActiveGroupChange?.(null);
    };
  }, [quizId, onActiveGroupChange]);

  useEffect(() => {
    return () => {
      lastFocusedQuestionRef.current = null;
      onFocusedQuestionChange?.(null);
    };
  }, [quizId, onFocusedQuestionChange]);

  useEffect(() => {
    if (!scrollToQuestionRequest) return;
    const { questionId } = scrollToQuestionRequest;

    jumpTargetLockRef.current = { questionId, expiresAt: Date.now() + 900 };
    hoveredQuestionIdRef.current = null;
    pointerPosRef.current = null;

    if (normalizedStructure) {
      const loc = findQuestionLocation(normalizedStructure, questionId);
      if (loc && (loc.sectionId || loc.groupId)) {
        setCollapsedContainerIds((prev) => {
          if (
            (!loc.sectionId || !prev.has(loc.sectionId)) &&
            (!loc.groupId || !prev.has(loc.groupId))
          ) {
            return prev;
          }
          const next = new Set(prev);
          if (loc.sectionId) next.delete(loc.sectionId);
          if (loc.groupId) next.delete(loc.groupId);
          return next;
        });
      }
    }

    const scrollTarget = () => {
      const el = cardRefs.current.get(questionId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        virtualScrollToQuestionRef.current?.(questionId);
      }
    };
    scrollTarget();
    const rafId = window.requestAnimationFrame(scrollTarget);

    focusedQuestionIdRef.current = questionId;
    syncEffectiveFocusedQuestion();
    clearHighlightTimer();

    const step =
      JUMP_HIGHLIGHT_STEPS[Math.min(jumpCountRef.current, JUMP_HIGHLIGHT_STEPS.length - 1)];
    jumpCountRef.current += 1;

    setHighlightState({
      questionId,
      phase: 'active',
      fadeMs: step.fadeMs,
    });

    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightState((prev) =>
        prev && prev.questionId === questionId ? { ...prev, phase: 'fading' } : prev,
      );
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightState((prev) => (prev && prev.questionId === questionId ? null : prev));
        highlightTimerRef.current = null;
      }, step.fadeMs);
    }, step.holdMs);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    scrollToQuestionRequest,
    normalizedStructure,
    setCollapsedContainerIds,
    cardRefs,
    virtualScrollToQuestionRef,
    syncEffectiveFocusedQuestion,
    clearHighlightTimer,
  ]);

  useEffect(() => {
    return () => {
      clearHighlightTimer();
    };
  }, [clearHighlightTimer]);

  return {
    jumpTargetLockRef,
    hoveredQuestionIdRef,
    highlightState,
    syncEffectiveFocusedQuestion,
  };
}

import { useCallback, useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import { findQuestionLocation, type QuizStructure } from '@/lib/quizStructure';
import {
  setRowActiveDomState,
  type ActiveRowEntry,
  type ManagePane,
  type QuestionSortState,
  type QuizSidebarView,
} from './types';

interface UseOutlineActiveScrollOptions {
  sidebarView: QuizSidebarView;
  managePane: ManagePane;
  renderedManagedQuizId: string | null;
  renderedManagedPrebuiltId: string | null;
  showManageView: boolean;
  showManageQuestionsCard: boolean;
  questionSort: QuestionSortState | null;
  isDraggingAny: boolean;
  isOutlineDragging: boolean;
  collapsedOutlineIds: Set<string>;
  normalizedManagedStructure: QuizStructure | null;
  showStructuredOutline: boolean;
  activeQuizQuestionIdProp: string | null;
  activeQuizQuestionStore: ActiveQuestionStore | null;
  manageScrollRef: RefObject<HTMLDivElement | null>;
  isPointerOverManageListRef: MutableRefObject<boolean>;
  questionRowElByIdRef: RefObject<Map<string, HTMLElement>>;
  containerHeaderElByIdRef: RefObject<Map<string, HTMLElement>>;
  activeRowTargetByIdRef: RefObject<Map<string, ActiveRowEntry>>;
  appliedActiveQuestionIdRef: MutableRefObject<string | null>;
  activeScrollRafRef: MutableRefObject<number | null>;
}

export function useOutlineActiveScroll({
  sidebarView,
  managePane,
  renderedManagedQuizId,
  renderedManagedPrebuiltId,
  showManageView,
  showManageQuestionsCard,
  questionSort,
  isDraggingAny,
  isOutlineDragging,
  collapsedOutlineIds,
  normalizedManagedStructure,
  showStructuredOutline,
  activeQuizQuestionIdProp,
  activeQuizQuestionStore,
  manageScrollRef,
  isPointerOverManageListRef,
  questionRowElByIdRef,
  containerHeaderElByIdRef,
  activeRowTargetByIdRef,
  appliedActiveQuestionIdRef,
  activeScrollRafRef,
}: UseOutlineActiveScrollOptions) {
  useEffect(() => {
    isPointerOverManageListRef.current = false;
  }, [sidebarView, renderedManagedQuizId, renderedManagedPrebuiltId, isPointerOverManageListRef]);

  useEffect(() => {
    if (!showManageView || !showManageQuestionsCard) {
      isPointerOverManageListRef.current = false;
      return;
    }
    const el = manageScrollRef.current;
    if (!el) return;

    const handlePointerEnter = () => {
      isPointerOverManageListRef.current = true;
    };
    const handlePointerLeave = () => {
      isPointerOverManageListRef.current = false;
    };

    el.addEventListener('pointerenter', handlePointerEnter);
    el.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      el.removeEventListener('pointerenter', handlePointerEnter);
      el.removeEventListener('pointerleave', handlePointerLeave);
      isPointerOverManageListRef.current = false;
    };
  }, [showManageView, showManageQuestionsCard, manageScrollRef, isPointerOverManageListRef]);

  const autoScrollStateRef = useRef({
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
  });
  autoScrollStateRef.current = {
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
  };

  const scrollActiveQuestionIntoView = useCallback(
    (targetQuestionId: string | null) => {
      const state = autoScrollStateRef.current;
      if (state.sidebarView !== 'manage' || state.managePane !== 'questions') return;
      if (!targetQuestionId) return;
      if (state.questionSort !== null) return;
      if (state.isDraggingAny || state.isOutlineDragging) return;
      if (isPointerOverManageListRef.current) return;

      const container = manageScrollRef.current;
      if (!container || container.scrollHeight <= container.clientHeight) return;

      let targetEl: HTMLElement | null =
        questionRowElByIdRef.current.get(targetQuestionId) ?? null;

      if (!targetEl && state.showStructuredOutline && state.normalizedManagedStructure) {
        const loc = findQuestionLocation(state.normalizedManagedStructure, targetQuestionId);
        if (loc?.sectionId && state.collapsedOutlineIds.has(loc.sectionId)) {
          targetEl = containerHeaderElByIdRef.current.get(loc.sectionId) ?? null;
        } else if (loc?.groupId && state.collapsedOutlineIds.has(loc.groupId)) {
          targetEl = containerHeaderElByIdRef.current.get(loc.groupId) ?? null;
        }
      }

      if (!targetEl) return;

      const containerRect = container.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const targetCenter =
        targetRect.top - containerRect.top + container.scrollTop + targetRect.height / 2;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const desiredScrollTop = Math.max(
        0,
        Math.min(maxScroll, targetCenter - container.clientHeight / 2),
      );
      if (Math.abs(container.scrollTop - desiredScrollTop) < 2) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (typeof container.scrollTo === 'function') {
        container.scrollTo({
          top: desiredScrollTop,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      } else {
        container.scrollTop = desiredScrollTop;
      }
    },
    [manageScrollRef, isPointerOverManageListRef, questionRowElByIdRef, containerHeaderElByIdRef],
  );

  useEffect(() => {
    const currentId = activeQuizQuestionStore
      ? activeQuizQuestionStore.get()
      : activeQuizQuestionIdProp;
    appliedActiveQuestionIdRef.current = currentId;
    scrollActiveQuestionIntoView(currentId);
  }, [
    activeQuizQuestionIdProp,
    activeQuizQuestionStore,
    sidebarView,
    managePane,
    questionSort,
    isDraggingAny,
    isOutlineDragging,
    collapsedOutlineIds,
    normalizedManagedStructure,
    showStructuredOutline,
    scrollActiveQuestionIntoView,
    appliedActiveQuestionIdRef,
  ]);

  useEffect(() => {
    if (!activeQuizQuestionStore) return;
    const applyFromStore = () => {
      const nextId = activeQuizQuestionStore.get();
      const prevId = appliedActiveQuestionIdRef.current;
      if (prevId !== nextId) {
        if (prevId) setRowActiveDomState(activeRowTargetByIdRef.current.get(prevId), false);
        if (nextId) setRowActiveDomState(activeRowTargetByIdRef.current.get(nextId), true);
        appliedActiveQuestionIdRef.current = nextId;
      }
      if (activeScrollRafRef.current !== null) {
        window.cancelAnimationFrame(activeScrollRafRef.current);
      }
      activeScrollRafRef.current = window.requestAnimationFrame(() => {
        activeScrollRafRef.current = null;
        scrollActiveQuestionIntoView(activeQuizQuestionStore.get());
      });
    };
    applyFromStore();
    const unsubscribe = activeQuizQuestionStore.subscribe(applyFromStore);
    return () => {
      unsubscribe();
      if (activeScrollRafRef.current !== null) {
        window.cancelAnimationFrame(activeScrollRafRef.current);
        activeScrollRafRef.current = null;
      }
    };
  }, [
    activeQuizQuestionStore,
    scrollActiveQuestionIntoView,
    appliedActiveQuestionIdRef,
    activeRowTargetByIdRef,
    activeScrollRafRef,
  ]);
}

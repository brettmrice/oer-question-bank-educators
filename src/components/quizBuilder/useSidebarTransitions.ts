import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PreBuiltQuizSummary } from '@/types/question';
import type { ManagePane, QuizSidebarMode, QuizSidebarView } from './types';

interface UseSidebarTransitionsOptions {
  isManagedControlled: boolean;
  isManagedPrebuiltControlled: boolean;
  managedQuizIdProp: string | null | undefined;
  managedPrebuiltProp: PreBuiltQuizSummary | null | undefined;
  myQuizzesScrollRef: React.RefObject<HTMLDivElement | null>;
  prebuiltsScrollRef: React.RefObject<HTMLDivElement | null>;
  manageScrollRef: React.RefObject<HTMLDivElement | null>;
  inlineManagerRef: React.RefObject<HTMLDivElement | null>;
  onModeChange?: (mode: QuizSidebarMode) => void;
  onManageResetState: () => void;
}

export function useSidebarTransitions({
  isManagedControlled,
  isManagedPrebuiltControlled,
  managedQuizIdProp,
  managedPrebuiltProp,
  myQuizzesScrollRef,
  prebuiltsScrollRef,
  manageScrollRef,
  inlineManagerRef,
  onModeChange,
  onManageResetState,
}: UseSidebarTransitionsOptions) {
  const [activeMode, setActiveMode] = useState<QuizSidebarMode>('myQuizzes');
  const [transitionState, setTransitionState] = useState<{
    from: QuizSidebarMode;
    to: QuizSidebarMode;
    slid: boolean;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const scrollTopByModeRef = useRef<Record<QuizSidebarMode, number>>({
    myQuizzes: 0,
    prebuilts: 0,
  });

  const [internalSidebarView, setInternalSidebarView] = useState<QuizSidebarView>('list');
  const [internalManagedQuizId, setInternalManagedQuizId] = useState<string | null>(null);
  const [internalManagedPrebuilt, setInternalManagedPrebuilt] =
    useState<PreBuiltQuizSummary | null>(null);

  const effectiveManagedQuizId = isManagedControlled
    ? (managedQuizIdProp ?? null)
    : internalManagedQuizId;
  const effectiveManagedPrebuilt = isManagedPrebuiltControlled
    ? (managedPrebuiltProp ?? null)
    : internalManagedPrebuilt;
  const hasManagedTarget = Boolean(effectiveManagedQuizId || effectiveManagedPrebuilt);
  const sidebarView: QuizSidebarView =
    isManagedControlled || isManagedPrebuiltControlled
      ? hasManagedTarget
        ? 'manage'
        : 'list'
      : internalSidebarView;

  const exitingManagedQuizIdRef = useRef<string | null>(null);
  const exitingManagedPrebuiltRef = useRef<PreBuiltQuizSummary | null>(null);
  if (effectiveManagedQuizId) {
    exitingManagedQuizIdRef.current = effectiveManagedQuizId;
    exitingManagedPrebuiltRef.current = null;
  } else if (effectiveManagedPrebuilt) {
    exitingManagedPrebuiltRef.current = effectiveManagedPrebuilt;
    exitingManagedQuizIdRef.current = null;
  }
  const prevSidebarViewRef = useRef<QuizSidebarView>(sidebarView);

  const [viewTransition, setViewTransition] = useState<{
    from: QuizSidebarView;
    to: QuizSidebarView;
    slid: boolean;
  } | null>(null);
  const viewTimerRef = useRef<number | null>(null);
  const viewRaf1Ref = useRef<number | null>(null);
  const viewRaf2Ref = useRef<number | null>(null);
  const manageQuestionsScrollTopRef = useRef(0);

  const [managePane, setManagePane] = useState<ManagePane>('questions');
  const [managePaneTransition, setManagePaneTransition] = useState<{
    from: ManagePane;
    to: ManagePane;
    slid: boolean;
  } | null>(null);
  const managePaneTimerRef = useRef<number | null>(null);
  const managePaneRaf1Ref = useRef<number | null>(null);
  const managePaneRaf2Ref = useRef<number | null>(null);

  const clearTransitionTimers = useCallback(() => {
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
  }, []);

  const clearViewTransitionTimers = useCallback(() => {
    if (viewTimerRef.current !== null) {
      window.clearTimeout(viewTimerRef.current);
      viewTimerRef.current = null;
    }
    if (viewRaf1Ref.current !== null) {
      window.cancelAnimationFrame(viewRaf1Ref.current);
      viewRaf1Ref.current = null;
    }
    if (viewRaf2Ref.current !== null) {
      window.cancelAnimationFrame(viewRaf2Ref.current);
      viewRaf2Ref.current = null;
    }
  }, []);

  const clearManagePaneTimers = useCallback(() => {
    if (managePaneTimerRef.current !== null) {
      window.clearTimeout(managePaneTimerRef.current);
      managePaneTimerRef.current = null;
    }
    if (managePaneRaf1Ref.current !== null) {
      window.cancelAnimationFrame(managePaneRaf1Ref.current);
      managePaneRaf1Ref.current = null;
    }
    if (managePaneRaf2Ref.current !== null) {
      window.cancelAnimationFrame(managePaneRaf2Ref.current);
      managePaneRaf2Ref.current = null;
    }
  }, []);

  const resetManagePane = useCallback(() => {
    clearManagePaneTimers();
    setManagePaneTransition(null);
    setManagePane('questions');
  }, [clearManagePaneTimers]);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
      clearViewTransitionTimers();
      clearManagePaneTimers();
    };
  }, [clearTransitionTimers, clearViewTransitionTimers, clearManagePaneTimers]);

  const startViewTransition = useCallback(
    (from: QuizSidebarView, to: QuizSidebarView) => {
      clearViewTransitionTimers();
      setViewTransition({ from, to, slid: false });
      viewRaf1Ref.current = window.requestAnimationFrame(() => {
        viewRaf1Ref.current = null;
        viewRaf2Ref.current = window.requestAnimationFrame(() => {
          viewRaf2Ref.current = null;
          setViewTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      viewTimerRef.current = window.setTimeout(() => {
        if (to === 'list') {
          exitingManagedQuizIdRef.current = null;
          exitingManagedPrebuiltRef.current = null;
        }
        setViewTransition(null);
        viewTimerRef.current = null;
      }, 340);
    },
    [clearViewTransitionTimers],
  );

  const handleViewChange = useCallback(
    (nextView: QuizSidebarView) => {
      if (nextView === sidebarView) return;
      prevSidebarViewRef.current = nextView;
      startViewTransition(sidebarView, nextView);
      setInternalSidebarView(nextView);
    },
    [sidebarView, startViewTransition],
  );

  useLayoutEffect(() => {
    if (!isManagedControlled) {
      prevSidebarViewRef.current = sidebarView;
      return;
    }
    const prev = prevSidebarViewRef.current;
    if (prev === sidebarView) return;
    prevSidebarViewRef.current = sidebarView;
    onManageResetState();
    startViewTransition(prev, sidebarView);
  }, [isManagedControlled, sidebarView, startViewTransition, onManageResetState]);

  const handleModeChange = useCallback(
    (nextMode: QuizSidebarMode) => {
      if (nextMode === activeMode) return;
      if (activeMode === 'myQuizzes' && myQuizzesScrollRef.current) {
        scrollTopByModeRef.current.myQuizzes = myQuizzesScrollRef.current.scrollTop;
      } else if (activeMode === 'prebuilts' && prebuiltsScrollRef.current) {
        scrollTopByModeRef.current.prebuilts = prebuiltsScrollRef.current.scrollTop;
      }
      clearTransitionTimers();

      setTransitionState({ from: activeMode, to: nextMode, slid: false });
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

      setActiveMode(nextMode);
      onModeChange?.(nextMode);
    },
    [activeMode, clearTransitionTimers, myQuizzesScrollRef, prebuiltsScrollRef, onModeChange],
  );

  const handleManagePaneChange = useCallback(
    (nextPane: ManagePane) => {
      if (nextPane === managePane) return;
      if (managePane === 'questions' && manageScrollRef.current) {
        manageQuestionsScrollTopRef.current = manageScrollRef.current.scrollTop;
      }
      clearManagePaneTimers();

      setManagePaneTransition({ from: managePane, to: nextPane, slid: false });
      managePaneRaf1Ref.current = window.requestAnimationFrame(() => {
        managePaneRaf1Ref.current = null;
        managePaneRaf2Ref.current = window.requestAnimationFrame(() => {
          managePaneRaf2Ref.current = null;
          setManagePaneTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      managePaneTimerRef.current = window.setTimeout(() => {
        setManagePaneTransition(null);
        managePaneTimerRef.current = null;
      }, 340);

      setManagePane(nextPane);
    },
    [managePane, manageScrollRef, clearManagePaneTimers],
  );

  useEffect(() => {
    manageQuestionsScrollTopRef.current = 0;
    resetManagePane();
  }, [effectiveManagedQuizId, effectiveManagedPrebuilt?.id, resetManagePane]);

  useEffect(() => {
    if (sidebarView !== 'manage') {
      resetManagePane();
    }
  }, [sidebarView, resetManagePane]);

  useEffect(() => {
    if (sidebarView !== 'manage' || managePane !== 'export') return;

    const handleOutsideInteraction = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      const container = inlineManagerRef.current;
      if (!container || container.contains(event.target)) return;
      const aside = container.closest('aside');
      if (aside && aside.contains(event.target)) return;
      handleManagePaneChange('questions');
    };

    document.addEventListener('pointerdown', handleOutsideInteraction, true);
    document.addEventListener('wheel', handleOutsideInteraction, { capture: true, passive: true });
    document.addEventListener('scroll', handleOutsideInteraction, { capture: true, passive: true });

    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction, true);
      document.removeEventListener('wheel', handleOutsideInteraction, true);
      document.removeEventListener('scroll', handleOutsideInteraction, true);
    };
  }, [sidebarView, managePane, inlineManagerRef, handleManagePaneChange]);

  const isTransitioning = transitionState !== null;
  const showMyQuizzesPanel = activeMode === 'myQuizzes' || isTransitioning;
  const showPrebuiltsPanel = activeMode === 'prebuilts' || isTransitioning;
  const trackMode = transitionState
    ? transitionState.slid
      ? transitionState.to
      : transitionState.from
    : activeMode;

  const isViewTransitioning = viewTransition !== null;
  const showListView = sidebarView === 'list' || isViewTransitioning;
  const showManageView = sidebarView === 'manage' || isViewTransitioning;
  const outerTrackView = viewTransition
    ? viewTransition.slid
      ? viewTransition.to
      : viewTransition.from
    : sidebarView;

  const isManagePaneTransitioning = managePaneTransition !== null;
  const showManageQuestionsCard = managePane === 'questions' || isManagePaneTransitioning;
  const showManageExportCard = managePane === 'export' || isManagePaneTransitioning;
  const managePaneTrack = managePaneTransition
    ? managePaneTransition.slid
      ? managePaneTransition.to
      : managePaneTransition.from
    : managePane;

  useLayoutEffect(() => {
    if (showManageView && showManageQuestionsCard && manageScrollRef.current) {
      manageScrollRef.current.scrollTop = manageQuestionsScrollTopRef.current;
    }
  }, [showManageView, showManageQuestionsCard, manageScrollRef]);

  useLayoutEffect(() => {
    if (showMyQuizzesPanel && myQuizzesScrollRef.current) {
      myQuizzesScrollRef.current.scrollTop = scrollTopByModeRef.current.myQuizzes;
    }
  }, [showMyQuizzesPanel, myQuizzesScrollRef]);

  useLayoutEffect(() => {
    if (showPrebuiltsPanel && prebuiltsScrollRef.current) {
      prebuiltsScrollRef.current.scrollTop = scrollTopByModeRef.current.prebuilts;
    }
  }, [showPrebuiltsPanel, prebuiltsScrollRef]);

  return {
    activeMode,
    transitionState,
    setTransitionState,
    clearTransitionTimers,
    handleModeChange,
    sidebarView,
    viewTransition,
    setViewTransition,
    clearViewTransitionTimers,
    startViewTransition,
    handleViewChange,
    prevSidebarViewRef,
    exitingManagedQuizIdRef,
    exitingManagedPrebuiltRef,
    effectiveManagedQuizId,
    effectiveManagedPrebuilt,
    internalSidebarView,
    setInternalSidebarView,
    internalManagedQuizId,
    setInternalManagedQuizId,
    setInternalManagedPrebuilt,
    manageQuestionsScrollTopRef,
    managePane,
    managePaneTransition,
    setManagePaneTransition,
    clearManagePaneTimers,
    resetManagePane,
    handleManagePaneChange,
    isTransitioning,
    showMyQuizzesPanel,
    showPrebuiltsPanel,
    trackMode,
    isViewTransitioning,
    showListView,
    showManageView,
    outerTrackView,
    isManagePaneTransitioning,
    showManageQuestionsCard,
    showManageExportCard,
    managePaneTrack,
  };
}

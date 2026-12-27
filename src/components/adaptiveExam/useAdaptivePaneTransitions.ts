import { useCallback, useEffect, useRef, useState } from 'react';
import type { HistorySubView, SetupPane } from '@/components/adaptiveExam/adaptiveExamHelpers';

export function useAdaptivePaneTransitions() {
  const [setupPane, setSetupPane] = useState<SetupPane>('config');
  const [setupPaneTransition, setSetupPaneTransition] = useState<{
    from: SetupPane;
    to: SetupPane;
    slid: boolean;
  } | null>(null);
  const setupPaneTimerRef = useRef<number | null>(null);
  const setupPaneRaf1Ref = useRef<number | null>(null);
  const setupPaneRaf2Ref = useRef<number | null>(null);

  const [historySubView, setHistorySubView] = useState<HistorySubView>('list');
  const [historySubViewTransition, setHistorySubViewTransition] = useState<{
    from: HistorySubView;
    to: HistorySubView;
    slid: boolean;
  } | null>(null);
  const historySubViewTimerRef = useRef<number | null>(null);
  const historySubViewRaf1Ref = useRef<number | null>(null);
  const historySubViewRaf2Ref = useRef<number | null>(null);

  const clearSetupPaneTimers = useCallback(() => {
    if (setupPaneTimerRef.current !== null) {
      window.clearTimeout(setupPaneTimerRef.current);
      setupPaneTimerRef.current = null;
    }
    if (setupPaneRaf1Ref.current !== null) {
      window.cancelAnimationFrame(setupPaneRaf1Ref.current);
      setupPaneRaf1Ref.current = null;
    }
    if (setupPaneRaf2Ref.current !== null) {
      window.cancelAnimationFrame(setupPaneRaf2Ref.current);
      setupPaneRaf2Ref.current = null;
    }
  }, []);

  const clearHistorySubViewTimers = useCallback(() => {
    if (historySubViewTimerRef.current !== null) {
      window.clearTimeout(historySubViewTimerRef.current);
      historySubViewTimerRef.current = null;
    }
    if (historySubViewRaf1Ref.current !== null) {
      window.cancelAnimationFrame(historySubViewRaf1Ref.current);
      historySubViewRaf1Ref.current = null;
    }
    if (historySubViewRaf2Ref.current !== null) {
      window.cancelAnimationFrame(historySubViewRaf2Ref.current);
      historySubViewRaf2Ref.current = null;
    }
  }, []);

  const resetHistorySubView = useCallback(
    (targetView: HistorySubView = 'list') => {
      clearHistorySubViewTimers();
      setHistorySubViewTransition(null);
      setHistorySubView(targetView);
    },
    [clearHistorySubViewTimers],
  );

  const handleHistorySubViewChange = useCallback(
    (nextView: HistorySubView) => {
      if (nextView === historySubView) return;
      clearHistorySubViewTimers();

      setHistorySubViewTransition({ from: historySubView, to: nextView, slid: false });
      historySubViewRaf1Ref.current = window.requestAnimationFrame(() => {
        historySubViewRaf1Ref.current = null;
        historySubViewRaf2Ref.current = window.requestAnimationFrame(() => {
          historySubViewRaf2Ref.current = null;
          setHistorySubViewTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      historySubViewTimerRef.current = window.setTimeout(() => {
        setHistorySubViewTransition(null);
        historySubViewTimerRef.current = null;
      }, 340);

      setHistorySubView(nextView);
    },
    [historySubView, clearHistorySubViewTimers],
  );

  const resetSetupPane = useCallback(
    (targetPane: SetupPane = 'config') => {
      clearSetupPaneTimers();
      setSetupPaneTransition(null);
      setSetupPane(targetPane);
      resetHistorySubView('list');
    },
    [clearSetupPaneTimers, resetHistorySubView],
  );

  const handleSetupPaneChange = useCallback(
    (nextPane: SetupPane) => {
      if (nextPane === setupPane) return;
      clearSetupPaneTimers();
      if (nextPane === 'history') {
        resetHistorySubView('list');
      }

      setSetupPaneTransition({ from: setupPane, to: nextPane, slid: false });
      setupPaneRaf1Ref.current = window.requestAnimationFrame(() => {
        setupPaneRaf1Ref.current = null;
        setupPaneRaf2Ref.current = window.requestAnimationFrame(() => {
          setupPaneRaf2Ref.current = null;
          setSetupPaneTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      setupPaneTimerRef.current = window.setTimeout(() => {
        setSetupPaneTransition(null);
        setupPaneTimerRef.current = null;
      }, 340);

      setSetupPane(nextPane);
    },
    [setupPane, clearSetupPaneTimers, resetHistorySubView],
  );

  useEffect(() => {
    return () => {
      clearSetupPaneTimers();
      clearHistorySubViewTimers();
    };
  }, [clearSetupPaneTimers, clearHistorySubViewTimers]);

  return {
    setupPane,
    setupPaneTransition,
    handleSetupPaneChange,
    resetSetupPane,
    historySubView,
    historySubViewTransition,
    handleHistorySubViewChange,
  };
}

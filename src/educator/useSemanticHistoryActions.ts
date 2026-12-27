import type React from 'react';
import { useCallback } from 'react';
import type { SemanticSearchHistoryEntry, SidebarMode } from '@/components/FilterSidebar';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import {
  clearUnlockedSemanticSearchHistory,
  deleteSemanticSearchHistory,
  upsertSemanticSearchHistory,
} from '@/lib/quizStore';
import type { QuestionRange } from '@/lib/variantGrouping';
import { DEFAULT_FILTERS, type FilterState } from '@/types/question';

interface UseSemanticHistoryActionsOptions {
  semanticSearchHistory: SemanticSearchHistoryEntry[];
  semanticSearchHistoryRef: React.MutableRefObject<SemanticSearchHistoryEntry[]>;
  activeKeywordHistoryIdRef: React.MutableRefObject<string | null>;
  activeSemanticHistoryIdRef: React.MutableRefObject<string | null>;
  setSemanticSearchHistory: React.Dispatch<React.SetStateAction<SemanticSearchHistoryEntry[]>>;
  setActiveSemanticHistoryId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  setSidebarMode: React.Dispatch<React.SetStateAction<SidebarMode>>;
  setSemanticPrompt: React.Dispatch<React.SetStateAction<string>>;
  setUnfilteredSemanticResults: React.Dispatch<React.SetStateAction<HybridRankedItem[]>>;
  setUnfilteredSemanticRanges: React.Dispatch<
    React.SetStateAction<Record<string, QuestionRange>>
  >;
  setFiltersByMode: React.Dispatch<React.SetStateAction<Record<SidebarMode, FilterState>>>;
  applyModeFilterPatch: (
    prev: Record<SidebarMode, FilterState>,
    targetMode: SidebarMode,
    patch: Partial<FilterState>,
  ) => Record<SidebarMode, FilterState>;
}

export function useSemanticHistoryActions({
  semanticSearchHistory,
  semanticSearchHistoryRef,
  activeKeywordHistoryIdRef,
  activeSemanticHistoryIdRef,
  setSemanticSearchHistory,
  setActiveSemanticHistoryId,
  setActiveView,
  setSidebarMode,
  setSemanticPrompt,
  setUnfilteredSemanticResults,
  setUnfilteredSemanticRanges,
  setFiltersByMode,
  applyModeFilterPatch,
}: UseSemanticHistoryActionsOptions) {
  const handleRestoreSemanticHistory = useCallback(
    (entryId: string) => {
      const entry = semanticSearchHistory.find((item) => item.id === entryId);
      if (!entry) return;
      activeSemanticHistoryIdRef.current = entry.id;
      setActiveSemanticHistoryId(entry.id);
      setActiveView('explore');
      setSidebarMode('search');
      if (entry.kind === 'keyword') {
        activeKeywordHistoryIdRef.current = entry.id;
        setSemanticPrompt('');
        setUnfilteredSemanticResults([]);
        setUnfilteredSemanticRanges({});
        setFiltersByMode((prev) =>
          applyModeFilterPatch(prev, 'search', {
            ...DEFAULT_FILTERS,
            ...entry.filters,
            keyword: entry.prompt,
            page: 1,
          }),
        );
      } else {
        activeKeywordHistoryIdRef.current = null;
        setSemanticPrompt(entry.prompt);
        setFiltersByMode((prev) =>
          applyModeFilterPatch(prev, 'search', {
            ...DEFAULT_FILTERS,
            ...entry.filters,
            keyword: '',
            page: 1,
          }),
        );
      }
    },
    [
      activeKeywordHistoryIdRef,
      activeSemanticHistoryIdRef,
      applyModeFilterPatch,
      semanticSearchHistory,
      setActiveSemanticHistoryId,
      setActiveView,
      setFiltersByMode,
      setSemanticPrompt,
      setSidebarMode,
      setUnfilteredSemanticRanges,
      setUnfilteredSemanticResults,
    ],
  );

  const handleToggleSemanticLock = useCallback(
    (entryId: string) => {
      setSemanticSearchHistory((prev) =>
        prev.map((entry) => {
          if (entry.id !== entryId) return entry;
          const updated = { ...entry, locked: !entry.locked };
          upsertSemanticSearchHistory(updated).catch(() => {});
          return updated;
        }),
      );
    },
    [setSemanticSearchHistory],
  );

  const handleDeleteSemanticHistory = useCallback(
    (entryId: string) => {
      const target = semanticSearchHistoryRef.current.find((e) => e.id === entryId);
      if (target?.locked) return;
      setSemanticSearchHistory((prev) => prev.filter((entry) => entry.id !== entryId));
      if (activeKeywordHistoryIdRef.current === entryId) {
        activeKeywordHistoryIdRef.current = null;
      }
      if (activeSemanticHistoryIdRef.current === entryId) {
        activeSemanticHistoryIdRef.current = null;
        setActiveSemanticHistoryId(null);
      }
      deleteSemanticSearchHistory(entryId).catch(() => {});
    },
    [
      activeKeywordHistoryIdRef,
      activeSemanticHistoryIdRef,
      semanticSearchHistoryRef,
      setActiveSemanticHistoryId,
      setSemanticSearchHistory,
    ],
  );

  const handleClearUnlockedSemanticHistory = useCallback(() => {
    setSemanticSearchHistory((prev) => prev.filter((entry) => Boolean(entry.locked)));
    const activeKwEntry = activeKeywordHistoryIdRef.current
      ? semanticSearchHistoryRef.current.find((e) => e.id === activeKeywordHistoryIdRef.current)
      : undefined;
    if (activeKwEntry && !activeKwEntry.locked) {
      activeKeywordHistoryIdRef.current = null;
    }
    const activeEntry = activeSemanticHistoryIdRef.current
      ? semanticSearchHistoryRef.current.find((e) => e.id === activeSemanticHistoryIdRef.current)
      : undefined;
    if (activeEntry && !activeEntry.locked) {
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
    }
    clearUnlockedSemanticSearchHistory().catch(() => {});
  }, [
    activeKeywordHistoryIdRef,
    activeSemanticHistoryIdRef,
    semanticSearchHistoryRef,
    setActiveSemanticHistoryId,
    setSemanticSearchHistory,
  ]);

  const handleToggleSemanticQuizLink = useCallback(
    (entryId: string, quizId: string) => {
      setSemanticSearchHistory((prev) =>
        prev.map((entry) => {
          if (entry.id !== entryId) return entry;
          const current = entry.linkedQuizIds ?? [];
          const nextLinked = current.includes(quizId)
            ? current.filter((id) => id !== quizId)
            : [...current, quizId];
          const updated = { ...entry, linkedQuizIds: nextLinked };
          upsertSemanticSearchHistory(updated).catch(() => {});
          return updated;
        }),
      );
    },
    [setSemanticSearchHistory],
  );

  const handleUpdateSemanticNote = useCallback(
    (entryId: string, note: string) => {
      setSemanticSearchHistory((prev) =>
        prev.map((entry) => {
          if (entry.id !== entryId) return entry;
          const updated = { ...entry, note: note || undefined };
          upsertSemanticSearchHistory(updated).catch(() => {});
          return updated;
        }),
      );
    },
    [setSemanticSearchHistory],
  );

  return {
    handleRestoreSemanticHistory,
    handleToggleSemanticLock,
    handleDeleteSemanticHistory,
    handleClearUnlockedSemanticHistory,
    handleToggleSemanticQuizLink,
    handleUpdateSemanticNote,
  };
}

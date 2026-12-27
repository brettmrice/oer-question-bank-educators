import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getActiveWorkspaceScope,
  type QuestionRating,
  type QuizWorkspaceRecord,
  type RemixedQuestionRecord,
  type SavedQuestionRecord,
} from '@/lib/db';
import { fetchQuestionsByIds, resolveCandidateShards } from '@/lib/duckdb';
import {
  getLastLocalImportBatch,
  inspectLocalGuestWorkspace,
  type LastLocalImportBatch,
  type LocalGuestSnapshot,
} from '@/lib/localImport';
import { samplePoolGroupQuestionIds } from '@/lib/poolGroupSampler';
import {
  addQuestionsToQuiz,
  addQuizGroup,
  addQuizSection,
  bulkGroupQuizQuestions,
  bulkMoveQuizQuestionsToSection,
  convertPoolGroupToFixed,
  createQuiz,
  deleteQuiz,
  deleteQuizGroup,
  deleteQuizSection,
  getActiveQuizId,
  getBackupStatus,
  listQuizzes,
  listSavedQuestions,
  listSemanticSearchHistory,
  makeUniqueQuizName,
  moveQuizGroup,
  moveQuizQuestion,
  moveQuizSection,
  recordQuizTopicCodes,
  removeQuestionFromQuiz,
  renameQuiz,
  reorderQuizContainerItem,
  reorderQuizQuestion,
  setActiveQuizId as persistActiveQuizId,
  updateQuestionMark,
  updateQuizGroup,
  updateQuizSection,
  type BackupStatus,
} from '@/lib/quizStore';
import {
  findGroupNode,
  getQuizDeliveredAndPoolCounts,
  type QuizAddTarget,
  type QuizContainerRef,
} from '@/lib/quizStructure';
import { deleteRemixedQuestion, listAllRemixes } from '@/lib/remixStore';
import type { SemanticSearchHistoryEntry } from '@/components/FilterSidebar';
import type {
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

interface UseEducatorQuizActionsOptions {
  manifest: ManifestData | null;
  displayManagedQuizId: string | null;
  displayManagedPrebuilt: PreBuiltQuizSummary | null;
  isAdaptivePrebuiltFn: (p: PreBuiltQuizSummary | null) => boolean;
  setManagedQuizId: React.Dispatch<React.SetStateAction<string | null>>;
  setInspectedQuizQuestion: React.Dispatch<
    React.SetStateAction<{ quizId: string; question: QuestionRecord } | null>
  >;
  setSemanticSearchHistory: React.Dispatch<
    React.SetStateAction<SemanticSearchHistoryEntry[]>
  >;
  setRemixModalState: React.Dispatch<
    React.SetStateAction<{
      sourceQuestion: QuestionRecord;
      parentQuestionId: string;
      editingRemix?: RemixedQuestionRecord;
    } | null>
  >;
  showNotice: (msg: string) => void;
  loadedQuestionsSourcesRef: React.MutableRefObject<{
    exploreQuestions: QuestionRecord[];
    searchQuestions: QuestionRecord[];
    semanticQuestions: QuestionRecord[];
  }>;
}

export function useEducatorQuizActions({
  manifest,
  displayManagedQuizId,
  displayManagedPrebuilt,
  isAdaptivePrebuiltFn,
  setManagedQuizId,
  setInspectedQuizQuestion,
  setSemanticSearchHistory,
  setRemixModalState,
  showNotice,
  loadedQuestionsSourcesRef,
}: UseEducatorQuizActionsOptions) {
  const [quizzes, setQuizzes] = useState<QuizWorkspaceRecord[]>([]);
  const quizzesRef = useRef<QuizWorkspaceRecord[]>(quizzes);
  quizzesRef.current = quizzes;

  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [savedMarksById, setSavedMarksById] = useState<Map<string, SavedQuestionRecord>>(
    () => new Map(),
  );
  const savedMarksByIdRef = useRef<Map<string, SavedQuestionRecord>>(savedMarksById);
  savedMarksByIdRef.current = savedMarksById;

  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [remixesByParent, setRemixesByParent] = useState<Record<string, RemixedQuestionRecord[]>>(
    {},
  );
  const [localGuestSnapshot, setLocalGuestSnapshot] = useState<LocalGuestSnapshot | null>(null);
  const [lastLocalImportBatch, setLastLocalImportBatch] = useState<LastLocalImportBatch | null>(
    null,
  );
  const [globalReveal, setGlobalReveal] = useState<boolean>(false);

  const [managedQuestions, setManagedQuestions] = useState<QuestionRecord[]>([]);
  const managedQuestionsRef = useRef<QuestionRecord[]>(managedQuestions);
  managedQuestionsRef.current = managedQuestions;
  const [managedQuestionsLoading, setManagedQuestionsLoading] = useState<boolean>(false);

  const refreshWorkspace = useCallback(
    async (preferredActiveId?: string | null) => {
      const shouldInspectGuest = getActiveWorkspaceScope() !== 'local';
      const [
        quizList,
        storedActive,
        savedList,
        allRemixes,
        searchHistory,
        guestSnap,
        importBatch,
      ] = await Promise.all([
        listQuizzes(),
        getActiveQuizId(),
        listSavedQuestions(),
        listAllRemixes(),
        listSemanticSearchHistory(),
        shouldInspectGuest ? inspectLocalGuestWorkspace() : Promise.resolve(null),
        getLastLocalImportBatch(),
      ]);
      const status = await getBackupStatus({
        quizzes: quizList,
        savedQuestions: savedList,
      });
      setQuizzes(quizList);
      setSemanticSearchHistory(searchHistory);
      setLocalGuestSnapshot(guestSnap);
      setLastLocalImportBatch(importBatch);
      const resolvedActive =
        preferredActiveId !== undefined
          ? preferredActiveId
          : storedActive && quizList.some((q) => q.id === storedActive)
            ? storedActive
            : null;
      setActiveQuizId(resolvedActive);
      setSavedMarksById(new Map(savedList.map((s) => [s.questionId, s])));
      setBackupStatus(status);

      const grouped: Record<string, RemixedQuestionRecord[]> = {};
      for (const rec of allRemixes) {
        if (!grouped[rec.parentQuestionId]) {
          grouped[rec.parentQuestionId] = [];
        }
        grouped[rec.parentQuestionId].push(rec);
      }
      setRemixesByParent(grouped);
    },
    [setSemanticSearchHistory],
  );

  const refreshQuizzesOnly = useCallback(async (preferredActiveId?: string | null) => {
    const [quizList, storedActive] = await Promise.all([listQuizzes(), getActiveQuizId()]);
    const status = await getBackupStatus({
      quizzes: quizList,
      savedQuestions: Array.from(savedMarksByIdRef.current.values()),
    });
    setQuizzes(quizList);
    const resolvedActive =
      preferredActiveId !== undefined
        ? preferredActiveId
        : storedActive && quizList.some((q) => q.id === storedActive)
          ? storedActive
          : null;
    setActiveQuizId(resolvedActive);
    setBackupStatus(status);
  }, []);

  const refreshRemixesOnly = useCallback(async () => {
    const allRemixes = await listAllRemixes();
    const grouped: Record<string, RemixedQuestionRecord[]> = {};
    for (const rec of allRemixes) {
      if (!grouped[rec.parentQuestionId]) {
        grouped[rec.parentQuestionId] = [];
      }
      grouped[rec.parentQuestionId].push(rec);
    }
    setRemixesByParent(grouped);
  }, []);

  useEffect(() => {
    refreshWorkspace().catch(() => {});
  }, [refreshWorkspace]);

  const activeQuiz = useMemo(
    () => (activeQuizId ? (quizzes.find((q) => q.id === activeQuizId) ?? null) : null),
    [quizzes, activeQuizId],
  );
  const activeQuizDeliveredCount = useMemo(
    () => (activeQuiz ? getQuizDeliveredAndPoolCounts(activeQuiz, manifest).deliveredCount : 0),
    [activeQuiz, manifest],
  );

  const displayManagedQuiz = useMemo(
    () => (displayManagedQuizId ? quizzes.find((q) => q.id === displayManagedQuizId) ?? null : null),
    [quizzes, displayManagedQuizId],
  );

  const staticManagedPrebuilt =
    displayManagedPrebuilt && !isAdaptivePrebuiltFn(displayManagedPrebuilt)
      ? displayManagedPrebuilt
      : null;
  const activeManagedQuestionIds =
    displayManagedQuiz?.questionIds ?? staticManagedPrebuilt?.questionIds ?? [];
  const activeManagedQuestionsOwnerId =
    displayManagedQuiz?.id ?? staticManagedPrebuilt?.id ?? null;
  const displayManagedQuestionIdsKey = activeManagedQuestionIds.join('|');

  const activeManagedTopicHintsKey = useMemo(() => {
    const codes = new Set<string>();
    if (displayManagedQuiz?.topicCodes) {
      for (const tc of displayManagedQuiz.topicCodes) {
        if (tc) codes.add(tc);
      }
    }
    if (displayManagedQuiz?.structure) {
      for (const item of displayManagedQuiz.structure.items) {
        if (item.type === 'group' && item.poolQuery?.topicCodes) {
          for (const tc of item.poolQuery.topicCodes) {
            if (tc) codes.add(tc);
          }
        } else if (item.type === 'section') {
          for (const child of item.items) {
            if (child.type === 'group' && child.poolQuery?.topicCodes) {
              for (const tc of child.poolQuery.topicCodes) {
                if (tc) codes.add(tc);
              }
            }
          }
        }
      }
    }
    return Array.from(codes).sort().join('|');
  }, [displayManagedQuiz]);

  const activeManagedDiscHintsKey = useMemo(() => {
    const discs = new Set<string>();
    if (staticManagedPrebuilt?.disciplineCounts) {
      for (const d of Object.keys(staticManagedPrebuilt.disciplineCounts)) {
        if (d) discs.add(d);
      }
    }
    if (displayManagedQuiz?.structure) {
      for (const item of displayManagedQuiz.structure.items) {
        if (item.type === 'group' && item.poolQuery?.disciplineCode) {
          discs.add(item.poolQuery.disciplineCode);
        } else if (item.type === 'section') {
          for (const child of item.items) {
            if (child.type === 'group' && child.poolQuery?.disciplineCode) {
              discs.add(child.poolQuery.disciplineCode);
            }
          }
        }
      }
    }
    return Array.from(discs).sort().join('|');
  }, [displayManagedQuiz, staticManagedPrebuilt]);

  useEffect(() => {
    if (!manifest || !activeManagedQuestionsOwnerId || activeManagedQuestionIds.length === 0) {
      setManagedQuestions([]);
      setManagedQuestionsLoading(false);
      return;
    }
    let cancelled = false;
    setManagedQuestionsLoading(true);
    const candidateShards = resolveCandidateShards(manifest, {
      topicCodes: activeManagedTopicHintsKey ? activeManagedTopicHintsKey.split('|') : undefined,
      disciplineCodes: activeManagedDiscHintsKey
        ? activeManagedDiscHintsKey.split('|')
        : undefined,
    });
    fetchQuestionsByIds(manifest, activeManagedQuestionIds, candidateShards)
      .then((res) => {
        if (!cancelled) {
          const byId = new Map(res.map((q) => [q.id, q]));
          const ordered = activeManagedQuestionIds
            .map((id) => byId.get(id))
            .filter((q): q is QuestionRecord => q !== undefined);
          setManagedQuestions(ordered);
          setManagedQuestionsLoading(false);
          if (
            displayManagedQuiz &&
            (!displayManagedQuiz.topicCodes || displayManagedQuiz.topicCodes.length === 0) &&
            ordered.length > 0
          ) {
            const discoveredTopics = Array.from(
              new Set(ordered.map((q) => q.topicCode).filter(Boolean)),
            );
            void recordQuizTopicCodes(displayManagedQuiz.id, discoveredTopics);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setManagedQuestions([]);
          setManagedQuestionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manifest,
    activeManagedQuestionsOwnerId,
    displayManagedQuestionIdsKey,
    activeManagedTopicHintsKey,
    activeManagedDiscHintsKey,
  ]);

  const resolveLoadedTopicCodes = useCallback(
    (questionIds: string[]): string[] => {
      const idSet = new Set(questionIds);
      const topics = new Set<string>();
      const sources = loadedQuestionsSourcesRef.current;
      for (const q of sources.exploreQuestions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      for (const q of sources.searchQuestions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      for (const q of sources.semanticQuestions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      for (const q of managedQuestionsRef.current) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      return Array.from(topics);
    },
    [loadedQuestionsSourcesRef],
  );

  const handleSelectActiveQuiz = useCallback(async (quizId: string | null) => {
    await persistActiveQuizId(quizId);
    setActiveQuizId(quizId);
  }, []);

  const handleCreateQuizInline = useCallback(
    async (name: string) => {
      const created = await createQuiz(name, '', { activate: true });
      await refreshQuizzesOnly(created.id);
      showNotice(`Created "${created.name}".`);
    },
    [refreshQuizzesOnly, showNotice],
  );

  const handleAddToQuiz = useCallback(
    async (quizId: string, questionId: string, target?: QuizAddTarget) => {
      const topicHints = resolveLoadedTopicCodes([questionId]);
      await addQuestionsToQuiz(quizId, [questionId], target, topicHints);
      await persistActiveQuizId(quizId);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly, resolveLoadedTopicCodes],
  );

  const handleRemoveFromQuiz = useCallback(
    async (quizId: string, questionId: string) => {
      await removeQuestionFromQuiz(quizId, questionId);
      setInspectedQuizQuestion((prev) =>
        prev && prev.quizId === quizId && prev.question.id === questionId ? null : prev,
      );
      await refreshQuizzesOnly();
    },
    [refreshQuizzesOnly, setInspectedQuizQuestion],
  );

  const handleRenameQuizInline = useCallback(
    async (quizId: string, name: string) => {
      const existing = quizzesRef.current.find((q) => q.id === quizId);
      await renameQuiz(quizId, name, existing?.description ?? '');
      await refreshQuizzesOnly(quizId);
      showNotice(`Renamed quiz to "${name.trim()}".`);
    },
    [refreshQuizzesOnly, showNotice],
  );

  const handleDeleteQuizInline = useCallback(
    async (quizId: string) => {
      const existing = quizzesRef.current.find((q) => q.id === quizId);
      await deleteQuiz(quizId);
      setManagedQuizId((prev) => (prev === quizId ? null : prev));
      setInspectedQuizQuestion((prev) => (prev && prev.quizId === quizId ? null : prev));
      await refreshWorkspace();
      if (existing) {
        showNotice(`Deleted quiz "${existing.name}".`);
      }
    },
    [refreshWorkspace, setInspectedQuizQuestion, setManagedQuizId, showNotice],
  );

  const handleReorderQuizQuestion = useCallback(
    async (quizId: string, fromIndex: number, toIndex: number) => {
      await reorderQuizQuestion(quizId, fromIndex, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddQuizSection = useCallback(
    async (quizId: string, insertAt?: number) => {
      await addQuizSection(quizId, { insertAt });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleUpdateQuizSection = useCallback(
    async (
      quizId: string,
      sectionId: string,
      patch: { title?: string; description?: string; shuffle?: boolean },
    ) => {
      await updateQuizSection(quizId, sectionId, patch);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleDeleteQuizSection = useCallback(
    async (quizId: string, sectionId: string, mode: 'keep_items' | 'delete_items') => {
      await deleteQuizSection(quizId, sectionId, mode);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddQuizGroup = useCallback(
    async (quizId: string, sectionId: string | null = null, insertAt?: number) => {
      await addQuizGroup(quizId, { sectionId, insertAt });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleUpdateQuizGroup = useCallback(
    async (
      quizId: string,
      groupId: string,
      patch: { title?: string; pickCount?: number; points?: number },
    ) => {
      await updateQuizGroup(quizId, groupId, patch);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleDeleteQuizGroup = useCallback(
    async (quizId: string, groupId: string, mode: 'keep_items' | 'delete_items') => {
      await deleteQuizGroup(quizId, groupId, mode);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizQuestion = useCallback(
    async (
      quizId: string,
      questionId: string,
      target: { sectionId?: string | null; groupId?: string | null; index?: number },
    ) => {
      await moveQuizQuestion(quizId, questionId, target);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizGroup = useCallback(
    async (
      quizId: string,
      groupId: string,
      targetSectionId: string | null,
      targetIndex?: number,
    ) => {
      await moveQuizGroup(quizId, groupId, targetSectionId, targetIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizSection = useCallback(
    async (quizId: string, sectionId: string, toIndex: number) => {
      await moveQuizSection(quizId, sectionId, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleReorderQuizContainerItem = useCallback(
    async (quizId: string, container: QuizContainerRef, fromIndex: number, toIndex: number) => {
      await reorderQuizContainerItem(quizId, container, fromIndex, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleBulkGroupQuestions = useCallback(
    async (quizId: string, questionIds: string[]) => {
      await bulkGroupQuizQuestions(quizId, questionIds);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleBulkMoveQuestionsToSection = useCallback(
    async (quizId: string, questionIds: string[], targetSectionId: string | null) => {
      await bulkMoveQuizQuestionsToSection(quizId, questionIds, targetSectionId);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddVariantsToGroup = useCallback(
    async (quizId: string, groupId: string, variantIds: string[]) => {
      await addQuestionsToQuiz(quizId, variantIds, { groupId });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleConvertPoolGroupToFixed = useCallback(
    async (quizId: string, groupId: string, multiplier: 1 | 2 | 3) => {
      if (!manifest) return;
      const quiz = quizzesRef.current.find((q) => q.id === quizId);
      if (!quiz?.structure) return;
      const found = findGroupNode(quiz.structure, groupId);
      if (!found) return;
      const targetCount = Math.max(1, found.group.pickCount) * multiplier;
      const sampledIds = await samplePoolGroupQuestionIds(
        manifest,
        found.group,
        targetCount,
        new Set(quiz.questionIds),
      );
      if (sampledIds.length === 0) {
        showNotice('No eligible questions found to materialize this pool group.');
        return;
      }
      await convertPoolGroupToFixed(quizId, groupId, sampledIds);
      await refreshQuizzesOnly(quizId);
      showNotice(
        `Converted "${found.group.title || 'Random Question Group'}" to a fixed pool of ${sampledIds.length} questions.`,
      );
    },
    [manifest, refreshQuizzesOnly, showNotice],
  );

  const handleQuickCreateAndAdd = useCallback(
    async (questionId: string) => {
      const uniqueName = makeUniqueQuizName(
        'My Quiz 1',
        quizzesRef.current.map((q) => q.name),
      );
      const topicHints = resolveLoadedTopicCodes([questionId]);
      const created = await createQuiz(uniqueName, '', {
        questionIds: [questionId],
        topicCodes: topicHints,
        activate: true,
      });
      await refreshQuizzesOnly(created.id);
    },
    [refreshQuizzesOnly, resolveLoadedTopicCodes],
  );

  const handleUpdateMark = useCallback(
    async (
      questionId: string,
      patch: { rating?: QuestionRating | null; personalNote?: string },
    ) => {
      const updated = await updateQuestionMark(questionId, patch);
      const nextMap = new Map(savedMarksByIdRef.current);
      if (updated) {
        nextMap.set(questionId, updated);
      } else {
        nextMap.delete(questionId);
      }
      savedMarksByIdRef.current = nextMap;
      setSavedMarksById(nextMap);
      const status = await getBackupStatus({
        quizzes: quizzesRef.current,
        savedQuestions: Array.from(nextMap.values()),
      });
      setBackupStatus(status);
    },
    [],
  );

  const handleToggleGlobalReveal = useCallback(() => {
    setGlobalReveal((prev) => !prev);
  }, []);

  const getSavedMark = useCallback(
    (id: string) => savedMarksByIdRef.current.get(id) ?? null,
    [],
  );

  const handleOpenRemix = useCallback(
    (
      sourceQuestion: QuestionRecord,
      parentQuestionId: string,
      editingRemix?: RemixedQuestionRecord,
    ) => {
      setRemixModalState({ sourceQuestion, parentQuestionId, editingRemix });
    },
    [setRemixModalState],
  );

  const handleDeleteRemix = useCallback(
    async (remixId: string) => {
      await deleteRemixedQuestion(remixId);
      await refreshRemixesOnly();
      showNotice('Removed local question remix.');
    },
    [refreshRemixesOnly, showNotice],
  );

  return {
    quizzes,
    quizzesRef,
    activeQuizId,
    activeQuiz,
    activeQuizDeliveredCount,
    displayManagedQuiz,
    savedMarksById,
    backupStatus,
    remixesByParent,
    localGuestSnapshot,
    setLocalGuestSnapshot,
    lastLocalImportBatch,
    setLastLocalImportBatch,
    globalReveal,
    managedQuestions,
    managedQuestionsLoading,
    refreshWorkspace,
    refreshQuizzesOnly,
    refreshRemixesOnly,
    handleSelectActiveQuiz,
    handleCreateQuizInline,
    handleAddToQuiz,
    handleRemoveFromQuiz,
    handleRenameQuizInline,
    handleDeleteQuizInline,
    handleReorderQuizQuestion,
    handleAddQuizSection,
    handleUpdateQuizSection,
    handleDeleteQuizSection,
    handleAddQuizGroup,
    handleUpdateQuizGroup,
    handleDeleteQuizGroup,
    handleMoveQuizQuestion,
    handleMoveQuizGroup,
    handleMoveQuizSection,
    handleReorderQuizContainerItem,
    handleBulkGroupQuestions,
    handleBulkMoveQuestionsToSection,
    handleAddVariantsToGroup,
    handleConvertPoolGroupToFixed,
    handleQuickCreateAndAdd,
    handleUpdateMark,
    handleToggleGlobalReveal,
    getSavedMark,
    handleOpenRemix,
    handleDeleteRemix,
  };
}

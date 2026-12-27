import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { ASSESSMENT_PREPARE_HOLD_MS } from '@/components/AssessmentDeliveryShell';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { fetchQuestionsByIds, resolveCandidateShards } from '@/lib/duckdb';
import { fetchPrebuiltFromGist } from '@/lib/githubApi';
import { fetchPrebuiltCatalog } from '@/lib/manifest';
import {
  buildStructureFromAdaptivePrebuilt,
  materializeQuizStructureForDelivery,
} from '@/lib/poolGroupSampler';
import {
  clonePrebuiltToWorkspace,
  parsePrebuiltLocationHash,
  type PrebuiltSharePayload,
} from '@/lib/prebuiltShare';
import { createQuiz, listQuizzes, makeUniqueQuizName } from '@/lib/quizStore';
import { hasPoolBackedGroups, type QuizStructure } from '@/lib/quizStructure';
import type {
  AdaptiveMode,
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export interface PracticeSessionState {
  title: string;
  subtitle?: string;
  questions: QuestionRecord[];
  structure?: QuizStructure;
  customPoints?: Record<string, number>;
  isEducatorPreview?: boolean;
  returnView?: 'explore';
}

export interface PreparingPracticeState {
  title: string;
  progress: number | null;
  error: string | null;
  returnView: 'explore' | 'courses';
  retry: () => void;
}

export interface AdaptiveSessionState {
  catalogItem: PreBuiltQuizSummary;
  presetId?: AdaptivePresetId;
  initialMode?: AdaptiveMode;
  initialQuestionCount?: number;
  autoStart?: boolean;
  isEducatorPreview?: boolean;
  returnView: 'explore' | 'courses';
}

interface UseEducatorPrebuiltAndDeliveryOptions {
  manifest: ManifestData | null;
  authRestored: boolean;
  adaptivePresetId: AdaptivePresetId;
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  setQuizSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  setMobileQuizBuilderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleManageQuizChange: (nextQuizId: string | null) => void;
  handleManagePrebuiltChange: (nextPrebuilt: PreBuiltQuizSummary | null) => void;
  refreshWorkspace: (preferredActiveId?: string | null) => Promise<void>;
  showNotice: (msg: string) => void;
}

export function useEducatorPrebuiltAndDelivery({
  manifest,
  authRestored,
  adaptivePresetId,
  setActiveView,
  setQuizSidebarCollapsed,
  setMobileQuizBuilderOpen,
  handleManageQuizChange,
  handleManagePrebuiltChange,
  refreshWorkspace,
  showNotice,
}: UseEducatorPrebuiltAndDeliveryOptions) {
  const [practiceSession, setPracticeSession] = useState<PracticeSessionState | null>(null);
  const [preparingPractice, setPreparingPractice] = useState<PreparingPracticeState | null>(null);
  const [adaptiveSession, setAdaptiveSession] = useState<AdaptiveSessionState | null>(null);
  const [cloningStaticCopy, setCloningStaticCopy] = useState(false);

  const launchPracticeWithPreparingScreen = useCallback(
    async (opts: {
      title: string;
      returnView?: 'explore' | 'courses';
      task: (setProgress: (pct: number) => void) => Promise<PracticeSessionState>;
    }) => {
      const returnView = opts.returnView ?? 'explore';
      const run = async () => {
        setPreparingPractice({
          title: opts.title,
          progress: 15,
          error: null,
          returnView,
          retry: () => void run(),
        });
        const setProgress = (pct: number) => {
          setPreparingPractice((prev) => (prev ? { ...prev, progress: pct } : prev));
        };
        try {
          const session = await opts.task(setProgress);
          setProgress(100);
          await new Promise<void>((resolve) => setTimeout(resolve, ASSESSMENT_PREPARE_HOLD_MS));
          setPracticeSession(session);
          setPreparingPractice(null);
          setActiveView('practice');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to start practice.';
          setPreparingPractice((prev) => (prev ? { ...prev, error: msg, progress: null } : prev));
        }
      };
      await run();
    },
    [setActiveView],
  );

  const handlePracticePrebuilt = useCallback(
    async (item: PreBuiltQuizSummary) => {
      if (!manifest) return;
      if (isAdaptivePrebuilt(item)) {
        setAdaptiveSession({
          catalogItem: item,
          presetId: adaptivePresetId,
          isEducatorPreview: true,
          returnView: 'explore',
        });
        setActiveView('adaptive');
        return;
      }
      await launchPracticeWithPreparingScreen({
        title: item.title,
        returnView: 'explore',
        task: async (setProgress) => {
          setProgress(45);
          const candidateShards = resolveCandidateShards(manifest, {
            disciplineCodes: Object.keys(item.disciplineCounts ?? {}),
          });
          const qs = await fetchQuestionsByIds(manifest, item.questionIds, candidateShards);
          setProgress(85);
          return {
            title: item.title,
            subtitle: item.description,
            questions: qs,
            returnView: 'explore',
          };
        },
      });
    },
    [manifest, adaptivePresetId, launchPracticeWithPreparingScreen, setActiveView],
  );

  const handleClonePrebuilt = useCallback(
    async (item: PreBuiltQuizSummary, overrideQuestionCount?: number) => {
      setCloningStaticCopy(true);
      try {
        let questionIdsToClone = item.questionIds;
        let cloneTitle = item.title;
        let cloneDesc = item.description;
        let cloneTags = item.tags;
        let cloneStructure: QuizStructure | undefined;
        let adaptiveClonedCount = 0;
        let adaptiveGroupCount = 0;

        if (isAdaptivePrebuilt(item) && item.adaptiveConfig && manifest) {
          const built = buildStructureFromAdaptivePrebuilt(
            item,
            manifest,
            adaptivePresetId,
            overrideQuestionCount,
          );
          cloneStructure = built.structure;
          adaptiveClonedCount = built.targetCount;
          adaptiveGroupCount = built.structure.items.length;
          questionIdsToClone = [];
          cloneTitle = `${item.title} (${built.targetCount} Qs)`;
          cloneDesc = `Editable grouped-pool copy of ${item.title} (${built.targetCount} Qs drawn across ${adaptiveGroupCount} groups, non-adaptive).`;
          cloneTags = [
            ...item.tags.filter((t) => t !== 'Pre-Built' && t !== 'Adaptive'),
            'grouped-pools',
          ];
        }

        const created = await clonePrebuiltToWorkspace(
          {
            title: cloneTitle,
            description: cloneDesc,
            author: item.author,
            institution: item.institution,
            tags: cloneTags,
            questionIds: questionIdsToClone,
            ...(cloneStructure ? { structure: cloneStructure } : {}),
            license: (item.license || 'CC0-1.0') as 'CC0-1.0',
          },
          item.id,
        );
        await refreshWorkspace(created.id);
        handleManageQuizChange(created.id);
        showNotice(
          isAdaptivePrebuilt(item)
            ? `Cloned "${item.title}" (${adaptiveClonedCount} Qs across ${adaptiveGroupCount} grouped pools) into My Quizzes.`
            : `Cloned "${item.title}" into My Quizzes.`,
        );
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to clone pre-built quiz: ${err.message}`
            : 'Failed to clone pre-built quiz.',
        );
      } finally {
        setCloningStaticCopy(false);
      }
    },
    [manifest, adaptivePresetId, refreshWorkspace, handleManageQuizChange, showNotice],
  );

  const handleCloneQuiz = useCallback(
    async (quiz: QuizWorkspaceRecord) => {
      try {
        const existing = await listQuizzes();
        const cloneName = makeUniqueQuizName(
          quiz.name,
          existing.map((q) => q.name),
          { suffixLabel: 'Copy' },
        );
        const clonedStructure = quiz.structure
          ? (JSON.parse(JSON.stringify(quiz.structure)) as QuizStructure)
          : undefined;
        const created = await createQuiz(cloneName, quiz.description, {
          questionIds: [...quiz.questionIds],
          topicCodes: quiz.topicCodes ? [...quiz.topicCodes] : undefined,
          customPoints: { ...quiz.customPoints },
          structure: clonedStructure,
          tags: quiz.tags ? [...quiz.tags] : undefined,
          activate: true,
        });
        await refreshWorkspace(created.id);
        handleManageQuizChange(created.id);
        showNotice(`Cloned "${quiz.name}" as "${created.name}".`);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to clone quiz: ${err.message}`
            : 'Failed to clone quiz.',
        );
      }
    },
    [refreshWorkspace, handleManageQuizChange, showNotice],
  );

  const handlePreviewQuiz = useCallback(
    async (quiz: QuizWorkspaceRecord, loadedQuestions: QuestionRecord[]) => {
      let qs = loadedQuestions;
      if (qs.length === 0 && quiz.questionIds.length > 0 && manifest) {
        const candidateShards = resolveCandidateShards(manifest, {
          topicCodes: quiz.topicCodes,
        });
        const fetched = await fetchQuestionsByIds(manifest, quiz.questionIds, candidateShards);
        const byId = new Map(fetched.map((q) => [q.id, q]));
        qs = quiz.questionIds
          .map((id) => byId.get(id))
          .filter((q): q is QuestionRecord => q !== undefined);
      }
      let previewStructure = quiz.structure;
      if (hasPoolBackedGroups(previewStructure) && manifest) {
        const materialized = await materializeQuizStructureForDelivery(
          manifest,
          quiz,
          qs,
          { mode: 'drawn' },
        );
        qs = materialized.questions;
        previewStructure = materialized.structure;
      }
      if (qs.length === 0) return;
      setPracticeSession({
        title: quiz.name,
        subtitle: quiz.description || undefined,
        questions: qs,
        structure: previewStructure,
        customPoints: quiz.customPoints,
        isEducatorPreview: true,
        returnView: 'explore',
      });
      setActiveView('practice');
    },
    [manifest, setActiveView],
  );

  const openEducatorRemixInManager = useCallback(
    async (payload: PrebuiltSharePayload, sourcePrebuiltId?: string, shareUrl?: string) => {
      try {
        const created = await clonePrebuiltToWorkspace(payload, sourcePrebuiltId, shareUrl);
        await refreshWorkspace(created.id);
        setActiveView('explore');
        setQuizSidebarCollapsed(false);
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1279px)').matches) {
          setMobileQuizBuilderOpen(true);
        }
        handleManageQuizChange(created.id);
        showNotice(`Loaded "${created.name}" into Quiz Manager for remixing.`);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to load educator remix: ${err.message}`
            : 'Failed to load educator remix.',
        );
      }
    },
    [
      handleManageQuizChange,
      refreshWorkspace,
      setActiveView,
      setMobileQuizBuilderOpen,
      setQuizSidebarCollapsed,
      showNotice,
    ],
  );

  // REL-06: Gate #prebuilt= deep-link processing on completion of BOTH manifest & authRestored
  useEffect(() => {
    if (!manifest || !authRestored) return;
    const handleHash = async () => {
      const parsed = parsePrebuiltLocationHash(window.location.hash);
      if (!parsed) return;

      const shareUrl = window.location.href;
      if (parsed.mode === 'educator') {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
      }

      if (parsed.kind === 'lz' && parsed.payload) {
        try {
          if (parsed.mode === 'practice') {
            let qs = await fetchQuestionsByIds(manifest, parsed.payload.questionIds);
            let practiceStructure = parsed.payload.structure;
            if (hasPoolBackedGroups(practiceStructure)) {
              const materialized = await materializeQuizStructureForDelivery(
                manifest,
                { questionIds: parsed.payload.questionIds, structure: practiceStructure },
                qs,
                { mode: 'drawn' },
              );
              qs = materialized.questions;
              practiceStructure = materialized.structure;
            }
            setPracticeSession({
              title: parsed.payload.title,
              subtitle: parsed.payload.description,
              questions: qs,
              structure: practiceStructure,
              customPoints: parsed.payload.customPoints,
              isEducatorPreview: false,
            });
            setActiveView('practice');
          } else {
            await openEducatorRemixInManager(parsed.payload, undefined, shareUrl);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? `Failed to load shared Pre-Built quiz: ${err.message}`
              : 'Failed to load shared Pre-Built quiz.',
          );
        }
      } else if (parsed.kind === 'catalog' && parsed.refId) {
        try {
          const catalog = await fetchPrebuiltCatalog(manifest);
          const found = catalog.find((c) => c.id === parsed.refId);
          if (!found) {
            showNotice(`Pre-Built quiz "${parsed.refId}" was not found.`);
            return;
          }
          if (parsed.mode === 'practice') {
            if (isAdaptivePrebuilt(found)) {
              setAdaptiveSession({
                catalogItem: found,
                isEducatorPreview: false,
                returnView: 'explore',
              });
              setActiveView('adaptive');
            } else {
              const candidateShards = resolveCandidateShards(manifest, {
                disciplineCodes: Object.keys(found.disciplineCounts ?? {}),
              });
              const qs = await fetchQuestionsByIds(manifest, found.questionIds, candidateShards);
              setPracticeSession({
                title: found.title,
                subtitle: found.description,
                questions: qs,
                returnView: 'explore',
              });
              setActiveView('practice');
            }
          } else if (isAdaptivePrebuilt(found)) {
            setActiveView('explore');
            setQuizSidebarCollapsed(false);
            handleManagePrebuiltChange(found);
          } else {
            await openEducatorRemixInManager(
              {
                title: found.title,
                description: found.description,
                author: found.author,
                institution: found.institution,
                tags: found.tags,
                questionIds: found.questionIds,
                license: (found.license || 'CC0-1.0') as 'CC0-1.0',
              },
              found.id,
              shareUrl,
            );
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? `Failed to load Pre-Built catalog quiz: ${err.message}`
              : 'Failed to load Pre-Built catalog quiz.',
          );
        }
      } else if (parsed.kind === 'gist' && parsed.refId) {
        try {
          const gistPayload = await fetchPrebuiltFromGist(parsed.refId);
          if (parsed.mode === 'practice') {
            let qs = await fetchQuestionsByIds(manifest, gistPayload.questionIds);
            let practiceStructure = gistPayload.structure;
            if (hasPoolBackedGroups(practiceStructure)) {
              const materialized = await materializeQuizStructureForDelivery(
                manifest,
                { questionIds: gistPayload.questionIds, structure: practiceStructure },
                qs,
                { mode: 'drawn' },
              );
              qs = materialized.questions;
              practiceStructure = materialized.structure;
            }
            setPracticeSession({
              title: gistPayload.title,
              subtitle: gistPayload.description,
              questions: qs,
              structure: practiceStructure,
              customPoints: gistPayload.customPoints,
              isEducatorPreview: false,
            });
            setActiveView('practice');
          } else {
            await openEducatorRemixInManager(gistPayload, undefined, shareUrl);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? `Failed to load Pre-Built Gist: ${err.message}`
              : 'Failed to load Pre-Built Gist.',
          );
        }
      }
    };

    const runHash = () => {
      handleHash().catch((err) => {
        showNotice(
          err instanceof Error
            ? `Failed to open Pre-Built link: ${err.message}`
            : 'Failed to open Pre-Built link.',
        );
      });
    };

    runHash();
    window.addEventListener('hashchange', runHash);
    return () => window.removeEventListener('hashchange', runHash);
  }, [
    manifest,
    authRestored,
    openEducatorRemixInManager,
    handleManagePrebuiltChange,
    setActiveView,
    setQuizSidebarCollapsed,
    showNotice,
  ]);

  return {
    practiceSession,
    setPracticeSession,
    preparingPractice,
    setPreparingPractice,
    adaptiveSession,
    setAdaptiveSession,
    cloningStaticCopy,
    handlePracticePrebuilt,
    handleClonePrebuilt,
    handleCloneQuiz,
    handlePreviewQuiz,
  };
}

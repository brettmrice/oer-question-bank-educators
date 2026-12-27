import React, { Suspense, lazy } from 'react';
import { X } from 'lucide-react';
import type { SemanticSearchHistoryEntry } from '@/components/FilterSidebar';
import { TelemetryConsentBanner } from '@/components/TelemetryConsentBanner';
import { TelemetrySettingsModal } from '@/components/TelemetrySettingsModal';
import { TruncatedTextTooltip } from '@/components/ui/TruncatedTextTooltip';
import type {
  QuestionRating,
  QuizWorkspaceRecord,
  RemixedQuestionRecord,
  SavedQuestionRecord,
} from '@/lib/db';
import type { GitHubSession } from '@/lib/githubAuth';
import type {
  LastLocalImportBatch,
  LocalGuestSnapshot,
  LocalImportSelection,
} from '@/lib/localImport';
import type { BackupStatus } from '@/lib/quizStore';
import type { QuizAddTarget } from '@/lib/quizStructure';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import type { QuestionRange } from '@/lib/variantGrouping';
import type { FilterState, ManifestData, QuestionRecord } from '@/types/question';

const SyncBackupModal = lazy(() =>
  import('@/components/SyncBackupModal').then((m) => ({ default: m.SyncBackupModal })),
);
const SemanticSearchModal = lazy(() =>
  import('@/components/SemanticSearchModal').then((m) => ({ default: m.SemanticSearchModal })),
);
const SemanticSearchLogModal = lazy(() =>
  import('@/components/SemanticSearchLogModal').then((m) => ({
    default: m.SemanticSearchLogModal,
  })),
);
const QuizQuestionPreviewModal = lazy(() =>
  import('@/components/QuizQuestionPreviewModal').then((m) => ({
    default: m.QuizQuestionPreviewModal,
  })),
);
const FeedbackDrawer = lazy(() =>
  import('@/components/FeedbackDrawer').then((m) => ({ default: m.FeedbackDrawer })),
);
const LocalImportModal = lazy(() =>
  import('@/components/LocalImportModal').then((m) => ({ default: m.LocalImportModal })),
);
const QuestionErrataModal = lazy(() =>
  import('@/components/QuestionErrataModal').then((m) => ({ default: m.QuestionErrataModal })),
);
const QuestionRemixModal = lazy(() =>
  import('@/components/QuestionRemixModal').then((m) => ({ default: m.QuestionRemixModal })),
);

interface EducatorModalsProps {
  manifest: ManifestData | null;
  githubSession: GitHubSession | null;
  backupStatus: BackupStatus | null;
  quizzes: QuizWorkspaceRecord[];
  activeQuiz: QuizWorkspaceRecord | null;
  savedMarksById: Map<string, SavedQuestionRecord>;
  getSavedMark: (id: string) => SavedQuestionRecord | null;
  remixesByParent: Record<string, RemixedQuestionRecord[]>;
  globalReveal: boolean;
  handleToggleGlobalReveal: () => void;
  semanticModalOpen: boolean;
  setSemanticModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  modalPreselectShards: string[] | null;
  setModalPreselectShards: React.Dispatch<React.SetStateAction<string[] | null>>;
  modalInitialPrompt: string;
  activeSemanticShards: string[];
  setActiveSemanticShards: React.Dispatch<React.SetStateAction<string[]>>;
  setSemanticPrompt: React.Dispatch<React.SetStateAction<string>>;
  setUnfilteredSemanticResults: React.Dispatch<React.SetStateAction<HybridRankedItem[]>>;
  setUnfilteredSemanticRanges: React.Dispatch<React.SetStateAction<Record<string, QuestionRange>>>;
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  handleSubmitSemanticPrompt: (prompt: string) => void;
  updateFilters: (patch: Partial<FilterState>) => void;
  syncBackupOpen: boolean;
  setSyncBackupOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleGitHubSessionChange: (session: GitHubSession | null) => void;
  refreshWorkspace: (preferredActiveId?: string | null) => Promise<void>;
  showNotice: (msg: string) => void;
  localGuestSnapshot: LocalGuestSnapshot | null;
  lastLocalImportBatch: LastLocalImportBatch | null;
  localImportModalOpen: boolean;
  setLocalImportModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  localImportBusy: boolean;
  handleImportLocalData: (selection: LocalImportSelection) => Promise<void>;
  handleUndoLocalImport: () => Promise<void>;
  handleClearLocalData: () => Promise<void>;
  semanticLogModalOpen: boolean;
  setSemanticLogModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  semanticSearchHistory: SemanticSearchHistoryEntry[];
  isSemanticActive: boolean;
  hasSearchKeyword: boolean;
  activeSemanticHistoryId: string | null;
  handleRestoreSemanticHistory: (entryId: string) => void;
  handleToggleSemanticLock: (entryId: string) => void;
  handleDeleteSemanticHistory: (entryId: string) => void;
  handleClearUnlockedSemanticHistory: () => void;
  handleToggleSemanticQuizLink: (entryId: string, quizId: string) => void;
  handleUpdateSemanticNote: (entryId: string, note: string) => void;
  inspectedQuizQuestion: { quizId: string; question: QuestionRecord } | null;
  setInspectedQuizQuestion: React.Dispatch<
    React.SetStateAction<{ quizId: string; question: QuestionRecord } | null>
  >;
  handleReorderQuizQuestion: (quizId: string, fromIndex: number, toIndex: number) => Promise<void>;
  handleAddToQuiz: (quizId: string, questionId: string, target?: QuizAddTarget) => Promise<void>;
  handleRemoveFromQuiz: (quizId: string, questionId: string) => Promise<void>;
  handleQuickCreateAndAdd: (questionId: string) => Promise<void>;
  handleUpdateMark: (
    questionId: string,
    patch: { rating?: QuestionRating | null; personalNote?: string },
  ) => Promise<void>;
  handleOpenRemix: (
    sourceQuestion: QuestionRecord,
    parentQuestionId: string,
    editingRemix?: RemixedQuestionRecord,
  ) => void;
  handleDeleteRemix: (remixId: string) => Promise<void>;
  feedbackDrawerOpen: boolean;
  setFeedbackDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  errataQuestion: QuestionRecord | null;
  setErrataQuestion: React.Dispatch<React.SetStateAction<QuestionRecord | null>>;
  remixModalState: {
    sourceQuestion: QuestionRecord;
    parentQuestionId: string;
    editingRemix?: RemixedQuestionRecord;
  } | null;
  setRemixModalState: React.Dispatch<
    React.SetStateAction<{
      sourceQuestion: QuestionRecord;
      parentQuestionId: string;
      editingRemix?: RemixedQuestionRecord;
    } | null>
  >;
  refreshRemixesOnly: () => Promise<void>;
  noticeMessage: string | null;
  setNoticeMessage: React.Dispatch<React.SetStateAction<string | null>>;
  telemetrySettingsOpen: boolean;
  setTelemetrySettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function EducatorModals({
  manifest,
  githubSession,
  backupStatus,
  quizzes,
  activeQuiz,
  savedMarksById,
  getSavedMark,
  remixesByParent,
  globalReveal,
  handleToggleGlobalReveal,
  semanticModalOpen,
  setSemanticModalOpen,
  modalPreselectShards,
  setModalPreselectShards,
  modalInitialPrompt,
  activeSemanticShards,
  setActiveSemanticShards,
  setSemanticPrompt,
  setUnfilteredSemanticResults,
  setUnfilteredSemanticRanges,
  setActiveView,
  handleSubmitSemanticPrompt,
  updateFilters,
  syncBackupOpen,
  setSyncBackupOpen,
  handleGitHubSessionChange,
  refreshWorkspace,
  showNotice,
  localGuestSnapshot,
  lastLocalImportBatch,
  localImportModalOpen,
  setLocalImportModalOpen,
  localImportBusy,
  handleImportLocalData,
  handleUndoLocalImport,
  handleClearLocalData,
  semanticLogModalOpen,
  setSemanticLogModalOpen,
  semanticSearchHistory,
  isSemanticActive,
  hasSearchKeyword,
  activeSemanticHistoryId,
  handleRestoreSemanticHistory,
  handleToggleSemanticLock,
  handleDeleteSemanticHistory,
  handleClearUnlockedSemanticHistory,
  handleToggleSemanticQuizLink,
  handleUpdateSemanticNote,
  inspectedQuizQuestion,
  setInspectedQuizQuestion,
  handleReorderQuizQuestion,
  handleAddToQuiz,
  handleRemoveFromQuiz,
  handleQuickCreateAndAdd,
  handleUpdateMark,
  handleOpenRemix,
  handleDeleteRemix,
  feedbackDrawerOpen,
  setFeedbackDrawerOpen,
  errataQuestion,
  setErrataQuestion,
  remixModalState,
  setRemixModalState,
  refreshRemixesOnly,
  noticeMessage,
  setNoticeMessage,
  telemetrySettingsOpen,
  setTelemetrySettingsOpen,
}: EducatorModalsProps): React.ReactElement {
  return (
    <>
      {manifest && (
        <>
          {semanticModalOpen && (
            <Suspense fallback={null}>
              <SemanticSearchModal
                open={semanticModalOpen}
                manifest={manifest}
                activeShardIds={modalPreselectShards ?? activeSemanticShards}
                initialPrompt={modalInitialPrompt}
                onClose={() => {
                  setSemanticModalOpen(false);
                  setModalPreselectShards(null);
                }}
                onActivate={(shardIds, promptHint) => {
                  setActiveSemanticShards(shardIds);
                  if (shardIds.length === 0) {
                    setSemanticPrompt('');
                    setUnfilteredSemanticResults([]);
                    setUnfilteredSemanticRanges({});
                  } else {
                    const selectedSet = new Set(shardIds);
                    const byDisc = new Map<string, typeof manifest.shards>();
                    for (const s of manifest.shards) {
                      const arr = byDisc.get(s.disciplineCode) ?? [];
                      arr.push(s);
                      byDisc.set(s.disciplineCode, arr);
                    }
                    const nextDisciplines: string[] = [];
                    const nextTopicCodes: string[] = [];
                    for (const [discCode, shards] of byDisc.entries()) {
                      const matching = shards.filter((s) => selectedSet.has(s.shardId));
                      if (matching.length === shards.length && shards.length > 0) {
                        nextDisciplines.push(discCode);
                      } else {
                        for (const m of matching) {
                          nextTopicCodes.push(m.topicCode);
                        }
                      }
                    }
                    if (promptHint) {
                      setActiveView('explore');
                      handleSubmitSemanticPrompt(promptHint);
                    } else {
                      updateFilters({
                        disciplines: nextDisciplines,
                        topicCodes: nextTopicCodes,
                        ascpPaths: [],
                        subtopics: [],
                        leafTopics: [],
                        page: 1,
                      });
                    }
                  }
                }}
              />
            </Suspense>
          )}

          {syncBackupOpen && (
            <Suspense fallback={null}>
              <SyncBackupModal
                open={syncBackupOpen}
                onClose={() => setSyncBackupOpen(false)}
                githubSession={githubSession}
                onGitHubSessionChange={handleGitHubSessionChange}
                backupStatus={backupStatus}
                onWorkspaceChanged={refreshWorkspace}
                onNotice={showNotice}
                localGuestCount={localGuestSnapshot?.totalCount ?? 0}
                lastLocalImportBatch={lastLocalImportBatch}
                onOpenLocalImportModal={() => setLocalImportModalOpen(true)}
                onUndoLocalImport={handleUndoLocalImport}
              />
            </Suspense>
          )}

          {semanticLogModalOpen && (
            <Suspense fallback={null}>
              <SemanticSearchLogModal
                open={semanticLogModalOpen}
                onClose={() => setSemanticLogModalOpen(false)}
                entries={semanticSearchHistory}
                activeEntryId={isSemanticActive || hasSearchKeyword ? activeSemanticHistoryId : null}
                quizzes={quizzes}
                onRestoreEntry={handleRestoreSemanticHistory}
                onToggleLock={handleToggleSemanticLock}
                onDeleteEntry={handleDeleteSemanticHistory}
                onClearUnlocked={handleClearUnlockedSemanticHistory}
                onToggleQuizLink={handleToggleSemanticQuizLink}
                onUpdateNote={handleUpdateSemanticNote}
              />
            </Suspense>
          )}

          {(() => {
            const inspectedQuiz = inspectedQuizQuestion
              ? quizzes.find((q) => q.id === inspectedQuizQuestion.quizId) ?? null
              : null;
            const inspectedIndex =
              inspectedQuiz && inspectedQuizQuestion
                ? inspectedQuiz.questionIds.indexOf(inspectedQuizQuestion.question.id)
                : -1;
            const modalOpen = Boolean(
              inspectedQuizQuestion && inspectedQuiz && inspectedIndex >= 0,
            );
            if (!modalOpen) return null;
            return (
              <Suspense fallback={null}>
                <QuizQuestionPreviewModal
                  open={modalOpen}
                  quizName={inspectedQuiz?.name ?? ''}
                  question={inspectedQuizQuestion!.question}
                  questionIndex={inspectedIndex}
                  totalQuestions={inspectedQuiz?.questionIds.length ?? 0}
                  onClose={() => setInspectedQuizQuestion(null)}
                  onMoveUp={
                    inspectedQuiz
                      ? () => {
                          if (inspectedIndex > 0) {
                            void handleReorderQuizQuestion(
                              inspectedQuiz.id,
                              inspectedIndex,
                              inspectedIndex - 1,
                            );
                          }
                        }
                      : undefined
                  }
                  onMoveDown={
                    inspectedQuiz
                      ? () => {
                          if (
                            inspectedIndex >= 0 &&
                            inspectedIndex < inspectedQuiz.questionIds.length - 1
                          ) {
                            void handleReorderQuizQuestion(
                              inspectedQuiz.id,
                              inspectedIndex,
                              inspectedIndex + 1,
                            );
                          }
                        }
                      : undefined
                  }
                  onRemoveFromQuiz={
                    inspectedQuiz && inspectedQuizQuestion
                      ? () => {
                          void handleRemoveFromQuiz(
                            inspectedQuiz.id,
                            inspectedQuizQuestion.question.id,
                          );
                        }
                      : undefined
                  }
                  questionCardProps={{
                    manifest,
                    globalReveal,
                    onToggleGlobalReveal: handleToggleGlobalReveal,
                    quizzes,
                    activeQuizId: activeQuiz?.id ?? null,
                    mark: inspectedQuizQuestion
                      ? (savedMarksById.get(inspectedQuizQuestion.question.id) ?? null)
                      : null,
                    getMark: getSavedMark,
                    onAddToQuiz: handleAddToQuiz,
                    onRemoveFromQuiz: handleRemoveFromQuiz,
                    onQuickCreateAndAdd: handleQuickCreateAndAdd,
                    onUpdateMark: handleUpdateMark,
                    onSuggestCorrection: setErrataQuestion,
                    localRemixes: inspectedQuizQuestion
                      ? (remixesByParent[inspectedQuizQuestion.question.id] ?? [])
                      : [],
                    onOpenRemix: handleOpenRemix,
                    onDeleteRemix: handleDeleteRemix,
                    onDeferredAction: showNotice,
                  }}
                />
              </Suspense>
            );
          })()}
        </>
      )}

      {feedbackDrawerOpen && (
        <Suspense fallback={null}>
          <FeedbackDrawer
            open={feedbackDrawerOpen}
            onClose={() => setFeedbackDrawerOpen(false)}
            githubSession={githubSession}
            onSessionChange={handleGitHubSessionChange}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {githubSession && localImportModalOpen && (
        <Suspense fallback={null}>
          <LocalImportModal
            open={localImportModalOpen}
            username={githubSession.username}
            snapshot={localGuestSnapshot}
            busy={localImportBusy}
            onSkip={() => setLocalImportModalOpen(false)}
            onImport={handleImportLocalData}
            onDiscardLocal={handleClearLocalData}
          />
        </Suspense>
      )}

      {errataQuestion !== null && (
        <Suspense fallback={null}>
          <QuestionErrataModal
            open={errataQuestion !== null}
            question={errataQuestion}
            githubSession={githubSession}
            onClose={() => setErrataQuestion(null)}
            onOpenFeedbackAuth={() => setFeedbackDrawerOpen(true)}
            onSubmitted={(issueUrl, issueNumber) =>
              showNotice(`Submitted Errata GitHub Issue #${issueNumber} (${issueUrl}).`)
            }
          />
        </Suspense>
      )}

      {remixModalState !== null && (
        <Suspense fallback={null}>
          <QuestionRemixModal
            open={remixModalState !== null}
            sourceQuestion={remixModalState?.sourceQuestion ?? null}
            parentQuestionId={remixModalState?.parentQuestionId ?? null}
            editingRemix={remixModalState?.editingRemix ?? null}
            manifest={manifest}
            githubSession={githubSession}
            onClose={() => setRemixModalState(null)}
            onOpenFeedbackAuth={() => setFeedbackDrawerOpen(true)}
            onSavedLocal={() => {
              void refreshRemixesOnly();
              showNotice('Saved remixed variant locally.');
            }}
            onSubmittedCommunity={(_record, issueUrl, issueNumber) => {
              void refreshRemixesOnly();
              showNotice(`Saved locally & submitted Variant Issue #${issueNumber} (${issueUrl}).`);
            }}
          />
        </Suspense>
      )}

      {noticeMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[80] flex max-w-md items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900 shadow-lg dark:border-indigo-800 dark:bg-indigo-950/95 dark:text-indigo-100"
        >
          <span className="min-w-0 flex-1 break-words">{noticeMessage}</span>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <TruncatedTextTooltip />

      <TelemetryConsentBanner
        githubSession={githubSession}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        onNotice={showNotice}
      />

      <TelemetrySettingsModal
        open={telemetrySettingsOpen}
        onClose={() => setTelemetrySettingsOpen(false)}
        githubSession={githubSession}
        onNotice={showNotice}
      />
    </>
  );
}

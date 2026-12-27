import React, { Suspense, lazy } from 'react';
import { QuizQuestionsPanel } from '@/components/QuizQuestionsPanel';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { cn } from '@/lib/utils';
import type { EducatorExploreWorkspaceProps } from './EducatorExploreWorkspace';

const PrebuiltAdaptiveQuestionsPanel = lazy(() =>
  import('@/components/PrebuiltAdaptiveQuestionsPanel').then((m) => ({
    default: m.PrebuiltAdaptiveQuestionsPanel,
  })),
);

export function EducatorQuizPane({
  workspace,
}: {
  workspace: EducatorExploreWorkspaceProps;
}): React.ReactElement {
  const {
    manifest,
    isManagingQuiz,
    isManageTransitioning,
    displayManagedQuiz,
    displayManagedPrebuilt,
    managedQuestions,
    managedQuestionsLoading,
    quizTopicFilter,
    setQuizTopicFilter,
    adaptivePresetId,
    setAdaptivePresetId,
    cloningStaticCopy,
    scrollToQuizQuestionRequest,
    scrollToDisciplineRequest,
    setActiveAdaptiveDisciplineCode,
    setActiveQuizGroupId,
    activeQuizQuestionStore,
    handleManageQuizChange,
    handleManagePrebuiltChange,
    handleClonePrebuilt,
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
    globalReveal,
    handleToggleGlobalReveal,
    quizzes,
    activeQuiz,
    getSavedMark,
    remixesByParent,
    handleAddToQuiz,
    handleRemoveFromQuiz,
    handleQuickCreateAndAdd,
    handleUpdateMark,
    setErrataQuestion,
    handleOpenRemix,
    handleDeleteRemix,
    showNotice,
  } = workspace;

  return (
    <div
      inert={!isManagingQuiz}
      aria-label="Quiz Questions"
      className={cn(
        'flex h-full min-h-0 flex-col gap-4 px-1',
        isManageTransitioning ? 'w-1/2 shrink-0' : 'w-full',
        !isManagingQuiz && 'pointer-events-none',
      )}
    >
      {displayManagedPrebuilt &&
      isAdaptivePrebuilt(displayManagedPrebuilt) &&
      manifest ? (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
              Loading adaptive blueprint…
            </div>
          }
        >
          <PrebuiltAdaptiveQuestionsPanel
            prebuilt={displayManagedPrebuilt}
            manifest={manifest}
            presetId={adaptivePresetId}
            onSelectPresetId={setAdaptivePresetId}
            activeTopicFilter={quizTopicFilter}
            onClearTopicFilter={() => setQuizTopicFilter(null)}
            onReturnToBank={() => handleManagePrebuiltChange(null)}
            onCloneStaticCopy={() => handleClonePrebuilt(displayManagedPrebuilt)}
            cloningStaticCopy={cloningStaticCopy}
            scrollToDisciplineRequest={scrollToDisciplineRequest}
            onActiveDisciplineChange={setActiveAdaptiveDisciplineCode}
            questionCardProps={{
              manifest,
              globalReveal,
              onToggleGlobalReveal: handleToggleGlobalReveal,
              getMark: getSavedMark,
              onUpdateMark: handleUpdateMark,
              onSuggestCorrection: setErrataQuestion,
            }}
          />
        </Suspense>
      ) : (
        <QuizQuestionsPanel
          quiz={
            displayManagedQuiz ??
            (displayManagedPrebuilt
              ? {
                  id: displayManagedPrebuilt.id,
                  name: displayManagedPrebuilt.title,
                  description: displayManagedPrebuilt.description,
                  questionIds: displayManagedPrebuilt.questionIds,
                  customPoints: {},
                  tags: displayManagedPrebuilt.tags,
                  createdAt: '',
                  updatedAt: '',
                }
              : null)
          }
          questions={managedQuestions}
          loading={managedQuestionsLoading}
          activeTopicFilter={quizTopicFilter}
          onClearTopicFilter={() => setQuizTopicFilter(null)}
          onReturnToBank={() => {
            handleManageQuizChange(null);
            handleManagePrebuiltChange(null);
          }}
          onReorderQuestion={handleReorderQuizQuestion}
          scrollToQuestionRequest={scrollToQuizQuestionRequest}
          onActiveGroupChange={setActiveQuizGroupId}
          onFocusedQuestionChange={activeQuizQuestionStore.set}
          remixesByParent={remixesByParent}
          onAddSection={handleAddQuizSection}
          onUpdateSection={handleUpdateQuizSection}
          onDeleteSection={handleDeleteQuizSection}
          onAddGroup={handleAddQuizGroup}
          onUpdateGroup={handleUpdateQuizGroup}
          onDeleteGroup={handleDeleteQuizGroup}
          onMoveQuestion={handleMoveQuizQuestion}
          onMoveGroup={handleMoveQuizGroup}
          onMoveSection={handleMoveQuizSection}
          onReorderContainerItem={handleReorderQuizContainerItem}
          onBulkGroupQuestions={handleBulkGroupQuestions}
          onBulkMoveQuestionsToSection={handleBulkMoveQuestionsToSection}
          onAddVariantsToGroup={handleAddVariantsToGroup}
          manifest={manifest}
          onConvertPoolGroupToFixed={handleConvertPoolGroupToFixed}
          readOnlyPrebuilt={
            displayManagedPrebuilt
              ? {
                  title: displayManagedPrebuilt.title,
                  tags: displayManagedPrebuilt.tags,
                  onClone: () => handleClonePrebuilt(displayManagedPrebuilt),
                }
              : null
          }
          questionCardProps={{
            manifest,
            globalReveal,
            onToggleGlobalReveal: handleToggleGlobalReveal,
            quizzes,
            activeQuizId: displayManagedQuiz?.id ?? activeQuiz?.id ?? null,
            getMark: getSavedMark,
            onAddToQuiz: handleAddToQuiz,
            onRemoveFromQuiz: handleRemoveFromQuiz,
            onQuickCreateAndAdd: handleQuickCreateAndAdd,
            onUpdateMark: handleUpdateMark,
            onSuggestCorrection: setErrataQuestion,
            onOpenRemix: handleOpenRemix,
            onDeleteRemix: handleDeleteRemix,
            onDeferredAction: showNotice,
          }}
        />
      )}
    </div>
  );
}

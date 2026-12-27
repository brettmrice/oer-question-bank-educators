import React from 'react';
import { ChevronsLeft, ClipboardList, X } from 'lucide-react';
import { QuizBuilderSidebar } from '@/components/QuizBuilderSidebar';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { Button } from '@/components/ui/primitives';
import type { EducatorExploreWorkspaceProps } from './EducatorExploreWorkspace';

export function EducatorQuizAside({
  workspace,
  unsyncedCount,
}: {
  workspace: EducatorExploreWorkspaceProps;
  unsyncedCount: number;
}): React.ReactElement {
  const {
    manifest,
    quizzes,
    activeQuiz,
    backupStatus,
    quizSidebarCollapsed,
    setQuizSidebarCollapsed,
    mobileQuizBuilderOpen,
    setMobileQuizBuilderOpen,
    handleQuizBuilderModeChange,
    managedQuizId,
    handleManageQuizChange,
    managedPrebuilt,
    handleManagePrebuiltChange,
    adaptivePresetId,
    activeAdaptiveDisciplineCode,
    activeQuizGroupId,
    activeQuizQuestionStore,
    managedQuestions,
    managedQuestionsLoading,
    handleSelectActiveQuiz,
    handleCreateQuizInline,
    handlePracticePrebuilt,
    handleClonePrebuilt,
    handleCloneQuiz,
    handleInspectAdaptiveDiscipline,
    handleInspectManagedQuestion,
    handleRenameQuizInline,
    handleDeleteQuizInline,
    handleReorderQuizQuestion,
    handleMoveQuizQuestion,
    handleMoveQuizGroup,
    handleMoveQuizSection,
    handleReorderQuizContainerItem,
    handleAddQuizSection,
    handleAddQuizGroup,
    handleRemoveFromQuiz,
    handlePreviewQuiz,
    githubSession,
    githubAuthBusy,
    setLocalOnlyModalOpen,
    showNotice,
    refreshWorkspace,
  } = workspace;

  return (
    <>
      {/* Desktop Right Aside: Quiz Builder */}
      <aside
        className={`hidden shrink-0 lg:relative lg:flex lg:h-full lg:flex-col lg:overflow-hidden transition-[width] duration-300 ease-in-out ${
          quizSidebarCollapsed ? 'lg:w-12' : 'lg:w-80'
        }`}
        aria-label="Quiz Builder"
      >
        <button
          type="button"
          onClick={() => setQuizSidebarCollapsed(false)}
          aria-label="Expand Quiz Builder sidebar"
          title={
            unsyncedCount > 0
              ? `Expand Quiz Builder — ${unsyncedCount} unsaved change(s) since last backup`
              : 'Expand Quiz Builder'
          }
          tabIndex={quizSidebarCollapsed ? 0 : -1}
          inert={!quizSidebarCollapsed}
          className={`absolute top-0 right-0 z-10 flex w-12 flex-col items-center justify-center pt-3.5 pb-[11px] ${
            unsyncedCount > 0 ? 'gap-2' : 'gap-1'
          } rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-2xs transition-all duration-300 ease-in-out hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer ${
            quizSidebarCollapsed
              ? 'scale-100 opacity-100 pointer-events-auto'
              : 'scale-95 opacity-0 pointer-events-none'
          }`}
        >
          <ClipboardList className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {unsyncedCount > 0 && (
            <span
              title={`${unsyncedCount} unsaved change(s) since last backup`}
              aria-label={`${unsyncedCount} unsaved changes`}
              className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
            />
          )}
          <ChevronsLeft
            className={`h-4 w-4 shrink-0${unsyncedCount > 0 ? ' -mt-1' : ''}`}
            aria-hidden="true"
          />
        </button>

        <div
          inert={quizSidebarCollapsed}
          className={`flex h-full w-80 flex-col gap-4 transition-all duration-300 ease-in-out ${
            quizSidebarCollapsed
              ? 'translate-x-full opacity-0 pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          <div data-tour-id="quiz-builder-sidebar" className="contents">
            <QuizBuilderSidebar
              manifest={manifest}
              quizzes={quizzes}
              activeQuizId={activeQuiz?.id ?? null}
              backupStatus={backupStatus}
              onSelectActiveQuiz={handleSelectActiveQuiz}
              onCreateQuiz={handleCreateQuizInline}
              onPreviewPrebuilt={handlePracticePrebuilt}
              onClonePrebuilt={handleClonePrebuilt}
              onCloneQuiz={handleCloneQuiz}
              onInspectAdaptiveDiscipline={(code) => handleInspectAdaptiveDiscipline(code, false)}
              onRenameQuiz={handleRenameQuizInline}
              onDeleteQuiz={handleDeleteQuizInline}
              onReorderQuizQuestion={handleReorderQuizQuestion}
              onMoveQuizQuestion={handleMoveQuizQuestion}
              onMoveQuizGroup={handleMoveQuizGroup}
              onMoveQuizSection={handleMoveQuizSection}
              onReorderQuizContainerItem={handleReorderQuizContainerItem}
              onAddQuizSection={handleAddQuizSection}
              onAddQuizGroup={handleAddQuizGroup}
              onRemoveQuestionFromQuiz={handleRemoveFromQuiz}
              onPreviewQuiz={handlePreviewQuiz}
              managedQuizId={managedQuizId}
              onManageQuizChange={handleManageQuizChange}
              managedPrebuilt={managedPrebuilt}
              onManagePrebuiltChange={handleManagePrebuiltChange}
              adaptivePresetId={adaptivePresetId}
              activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
              activeQuizGroupId={activeQuizGroupId}
              activeQuizQuestionStore={activeQuizQuestionStore}
              managedQuestions={managedQuestions}
              managedQuestionsLoading={managedQuestionsLoading}
              onInspectQuestion={(quizId, question) =>
                handleInspectManagedQuestion(quizId, question, false)
              }
              showReturnButton={false}
              githubSession={githubSession}
              githubAuthBusy={githubAuthBusy}
              onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
              onNotice={showNotice}
              onWorkspaceChanged={refreshWorkspace}
              onCollapse={() => setQuizSidebarCollapsed(true)}
              onModeChange={handleQuizBuilderModeChange}
            />
          </div>
        </div>
      </aside>

      {/* Mobile Quiz Builder Modal */}
      <ModalDialog
        open={mobileQuizBuilderOpen}
        onClose={() => setMobileQuizBuilderOpen(false)}
        ariaLabel="Quiz Builder"
        containerClassName="z-40 lg:hidden"
        panelClassName="max-w-md bg-[var(--bg-primary)]"
      >
        <div className="flex shrink-0 items-center justify-between px-4 pt-4 pb-3">
          <span className="text-sm font-semibold text-[var(--text-primary)]">Quiz Builder</span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileQuizBuilderOpen(false)}
            aria-label="Close Quiz Builder"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex h-[75vh] max-h-[640px] min-h-0 flex-col gap-4 px-4 pb-4">
          <div data-tour-id="quiz-builder-sidebar" className="contents">
            <QuizBuilderSidebar
              manifest={manifest}
              quizzes={quizzes}
              activeQuizId={activeQuiz?.id ?? null}
              backupStatus={backupStatus}
              onSelectActiveQuiz={handleSelectActiveQuiz}
              onCreateQuiz={handleCreateQuizInline}
              onPreviewPrebuilt={async (item) => {
                setMobileQuizBuilderOpen(false);
                await handlePracticePrebuilt(item);
              }}
              onClonePrebuilt={handleClonePrebuilt}
              onCloneQuiz={handleCloneQuiz}
              onInspectAdaptiveDiscipline={(code) => handleInspectAdaptiveDiscipline(code, true)}
              onRenameQuiz={handleRenameQuizInline}
              onDeleteQuiz={handleDeleteQuizInline}
              onReorderQuizQuestion={handleReorderQuizQuestion}
              onMoveQuizQuestion={handleMoveQuizQuestion}
              onMoveQuizGroup={handleMoveQuizGroup}
              onMoveQuizSection={handleMoveQuizSection}
              onReorderQuizContainerItem={handleReorderQuizContainerItem}
              onAddQuizSection={handleAddQuizSection}
              onAddQuizGroup={handleAddQuizGroup}
              onRemoveQuestionFromQuiz={handleRemoveFromQuiz}
              onPreviewQuiz={async (quiz, loadedQuestions) => {
                setMobileQuizBuilderOpen(false);
                await handlePreviewQuiz(quiz, loadedQuestions);
              }}
              managedQuizId={managedQuizId}
              onManageQuizChange={handleManageQuizChange}
              managedPrebuilt={managedPrebuilt}
              onManagePrebuiltChange={handleManagePrebuiltChange}
              adaptivePresetId={adaptivePresetId}
              activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
              activeQuizGroupId={activeQuizGroupId}
              activeQuizQuestionStore={activeQuizQuestionStore}
              managedQuestions={managedQuestions}
              managedQuestionsLoading={managedQuestionsLoading}
              onInspectQuestion={(quizId, question) =>
                handleInspectManagedQuestion(quizId, question, true)
              }
              githubSession={githubSession}
              githubAuthBusy={githubAuthBusy}
              onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
              onNotice={showNotice}
              onWorkspaceChanged={refreshWorkspace}
            />
          </div>
        </div>
      </ModalDialog>
    </>
  );
}

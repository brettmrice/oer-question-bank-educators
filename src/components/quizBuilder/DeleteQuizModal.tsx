import { Trash2 } from 'lucide-react';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { Button } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { getQuizDeliveredAndPoolCounts } from '@/lib/quizStructure';
import type { ManifestData } from '@/types/question';

interface DeleteQuizModalProps {
  quizToDelete: QuizWorkspaceRecord | null;
  deletingQuiz: boolean;
  deliveredCount: number | null;
  manifest: ManifestData | null;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

export function DeleteQuizModal({
  quizToDelete,
  deletingQuiz,
  deliveredCount,
  manifest,
  onCancel,
  onConfirm,
}: DeleteQuizModalProps) {
  return (
    <ModalDialog
      open={Boolean(quizToDelete)}
      onClose={() => {
        if (!deletingQuiz) onCancel();
      }}
      ariaLabelledBy="delete-quiz-dialog-title"
      closeOnEscape={!deletingQuiz}
      closeOnBackdropClick={!deletingQuiz}
      panelClassName="max-w-sm p-5"
    >
      {quizToDelete && (
        <>
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="delete-quiz-dialog-title"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Delete Quiz?
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Are you sure you want to delete{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  {quizToDelete.name}
                </span>
                ?
                {(() => {
                  const delCount =
                    deliveredCount ??
                    getQuizDeliveredAndPoolCounts(quizToDelete, manifest).deliveredCount;
                  return delCount > 0 ? (
                    <>
                      {' '}
                      It currently contains {delCount}{' '}
                      {delCount === 1 ? 'question' : 'questions'}. Questions will remain in the
                      question bank.
                    </>
                  ) : null;
                })()}{' '}
                This action cannot be undone.
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={deletingQuiz}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={deletingQuiz}
              onClick={() => void onConfirm()}
              className="bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500"
            >
              {deletingQuiz ? 'Deleting...' : 'Delete Quiz'}
            </Button>
          </div>
        </>
      )}
    </ModalDialog>
  );
}

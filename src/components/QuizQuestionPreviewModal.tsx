import React, { useEffect } from 'react';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { QuestionCard, type QuestionCardProps } from '@/components/QuestionCard';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Badge, Button } from '@/components/ui/primitives';
import type { QuestionRecord } from '@/types/question';

export interface QuizQuestionPreviewModalProps {
  open: boolean;
  quizName: string;
  question: QuestionRecord | null;
  questionIndex: number;
  totalQuestions: number;
  onClose: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemoveFromQuiz?: () => void;
  questionCardProps: Omit<QuestionCardProps, 'question'>;
}

export function QuizQuestionPreviewModal({
  open,
  quizName,
  question,
  questionIndex,
  totalQuestions,
  onClose,
  onMoveUp,
  onMoveDown,
  onRemoveFromQuiz,
  questionCardProps,
}: QuizQuestionPreviewModalProps): React.ReactElement | null {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || !question) return null;

  const displayNumber = questionIndex >= 0 ? questionIndex + 1 : 1;
  const canMoveUp = Boolean(onMoveUp) && questionIndex > 0;
  const canMoveDown = Boolean(onMoveDown) && questionIndex >= 0 && questionIndex < totalQuestions - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Question #${displayNumber} in ${quizName}`}
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <Badge variant="accent" className="shrink-0 tabular-nums">
              Question #{displayNumber} of {totalQuestions}
            </Badge>
            <h2
              title={quizName}
              className="min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]"
            >
              {quizName}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onMoveUp && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canMoveUp}
                onClick={onMoveUp}
                aria-label="Move question up"
                title="Move question up"
                className="h-8 gap-1 px-2 text-xs"
              >
                <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Move Up</span>
              </Button>
            )}
            {onMoveDown && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canMoveDown}
                onClick={onMoveDown}
                aria-label="Move question down"
                title="Move question down"
                className="h-8 gap-1 px-2 text-xs"
              >
                <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Move Down</span>
              </Button>
            )}
            {onRemoveFromQuiz && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onRemoveFromQuiz();
                  onClose();
                }}
                aria-label="Remove from quiz"
                title="Remove from quiz"
                className="h-8 gap-1 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Remove</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close question preview"
              className="h-8 w-8"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Body */}
        <OverflowBlurScrollArea
          fadeSurface="surface"
          className="min-h-0 flex-1"
          contentClassName="p-5"
        >
          <QuestionCard question={question} {...questionCardProps} />
        </OverflowBlurScrollArea>
      </div>
    </div>
  );
}

import React from 'react';
import { Loader2 } from 'lucide-react';
import {
  AssessmentBottomDock,
  AssessmentPreSubmitReview,
  AssessmentQuestionCard,
  AssessmentRunnerHeaderCard,
} from '@/components/AssessmentDeliveryShell';
import {
  AdaptiveClockBadge,
  type AdaptiveClockStore,
} from '@/components/adaptiveExam/adaptiveExamHelpers';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import type { QuestionRecord } from '@/types/question';

export interface AdaptiveRunnerStageProps {
  stage: 'review' | 'running';
  attempt: AdaptiveAttemptRecord | null;
  currentQuestion: QuestionRecord | null;
  clockStore: AdaptiveClockStore;
  questionLoading: boolean;
  showTimer: boolean;
  showNavigator: boolean;
  hintRevealed: boolean;
  onToggleTimer: () => void;
  onToggleHint: () => void;
  onToggleNavigator: () => void;
  onCloseNavigator: () => void;
  onOpenReview: () => void;
  onJumpToIndex: (targetIdx: number) => void;
  onSelectOption: (label: string) => void;
  onToggleEliminate: (label: string) => void;
  onToggleFlag: () => void;
  onTutorCheckAnswer: () => void;
  onNextOrReview: () => void;
  onPauseAndSave: () => void;
  onFinalizeAndSubmit: (attempt: AdaptiveAttemptRecord) => void;
}

export function AdaptiveRunnerStage({
  stage,
  attempt,
  currentQuestion,
  clockStore,
  questionLoading,
  showTimer,
  showNavigator,
  hintRevealed,
  onToggleTimer,
  onToggleHint,
  onToggleNavigator,
  onCloseNavigator,
  onOpenReview,
  onJumpToIndex,
  onSelectOption,
  onToggleEliminate,
  onToggleFlag,
  onTutorCheckAnswer,
  onNextOrReview,
  onPauseAndSave,
  onFinalizeAndSubmit,
}: AdaptiveRunnerStageProps): React.ReactElement {
  if (stage === 'review' && attempt) {
    return (
      <AssessmentPreSubmitReview
        items={attempt.items.map((item) => ({
          key: item.questionId,
          answered: item.selectedOption !== null,
          flagged: item.flagged,
        }))}
        timerNode={
          attempt.remainingSeconds !== null ? (
            <AdaptiveClockBadge
              store={clockStore}
              mode="remaining"
              suffix=" remaining"
            />
          ) : undefined
        }
        onJumpToIndex={onJumpToIndex}
        onReturn={() => onJumpToIndex(Math.max(0, attempt.items.length - 1))}
        onSubmit={() => onFinalizeAndSubmit(attempt)}
      />
    );
  }

  const currentItem = attempt ? attempt.items[attempt.currentIndex] ?? null : null;
  if (!attempt || !currentItem) {
    return (
      <div className="w-full py-10 text-center text-sm text-[var(--text-secondary)]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-600 mb-2" />
        Preparing adaptive session...
      </div>
    );
  }

  const isExam = attempt.mode === 'exam';
  const isEndlessAttempt = Boolean(attempt.endless);
  const isRevealedTutor = !isExam && currentItem.locked;
  const remainingSec = attempt.remainingSeconds;
  const answeredCount = attempt.items.filter((i) => i.selectedOption !== null).length;

  const isLastQuestion = !isEndlessAttempt && attempt.currentIndex + 1 >= attempt.totalQuestions;
  const hasSelectedCurrent = currentItem.selectedOption !== null;
  const allQuestionsAnswered =
    !isEndlessAttempt &&
    attempt.items.length >= attempt.totalQuestions &&
    attempt.items.every((i) => i.selectedOption !== null);

  const showCheckAnswer = !isExam && !currentItem.locked && hasSelectedCurrent;
  const nextLabel: 'Next' | 'Review & Submit' | 'Finish & View Score Report' = isLastQuestion
    ? isExam
      ? 'Review & Submit'
      : 'Finish & View Score Report'
    : 'Next';
  const nextDisabled = questionLoading || (isExam && !isEndlessAttempt && !hasSelectedCurrent);

  const navigatorItems = attempt.items.map((item, idx) => ({
    key: `${item.questionId}-${idx}`,
    answered: item.selectedOption !== null,
    flagged: item.flagged,
  }));

  return (
    <div className="w-full space-y-4 pb-20">
      <AssessmentRunnerHeaderCard
        currentIndex={attempt.currentIndex}
        totalQuestions={attempt.totalQuestions}
        endless={isEndlessAttempt}
        timerNode={
          isExam && remainingSec !== null ? (
            <AdaptiveClockBadge store={clockStore} mode="remaining" />
          ) : undefined
        }
        showTimer={showTimer}
        onToggleTimer={onToggleTimer}
        answeredCount={answeredCount}
        onFinishEndless={() => onFinalizeAndSubmit(attempt)}
      />

      <AssessmentQuestionCard
        loading={questionLoading}
        loadingLabel="Selecting next adaptive question..."
        question={currentQuestion}
        radioName={`cat_${currentItem.questionId}`}
        selectedOption={currentItem.selectedOption}
        eliminatedOptions={currentItem.eliminatedOptions}
        isRevealed={isRevealedTutor}
        showHintToggle={!isExam}
        hintRevealed={hintRevealed}
        onToggleHint={onToggleHint}
        onSelectOption={onSelectOption}
        onToggleEliminate={onToggleEliminate}
        revealedExtra={
          <div>
            <strong>Running Adaptive Estimate:</strong> Score {currentItem.scaledAfter} (95% CI:{' '}
            {currentItem.ciLowAfter}–{currentItem.ciHighAfter})
          </div>
        }
        canGoPrevious={attempt.currentIndex > 0}
        onPrevious={() => onJumpToIndex(attempt.currentIndex - 1)}
        showReviewScreenShortcut={isExam && allQuestionsAnswered}
        onOpenReviewScreen={onOpenReview}
        showCheckAnswer={showCheckAnswer}
        checkAnswerDisabled={!hasSelectedCurrent}
        onCheckAnswer={onTutorCheckAnswer}
        nextLabel={nextLabel}
        nextDisabled={nextDisabled}
        onNext={onNextOrReview}
      />

      <AssessmentBottomDock
        testId="adaptive-runner-bottom-dock"
        currentIndex={attempt.currentIndex}
        totalQuestions={attempt.totalQuestions}
        endless={isEndlessAttempt}
        navigatorItems={navigatorItems}
        showNavigator={showNavigator}
        onToggleNavigator={onToggleNavigator}
        onJumpToIndex={onJumpToIndex}
        showReviewShortcut={isExam && allQuestionsAnswered}
        onOpenReview={() => {
          onCloseNavigator();
          onOpenReview();
        }}
        leftActionLabel="Pause & Save"
        leftActionIcon="pause"
        onLeftAction={onPauseAndSave}
        currentFlagged={currentItem.flagged}
        onToggleFlag={onToggleFlag}
      />
    </div>
  );
}

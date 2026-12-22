import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  Grid,
  Lightbulb,
  Loader2,
  PauseCircle,
  Strikethrough,
  XCircle,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { Button, Card } from '@/components/ui/primitives';
import { cn, formatAscpBreadcrumb } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export const ASSESSMENT_PREPARE_HOLD_MS = 260;

export function formatDeliveryClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface AssessmentPreparingCardProps {
  title: string;
  action?: 'preparing' | 'resuming' | 'reviewing';
  progress: number | null;
  error?: string | null;
  onBack?: () => void;
  onRetry?: () => void;
}

export function AssessmentPreparingCard({
  title,
  action = 'preparing',
  progress,
  error = null,
  onBack,
  onRetry,
}: AssessmentPreparingCardProps): React.ReactElement {
  const verb = action === 'resuming' ? 'Resuming' : action === 'reviewing' ? 'Opening' : 'Preparing';
  const ariaVerb = action === 'resuming' ? 'resume' : action === 'reviewing' ? 'review' : 'start';
  const pctValue = progress !== null ? Math.round(progress) : null;

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center">
      <Card className="w-full space-y-4 p-6 text-center">
        {error ? (
          <>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Unable to {ariaVerb} assessment
            </h2>
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            {(onBack || onRetry) && (
              <div className="flex justify-center gap-2 pt-1">
                {onBack && (
                  <Button variant="outline" size="sm" onClick={onBack}>
                    Back
                  </Button>
                )}
                {onRetry && (
                  <Button size="sm" onClick={onRetry}>
                    Retry
                  </Button>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
              <span className="truncate">
                {verb} {title}...
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`${verb} ${title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pctValue ?? 15}
              className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]"
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                style={{ width: `${progress ?? 15}%` }}
              />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {pctValue !== null ? `${pctValue}% loaded` : 'Loading question pool...'}
            </p>
          </>
        )}
      </Card>
    </div>
  );
}

export function AssessmentDeliveryLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col overflow-y-auto px-4 py-4 sm:px-6 lg:overflow-hidden">
      <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:overflow-y-auto">{children}</main>
    </div>
  );
}

export interface AssessmentRunnerHeaderCardProps {
  currentIndex: number;
  totalQuestions: number;
  endless?: boolean;
  /** Render the timer badge node when this assessment is timed (omitted on untimed deliveries). */
  timerNode?: React.ReactNode;
  /** Optional status badge (e.g. review score). */
  statusBadge?: React.ReactNode;
  showTimer?: boolean;
  onToggleTimer?: () => void;
  /** Rendered only on endless assessments. */
  answeredCount?: number;
  onFinishEndless?: () => void;
}

export function AssessmentRunnerHeaderCard({
  currentIndex,
  totalQuestions,
  endless = false,
  timerNode,
  statusBadge,
  showTimer = true,
  onToggleTimer,
  answeredCount = 0,
  onFinishEndless,
}: AssessmentRunnerHeaderCardProps): React.ReactElement {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-[var(--text-primary)]">
          {endless
            ? `Question ${currentIndex + 1} (∞)`
            : `Question ${currentIndex + 1} of ${totalQuestions}`}
        </span>

        <div className="flex items-center gap-2">
          {statusBadge}
          {timerNode !== undefined && onToggleTimer && (
            <div className="flex items-center gap-1">
              {showTimer && timerNode}
              <Button
                variant="ghost"
                size="sm"
                onClick={onToggleTimer}
                aria-label={showTimer ? 'Hide timer' : 'Show timer'}
              >
                {showTimer ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </Button>
            </div>
          )}
          {endless && onFinishEndless && (
            <Button
              variant="primary"
              size="sm"
              disabled={answeredCount === 0}
              onClick={onFinishEndless}
            >
              Finish &amp; Submit
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export interface AssessmentQuestionCardProps {
  loading?: boolean;
  loadingLabel?: string;
  question: QuestionRecord | null;
  radioName: string;
  selectedOption: string | null;
  eliminatedOptions: string[];
  /** Whether this question is locked/revealed (Review mode after Check Answer). */
  isRevealed: boolean;
  /** Whether feedback/answer keys may be revealed (defaults to true). */
  canRevealFeedback?: boolean;
  /** Optional peer percentage by option label (shown when revealed). */
  optionPeerPcts?: Record<string, number>;
  /** Hint toggle (Review mode before reveal). */
  showHintToggle?: boolean;
  hintRevealed?: boolean;
  onToggleHint?: () => void;
  onSelectOption: (label: string) => void;
  onToggleEliminate: (label: string) => void;
  /** Extra metadata rendered inside the revealed metadata box (e.g. running adaptive estimate). */
  revealedExtra?: React.ReactNode;
  /** Navigation footer props */
  canGoPrevious: boolean;
  onPrevious: () => void;
  showReviewScreenShortcut?: boolean;
  onOpenReviewScreen?: () => void;
  showCheckAnswer?: boolean;
  checkAnswerDisabled?: boolean;
  onCheckAnswer?: () => void;
  nextLabel: 'Next' | 'Review & Submit' | 'Finish & View Score Report' | 'Finish & Submit';
  nextDisabled?: boolean;
  onNext: () => void;
}

export function AssessmentQuestionCard({
  loading = false,
  loadingLabel = 'Loading next question...',
  question,
  radioName,
  selectedOption,
  eliminatedOptions,
  isRevealed,
  canRevealFeedback = true,
  optionPeerPcts,
  showHintToggle = false,
  hintRevealed = false,
  onToggleHint,
  onSelectOption,
  onToggleEliminate,
  revealedExtra,
  canGoPrevious,
  onPrevious,
  showReviewScreenShortcut = false,
  onOpenReviewScreen,
  showCheckAnswer = false,
  checkAnswerDisabled = false,
  onCheckAnswer,
  nextLabel,
  nextDisabled = false,
  onNext,
}: AssessmentQuestionCardProps): React.ReactElement {
  const showFeedbackUI = isRevealed && canRevealFeedback;
  const hasHintContent = Boolean(question?.hint);
  const hasTopicPath = Boolean(question?.ascpPath);
  const canShowHintControl =
    showHintToggle && Boolean(onToggleHint) && (hasHintContent || (!showFeedbackUI && hasTopicPath));

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      {loading || !question ? (
        <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-indigo-600 mb-2" />
          {loadingLabel}
        </div>
      ) : (
        <>
          <p className="text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
            <FormattedText text={question.questionText} />
          </p>

          <div className="space-y-2">
            {question.options.map((opt, idx) => {
              const selected = selectedOption === opt.label;
              const eliminated = eliminatedOptions.includes(opt.label);
              const optionIsCorrect = opt.weight === 100;
              const peerPct = showFeedbackUI ? optionPeerPcts?.[opt.label] : undefined;

              let styleClass =
                'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]';
              if (showFeedbackUI && optionIsCorrect) {
                styleClass =
                  'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200';
              } else if (showFeedbackUI && selected && !optionIsCorrect) {
                styleClass =
                  'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
              } else if (selected) {
                styleClass =
                  'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 ring-1 ring-indigo-500';
              }

              return (
                <div key={opt.label} className="flex items-stretch gap-1.5">
                  <label
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onToggleEliminate(opt.label);
                    }}
                    className={cn(
                      'flex-1 rounded-lg border px-3.5 py-2.5 text-sm transition',
                      !isRevealed && 'cursor-pointer',
                      eliminated && !isRevealed && 'opacity-50',
                      styleClass,
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name={radioName}
                        value={opt.label}
                        disabled={isRevealed}
                        checked={selected}
                        onChange={() => onSelectOption(opt.label)}
                        className="mt-1 h-4 w-4 text-indigo-600"
                      />
                      <div className="flex-1 flex flex-wrap items-start justify-between gap-2">
                        <span
                          className={cn(
                            'min-w-0 flex-1',
                            eliminated && !isRevealed && 'line-through',
                          )}
                        >
                          <FormattedText text={opt.text} />
                        </span>
                        {peerPct !== undefined && (
                          <span className="shrink-0 font-mono text-xs text-[var(--text-secondary)]">
                            {peerPct}%
                          </span>
                        )}
                        {showFeedbackUI && (optionIsCorrect || selected) && (
                          <span className="inline-flex shrink-0 items-center gap-1.5">
                            {optionIsCorrect && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                Correct answer
                              </span>
                            )}
                            {selected && (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                  optionIsCorrect
                                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                    : 'border-rose-300 dark:border-rose-700 bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300',
                                )}
                              >
                                {!optionIsCorrect && (
                                  <XCircle className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                                )}
                                Your answer
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    {showFeedbackUI && opt.feedback && (
                      <p className="mt-1.5 pl-6 text-xs leading-relaxed opacity-90">
                        <FormattedText text={opt.feedback} />
                      </p>
                    )}
                  </label>

                  {!isRevealed && (
                    <button
                      type="button"
                      onClick={() => onToggleEliminate(opt.label)}
                      aria-label={`Strike out option ${idx + 1}`}
                      title="Strike out / cross off option"
                      className={cn(
                        'rounded-lg border px-2 flex items-center justify-center transition cursor-pointer',
                        eliminated
                          ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)]',
                      )}
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {canShowHintControl && (
            <div className="space-y-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                onClick={onToggleHint}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {hintRevealed ? 'Hide Hint' : 'Show Hint'}
              </Button>

              {hintRevealed && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                  {hasHintContent && (
                    <div>
                      <strong>Hint:</strong> <FormattedText text={question.hint!} />
                    </div>
                  )}
                  {!showFeedbackUI && hasTopicPath && (
                    <div>
                      <strong>Topic Path:</strong> {formatAscpBreadcrumb(question.ascpPath)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {showFeedbackUI && (
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-[11px] text-[var(--text-secondary)] space-y-1">
              <div>
                <strong>Topic Path:</strong> {formatAscpBreadcrumb(question.ascpPath)}
              </div>
              {revealedExtra}
            </div>
          )}

          {/* Navigation Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-color)]">
            <div className="flex items-center gap-2">
              <Button variant="outline" disabled={!canGoPrevious} onClick={onPrevious}>
                <ArrowLeft className="h-4 w-4" />
                Previous
              </Button>
              {showReviewScreenShortcut && onOpenReviewScreen && (
                <Button variant="ghost" size="sm" onClick={onOpenReviewScreen}>
                  Review Screen
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {showCheckAnswer && onCheckAnswer ? (
                <Button
                  variant="primary"
                  disabled={checkAnswerDisabled}
                  onClick={onCheckAnswer}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Check Answer
                </Button>
              ) : (
                <Button variant="primary" disabled={nextDisabled} onClick={onNext}>
                  {nextLabel === 'Finish & View Score Report' ? (
                    <>
                      Finish &amp; View Score Report
                      <Award className="h-4 w-4" />
                    </>
                  ) : nextLabel === 'Review & Submit' ? (
                    <>
                      Review &amp; Submit
                      <ArrowRight className="h-4 w-4" />
                    </>
                  ) : nextLabel === 'Finish & Submit' ? (
                    <>
                      Finish &amp; Submit
                      <ArrowRight className="h-4 w-4" />
                    </>
                  ) : (
                    <>
                      Next
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

export interface AssessmentNavigatorItem {
  key: string;
  answered: boolean;
  flagged: boolean;
  isCorrect?: boolean | null;
}

export interface AssessmentBottomDockProps {
  testId?: string;
  currentIndex: number;
  totalQuestions: number;
  endless?: boolean;
  navigatorItems: AssessmentNavigatorItem[];
  showNavigator: boolean;
  onToggleNavigator: () => void;
  onJumpToIndex: (idx: number) => void;
  showReviewShortcut?: boolean;
  onOpenReview?: () => void;
  leftActionLabel: string;
  leftActionIcon?: 'pause' | 'exit';
  onLeftAction: () => void;
  currentFlagged: boolean;
  onToggleFlag: () => void;
  hideFlagButton?: boolean;
  hideProgressBar?: boolean;
}

export function AssessmentBottomDock({
  testId = 'assessment-runner-bottom-dock',
  currentIndex,
  totalQuestions,
  endless = false,
  navigatorItems,
  showNavigator,
  onToggleNavigator,
  onJumpToIndex,
  showReviewShortcut = false,
  onOpenReview,
  leftActionLabel,
  leftActionIcon = 'pause',
  onLeftAction,
  currentFlagged,
  onToggleFlag,
  hideFlagButton = false,
  hideProgressBar = false,
}: AssessmentBottomDockProps): React.ReactElement {
  return (
    <div
      data-testid={testId}
      className="pointer-events-none fixed inset-x-0 bottom-4 z-30 px-4 sm:px-6"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-[820px]">
        <Card className="p-4 space-y-3 shadow-lg">
          {showNavigator && (
            <div className="pb-3 border-b border-[var(--border-color)] space-y-2 max-h-52 overflow-y-auto">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  {endless
                    ? `Administered Questions (${navigatorItems.length})`
                    : `Administered Questions (${navigatorItems.length} of ${totalQuestions})`}
                </span>
                {showReviewShortcut && onOpenReview && (
                  <Button variant="ghost" size="sm" onClick={onOpenReview}>
                    Review &amp; Submit
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {navigatorItems.map((item, idx) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onJumpToIndex(idx)}
                    className={cn(
                      'relative h-8 w-9 rounded-md border text-xs font-mono font-semibold cursor-pointer',
                      item.isCorrect === true
                        ? idx === currentIndex
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : item.isCorrect === false
                          ? idx === currentIndex
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                          : idx === currentIndex
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : item.answered
                              ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200'
                              : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]',
                    )}
                  >
                    {idx + 1}
                    {item.flagged && (
                      <Flag className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-500 fill-amber-500" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={onLeftAction}>
              {leftActionIcon === 'exit' ? (
                <ArrowLeft className="h-3.5 w-3.5" />
              ) : (
                <PauseCircle className="h-3.5 w-3.5" />
              )}
              {leftActionLabel}
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {!hideFlagButton && (
                <Button
                  variant={currentFlagged ? 'primary' : 'outline'}
                  size="sm"
                  onClick={onToggleFlag}
                  aria-pressed={currentFlagged}
                >
                  <Flag className={cn('h-3.5 w-3.5', currentFlagged && 'fill-current')} />
                  {currentFlagged ? 'Flagged' : 'Flag'}
                </Button>
              )}

              <Button variant="outline" size="sm" onClick={onToggleNavigator}>
                <Grid className="h-3.5 w-3.5" />
                Navigator
              </Button>
            </div>
          </div>

          {!hideProgressBar && !endless && totalQuestions > 0 && (
            <div
              data-testid="assessment-dock-progress"
              className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
            >
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{
                  width: `${Math.round(((currentIndex + 1) / totalQuestions) * 100)}%`,
                }}
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export interface AssessmentPreSubmitReviewProps {
  items: AssessmentNavigatorItem[];
  timerNode?: React.ReactNode;
  onJumpToIndex: (idx: number) => void;
  onReturn: () => void;
  onSubmit: () => void;
}

export function AssessmentPreSubmitReview({
  items,
  timerNode,
  onJumpToIndex,
  onReturn,
  onSubmit,
}: AssessmentPreSubmitReviewProps): React.ReactElement {
  const answeredCount = items.filter((i) => i.answered).length;
  const flaggedCount = items.filter((i) => i.flagged).length;
  const unansweredCount = items.length - answeredCount;

  return (
    <div className="w-full space-y-5">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Pre-Submission Exam Review
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Click any question below to revisit and change your answer before final scoring.
            </p>
          </div>
          {timerNode}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)]">Answered:</span>{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">{answeredCount}</strong>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)]">Unanswered:</span>{' '}
            <strong className="text-rose-700 dark:text-rose-400">{unansweredCount}</strong>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)]">Flagged:</span>{' '}
            <strong className="text-amber-700 dark:text-amber-400">{flaggedCount}</strong>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {items.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onJumpToIndex(idx)}
              className={cn(
                'relative rounded-lg border py-2 text-xs font-mono font-bold transition cursor-pointer',
                item.answered
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200'
                  : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200',
              )}
            >
              {idx + 1}
              {item.flagged && (
                <Flag className="absolute right-1 top-1 h-2.5 w-2.5 text-amber-600 fill-amber-500" />
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-color)]">
          <Button variant="outline" onClick={onReturn}>
            <ArrowLeft className="h-4 w-4" />
            Return to Questions
          </Button>
          <Button variant="primary" disabled={unansweredCount > 0} onClick={onSubmit}>
            <CheckCircle2 className="h-4 w-4" />
            Submit Exam for Scoring
          </Button>
        </div>
      </Card>
    </div>
  );
}

import React from 'react';
import { ChevronLeft, Infinity as InfinityIcon, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import type { QuestionCountChoice } from '@/learner/assessmentsSessionState';
import { cn } from '@/lib/utils';

const QUESTION_COUNT_OPTIONS: ReadonlyArray<QuestionCountChoice> = [25, 50, 75, 100, 'endless'];

export function CustomBuildFooter({
  isConfigureStep,
  hasGroups,
  canProceed,
  canBegin,
  isLaunching,
  isEndless,
  selectedQuestionCount,
  deliveryMode,
  deliverableCount,
  estimatedExamMinutes,
  onSelectQuestionCount,
  onSelectDeliveryMode,
  onNext,
  onBack,
  onBegin,
}: {
  isConfigureStep: boolean;
  hasGroups: boolean;
  canProceed: boolean;
  canBegin: boolean;
  isLaunching: boolean;
  isEndless: boolean;
  selectedQuestionCount: QuestionCountChoice;
  deliveryMode: 'tutor' | 'exam';
  deliverableCount: number;
  estimatedExamMinutes: number;
  onSelectQuestionCount: (next: QuestionCountChoice) => void;
  onSelectDeliveryMode: (next: 'tutor' | 'exam') => void;
  onNext: () => void;
  onBack: () => void;
  onBegin: () => void;
}): React.ReactElement {
  const questionCountSlider = useSlidingIndicator(
    isConfigureStep ? selectedQuestionCount : null,
  );
  const deliveryModeSlider = useSlidingIndicator(
    isConfigureStep ? deliveryMode : null,
  );

  return (
    <div className="shrink-0">
      <div
        aria-hidden={!isConfigureStep}
        inert={!isConfigureStep}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
          isConfigureStep
            ? 'grid-rows-[1fr] opacity-100'
            : 'pointer-events-none grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="overflow-hidden">
          <div
            className={cn(
              'space-y-2.5 pb-2.5 transition-transform duration-300 ease-out motion-reduce:transition-none',
              isConfigureStep ? 'translate-y-0' : 'translate-y-2',
            )}
          >
            <div
              aria-disabled={!hasGroups}
              className={cn(
                'flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[var(--border-color)] pt-2.5 transition-opacity sm:justify-between',
                !hasGroups && 'pointer-events-none select-none opacity-45',
              )}
            >
              <div className="flex items-center justify-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Questions
                </span>
                <div
                  ref={questionCountSlider.containerRef}
                  role="radiogroup"
                  aria-label="Question Count"
                  className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                >
                  <SlidingPillIndicator
                    style={questionCountSlider.indicatorStyle}
                    animated={questionCountSlider.isAnimated}
                    className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                  />
                  {QUESTION_COUNT_OPTIONS.map((count) => {
                    const active = selectedQuestionCount === count;
                    const endlessOption = count === 'endless';
                    return (
                      <button
                        key={count}
                        ref={questionCountSlider.setItemRef(count)}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={!hasGroups}
                        aria-label={endlessOption ? 'Endless' : undefined}
                        title={endlessOption ? 'Endless questions' : undefined}
                        onClick={() => onSelectQuestionCount(count)}
                        className={cn(
                          'relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1 font-mono text-xs font-semibold tabular-nums transition-colors sm:text-sm',
                          hasGroups ? 'cursor-pointer' : 'cursor-not-allowed',
                          active
                            ? cn(
                                'text-[var(--cream-text)]',
                                !questionCountSlider.hasIndicator &&
                                  'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                              )
                            : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {endlessOption ? (
                          <InfinityIcon className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          count
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Mode
                </span>
                <div
                  ref={deliveryModeSlider.containerRef}
                  role="radiogroup"
                  aria-label="Delivery Mode"
                  className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                >
                  <SlidingPillIndicator
                    style={deliveryModeSlider.indicatorStyle}
                    animated={deliveryModeSlider.isAnimated}
                    className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                  />
                  {(
                    [
                      { id: 'exam', label: 'Exam Sim' },
                      { id: 'tutor', label: 'Review' },
                    ] as const
                  ).map(({ id, label }) => {
                    const active = deliveryMode === id;
                    return (
                      <button
                        key={id}
                        ref={deliveryModeSlider.setItemRef(id)}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={!hasGroups}
                        onClick={() => onSelectDeliveryMode(id)}
                        className={cn(
                          'relative z-10 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors sm:text-sm',
                          hasGroups ? 'cursor-pointer' : 'cursor-not-allowed',
                          active
                            ? cn(
                                'text-[var(--cream-text)]',
                                !deliveryModeSlider.hasIndicator &&
                                  'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                              )
                            : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <p
              className={cn(
                'text-center text-xs text-[var(--text-secondary)]',
                !hasGroups && 'opacity-60',
              )}
            >
              {!hasGroups ? (
                'Add a question group above to configure delivery.'
              ) : isEndless ? (
                deliveryMode === 'exam' ? (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                    questions formally delivered in untimed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">Exam Sim</strong>{' '}
                    with no hints or immediate feedback.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                    questions informally delivered in untimed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                    mode with hints and immediate rationales.
                  </>
                )
              ) : deliveryMode === 'exam' ? (
                <>
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {deliverableCount}
                  </strong>{' '}
                  question{deliverableCount === 1 ? '' : 's'} formally delivered in timed{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    Exam Sim ({estimatedExamMinutes} min)
                  </strong>{' '}
                  with no hints or immediate feedback.
                </>
              ) : (
                <>
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {deliverableCount}
                  </strong>{' '}
                  question{deliverableCount === 1 ? '' : 's'} informally delivered in untimed{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                  mode with hints and immediate rationales.
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      <hr className="border-[var(--border-color)]" />

      <div className="flex items-center justify-center gap-2.5 pt-2.5">
        {!isConfigureStep ? (
          <Button
            type="button"
            variant="outline"
            disabled={!canProceed}
            onClick={onNext}
            className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
          >
            Next
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="gap-1 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Config
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!canBegin}
              onClick={onBegin}
              className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
            >
              {isLaunching ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Starting...
                </>
              ) : (
                'Begin'
              )}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

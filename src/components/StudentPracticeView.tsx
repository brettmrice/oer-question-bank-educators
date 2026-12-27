import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  GraduationCap,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  AssessmentBottomDock,
  AssessmentDeliveryLayout,
  AssessmentQuestionCard,
  AssessmentRunnerHeaderCard,
} from '@/components/AssessmentDeliveryShell';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Card } from '@/components/ui/primitives';
import {
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
  type SampledQuestionItem,
} from '@/lib/quizStructure';
import { BLOOM_META, cn, DISCIPLINE_COLORS, formatAscpBreadcrumb } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface StudentPracticeViewProps {
  title: string;
  subtitle?: string;
  questions: QuestionRecord[];
  structure?: QuizStructure;
  customPoints?: Record<string, number>;
  isEducatorPreview?: boolean;
  onExit: () => void;
}

/** Deterministic PRNG (Mulberry32) seeded by attempt nonce for reproducible per-attempt sampling. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const SUMMARY_PAGE_SIZE = 50;
const SUMMARY_PAGINATION_THRESHOLD = 100;

export function StudentPracticeView({
  title,
  subtitle,
  questions,
  structure,
  customPoints = {},
  isEducatorPreview = false,
  onExit,
}: StudentPracticeViewProps): React.ReactElement {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [eliminated, setEliminated] = useState<Record<string, string[]>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [maxReachedIndex, setMaxReachedIndex] = useState(0);
  const [showNavigator, setShowNavigator] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [summaryPage, setSummaryPage] = useState(0);
  const [attemptNonce, setAttemptNonce] = useState<number>(
    () => Math.floor(Math.random() * 1_000_000) + 1,
  );

  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(structure);
  const isStructured = Boolean(structure && (hasSections || hasGroups));

  const delivery = useMemo(() => {
    if (!isStructured || !structure) return null;
    const norm = normalizeQuizStructure(
      questions.map((q) => q.id),
      structure,
    );
    const qById = new Map(questions.map((q) => [q.id, q]));
    return sampleQuizForDelivery(norm, qById, customPoints, mulberry32(attemptNonce));
  }, [isStructured, structure, questions, customPoints, attemptNonce]);

  const activeItems: SampledQuestionItem[] = useMemo(() => {
    if (delivery) return delivery.questions;
    return questions.map((q, idx) => ({
      question: q,
      displayNumber: idx + 1,
      displayLabel: String(idx + 1),
      points: customPoints[q.id] ?? 1,
    }));
  }, [delivery, questions, customPoints]);

  const answeredCount = activeItems.filter((item) => Boolean(answers[item.question.id])).length;

  const scoreSummary = useMemo(() => {
    if (!submitted) return null;
    let earnedPoints = 0;
    let totalPoints = 0;
    const byDisc = new Map<string, { correct: number; total: number }>();

    for (const item of activeItems) {
      const q = item.question;
      const pts = item.points ?? 1;
      const selected = answers[q.id];
      const correctOpt = q.options.find((o) => o.weight === 100);
      const isRight = Boolean(selected && correctOpt && selected === correctOpt.label);
      totalPoints += pts;
      if (isRight) earnedPoints += pts;

      const entry = byDisc.get(q.disciplineCode) ?? { correct: 0, total: 0 };
      entry.total += pts;
      if (isRight) entry.correct += pts;
      byDisc.set(q.disciplineCode, entry);
    }

    const pct = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    return {
      correct: Number(earnedPoints.toFixed(2)),
      total: Number(totalPoints.toFixed(2)),
      pct,
      byDisc: Array.from(byDisc.entries())
        .map(([code, stat]): [string, { correct: number; total: number }] => [
          code,
          {
            correct: Number(stat.correct.toFixed(2)),
            total: Number(stat.total.toFixed(2)),
          },
        ])
        .sort(([a], [b]) => a.localeCompare(b)),
    };
  }, [submitted, activeItems, answers]);

  const handleRetake = () => {
    setAnswers({});
    setChecked({});
    setFlagged({});
    setEliminated({});
    setRevealedHints({});
    setCurrentIndex(0);
    setMaxReachedIndex(0);
    setShowNavigator(false);
    setSubmitted(false);
    setSummaryPage(0);
    setAttemptNonce((prev) => prev + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleEliminate = (qId: string, label: string) => {
    setEliminated((prev) => {
      const list = prev[qId] ?? [];
      return {
        ...prev,
        [qId]: list.includes(label) ? list.filter((x) => x !== label) : [...list, label],
      };
    });
  };

  const navigateTo = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= activeItems.length) return;
    setCurrentIndex(nextIdx);
    setMaxReachedIndex((prev) => Math.max(prev, nextIdx));
    setShowNavigator(false);
  };

  const renderSummaryQuestionCard = (item: SampledQuestionItem) => {
    const q = item.question;
    const chosen = answers[q.id];
    const correctOpt = q.options.find((o) => o.weight === 100);
    const isCorrect = Boolean(chosen && correctOpt && chosen === correctOpt.label);

    return (
      <Card key={q.id} className="cv-auto-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-slate-500">
              Question {item.displayLabel}
            </span>
            <Badge className={cn('text-[10px]', DISCIPLINE_COLORS[q.disciplineCode])}>
              {q.disciplineCode}
            </Badge>
            <Badge className={cn('text-[10px]', BLOOM_META[q.bloomLevel]?.className)}>
              {q.bloomLevel}
            </Badge>
            {item.poolMeta && (
              <Badge variant="outline" className="text-[10px]">
                Variant {item.poolMeta.variantIndex} of {item.poolMeta.poolSize}
              </Badge>
            )}
          </div>

          {isCorrect ? (
            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
              <CheckCircle2 className="h-3 w-3" />
              Correct
            </Badge>
          ) : (
            <Badge className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
              <XCircle className="h-3 w-3" />
              {chosen ? 'Incorrect' : 'Unanswered'}
            </Badge>
          )}
        </div>

        <p className="text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
          <FormattedText text={q.questionText} />
        </p>

        <div className="w-fit max-w-full space-y-2">
          {q.options.map((opt) => {
            const selected = chosen === opt.label;
            const optionIsCorrect = opt.weight === 100;

            let styleClass =
              'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)]';
            if (optionIsCorrect) {
              styleClass =
                'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200';
            } else if (selected && !optionIsCorrect) {
              styleClass =
                'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
            }

            return (
              <div
                key={opt.label}
                className={cn('block rounded-lg border px-3.5 py-2.5 text-sm', styleClass)}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0 flex-1">
                    <FormattedText text={opt.text} />
                  </span>
                  {(optionIsCorrect || selected) && (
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

                {opt.feedback && (
                  <p className="mt-1.5 text-xs leading-relaxed opacity-90">
                    <FormattedText text={opt.feedback} />
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-1 text-[11px] text-[var(--text-secondary)]">
          <strong>Topic Path:</strong> {formatAscpBreadcrumb(q.ascpPath)}
          {q.hint ? (
            <>
              {' '}
              • Hint: <FormattedText text={q.hint} />
            </>
          ) : (
            ''
          )}
        </div>
      </Card>
    );
  };

  if (submitted && scoreSummary) {
    const useSummaryPagination = activeItems.length > SUMMARY_PAGINATION_THRESHOLD;
    const totalSummaryPages = useSummaryPagination
      ? Math.ceil(activeItems.length / SUMMARY_PAGE_SIZE)
      : 1;
    const safeSummaryPage = Math.min(summaryPage, Math.max(0, totalSummaryPages - 1));
    const visibleSummaryItems = useSummaryPagination
      ? activeItems.slice(
          safeSummaryPage * SUMMARY_PAGE_SIZE,
          (safeSummaryPage + 1) * SUMMARY_PAGE_SIZE,
        )
      : activeItems;

    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 space-y-5">
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent">
                  {isEducatorPreview ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <GraduationCap className="h-3.5 w-3.5" />
                  )}
                  {isEducatorPreview ? 'Educator Quiz Preview' : 'Student Self-Practice Mode'}
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px]">
                  CC0-1.0
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">{title}</h2>
              {subtitle && <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Answered: <strong>{answeredCount}</strong> / {activeItems.length}
              </span>
              <Button variant="outline" size="sm" onClick={onExit}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Exit {isEducatorPreview ? 'Preview' : 'Practice Mode'}
              </Button>
            </div>
          </div>
        </Card>

        <Card className="border-indigo-200 bg-indigo-50/60 dark:border-indigo-800/70 dark:bg-indigo-950/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-indigo-950 dark:text-indigo-100">
                Attempt Score: {scoreSummary.correct} / {scoreSummary.total} ({scoreSummary.pct}
                %)
              </h3>
              <p className="text-xs text-indigo-800 dark:text-indigo-300">
                Review each question below for full per-option rationales and topic mappings.
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={handleRetake}>
              <RotateCcw className="h-3.5 w-3.5" />
              Retake Practice Quiz
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {scoreSummary.byDisc.map(([code, stat]) => (
              <Badge key={code} className={cn('text-xs', DISCIPLINE_COLORS[code])}>
                {code}: {stat.correct}/{stat.total}
              </Badge>
            ))}
          </div>
        </Card>

        {useSummaryPagination && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
            <span className="text-[var(--text-secondary)] tabular-nums">
              Showing {safeSummaryPage * SUMMARY_PAGE_SIZE + 1}–
              {Math.min((safeSummaryPage + 1) * SUMMARY_PAGE_SIZE, activeItems.length)} of{' '}
              {activeItems.length} questions
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={safeSummaryPage <= 0}
                onClick={() => setSummaryPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <span className="font-mono text-[var(--text-primary)] tabular-nums">
                Page {safeSummaryPage + 1} / {totalSummaryPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={safeSummaryPage >= totalSummaryPages - 1}
                onClick={() => setSummaryPage((p) => Math.min(totalSummaryPages - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {visibleSummaryItems.map((item) => renderSummaryQuestionCard(item))}
        </div>

        {useSummaryPagination && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
            <span className="text-[var(--text-secondary)] tabular-nums">
              Page {safeSummaryPage + 1} of {totalSummaryPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={safeSummaryPage <= 0}
                onClick={() => setSummaryPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={safeSummaryPage >= totalSummaryPages - 1}
                onClick={() => setSummaryPage((p) => Math.min(totalSummaryPages - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const activeItem = activeItems[currentIndex];
  if (!activeItem) {
    return (
      <AssessmentDeliveryLayout>
        <Card className="p-6">No questions in this practice set.</Card>
      </AssessmentDeliveryLayout>
    );
  }

  const activeQ = activeItem.question;
  const selectedLabel = answers[activeQ.id] ?? null;
  const isRevealed = Boolean(checked[activeQ.id]);
  const eliminatedList = eliminated[activeQ.id] ?? [];
  const hasSelectedCurrent = selectedLabel !== null;
  const isLastQuestion = currentIndex + 1 >= activeItems.length;
  const showCheckAnswer = !isRevealed && hasSelectedCurrent;

  const reachedCount = Math.min(activeItems.length, maxReachedIndex + 1);
  const navigatorItems = activeItems.slice(0, reachedCount).map((item) => ({
    key: item.question.id,
    answered: Boolean(answers[item.question.id]),
    flagged: Boolean(flagged[item.question.id]),
  }));

  return (
    <AssessmentDeliveryLayout>
      <div className="w-full space-y-4 pb-20">
        <AssessmentRunnerHeaderCard
          currentIndex={currentIndex}
          totalQuestions={activeItems.length}
        />

        <AssessmentQuestionCard
          question={activeQ}
          radioName={`practice_${activeQ.id}`}
          selectedOption={selectedLabel}
          eliminatedOptions={eliminatedList}
          isRevealed={isRevealed}
          showHintToggle={true}
          hintRevealed={Boolean(revealedHints[activeQ.id])}
          onToggleHint={() =>
            setRevealedHints((prev) => ({
              ...prev,
              [activeQ.id]: !prev[activeQ.id],
            }))
          }
          onSelectOption={(label) => {
            if (isRevealed) return;
            setAnswers((prev) => ({ ...prev, [activeQ.id]: label }));
          }}
          onToggleEliminate={(label) => toggleEliminate(activeQ.id, label)}
          canGoPrevious={currentIndex > 0}
          onPrevious={() => navigateTo(currentIndex - 1)}
          showCheckAnswer={showCheckAnswer}
          checkAnswerDisabled={!hasSelectedCurrent}
          onCheckAnswer={() => setChecked((prev) => ({ ...prev, [activeQ.id]: true }))}
          nextLabel={isLastQuestion ? 'Finish & View Score Report' : 'Next'}
          nextDisabled={false}
          onNext={() => {
            if (isLastQuestion) {
              setSubmitted(true);
            } else {
              navigateTo(currentIndex + 1);
            }
          }}
        />

        <AssessmentBottomDock
          currentIndex={currentIndex}
          totalQuestions={activeItems.length}
          navigatorItems={navigatorItems}
          showNavigator={showNavigator}
          onToggleNavigator={() => setShowNavigator((prev) => !prev)}
          onJumpToIndex={navigateTo}
          leftActionLabel={isEducatorPreview ? 'Exit Preview' : 'Exit Practice'}
          leftActionIcon="exit"
          onLeftAction={onExit}
          currentFlagged={Boolean(flagged[activeQ.id])}
          onToggleFlag={() =>
            setFlagged((prev) => ({
              ...prev,
              [activeQ.id]: !prev[activeQ.id],
            }))
          }
        />
      </div>
    </AssessmentDeliveryLayout>
  );
}

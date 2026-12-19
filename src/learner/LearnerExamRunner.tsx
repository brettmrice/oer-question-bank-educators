import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Flag,
  GraduationCap,
  Lightbulb,
  Strikethrough,
  XCircle,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Card } from '@/components/ui/primitives';
import type { LearnerAttemptItemRecord, LearnerAttemptRecord } from '@/lib/db';
import type { QuestionBenchmark } from '@/lib/learnerApi';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface LearnerExamRunnerProps {
  attemptId: string;
  title: string;
  mode: 'tutor' | 'exam';
  sourceType: LearnerAttemptRecord['sourceType'];
  sourceId?: string | null;
  assignmentId?: string | null;
  courseId?: string | null;
  courseTitle?: string | null;
  feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only';
  dueAt?: string | null;
  timeLimitSeconds: number | null;
  questions: QuestionRecord[];
  bookmarkedIds: Set<string>;
  questionBenchmarks?: Record<string, QuestionBenchmark>;
  onToggleBookmark: (q: QuestionRecord) => void;
  onSaveProgress: (attempt: LearnerAttemptRecord) => Promise<void> | void;
  onComplete: (attempt: LearnerAttemptRecord) => Promise<void> | void;
  onExit: () => void;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function LearnerExamRunner({
  attemptId,
  title,
  mode,
  sourceType,
  sourceId = null,
  assignmentId = null,
  courseId = null,
  courseTitle = null,
  feedbackPolicy = 'immediate',
  dueAt = null,
  timeLimitSeconds,
  questions,
  bookmarkedIds,
  questionBenchmarks = {},
  onToggleBookmark,
  onSaveProgress,
  onComplete,
  onExit,
}: LearnerExamRunnerProps): React.ReactElement {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [eliminated, setEliminated] = useState<Record<string, string[]>>({});
  const [showHint, setShowHint] = useState<Record<string, boolean>>({});
  const [timeSpentMs, setTimeSpentMs] = useState<Record<string, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitted, setSubmitted] = useState(false);

  const startedAtRef = useRef<string>(new Date().toISOString());
  const questionStartMsRef = useRef<number>(Date.now());
  const activeQuestion = questions[currentIndex];

  // Track elapsed timer
  useEffect(() => {
    if (submitted) return;
    const handle = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(handle);
  }, [submitted]);

  const remainingSeconds = timeLimitSeconds !== null ? Math.max(0, timeLimitSeconds - elapsedSeconds) : null;

  const commitQuestionTime = () => {
    if (!activeQuestion) return timeSpentMs;
    const delta = Math.max(0, Date.now() - questionStartMsRef.current);
    questionStartMsRef.current = Date.now();
    const updated = {
      ...timeSpentMs,
      [activeQuestion.id]: (timeSpentMs[activeQuestion.id] ?? 0) + delta,
    };
    setTimeSpentMs(updated);
    return updated;
  };

  const buildAttemptRecord = (
    status: 'in_progress' | 'completed',
    timeMap: Record<string, number>,
  ): LearnerAttemptRecord => {
    const items: LearnerAttemptItemRecord[] = questions.map((q, idx) => {
      const selectedOption = answers[q.id] ?? null;
      const correctOpt = q.options.find((o) => o.weight === 100)?.label ?? '';
      const isCorrect = selectedOption !== null ? selectedOption === correctOpt : null;
      return {
        index: idx,
        questionId: q.id,
        disciplineCode: q.disciplineCode,
        topicCode: q.topicCode,
        guidelineCode: q.guidelines?.[0],
        bloomLevel: q.bloomLevel,
        difficulty: q.difficulty,
        selectedOption,
        correctOption: correctOpt,
        isCorrect,
        flagged: Boolean(flagged[q.id]),
        eliminatedOptions: eliminated[q.id] ?? [],
        timeSpentMs: timeMap[q.id] ?? 0,
        answeredAt: selectedOption ? new Date().toISOString() : undefined,
      };
    });
    const correctCount = items.filter((i) => i.isCorrect === true).length;
    const totalQuestions = questions.length;
    const scorePct =
      totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 100).toFixed(1)) : 0;

    return {
      id: attemptId,
      kind: 'fixed',
      sourceType,
      sourceId,
      assignmentId,
      courseId,
      courseTitle,
      feedbackPolicy,
      dueAt,
      title,
      mode,
      status,
      totalQuestions,
      correctCount,
      scorePct,
      timeLimitSeconds,
      remainingSeconds,
      elapsedSeconds,
      currentIndex,
      items,
      startedAt: startedAtRef.current,
      completedAt: status === 'completed' ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
  };

  const handleSubmit = async () => {
    if (submitted) return;
    const finalTimes = commitQuestionTime();
    setSubmitted(true);
    const record = buildAttemptRecord('completed', finalTimes);
    await onComplete(record);
  };

  // Auto-submit on timer expiration
  useEffect(() => {
    if (!submitted && remainingSeconds === 0 && timeLimitSeconds !== null) {
      void handleSubmit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, submitted, timeLimitSeconds]);

  const navigateTo = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    const nextTimes = commitQuestionTime();
    setCurrentIndex(nextIdx);
    if (!submitted) {
      void onSaveProgress(buildAttemptRecord('in_progress', nextTimes));
    }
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

  const canRevealFeedback = useMemo(() => {
    if (feedbackPolicy === 'score_only') return false;
    if (feedbackPolicy === 'after_due_date' && dueAt) {
      return Date.now() >= Date.parse(dueAt);
    }
    return true;
  }, [feedbackPolicy, dueAt]);

  const answeredCount = questions.filter((q) => Boolean(answers[q.id])).length;

  if (submitted) {
    const correctCount = questions.filter((q) => {
      const correctOpt = q.options.find((o) => o.weight === 100)?.label;
      return answers[q.id] && answers[q.id] === correctOpt;
    }).length;
    const pct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Card className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Badge variant="outline" className="mb-2">
                {assignmentId ? `Submitted to ${courseTitle ?? 'Course'}` : 'Completed'}
              </Badge>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">{title}</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Elapsed time: {formatTimer(elapsedSeconds)} • {correctCount} / {questions.length} correct
              </p>
            </div>
            <div className="text-right">
              <div className="text-4xl font-extrabold text-indigo-600 dark:text-indigo-400">{pct}%</div>
              <div className="text-xs text-[var(--text-secondary)]">Final Score</div>
            </div>
          </div>
          {!canRevealFeedback && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
              {feedbackPolicy === 'score_only'
                ? 'Your educator configured this assignment as score-only. Detailed answer keys and rationales are hidden.'
                : `Detailed answer keys and rationales will unlock after the due date (${dueAt ? new Date(dueAt).toLocaleString() : 'TBD'}).`}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={onExit}>Return to Hub</Button>
          </div>
        </Card>

        {canRevealFeedback && (
          <div className="space-y-4">
            {questions.map((q, idx) => {
              const selected = answers[q.id];
              const correctOpt = q.options.find((o) => o.weight === 100);
              const isRight = selected && correctOpt && selected === correctOpt.label;
              const bench = questionBenchmarks[q.id];
              return (
                <Card key={q.id} className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">Q{idx + 1}</span>
                      <span>{formatDisciplineName(q.disciplineCode)}</span>
                      {isRight ? (
                        <Badge className="gap-1 bg-emerald-600 text-white">
                          <CheckCircle2 className="h-3 w-3" /> Correct
                        </Badge>
                      ) : (
                        <Badge className="gap-1 bg-rose-600 text-white">
                          <XCircle className="h-3 w-3" /> Missed
                        </Badge>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(q)}
                      className={cn(
                        'rounded-md p-1.5 text-xs',
                        bookmarkedIds.has(q.id)
                          ? 'text-amber-500'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <Bookmark className="h-4 w-4" fill={bookmarkedIds.has(q.id) ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    <FormattedText text={q.questionText} />
                  </div>
                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const isCorrectOpt = opt.weight === 100;
                      const isSelected = selected === opt.label;
                      const peerPct =
                        bench && !bench.insufficientSample ? bench.optionPcts?.[opt.label] : undefined;
                      return (
                        <div
                          key={opt.label}
                          className={cn(
                            'rounded-lg border p-3 text-xs',
                            isCorrectOpt
                              ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                              : isSelected
                                ? 'border-rose-400 bg-rose-50/70 dark:border-rose-700 dark:bg-rose-950/30'
                                : 'border-[var(--border-color)]',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-bold">{opt.label}.</span>{' '}
                              <FormattedText text={opt.text} />
                            </div>
                            {peerPct !== undefined && (
                              <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                                {peerPct}% peers
                              </span>
                            )}
                          </div>
                          {opt.feedback && (isCorrectOpt || isSelected) && (
                            <div className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                              <FormattedText text={opt.feedback} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (!activeQuestion) return <Card className="p-6">No questions in this assessment.</Card>;

  const selectedLabel = answers[activeQuestion.id];
  const isTutorChecked = mode === 'tutor' && Boolean(checked[activeQuestion.id]);
  const eliminatedList = eliminated[activeQuestion.id] ?? [];
  const bench = questionBenchmarks[activeQuestion.id];

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {assignmentId && (
        <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
          <GraduationCap className="h-4 w-4 shrink-0" />
          <span>
            Assigned by <strong>{courseTitle ?? 'your educator'}</strong> — this attempt will be automatically shared with the course when submitted.
          </span>
        </div>
      )}

      {/* Top runner bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onExit} className="gap-1">
            <ArrowLeft className="h-4 w-4" />
            Exit
          </Button>
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
            <div className="text-xs text-[var(--text-secondary)]">
              Question {currentIndex + 1} of {questions.length} • {answeredCount} answered
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline">{mode === 'tutor' ? 'Tutor Mode' : 'Exam Sim'}</Badge>
          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-primary)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--text-primary)]">
            <Clock className="h-3.5 w-3.5" />
            {remainingSeconds !== null ? formatTimer(remainingSeconds) : formatTimer(elapsedSeconds)}
          </span>
          <Button size="sm" onClick={handleSubmit}>
            Submit
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-4">
        {/* Main Question Card */}
        <Card className="space-y-5 p-6 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="accent">{formatDisciplineName(activeQuestion.disciplineCode)}</Badge>
              <Badge variant="outline">{activeQuestion.bloomLevel}</Badge>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setFlagged((p) => ({ ...p, [activeQuestion.id]: !p[activeQuestion.id] }))
                }
                className={cn(flagged[activeQuestion.id] && 'text-amber-600')}
              >
                <Flag className="h-4 w-4" fill={flagged[activeQuestion.id] ? 'currentColor' : 'none'} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onToggleBookmark(activeQuestion)}
                className={cn(bookmarkedIds.has(activeQuestion.id) && 'text-amber-500')}
              >
                <Bookmark
                  className="h-4 w-4"
                  fill={bookmarkedIds.has(activeQuestion.id) ? 'currentColor' : 'none'}
                />
              </Button>
            </div>
          </div>

          <div className="text-base leading-relaxed font-medium text-[var(--text-primary)]">
            <FormattedText text={activeQuestion.questionText} />
          </div>

          <div className="space-y-2.5">
            {activeQuestion.options.map((opt) => {
              const isSelected = selectedLabel === opt.label;
              const isElim = eliminatedList.includes(opt.label);
              const isCorrectOpt = opt.weight === 100;
              const peerPct =
                isTutorChecked && bench && !bench.insufficientSample
                  ? bench.optionPcts?.[opt.label]
                  : undefined;

              return (
                <div
                  key={opt.label}
                  className={cn(
                    'rounded-xl border p-3.5 transition-colors',
                    isTutorChecked && isCorrectOpt
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : isTutorChecked && isSelected && !isCorrectOpt
                        ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/30'
                        : isSelected
                          ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border-[var(--border-color)] hover:border-indigo-300',
                    isElim && !isSelected && 'opacity-50',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAnswers((prev) => ({ ...prev, [activeQuestion.id]: opt.label }));
                      }}
                      className="flex flex-1 items-start gap-2.5 text-left text-sm"
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold',
                          isSelected
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                        )}
                      >
                        {opt.label}
                      </span>
                      <span className={cn('text-[var(--text-primary)]', isElim && 'line-through')}>
                        <FormattedText text={opt.text} />
                      </span>
                    </button>
                    {peerPct !== undefined && (
                      <span className="shrink-0 font-mono text-xs text-[var(--text-secondary)]">
                        {peerPct}%
                      </span>
                    )}
                    <button
                      type="button"
                      title="Strike through option"
                      onClick={() => toggleEliminate(activeQuestion.id, opt.label)}
                      className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] hover:text-[var(--text-primary)]"
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {isTutorChecked && canRevealFeedback && opt.feedback && (isCorrectOpt || isSelected) && (
                    <div className="mt-2 pl-8 text-xs text-[var(--text-secondary)]">
                      <FormattedText text={opt.feedback} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {mode === 'tutor' && activeQuestion.hint && (
            <div className="space-y-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowHint((p) => ({ ...p, [activeQuestion.id]: !p[activeQuestion.id] }))}
                className="gap-1.5"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {showHint[activeQuestion.id] ? 'Hide Hint' : 'Show Hint'}
              </Button>
              {showHint[activeQuestion.id] && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <FormattedText text={activeQuestion.hint} />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={currentIndex === 0}
              onClick={() => navigateTo(currentIndex - 1)}
              className="gap-1"
            >
              <ArrowLeft className="h-4 w-4" />
              Previous
            </Button>

            <div className="flex items-center gap-2">
              {mode === 'tutor' && !isTutorChecked && selectedLabel && canRevealFeedback && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setChecked((p) => ({ ...p, [activeQuestion.id]: true }))}
                >
                  Check Answer
                </Button>
              )}
              {currentIndex < questions.length - 1 ? (
                <Button size="sm" onClick={() => navigateTo(currentIndex + 1)} className="gap-1">
                  Next
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button size="sm" onClick={handleSubmit}>
                  Finish &amp; Submit
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Question Navigator Grid */}
        <Card className="h-fit space-y-3 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Navigator
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {questions.map((q, idx) => {
              const isCurr = idx === currentIndex;
              const isAns = Boolean(answers[q.id]);
              const isFlag = Boolean(flagged[q.id]);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => navigateTo(idx)}
                  className={cn(
                    'relative h-8 rounded-lg border text-xs font-semibold transition-colors',
                    isCurr
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : isAns
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {idx + 1}
                  {isFlag && (
                    <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                  )}
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, CheckCircle2, Clock, XCircle } from 'lucide-react';
import {
  AssessmentBottomDock,
  AssessmentDeliveryLayout,
  AssessmentPreSubmitReview,
  AssessmentQuestionCard,
  AssessmentRunnerHeaderCard,
  formatDeliveryClock,
} from '@/components/AssessmentDeliveryShell';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { selectNextEndlessPoolQuestion } from '@/lib/adaptiveEngine';
import { trackGaEvent } from '@/lib/googleAnalytics';
import { recordQuestionResponse } from '@/lib/questionResponseCounter';
import { trackTelemetryEvent } from '@/lib/telemetry';
import type { LearnerAttemptItemRecord, LearnerAttemptRecord } from '@/lib/db';
import type { QuestionBenchmark } from '@/lib/learnerApi';
import { canRevealAttemptFeedback } from '@/lib/learnerAttemptStore';
import { shuffleItems } from '@/lib/learnerBuilderEngine';
import { formatAvgSeconds } from '@/lib/psychometrics';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface LearnerExamExitInfo {
  completed: boolean;
  savedToHistory: boolean;
  attemptRecord: LearnerAttemptRecord | null;
}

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
  endless?: boolean;
  resumeAttempt?: LearnerAttemptRecord;
  reviewMode?: boolean;
  bookmarkedIds: Set<string>;
  questionBenchmarks?: Record<string, QuestionBenchmark>;
  onToggleBookmark: (q: QuestionRecord) => void;
  onSaveProgress: (attempt: LearnerAttemptRecord) => Promise<void> | void;
  onComplete: (attempt: LearnerAttemptRecord) => Promise<LearnerAttemptRecord | void> | LearnerAttemptRecord | void;
  onExit: (info?: LearnerExamExitInfo) => void;
}

function normalizeOptionLabels(raw: string): string {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    ),
  )
    .sort()
    .join(',');
}

function getNormalizedCorrectOptionKey(q: QuestionRecord): string {
  return Array.from(
    new Set(
      q.options
        .filter((o) => o.weight > 0)
        .map((o) => o.label.trim().toUpperCase())
        .filter(Boolean),
    ),
  )
    .sort()
    .join(',');
}

function TimerBadge({
  seconds,
  suffix,
}: {
  seconds: number;
  suffix?: string;
}): React.ReactElement {
  const timerWarnClass =
    seconds <= 300
      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
      : seconds <= 900
        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
        : '';
  return (
    <Badge variant="outline" className={cn('font-mono text-xs', timerWarnClass)}>
      <Clock className="h-3.5 w-3.5" />
      {formatDeliveryClock(seconds)}
      {suffix ?? ''}
    </Badge>
  );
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
  endless = false,
  resumeAttempt,
  reviewMode = false,
  bookmarkedIds,
  questionBenchmarks = {},
  onToggleBookmark,
  onSaveProgress,
  onComplete,
  onExit,
}: LearnerExamRunnerProps): React.ReactElement {
  const [deliveredQuestions, setDeliveredQuestions] = useState<QuestionRecord[]>(() =>
    endless ? (questions.length > 0 ? [questions[0]] : []) : questions,
  );
  const currentCyclePoolRef = useRef<QuestionRecord[]>(questions);
  const poolCursorRef = useRef<number>(1);
  const usedInCycleRef = useRef<Set<string>>(
    new Set(endless && questions.length > 0 ? [questions[0].id] : []),
  );
  const activeQuestionsList = endless ? deliveredQuestions : questions;
  const itemKey = (idx: number, q: QuestionRecord) => (endless ? String(idx) : q.id);

  const initialIndex = useMemo(() => {
    if (reviewMode) return 0;
    if (!resumeAttempt) return 0;
    const maxIdx = Math.max(0, activeQuestionsList.length - 1);
    return Math.min(maxIdx, Math.max(0, resumeAttempt.currentIndex ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [maxReachedIndex, setMaxReachedIndex] = useState(() => {
    if (reviewMode) return Math.max(0, activeQuestionsList.length - 1);
    if (!resumeAttempt) return 0;
    let maxIdx = initialIndex;
    resumeAttempt.items.forEach((item, idx) => {
      if (item.selectedOption !== null || item.flagged) {
        maxIdx = Math.max(maxIdx, idx);
      }
    });
    return Math.min(Math.max(0, activeQuestionsList.length - 1), maxIdx);
  });
  const [stage, setStage] = useState<'running' | 'review'>('running');
  const [showTimer, setShowTimer] = useState(true);
  const [showNavigator, setShowNavigator] = useState(false);

  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (resumeAttempt) {
      resumeAttempt.items.forEach((item, idx) => {
        if (item.selectedOption !== null) {
          const key = endless ? String(idx) : item.questionId;
          map[key] = item.selectedOption;
        }
      });
    }
    return map;
  });
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    if (resumeAttempt && mode === 'tutor') {
      resumeAttempt.items.forEach((item, idx) => {
        if (item.selectedOption !== null) {
          const key = endless ? String(idx) : item.questionId;
          map[key] = true;
        }
      });
    }
    return map;
  });
  const [flagged, setFlagged] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    if (resumeAttempt) {
      resumeAttempt.items.forEach((item, idx) => {
        if (item.flagged) {
          const key = endless ? String(idx) : item.questionId;
          map[key] = true;
        }
      });
    }
    return map;
  });
  const [eliminated, setEliminated] = useState<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    if (resumeAttempt) {
      resumeAttempt.items.forEach((item, idx) => {
        if (item.eliminatedOptions && item.eliminatedOptions.length > 0) {
          const key = endless ? String(idx) : item.questionId;
          map[key] = item.eliminatedOptions;
        }
      });
    }
    return map;
  });
  const [showHint, setShowHint] = useState<Record<string, boolean>>({});
  const [timeSpentMs, setTimeSpentMs] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    if (resumeAttempt) {
      resumeAttempt.items.forEach((item, idx) => {
        if (item.timeSpentMs > 0) {
          const key = endless ? String(idx) : item.questionId;
          map[key] = item.timeSpentMs;
        }
      });
    }
    return map;
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(() => resumeAttempt?.elapsedSeconds ?? 0);
  const [submitted, setSubmitted] = useState(false);
  const [gradedResult, setGradedResult] = useState<{
    correctCount: number;
    totalQuestions: number;
    scorePct: number | null;
  } | null>(null);

  const startedAtRef = useRef<string>(resumeAttempt?.startedAt || new Date().toISOString());
  const answeredAtMapRef = useRef<
    Record<string, { selectedOption: string; answeredAt: string }>
  >(
    (() => {
      const map: Record<string, { selectedOption: string; answeredAt: string }> = {};
      if (resumeAttempt) {
        resumeAttempt.items.forEach((item, idx) => {
          if (item.selectedOption !== null) {
            const key = endless ? String(idx) : item.questionId;
            map[key] = {
              selectedOption: item.selectedOption,
              answeredAt: item.answeredAt ?? resumeAttempt.updatedAt ?? resumeAttempt.startedAt,
            };
          }
        });
      }
      return map;
    })(),
  );
  const questionStartMsRef = useRef<number>(Date.now());
  const gaStartedAttemptRef = useRef<string | null>(null);
  useEffect(() => {
    if (reviewMode || gaStartedAttemptRef.current === attemptId) return;
    gaStartedAttemptRef.current = attemptId;
    trackGaEvent('practice_exam_start', {
      exam_type: mode,
      question_count: activeQuestionsList.length,
    });
  }, [attemptId, mode, reviewMode, activeQuestionsList.length]);
  const activeQuestion = activeQuestionsList[currentIndex];
  const activeKey = activeQuestion ? itemKey(currentIndex, activeQuestion) : '';

  const startNextEndlessCycle = (lastDeliveredId: string | undefined) => {
    const nextCycle = shuffleItems([...questions], Math.random);
    if (nextCycle.length > 1 && lastDeliveredId && nextCycle[0].id === lastDeliveredId) {
      const tmp = nextCycle[0];
      nextCycle[0] = nextCycle[1];
      nextCycle[1] = tmp;
    }
    currentCyclePoolRef.current = nextCycle;
    poolCursorRef.current = 0;
    usedInCycleRef.current = new Set();
  };

  const getNextEndlessQuestion = (
    lastQuestion: QuestionRecord | undefined,
    preferSameOrEasier: boolean,
  ): QuestionRecord | null => {
    if (questions.length === 0) return null;
    const lastDeliveredId = lastQuestion?.id;

    if (preferSameOrEasier && lastQuestion) {
      let remaining = currentCyclePoolRef.current.filter(
        (q) => !usedInCycleRef.current.has(q.id),
      );
      if (remaining.length === 0) {
        startNextEndlessCycle(lastDeliveredId);
        remaining = currentCyclePoolRef.current;
      }
      const picked = selectNextEndlessPoolQuestion(
        remaining,
        lastQuestion.difficulty,
        lastDeliveredId,
        Math.random,
      );
      if (picked) {
        usedInCycleRef.current.add(picked.id);
        return picked;
      }
    }

    // Standard cycle order, skipping any already-used ID in this cycle
    while (poolCursorRef.current < currentCyclePoolRef.current.length) {
      const candidate = currentCyclePoolRef.current[poolCursorRef.current];
      poolCursorRef.current += 1;
      if (candidate && !usedInCycleRef.current.has(candidate.id)) {
        usedInCycleRef.current.add(candidate.id);
        return candidate;
      }
    }

    startNextEndlessCycle(lastDeliveredId);
    const nextQ = currentCyclePoolRef.current[poolCursorRef.current];
    poolCursorRef.current += 1;
    if (nextQ) {
      usedInCycleRef.current.add(nextQ.id);
    }
    return nextQ ?? null;
  };

  // Track elapsed timer
  useEffect(() => {
    if (submitted || reviewMode) return;
    const handle = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(handle);
  }, [submitted, reviewMode]);

  const remainingSeconds =
    !reviewMode && timeLimitSeconds !== null ? Math.max(0, timeLimitSeconds - elapsedSeconds) : null;

  const commitQuestionTime = () => {
    if (!activeQuestion) return timeSpentMs;
    const delta = Math.max(0, Date.now() - questionStartMsRef.current);
    questionStartMsRef.current = Date.now();
    const updated = {
      ...timeSpentMs,
      [activeKey]: (timeSpentMs[activeKey] ?? 0) + delta,
    };
    setTimeSpentMs(updated);
    return updated;
  };

  const buildAttemptRecord = (
    status: 'in_progress' | 'completed',
    timeMap: Record<string, number>,
  ): LearnerAttemptRecord => {
    const rawItems: LearnerAttemptItemRecord[] = activeQuestionsList.map((q, idx) => {
      const k = itemKey(idx, q);
      const selectedOption = answers[k] ?? null;
      const hasLocalAnswerKey = q.options.some((o) => o.weight > 0);
      const correctOpt = hasLocalAnswerKey ? getNormalizedCorrectOptionKey(q) : '';
      const normSelected =
        selectedOption !== null ? normalizeOptionLabels(selectedOption) : null;
      const isCorrect =
        hasLocalAnswerKey && normSelected !== null && correctOpt !== ''
          ? normSelected === correctOpt
          : null;
      let answeredAt: string | undefined;
      if (selectedOption) {
        const cached = answeredAtMapRef.current[k];
        if (cached && cached.selectedOption === selectedOption) {
          answeredAt = cached.answeredAt;
        } else {
          answeredAt = new Date().toISOString();
          answeredAtMapRef.current[k] = { selectedOption, answeredAt };
        }
      } else {
        delete answeredAtMapRef.current[k];
      }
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
        flagged: Boolean(flagged[k]),
        eliminatedOptions: eliminated[k] ?? [],
        timeSpentMs: timeMap[k] ?? 0,
        answeredAt,
      };
    });
    const items =
      endless && status === 'completed'
        ? rawItems
            .filter((item) => item.selectedOption !== null)
            .map((item, idx) => ({ ...item, index: idx }))
        : rawItems;
    const anyLocalKey = activeQuestionsList.some((q) => q.options.some((o) => o.weight > 0));
    const correctCount = items.filter((i) => i.isCorrect === true).length;
    const totalQuestions = items.length;
    const scorePct =
      status === 'completed' && totalQuestions > 0 && anyLocalKey
        ? Number(((correctCount / totalQuestions) * 100).toFixed(1))
        : null;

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
    if (submitted || reviewMode) return;
    const finalTimes = commitQuestionTime();
    setSubmitted(true);
    setStage('running');
    const record = buildAttemptRecord('completed', finalTimes);
    trackGaEvent('practice_exam_complete', {
      exam_type: mode,
      question_count: record.totalQuestions,
      score_pct: record.scorePct ?? undefined,
    });
    trackTelemetryEvent('item', 'exam_submit', {
      mode,
      sourceType,
      totalQuestions: record.totalQuestions,
      answeredCount: Object.values(answers).filter(Boolean).length,
      flaggedCount: Object.values(flagged).filter(Boolean).length,
      elapsedSeconds: record.elapsedSeconds,
    });
    const saved = await onComplete(record);
    if (saved && typeof saved === 'object') {
      setGradedResult({
        correctCount: saved.correctCount,
        totalQuestions: saved.totalQuestions,
        scorePct: saved.scorePct,
      });
    }
  };

  // Auto-submit on timer expiration
  useEffect(() => {
    if (!reviewMode && !submitted && remainingSeconds === 0 && timeLimitSeconds !== null) {
      void handleSubmit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, submitted, timeLimitSeconds, reviewMode]);

  const navigateTo = (nextIdx: number, preferSameOrEasier = false) => {
    if (nextIdx < 0) return;
    if (activeQuestion && !reviewMode) {
      const dwellMs = Math.max(0, Date.now() - questionStartMsRef.current);
      trackTelemetryEvent('item', 'item_dwell', {
        questionId: activeQuestion.id,
        disciplineCode: activeQuestion.disciplineCode,
        topicCode: activeQuestion.topicCode,
        dwellMs,
        direction: nextIdx > currentIndex ? 'forward' : 'backward',
        answered: Boolean(answers[activeKey]),
        flagged: Boolean(flagged[activeKey]),
      });
    }
    if (reviewMode) {
      if (nextIdx >= activeQuestionsList.length) return;
      setCurrentIndex(nextIdx);
      setStage('running');
      return;
    }
    if (endless && nextIdx >= deliveredQuestions.length) {
      const lastDelivered = deliveredQuestions[deliveredQuestions.length - 1];
      const nextQ = getNextEndlessQuestion(lastDelivered, preferSameOrEasier);
      if (!nextQ) return;
      const nextTimes = commitQuestionTime();
      setDeliveredQuestions((prev) => [...prev, nextQ]);
      setCurrentIndex(nextIdx);
      setMaxReachedIndex((prev) => Math.max(prev, nextIdx));
      setShowNavigator(false);
      setStage('running');
      if (!submitted) {
        void onSaveProgress(buildAttemptRecord('in_progress', nextTimes));
      }
      return;
    }
    if (nextIdx >= activeQuestionsList.length) return;
    const nextTimes = commitQuestionTime();
    setCurrentIndex(nextIdx);
    setMaxReachedIndex((prev) => Math.max(prev, nextIdx));
    setShowNavigator(false);
    setStage('running');
    if (!submitted) {
      void onSaveProgress(buildAttemptRecord('in_progress', nextTimes));
    }
  };

  const toggleEliminate = (key: string, label: string) => {
    setEliminated((prev) => {
      const list = prev[key] ?? [];
      return {
        ...prev,
        [key]: list.includes(label) ? list.filter((x) => x !== label) : [...list, label],
      };
    });
  };

  const canRevealFeedback = useMemo(
    () => canRevealAttemptFeedback(feedbackPolicy, dueAt),
    [feedbackPolicy, dueAt],
  );

  const answeredCount = activeQuestionsList.filter((q, idx) =>
    Boolean(answers[itemKey(idx, q)]),
  ).length;

  const handleExit = async () => {
    if (submitted) {
      onExit({ completed: true, savedToHistory: true, attemptRecord: null });
      return;
    }
    const nextTimes = commitQuestionTime();
    const record = buildAttemptRecord('in_progress', nextTimes);
    const savedToHistory = answeredCount > 0 || Boolean(resumeAttempt);
    if (savedToHistory) {
      await onSaveProgress(record);
    }
    onExit({
      completed: false,
      savedToHistory,
      attemptRecord: record,
    });
  };

  if (submitted) {
    const summaryEntries = activeQuestionsList
      .map((q, idx) => ({ q, idx, key: itemKey(idx, q) }))
      .filter(({ key }) => !endless || Boolean(answers[key]));
    const localCorrectCount = summaryEntries.filter(({ q, key }) => {
      const selected = answers[key];
      if (!selected) return false;
      const correctOpt = getNormalizedCorrectOptionKey(q);
      return correctOpt !== '' && normalizeOptionLabels(selected) === correctOpt;
    }).length;
    const correctCount = gradedResult?.correctCount ?? localCorrectCount;
    const displayTotal = gradedResult?.totalQuestions ?? summaryEntries.length;
    const pct =
      gradedResult && typeof gradedResult.scorePct === 'number'
        ? Math.round(gradedResult.scorePct)
        : displayTotal > 0
          ? Math.round((correctCount / displayTotal) * 100)
          : 0;

    return (
      <div className="mx-auto max-w-4xl space-y-6 py-6">
        <Card className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Badge variant="outline" className="mb-2">
                {assignmentId ? `Submitted to ${courseTitle ?? 'Course'}` : 'Completed'}
              </Badge>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">{title}</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Elapsed time: {formatDeliveryClock(elapsedSeconds)} • {correctCount} /{' '}
                {displayTotal} correct
              </p>
            </div>
            <div className="text-right">
              <div className="text-4xl font-extrabold text-indigo-600 dark:text-indigo-400">
                {pct}%
              </div>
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
            <Button
              onClick={() =>
                onExit({ completed: true, savedToHistory: true, attemptRecord: null })
              }
            >
              Return to Hub
            </Button>
          </div>
        </Card>

        {canRevealFeedback && (
          <div className="space-y-4">
            {summaryEntries.map(({ q, key }, displayIdx) => {
              const selected = answers[key];
              const correctOptKey = getNormalizedCorrectOptionKey(q);
              const normSelected = selected ? normalizeOptionLabels(selected) : '';
              const isRight = Boolean(normSelected && correctOptKey && normSelected === correctOptKey);
              const selectedSet = new Set(
                selected
                  ? selected
                      .split(',')
                      .map((s) => s.trim().toUpperCase())
                      .filter(Boolean)
                  : [],
              );
              const bench = questionBenchmarks[q.id];
              return (
                <Card key={key} className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Q{displayIdx + 1}
                      </span>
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
                      <Bookmark
                        className="h-4 w-4"
                        fill={bookmarkedIds.has(q.id) ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    <FormattedText text={q.questionText} />
                  </div>
                  {bench && !bench.insufficientSample && typeof bench.correctPct === 'number' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Global: {bench.correctPct}% correct
                      </span>
                      <span>(n={bench.attemptCount})</span>
                      {typeof bench.avgTimeMs === 'number' && bench.avgTimeMs > 0 && (
                        <span>• Peer avg: {formatAvgSeconds(bench.avgTimeMs)}</span>
                      )}
                      {(timeSpentMs[key] ?? 0) > 0 && (
                        <span>• Your time: {formatAvgSeconds(timeSpentMs[key])}</span>
                      )}
                    </div>
                  )}
                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const isCorrectOpt = opt.weight > 0;
                      const isSelected = selectedSet.has(opt.label.trim().toUpperCase());
                      const peerPct =
                        bench && !bench.insufficientSample
                          ? bench.optionPcts?.[opt.label]
                          : undefined;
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

  if (!activeQuestion) {
    return (
      <AssessmentDeliveryLayout>
        <Card className="p-6">No questions in this assessment.</Card>
      </AssessmentDeliveryLayout>
    );
  }

  const isExam = mode === 'exam';
  const allQuestionsAnswered =
    !endless &&
    activeQuestionsList.length > 0 &&
    activeQuestionsList.every((q, idx) => Boolean(answers[itemKey(idx, q)]));

  if (stage === 'review' && !endless) {
    const reviewItems = activeQuestionsList.map((q, idx) => {
      const k = itemKey(idx, q);
      return {
        key: k,
        answered: Boolean(answers[k]),
        flagged: Boolean(flagged[k]),
      };
    });
    return (
      <AssessmentDeliveryLayout>
        <AssessmentPreSubmitReview
          items={reviewItems}
          timerNode={
            remainingSeconds !== null ? (
              <TimerBadge seconds={remainingSeconds} suffix=" remaining" />
            ) : undefined
          }
          onJumpToIndex={(idx) => navigateTo(idx)}
          onReturn={() => navigateTo(Math.max(0, activeQuestionsList.length - 1))}
          onSubmit={() => void handleSubmit()}
        />
      </AssessmentDeliveryLayout>
    );
  }

  const selectedLabel = answers[activeKey] ?? null;
  const isTutorChecked = !isExam && Boolean(checked[activeKey]);
  const eliminatedList = eliminated[activeKey] ?? [];
  const bench = questionBenchmarks[activeQuestion.id];
  const optionPeerPcts =
    (isTutorChecked || (reviewMode && canRevealFeedback)) &&
    bench &&
    !bench.insufficientSample
      ? bench.optionPcts
      : undefined;
  const isLastQuestion = !endless && currentIndex + 1 >= activeQuestionsList.length;
  const hasSelectedCurrent = selectedLabel !== null;
  const showCheckAnswer =
    !reviewMode && !isExam && !isTutorChecked && hasSelectedCurrent && canRevealFeedback;
  const nextLabel: 'Next' | 'Review & Submit' | 'Finish & View Score Report' = reviewMode
    ? 'Next'
    : isLastQuestion
      ? isExam
        ? 'Review & Submit'
        : 'Finish & View Score Report'
      : 'Next';
  const nextDisabled = reviewMode ? isLastQuestion : isExam && !endless && !hasSelectedCurrent;

  const reachedCount = reviewMode
    ? activeQuestionsList.length
    : Math.min(activeQuestionsList.length, maxReachedIndex + 1);
  const navigatorItems = activeQuestionsList.slice(0, reachedCount).map((q, idx) => {
    const k = itemKey(idx, q);
    const savedItem = resumeAttempt?.items[idx];
    const correctOpt = getNormalizedCorrectOptionKey(q);
    const isCorrect =
      reviewMode && canRevealFeedback
        ? typeof savedItem?.isCorrect === 'boolean'
          ? savedItem.isCorrect
          : answers[k] && correctOpt
            ? normalizeOptionLabels(answers[k]) === correctOpt
            : false
        : undefined;
    return {
      key: k,
      answered: Boolean(answers[k]),
      flagged: Boolean(flagged[k]),
      isCorrect,
    };
  });

  const handleNextAction = () => {
    if (reviewMode) {
      if (!isLastQuestion) navigateTo(currentIndex + 1);
      return;
    }
    if (isExam && !endless && !hasSelectedCurrent) return;
    if (isLastQuestion) {
      if (isExam) {
        setStage('review');
      } else {
        void handleSubmit();
      }
      return;
    }
    const isSkippingEndless = endless && !hasSelectedCurrent;
    navigateTo(currentIndex + 1, isSkippingEndless);
  };

  const reviewScoreBadge =
    reviewMode && resumeAttempt ? (
      <Badge variant="outline" className="font-mono text-xs">
        {resumeAttempt.correctCount}/{resumeAttempt.totalQuestions} (
        {Math.round(resumeAttempt.scorePct ?? 0)}%)
      </Badge>
    ) : undefined;

  return (
    <AssessmentDeliveryLayout>
      <div
        data-testid="assessment-runner-content"
        className="w-full space-y-4 pb-20"
      >
        <AssessmentRunnerHeaderCard
          currentIndex={currentIndex}
          totalQuestions={activeQuestionsList.length}
          endless={endless}
          statusBadge={reviewScoreBadge}
          timerNode={
            !reviewMode && isExam && remainingSeconds !== null ? (
              <TimerBadge seconds={remainingSeconds} />
            ) : undefined
          }
          showTimer={showTimer}
          onToggleTimer={() => setShowTimer((prev) => !prev)}
          answeredCount={answeredCount}
          onFinishEndless={reviewMode ? undefined : () => void handleSubmit()}
        />

        {reviewMode && !canRevealFeedback && (
          <Card className="border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {feedbackPolicy === 'score_only'
              ? 'Your educator set this assignment to score-only feedback. Question-level answers are hidden.'
              : `Detailed answer keys will unlock after the due date (${dueAt ? new Date(dueAt).toLocaleString() : 'TBD'}).`}
          </Card>
        )}

        {optionPeerPcts && bench && !bench.insufficientSample && typeof bench.correctPct === 'number' && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-secondary)] tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              Global: {bench.correctPct}% correct
            </span>
            <span>(n={bench.attemptCount})</span>
            {typeof bench.avgTimeMs === 'number' && bench.avgTimeMs > 0 && (
              <span>• Peer avg: {formatAvgSeconds(bench.avgTimeMs)}</span>
            )}
            {(timeSpentMs[activeKey] ?? 0) > 0 && (
              <span>• Your time: {formatAvgSeconds(timeSpentMs[activeKey])}</span>
            )}
          </div>
        )}

        <AssessmentQuestionCard
          question={activeQuestion}
          radioName={`learner_${activeKey}`}
          selectedOption={selectedLabel}
          eliminatedOptions={eliminatedList}
          isRevealed={reviewMode ? true : isTutorChecked}
          canRevealFeedback={canRevealFeedback}
          optionPeerPcts={optionPeerPcts}
          showHintToggle={reviewMode ? canRevealFeedback : !isExam}
          hintRevealed={Boolean(showHint[activeKey])}
          onToggleHint={() => setShowHint((p) => ({ ...p, [activeKey]: !p[activeKey] }))}
          onSelectOption={(label) => {
            if (reviewMode || isTutorChecked) return;
            setAnswers((prev) => ({ ...prev, [activeKey]: label }));
            if (answeredAtMapRef.current[activeKey]?.selectedOption !== label) {
              answeredAtMapRef.current[activeKey] = {
                selectedOption: label,
                answeredAt: new Date().toISOString(),
              };
            }
            const correctOptKey = getNormalizedCorrectOptionKey(activeQuestion);
            const isCorrect = Boolean(
              correctOptKey && normalizeOptionLabels(label) === correctOptKey,
            );
            recordQuestionResponse(attemptId || 'learner-session', activeQuestion.id, isCorrect);
          }}
          onToggleEliminate={(label) => {
            if (reviewMode) return;
            toggleEliminate(activeKey, label);
          }}
          canGoPrevious={currentIndex > 0}
          onPrevious={() => navigateTo(currentIndex - 1)}
          showReviewScreenShortcut={!reviewMode && isExam && !endless && allQuestionsAnswered}
          onOpenReviewScreen={() => setStage('review')}
          showCheckAnswer={showCheckAnswer}
          checkAnswerDisabled={!hasSelectedCurrent}
          onCheckAnswer={() => {
            setChecked((p) => ({ ...p, [activeKey]: true }));
            if (activeQuestion) {
              trackTelemetryEvent('item', 'item_check_answer', {
                questionId: activeQuestion.id,
                disciplineCode: activeQuestion.disciplineCode,
                topicCode: activeQuestion.topicCode,
                mode,
              });
            }
          }}
          nextLabel={nextLabel}
          nextDisabled={nextDisabled}
          onNext={handleNextAction}
        />

        <AssessmentBottomDock
          currentIndex={currentIndex}
          totalQuestions={activeQuestionsList.length}
          endless={endless}
          navigatorItems={navigatorItems}
          showNavigator={showNavigator}
          onToggleNavigator={() => setShowNavigator((prev) => !prev)}
          onJumpToIndex={(idx) => navigateTo(idx)}
          showReviewShortcut={!reviewMode && isExam && !endless && allQuestionsAnswered}
          onOpenReview={() => {
            setShowNavigator(false);
            setStage('review');
          }}
          leftActionLabel={reviewMode ? 'Back to History' : 'Pause & Save'}
          leftActionIcon={reviewMode ? 'exit' : 'pause'}
          onLeftAction={() => (reviewMode ? onExit() : void handleExit())}
          currentFlagged={Boolean(flagged[activeKey])}
          onToggleFlag={() => {
            if (reviewMode) return;
            const nextFlag = !flagged[activeKey];
            setFlagged((p) => ({ ...p, [activeKey]: nextFlag }));
            if (activeQuestion) {
              trackTelemetryEvent('item', 'item_flag_toggle', {
                questionId: activeQuestion.id,
                disciplineCode: activeQuestion.disciplineCode,
                topicCode: activeQuestion.topicCode,
                flagged: nextFlag,
              });
            }
          }}
          hideFlagButton={reviewMode}
          hideProgressBar={reviewMode}
        />
      </div>
    </AssessmentDeliveryLayout>
  );
}

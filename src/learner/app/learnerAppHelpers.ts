import type { LearnerAttemptRecord } from '@/lib/db';
import { canRevealAttemptFeedback } from '@/lib/learnerAttemptStore';
import type { QuestionRecord } from '@/types/question';

export interface ActiveRunnerSession {
  attemptId: string;
  title: string;
  historyTitle?: string;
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
  fromCustomBuilder?: boolean;
}

export interface PreparingAssessmentState {
  action: 'preparing' | 'resuming' | 'reviewing';
  title: string;
  progress: number | null;
  error: string | null;
  retry: () => void;
}

export const FORBIDDEN_OVERRIDE_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

export function isValidQuestionOverrideRecord(value: unknown): value is QuestionRecord {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return typeof rec.questionText === 'string' && Array.isArray(rec.options);
}

export function redactQuestionsIfFeedbackLocked(
  questions: QuestionRecord[],
  feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only',
  dueAt?: string | null,
  nowMs = Date.now(),
): QuestionRecord[] {
  if (canRevealAttemptFeedback(feedbackPolicy, dueAt, nowMs)) {
    return questions;
  }
  return questions.map((q) => ({
    ...q,
    hint: '',
    difficultyRationale: '',
    options: q.options.map((opt) => ({ ...opt, weight: 0, feedback: '' })),
  }));
}

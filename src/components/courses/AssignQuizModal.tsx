import React, { useEffect, useState } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import { Button, Card, Input } from '@/components/ui/primitives';
import {
  createCourseAssignment,
  fetchEducatorCourses,
  isLearnerApiConfigured,
  type EducatorCourseSummary,
} from '@/lib/learnerApi';
import type { QuizStructure } from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

export interface AssignQuizModalProps {
  open: boolean;
  onClose: () => void;
  githubToken: string | null;
  quizTitle: string;
  quizDescription?: string;
  questionIds: string[];
  customPoints?: Record<string, number>;
  structure?: QuizStructure;
  questionOverrides?: Record<string, QuestionRecord>;
  onAssigned?: (message: string) => void;
}

export function AssignQuizModal({
  open,
  onClose,
  githubToken,
  quizTitle,
  quizDescription = '',
  questionIds,
  customPoints = {},
  structure,
  questionOverrides = {},
  onAssigned,
}: AssignQuizModalProps): React.ReactElement | null {
  const [courses, setCourses] = useState<EducatorCourseSummary[]>([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [title, setTitle] = useState(quizTitle);
  const [mode, setMode] = useState<'exam' | 'tutor'>('exam');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<string>('');
  const [maxAttempts, setMaxAttempts] = useState<string>('1');
  const [dueAt, setDueAt] = useState<string>('');
  const [feedbackPolicy, setFeedbackPolicy] = useState<'immediate' | 'after_due_date' | 'score_only'>('after_due_date');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(quizTitle);
    setError(null);
    if (!githubToken || !isLearnerApiConfigured()) return;
    setLoading(true);
    fetchEducatorCourses(githubToken)
      .then((res) => setCourses(res.courses.filter((c) => !c.archived)))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load courses.'))
      .finally(() => setLoading(false));
  }, [open, githubToken, quizTitle]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubToken || selectedCourseIds.length === 0) return;
    if (feedbackPolicy === 'after_due_date' && !dueAt) {
      setError('A due date is required when feedback policy is set to "After due date".');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const parsedTime = Number(timeLimitMinutes);
      const parsedMax = Number(maxAttempts);
      for (const courseId of selectedCourseIds) {
        await createCourseAssignment(githubToken, courseId, {
          title: title.trim() || quizTitle,
          description: quizDescription || undefined,
          mode,
          timeLimitSeconds: Number.isFinite(parsedTime) && parsedTime > 0 ? Math.round(parsedTime * 60) : null,
          maxAttempts: Number.isFinite(parsedMax) && parsedMax > 0 ? Math.round(parsedMax) : null,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          feedbackPolicy,
          payload: {
            questionIds,
            customPoints,
            structure,
            questionOverrides,
          },
        });
      }
      onAssigned?.(`Assigned "${title.trim() || quizTitle}" to ${selectedCourseIds.length} course(s).`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <Card className="w-full max-w-lg space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Assign Quiz to Linked Course(s)
          </h2>
          <button type="button" onClick={onClose}>
            <X className="h-4 w-4 text-[var(--text-secondary)]" />
          </button>
        </div>

        {!githubToken ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Sign in with GitHub using a verified <code>.edu</code> or allowlisted email to assign quizzes to courses.
          </p>
        ) : !isLearnerApiConfigured() ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Set <code>VITE_LEARNER_API_URL</code> to connect to the Cloudflare Worker + D1 backend.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-primary)]">Assignment Title</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-primary)]">Target Courses</label>
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading courses...
                </div>
              ) : courses.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  No active courses found. Create a course first under <strong>Courses &amp; Learners</strong>.
                </p>
              ) : (
                <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--border-color)] p-2">
                  {courses.map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedCourseIds.includes(c.id)}
                        onChange={() =>
                          setSelectedCourseIds((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                          )
                        }
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      <span className="font-medium text-[var(--text-primary)]">{c.title}</span>
                      <span className="text-[var(--text-secondary)]">({c.learnerCount} learners)</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-primary)]">Delivery Mode</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'exam' | 'tutor')}
                  className="h-9 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="exam">Exam Mode</option>
                  <option value="tutor">Tutor Mode</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-primary)]">Feedback Policy</label>
                <select
                  value={feedbackPolicy}
                  onChange={(e) =>
                    setFeedbackPolicy(e.target.value as 'immediate' | 'after_due_date' | 'score_only')
                  }
                  className="h-9 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="immediate">Immediate after submit</option>
                  <option value="after_due_date">After due date</option>
                  <option value="score_only">Score only (hide key)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-primary)]">Time Limit (min, optional)</label>
                <Input
                  type="number"
                  min={1}
                  value={timeLimitMinutes}
                  onChange={(e) => setTimeLimitMinutes(e.target.value)}
                  placeholder="Untimed"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-primary)]">Max Attempts</label>
                <Input
                  type="number"
                  min={1}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(e.target.value)}
                  placeholder="Unlimited"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-primary)]">Due Date (optional)</label>
              <Input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </div>

            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting || selectedCourseIds.length === 0 || questionIds.length === 0}
                className="gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Assigning...' : `Assign (${questionIds.length} Qs)`}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Send, X } from 'lucide-react';
import { EducatorVerificationNotice } from '@/components/courses/EducatorVerificationNotice';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { Button, Input } from '@/components/ui/primitives';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import { refreshGitHubSessionEmails, type GitHubSession } from '@/lib/githubAuth';
import {
  createCourseAssignment,
  fetchEducatorCourses,
  fetchLearnerProfile,
  isLearnerApiConfigured,
  LearnerApiError,
  type EducatorCourseSummary,
} from '@/lib/learnerApi';
import { fetchManifest } from '@/lib/manifest';
import { materializeQuizStructureForDelivery } from '@/lib/poolGroupSampler';
import {
  flattenStructureQuestionIds,
  formatQuizQuestionCount,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface AssignQuizModalProps {
  open: boolean;
  onClose: () => void;
  githubToken: string | null;
  githubSession?: GitHubSession | null;
  onSessionChange?: (session: GitHubSession | null) => void;
  manifest?: ManifestData | null;
  quizTitle: string;
  quizDescription?: string;
  questionIds: string[];
  customPoints?: Record<string, number>;
  structure?: QuizStructure;
  questions?: QuestionRecord[];
  questionOverrides?: Record<string, QuestionRecord>;
  onAssigned?: (message: string) => void;
  variant?: 'modal' | 'embedded';
  onOpenLocalOnlyModal?: () => void;
  githubAuthBusy?: boolean;
  unsyncedCount?: number;
  unsyncedTooltip?: string | null;
}

export function AssignQuizModal({
  open,
  onClose,
  githubToken,
  githubSession = null,
  onSessionChange,
  manifest = null,
  quizTitle,
  quizDescription = '',
  questionIds,
  customPoints = {},
  structure,
  questions = [],
  questionOverrides = {},
  onAssigned,
  variant = 'modal',
  onOpenLocalOnlyModal,
  githubAuthBusy = false,
  unsyncedCount = 0,
  unsyncedTooltip = null,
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
  const [educatorUnverified, setEducatorUnverified] = useState(false);
  const [serverVerifiedEmails, setServerVerifiedEmails] = useState<string[] | null>(null);

  const loadCourses = useCallback(() => {
    if (!githubToken || !isLearnerApiConfigured()) return;
    setLoading(true);
    setError(null);
    fetchEducatorCourses(githubToken)
      .then((res) => {
        setEducatorUnverified(false);
        setCourses(res.courses.filter((c) => !c.archived));
      })
      .catch(async (err) => {
        if (err instanceof LearnerApiError && err.status === 403) {
          setEducatorUnverified(true);
          setCourses([]);
          setError(null);
          try {
            const profile = await fetchLearnerProfile(githubToken);
            setServerVerifiedEmails(profile.verifiedEmails ?? null);
          } catch {
            // fall back to session emails
          }
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load courses.');
      })
      .finally(() => setLoading(false));
  }, [githubToken]);

  useEffect(() => {
    if (!open) return;
    setTitle(quizTitle);
    setError(null);
    loadCourses();
  }, [open, quizTitle, loadCourses]);

  const handleCheckEducatorVerification = useCallback(async (): Promise<{
    verified: boolean;
    message?: string;
  }> => {
    const activeToken = githubSession?.accessToken ?? githubToken;
    if (!activeToken) return { verified: false, message: 'Sign in with GitHub first.' };
    if (githubSession) {
      try {
        const refreshed = await refreshGitHubSessionEmails(githubSession);
        onSessionChange?.(refreshed);
        setServerVerifiedEmails(refreshed.verifiedEmails ?? null);
      } catch {
        // continue to Worker check
      }
    }
    if (isLearnerApiConfigured()) {
      const profile = await fetchLearnerProfile(activeToken, { refresh: true });
      setServerVerifiedEmails(profile.verifiedEmails ?? null);
      if (profile.isVerifiedEducator) {
        setEducatorUnverified(false);
        loadCourses();
        return { verified: true, message: 'Verified! You can now assign quizzes.' };
      }
    }
    return {
      verified: false,
      message:
        'No verified NAACLS-accredited program or .edu email was found yet. Make sure the email is verified in GitHub Settings, then try again.',
    };
  }, [githubSession, githubToken, onSessionChange, loadCourses]);

  useEffect(() => {
    if (!open || variant !== 'embedded') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, variant, onClose]);

  if (!open && variant !== 'embedded') return null;

  const isPoolBacked = hasPoolBackedGroups(structure);
  const countLabel = formatQuizQuestionCount({ questionIds, structure });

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
      let effectiveQuestions = questions;
      let effectiveStructure = structure;
      let effectiveQuestionIds = questionIds;

      if (isPoolBacked) {
        const activeManifest = manifest ?? (await fetchManifest());
        const mat = await materializeQuizStructureForDelivery(
          activeManifest,
          { questionIds, structure },
          questions,
          { mode: 'lms_pool', lmsPoolMultiplier: 3 },
        );
        effectiveQuestions = mat.questions;
        effectiveStructure = mat.structure;
        effectiveQuestionIds = flattenStructureQuestionIds(mat.structure);
      } else if (structure && hasQuizSectionsOrGroups(structure).hasGroups) {
        effectiveQuestionIds = Array.from(
          new Set([
            ...questionIds,
            ...flattenStructureQuestionIds(normalizeQuizStructure(questionIds, structure)),
          ]),
        );
      }

      const allNeededIds = Array.from(
        new Set([
          ...effectiveQuestionIds,
          ...(effectiveStructure ? flattenStructureQuestionIds(effectiveStructure) : []),
        ]),
      );
      const loadedById = new Map<string, QuestionRecord>();
      for (const q of [...effectiveQuestions, ...Object.values(questionOverrides)]) {
        if (q && q.id) loadedById.set(q.id, q);
      }
      const missingIds = allNeededIds.filter((id) => !loadedById.has(id));
      if (missingIds.length > 0) {
        const activeManifest = manifest ?? (await fetchManifest());
        const fetched = await fetchQuestionsByIds(activeManifest, missingIds);
        for (const q of fetched) loadedById.set(q.id, q);
      }

      const answerKey: Record<string, string> = {};
      for (const q of loadedById.values()) {
        const correctLabels = q.options
          .filter((o) => Number.isFinite(o.weight) && o.weight > 0)
          .map((o) => o.label.trim().toUpperCase())
          .filter((lbl) => /^[A-H]$/.test(lbl));
        if (correctLabels.length > 0) {
          answerKey[q.id] = Array.from(new Set(correctLabels)).sort().join(',');
        }
      }
      const missingKeys = allNeededIds.filter((id) => !answerKey[id]);
      if (missingKeys.length > 0) {
        throw new Error(
          `Cannot assign quiz: missing answer key for ${missingKeys.length} question(s). Wait for questions to finish loading and retry.`,
        );
      }
      const sanitizedStructure = effectiveStructure
        ? {
            items: effectiveStructure.items.map((node) => {
              if (node.type === 'group') {
                const { poolQuery: _dropPool, ...rest } = node;
                return rest;
              }
              if (node.type === 'section') {
                return {
                  ...node,
                  items: node.items.map((child) => {
                    if (child.type === 'group') {
                      const { poolQuery: _dropPool, ...rest } = child;
                      return rest;
                    }
                    return child;
                  }),
                };
              }
              return node;
            }),
          }
        : undefined;
      for (const courseId of selectedCourseIds) {
        await createCourseAssignment(githubToken, courseId, {
          title: title.trim() || quizTitle,
          description: quizDescription || undefined,
          mode,
          timeLimitSeconds: Number.isFinite(parsedTime) && parsedTime > 0 ? Math.round(parsedTime * 60) : null,
          maxAttempts: Number.isFinite(parsedMax) && parsedMax > 0 ? Math.round(parsedMax) : null,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          feedbackPolicy,
          answerKey,
          payload: {
            questionIds: effectiveQuestionIds,
            customPoints,
            structure: sanitizedStructure,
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

  const innerBody = !githubToken ? (
    <div className="space-y-3">
      <EducatorVerificationNotice
        githubSession={null}
        compact
        contextActionText="assign quizzes to courses"
      />
      {variant === 'embedded' && onOpenLocalOnlyModal && (
        <LocalOnlyGitHubButton
          onClick={onOpenLocalOnlyModal}
          githubAuthBusy={githubAuthBusy}
          unsyncedCount={unsyncedCount}
          unsyncedTooltip={unsyncedTooltip}
          className="mx-auto flex w-fit h-8 text-xs justify-center"
        />
      )}
    </div>
  ) : !isLearnerApiConfigured() ? (
    <p className="text-sm text-[var(--text-secondary)]">
      Set <code>VITE_LEARNER_API_URL</code> to connect to the Cloudflare Worker + D1 backend.
    </p>
  ) : educatorUnverified ? (
    <EducatorVerificationNotice
      githubSession={
        githubSession ?? {
          accessToken: githubToken,
          username: '',
          name: null,
          avatarUrl: null,
          authMethod: 'oauth',
          connectedAt: '',
          scopes: [],
          verifiedEmails: serverVerifiedEmails ?? [],
        }
      }
      verifiedEmails={serverVerifiedEmails ?? githubSession?.verifiedEmails}
      onCheckAgain={handleCheckEducatorVerification}
      onNotice={onAssigned}
      compact
      contextActionText="assign quizzes to courses"
    />
  ) : (
    <form onSubmit={handleSubmit} className="space-y-3">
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

      <div className={variant === 'embedded' ? 'grid gap-2.5' : 'grid gap-3 sm:grid-cols-2'}>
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
          <p className="text-[11px] leading-snug text-[var(--text-muted)]">
            Custom/remixed questions are redacted server-side per policy; public CC0 OER bank items remain publicly accessible. Use &ldquo;After due date&rdquo; or &ldquo;Score only&rdquo; for multi-attempt exams.
          </p>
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
        {variant !== 'embedded' && (
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          size="sm"
          disabled={submitting || selectedCourseIds.length === 0 || (questionIds.length === 0 && !isPoolBacked)}
          className={variant === 'embedded' ? 'w-full gap-1.5' : 'gap-1.5'}
        >
          <Send className="h-3.5 w-3.5" />
          {submitting ? 'Assigning...' : `Assign (${countLabel})`}
        </Button>
      </div>
    </form>
  );

  if (variant === 'embedded') {
    return (
      <div aria-label="My Courses" className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-[var(--border-color)] px-3 py-2.5">
          <h3 className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            My Courses
          </h3>
          <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
            Assign Quiz to Course
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
          {innerBody}
        </div>

        <div className="shrink-0 border-t border-[var(--border-color)] p-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="w-full gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Back to Share
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy="assign-quiz-modal-title"
      panelClassName="max-w-lg"
    >
      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        <div className="flex items-center justify-between">
          <h2 id="assign-quiz-modal-title" className="text-base font-bold text-[var(--text-primary)]">
            Assign Quiz to Linked Course(s)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {innerBody}
      </div>
    </ModalDialog>
  );
}

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  GraduationCap,
  Layers,
  Lightbulb,
  RotateCcw,
  Shuffle,
  XCircle,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button, Card } from '@/components/ui/primitives';
import {
  buildFullPoolDelivery,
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
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [attemptNonce, setAttemptNonce] = useState<number>(() => Math.floor(Math.random() * 1_000_000) + 1);
  const [previewMode, setPreviewMode] = useState<'simulated' | 'all_variants'>('simulated');

  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(structure);
  const isStructured = Boolean(structure && (hasSections || hasGroups));

  const delivery = useMemo(() => {
    if (!isStructured || !structure) return null;
    const norm = normalizeQuizStructure(
      questions.map((q) => q.id),
      structure,
    );
    const qById = new Map(questions.map((q) => [q.id, q]));
    if (isEducatorPreview && previewMode === 'all_variants') {
      return buildFullPoolDelivery(norm, qById, customPoints);
    }
    return sampleQuizForDelivery(norm, qById, customPoints, mulberry32(attemptNonce));
  }, [isStructured, structure, questions, customPoints, isEducatorPreview, previewMode, attemptNonce]);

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
    let correct = 0;
    const byDisc = new Map<string, { correct: number; total: number }>();

    for (const item of activeItems) {
      const q = item.question;
      const selected = answers[q.id];
      const correctOpt = q.options.find((o) => o.weight === 100);
      const isRight = Boolean(selected && correctOpt && selected === correctOpt.label);
      if (isRight) correct += 1;

      const entry = byDisc.get(q.disciplineCode) ?? { correct: 0, total: 0 };
      entry.total += 1;
      if (isRight) entry.correct += 1;
      byDisc.set(q.disciplineCode, entry);
    }

    const pct = activeItems.length > 0 ? Math.round((correct / activeItems.length) * 100) : 0;
    return {
      correct,
      total: activeItems.length,
      pct,
      byDisc: Array.from(byDisc.entries()).sort(([a], [b]) => a.localeCompare(b)),
    };
  }, [submitted, activeItems, answers]);

  const handleRetake = () => {
    setAnswers({});
    setRevealedHints({});
    setSubmitted(false);
    setAttemptNonce((prev) => prev + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRedrawSample = () => {
    setAnswers({});
    setRevealedHints({});
    setSubmitted(false);
    setAttemptNonce((prev) => prev + 1);
  };

  const renderQuestionCard = (item: SampledQuestionItem) => {
    const q = item.question;
    const chosen = answers[q.id];
    const correctOpt = q.options.find((o) => o.weight === 100);
    const isCorrect = Boolean(chosen && correctOpt && chosen === correctOpt.label);
    const hintVisible = Boolean(revealedHints[q.id]);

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

          {submitted ? (
            isCorrect ? (
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                Correct
              </Badge>
            ) : (
              <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                <XCircle className="h-3 w-3" />
                {chosen ? 'Incorrect' : 'Unanswered'}
              </Badge>
            )
          ) : (
            q.hint && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-amber-700 hover:bg-amber-50"
                onClick={() =>
                  setRevealedHints((prev) => ({
                    ...prev,
                    [q.id]: !prev[q.id],
                  }))
                }
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {hintVisible ? 'Hide Hint' : 'Show Hint'}
              </Button>
            )
          )}
        </div>

        <p className="text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
          <FormattedText text={q.questionText} />
        </p>

        {!submitted && hintVisible && q.hint && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-950 dark:text-amber-200">
            <strong>Hint:</strong> <FormattedText text={q.hint} />
          </div>
        )}

        <div className="w-fit max-w-full space-y-2">
          {q.options.map((opt) => {
            const selected = chosen === opt.label;
            const optionIsCorrect = opt.weight === 100;

            let styleClass =
              'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]';
            if (!submitted && selected) {
              styleClass =
                'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 ring-1 ring-indigo-500';
            } else if (submitted && optionIsCorrect) {
              styleClass =
                'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200';
            } else if (submitted && selected && !optionIsCorrect) {
              styleClass =
                'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
            }

            return (
              <label
                key={opt.label}
                className={cn(
                  'block rounded-lg border px-3.5 py-2.5 text-sm transition',
                  !submitted && 'cursor-pointer',
                  styleClass,
                )}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name={`practice_${q.id}`}
                    value={opt.label}
                    disabled={submitted}
                    checked={selected}
                    onChange={() =>
                      setAnswers((prev) => ({ ...prev, [q.id]: opt.label }))
                    }
                    className="mt-1 h-4 w-4 text-indigo-600"
                  />
                  <div className="flex-1 flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0 flex-1">
                      <FormattedText text={opt.text} />
                    </span>
                    {submitted && (optionIsCorrect || selected) && (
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

                {submitted && opt.feedback && (
                  <p className="mt-1.5 pl-6 text-xs leading-relaxed opacity-90">
                    <FormattedText text={opt.feedback} />
                  </p>
                )}
              </label>
            );
          })}
        </div>

        {submitted && (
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
        )}
      </Card>
    );
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 space-y-5">
      {/* Header Bar */}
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

        {isEducatorPreview && hasGroups && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-color)] pt-3">
            <div
              role="group"
              aria-label="Preview pool mode"
              className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={previewMode === 'simulated'}
                onClick={() => setPreviewMode('simulated')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer',
                  previewMode === 'simulated'
                    ? 'bg-indigo-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                <Shuffle className="h-3 w-3" aria-hidden="true" />
                Simulated Student Draw
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'all_variants'}
                onClick={() => setPreviewMode('all_variants')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer',
                  previewMode === 'all_variants'
                    ? 'bg-indigo-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                <Layers className="h-3 w-3" aria-hidden="true" />
                Show All Pool Variants ({delivery?.totalPool ?? questions.length})
              </button>
            </div>

            {previewMode === 'simulated' && (
              <Button type="button" variant="outline" size="sm" onClick={handleRedrawSample}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Re-draw Sample
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* Post-Submission Score Card */}
      {submitted && scoreSummary && (
        <Card className="border-indigo-200 bg-indigo-50/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-indigo-950">
                Attempt Score: {scoreSummary.correct} / {scoreSummary.total} ({scoreSummary.pct}
                %)
              </h3>
              <p className="text-xs text-indigo-800">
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
      )}

      {/* Question Runner */}
      {delivery ? (
        <div className="space-y-5">
          {delivery.sections.map((sec, sIdx) => (
            <div key={sec.sectionId ?? `unsectioned_${sIdx}`} className="space-y-3">
              {sec.title && (
                <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{sec.title}</h3>
                    {sec.shuffle && isEducatorPreview && (
                      <Badge variant="outline" className="text-[10px]">
                        <Shuffle className="h-3 w-3" aria-hidden="true" />
                        Shuffled Section
                      </Badge>
                    )}
                  </div>
                  {sec.description && (
                    <p className="text-xs text-[var(--text-secondary)]">{sec.description}</p>
                  )}
                </div>
              )}

              {previewMode === 'all_variants' && isEducatorPreview && sec.entries ? (
                <div className="space-y-4">
                  {sec.entries.map((entry) => {
                    if (entry.kind === 'question') {
                      return renderQuestionCard(entry.item);
                    }
                    const g = entry.group;
                    return (
                      <div
                        key={g.groupId}
                        className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/25 dark:bg-indigo-950/20 p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="accent" className="font-mono text-[11px]">
                              Question #{g.slotLabel}
                            </Badge>
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {g.groupTitle || 'Random Question Group'}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Pick {g.pickCount} of {g.poolSize} • {g.points} pt
                            {g.points === 1 ? '' : 's'} each
                          </span>
                        </div>
                        <div className="space-y-3">
                          {g.items.map((item) => renderQuestionCard(item))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">{sec.items.map((item) => renderQuestionCard(item))}</div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">{activeItems.map((item) => renderQuestionCard(item))}</div>
      )}

      {!submitted && activeItems.length > 0 && (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[var(--text-secondary)]">
            {answeredCount === activeItems.length
              ? 'All questions answered — ready to submit.'
              : `${activeItems.length - answeredCount} question(s) still unanswered.`}
          </span>
          <Button variant="primary" onClick={() => setSubmitted(true)}>
            Submit Attempt &amp; Review Rationales
          </Button>
        </Card>
      )}
    </div>
  );
}

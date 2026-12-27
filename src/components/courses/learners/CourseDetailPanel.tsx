import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Download,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card, ModalDialog } from '@/components/ui/primitives';
import { getLearnerAppBaseUrl } from '@/config/appMode';
import { triggerTextDownload } from '@/lib/exporters/download';
import {
  exportCanvasGradebookCsv,
  exportD2LGradebookCsv,
  type GradeAggregation,
} from '@/lib/exporters/gradebookExporters';
import {
  createCourseInvites,
  deleteCourseAssignment,
  deleteEducatorCourse,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  revokeCourseInvite,
  updateEducatorCourse,
  type EducatorCourseInvite,
  type EducatorCourseSummary,
  type EducatorRosterLearner,
  type EducatorSharedAttempt,
  type QuestionBenchmark,
  type RemoteAssignment,
} from '@/lib/learnerApi';
import {
  formatAvgSeconds,
  getDiscriminationBand,
  getDiscriminationLabel,
} from '@/lib/psychometrics';

export interface CourseDetailPanelProps {
  activeCourse: EducatorCourseSummary;
  githubToken: string | null;
  educatorDomain: string | null;
  roster: EducatorRosterLearner[];
  invites: EducatorCourseInvite[];
  assignments: RemoteAssignment[];
  sharedAttempts: EducatorSharedAttempt[];
  error?: string | null;
  onBack: () => void;
  onRefreshCourses: () => Promise<void>;
  onRefreshCourseDetail: () => Promise<void>;
  onCourseDeleted: () => void;
  onError: (message: string | null) => void;
  onNotice?: (message: string) => void;
}

export function CourseDetailPanel({
  activeCourse,
  githubToken,
  educatorDomain,
  roster,
  invites,
  assignments,
  sharedAttempts,
  error = null,
  onBack,
  onRefreshCourses,
  onRefreshCourseDetail,
  onCourseDeleted,
  onError,
  onNotice,
}: CourseDetailPanelProps): React.ReactElement {
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState<{
    message: string;
    rejected?: Array<{ email: string; reason: string }>;
  } | null>(null);
  const [aggregation, setAggregation] = useState<GradeAggregation>('best');
  const [itemBenchmarks, setItemBenchmarks] = useState<Record<string, QuestionBenchmark>>({});
  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(() => new Set());
  const [rotateBusy, setRotateBusy] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deletingAssignmentId, setDeletingAssignmentId] = useState<string | null>(null);

  const sharedCountByLearner = useMemo(() => {
    const counts = new Map<number, number>();
    for (const att of sharedAttempts) {
      counts.set(att.learnerGithubId, (counts.get(att.learnerGithubId) ?? 0) + 1);
    }
    return counts;
  }, [sharedAttempts]);

  const itemAnalysis = useMemo(() => {
    const map = new Map<
      string,
      { total: number; correct: number; options: Record<string, number> }
    >();
    for (const att of sharedAttempts) {
      const items =
        (att.payload?.items as
          | Array<{ questionId?: string; isCorrect?: boolean | null; selectedOption?: string | null }>
          | undefined) ?? [];
      for (const item of items) {
        if (!item?.questionId || item.isCorrect === null || item.isCorrect === undefined) continue;
        const curr = map.get(item.questionId) ?? { total: 0, correct: 0, options: {} };
        curr.total += 1;
        if (item.isCorrect) curr.correct += 1;
        if (item.selectedOption && typeof item.selectedOption === 'string') {
          const opt = item.selectedOption.trim().toUpperCase();
          if (opt) curr.options[opt] = (curr.options[opt] ?? 0) + 1;
        }
        map.set(item.questionId, curr);
      }
    }
    return Array.from(map.entries())
      .map(([questionId, stats]) => {
        const optionPcts: Record<string, number> = {};
        for (const [opt, count] of Object.entries(stats.options)) {
          optionPcts[opt] = Number(((count / Math.max(1, stats.total)) * 100).toFixed(1));
        }
        return {
          questionId,
          total: stats.total,
          correct: stats.correct,
          pct: Math.round((stats.correct / Math.max(1, stats.total)) * 100),
          optionPcts,
        };
      })
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 15);
  }, [sharedAttempts]);

  useEffect(() => {
    if (itemAnalysis.length === 0 || !isLearnerApiConfigured()) {
      setItemBenchmarks({});
      return;
    }
    let cancelled = false;
    void fetchQuestionBenchmarks(itemAnalysis.map((r) => r.questionId))
      .then((res) => {
        if (!cancelled) setItemBenchmarks(res.questions);
      })
      .catch(() => {
        if (!cancelled) setItemBenchmarks({});
      });
    return () => {
      cancelled = true;
    };
  }, [itemAnalysis]);

  const handleCopyUrl = async (url: string, successMessage: string) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this browser.');
      }
      await navigator.clipboard.writeText(url);
      onNotice?.(successMessage);
    } catch {
      onError('Could not copy link to clipboard. Please copy the invite code manually.');
    }
  };

  const handleDownloadCsv = (format: 'd2l' | 'canvas') => {
    const csv =
      format === 'd2l'
        ? exportD2LGradebookCsv(roster, assignments, sharedAttempts, aggregation)
        : exportCanvasGradebookCsv(roster, assignments, sharedAttempts, aggregation);
    const filename = `${activeCourse.title.replace(/[^a-z0-9]/gi, '_')}_${format}_gradebook.csv`;
    triggerTextDownload(csv, filename, 'text/csv;charset=utf-8;');
  };

  const handleRotateInviteCode = async () => {
    if (!githubToken || rotateBusy) return;
    setRotateBusy(true);
    onError(null);
    try {
      await updateEducatorCourse(githubToken, activeCourse.id, {
        rotateInviteCode: true,
      });
      await onRefreshCourses();
      onNotice?.('Rotated course invite code.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to rotate course invite code.');
    } finally {
      setRotateBusy(false);
    }
  };

  const handleConfirmDeleteCourse = async () => {
    if (!githubToken || deleteBusy) return;
    setDeleteBusy(true);
    onError(null);
    try {
      await deleteEducatorCourse(githubToken, activeCourse.id);
      setDeleteModalOpen(false);
      onCourseDeleted();
      await onRefreshCourses();
      onNotice?.(`Deleted course "${activeCourse.title}" and its roster data.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to delete course.');
      setDeleteModalOpen(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDeleteAssignment = async (asg: RemoteAssignment) => {
    if (!githubToken || deletingAssignmentId) return;
    setDeletingAssignmentId(asg.id);
    onError(null);
    try {
      await deleteCourseAssignment(githubToken, asg.id);
      await onRefreshCourseDetail();
      await onRefreshCourses();
      onNotice?.(`Removed assignment "${asg.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to delete assignment.');
    } finally {
      setDeletingAssignmentId(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-3 sm:px-8">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          className="gap-1 text-xs"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to My Courses
        </Button>
        {activeCourse.term && <Badge variant="outline">{activeCourse.term}</Badge>}
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5 sm:px-8">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">{activeCourse.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span>Invite Code:</span>
              <Badge variant="outline" className="font-mono font-bold">
                {activeCourse.inviteCode}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const url = `${getLearnerAppBaseUrl()}/?join=${encodeURIComponent(activeCourse.inviteCode)}`;
                  void handleCopyUrl(url, 'Copied learner invite link!');
                }}
                className="h-7 gap-1 text-xs"
              >
                <Copy className="h-3 w-3" /> Copy Join Link
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={rotateBusy}
                onClick={() => void handleRotateInviteCode()}
                className="h-7 gap-1 text-xs"
              >
                <RefreshCw className="h-3 w-3" /> {rotateBusy ? 'Rotating...' : 'Rotate'}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Grade aggregation"
              value={aggregation}
              onChange={(e) => setAggregation(e.target.value as GradeAggregation)}
              className="h-8 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs"
            >
              <option value="best">Best score</option>
              <option value="latest">Latest score</option>
              <option value="average">Average score</option>
            </select>
            <Button variant="outline" size="sm" onClick={() => handleDownloadCsv('d2l')} className="gap-1">
              <Download className="h-3.5 w-3.5" /> D2L CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleDownloadCsv('canvas')} className="gap-1">
              <Download className="h-3.5 w-3.5" /> Canvas CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
              onClick={() => setDeleteModalOpen(true)}
            >
              Delete Course
            </Button>
          </div>
        </Card>

        {/* Email-Linked Invites */}
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Email-Linked Invites ({invites.length})
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Generate single-use invite codes locked to specific student emails
                {educatorDomain ? ` matching @${educatorDomain}` : ''}. Students must verify the matching email on GitHub before joining.
              </p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!githubToken) return;
              const emails = inviteEmailInput
                .split(/[\r\n,;]+/)
                .map((s) => s.trim())
                .filter(Boolean);
              if (emails.length === 0) return;
              setInviteBusy(true);
              setInviteFeedback(null);
              onError(null);
              try {
                const res = await createCourseInvites(githubToken, activeCourse.id, emails);
                setInviteEmailInput('');
                const parts: string[] = [];
                if (res.createdCount > 0) parts.push(`Created ${res.createdCount} invite(s).`);
                if (res.existingCount > 0) parts.push(`${res.existingCount} already pending.`);
                if (res.rejected.length > 0) parts.push(`${res.rejected.length} rejected.`);
                setInviteFeedback({
                  message: parts.join(' ') || 'Invites updated.',
                  rejected: res.rejected.length > 0 ? res.rejected : undefined,
                });
                await onRefreshCourseDetail();
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Unable to create invites.');
              } finally {
                setInviteBusy(false);
              }
            }}
            className="space-y-2"
          >
            <textarea
              value={inviteEmailInput}
              onChange={(e) => setInviteEmailInput(e.target.value)}
              rows={2}
              placeholder={
                educatorDomain
                  ? `Paste student email(s), one per line or comma-separated (e.g., alice@student.${educatorDomain})`
                  : 'Paste student email(s), one per line or comma-separated'
              }
              className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                disabled={inviteBusy || !inviteEmailInput.trim()}
                className="gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                {inviteBusy ? 'Creating...' : 'Create Invites'}
              </Button>
              {inviteFeedback && (
                <span className="text-xs text-[var(--text-secondary)]">
                  {inviteFeedback.message}
                </span>
              )}
            </div>
            {inviteFeedback?.rejected && inviteFeedback.rejected.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="font-semibold">Rejected emails:</div>
                <ul className="mt-1 list-disc pl-4">
                  {inviteFeedback.rejected.map((rej) => (
                    <li key={`${rej.email}-${rej.reason}`}>
                      <span className="font-mono">{rej.email}</span> ({rej.reason.replace(/_/g, ' ')})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </form>

          {invites.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                    <th className="py-2 pr-4">Student Email</th>
                    <th className="py-2 pr-4">Invite Code</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id} className="border-b border-[var(--border-color)]/60">
                      <td className="py-2 pr-4 font-mono text-[var(--text-primary)]">
                        {inv.studentEmail}
                      </td>
                      <td className="py-2 pr-4">
                        <Badge variant="outline" className="font-mono font-semibold">
                          {inv.inviteCode}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4">
                        <Badge variant={inv.status === 'accepted' ? 'accent' : 'outline'}>
                          {inv.status}
                        </Badge>
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1 text-xs"
                            onClick={() => {
                              const url = `${getLearnerAppBaseUrl()}/?join=${encodeURIComponent(inv.inviteCode)}`;
                              void handleCopyUrl(url, `Copied invite link for ${inv.studentEmail}!`);
                            }}
                          >
                            <Copy className="h-3 w-3" /> Copy Link
                          </Button>
                          {inv.status === 'pending' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                              onClick={async () => {
                                if (!githubToken) return;
                                try {
                                  await revokeCourseInvite(githubToken, activeCourse.id, inv.id);
                                  await onRefreshCourseDetail();
                                  onNotice?.(`Revoked invite for ${inv.studentEmail}.`);
                                } catch (err) {
                                  onError(err instanceof Error ? err.message : 'Unable to revoke invite.');
                                }
                              }}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Roster & Shared Attempts */}
        <Card className="space-y-3 p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Linked Learners ({roster.length}) &amp; Shared Attempts ({sharedAttempts.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-4">Learner</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Student ID</th>
                  <th className="py-2 pr-4">GitHub</th>
                  <th className="py-2">Shared Attempts</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((l) => (
                  <tr key={l.enrollmentId} className="border-b border-[var(--border-color)]/60">
                    <td className="py-2 pr-4 font-medium text-[var(--text-primary)]">
                      {l.courseDisplayName}
                    </td>
                    <td className="py-2 pr-4 font-mono text-[var(--text-secondary)]">
                      {l.verifiedEmail || '—'}
                    </td>
                    <td className="py-2 pr-4 font-mono text-[var(--text-secondary)]">
                      {l.studentIdentifier || '—'}
                    </td>
                    <td className="py-2 pr-4 text-[var(--text-secondary)]">@{l.githubLogin}</td>
                    <td className="py-2">{sharedCountByLearner.get(l.githubId) ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Class Item Analysis */}
        {itemAnalysis.length > 0 && (
          <Card className="space-y-3 p-5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Class Item Analysis (Lowest Accuracy First)
            </h3>
            <div className="space-y-2">
              {itemAnalysis.map((row) => {
                const bench = itemBenchmarks[row.questionId];
                const hasGlobal = Boolean(
                  bench && !bench.insufficientSample && typeof bench.correctPct === 'number',
                );
                const delta =
                  hasGlobal && typeof bench?.correctPct === 'number'
                    ? Number((row.pct - bench.correctPct).toFixed(1))
                    : null;
                const discBand =
                  hasGlobal && typeof bench?.discrimination === 'number'
                    ? getDiscriminationBand(bench.discrimination)
                    : null;
                const allOptLabels = Array.from(
                  new Set([
                    ...Object.keys(row.optionPcts),
                    ...(hasGlobal && bench?.optionPcts ? Object.keys(bench.optionPcts) : []),
                  ]),
                ).sort();
                const isExpanded = expandedItemIds.has(row.questionId);
                return (
                  <div
                    key={row.questionId}
                    className="rounded-lg border border-[var(--border-color)]/70 p-2.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-[var(--text-primary)]">
                          {row.questionId}
                        </span>
                        {allOptLabels.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedItemIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(row.questionId)) next.delete(row.questionId);
                                else next.add(row.questionId);
                                return next;
                              })
                            }
                            className="rounded border border-[var(--border-color)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] cursor-pointer"
                          >
                            {isExpanded ? 'Hide distractors' : 'Distractors'}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
                        <span className="text-[var(--text-secondary)]">
                          {row.correct}/{row.total} class
                        </span>
                        <Badge variant={row.pct < 60 ? 'outline' : 'accent'}>
                          Class {row.pct}%
                        </Badge>
                        {hasGlobal && bench && delta !== null && (
                          <>
                            <Badge variant="outline">
                              Global {bench.correctPct}% (n={bench.attemptCount})
                            </Badge>
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                delta >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {delta >= 0 ? `+${delta}%` : `${delta}%`}
                            </span>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {formatAvgSeconds(bench.avgTimeMs)}
                            </span>
                            {discBand && typeof bench.discrimination === 'number' && (
                              <Badge variant="outline" className="text-[10px]">
                                r_pb {bench.discrimination >= 0 ? `+${bench.discrimination.toFixed(2)}` : bench.discrimination.toFixed(2)} ({getDiscriminationLabel(discBand)})
                              </Badge>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    {isExpanded && allOptLabels.length > 0 && (
                      <div className="grid gap-1 border-t border-[var(--border-color)]/60 pt-2 text-[11px]">
                        <div className="grid grid-cols-3 font-semibold text-[var(--text-secondary)]">
                          <span>Option</span>
                          <span className="text-right">Class %</span>
                          <span className="text-right">Global %</span>
                        </div>
                        {allOptLabels.map((opt) => (
                          <div key={opt} className="grid grid-cols-3 font-mono tabular-nums">
                            <span className="font-bold text-[var(--text-primary)]">{opt}</span>
                            <span className="text-right text-[var(--text-primary)]">
                              {row.optionPcts[opt] ?? 0}%
                            </span>
                            <span className="text-right text-[var(--text-secondary)]">
                              {hasGlobal && bench?.optionPcts
                                ? `${bench.optionPcts[opt] ?? 0}%`
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {assignments.length > 0 && (
          <Card className="p-4">
            <h3 className="mb-3 text-sm font-bold text-[var(--text-primary)]">
              Assigned Quizzes ({assignments.length})
            </h3>
            <div className="space-y-2">
              {assignments.map((asg) => (
                <div
                  key={asg.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--text-primary)]">{asg.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {asg.mode === 'exam' ? 'Exam' : 'Tutor'} • {asg.feedbackPolicy}
                      {asg.dueAt ? ` • Due ${new Date(asg.dueAt).toLocaleString()}` : ''}
                      {asg.maxAttempts ? ` • Max ${asg.maxAttempts} attempt(s)` : ''}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={deletingAssignmentId === asg.id}
                    className="h-7 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                    onClick={() => void handleDeleteAssignment(asg)}
                  >
                    {deletingAssignmentId === asg.id ? 'Deleting...' : 'Delete'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      <ModalDialog
        open={deleteModalOpen}
        onClose={() => {
          if (!deleteBusy) setDeleteModalOpen(false);
        }}
        closeOnEscape={!deleteBusy}
        closeOnBackdropClick={!deleteBusy}
        ariaLabel="Confirm course deletion"
        panelClassName="max-w-md"
      >
        <div className="space-y-4 p-6">
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              Delete Course?
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Permanently delete <strong className="text-[var(--text-primary)]">{activeCourse.title}</strong>{' '}
              along with its roster, assignments, and shared attempt links?
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteBusy}
              onClick={() => setDeleteModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={deleteBusy}
              onClick={() => void handleConfirmDeleteCourse()}
              className="border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
            >
              {deleteBusy ? 'Deleting...' : 'Delete Course'}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

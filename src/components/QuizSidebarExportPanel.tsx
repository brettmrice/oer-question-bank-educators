import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileCode,
  FileJson,
  FileText,
  GitBranch,
  GraduationCap,
  Loader2,
  Printer,
  Send,
  Shuffle,
} from 'lucide-react';
import { AssignQuizModal } from '@/components/courses/AssignQuizModal';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Button, Card } from '@/components/ui/primitives';
import { useQuizFileExporters } from '@/hooks/useQuizFileExporters';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { triggerTextDownload } from '@/lib/exporters/download';
import type { GitHubSession } from '@/lib/githubAuth';
import {
  encodePrebuiltHashUrl,
  type PrebuiltSharePayload,
} from '@/lib/prebuiltShare';
import { type BackupStatus, exportSingleQuizJson } from '@/lib/quizStore';
import {
  hasPoolBackedGroups,
  isPoolBackedGroup,
  resolveGroupPoolSize,
  type QuizGroupNode,
} from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface QuizSidebarExportPanelProps {
  quiz: QuizWorkspaceRecord | null;
  questions: QuestionRecord[];
  manifest?: ManifestData | null;
  activeGroupId?: string | null;
  loading?: boolean;
  githubSession?: GitHubSession | null;
  githubAuthBusy?: boolean;
  backupStatus?: BackupStatus | null;
  onBack?: () => void;
  onOpenLocalOnlyModal?: () => void;
  onCloneToMyQuizzes?: () => void | Promise<void>;
  onNotice?: (msg: string) => void;
}

/**
 * Narrow-sidebar export & sharing card rendered when sliding right from Quiz Questions
 * inside the Inline Quiz Manager.
 */
export function QuizSidebarExportPanel({
  quiz,
  questions,
  manifest = null,
  activeGroupId = null,
  loading = false,
  githubSession = null,
  githubAuthBusy = false,
  backupStatus = null,
  onOpenLocalOnlyModal,
  onCloneToMyQuizzes,
  onNotice,
}: QuizSidebarExportPanelProps): React.ReactElement {
  const [copiedMode, setCopiedMode] = useState<'educator' | 'practice' | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [cloning, setCloning] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const remixedOverrides = useMemo(() => {
    const out: Record<string, QuestionRecord> = {};
    for (const q of questions) {
      if (q.id.startsWith('remix_') || q.id.startsWith('rmx_')) {
        out[q.id] = q;
      }
    }
    return out;
  }, [questions]);

  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);
  const unsyncedTooltip =
    unsyncedCount > 0 ? `${unsyncedCount} unsaved change(s) since last backup` : null;

  useEffect(() => {
    setCopiedMode(null);
  }, [quiz?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const {
    exportMode,
    setExportMode,
    lmsPoolMultiplier,
    setLmsPoolMultiplier,
    busyFormat,
    hasGroups,
    hasPoolGroups,
    baseName,
    isDisabled,
    handleD2LPackage,
    handleAiken,
    handleQti12,
    handleQti21,
    handleDocx,
    handleMarkdown,
    handleHtml,
  } = useQuizFileExporters({
    title: quiz?.name ?? 'Quiz',
    description: quiz?.description ?? '',
    questions,
    customPoints: quiz?.customPoints ?? {},
    structure: quiz?.structure,
    manifest,
    onNotice,
    disabled: loading || !quiz,
  });

  const poolExample = useMemo(() => {
    const items = quiz?.structure?.items;
    if (!items || items.length === 0) return null;

    const poolGroups: QuizGroupNode[] = [];
    for (const item of items) {
      if (item.type === 'group' && isPoolBackedGroup(item)) {
        poolGroups.push(item);
      } else if (item.type === 'section') {
        for (const child of item.items) {
          if (child.type === 'group' && isPoolBackedGroup(child)) {
            poolGroups.push(child);
          }
        }
      }
    }

    const targetGroup =
      (activeGroupId ? poolGroups.find((g) => g.id === activeGroupId) : undefined) ??
      poolGroups[0] ??
      null;
    if (!targetGroup) return null;

    const label =
      targetGroup.title?.trim() ||
      targetGroup.poolQuery?.disciplineCode?.trim() ||
      'this group';
    const pickCount = Math.max(1, Math.floor(targetGroup.pickCount || 1));
    const rawSampled = pickCount * lmsPoolMultiplier;
    const poolSize = resolveGroupPoolSize(targetGroup, manifest);
    const isCapped = poolSize > 0 && rawSampled > poolSize;
    const sampledCount = poolSize > 0 ? Math.min(rawSampled, poolSize) : rawSampled;

    return {
      label,
      pickCount,
      sampledCount,
      poolSize,
      isCapped,
    };
  }, [quiz?.structure, activeGroupId, manifest, lmsPoolMultiplier]);

  const sharePayload: PrebuiltSharePayload | null = useMemo(() => {
    if (
      !quiz ||
      (quiz.questionIds.length === 0 && !hasPoolBackedGroups(quiz.structure))
    ) {
      return null;
    }
    return {
      title: quiz.name,
      description: quiz.description,
      author: githubSession ? githubSession.name?.trim() || githubSession.username : undefined,
      tags: quiz.tags ?? ['educator-shared'],
      questionIds: quiz.questionIds,
      customPoints: quiz.customPoints,
      ...(quiz.structure ? { structure: quiz.structure } : {}),
      license: 'CC0-1.0',
    };
  }, [quiz, githubSession]);

  const scheduleCopiedReset = (mode: 'educator' | 'practice') => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedMode(mode);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMode(null);
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleCopyShareUrl = async (mode: 'educator' | 'practice') => {
    if (!sharePayload) return;
    const url = encodePrebuiltHashUrl(sharePayload, mode);
    try {
      await navigator.clipboard.writeText(url);
      scheduleCopiedReset(mode);
    } catch {
      onNotice?.(`Share URL ready: ${url}`);
    }
  };

  const handleExportQuizJson = () => {
    if (!quiz) return;
    const json = exportSingleQuizJson(quiz);
    triggerTextDownload(json, `${baseName}.json`, 'application/json;charset=utf-8');
    onNotice?.(`Exported "${quiz.name}" as JSON.`);
  };

  const handleCloneClick = async () => {
    if (!onCloneToMyQuizzes || cloning) return;
    setCloning(true);
    try {
      await onCloneToMyQuizzes();
    } finally {
      setCloning(false);
    }
  };

  useEffect(() => {
    setAssignModalOpen(false);
  }, [quiz?.id]);

  const formatButtonClass = 'w-full justify-between px-2.5 text-xs h-8 font-medium';

  return (
    <Card
      aria-label="Export Quiz"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
    >
      <div
        className={cn(
          'flex h-full min-h-0 w-[200%] transition-transform duration-300 ease-in-out motion-reduce:transition-none',
          assignModalOpen ? '-translate-x-1/2' : 'translate-x-0',
        )}
      >
        <div
          inert={assignModalOpen}
          aria-hidden={assignModalOpen}
          className={cn(
            'flex h-full min-h-0 w-1/2 shrink-0 flex-col',
            assignModalOpen && 'pointer-events-none',
          )}
        >
      <OverflowBlurScrollArea
        fadeSurface="surface"
        className="min-h-0 flex-1"
        contentClassName="p-2.5 space-y-3"
      >
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            <span data-tour-id="quiz-share-lms" className="relative inline-block">
              LMS &amp; QTI
            </span>
          </div>
          {hasGroups && (
            <div className="rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 p-2 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                <Shuffle className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <span>{hasPoolGroups ? 'LMS Pool Size per Group' : 'Group Pool Mode'}</span>
              </div>
              {hasPoolGroups ? (
                <>
                  <div
                    role="group"
                    aria-label="LMS pool size multiplier"
                    className="grid grid-cols-4 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5"
                  >
                    {([1, 2, 3, 5] as const).map((mult) => (
                      <button
                        key={mult}
                        type="button"
                        aria-pressed={lmsPoolMultiplier === mult}
                        onClick={() => setLmsPoolMultiplier(mult)}
                        className={cn(
                          'rounded px-1.5 py-1 font-mono text-[11px] font-medium transition cursor-pointer',
                          lmsPoolMultiplier === mult
                            ? 'bg-indigo-600 text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {mult}×
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] leading-snug text-[var(--text-secondary)]">
                    LMS packages (D2L, QTI) sample {lmsPoolMultiplier}× each pool&apos;s pick count.
                    {poolExample && (
                      <span className="mt-1 block">
                        For example,{' '}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {poolExample.label}
                        </span>{' '}
                        samples{' '}
                        <span className="tabular-nums">
                          <strong className="font-semibold text-[var(--text-primary)]">
                            {poolExample.pickCount.toLocaleString()}
                          </strong>{' '}
                          × {lmsPoolMultiplier} ={' '}
                          <strong className="font-semibold text-[var(--text-primary)]">
                            {poolExample.sampledCount.toLocaleString()}
                          </strong>
                          {poolExample.poolSize > 0
                            ? ` of ${poolExample.poolSize.toLocaleString()}`
                            : ''}
                        </span>
                        {poolExample.poolSize > 0
                          ? poolExample.poolSize === 1
                            ? ' question'
                            : ' questions'
                          : poolExample.sampledCount === 1
                            ? ' question'
                            : ' questions'}
                        {poolExample.isCapped ? ' (capped at pool size)' : ''}.
                      </span>
                    )}
                  </p>
                </>
              ) : (
                <>
                  <div
                    role="group"
                    aria-label="Group export mode"
                    className="grid grid-cols-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={exportMode === 'full_pool'}
                      onClick={() => setExportMode('full_pool')}
                      className={cn(
                        'rounded px-2 py-1 text-[11px] font-medium transition cursor-pointer',
                        exportMode === 'full_pool'
                          ? 'bg-indigo-600 text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      Full Pool
                    </button>
                    <button
                      type="button"
                      aria-pressed={exportMode === 'drawn_form'}
                      onClick={() => setExportMode('drawn_form')}
                      className={cn(
                        'rounded px-2 py-1 text-[11px] font-medium transition cursor-pointer',
                        exportMode === 'drawn_form'
                          ? 'bg-indigo-600 text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      Drawn Form
                    </button>
                  </div>
                  <p className="text-[10px] leading-snug text-[var(--text-secondary)]">
                    QTI 1.2, QTI 2.1, and D2L Package always preserve native sections &amp; random pools.
                  </p>
                </>
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleD2LPackage}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileArchive className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span className="truncate">
                  {busyFormat === 'd2lpkg' ? 'Zipping D2L Package...' : 'D2L Brightspace Package'}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .zip
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleQti12}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileCode className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                <span className="truncate">
                  {busyFormat === 'qti12' ? 'Zipping QTI 1.2...' : 'IMS QTI 1.2'}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .zip
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleQti21}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileCode className="h-3.5 w-3.5 shrink-0 text-violet-600" />
                <span className="truncate">
                  {busyFormat === 'qti21' ? 'Zipping QTI 2.1...' : 'IMS QTI 2.1'}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .zip
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleAiken}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Download className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span className="truncate">Aiken Format</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .txt
              </span>
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            <span data-tour-id="quiz-share-documents" className="relative inline-block">
              Documents &amp; Print
            </span>
          </div>
          <div className="space-y-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleDocx}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span className="truncate">
                  {busyFormat === 'docx' ? 'Building .docx...' : 'Word Exam + Key'}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .docx
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleHtml}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Printer className="h-3.5 w-3.5 shrink-0 text-slate-700 dark:text-slate-300" />
                <span className="truncate">Printable HTML</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .html
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisabled}
              onClick={handleMarkdown}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileText className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-400" />
                <span className="truncate">Printable Markdown</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .md
              </span>
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            <span data-tour-id="quiz-share-backup" className="relative inline-block">
              Share &amp; Backup
            </span>
          </div>
          <div className="space-y-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!sharePayload}
              onClick={() => void handleCopyShareUrl('educator')}
              className="w-full justify-start gap-1.5 px-2.5 text-xs h-8 font-medium"
            >
              {copiedMode === 'educator' ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span className="truncate">Copied Educator Link</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  <span className="truncate">Copy Educator Remix Link</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!sharePayload}
              onClick={() => void handleCopyShareUrl('practice')}
              className="w-full justify-start gap-1.5 px-2.5 text-xs h-8 font-medium"
            >
              {copiedMode === 'practice' ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span className="truncate">Copied Practice Link</span>
                </>
              ) : (
                <>
                  <GraduationCap className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  <span className="truncate">Copy Student Practice Link</span>
                </>
              )}
            </Button>

            {onCloneToMyQuizzes && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!quiz || cloning}
                onClick={() => void handleCloneClick()}
                className={formatButtonClass}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {cloning ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  )}
                  <span className="truncate">
                    {cloning ? 'Cloning to My Quizzes...' : 'Clone to My Quizzes'}
                  </span>
                </span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                loading ||
                !quiz ||
                (quiz.questionIds.length === 0 && !hasPoolBackedGroups(quiz.structure))
              }
              onClick={() => setAssignModalOpen(true)}
              className="w-full justify-start gap-1.5 px-2.5 text-xs h-8 font-medium"
            >
              <Send className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate">Assign to Linked Course</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!quiz}
              onClick={handleExportQuizJson}
              className={formatButtonClass}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                <span className="truncate">Export Quiz JSON</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-secondary)]">
                .json
              </span>
            </Button>
          </div>
        </div>
      </OverflowBlurScrollArea>
        </div>

        <div
          inert={!assignModalOpen}
          aria-hidden={!assignModalOpen}
          className={cn(
            'flex h-full min-h-0 w-1/2 shrink-0 flex-col',
            !assignModalOpen && 'pointer-events-none',
          )}
        >
          {quiz && (
            <AssignQuizModal
              variant="embedded"
              open={assignModalOpen}
              onClose={() => setAssignModalOpen(false)}
              githubToken={githubSession?.accessToken ?? null}
              githubSession={githubSession}
              manifest={manifest}
              quizTitle={quiz.name}
              quizDescription={quiz.description}
              questionIds={quiz.questionIds}
              customPoints={quiz.customPoints}
              structure={quiz.structure}
              questions={questions}
              questionOverrides={remixedOverrides}
              onAssigned={onNotice}
              onOpenLocalOnlyModal={onOpenLocalOnlyModal}
              githubAuthBusy={githubAuthBusy}
              unsyncedCount={unsyncedCount}
              unsyncedTooltip={unsyncedTooltip}
            />
          )}
        </div>
      </div>
    </Card>
  );
}

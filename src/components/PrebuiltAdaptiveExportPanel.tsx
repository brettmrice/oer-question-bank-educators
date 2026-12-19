import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileArchive,
  FileCode,
  FileText,
  GitBranch,
  GraduationCap,
  Info,
  Loader2,
  Printer,
  Shuffle,
} from 'lucide-react';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Button, Card } from '@/components/ui/primitives';
import { useQuizFileExporters } from '@/hooks/useQuizFileExporters';
import { buildAdaptiveBucketMap } from '@/lib/adaptiveCatalog';
import { sampleStaticSnapshotForm } from '@/lib/adaptiveEngine';
import { fetchQuestionsByIds, queryAdaptivePoolIndex } from '@/lib/duckdb';
import { encodeCatalogHashUrl } from '@/lib/prebuiltShare';
import type {
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export interface PrebuiltAdaptiveExportPanelProps {
  prebuilt: PreBuiltQuizSummary;
  manifest: ManifestData | null;
  presetId?: AdaptivePresetId;
  onBack?: () => void;
  onCloneStaticCopy?: (overrideQuestionCount?: number) => void | Promise<void>;
  onNotice?: (msg: string) => void;
}

/**
 * Narrow-sidebar export & sharing card for percentage-based adaptive Pre-Built quizzes.
 * Supports copying the web-only Student Practice Link, generating a non-adaptive
 * static snapshot, cloning it into My Quizzes, and exporting to LMS/Word/Printable formats.
 */
export function PrebuiltAdaptiveExportPanel({
  prebuilt,
  manifest,
  presetId,
  onCloneStaticCopy,
  onNotice,
}: PrebuiltAdaptiveExportPanelProps): React.ReactElement {
  const cfg = prebuilt.adaptiveConfig!;
  const defaultLength =
    cfg.presets.find((p) => p.id === presetId)?.questionCount ?? prebuilt.questionCount ?? 100;

  const [snapshotLength, setSnapshotLength] = useState<number>(defaultLength);
  const [snapshotQuestions, setSnapshotQuestions] = useState<QuestionRecord[]>([]);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotProgress, setSnapshotProgress] = useState<{ loaded: number; total: number } | null>(
    null,
  );
  const [cloning, setCloning] = useState(false);
  const [copiedPractice, setCopiedPractice] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSnapshotLength(defaultLength);
  }, [defaultLength]);

  useEffect(() => {
    setSnapshotQuestions([]);
    setSnapshotProgress(null);
    setCopiedPractice(false);
  }, [prebuilt.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const {
    busyFormat,
    isDisabled,
    handleD2LPackage,
    handleAiken,
    handleQti12,
    handleQti21,
    handleDocx,
    handleMarkdown,
    handleHtml,
  } = useQuizFileExporters({
    title: `${prebuilt.title} — Static Snapshot`,
    description: `Static non-adaptive blueprint-balanced snapshot (${snapshotQuestions.length} questions).`,
    questions: snapshotQuestions,
    disabled: snapshotQuestions.length === 0 || snapshotLoading,
  });

  const handleCopyPracticeLink = async () => {
    const url = encodeCatalogHashUrl(prebuilt.id, 'practice');
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPractice(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPractice(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      onNotice?.(`Student Practice Link: ${url}`);
    }
  };

  const handleGenerateSnapshot = async () => {
    if (!manifest || snapshotLoading) return;
    setSnapshotLoading(true);
    setSnapshotProgress({ loaded: 0, total: cfg.shardCount });
    try {
      const { items } = await queryAdaptivePoolIndex(
        manifest,
        cfg.allowedDisciplines,
        (loaded, total) => setSnapshotProgress({ loaded, total }),
        {
          guidelineCode: cfg.guidelineCode,
          bucketByTopic: buildAdaptiveBucketMap(cfg),
        },
      );
      const sampledIds = sampleStaticSnapshotForm(
        items,
        Math.min(snapshotLength, items.length),
        cfg.disciplineWeights,
        undefined,
        cfg.snapshotProfile,
      );
      const fetched = await fetchQuestionsByIds(manifest, sampledIds);
      const byId = new Map(fetched.map((q) => [q.id, q]));
      const ordered = sampledIds
        .map((id) => byId.get(id))
        .filter((q): q is QuestionRecord => q !== undefined);
      setSnapshotQuestions(ordered);
      onNotice?.(
        `Generated a ${ordered.length}-question static blueprint-balanced snapshot (non-adaptive).`,
      );
    } catch (err) {
      onNotice?.(
        err instanceof Error
          ? `Failed to generate static snapshot: ${err.message}`
          : 'Failed to generate static snapshot.',
      );
    } finally {
      setSnapshotLoading(false);
    }
  };

  const handleCloneClick = async () => {
    if (!onCloneStaticCopy || cloning) return;
    setCloning(true);
    try {
      await onCloneStaticCopy(snapshotLength);
    } finally {
      setCloning(false);
    }
  };

  const formatButtonClass = 'w-full justify-between px-2.5 text-xs h-8 font-medium';

  return (
    <Card
      aria-label="Export Pre-Built Quiz"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
    >
      <OverflowBlurScrollArea
        fadeSurface="surface"
        className="min-h-0 flex-1"
        contentClassName="p-2.5 space-y-3"
      >
        {/* Web-only adaptive delivery note + student practice link */}
        <div className="space-y-2">
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-2 text-[11px] leading-snug text-amber-950 dark:text-amber-200">
            <Info className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>
              <strong>Web-Only Adaptive:</strong> Live CAT runs in this web app. Generate a
              one-off static snapshot below to download files, or clone grouped{' '}
              <strong>Pick # of #</strong> pools into <strong>My Quizzes</strong>.
            </span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopyPracticeLink()}
            className="w-full justify-start gap-1.5 px-2.5 text-xs h-8 font-medium"
          >
            {copiedPractice ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="truncate">Copied Student Practice Link</span>
              </>
            ) : (
              <>
                <GraduationCap className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="truncate">Copy Student Practice Link</span>
              </>
            )}
          </Button>
        </div>

        {/* Static Snapshot Generator */}
        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]/40 p-2.5 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Static Snapshot (Non-Adaptive)
          </div>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Static snapshot length"
              value={snapshotLength}
              onChange={(e) => setSnapshotLength(Number(e.target.value))}
              className="h-8 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              {cfg.presets.map((p) => (
                <option key={p.id} value={p.questionCount}>
                  {p.questionCount} Qs
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!manifest || snapshotLoading}
              onClick={() => void handleGenerateSnapshot()}
              className="h-8 flex-1 text-xs gap-1.5"
            >
              {snapshotLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Shuffle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">Generate Snapshot</span>
            </Button>
          </div>

          {snapshotLoading && snapshotProgress && (
            <div className="text-[10px] text-[var(--text-secondary)] tabular-nums">
              Loading shards ({snapshotProgress.loaded} / {snapshotProgress.total})...
            </div>
          )}

          {onCloneStaticCopy && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={cloning || (!manifest && snapshotQuestions.length === 0)}
              onClick={() => void handleCloneClick()}
              className="w-full h-8 text-xs gap-1.5"
            >
              {cloning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              Clone to My Quizzes
            </Button>
          )}
        </div>

        {/* File Export Formats (enabled once static snapshot is generated) */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            LMS &amp; QTI {snapshotQuestions.length === 0 && '(Generate Snapshot First)'}
          </div>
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
            Documents &amp; Print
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
      </OverflowBlurScrollArea>
    </Card>
  );
}

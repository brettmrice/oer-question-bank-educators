import React from 'react';
import {
  Download,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Printer,
  Shuffle,
} from 'lucide-react';
import { Button, Checkbox } from '@/components/ui/primitives';
import { useQuizFileExporters } from '@/hooks/useQuizFileExporters';
import type { QuizStructure } from '@/lib/quizStructure';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface QuizExportButtonsProps {
  title: string;
  description?: string;
  questions: QuestionRecord[];
  manifest?: ManifestData | null;
  customPoints?: Record<string, number>;
  structure?: QuizStructure;
  disabled?: boolean;
  onNotice?: (message: string) => void;
}

export function QuizExportButtons({
  title,
  description = '',
  questions,
  manifest = null,
  customPoints = {},
  structure,
  disabled = false,
  onNotice,
}: QuizExportButtonsProps): React.ReactElement {
  const {
    includeAnswerKey,
    setIncludeAnswerKey,
    exportMode,
    setExportMode,
    busyFormat,
    hasGroups,
    isDisabled,
    handleD2LPackage,
    handleD2L,
    handleAiken,
    handleQti12,
    handleQti21,
    handleDocx,
    handleMarkdown,
    handleHtml,
  } = useQuizFileExporters({
    title,
    description,
    questions,
    manifest,
    customPoints,
    structure,
    disabled,
    onNotice,
  });

  return (
    <div className="space-y-3">
      {hasGroups && (
        <div className="rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 p-2.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
              <Shuffle className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Group Pool Mode (Word / HTML / MD / CSV / Aiken)
            </span>
            <div
              role="group"
              aria-label="Group export mode"
              className="inline-flex rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={exportMode === 'full_pool'}
                onClick={() => setExportMode('full_pool')}
                className={cn(
                  'rounded px-2 py-0.5 text-[11px] font-medium transition cursor-pointer',
                  exportMode === 'full_pool'
                    ? 'bg-indigo-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                Full Pool (All Variants)
              </button>
              <button
                type="button"
                aria-pressed={exportMode === 'drawn_form'}
                onClick={() => setExportMode('drawn_form')}
                className={cn(
                  'rounded px-2 py-0.5 text-[11px] font-medium transition cursor-pointer',
                  exportMode === 'drawn_form'
                    ? 'bg-indigo-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                Drawn Form (Random Sample)
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            QTI 1.2, QTI 2.1, and D2L Brightspace Package (.zip) always preserve native Sections and
            random Question Pools.
          </p>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleD2LPackage}>
          <FileArchive className="h-3.5 w-3.5 text-emerald-700" />
          {busyFormat === 'd2lpkg'
            ? 'Zipping D2L Package...'
            : 'D2L Brightspace Package (.zip)'}
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleD2L}>
          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
          D2L Brightspace (.csv)
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleDocx}>
          <FileText className="h-3.5 w-3.5 text-blue-600" />
          {busyFormat === 'docx' ? 'Building .docx...' : 'Word Exam + Key (.docx)'}
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleQti12}>
          <FileCode className="h-3.5 w-3.5 text-indigo-600" />
          {busyFormat === 'qti12' ? 'Zipping QTI 1.2...' : 'IMS QTI 1.2 (.zip)'}
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleQti21}>
          <FileCode className="h-3.5 w-3.5 text-violet-600" />
          {busyFormat === 'qti21' ? 'Zipping QTI 2.1...' : 'IMS QTI 2.1 (.zip)'}
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleAiken}>
          <Download className="h-3.5 w-3.5 text-amber-600" />
          Aiken Format (.txt)
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleHtml}>
          <Printer className="h-3.5 w-3.5 text-slate-700" />
          Printable HTML
        </Button>
        <Button variant="outline" size="sm" disabled={isDisabled} onClick={handleMarkdown}>
          <FileText className="h-3.5 w-3.5 text-slate-600" />
          Printable Markdown (.md)
        </Button>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
        <Checkbox
          checked={includeAnswerKey}
          onChange={(e) => setIncludeAnswerKey(e.target.checked)}
        />
        <span>Include Answer Key &amp; Rationales in Printable HTML / Markdown exports</span>
      </label>
    </div>
  );
}

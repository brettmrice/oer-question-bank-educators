import { useState } from 'react';
import { trackGaEvent } from '@/lib/googleAnalytics';
import { trackTelemetryEvent } from '@/lib/telemetry';
import {
  sanitizeFilename,
  triggerBlobDownload,
  triggerTextDownload,
} from '@/lib/exporters/download';
import { materializeQuizStructureForDelivery } from '@/lib/poolGroupSampler';
import {
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

export type QuizExportMode = 'full_pool' | 'drawn_form';
export type LmsPoolMultiplier = 1 | 2 | 3 | 5;

export interface UseQuizFileExportersOptions {
  title: string;
  description?: string;
  questions: QuestionRecord[];
  customPoints?: Record<string, number>;
  structure?: QuizStructure;
  manifest?: ManifestData | null;
  onNotice?: (msg: string) => void;
  disabled?: boolean;
}

export interface UseQuizFileExportersResult {
  includeAnswerKey: boolean;
  setIncludeAnswerKey: (value: boolean) => void;
  exportMode: QuizExportMode;
  setExportMode: (mode: QuizExportMode) => void;
  lmsPoolMultiplier: LmsPoolMultiplier;
  setLmsPoolMultiplier: (value: LmsPoolMultiplier) => void;
  busyFormat: string | null;
  hasGroups: boolean;
  hasPoolGroups: boolean;
  baseName: string;
  isDisabled: boolean;
  handleD2LPackage: () => Promise<void>;
  handleD2L: () => Promise<void>;
  handleAiken: () => Promise<void>;
  handleQti12: () => Promise<void>;
  handleQti21: () => Promise<void>;
  handleDocx: () => Promise<void>;
  handleMarkdown: () => Promise<void>;
  handleHtml: () => Promise<void>;
}

/**
 * Shared state and download handlers for all 8 quiz export formats (LMS, Word, HTML, Markdown).
 */
export function useQuizFileExporters({
  title,
  description = '',
  questions,
  customPoints = {},
  structure,
  manifest = null,
  onNotice,
  disabled = false,
}: UseQuizFileExportersOptions): UseQuizFileExportersResult {
  const [includeAnswerKey, setIncludeAnswerKey] = useState(true);
  const [exportMode, setExportMode] = useState<QuizExportMode>('full_pool');
  const [lmsPoolMultiplier, setLmsPoolMultiplier] = useState<LmsPoolMultiplier>(3);
  const [busyFormat, setBusyFormat] = useState<string | null>(null);

  const { hasGroups, hasSections } = hasQuizSectionsOrGroups(structure);
  const hasPoolGroups = hasPoolBackedGroups(structure);
  const baseName = sanitizeFilename(title);
  const isDisabled =
    disabled ||
    (!hasPoolGroups && questions.length === 0) ||
    (hasPoolGroups && !manifest) ||
    busyFormat !== null;

  const resolveExportInputs = async (
    kind: 'lms_pool' | 'drawn',
  ): Promise<{ questions: QuestionRecord[]; structure?: QuizStructure }> => {
    if (!hasPoolGroups) {
      return { questions, structure };
    }
    if (!manifest) {
      throw new Error('Question bank manifest is required to sample pool-backed groups.');
    }
    return materializeQuizStructureForDelivery(
      manifest,
      { questionIds: questions.map((q) => q.id), structure },
      questions,
      { mode: kind, lmsPoolMultiplier },
    );
  };

  const runExport = async (formatKey: string, task: () => Promise<void>) => {
    setBusyFormat(formatKey);
    const startedAt = Date.now();
    try {
      await task();
      trackGaEvent('quiz_export', {
        format: formatKey,
        question_count: questions.length,
      });
      trackTelemetryEvent('workflow', 'quiz_export', {
        format: formatKey,
        exportMode,
        includeAnswerKey,
        questionCount: questions.length,
        durationMs: Date.now() - startedAt,
        hasGroups,
        hasPoolGroups,
      });
    } catch (err) {
      trackTelemetryEvent('friction', 'quiz_export_failed', {
        format: formatKey,
        errorName: err instanceof Error ? err.name : 'Error',
      });
      onNotice?.(
        err instanceof Error ? `Export failed: ${err.message}` : 'Failed to export quiz.',
      );
    } finally {
      setBusyFormat(null);
    }
  };

  const handleD2LPackage = () =>
    runExport('d2lpkg', async () => {
      const [resolved, { buildD2LPackageZip }] = await Promise.all([
        resolveExportInputs('lms_pool'),
        import('@/lib/exporters/exportD2LPackage'),
      ]);
      const blob = await buildD2LPackageZip(
        title,
        description,
        resolved.questions,
        customPoints,
        resolved.structure,
      );
      triggerBlobDownload(blob, `${baseName}_D2L_Package.zip`);
    });

  const handleD2L = () =>
    runExport('d2lcsv', async () => {
      const [resolved, { buildD2LCsv }] = await Promise.all([
        resolveExportInputs('drawn'),
        import('@/lib/exporters/exportD2L'),
      ]);
      const csv = buildD2LCsv(resolved.questions, customPoints, {
        structure: resolved.structure,
        mode: hasPoolGroups ? 'drawn_form' : exportMode,
      });
      triggerTextDownload(csv, `${baseName}_D2L.csv`, 'text/csv;charset=utf-8');
    });

  const handleAiken = () =>
    runExport('aiken', async () => {
      const [resolved, { buildAikenText }] = await Promise.all([
        resolveExportInputs('drawn'),
        import('@/lib/exporters/exportAiken'),
      ]);
      let targetQuestions = resolved.questions;
      const effectiveMode = hasPoolGroups ? 'drawn_form' : exportMode;
      if (resolved.structure && (hasGroups || hasSections)) {
        const norm = normalizeQuizStructure(
          resolved.questions.map((q) => q.id),
          resolved.structure,
        );
        const qById = new Map(resolved.questions.map((q) => [q.id, q]));
        targetQuestions =
          effectiveMode === 'drawn_form'
            ? sampleQuizForDelivery(norm, qById, customPoints).questions.map(
                (item) => item.question,
              )
            : norm.items.flatMap((entry) => {
                if (entry.type === 'question') {
                  const q = qById.get(entry.questionId);
                  return q ? [q] : [];
                }
                if (entry.type === 'group') {
                  return entry.questionIds
                    .map((id) => qById.get(id))
                    .filter((q): q is QuestionRecord => Boolean(q));
                }
                return entry.items.flatMap((child) => {
                  if (child.type === 'question') {
                    const q = qById.get(child.questionId);
                    return q ? [q] : [];
                  }
                  return child.questionIds
                    .map((id) => qById.get(id))
                    .filter((q): q is QuestionRecord => Boolean(q));
                });
              });
      }
      const txt = buildAikenText(targetQuestions);
      triggerTextDownload(txt, `${baseName}_Aiken.txt`, 'text/plain;charset=utf-8');
    });

  const handleQti12 = () =>
    runExport('qti12', async () => {
      const [resolved, { buildQti12Zip }] = await Promise.all([
        resolveExportInputs('lms_pool'),
        import('@/lib/exporters/exportQTI'),
      ]);
      const blob = await buildQti12Zip(
        title,
        resolved.questions,
        customPoints,
        resolved.structure,
      );
      triggerBlobDownload(blob, `${baseName}_QTI_1.2.zip`);
    });

  const handleQti21 = () =>
    runExport('qti21', async () => {
      const [resolved, { buildQti21Zip }] = await Promise.all([
        resolveExportInputs('lms_pool'),
        import('@/lib/exporters/exportQTI'),
      ]);
      const blob = await buildQti21Zip(
        title,
        resolved.questions,
        customPoints,
        resolved.structure,
      );
      triggerBlobDownload(blob, `${baseName}_QTI_2.1.zip`);
    });

  const handleDocx = () =>
    runExport('docx', async () => {
      const [resolved, { buildDocxBlob }] = await Promise.all([
        resolveExportInputs('drawn'),
        import('@/lib/exporters/exportDocx'),
      ]);
      const blob = await buildDocxBlob(title, description, resolved.questions, customPoints, {
        structure: resolved.structure,
        mode: hasPoolGroups ? 'drawn_form' : exportMode,
      });
      triggerBlobDownload(blob, `${baseName}.docx`);
    });

  const handleMarkdown = () =>
    runExport('md', async () => {
      const [resolved, { buildPrintableMarkdown }] = await Promise.all([
        resolveExportInputs('drawn'),
        import('@/lib/exporters/exportPrintable'),
      ]);
      const md = buildPrintableMarkdown(
        title,
        resolved.questions,
        customPoints,
        includeAnswerKey,
        {
          structure: resolved.structure,
          mode: hasPoolGroups ? 'drawn_form' : exportMode,
        },
      );
      triggerTextDownload(md, `${baseName}.md`, 'text/markdown;charset=utf-8');
    });

  const handleHtml = () =>
    runExport('html', async () => {
      const [resolved, { buildPrintableHtml }] = await Promise.all([
        resolveExportInputs('drawn'),
        import('@/lib/exporters/exportPrintable'),
      ]);
      const html = buildPrintableHtml(
        title,
        resolved.questions,
        customPoints,
        includeAnswerKey,
        {
          structure: resolved.structure,
          mode: hasPoolGroups ? 'drawn_form' : exportMode,
        },
      );
      triggerTextDownload(html, `${baseName}_printable.html`, 'text/html;charset=utf-8');
    });

  return {
    includeAnswerKey,
    setIncludeAnswerKey,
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
    handleD2L,
    handleAiken,
    handleQti12,
    handleQti21,
    handleDocx,
    handleMarkdown,
    handleHtml,
  };
}

import { escapeCsvCell } from '@/lib/formattedText';
import {
  computeQuizNumbering,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

export interface D2LCsvExportOptions {
  structure?: QuizStructure;
  mode?: 'full_pool' | 'drawn_form';
  rng?: () => number;
}

function csvRow5(
  c1: string | number,
  c2: string | number = '',
  c3: string | number = '',
  c4: string | number = '',
  c5: string | number = '',
): string {
  return [escapeCsvCell(c1), escapeCsvCell(c2), escapeCsvCell(c3), escapeCsvCell(c4), escapeCsvCell(c5)].join(',');
}

export function buildD2LCsv(
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  options?: D2LCsvExportOptions,
): string {
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(options?.structure);
  const isStructured = Boolean(options?.structure && (hasSections || hasGroups));

  let rowsToExport: Array<{ question: QuestionRecord; points: number; prefix?: string }> =
    questions.map((q) => ({ question: q, points: customPoints[q.id] ?? 1 }));

  if (isStructured) {
    const norm = normalizeQuizStructure(
      questions.map((q) => q.id),
      options!.structure,
    );
    const qById = new Map(questions.map((q) => [q.id, q]));
    const sectionTitlesById = new Map<string, string>();
    const groupTitlesById = new Map<string, string>();
    for (const item of norm.items) {
      if (item.type === 'section') {
        sectionTitlesById.set(item.id, item.title);
        for (const child of item.items) {
          if (child.type === 'group') {
            groupTitlesById.set(child.id, child.title || 'Pool');
          }
        }
      } else if (item.type === 'group') {
        groupTitlesById.set(item.id, item.title || 'Pool');
      }
    }
    const numbering = computeQuizNumbering(norm);

    if (options?.mode === 'drawn_form') {
      const sampled = sampleQuizForDelivery(norm, qById, customPoints, options.rng);
      rowsToExport = sampled.sections.flatMap((sec) =>
        sec.items.map((item) => {
          const tags: string[] = [];
          if (sec.title) tags.push(sec.title);
          if (item.poolMeta) {
            tags.push(item.poolMeta.groupTitle || `Pool ${item.displayLabel}`);
          }
          return {
            question: item.question,
            points: item.points,
            prefix: tags.length > 0 ? `[${tags.join(' | ')}] ` : undefined,
          };
        }),
      );
    } else {
      rowsToExport = norm.items.flatMap((item) => {
        if (item.type === 'question') {
          const q = qById.get(item.questionId);
          return q ? [{ question: q, points: customPoints[q.id] ?? 1 }] : [];
        }
        if (item.type === 'group') {
          const gLabel =
            item.title || `Pool ${numbering.byGroupId[item.id]?.slotLabel ?? ''}`.trim();
          const pts = item.points ?? 1;
          return item.questionIds
            .map((qid) => qById.get(qid))
            .filter((q): q is QuestionRecord => Boolean(q))
            .map((q) => ({ question: q, points: pts, prefix: `[${gLabel}] ` }));
        }
        return item.items.flatMap((child) => {
          if (child.type === 'question') {
            const q = qById.get(child.questionId);
            return q
              ? [{ question: q, points: customPoints[q.id] ?? 1, prefix: `[${item.title}] ` }]
              : [];
          }
          const gLabel =
            child.title || `Pool ${numbering.byGroupId[child.id]?.slotLabel ?? ''}`.trim();
          const pts = child.points ?? 1;
          return child.questionIds
            .map((qid) => qById.get(qid))
            .filter((q): q is QuestionRecord => Boolean(q))
            .map((q) => ({
              question: q,
              points: pts,
              prefix: `[${item.title} | ${gLabel}] `,
            }));
        });
      });
    }
  }

  const lines: string[] = [];

  for (let i = 0; i < rowsToExport.length; i++) {
    const { question: q, points: pts, prefix } = rowsToExport[i];
    const title = `${prefix ?? ''}${q.bloomLevel}-${q.leafTopic}-${String(i + 1).padStart(2, '0')}`;

    const safePts =
      typeof pts === 'number' && Number.isFinite(pts) && pts > 0 && pts <= 1000 ? pts : 1;
    const safeDifficulty =
      typeof q.difficulty === 'number' && Number.isFinite(q.difficulty)
        ? Math.min(10, Math.max(1, Math.round(q.difficulty)))
        : 5;

    const qType = (q.questionType || 'MC').toUpperCase();
    lines.push(csvRow5('NewQuestion', qType));
    lines.push(csvRow5('ID', q.displayId || q.id));
    lines.push(csvRow5('Title', title));
    lines.push(csvRow5('QuestionText', q.questionText));
    lines.push(csvRow5('Points', safePts));
    lines.push(csvRow5('Difficulty', safeDifficulty));
    lines.push(csvRow5('Image'));

    if (qType === 'TF') {
      const trueOpt = q.options.find((o) => /^true$/i.test(o.text.trim())) ?? q.options[0];
      const falseOpt = q.options.find((o) => /^false$/i.test(o.text.trim())) ?? q.options[1];
      lines.push(csvRow5('TRUE', trueOpt?.weight ?? 0, trueOpt?.feedback ?? ''));
      lines.push(csvRow5('FALSE', falseOpt?.weight ?? 0, falseOpt?.feedback ?? ''));
    } else if (qType === 'MS') {
      lines.push(csvRow5('Scoring', 'RightAnswers'));
      for (const opt of q.options) {
        lines.push(csvRow5('Option', opt.weight > 0 ? 1 : 0, opt.text, '', opt.feedback));
      }
    } else {
      for (const opt of q.options) {
        lines.push(csvRow5('Option', opt.weight, opt.text, '', opt.feedback));
      }
    }

    lines.push(csvRow5('Hint', q.hint));
    lines.push(csvRow5('Feedback'));
  }

  return lines.join('\r\n') + (lines.length > 0 ? '\r\n' : '');
}

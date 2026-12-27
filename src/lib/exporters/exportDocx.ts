import {
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { flattenFormattedRuns, stripXmlIllegalChars } from '@/lib/formattedText';

function buildFormattedTextRuns(
  text: string,
  defaults?: { size?: number; italics?: boolean },
): TextRun[] {
  const tokens = flattenFormattedRuns(stripXmlIllegalChars(text));
  if (tokens.length === 0) return [new TextRun({ text: '' })];
  const runs: TextRun[] = [];
  for (const tok of tokens) {
    const lines = tok.text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      runs.push(
        new TextRun({
          text: stripXmlIllegalChars(line),
          bold: tok.bold,
          italics: tok.italic || defaults?.italics,
          size: defaults?.size,
          font: tok.code ? 'Consolas' : undefined,
          break: idx > 0 ? 1 : undefined,
        }),
      );
    });
  }
  return runs;
}
import {
  buildFullPoolDelivery,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
  type SampledQuestionItem,
} from '@/lib/quizStructure';
import { formatAscpBreadcrumb, formatDisciplineName } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface StructuredExportOptions {
  structure?: QuizStructure;
  mode?: 'full_pool' | 'drawn_form';
  rng?: () => number;
}

export async function buildDocxBlob(
  title: string,
  description: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  options?: StructuredExportOptions,
): Promise<Blob> {
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(options?.structure);
  const isStructured = Boolean(options?.structure && (hasSections || hasGroups));
  const mode = options?.mode ?? 'full_pool';

  const qById = new Map(questions.map((q) => [q.id, q]));
  const delivery = isStructured
    ? (() => {
        const norm = normalizeQuizStructure(
          questions.map((q) => q.id),
          options!.structure,
        );
        return mode === 'drawn_form'
          ? sampleQuizForDelivery(norm, qById, customPoints, options?.rng)
          : buildFullPoolDelivery(norm, qById, customPoints);
      })()
    : null;

  const activeItems: SampledQuestionItem[] = delivery
    ? delivery.questions
    : questions.map((q, idx) => ({
        question: q,
        displayNumber: idx + 1,
        displayLabel: String(idx + 1),
        points: customPoints[q.id] ?? 1,
      }));

  const statsItems =
    delivery && mode === 'full_pool'
      ? sampleQuizForDelivery(
          normalizeQuizStructure(
            questions.map((q) => q.id),
            options!.structure,
          ),
          qById,
          customPoints,
          options?.rng,
        ).questions
      : activeItems;

  const totalPts = statsItems.reduce((sum, item) => sum + item.points, 0);
  const estMinutes = Math.max(
    statsItems.length > 0 ? 1 : 0,
    Math.round(
      statsItems.reduce(
        (sum, item) =>
          sum +
          (item.question.bloomLevel === 'AP' || item.question.bloomLevel === 'AN' ? 1.5 : 1.0),
        0,
      ),
    ),
  );

  const discCounts = new Map<string, { name: string; count: number }>();
  for (const item of activeItems) {
    const q = item.question;
    const existing = discCounts.get(q.disciplineCode);
    if (existing) {
      existing.count += 1;
    } else {
      discCounts.set(q.disciplineCode, { name: formatDisciplineName(q.disciplineName), count: 1 });
    }
  }

  const summaryRows = [
    new TableRow({
      children: [
        new TableCell({
          width: { size: 55, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: [new TextRun({ text: 'Discipline', bold: true })] })],
        }),
        new TableCell({
          width: { size: 22, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: [new TextRun({ text: 'Questions', bold: true })] })],
        }),
        new TableCell({
          width: { size: 23, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: [new TextRun({ text: 'Share (%)', bold: true })] })],
        }),
      ],
    }),
    ...Array.from(discCounts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, info]) => {
        const pct =
          activeItems.length > 0 ? ((info.count / activeItems.length) * 100).toFixed(1) : '0.0';
        return new TableRow({
          children: [
            new TableCell({
              children: [new Paragraph(`${code} — ${info.name}`)],
            }),
            new TableCell({
              children: [new Paragraph(String(info.count))],
            }),
            new TableCell({
              children: [new Paragraph(`${pct}%`)],
            }),
          ],
        });
      }),
  ];

  const countSummaryText =
    delivery && hasGroups && mode === 'full_pool'
      ? `${delivery.totalDelivered} Delivered (${delivery.totalPool} Pool)`
      : `${activeItems.length} Questions`;

  const safeTitle = stripXmlIllegalChars(title);
  const safeDescription = stripXmlIllegalChars(description);

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: safeTitle, bold: true })],
    }),
    ...(safeDescription
      ? [
          new Paragraph({
            spacing: { after: 120 },
            children: [new TextRun({ text: safeDescription, italics: true })],
          }),
        ]
      : []),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `MLS OER Question Bank (CC0 1.0 Public Domain) • ${countSummaryText} • ${totalPts} Total Points • Est. ${estMinutes} min`,
          size: 20,
          color: '475569',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: summaryRows,
    }),
    new Paragraph({
      spacing: { before: 280, after: 120 },
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: 'Student Assessment', bold: true })],
    }),
  ];

  const pushQuestionParagraphs = (item: SampledQuestionItem) => {
    const q = item.question;
    const pts =
      typeof item.points === 'number' && Number.isFinite(item.points) && item.points > 0 && item.points <= 1000
        ? item.points
        : 1;
    children.push(
      new Paragraph({
        spacing: { before: 180, after: 60 },
        children: [
          new TextRun({ text: `${item.displayLabel}. `, bold: true }),
          new TextRun({
            text: `(${pts} pt${pts === 1 ? '' : 's'}) `,
            italics: true,
            color: '475569',
          }),
          ...buildFormattedTextRuns(q.questionText),
        ],
      }),
    );
    for (const opt of q.options) {
      children.push(
        new Paragraph({
          indent: { left: 360 },
          spacing: { after: 40 },
          children: [
            new TextRun({ text: `${opt.label}) `, bold: true }),
            ...buildFormattedTextRuns(opt.text),
          ],
        }),
      );
    }
  };

  if (delivery) {
    for (const sec of delivery.sections) {
      if (sec.title) {
        children.push(
          new Paragraph({
            spacing: { before: 240, after: 60 },
            heading: HeadingLevel.HEADING_3,
            children: [new TextRun({ text: stripXmlIllegalChars(sec.title), bold: true })],
          }),
        );
        if (sec.description) {
          children.push(
            new Paragraph({
              spacing: { after: 100 },
              children: [
                new TextRun({
                  text: stripXmlIllegalChars(sec.description),
                  italics: true,
                  color: '475569',
                }),
              ],
            }),
          );
        }
      }
      if (mode === 'full_pool' && sec.entries) {
        for (const entry of sec.entries) {
          if (entry.kind === 'question') {
            pushQuestionParagraphs(entry.item);
          } else {
            const g = entry.group;
            const gLabel = g.groupTitle
              ? `Question ${g.slotLabel} — ${g.groupTitle} (Random Pool: Pick ${g.pickCount} of ${g.poolSize}, ${g.points} pt${g.points === 1 ? '' : 's'} each)`
              : `Question ${g.slotLabel} — Random Pool: Pick ${g.pickCount} of ${g.poolSize} (${g.points} pt${g.points === 1 ? '' : 's'} each)`;
            children.push(
              new Paragraph({
                spacing: { before: 200, after: 40 },
                children: [
                  new TextRun({
                    text: stripXmlIllegalChars(gLabel),
                    bold: true,
                    color: '3730A3',
                  }),
                ],
              }),
            );
            for (const gItem of g.items) {
              pushQuestionParagraphs(gItem);
            }
          }
        }
      } else {
        for (const item of sec.items) {
          pushQuestionParagraphs(item);
        }
      }
    }
  } else {
    for (const item of activeItems) {
      pushQuestionParagraphs(item);
    }
  }

  // Page break before Educator Answer Key & Rationales
  children.push(
    new Paragraph({
      children: [new PageBreak()],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { after: 160 },
      children: [new TextRun({ text: 'Educator Answer Key & Rationales', bold: true })],
    }),
  );

  for (const item of activeItems) {
    const q = item.question;
    const correct =
      q.options.reduce<QuestionRecord['options'][number] | undefined>(
        (best, o) => (o.weight > (best?.weight ?? 0) ? o : best),
        undefined,
      ) ?? q.options[0];
    const safeDisplayId = stripXmlIllegalChars(q.displayId);
    const safeId = stripXmlIllegalChars(q.id);
    const safeBloom = stripXmlIllegalChars(q.bloomLevel);
    const safeAscpPath = stripXmlIllegalChars(formatAscpBreadcrumb(q.ascpPath));
    children.push(
      new Paragraph({
        spacing: { before: 160, after: 40 },
        children: [
          new TextRun({
            text: `${item.displayLabel}. Answer: ${stripXmlIllegalChars(correct?.label ?? 'A')} `,
            bold: true,
          }),
          new TextRun({
            text: `(${safeDisplayId} • ${safeId} • ${safeBloom} • Diff ${typeof q.difficulty === 'number' && Number.isFinite(q.difficulty) ? Math.min(10, Math.max(1, Math.round(q.difficulty))) : 5}/10)`,
            size: 18,
            color: '475569',
          }),
        ],
      }),
      new Paragraph({
        indent: { left: 240 },
        spacing: { after: 40 },
        children: [
          new TextRun({ text: `Topic Path: ${safeAscpPath}`, size: 18, color: '475569' }),
        ],
      }),
    );

    if (q.objective) {
      children.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { after: 40 },
          children: [
            new TextRun({ text: 'Objective: ', bold: true, size: 18 }),
            new TextRun({ text: stripXmlIllegalChars(q.objective), size: 18 }),
          ],
        }),
      );
    }

    for (const opt of q.options) {
      if (!opt.feedback) continue;
      children.push(
        new Paragraph({
          indent: { left: 360 },
          spacing: { after: 30 },
          children: [
            new TextRun({
              text: `${stripXmlIllegalChars(opt.label)}) `,
              bold: opt.weight > 0,
              size: 18,
            }),
            ...buildFormattedTextRuns(opt.feedback, { size: 18 }),
          ],
        }),
      );
    }

    if (q.hint) {
      children.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { after: 60 },
          children: [
            new TextRun({ text: 'Hint: ', bold: true, size: 18 }),
            ...buildFormattedTextRuns(q.hint, { italics: true, size: 18 }),
          ],
        }),
      );
    }
  }

  const doc = new Document({
    title: safeTitle,
    description: safeDescription,
    sections: [{ children }],
  });

  return Packer.toBlob(doc);
}

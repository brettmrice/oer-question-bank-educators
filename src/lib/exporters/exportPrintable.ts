import { formatMarkdownToHtml } from '@/lib/formattedText';
import {
  buildFullPoolDelivery,
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  sampleQuizForDelivery,
  type QuizStructure,
  type SampledQuestionItem,
} from '@/lib/quizStructure';
import { formatAscpBreadcrumb } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface PrintableExportOptions {
  structure?: QuizStructure;
  mode?: 'full_pool' | 'drawn_form';
  rng?: () => number;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafePoints(pts: unknown, fallback = 1): number {
  return typeof pts === 'number' && Number.isFinite(pts) && pts > 0 && pts <= 1000 ? pts : fallback;
}

function toSafeDifficulty(difficulty: unknown, fallback = 5): number {
  return typeof difficulty === 'number' && Number.isFinite(difficulty)
    ? Math.min(10, Math.max(1, Math.round(difficulty)))
    : fallback;
}

function resolvePrintableDelivery(
  questions: QuestionRecord[],
  customPoints: Record<string, number>,
  options?: PrintableExportOptions,
) {
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(options?.structure);
  const isStructured = Boolean(options?.structure && (hasSections || hasGroups));
  const mode = options?.mode ?? 'full_pool';
  const qById = new Map(questions.map((q) => [q.id, q]));

  if (!isStructured) {
    const items: SampledQuestionItem[] = questions.map((q, idx) => ({
      question: q,
      displayNumber: idx + 1,
      displayLabel: String(idx + 1),
      points: toSafePoints(customPoints[q.id], 1),
    }));
    return {
      isStructured: false,
      hasGroups: false,
      mode,
      delivery: null,
      items,
      totalPts: items.reduce((sum, i) => sum + toSafePoints(i.points, 1), 0),
    };
  }

  const norm = normalizeQuizStructure(
    questions.map((q) => q.id),
    options!.structure,
  );
  const delivery =
    mode === 'drawn_form'
      ? sampleQuizForDelivery(norm, qById, customPoints, options?.rng)
      : buildFullPoolDelivery(norm, qById, customPoints);
  const sampledForPoints =
    mode === 'drawn_form'
      ? delivery
      : sampleQuizForDelivery(norm, qById, customPoints);

  return {
    isStructured: true,
    hasGroups,
    mode,
    delivery,
    items: delivery.questions,
    totalPts: sampledForPoints.questions.reduce((sum, i) => sum + toSafePoints(i.points, 1), 0),
  };
}

export function buildPrintableMarkdown(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  includeAnswerKey = true,
  options?: PrintableExportOptions,
): string {
  const resolved = resolvePrintableDelivery(questions, customPoints, options);
  const countLabel =
    resolved.delivery && resolved.hasGroups && resolved.mode === 'full_pool'
      ? `${resolved.delivery.totalDelivered} Delivered (${resolved.delivery.totalPool} Pool)`
      : String(resolved.items.length);

  const lines: string[] = [
    `# ${title}`,
    '',
    `> **License:** CC0 1.0 Public Domain Dedication | **Questions:** ${countLabel} | **Total Points:** ${resolved.totalPts}`,
    '',
    '---',
    '',
  ];

  const pushItem = (item: SampledQuestionItem) => {
    const q = item.question;
    const pts = item.points;
    lines.push(`**${item.displayLabel}.** *(${pts} pt${pts === 1 ? '' : 's'})* ${q.questionText}`);
    lines.push('');
    for (const opt of q.options) {
      lines.push(`- **${opt.label})** ${opt.text}`);
    }
    lines.push('');
  };

  if (resolved.delivery) {
    for (const sec of resolved.delivery.sections) {
      if (sec.title) {
        lines.push(`## ${sec.title}`, '');
        if (sec.description) lines.push(`*${sec.description}*`, '');
      }
      if (resolved.mode === 'full_pool' && sec.entries) {
        for (const entry of sec.entries) {
          if (entry.kind === 'question') {
            pushItem(entry.item);
          } else {
            const g = entry.group;
            const label = g.groupTitle
              ? `Question ${g.slotLabel} — ${g.groupTitle} (Random Pool: Pick ${g.pickCount} of ${g.poolSize}, ${g.points} pt${g.points === 1 ? '' : 's'} each)`
              : `Question ${g.slotLabel} — Random Pool: Pick ${g.pickCount} of ${g.poolSize} (${g.points} pt${g.points === 1 ? '' : 's'} each)`;
            lines.push(`> **${label}**`, '');
            for (const gi of g.items) pushItem(gi);
          }
        }
      } else {
        for (const item of sec.items) pushItem(item);
      }
    }
  } else {
    for (const item of resolved.items) pushItem(item);
  }

  if (includeAnswerKey) {
    lines.push('---', '', '## Answer Key & Educator Rationales', '');
    for (const item of resolved.items) {
      const q = item.question;
      const correct = q.options.find((o) => o.weight === 100) ?? q.options[0];
      lines.push(
        `### ${item.displayLabel}. Answer: ${correct?.label ?? 'A'} (${q.displayId} • ${q.id})`,
      );
      lines.push(`- **Topic Path:** ${formatAscpBreadcrumb(q.ascpPath)}`);
      lines.push(`- **Bloom's / Difficulty:** ${q.bloomLevel} / ${q.difficulty}/10`);
      if (q.objective) lines.push(`- **Objective:** ${q.objective}`);
      for (const opt of q.options) {
        if (opt.feedback) {
          lines.push(`  - **${opt.label})** ${opt.feedback}`);
        }
      }
      if (q.hint) lines.push(`- **Hint:** ${q.hint}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function buildPrintableHtml(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  includeAnswerKey = true,
  options?: PrintableExportOptions,
): string {
  const resolved = resolvePrintableDelivery(questions, customPoints, options);
  const countLabel =
    resolved.delivery && resolved.hasGroups && resolved.mode === 'full_pool'
      ? `${resolved.delivery.totalDelivered} Delivered (${resolved.delivery.totalPool} Pool) Questions`
      : `${resolved.items.length} Questions`;

  const renderQuestionHtml = (item: SampledQuestionItem) => {
    const q = item.question;
    const pts = toSafePoints(item.points, 1);
    const opts = q.options
      .map(
        (o) =>
          `<li><strong>${escapeHtml(o.label)})</strong> ${formatMarkdownToHtml(o.text)}</li>`,
      )
      .join('');
    return `
        <article class="question">
          <p class="stem"><strong>${escapeHtml(item.displayLabel)}.</strong> <span class="pts">(${pts} pt${pts === 1 ? '' : 's'})</span> ${formatMarkdownToHtml(q.questionText)}</p>
          <ul class="options">${opts}</ul>
        </article>`;
  };

  const questionsHtml = resolved.delivery
    ? resolved.delivery.sections
        .map((sec) => {
          const secHeader = sec.title
            ? `<div class="quiz-section-header"><h2>${escapeHtml(sec.title)}</h2>${sec.description ? `<p class="section-desc">${escapeHtml(sec.description)}</p>` : ''}</div>`
            : '';
          const body =
            resolved.mode === 'full_pool' && sec.entries
              ? sec.entries
                  .map((entry) => {
                    if (entry.kind === 'question') {
                      return renderQuestionHtml(entry.item);
                    }
                    const g = entry.group;
                    const gTitle = g.groupTitle ? ` — ${escapeHtml(g.groupTitle)}` : '';
                    return `<div class="group-pool">
                      <div class="group-header">Question ${escapeHtml(g.slotLabel)}${gTitle} • Random Pool: Pick ${g.pickCount} of ${g.poolSize} (${g.points} pt${g.points === 1 ? '' : 's'} each)</div>
                      ${g.items.map(renderQuestionHtml).join('\n')}
                    </div>`;
                  })
                  .join('\n')
              : sec.items.map(renderQuestionHtml).join('\n');
          return `<section class="quiz-section">${secHeader}${body}</section>`;
        })
        .join('\n')
    : resolved.items.map(renderQuestionHtml).join('\n');

  const keyHtml = includeAnswerKey
    ? `
      <section class="answer-key">
        <h2>Answer Key &amp; Educator Rationales</h2>
        ${resolved.items
          .map((item) => {
            const q = item.question;
            const correct = q.options.find((o) => o.weight === 100) ?? q.options[0];
            const fbs = q.options
              .filter((o) => o.feedback)
              .map(
                (o) =>
                  `<li><strong>${escapeHtml(o.label)})</strong> ${formatMarkdownToHtml(o.feedback)}</li>`,
              )
              .join('');
            return `
              <div class="key-item">
                <p><strong>${escapeHtml(item.displayLabel)}. Answer: ${escapeHtml(correct?.label ?? 'A')}</strong> — <code>${escapeHtml(q.displayId)}</code> (${escapeHtml(q.bloomLevel)}, Diff ${toSafeDifficulty(q.difficulty)}/10)</p>
                <p class="meta">${escapeHtml(formatAscpBreadcrumb(q.ascpPath))}</p>
                ${q.objective ? `<p class="meta"><strong>Objective:</strong> ${escapeHtml(q.objective)}</p>` : ''}
                <ul>${fbs}</ul>
                ${q.hint ? `<p class="meta"><strong>Hint:</strong> ${formatMarkdownToHtml(q.hint)}</p>` : ''}
              </div>`;
          })
          .join('\n')}
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)} — MLS OER</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 2rem auto; padding: 0 1.25rem; color: #0f172a; line-height: 1.5; }
    header { border-bottom: 2px solid #cbd5e1; padding-bottom: 0.75rem; margin-bottom: 1.5rem; }
    h1 { margin: 0 0 0.25rem; font-size: 1.5rem; }
    .subtitle { margin: 0; font-size: 0.85rem; color: #475569; }
    .quiz-section { margin-bottom: 1.5rem; }
    .quiz-section-header { border-left: 3px solid #6366f1; padding-left: 0.75rem; margin: 1.25rem 0 0.75rem; }
    .quiz-section-header h2 { margin: 0; font-size: 1.15rem; }
    .section-desc { margin: 0.2rem 0 0; font-size: 0.85rem; color: #475569; font-style: italic; }
    .group-pool { border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 0.75rem 1rem 0.25rem; margin-bottom: 1.25rem; background: #f8fafc; }
    .group-header { font-size: 0.8rem; font-weight: 700; color: #3730a3; margin-bottom: 0.75rem; }
    .question { margin-bottom: 1.25rem; break-inside: avoid; }
    .stem { margin: 0 0 0.4rem; }
    .pts { font-size: 0.85rem; color: #475569; }
    .options { list-style: none; padding-left: 1.25rem; margin: 0; }
    .options li { margin-bottom: 0.25rem; }
    .answer-key { page-break-before: always; border-top: 2px solid #cbd5e1; padding-top: 1.5rem; margin-top: 2rem; }
    .key-item { margin-bottom: 1rem; padding-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; break-inside: avoid; }
    .meta { font-size: 0.85rem; color: #475569; margin: 0.2rem 0; }
    @media print { body { margin: 0.5in; } }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(title)}</h1>
    <p class="subtitle">MLS OER Question Bank (CC0 1.0 Public Domain) • ${countLabel} • ${resolved.totalPts} Total Points</p>
  </header>
  ${questionsHtml}
  ${keyHtml}
</body>
</html>
`;
}

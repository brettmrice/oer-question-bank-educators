import { formatMarkdownToPlainText } from '@/lib/formattedText';
import type { QuestionRecord } from '@/types/question';

export function buildAikenText(questions: QuestionRecord[]): string {
  const blocks: string[] = [];

  for (const q of questions) {
    const stem = formatMarkdownToPlainText(q.questionText).replace(/\r?\n/g, ' ').trim();
    const normLabel = (raw: string | undefined, idx: number): string => {
      const clean = (raw ?? '').trim().toUpperCase();
      return /^[A-Z]$/.test(clean) ? clean : String.fromCharCode(65 + (idx % 26));
    };
    const optLines = q.options.map(
      (opt, idx) =>
        `${normLabel(opt.label, idx)}. ${formatMarkdownToPlainText(opt.text).replace(/\r?\n/g, ' ').trim()}`,
    );
    const positiveIndices = q.options
      .map((o, idx) => ({ idx, weight: Number.isFinite(o.weight) ? o.weight : 0 }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight);
    const bestIdx = positiveIndices[0]?.idx ?? 0;
    const answerLetter = q.options[bestIdx] ? normLabel(q.options[bestIdx].label, bestIdx) : 'A';
    blocks.push([stem, ...optLines, `ANSWER: ${answerLetter}`].join('\n'));
  }

  return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '');
}

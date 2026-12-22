export type FormattedToken =
  | { kind: 'text'; value: string }
  | { kind: 'bolditalic'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'italic'; value: string }
  | { kind: 'code'; value: string };

export type FormattedNode =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'bold'; children: FormattedNode[] }
  | { kind: 'italic'; children: FormattedNode[] }
  | { kind: 'bolditalic'; children: FormattedNode[] };

export interface FormattedRun {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
}

const MAX_INLINE_DEPTH = 4;

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
}

function pushText(nodes: FormattedNode[], value: string): void {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.kind === 'text') {
    last.value += value;
  } else {
    nodes.push({ kind: 'text', value });
  }
}

function parseSlice(
  text: string,
  start: number,
  end: number,
  depth: number,
  sharedNoBacktickUntil: { value: number },
): FormattedNode[] {
  const nodes: FormattedNode[] = [];
  // Memoize positions beyond which no matching closer of length 1, 2, or 3 exists.
  const noCloserUntil = [0, 0, 0, 0];
  let i = start;
  let textStart = start;

  const flushText = (until: number) => {
    if (until > textStart) {
      pushText(nodes, text.slice(textStart, until));
    }
  };

  while (i < end) {
    const ch = text[i];

    // 1. Backslash escape for *, `, and \
    if (ch === '\\' && i + 1 < end) {
      const next = text[i + 1];
      if (next === '*' || next === '`' || next === '\\') {
        flushText(i);
        pushText(nodes, next);
        i += 2;
        textStart = i;
        continue;
      }
    }

    // 2. Inline code span (`...`), single-line, non-empty, with O(N) dead-zone memoization
    if (ch === '`') {
      if (i >= sharedNoBacktickUntil.value) {
        let j = i + 1;
        let closeIdx = -1;
        while (j < end) {
          const c = text[j];
          if (c === '\n') {
            break;
          }
          if (c === '`') {
            if (j > i + 1) {
              closeIdx = j;
            }
            break;
          }
          j += 1;
        }
        if (closeIdx !== -1) {
          flushText(i);
          nodes.push({ kind: 'code', value: text.slice(i + 1, closeIdx) });
          i = closeIdx + 1;
          textStart = i;
          continue;
        }
        if (j >= end || text[j] === '\n') {
          sharedNoBacktickUntil.value = j;
        }
      }
      i += 1;
      continue;
    }

    // 3. Emphasis openers: *, **, *** (linear-time closer scan with non-whitespace boundaries)
    if (ch === '*' && depth < MAX_INLINE_DEPTH) {
      let runEnd = i;
      while (runEnd < end && text[runEnd] === '*') {
        runEnd += 1;
      }
      const runLen = runEnd - i;
      if (runLen >= 1 && runLen <= 3) {
        const afterOpener = runEnd < end ? text[runEnd] : '\n';
        if (!isWhitespaceChar(afterOpener) && i >= noCloserUntil[runLen]) {
          let scanLimit = end;
          if (runLen === 1) {
            const nl = text.indexOf('\n', runEnd);
            if (nl !== -1 && nl < scanLimit) scanLimit = nl;
          }

          let j = runEnd;
          let closeIdx = -1;
          while (j < scanLimit) {
            const c = text[j];
            if (c === '\\' && j + 1 < scanLimit) {
              j += 2;
              continue;
            }
            if (c === '`') {
              if (j >= sharedNoBacktickUntil.value) {
                let k = j + 1;
                let codeClose = -1;
                while (k < scanLimit) {
                  const ck = text[k];
                  if (ck === '\n') break;
                  if (ck === '`') {
                    if (k > j + 1) codeClose = k;
                    break;
                  }
                  k += 1;
                }
                if (codeClose !== -1) {
                  j = codeClose + 1;
                  continue;
                }
                if (k >= scanLimit || text[k] === '\n') {
                  sharedNoBacktickUntil.value = k;
                }
              }
              j += 1;
              continue;
            }
            if (c === '*') {
              let cEnd = j;
              while (cEnd < scanLimit && text[cEnd] === '*') {
                cEnd += 1;
              }
              const closeRun = cEnd - j;
              if (closeRun === runLen && j > runEnd && !isWhitespaceChar(text[j - 1])) {
                closeIdx = j;
                break;
              }
              j = cEnd;
              continue;
            }
            j += 1;
          }

          if (closeIdx !== -1) {
            flushText(i);
            const children = parseSlice(text, runEnd, closeIdx, depth + 1, sharedNoBacktickUntil);
            const kind =
              runLen === 3 ? 'bolditalic' : runLen === 2 ? 'bold' : 'italic';
            nodes.push({ kind, children });
            i = closeIdx + runLen;
            textStart = i;
            continue;
          }

          noCloserUntil[runLen] = scanLimit;
        }
      }
      i = runEnd;
      continue;
    }

    i += 1;
  }

  flushText(end);
  return nodes;
}

/**
 * Parse lightweight inline markdown (`*italic*`, `**bold**`, `***bold italic***`,
 * `` `code` ``, and `\*` / `` \` `` / `\\` escapes) in O(N) time with zero regex backtracking.
 */
export function parseInlineMarkdown(text: string): FormattedNode[] {
  if (!text) return [];
  if (!text.includes('*') && !text.includes('`') && !text.includes('\\')) {
    return [{ kind: 'text', value: text }];
  }
  return parseSlice(text, 0, text.length, 0, { value: 0 });
}

function collectRuns(
  nodes: FormattedNode[],
  bold: boolean,
  italic: boolean,
  out: FormattedRun[],
): void {
  for (const node of nodes) {
    switch (node.kind) {
      case 'text':
        if (node.value) out.push({ text: node.value, bold, italic, code: false });
        break;
      case 'code':
        if (node.value) out.push({ text: node.value, bold, italic, code: true });
        break;
      case 'bold':
        collectRuns(node.children, true, italic, out);
        break;
      case 'italic':
        collectRuns(node.children, bold, true, out);
        break;
      case 'bolditalic':
        collectRuns(node.children, true, true, out);
        break;
    }
  }
}

export function flattenFormattedRuns(text: string): FormattedRun[] {
  const out: FormattedRun[] = [];
  collectRuns(parseInlineMarkdown(text), false, false, out);
  return out;
}

function nodesToPlainText(nodes: FormattedNode[]): string {
  let out = '';
  for (const node of nodes) {
    if (node.kind === 'text' || node.kind === 'code') {
      out += node.value;
    } else {
      out += nodesToPlainText(node.children);
    }
  }
  return out;
}

export function tokenizeFormattedText(text: string): FormattedToken[] {
  return parseInlineMarkdown(text).map((node) => {
    if (node.kind === 'text' || node.kind === 'code') {
      return { kind: node.kind, value: node.value };
    }
    return { kind: node.kind, value: nodesToPlainText(node.children) };
  });
}

export function stripXmlIllegalChars(value: string): string {
  // Remove XML 1.0 illegal C0 control characters (keep tab \x09, LF \x0A, CR \x0D).
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function escapeHtmlBasic(value: string): string {
  return stripXmlIllegalChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nodesToHtml(nodes: FormattedNode[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case 'text':
          return escapeHtmlBasic(node.value).replace(/\r?\n/g, '<br/>');
        case 'code':
          return `<code>${escapeHtmlBasic(node.value).replace(/\r?\n/g, '<br/>')}</code>`;
        case 'bold':
          return `<strong>${nodesToHtml(node.children)}</strong>`;
        case 'italic':
          return `<em>${nodesToHtml(node.children)}</em>`;
        case 'bolditalic':
          return `<strong><em>${nodesToHtml(node.children)}</em></strong>`;
      }
    })
    .join('');
}

export function formatMarkdownToHtml(text: string): string {
  return nodesToHtml(parseInlineMarkdown(stripXmlIllegalChars(text)));
}

export function formatMarkdownToPlainText(text: string): string {
  return nodesToPlainText(parseInlineMarkdown(text));
}

export function escapeXml(value: string): string {
  return stripXmlIllegalChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeCsvFormula(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const str = String(value);
  if (/^\s*[=+\-@|\t\r]/.test(str) || /[\r\n]\s*[=+\-@|]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const normalized =
    typeof value === 'string' ? value.replace(/[\r\n]+/g, ' ').trim() : value;
  const str = sanitizeCsvFormula(normalized);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

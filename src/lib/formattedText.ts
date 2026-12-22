export type FormattedToken =
  | { kind: 'text'; value: string }
  | { kind: 'bolditalic'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'italic'; value: string }
  | { kind: 'code'; value: string };

const INLINE_TOKEN_RE = /\\\*|\*\*\*([\s\S]+?)\*\*\*|\*\*([\s\S]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`/g;

export function tokenizeFormattedText(text: string): FormattedToken[] {
  if (!text) return [];
  if (!text.includes('*') && !text.includes('`')) {
    return [{ kind: 'text', value: text }];
  }
  const tokens: FormattedToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_TOKEN_RE.lastIndex = 0;

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw === '\\*') {
      tokens.push({ kind: 'text', value: '*' });
    } else if (match[1] !== undefined) {
      tokens.push({ kind: 'bolditalic', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: 'bold', value: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ kind: 'italic', value: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: 'code', value: match[4] });
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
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

export function formatMarkdownToHtml(text: string): string {
  const tokens = tokenizeFormattedText(stripXmlIllegalChars(text));
  return tokens
    .map((tok) => {
      const escaped = escapeHtmlBasic(tok.value).replace(/\r?\n/g, '<br/>');
      switch (tok.kind) {
        case 'bolditalic':
          return `<strong><em>${escaped}</em></strong>`;
        case 'bold':
          return `<strong>${escaped}</strong>`;
        case 'italic':
          return `<em>${escaped}</em>`;
        case 'code':
          return `<code>${escaped}</code>`;
        default:
          return escaped;
      }
    })
    .join('');
}

export function formatMarkdownToPlainText(text: string): string {
  return tokenizeFormattedText(text)
    .map((tok) => tok.value)
    .join('');
}

export function sanitizeCsvFormula(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

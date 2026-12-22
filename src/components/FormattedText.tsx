import { Fragment, memo, type ReactNode } from 'react';
import { parseInlineMarkdown, type FormattedNode } from '@/lib/formattedText';

function renderNodes(nodes: FormattedNode[], keyPrefix: string): ReactNode {
  if (nodes.length === 0) return null;
  if (nodes.length === 1 && nodes[0].kind === 'text') {
    return nodes[0].value;
  }
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.kind) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>;
      case 'code':
        return (
          <code
            key={key}
            className="rounded bg-[var(--bg-primary)] px-1 py-0.5 font-mono text-[0.9em]"
          >
            {node.value}
          </code>
        );
      case 'bold':
        return <strong key={key}>{renderNodes(node.children, key)}</strong>;
      case 'italic':
        return <em key={key}>{renderNodes(node.children, key)}</em>;
      case 'bolditalic':
        return (
          <strong key={key}>
            <em>{renderNodes(node.children, key)}</em>
          </strong>
        );
    }
  });
}

/**
 * Parse lightweight inline markdown (`*italic*`, `**bold**`, `***bold italic***`,
 * `` `code` ``, and `\*` / `` \` `` / `\\` escapes) into React nodes in linear time
 * without HTML injection or regex backtracking.
 */
export function renderInlineMarkdown(text: string, keyPrefix = 'md'): ReactNode {
  if (!text) return text;
  const nodes = parseInlineMarkdown(text);
  return renderNodes(nodes, keyPrefix);
}

export const FormattedText = memo(function FormattedText({ text }: { text: string }) {
  return <>{renderInlineMarkdown(text)}</>;
});

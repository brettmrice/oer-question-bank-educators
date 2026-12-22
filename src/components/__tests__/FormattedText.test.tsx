import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormattedText } from '@/components/FormattedText';

describe('FormattedText', () => {
  it('renders single-asterisk markdown as <em> without literal asterisks', () => {
    const { container } = render(
      <FormattedText text="*Trichomonas vaginalis* trophozoites" />,
    );

    const em = container.querySelector('em');
    expect(em).toBeInTheDocument();
    expect(em).toHaveTextContent('Trichomonas vaginalis');
    expect(container).toHaveTextContent('Trichomonas vaginalis trophozoites');
    expect(container.textContent).not.toContain('*');
  });

  it('renders multiple italicized spans, bold, bold-italic, and inline code', () => {
    const { container } = render(
      <FormattedText text="**Note:** *S. aureus* and *E. coli* (***beta-hemolytic***) via `Gram stain`" />,
    );

    const strongs = container.querySelectorAll('strong');
    const ems = container.querySelectorAll('em');
    const code = container.querySelector('code');

    expect(strongs[0]).toHaveTextContent('Note:');
    expect(ems[0]).toHaveTextContent('S. aureus');
    expect(ems[1]).toHaveTextContent('E. coli');
    expect(ems[2]).toHaveTextContent('beta-hemolytic');
    expect(code).toHaveTextContent('Gram stain');
  });

  it('preserves spaced multiplication asterisks and escaped asterisks as literal text', () => {
    render(
      <FormattedText text="Count = 2 * 3 * 4 and literal \*star\*" />,
    );

    expect(
      screen.getByText('Count = 2 * 3 * 4 and literal *star*'),
    ).toBeInTheDocument();
  });

  it('terminates cleanly on nested bold/italic markdown containing inline code', () => {
    const { container } = render(
      <FormattedText text="**bold with `inline code` inside** and ***bold italic `code` span***" />,
    );

    const strongs = container.querySelectorAll('strong');
    expect(strongs).toHaveLength(2);
    expect(strongs[0].querySelector('code')).toHaveTextContent('inline code');
    expect(strongs[0]).toHaveTextContent('bold with inline code inside');

    const em = strongs[1].querySelector('em');
    expect(em).toBeInTheDocument();
    expect(em?.querySelector('code')).toHaveTextContent('code');
    expect(em).toHaveTextContent('bold italic code span');
  });

  it('keeps asterisks inside inline code literal within bold spans', () => {
    const { container } = render(<FormattedText text="**bold `a**b` end**" />);
    const strong = container.querySelector('strong');
    expect(strong).toBeInTheDocument();
    expect(strong?.querySelector('code')).toHaveTextContent('a**b');
    expect(strong).toHaveTextContent('bold a**b end');
  });

  it('processes pathological markdown inputs in linear time without backtracking', () => {
    const start = performance.now();
    const { unmount: u1 } = render(<FormattedText text={'*a '.repeat(40_000)} />);
    u1();
    const { unmount: u2 } = render(<FormattedText text={'**bold `unclosed '.repeat(20_000)} />);
    u2();
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(1500);
  });
});

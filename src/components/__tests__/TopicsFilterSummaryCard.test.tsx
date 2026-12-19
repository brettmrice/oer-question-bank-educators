import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TopicsFilterSummaryCard } from '@/components/FilterSidebar';

describe('TopicsFilterSummaryCard', () => {
  it('renders total, loaded, and selected counts without load-time ms', () => {
    render(
      <TopicsFilterSummaryCard
        totalQuestions={1000}
        loadedCount={500}
        selectedCount={250}
      />,
    );

    expect(screen.getByText('1,000')).toBeInTheDocument();
    expect(screen.getByText('500')).toBeInTheDocument();
    expect(screen.getByText('250')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText(/ms$/i)).not.toBeInTheDocument();
  });

  it('renders collapse button only when onCollapse is provided and calls it on click', () => {
    const onCollapse = vi.fn();
    const { rerender } = render(
      <TopicsFilterSummaryCard
        totalQuestions={1000}
        loadedCount={500}
        selectedCount={250}
      />,
    );

    expect(
      screen.queryByRole('button', { name: /collapse filters sidebar/i }),
    ).not.toBeInTheDocument();

    rerender(
      <TopicsFilterSummaryCard
        totalQuestions={1000}
        loadedCount={500}
        selectedCount={250}
        onCollapse={onCollapse}
      />,
    );

    const collapseBtn = screen.getByRole('button', {
      name: /collapse filters sidebar/i,
    });
    fireEvent.click(collapseBtn);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });
});

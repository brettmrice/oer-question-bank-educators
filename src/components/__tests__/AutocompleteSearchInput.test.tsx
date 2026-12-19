import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AutocompleteSearchInput } from '@/components/AutocompleteSearchInput';
import { VocabularyIndex } from '@/lib/fuzzySearch';

const VOCAB = new VocabularyIndex([
  ['bacillus', 400],
  ['bacilli', 120],
  ['bacitracin', 80],
]);

function Harness({ onSubmit }: { onSubmit?: (val: string) => void }) {
  const [val, setVal] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(val);
      }}
    >
      <AutocompleteSearchInput
        ariaLabel="Keyword Search"
        value={val}
        onChange={setVal}
        vocabulary={VOCAB}
      />
    </form>
  );
}

describe('AutocompleteSearchInput', () => {
  it('shows word-only suggestions after 2+ characters and replaces active word on selection', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const input = screen.getByRole('combobox', { name: 'Keyword Search' });
    await user.type(input, 'gram ba');

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['bacillus', 'bacilli', 'bacitracin']);

    await user.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveValue('gram bacillus');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes dropdown, keeps focus, and submits on Enter when no suggestion is highlighted; editing re-opens dropdown', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    const input = screen.getByRole('combobox', { name: 'Keyword Search' });
    await user.type(input, 'gram ba');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('gram ba');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveFocus();

    await user.type(input, 'c');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('uses two-step Enter when a suggestion is highlighted via ArrowDown', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    const input = screen.getByRole('combobox', { name: 'Keyword Search' });
    await user.type(input, 'gram ba');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveValue('gram bacillus');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('gram bacillus');
  });

  it('clears hover highlight on mouse leave so Enter submits rather than selecting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    const input = screen.getByRole('combobox', { name: 'Keyword Search' });
    await user.type(input, 'gram ba');

    const listbox = screen.getByRole('listbox');
    const options = screen.getAllByRole('option');
    await user.hover(options[0]);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    await user.unhover(listbox);
    await user.keyboard('{Enter}');

    expect(input).toHaveValue('gram ba');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('gram ba');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

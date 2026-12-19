import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Select } from '@/components/ui/Select';
import { Drawer } from '@/components/ui/primitives';

const OPTIONS = [
  { value: 'a', label: 'Option Alpha' },
  { value: 'b', label: 'Option Beta' },
  { value: 'c', label: 'Option Gamma' },
];

function SelectHarness({
  initial = 'a',
  onChangeSpy,
}: {
  initial?: string;
  onChangeSpy?: (val: string) => void;
}) {
  const [val, setVal] = useState(initial);
  return (
    <Select
      aria-label="Test select"
      value={val}
      onChange={(next) => {
        setVal(next);
        onChangeSpy?.(next);
      }}
      options={OPTIONS}
    />
  );
}

describe('Select', () => {
  it('opens a portal listbox on click, selects an option, and closes', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    render(<SelectHarness onChangeSpy={onChangeSpy} />);

    const trigger = screen.getByRole('button', { name: 'Test select' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox', { name: 'Test select' });
    expect(listbox.parentElement).toBe(document.body);
    expect(listbox.className).toContain('rounded-xl');

    const opts = screen.getAllByRole('option');
    expect(opts.map((o) => o.textContent)).toEqual(['Option Alpha', 'Option Beta', 'Option Gamma']);
    expect(opts[0]).toHaveAttribute('aria-selected', 'true');

    await user.click(opts[1]);

    expect(onChangeSpy).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger).toHaveTextContent('Option Beta');
  });

  it('supports keyboard navigation with ArrowDown, ArrowUp, Enter, and Escape', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    const onCloseDrawer = vi.fn();

    render(
      <Drawer open onClose={onCloseDrawer} title="Test Drawer">
        <SelectHarness onChangeSpy={onChangeSpy} />
      </Drawer>,
    );

    const trigger = screen.getByRole('button', { name: 'Test select' });
    trigger.focus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');
    expect(onChangeSpy).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Open again and press Escape: should close Select without closing parent Drawer
    await user.keyboard('{Enter}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });

  it('closes when clicking outside', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <SelectHarness />
        <button type="button">Outside button</button>
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'Test select' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Outside button' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('renders splitCap variant with nextElementSibling chevron cap and accented cream classes', () => {
    const { rerender } = render(
      <Select
        variant="splitCap"
        accented={false}
        aria-label="Minimum difficulty"
        value="1"
        onChange={vi.fn()}
        options={[
          { value: '1', label: 'Min 1' },
          { value: '2', label: 'Min 2' },
        ]}
      />,
    );

    const trigger = screen.getByLabelText('Minimum difficulty');
    const chevron = trigger.nextElementSibling as HTMLElement;
    expect(chevron).not.toBeNull();
    expect(chevron.className).not.toContain('bg-[#EFE1CE]');
    expect(trigger.className).not.toContain('hover:bg-[var(--cream-surface-soft)]');

    rerender(
      <Select
        variant="splitCap"
        accented
        aria-label="Minimum difficulty"
        value="1"
        onChange={vi.fn()}
        options={[
          { value: '1', label: 'Min 1' },
          { value: '2', label: 'Min 2' },
        ]}
      />,
    );

    expect(chevron.className).toContain('bg-[#EFE1CE]');
    expect(trigger.className).toContain('hover:bg-[var(--cream-surface-soft)]');
  });

  it('renders splitButton variant action menu and fires onChange', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();

    render(
      <Select
        variant="splitButton"
        align="end"
        showCheckmark={false}
        aria-label="Add Q1 to another quiz"
        value=""
        onChange={onAdd}
        options={[
          { value: 'q1', label: 'Quiz One', selected: true },
          { value: 'q2', label: 'Quiz Two', selected: false },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Add Q1 to another quiz' });
    await user.click(trigger);

    const opts = screen.getAllByRole('option');
    expect(opts).toHaveLength(2);
    expect(opts[0]).toHaveAttribute('aria-selected', 'true');
    await user.click(opts[1]);
    expect(onAdd).toHaveBeenCalledWith('q2');
  });

  it('invokes onOpenChange with close reasons on open, outside click, selection, and Escape', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <div>
        <Select
          aria-label="Reason select"
          value="a"
          onChange={vi.fn()}
          onOpenChange={onOpenChange}
          options={OPTIONS}
        />
        <button type="button">Outside target</button>
      </div>,
    );

    const trigger = screen.getByRole('button', { name: 'Reason select' });

    await user.click(trigger);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', { name: 'Outside target' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false, 'outside');

    await user.click(trigger);
    await user.click(screen.getAllByRole('option')[1]);
    expect(onOpenChange).toHaveBeenLastCalledWith(false, 'select');

    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenLastCalledWith(false, 'escape');
  });
});

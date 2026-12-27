import { useRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModalDialog } from '@/components/ui/ModalDialog';

function DialogHarness({
  closeOnEscape = true,
  useInitialRef = false,
}: {
  closeOnEscape?: boolean;
  useInitialRef?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Dialog
      </button>
      <button type="button">Outside Button</button>
      <ModalDialog
        open={open}
        onClose={() => setOpen(false)}
        ariaLabel="Accessible Test Dialog"
        closeOnEscape={closeOnEscape}
        initialFocusRef={useInitialRef ? inputRef : undefined}
      >
        <div className="p-4 space-y-2">
          <button type="button" onClick={() => setOpen(false)}>
            First Action
          </button>
          <input ref={inputRef} aria-label="Dialog Input" />
          <button type="button">Last Action</button>
        </div>
      </ModalDialog>
    </div>
  );
}

describe('ModalDialog', () => {
  it('sets aria-modal, places initial focus inside dialog, traps Tab/Shift+Tab, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Accessible Test Dialog' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const firstAction = screen.getByRole('button', { name: 'First Action' });
    const input = screen.getByLabelText('Dialog Input');
    const lastAction = screen.getByRole('button', { name: 'Last Action' });

    expect(firstAction).toHaveFocus();

    await user.tab();
    expect(input).toHaveFocus();

    await user.tab();
    expect(lastAction).toHaveFocus();

    // Wraps forward from last focusable to first focusable
    await user.tab();
    expect(firstAction).toHaveFocus();

    // Wraps backward from first focusable to last focusable
    await user.tab({ shift: true });
    expect(lastAction).toHaveFocus();

    // Escape closes dialog and restores focus to trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('respects initialFocusRef and closeOnEscape=false', async () => {
    const user = userEvent.setup();
    render(<DialogHarness closeOnEscape={false} useInitialRef={true} />);

    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    await user.click(trigger);

    const input = screen.getByLabelText('Dialog Input');
    expect(input).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Accessible Test Dialog' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'First Action' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on backdrop click when closeOnBackdropClick is true', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <ModalDialog open={true} onClose={onClose} ariaLabel="Backdrop Test">
        <button type="button">Inner</button>
      </ModalDialog>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Backdrop Test' });
    const backdrop = dialog.firstElementChild as HTMLElement;
    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

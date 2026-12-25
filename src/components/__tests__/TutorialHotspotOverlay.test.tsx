import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TutorialHotspotOverlay } from '@/components/TutorialHotspotOverlay';

describe('TutorialHotspotOverlay', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders nothing when disabled', () => {
    render(<TutorialHotspotOverlay enabled={false} appMode="educator" />);
    expect(screen.queryByLabelText('Tutorial help overlay')).not.toBeInTheDocument();
  });

  it('portals ? hotspots directly inside their target elements with absolute positioning', async () => {
    const user = userEvent.setup();
    const anchor = document.createElement('div');
    anchor.setAttribute('data-tour-id', 'header-account');
    document.body.appendChild(anchor);

    render(<TutorialHotspotOverlay enabled={true} appMode="educator" />);

    const hotspotBtn = screen.getByRole('button', { name: 'Help: Local Storage & GitHub Sync' });
    expect(anchor.contains(hotspotBtn)).toBe(true);
    expect(hotspotBtn.className).toContain('absolute');
    expect(hotspotBtn.className).toContain('-top-2.5');
    expect(hotspotBtn.className).toContain('-right-2.5');

    // Hover shows help popover portaled into document.body
    await user.hover(hotspotBtn);
    const tooltip = screen.getByRole('tooltip', { name: 'Local Storage & GitHub Sync' });
    expect(tooltip).toBeInTheDocument();
    expect(anchor.contains(tooltip)).toBe(false);

    // Unhover hides unpinned popover
    await user.unhover(hotspotBtn);
    expect(screen.queryByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).not.toBeInTheDocument();

    // Click pins it open even after unhover
    await user.click(hotspotBtn);
    await user.unhover(hotspotBtn);
    expect(screen.getByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close help tip' })).toBeInTheDocument();

    // Escape dismisses pinned popover
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).not.toBeInTheDocument();
  });

  it('scales up the ? hotspot icon when hovering over its associated target element', async () => {
    const user = userEvent.setup();
    const anchor = document.createElement('div');
    anchor.setAttribute('data-tour-id', 'header-account');
    anchor.textContent = 'Account controls';
    document.body.appendChild(anchor);

    const outside = document.createElement('div');
    outside.textContent = 'Outside element';
    document.body.appendChild(outside);

    render(<TutorialHotspotOverlay enabled={true} appMode="educator" />);

    const hotspotBtn = screen.getByRole('button', { name: 'Help: Local Storage & GitHub Sync' });
    expect(hotspotBtn).not.toHaveAttribute('data-target-hovered');

    // Hovering target element pops the icon without opening the tooltip
    await user.hover(anchor);
    expect(hotspotBtn).toHaveAttribute('data-target-hovered', 'true');
    expect(hotspotBtn.className).toContain('scale-115');
    expect(screen.queryByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).not.toBeInTheDocument();

    // Moving to an unrelated element clears the pop
    await user.hover(outside);
    expect(hotspotBtn).not.toHaveAttribute('data-target-hovered');
  });

  it('keeps ? icons visible during scrolling while dismissing any open tooltip popover', async () => {
    const user = userEvent.setup();
    const anchor = document.createElement('div');
    anchor.setAttribute('data-tour-id', 'header-account');
    document.body.appendChild(anchor);

    render(<TutorialHotspotOverlay enabled={true} appMode="educator" />);

    const hotspotBtn = screen.getByRole('button', { name: 'Help: Local Storage & GitHub Sync' });
    await user.click(hotspotBtn);
    expect(screen.getByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).toBeInTheDocument();

    act(() => {
      fireEvent.scroll(window);
    });

    // Tooltip dismisses on scroll, while the ? icon stays mounted & visible inside its card
    expect(screen.queryByRole('tooltip', { name: 'Local Storage & GitHub Sync' })).not.toBeInTheDocument();
    expect(anchor.contains(hotspotBtn)).toBe(true);
    expect(hotspotBtn).not.toHaveAttribute('data-scroll-hidden');
  });
});

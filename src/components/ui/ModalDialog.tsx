import React, { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.closest('[inert]')) {
      return false;
    }
    return true;
  });
}

export interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
  restoreFocus?: boolean;
  lockBodyScroll?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  containerClassName?: string;
  backdropClassName?: string;
  panelClassName?: string;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  panelStyle?: React.CSSProperties;
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  ariaLabel,
  ariaLabelledBy,
  closeOnEscape = true,
  closeOnBackdropClick = true,
  restoreFocus = true,
  lockBodyScroll = false,
  initialFocusRef,
  containerClassName,
  backdropClassName,
  panelClassName,
  panelRef,
  panelStyle,
  children,
}: ModalDialogProps): React.ReactElement | null {
  const internalPanelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const setMergedPanelRef = (node: HTMLDivElement | null) => {
    internalPanelRef.current = node;
    if (panelRef) {
      panelRef.current = node;
    }
  };

  useEffect(() => {
    if (!open) return;

    const triggerEl =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusRef.current = triggerEl;

    const prevOverflow = lockBodyScroll ? document.body.style.overflow : '';
    if (lockBodyScroll) {
      document.body.style.overflow = 'hidden';
    }

    const panelEl = internalPanelRef.current;
    if (panelEl) {
      const target = initialFocusRef?.current;
      if (target && panelEl.contains(target)) {
        if (document.activeElement !== target) {
          target.focus();
        }
      } else if (!panelEl.contains(document.activeElement)) {
        const focusables = getFocusableElements(panelEl);
        if (focusables.length > 0) {
          focusables[0].focus();
        } else {
          panelEl.focus();
        }
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const container = internalPanelRef.current;
        if (!container) return;
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || active === container || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (lockBodyScroll) {
        document.body.style.overflow = prevOverflow;
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (restoreFocus && prev && prev.isConnected) {
        const active = document.activeElement;
        const container = internalPanelRef.current;
        const shouldRestore =
          !active ||
          active === document.body ||
          active === document.documentElement ||
          (container !== null && container.contains(active));
        if (shouldRestore) {
          prev.focus();
        }
      }
    };
  }, [open, closeOnEscape, lockBodyScroll, restoreFocus, initialFocusRef]);

  if (!open) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center p-4',
        containerClassName,
      )}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
    >
      <div
        className={cn('fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]', backdropClassName)}
        onClick={closeOnBackdropClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={setMergedPanelRef}
        tabIndex={-1}
        style={panelStyle}
        className={cn(
          'relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl focus:outline-none',
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}

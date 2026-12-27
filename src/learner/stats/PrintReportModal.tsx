import React, { useRef } from 'react';
import { Printer, X } from 'lucide-react';
import { Button, Input, ModalDialog } from '@/components/ui/primitives';
import { PRINT_SECTIONS, type PrintSectionId } from '@/learner/stats/statsHelpers';
import { cn } from '@/lib/utils';

export function PrintReportModal({
  open,
  onClose,
  learnerUserInfo,
  guestPrintName,
  onGuestPrintNameChange,
  guestPrintMeta,
  onGuestPrintMetaChange,
  printSections,
  selectedPrintSectionCount,
  allPrintSectionsSelected,
  onToggleSection,
  onToggleAllSections,
  onSkipAndPrint,
  onSubmitPrint,
}: {
  open: boolean;
  onClose: () => void;
  learnerUserInfo: { name: string | null; username: string } | null;
  guestPrintName: string;
  onGuestPrintNameChange: (next: string) => void;
  guestPrintMeta: string;
  onGuestPrintMetaChange: (next: string) => void;
  printSections: Record<PrintSectionId, boolean>;
  selectedPrintSectionCount: number;
  allPrintSectionsSelected: boolean;
  onToggleSection: (id: PrintSectionId) => void;
  onToggleAllSections: () => void;
  onSkipAndPrint: () => void;
  onSubmitPrint: () => void;
}): React.ReactElement | null {
  const guestNameInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Print Report Details"
      initialFocusRef={learnerUserInfo ? undefined : guestNameInputRef}
      containerClassName="print:hidden"
      panelClassName="max-w-md p-5"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (selectedPrintSectionCount === 0) return;
          onSubmitPrint();
        }}
        className="space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Print Report Details
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Customize learner details and sections included in the printed report.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          {learnerUserInfo ? (
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              Signed in as{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {learnerUserInfo.name
                  ? `${learnerUserInfo.name} (@${learnerUserInfo.username})`
                  : `@${learnerUserInfo.username}`}
              </strong>
            </div>
          ) : (
            <div className="space-y-1">
              <label
                htmlFor="print-learner-name"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Name
              </label>
              <Input
                ref={guestNameInputRef}
                id="print-learner-name"
                value={guestPrintName}
                onChange={(e) => onGuestPrintNameChange(e.target.value)}
                placeholder="Enter your name"
              />
            </div>
          )}
          <div className="space-y-1">
            <label
              htmlFor="print-learner-meta"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Student ID / Course <span className="text-[var(--text-secondary)]">(optional)</span>
            </label>
            <Input
              id="print-learner-meta"
              value={guestPrintMeta}
              onChange={(e) => onGuestPrintMetaChange(e.target.value)}
              placeholder="Optional ID or course"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Sections to Print
            </span>
            <button
              type="button"
              onClick={onToggleAllSections}
              className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
            >
              {allPrintSectionsSelected ? 'Select none' : 'Select all'}
            </button>
          </div>
          <div className="divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40">
            {PRINT_SECTIONS.map((section) => {
              const checked = printSections[section.id];
              return (
                <button
                  key={section.id}
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => onToggleSection(section.id)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--cream-surface-soft)] first:rounded-t-xl last:rounded-b-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <span>{section.label}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                      checked
                        ? 'bg-indigo-600'
                        : 'bg-slate-300 dark:bg-slate-600',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform',
                        checked ? 'translate-x-3.5' : 'translate-x-0.5',
                      )}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          {learnerUserInfo ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={selectedPrintSectionCount === 0}
              onClick={onSkipAndPrint}
            >
              Skip &amp; Print
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={selectedPrintSectionCount === 0}
            className="gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

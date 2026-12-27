import React from 'react';
import { GitFork, Pencil, StickyNote, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import type { QuestionRating, RemixedQuestionRecord, SavedQuestionRecord } from '@/lib/db';
import { NOTE_MAX_LENGTH } from '@/lib/quizStore';
import { sanitizeGitHubUrl } from '@/lib/urlSafety';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export interface QuestionMarkPanelProps {
  activeQuestionId: string;
  activeMark: SavedQuestionRecord | null;
  notesOpen: boolean;
  noteDraft: string;
  savedNote: string;
  onToggleNotesOpen: () => void;
  onNoteDraftChange: (next: string) => void;
  onCommitNoteDraft: () => void;
  onUpdateMark: (
    questionId: string,
    patch: { rating?: QuestionRating | null; personalNote?: string },
  ) => void;
}

export function QuestionMarkPanel({
  activeQuestionId,
  activeMark,
  notesOpen,
  noteDraft,
  savedNote,
  onToggleNotesOpen,
  onNoteDraftChange,
  onCommitNoteDraft,
  onUpdateMark,
}: QuestionMarkPanelProps): React.ReactElement {
  return (
    <div
      data-no-card-toggle="true"
      className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          variant={activeMark?.rating === 'good' ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={activeMark?.rating === 'good'}
          onClick={() =>
            onUpdateMark(activeQuestionId, {
              rating: activeMark?.rating === 'good' ? null : 'good',
            })
          }
          className={cn(
            'h-8 px-3 text-xs',
            activeMark?.rating === 'good' &&
              'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-700/70 dark:bg-emerald-950/40 dark:text-emerald-300',
          )}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
          Good
        </Button>

        <Button
          type="button"
          variant={activeMark?.rating === 'bad' ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={activeMark?.rating === 'bad'}
          onClick={() =>
            onUpdateMark(activeQuestionId, {
              rating: activeMark?.rating === 'bad' ? null : 'bad',
            })
          }
          className={cn(
            'h-8 px-3 text-xs',
            activeMark?.rating === 'bad' &&
              'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100/80 dark:border-rose-700/70 dark:bg-rose-950/40 dark:text-rose-300',
          )}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
          Bad
        </Button>

        <Button
          type="button"
          variant={notesOpen || savedNote.trim().length > 0 ? 'secondary' : 'outline'}
          size="sm"
          aria-expanded={notesOpen}
          onClick={onToggleNotesOpen}
          className={cn(
            'h-8 px-3 text-xs',
            savedNote.trim().length > 0 &&
              'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/80 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-300',
          )}
        >
          <StickyNote className="h-3.5 w-3.5" />
          Notes
        </Button>
      </div>

      {notesOpen && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--border-color)] pt-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Question note"
              maxLength={NOTE_MAX_LENGTH}
              value={noteDraft}
              onChange={(e) => onNoteDraftChange(e.target.value.slice(0, NOTE_MAX_LENGTH))}
              onBlur={onCommitNoteDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitNoteDraft();
                  e.currentTarget.blur();
                }
              }}
              placeholder="Add a short note for this question..."
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-amber-400 focus:outline-none"
            />
            {(noteDraft.length > 0 || savedNote.length > 0) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Clear note"
                onClick={() => {
                  onNoteDraftChange('');
                  onUpdateMark(activeQuestionId, { personalNote: '' });
                }}
                className="h-8 px-2 text-xs text-[var(--text-secondary)] hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span>Saved locally to this browser (auto-saves on Enter or blur).</span>
            <span className="font-mono tabular-nums">
              {noteDraft.length}/{NOTE_MAX_LENGTH}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export interface QuestionVariantsBarProps {
  rootQuestionId: string;
  activeQuestion: QuestionRecord;
  totalVariants: number;
  loadedVariantsCount: number;
  activeVariantIndex: number;
  remixStartIndex: number;
  localRemixes: RemixedQuestionRecord[];
  activeRemix: RemixedQuestionRecord | null;
  variantsLoading: boolean;
  onSelectVariant: (slotIndex: number) => void;
  onOpenRemix?: (
    sourceQuestion: QuestionRecord,
    parentQuestionId: string,
    editingRemix?: RemixedQuestionRecord,
  ) => void;
  onDeleteRemix?: (remixId: string) => void;
  onDeferredAction?: (message: string) => void;
}

export function QuestionVariantsBar({
  rootQuestionId,
  activeQuestion,
  totalVariants,
  loadedVariantsCount,
  activeVariantIndex,
  remixStartIndex,
  localRemixes,
  activeRemix,
  variantsLoading,
  onSelectVariant,
  onOpenRemix,
  onDeleteRemix,
  onDeferredAction,
}: QuestionVariantsBarProps): React.ReactElement {
  return (
    <div
      data-no-card-toggle="true"
      className="mt-3 flex flex-col items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2"
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        {Array.from({ length: totalVariants }).map((_, idx) => {
          const isLoaded = idx < loadedVariantsCount;
          const isActive = idx === activeVariantIndex;
          return (
            <Button
              key={`variant-${idx + 1}`}
              variant="outline"
              size="sm"
              disabled={!isLoaded}
              onClick={() => onSelectVariant(idx)}
              className={cn(
                'h-8 min-w-16 px-4 text-xs font-mono',
                isActive &&
                  'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] hover:bg-[var(--cream-surface-hover)] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
              )}
            >
              V{idx + 1}
            </Button>
          );
        })}

        {localRemixes.map((remix, rIdx) => {
          const slotIdx = remixStartIndex + rIdx;
          const isActive = slotIdx === activeVariantIndex;
          return (
            <Button
              key={remix.id}
              variant="outline"
              size="sm"
              onClick={() => onSelectVariant(slotIdx)}
              title={`Local remix (${remix.question.displayId})`}
              className={cn(
                'h-8 min-w-16 px-3 text-xs font-mono',
                isActive &&
                  'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] hover:bg-[var(--cream-surface-hover)] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                !isActive && 'border-teal-300 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70',
              )}
            >
              R{rIdx + 1}
            </Button>
          );
        })}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (onOpenRemix) {
              onOpenRemix(activeQuestion, rootQuestionId);
            } else {
              onDeferredAction?.('Connect remix handler to create question variants.');
            }
          }}
          className="h-8 border-dashed border-teal-400 dark:border-teal-600 bg-[var(--bg-surface)] px-3 text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
        >
          <GitFork className="h-3.5 w-3.5" />
          + Remix
        </Button>
      </div>

      {activeRemix && (onOpenRemix || onDeleteRemix) && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5 text-[11px] text-[var(--text-secondary)]">
          <span>Local remix</span>
          {activeRemix.submittedIssueNumber && sanitizeGitHubUrl(activeRemix.submittedIssueUrl) && (
            <a
              href={sanitizeGitHubUrl(activeRemix.submittedIssueUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-teal-700 dark:text-teal-300 underline"
            >
              Issue #{activeRemix.submittedIssueNumber}
            </a>
          )}
          {onOpenRemix && (
            <button
              type="button"
              onClick={() => onOpenRemix(activeRemix.question, rootQuestionId, activeRemix)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]"
            >
              <Pencil className="h-3 w-3" />
              Edit
            </button>
          )}
          {onDeleteRemix && (
            <button
              type="button"
              onClick={() => {
                onSelectVariant(0);
                onDeleteRemix(activeRemix.id);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-100/70 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          )}
        </div>
      )}

      {variantsLoading && (
        <span className="text-[11px] text-[var(--text-secondary)]">Loading variants…</span>
      )}
    </div>
  );
}

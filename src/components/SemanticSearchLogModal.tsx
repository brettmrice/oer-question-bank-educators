import React, { useMemo, useState } from 'react';
import {
  Check,
  History,
  Link2,
  Lock,
  LockOpen,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Select } from '@/components/ui/Select';
import { Badge, Button, Input, Separator } from '@/components/ui/primitives';
import type { QuizWorkspaceRecord, SemanticSearchHistoryRecord } from '@/lib/db';
import { cn } from '@/lib/utils';
import { DEFAULT_FILTERS, type FilterState } from '@/types/question';

export interface SemanticSearchLogModalProps {
  open: boolean;
  onClose: () => void;
  entries: SemanticSearchHistoryRecord[];
  activeEntryId: string | null;
  quizzes: QuizWorkspaceRecord[];
  onRestoreEntry: (entryId: string) => void;
  onToggleLock: (entryId: string) => void;
  onDeleteEntry: (entryId: string) => void;
  onClearUnlocked: () => void;
  onToggleQuizLink: (entryId: string, quizId: string) => void;
  onUpdateNote: (entryId: string, note: string) => void;
}

function summarizeFilters(filters: FilterState): string[] {
  const chips: string[] = [];
  if (filters.disciplines.length > 0) {
    chips.push(`Disc: ${filters.disciplines.join(', ')}`);
  }
  if (filters.topicCodes.length > 0) {
    chips.push(
      filters.topicCodes.length <= 3
        ? `Topics: ${filters.topicCodes.join(', ')}`
        : `${filters.topicCodes.length} topics`,
    );
  }
  if (filters.ascpPaths.length > 0) {
    chips.push(`${filters.ascpPaths.length} subtopic path${filters.ascpPaths.length === 1 ? '' : 's'}`);
  }
  if (filters.bloomLevels.length > 0) {
    chips.push(`Bloom: ${filters.bloomLevels.join(', ')}`);
  }
  if (
    filters.difficultyMin !== DEFAULT_FILTERS.difficultyMin ||
    filters.difficultyMax !== DEFAULT_FILTERS.difficultyMax
  ) {
    chips.push(`Diff: ${filters.difficultyMin}–${filters.difficultyMax}`);
  }
  if (filters.questionTypes.length > 0) {
    chips.push(`Types: ${filters.questionTypes.join(', ')}`);
  }
  if (filters.marks.length > 0) {
    chips.push(`Marks: ${filters.marks.join(', ')}`);
  }
  if (filters.guidelines.length > 0) {
    chips.push(`Cert: ${filters.guidelines.join(', ')}`);
  }
  if (filters.subsetTags.length > 0) {
    chips.push(`Tags: ${filters.subsetTags.join(', ')}`);
  }
  if (filters.keyword.trim().length > 0) {
    chips.push(`Keyword: "${filters.keyword.trim()}"`);
  }
  return chips;
}

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SemanticSearchLogModal({
  open,
  onClose,
  entries,
  activeEntryId,
  quizzes,
  onRestoreEntry,
  onToggleLock,
  onDeleteEntry,
  onClearUnlocked,
  onToggleQuizLink,
  onUpdateNote,
}: SemanticSearchLogModalProps): React.ReactElement | null {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'locked' | 'linked'>('all');
  const [quizFilterId, setQuizFilterId] = useState<string>('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [linkingEntryId, setLinkingEntryId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const quizById = useMemo(
    () => new Map(quizzes.map((q) => [q.id, q])),
    [quizzes],
  );

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filterMode === 'locked' && !entry.locked) return false;
      if (filterMode === 'linked' && !(entry.linkedQuizIds && entry.linkedQuizIds.length > 0)) {
        return false;
      }
      if (quizFilterId && !entry.linkedQuizIds?.includes(quizFilterId)) {
        return false;
      }
      if (!q) return true;
      if (entry.prompt.toLowerCase().includes(q)) return true;
      if (entry.note && entry.note.toLowerCase().includes(q)) return true;
      if (
        entry.linkedQuizIds?.some((id) =>
          quizById.get(id)?.name.toLowerCase().includes(q),
        )
      ) {
        return true;
      }
      return false;
    });
  }, [entries, filterMode, quizFilterId, query, quizById]);

  const lockedCount = useMemo(
    () => entries.filter((e) => e.locked).length,
    [entries],
  );
  const unlockedCount = entries.length - lockedCount;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Semantic Search Log"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-3xl flex-col rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text-primary)]">
              <History className="h-5 w-5 text-emerald-600" />
              Search Log
              <Badge variant="outline" className="text-xs tabular-nums">
                {entries.length}
              </Badge>
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Restore past searches with their saved filters, lock important queries to
              freeze their filters, or link searches to specific quizzes.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close search log modal"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Search & Filter Controls */}
        <div className="border-b border-[var(--border-color)] bg-[var(--bg-primary)] px-6 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                aria-label="Filter search log"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by prompt, note, or linked quiz..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5">
              {(
                [
                  ['all', 'All'],
                  ['locked', 'Locked'],
                  ['linked', 'Linked'],
                ] as const
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setFilterMode(modeKey)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    filterMode === modeKey
                      ? 'bg-[#EFE1CE] text-[#363945] dark:bg-[#363945] dark:text-[#EFE1CE]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {quizzes.length > 0 && (
              <Select
                aria-label="Filter by linked quiz"
                value={quizFilterId}
                onChange={setQuizFilterId}
                triggerClassName="whitespace-nowrap"
                options={[
                  { value: '', label: 'All Quizzes' },
                  ...quizzes.map((qz) => ({
                    value: qz.id,
                    label: qz.name,
                  })),
                ]}
              />
            )}
          </div>
        </div>

        {/* Entries List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
          {filteredEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-color)] p-8 text-center text-xs text-[var(--text-secondary)]">
              {entries.length === 0
                ? 'No semantic searches recorded yet.'
                : 'No searches match the current filter.'}
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isActive = activeEntryId === entry.id;
              const filterChips = summarizeFilters(entry.filters);
              const linkedQuizzes = (entry.linkedQuizIds ?? [])
                .map((id) => quizById.get(id))
                .filter((q): q is QuizWorkspaceRecord => Boolean(q));
              const isEditingNote = editingNoteId === entry.id;
              const isLinking = linkingEntryId === entry.id;

              return (
                <div
                  key={entry.id}
                  className={cn(
                    'rounded-xl border p-3.5 transition-colors space-y-2',
                    isActive
                      ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-700 dark:bg-emerald-950/30'
                      : 'border-[var(--border-color)] bg-[var(--bg-primary)]',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreEntry(entry.id);
                        onClose();
                      }}
                      className="min-w-0 flex-1 text-left group cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.kind === 'keyword' ? (
                          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <span className="text-sm font-semibold text-[var(--text-primary)] group-hover:underline break-words">
                          &ldquo;{entry.prompt}&rdquo;
                        </span>
                        <Badge className="text-[10px] px-1.5 py-0 tabular-nums">
                          {entry.resultCount.toLocaleString()}
                        </Badge>
                        {entry.locked && (
                          <Badge className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200 text-[10px] px-1.5 py-0 gap-1">
                            <Lock className="h-2.5 w-2.5" />
                            Locked
                          </Badge>
                        )}
                        {isActive && (
                          <Badge className="border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-200 text-[10px] px-1.5 py-0">
                            Active
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {formatTimestamp(entry.timestamp)}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onRestoreEntry(entry.id);
                          onClose();
                        }}
                        className="h-7 px-2 text-xs"
                        title="Restore this search and its filters"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onToggleLock(entry.id)}
                        className={cn(
                          'h-7 w-7',
                          entry.locked
                            ? 'text-amber-700 hover:bg-amber-100/70 dark:text-amber-300'
                            : 'text-[var(--text-secondary)]',
                        )}
                        title={
                          entry.locked
                            ? 'Unlock search (allows deletion & in-place filter updates)'
                            : 'Lock search (protects from deletion & freezes filters)'
                        }
                        aria-label={entry.locked ? 'Unlock search' : 'Lock search'}
                      >
                        {entry.locked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <LockOpen className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setLinkingEntryId((prev) => (prev === entry.id ? null : entry.id))
                        }
                        className={cn(
                          'h-7 w-7',
                          linkedQuizzes.length > 0
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-[var(--text-secondary)]',
                        )}
                        title="Link to quiz(zes)"
                        aria-label="Link to quizzes"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEditingNoteId(entry.id);
                          setNoteDraft(entry.note ?? '');
                        }}
                        className="h-7 w-7 text-[var(--text-secondary)]"
                        title="Add or edit note"
                        aria-label="Edit search note"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={Boolean(entry.locked)}
                        onClick={() => onDeleteEntry(entry.id)}
                        className="h-7 w-7 text-rose-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35"
                        title={
                          entry.locked
                            ? 'Unlock before deleting'
                            : 'Delete search from log'
                        }
                        aria-label="Delete search"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Note */}
                  {isEditingNote ? (
                    <form
                      className="flex items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        onUpdateNote(entry.id, noteDraft.trim());
                        setEditingNoteId(null);
                      }}
                    >
                      <Input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Optional label or note..."
                        className="h-7 flex-1 text-xs"
                        autoFocus
                      />
                      <Button type="submit" variant="primary" size="sm" className="h-7 px-2 text-xs">
                        <Check className="h-3 w-3" />
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingNoteId(null)}
                        className="h-7 px-2 text-xs"
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    entry.note && (
                      <p className="text-xs italic text-[var(--text-secondary)]">
                        {entry.note}
                      </p>
                    )
                  )}

                  {/* Filter Summary & Linked Quiz Chips */}
                  {(filterChips.length > 0 || linkedQuizzes.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {filterChips.map((chip) => (
                        <Badge
                          key={chip}
                          variant="outline"
                          className="text-[10px] px-1.5 py-0 bg-[var(--bg-surface)]"
                        >
                          {chip}
                        </Badge>
                      ))}
                      {linkedQuizzes.map((qz) => (
                        <Badge
                          key={qz.id}
                          className="border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200 text-[10px] px-1.5 py-0 gap-1"
                        >
                          <Link2 className="h-2.5 w-2.5" />
                          {qz.name}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {/* Quiz Link Selector */}
                  {isLinking && (
                    <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                          Link to Quizzes
                        </span>
                        <button
                          type="button"
                          onClick={() => setLinkingEntryId(null)}
                          className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                      {quizzes.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          No quizzes created yet. Create a quiz in My Quizzes first.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {quizzes.map((qz) => {
                            const linked = Boolean(entry.linkedQuizIds?.includes(qz.id));
                            return (
                              <button
                                key={qz.id}
                                type="button"
                                onClick={() => onToggleQuizLink(entry.id, qz.id)}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer',
                                  linked
                                    ? 'border-indigo-400 bg-indigo-50 text-indigo-900 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-200'
                                    : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                )}
                              >
                                {linked && <Check className="h-3 w-3" />}
                                {qz.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <Separator />

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl bg-[var(--bg-primary)] px-6 py-3">
          <span className="text-xs text-[var(--text-secondary)]">
            Showing {filteredEntries.length} of {entries.length} search
            {entries.length === 1 ? '' : 'es'}
            {lockedCount > 0 ? ` • ${lockedCount} locked` : ''}
          </span>

          <div className="flex items-center gap-2">
            {unlockedCount > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClearUnlocked();
                      setConfirmClear(false);
                    }}
                    className="h-7 border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs"
                  >
                    Confirm Clear ({unlockedCount})
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmClear(false)}
                    className="h-7 text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClear(true)}
                  className="h-7 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Unlocked ({unlockedCount})
                </Button>
              )
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-7 text-xs">
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

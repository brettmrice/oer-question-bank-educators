import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckSquare,
  CloudUpload,
  FileQuestion,
  History,
  Layers,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { FormattedText } from '@/components/FormattedText';
import { Badge, Button } from '@/components/ui/primitives';
import {
  isFromCurrentLocalSession,
  type LocalGuestSnapshot,
  type LocalImportSelection,
} from '@/lib/localImport';

export interface LocalImportModalProps {
  open: boolean;
  username: string;
  snapshot: LocalGuestSnapshot | null;
  busy?: boolean;
  onSkip: () => void;
  onImport: (selection: LocalImportSelection) => Promise<void> | void;
  onDiscardLocal?: () => Promise<void> | void;
}

export function LocalImportModal({
  open,
  username,
  snapshot,
  busy = false,
  onSkip,
  onImport,
  onDiscardLocal,
}: LocalImportModalProps): React.ReactElement | null {
  const [selectedQuizIds, setSelectedQuizIds] = useState<Set<string>>(new Set());
  const [selectedRemixIds, setSelectedRemixIds] = useState<Set<string>>(new Set());
  const [selectedAttemptIds, setSelectedAttemptIds] = useState<Set<string>>(new Set());
  const [includeCurrentBookmarks, setIncludeCurrentBookmarks] = useState<boolean>(true);
  const [includeEarlierBookmarks, setIncludeEarlierBookmarks] = useState<boolean>(false);
  const [includeCurrentSearches, setIncludeCurrentSearches] = useState<boolean>(true);
  const [includeEarlierSearches, setIncludeEarlierSearches] = useState<boolean>(false);
  const [clearImportedFromLocal, setClearImportedFromLocal] = useState<boolean>(true);
  const [confirmDiscardAll, setConfirmDiscardAll] = useState<boolean>(false);

  const partitioned = useMemo(() => {
    if (!snapshot) {
      return {
        currentQuizzes: [],
        earlierQuizzes: [],
        currentBookmarks: [],
        earlierBookmarks: [],
        currentRemixes: [],
        earlierRemixes: [],
        currentSearches: [],
        earlierSearches: [],
        currentAttempts: [],
        earlierAttempts: [],
      };
    }
    const sid = snapshot.currentSessionId;
    return {
      currentQuizzes: snapshot.quizzes.filter((q) => isFromCurrentLocalSession(q, sid)),
      earlierQuizzes: snapshot.quizzes.filter((q) => !isFromCurrentLocalSession(q, sid)),
      currentBookmarks: snapshot.savedQuestions.filter((b) => isFromCurrentLocalSession(b, sid)),
      earlierBookmarks: snapshot.savedQuestions.filter((b) => !isFromCurrentLocalSession(b, sid)),
      currentRemixes: snapshot.remixedQuestions.filter((r) => isFromCurrentLocalSession(r, sid)),
      earlierRemixes: snapshot.remixedQuestions.filter((r) => !isFromCurrentLocalSession(r, sid)),
      currentSearches: snapshot.semanticSearchHistory.filter((s) =>
        isFromCurrentLocalSession(s, sid),
      ),
      earlierSearches: snapshot.semanticSearchHistory.filter(
        (s) => !isFromCurrentLocalSession(s, sid),
      ),
      currentAttempts: snapshot.adaptiveAttempts.filter((a) => isFromCurrentLocalSession(a, sid)),
      earlierAttempts: snapshot.adaptiveAttempts.filter((a) => !isFromCurrentLocalSession(a, sid)),
    };
  }, [snapshot]);

  useEffect(() => {
    if (!open || !snapshot) return;
    setSelectedQuizIds(new Set(partitioned.currentQuizzes.map((q) => q.id)));
    setSelectedRemixIds(new Set(partitioned.currentRemixes.map((r) => r.id)));
    setSelectedAttemptIds(new Set(partitioned.currentAttempts.map((a) => a.id)));
    setIncludeCurrentBookmarks(partitioned.currentBookmarks.length > 0);
    setIncludeEarlierBookmarks(false);
    setIncludeCurrentSearches(partitioned.currentSearches.length > 0);
    setIncludeEarlierSearches(false);
    setClearImportedFromLocal(true);
    setConfirmDiscardAll(false);
  }, [open, snapshot, partitioned]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onSkip();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, busy, onSkip]);

  if (!open || !snapshot || snapshot.totalCount === 0) return null;

  const selectedBookmarkIds = [
    ...(includeCurrentBookmarks ? partitioned.currentBookmarks.map((b) => b.questionId) : []),
    ...(includeEarlierBookmarks ? partitioned.earlierBookmarks.map((b) => b.questionId) : []),
  ];
  const selectedSearchIds = [
    ...(includeCurrentSearches ? partitioned.currentSearches.map((s) => s.id) : []),
    ...(includeEarlierSearches ? partitioned.earlierSearches.map((s) => s.id) : []),
  ];

  const totalSelectedCount =
    selectedQuizIds.size +
    selectedRemixIds.size +
    selectedAttemptIds.size +
    selectedBookmarkIds.length +
    selectedSearchIds.length;

  const toggleSetItem = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectCurrentSessionOnly = () => {
    setSelectedQuizIds(new Set(partitioned.currentQuizzes.map((q) => q.id)));
    setSelectedRemixIds(new Set(partitioned.currentRemixes.map((r) => r.id)));
    setSelectedAttemptIds(new Set(partitioned.currentAttempts.map((a) => a.id)));
    setIncludeCurrentBookmarks(partitioned.currentBookmarks.length > 0);
    setIncludeEarlierBookmarks(false);
    setIncludeCurrentSearches(partitioned.currentSearches.length > 0);
    setIncludeEarlierSearches(false);
  };

  const selectAllItems = () => {
    setSelectedQuizIds(new Set(snapshot.quizzes.map((q) => q.id)));
    setSelectedRemixIds(new Set(snapshot.remixedQuestions.map((r) => r.id)));
    setSelectedAttemptIds(new Set(snapshot.adaptiveAttempts.map((a) => a.id)));
    setIncludeCurrentBookmarks(partitioned.currentBookmarks.length > 0);
    setIncludeEarlierBookmarks(partitioned.earlierBookmarks.length > 0);
    setIncludeCurrentSearches(partitioned.currentSearches.length > 0);
    setIncludeEarlierSearches(partitioned.earlierSearches.length > 0);
  };

  const clearSelection = () => {
    setSelectedQuizIds(new Set());
    setSelectedRemixIds(new Set());
    setSelectedAttemptIds(new Set());
    setIncludeCurrentBookmarks(false);
    setIncludeEarlierBookmarks(false);
    setIncludeCurrentSearches(false);
    setIncludeEarlierSearches(false);
  };

  const handleImportSubmit = () => {
    if (totalSelectedCount === 0 || busy) return;
    void onImport({
      quizIds: Array.from(selectedQuizIds),
      savedQuestionIds: selectedBookmarkIds,
      remixIds: Array.from(selectedRemixIds),
      searchHistoryIds: selectedSearchIds,
      adaptiveAttemptIds: Array.from(selectedAttemptIds),
      clearImportedFromLocal,
    });
  };

  const hasCurrentSessionItems = snapshot.currentSessionCount > 0;
  const hasEarlierSessionItems = snapshot.earlierSessionCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-import-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={() => {
          if (!busy) onSkip();
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="local-import-modal-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                Local Only Data Found on This Browser
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Signed in as <strong className="text-[var(--text-primary)]">@{username}</strong>.
                Choose which local items belong to you before syncing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            disabled={busy}
            aria-label="Skip and close modal"
            className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-4 text-sm text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-xs">
            <span>
              Found <strong className="text-[var(--text-primary)]">{snapshot.totalCount}</strong>{' '}
              local item(s). Your synced account stays isolated unless you import them.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {hasCurrentSessionItems && (
                <button
                  type="button"
                  onClick={selectCurrentSessionOnly}
                  className="rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
                >
                  Select this session
                </button>
              )}
              <button
                type="button"
                onClick={selectAllItems}
                className="rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                Clear selection
              </button>
            </div>
          </div>

          {hasCurrentSessionItems && (
            <section className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                    From this browser session
                  </h3>
                </div>
                <Badge
                  variant="outline"
                  className="border-emerald-300 bg-emerald-100/70 text-[11px] text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  {snapshot.currentSessionCount} item(s)
                </Badge>
              </div>

              <div className="space-y-1.5">
                {partitioned.currentQuizzes.map((quiz) => (
                  <label
                    key={quiz.id}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedQuizIds.has(quiz.id)}
                      onChange={() => toggleSetItem(setSelectedQuizIds, quiz.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <FileQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {quiz.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Quiz · {quiz.questionIds.length} question(s) · Updated{' '}
                        {new Date(quiz.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.currentBookmarks.length > 0 && (
                  <label className="flex items-center gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCurrentBookmarks}
                      onChange={(e) => setIncludeCurrentBookmarks(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="font-medium text-[var(--text-primary)]">
                      {partitioned.currentBookmarks.length} bookmark(s) &amp; personal note(s)
                    </span>
                  </label>
                )}

                {partitioned.currentRemixes.map((remix) => (
                  <label
                    key={remix.id}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedRemixIds.has(remix.id)}
                      onChange={() => toggleSetItem(setSelectedRemixIds, remix.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        Remix: {remix.question.displayId}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        <FormattedText text={remix.question.questionText} />
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.currentAttempts.map((attempt) => (
                  <label
                    key={attempt.id}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedAttemptIds.has(attempt.id)}
                      onChange={() => toggleSetItem(setSelectedAttemptIds, attempt.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {attempt.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Adaptive attempt ({attempt.status === 'completed' ? 'Completed' : 'In progress'}) ·{' '}
                        {new Date(attempt.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.currentSearches.length > 0 && (
                  <label className="flex items-center gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCurrentSearches}
                      onChange={(e) => setIncludeCurrentSearches(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    <History className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span className="font-medium text-[var(--text-primary)]">
                      {partitioned.currentSearches.length} search history entry(ies)
                    </span>
                  </label>
                )}
              </div>
            </section>
          )}

          {hasEarlierSessionItems && (
            <section className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/60 p-3.5 dark:border-amber-800/80 dark:bg-amber-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-950 dark:text-amber-200">
                    From earlier browser sessions
                  </h3>
                </div>
                <Badge
                  variant="outline"
                  className="border-amber-400 bg-amber-100 text-[11px] text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                >
                  Earlier session — verify before importing on a shared computer
                </Badge>
              </div>

              <div className="space-y-1.5">
                {partitioned.earlierQuizzes.map((quiz) => (
                  <label
                    key={quiz.id}
                    className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer dark:border-amber-900/60"
                  >
                    <input
                      type="checkbox"
                      checked={selectedQuizIds.has(quiz.id)}
                      onChange={() => toggleSetItem(setSelectedQuizIds, quiz.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <FileQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {quiz.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Quiz · {quiz.questionIds.length} question(s) · Updated{' '}
                        {new Date(quiz.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.earlierBookmarks.length > 0 && (
                  <label className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer dark:border-amber-900/60">
                    <input
                      type="checkbox"
                      checked={includeEarlierBookmarks}
                      onChange={(e) => setIncludeEarlierBookmarks(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="font-medium text-[var(--text-primary)]">
                      {partitioned.earlierBookmarks.length} bookmark(s) &amp; personal note(s)
                    </span>
                  </label>
                )}

                {partitioned.earlierRemixes.map((remix) => (
                  <label
                    key={remix.id}
                    className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer dark:border-amber-900/60"
                  >
                    <input
                      type="checkbox"
                      checked={selectedRemixIds.has(remix.id)}
                      onChange={() => toggleSetItem(setSelectedRemixIds, remix.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        Remix: {remix.question.displayId}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        <FormattedText text={remix.question.questionText} />
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.earlierAttempts.map((attempt) => (
                  <label
                    key={attempt.id}
                    className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer dark:border-amber-900/60"
                  >
                    <input
                      type="checkbox"
                      checked={selectedAttemptIds.has(attempt.id)}
                      onChange={() => toggleSetItem(setSelectedAttemptIds, attempt.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {attempt.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Adaptive attempt ({attempt.status === 'completed' ? 'Completed' : 'In progress'}) ·{' '}
                        {new Date(attempt.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </label>
                ))}

                {partitioned.earlierSearches.length > 0 && (
                  <label className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs cursor-pointer dark:border-amber-900/60">
                    <input
                      type="checkbox"
                      checked={includeEarlierSearches}
                      onChange={(e) => setIncludeEarlierSearches(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    <History className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span className="font-medium text-[var(--text-primary)]">
                      {partitioned.earlierSearches.length} search history entry(ies)
                    </span>
                  </label>
                )}
              </div>
            </section>
          )}

          <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={clearImportedFromLocal}
              onChange={(e) => setClearImportedFromLocal(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-600"
            />
            <span>Remove imported items from Local Only storage after import</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-color)] px-6 py-3.5">
          {onDiscardLocal && (
            <div className="flex items-center gap-2">
              {!confirmDiscardAll ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmDiscardAll(true)}
                  className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Discard Local Data
                </Button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmDiscardAll(false);
                      void onDiscardLocal();
                    }}
                    className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                  >
                    Confirm Discard
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmDiscardAll(false)}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onSkip} disabled={busy}>
              Skip (Keep Separate)
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || totalSelectedCount === 0}
              onClick={handleImportSubmit}
            >
              <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import Selected ({totalSelectedCount})</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

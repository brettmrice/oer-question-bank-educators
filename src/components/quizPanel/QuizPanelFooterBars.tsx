import React from 'react';
import { ChevronsDownUp, ChevronsUpDown, Layers, X } from 'lucide-react';
import type { QuizTopicFilter } from '@/components/QuizTopicBreakdown';
import { Button, Card } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  hasPoolBackedGroups,
  type QuizSectionNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';
import { FocusedQuestionCounter } from './stores';
import type { FocusedQuestionStore } from './types';

interface QuizPanelFooterBarsProps {
  quiz: QuizWorkspaceRecord | null;
  authoringEnabled: boolean;
  selectedQuestionIds: Set<string>;
  onClearSelection: () => void;
  onBulkGroupQuestions?: (quizId: string, questionIds: string[]) => void | Promise<void>;
  onBulkMoveQuestionsToSection?: (
    quizId: string,
    questionIds: string[],
    targetSectionId: string | null,
  ) => void | Promise<void>;
  sectionsList: QuizSectionNode[];
  visibleItems: Array<{ question: QuestionRecord; originalIndex: number }>;
  totalQuestionsCount: number;
  loading: boolean;
  allVisibleExpanded: boolean;
  onToggleAllCollapsed: () => void;
  activeTopicFilter: QuizTopicFilter | null;
  onClearTopicFilter: () => void;
  focusedQuestionStore: FocusedQuestionStore;
  normalizedStructure: QuizStructure | null;
}

export function QuizPanelFooterBars({
  quiz,
  authoringEnabled,
  selectedQuestionIds,
  onClearSelection,
  onBulkGroupQuestions,
  onBulkMoveQuestionsToSection,
  sectionsList,
  visibleItems,
  totalQuestionsCount,
  loading,
  allVisibleExpanded,
  onToggleAllCollapsed,
  activeTopicFilter,
  onClearTopicFilter,
  focusedQuestionStore,
  normalizedStructure,
}: QuizPanelFooterBarsProps): React.ReactElement {
  return (
    <>
      {quiz && authoringEnabled && selectedQuestionIds.size > 0 && (
        <Card className="shrink-0 px-3.5 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              {selectedQuestionIds.size} selected
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onBulkGroupQuestions && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const ids = quiz.questionIds.filter((id) => selectedQuestionIds.has(id));
                    onClearSelection();
                    void onBulkGroupQuestions(quiz.id, ids);
                  }}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Group Selected</span>
                </Button>
              )}
              {onBulkMoveQuestionsToSection && sectionsList.length > 0 && (
                <Select
                  aria-label="Move selected questions to section"
                  value=""
                  placeholder="Move to Section…"
                  onChange={(secVal) => {
                    const ids = quiz.questionIds.filter((id) => selectedQuestionIds.has(id));
                    onClearSelection();
                    void onBulkMoveQuestionsToSection(
                      quiz.id,
                      ids,
                      secVal === '__root__' ? null : secVal,
                    );
                  }}
                  options={[
                    { value: '__root__', label: 'Top-Level (Unsectioned)' },
                    ...sectionsList.map((s) => ({ value: s.id, label: s.title })),
                  ]}
                  triggerClassName="h-7 text-xs"
                />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearSelection}
                className="h-7 px-2 text-xs"
              >
                Clear
              </Button>
            </div>
          </div>
        </Card>
      )}

      {(visibleItems.length > 0 || loading) && (
        <Card className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-fit flex-1 flex-wrap items-center justify-start gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={visibleItems.length === 0}
              aria-pressed={allVisibleExpanded}
              aria-label={
                allVisibleExpanded
                  ? 'Collapse all questions to stems'
                  : 'Expand all questions to show full details'
              }
              onClick={onToggleAllCollapsed}
              className="shrink-0 whitespace-nowrap"
            >
              {allVisibleExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Collapse All</span>
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Expand All</span>
                </>
              )}
            </Button>
            {activeTopicFilter && (
              <button
                type="button"
                onClick={onClearTopicFilter}
                aria-label={`Clear topic filter: ${activeTopicFilter.label}`}
                title="Click to clear topic filter"
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-[var(--cream-border)] bg-[var(--cream-surface)] px-2.5 py-1 text-xs font-medium text-[var(--cream-text)] transition-colors hover:bg-[var(--cream-surface-hover)] cursor-pointer"
              >
                <span className="truncate">{activeTopicFilter.label}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
          <FocusedQuestionCounter visibleItems={visibleItems} store={focusedQuestionStore} />
          <div className="flex min-w-fit flex-1 flex-wrap items-center justify-end gap-2">
            {loading ? (
              <span className="text-xs text-[var(--text-secondary)]">Loading…</span>
            ) : activeTopicFilter &&
              (totalQuestionsCount > 0 || !hasPoolBackedGroups(normalizedStructure)) ? (
              <span className="text-xs tabular-nums text-[var(--text-secondary)]">
                {visibleItems.length} of {totalQuestionsCount} in quiz
              </span>
            ) : null}
          </div>
        </Card>
      )}
    </>
  );
}

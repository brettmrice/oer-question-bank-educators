import React, { useCallback, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { QuizRootItem } from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';
import { SubscribedDropIndicator } from './stores';
import type { ManagedQuestionContainerInfo, PanelDropIndicatorStore } from './types';

export const QUIZ_PANEL_VIRTUALIZATION_THRESHOLD = 100;

function observeElementRectWithFallback(
  instance: { scrollElement: HTMLElement | null },
  cb: (rect: { width: number; height: number }) => void,
) {
  const el = instance.scrollElement;
  if (!el) return;
  const measure = () => {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      cb({ width: rect.width, height: rect.height });
    } else if (el.clientHeight > 0 || el.clientWidth > 0) {
      cb({ width: el.clientWidth || 700, height: el.clientHeight || 800 });
    } else {
      cb({ width: 700, height: 800 });
    }
  };
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(measure);
  ro.observe(el);
  return () => ro.disconnect();
}

interface VirtualizedFlatQuestionListProps {
  visibleItems: Array<{ question: QuestionRecord; originalIndex: number }>;
  totalQuestions: number;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  rootListRef: React.RefObject<HTMLDivElement | null>;
  virtualScrollToQuestionRef: React.MutableRefObject<((questionId: string) => void) | null>;
  renderManagedQuestion: (
    question: QuestionRecord,
    containerInfo: ManagedQuestionContainerInfo,
  ) => React.ReactElement;
}

export function VirtualizedFlatQuestionList({
  visibleItems,
  totalQuestions,
  scrollContainerRef,
  rootListRef,
  virtualScrollToQuestionRef,
  renderManagedQuestion,
}: VirtualizedFlatQuestionListProps): React.ReactElement {
  const getItemKey = useCallback(
    (index: number) => visibleItems[index]?.question.id ?? index,
    [visibleItems],
  );

  const rowVirtualizer = useVirtualizer({
    count: visibleItems.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 220,
    overscan: 6,
    gap: 16,
    initialRect: { width: 700, height: 800 },
    observeElementRect: observeElementRectWithFallback,
    getItemKey,
  });

  useEffect(() => {
    virtualScrollToQuestionRef.current = (questionId: string) => {
      const idx = visibleItems.findIndex(({ question }) => question.id === questionId);
      if (idx >= 0) {
        rowVirtualizer.scrollToIndex(idx, { align: 'start', behavior: 'smooth' });
      }
    };
    return () => {
      virtualScrollToQuestionRef.current = null;
    };
  }, [visibleItems, rowVirtualizer, virtualScrollToQuestionRef]);

  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <div
      ref={rootListRef}
      style={{
        height: `${rowVirtualizer.getTotalSize()}px`,
        width: '100%',
        position: 'relative',
      }}
    >
      {virtualItems.map((virtualRow) => {
        const item = visibleItems[virtualRow.index];
        if (!item) return null;
        return (
          <div
            key={item.question.id}
            data-index={virtualRow.index}
            ref={rowVirtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            {renderManagedQuestion(item.question, {
              sectionId: null,
              groupId: null,
              containerIndex: item.originalIndex,
              containerTotal: totalQuestions,
              flatIndex: item.originalIndex,
              flatTotal: totalQuestions,
            })}
          </div>
        );
      })}
    </div>
  );
}

interface VirtualizedStructuredQuestionListProps {
  items: QuizRootItem[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  rootListRef: React.RefObject<HTMLDivElement | null>;
  dropIndicatorStore: PanelDropIndicatorStore;
  renderRootItem: (item: QuizRootItem, rootIdx: number) => React.ReactElement | null;
}

export function VirtualizedStructuredQuestionList({
  items,
  scrollContainerRef,
  rootListRef,
  dropIndicatorStore,
  renderRootItem,
}: VirtualizedStructuredQuestionListProps): React.ReactElement {
  const getItemKey = useCallback(
    (index: number) => {
      const item = items[index];
      if (!item) return index;
      return item.type === 'question' ? `q:${item.questionId}` : item.id;
    },
    [items],
  );

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 260,
    overscan: 6,
    gap: 16,
    initialRect: { width: 700, height: 800 },
    observeElementRect: observeElementRectWithFallback,
    getItemKey,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <div ref={rootListRef} className="min-h-full">
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualItems.map((virtualRow) => {
          const item = items[virtualRow.index];
          if (!item) return null;
          const rendered = renderRootItem(item, virtualRow.index);
          if (!rendered) return null;
          return (
            <div
              key={getItemKey(virtualRow.index)}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {rendered}
            </div>
          );
        })}
      </div>
      <SubscribedDropIndicator anchorKey="root" store={dropIndicatorStore} mode="inside" />
    </div>
  );
}

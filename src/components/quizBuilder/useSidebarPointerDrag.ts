import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type { QuizContainerRef } from '@/lib/quizStructure';
import type { OutlineHoverInsertStore, SidebarDragPreviewStore } from './stores';
import {
  dropSlotToTargetIndex,
  isNoOpDropSlot,
  type OutlineDragPayload,
  type OutlineDropTarget,
  type OutlineTargetEntry,
} from './types';

interface UseSidebarPointerDragOptions {
  managedQuiz: QuizWorkspaceRecord | null;
  canDragList: boolean;
  canDragStructured: boolean;
  managedQuestionCount: number;
  manageScrollRef: React.RefObject<HTMLDivElement | null>;
  flatListRef: React.RefObject<HTMLDivElement | null>;
  outlineListRef: React.RefObject<HTMLDivElement | null>;
  questionRowRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  outlineTargetRefs: React.MutableRefObject<Map<string, OutlineTargetEntry>>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  dragPreviewStore: SidebarDragPreviewStore;
  outlineHoverInsertStore: OutlineHoverInsertStore;
  onReorderQuizQuestion?: (
    quizId: string,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
  onMoveQuizQuestion?: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => void | Promise<void>;
  onMoveQuizGroup?: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => void | Promise<void>;
  onMoveQuizSection?: (quizId: string, sectionId: string, toIndex: number) => void | Promise<void>;
  onReorderQuizContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
}

export function useSidebarPointerDrag({
  managedQuiz,
  canDragList,
  canDragStructured,
  managedQuestionCount,
  manageScrollRef,
  flatListRef,
  outlineListRef,
  questionRowRefs,
  outlineTargetRefs,
  suppressNextClickRef,
  dragPreviewStore,
  outlineHoverInsertStore,
  onReorderQuizQuestion,
  onMoveQuizQuestion,
  onMoveQuizGroup,
  onMoveQuizSection,
  onReorderQuizContainerItem,
}: UseSidebarPointerDragOptions) {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragDropSlot, setDragDropSlot] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);
  const dragDropSlotRef = useRef<number | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollVelocityRef = useRef(0);
  const lastDragClientYRef = useRef<number | null>(null);
  const managedQuestionCountRef = useRef(0);
  managedQuestionCountRef.current = managedQuestionCount;
  const pointerDragCleanupRef = useRef<(() => void) | null>(null);

  const outlineDragRef = useRef<OutlineDragPayload | null>(null);
  const [isOutlineDragging, setIsOutlineDragging] = useState(false);
  const [draggedOutlineKey, setDraggedOutlineKey] = useState<string | null>(null);
  const outlineDropTargetRef = useRef<OutlineDropTarget | null>(null);
  const [outlineDropIndicator, setOutlineDropIndicator] = useState<OutlineDropTarget | null>(null);

  const setOutlineDropIndicatorIfChanged = (next: OutlineDropTarget | null) => {
    setOutlineDropIndicator((prev) => {
      if (
        prev === next ||
        (prev &&
          next &&
          prev.anchorKey === next.anchorKey &&
          prev.position === next.position &&
          prev.sectionId === next.sectionId &&
          prev.groupId === next.groupId &&
          prev.slotIndex === next.slotIndex)
      ) {
        return prev;
      }
      return next;
    });
  };

  const stopAutoScroll = useCallback(() => {
    autoScrollVelocityRef.current = 0;
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const resetFlatDragRefsAndState = useCallback(() => {
    setDraggedIndex(null);
    setDragDropSlot(null);
    lastDragClientYRef.current = null;
    stopAutoScroll();
  }, [stopAutoScroll]);

  const computeDropSlot = useCallback(
    (clientY: number, itemCount: number): number => {
      for (let i = 0; i < itemCount; i += 1) {
        const el = questionRowRefs.current.get(i);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 0) continue;
        if (clientY < rect.top + rect.height / 2) {
          return i;
        }
      }
      return itemCount;
    },
    [questionRowRefs],
  );

  useEffect(() => {
    return () => {
      pointerDragCleanupRef.current?.();
      stopAutoScroll();
    };
  }, [stopAutoScroll]);

  const computeFlatSlotLineY = useCallback(
    (slot: number, itemCount: number): number | null => {
      if (slot < itemCount) {
        const rect = questionRowRefs.current.get(slot)?.getBoundingClientRect();
        if (rect && rect.height > 0) return rect.top - 3;
      }
      if (slot >= itemCount && itemCount > 0) {
        const rect = questionRowRefs.current.get(itemCount - 1)?.getBoundingClientRect();
        if (rect && rect.height > 0) return rect.bottom + 3;
      }
      return null;
    },
    [questionRowRefs],
  );

  const updateDragAutoScroll = useCallback(
    (clientY: number) => {
      const scrollEl = manageScrollRef.current;
      if (!scrollEl || scrollEl.scrollHeight <= scrollEl.clientHeight) {
        stopAutoScroll();
        return;
      }
      const EDGE_ZONE = 36;
      const MAX_SPEED = 8;
      const scrollRect = scrollEl.getBoundingClientRect();
      let velocity = 0;
      if (clientY < scrollRect.top + EDGE_ZONE && scrollEl.scrollTop > 0) {
        const ratio = Math.min(1, (scrollRect.top + EDGE_ZONE - clientY) / EDGE_ZONE);
        velocity = -Math.max(1.5, ratio * MAX_SPEED);
      } else if (
        clientY > scrollRect.bottom - EDGE_ZONE &&
        scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
      ) {
        const ratio = Math.min(1, (clientY - (scrollRect.bottom - EDGE_ZONE)) / EDGE_ZONE);
        velocity = Math.max(1.5, ratio * MAX_SPEED);
      }
      autoScrollVelocityRef.current = velocity;
      if (velocity !== 0 && autoScrollRafRef.current === null) {
        const step = () => {
          const container = manageScrollRef.current;
          const v = autoScrollVelocityRef.current;
          if (!container || v === 0) {
            autoScrollRafRef.current = null;
            return;
          }
          const prevTop = container.scrollTop;
          container.scrollTop += v;
          if (container.scrollTop === prevTop) {
            autoScrollVelocityRef.current = 0;
            autoScrollRafRef.current = null;
            return;
          }
          if (lastDragClientYRef.current !== null) {
            const updatedSlot = computeDropSlot(
              lastDragClientYRef.current,
              managedQuestionCountRef.current,
            );
            dragDropSlotRef.current = updatedSlot;
            setDragDropSlot((prev) => (prev === updatedSlot ? prev : updatedSlot));
            const lineY = computeFlatSlotLineY(updatedSlot, managedQuestionCountRef.current);
            if (lineY !== null) {
              dragPreviewStore.updateTop(lineY);
            }
          }
          autoScrollRafRef.current = window.requestAnimationFrame(step);
        };
        autoScrollRafRef.current = window.requestAnimationFrame(step);
      } else if (velocity === 0) {
        stopAutoScroll();
      }
    },
    [computeDropSlot, computeFlatSlotLineY, dragPreviewStore, manageScrollRef, stopAutoScroll],
  );

  const startFlatPointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    originalIndex: number,
    previewInfo: {
      label: string;
      slotLabel: string;
      bloomShort: string;
      difficulty: number;
    },
  ) => {
    if (!canDragList || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, form')) return;

    pointerDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const lockedLeft = rect.left;
    const previewWidth = rect.width > 0 ? rect.width : 240;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      pointerDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      stopAutoScroll();
      dragPreviewStore.set(null);
    };

    const resetFlatDragState = () => {
      draggedIndexRef.current = null;
      dragDropSlotRef.current = null;
      lastDragClientYRef.current = null;
      setDraggedIndex(null);
      setDragDropSlot(null);
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        outlineHoverInsertStore.clear();
        draggedIndexRef.current = originalIndex;
        dragDropSlotRef.current = null;
        setDraggedIndex(originalIndex);
        setDragDropSlot(null);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const listRect = (flatListRef.current ?? manageScrollRef.current)?.getBoundingClientRect();
      if (
        listRect &&
        listRect.width > 0 &&
        listRect.height > 0 &&
        (mx < listRect.left - 24 ||
          mx > listRect.right + 24 ||
          my < listRect.top - 24 ||
          my > listRect.bottom + 24)
      ) {
        dragDropSlotRef.current = null;
        lastDragClientYRef.current = null;
        setDragDropSlot(null);
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          outOfBounds: true,
          ...previewInfo,
        });
        stopAutoScroll();
        return;
      }

      lastDragClientYRef.current = my;
      const nextSlot = computeDropSlot(my, managedQuestionCountRef.current);
      dragDropSlotRef.current = nextSlot;
      setDragDropSlot((prev) => (prev === nextSlot ? prev : nextSlot));
      const lineY = computeFlatSlotLineY(nextSlot, managedQuestionCountRef.current) ?? lastLineY;
      lastLineY = lineY;
      dragPreviewStore.set({
        left: lockedLeft,
        top: lineY,
        width: previewWidth,
        outOfBounds: false,
        ...previewInfo,
      });
      updateDragAutoScroll(my);
    };

    const onPointerUp = (upEv: PointerEvent) => {
      const wasActive = active;
      const resolvedSlot =
        dragDropSlotRef.current ??
        (upEv.clientY > 0 ? computeDropSlot(upEv.clientY, managedQuestionCountRef.current) : null);
      cleanup();
      resetFlatDragState();
      if (wasActive && managedQuiz && !isNoOpDropSlot(originalIndex, resolvedSlot)) {
        void onReorderQuizQuestion?.(
          managedQuiz.id,
          originalIndex,
          dropSlotToTargetIndex(originalIndex, resolvedSlot!),
        );
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetFlatDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetFlatDragState();
      }
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
  };

  const executeOutlineDrop = (target: {
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  }) => {
    setOutlineDropIndicator(null);
    setIsOutlineDragging(false);
    const payload = outlineDragRef.current;
    outlineDragRef.current = null;
    if (!managedQuiz || !payload) return;

    if (payload.kind === 'question') {
      const sameContainer =
        payload.sectionId === target.sectionId && payload.groupId === target.groupId;
      if (sameContainer && target.slotIndex !== undefined && onReorderQuizContainerItem) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const ref: QuizContainerRef = target.groupId
          ? { type: 'group', groupId: target.groupId }
          : target.sectionId
            ? { type: 'section', sectionId: target.sectionId }
            : { type: 'root' };
        void onReorderQuizContainerItem(managedQuiz.id, ref, payload.index, toIndex);
        return;
      }
      if (!sameContainer) {
        void onMoveQuizQuestion?.(managedQuiz.id, payload.questionId, {
          sectionId: target.sectionId,
          groupId: target.groupId,
          index: target.slotIndex,
        });
      }
      return;
    }

    if (payload.kind === 'group' && target.groupId === null) {
      if (
        payload.sectionId === target.sectionId &&
        target.slotIndex !== undefined &&
        onReorderQuizContainerItem
      ) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const ref: QuizContainerRef = target.sectionId
          ? { type: 'section', sectionId: target.sectionId }
          : { type: 'root' };
        void onReorderQuizContainerItem(managedQuiz.id, ref, payload.index, toIndex);
        return;
      }
      if (payload.sectionId !== target.sectionId) {
        void onMoveQuizGroup?.(
          managedQuiz.id,
          payload.groupId,
          target.sectionId,
          target.slotIndex,
        );
      }
      return;
    }

    if (
      payload.kind === 'section' &&
      target.sectionId === null &&
      target.groupId === null &&
      target.slotIndex !== undefined
    ) {
      if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
        return;
      }
      const toIndex =
        target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
      void onMoveQuizSection?.(managedQuiz.id, payload.sectionId, toIndex);
    }
  };

  const startOutlinePointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    payload: OutlineDragPayload,
    anchorKey: string,
    previewInfo: {
      label: string;
      slotLabel?: string;
      bloomShort?: string;
      difficulty?: number;
    },
  ) => {
    if (!canDragStructured || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, form')) return;

    pointerDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const lockedLeft = rect.left;
    const previewWidth = rect.width > 0 ? rect.width : 240;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      pointerDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      dragPreviewStore.set(null);
    };

    const resetOutlineDragState = () => {
      outlineDragRef.current = null;
      outlineDropTargetRef.current = null;
      setIsOutlineDragging(false);
      setDraggedOutlineKey(null);
      setOutlineDropIndicator(null);
    };

    const resolveOutlineTargetAt = (clientX: number, clientY: number) => {
      const listRect = outlineListRef.current?.getBoundingClientRect();
      if (
        listRect &&
        listRect.width > 0 &&
        listRect.height > 0 &&
        (clientX < listRect.left - 24 ||
          clientX > listRect.right + 24 ||
          clientY < listRect.top - 24 ||
          clientY > listRect.bottom + 24)
      ) {
        return null;
      }

      let bestMatch: {
        entry: OutlineTargetEntry;
        rect: DOMRect;
      } | null = null;
      let topRootMatch: { entry: OutlineTargetEntry; rect: DOMRect } | null = null;
      let bottomRootMatch: { entry: OutlineTargetEntry; rect: DOMRect } | null = null;
      let nearestMatch: { entry: OutlineTargetEntry; rect: DOMRect; dist: number } | null = null;

      for (const entry of outlineTargetRefs.current.values()) {
        const r = entry.el.getBoundingClientRect();
        if (r.height <= 0) continue;

        if (entry.sectionId === null && entry.groupId === null) {
          if (!topRootMatch || entry.index < topRootMatch.entry.index) {
            topRootMatch = { entry, rect: r };
          }
          if (!bottomRootMatch || entry.index > bottomRootMatch.entry.index) {
            bottomRootMatch = { entry, rect: r };
          }
        }

        if (
          payload.kind === 'question' &&
          entry.kind !== 'question' &&
          entry.kind !== 'group' &&
          entry.kind !== 'section'
        ) {
          continue;
        }
        if (
          payload.kind === 'group' &&
          ((entry.kind === 'question' && entry.groupId !== null) ||
            (entry.kind !== 'question' && entry.kind !== 'group' && entry.kind !== 'section'))
        ) {
          continue;
        }
        if (
          payload.kind === 'section' &&
          entry.kind !== 'section' &&
          (entry.sectionId !== null || entry.groupId !== null)
        ) {
          continue;
        }
        if (clientY >= r.top && clientY <= r.bottom) {
          if (!bestMatch || r.height < bestMatch.rect.height) {
            bestMatch = { entry, rect: r };
          }
        } else {
          const dist = clientY < r.top ? r.top - clientY : clientY - r.bottom;
          if (
            !nearestMatch ||
            dist < nearestMatch.dist ||
            (dist === nearestMatch.dist && r.height < nearestMatch.rect.height)
          ) {
            nearestMatch = { entry, rect: r, dist };
          }
        }
      }

      if (!bestMatch) {
        if (topRootMatch && clientY < topRootMatch.rect.top) {
          return {
            anchorKey: topRootMatch.entry.anchorKey,
            position: 'before' as const,
            sectionId: null,
            groupId: null,
            slotIndex: 0,
          };
        }
        if (bottomRootMatch && clientY > bottomRootMatch.rect.bottom) {
          return {
            anchorKey: bottomRootMatch.entry.anchorKey,
            position: 'after' as const,
            sectionId: null,
            groupId: null,
            slotIndex: bottomRootMatch.entry.index + 1,
          };
        }
        if (nearestMatch) {
          const { entry: nEntry, rect: nRect } = nearestMatch;
          const isBefore = clientY < nRect.top;
          return {
            anchorKey: nEntry.anchorKey,
            position: isBefore ? ('before' as const) : ('after' as const),
            sectionId: nEntry.kind === 'section' ? null : nEntry.sectionId,
            groupId: nEntry.kind === 'question' ? nEntry.groupId : null,
            slotIndex: isBefore ? nEntry.index : nEntry.index + 1,
          };
        }
        return {
          anchorKey: 'root',
          position: 'inside' as const,
          sectionId: null,
          groupId: null,
        };
      }

      const { entry, rect: r } = bestMatch;
      if (entry.kind === 'question') {
        const isTopHalf = clientY < r.top + r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTopHalf ? ('before' as const) : ('after' as const),
          sectionId: entry.sectionId,
          groupId: entry.groupId,
          slotIndex: isTopHalf ? entry.index : entry.index + 1,
        };
      }

      if (entry.kind === 'group') {
        if (payload.kind === 'group' || payload.kind === 'section') {
          const isTopHalf = clientY < r.top + r.height / 2;
          return {
            anchorKey: entry.anchorKey,
            position: isTopHalf ? ('before' as const) : ('after' as const),
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: isTopHalf ? entry.index : entry.index + 1,
          };
        }
        const relY = (clientY - r.top) / r.height;
        if (relY < 0.25) {
          return {
            anchorKey: entry.anchorKey,
            position: 'before' as const,
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: entry.index,
          };
        }
        if (relY > 0.75 && entry.isCollapsed) {
          return {
            anchorKey: entry.anchorKey,
            position: 'after' as const,
            sectionId: entry.sectionId,
            groupId: null,
            slotIndex: entry.index + 1,
          };
        }
        return {
          anchorKey: entry.anchorKey,
          position: 'inside' as const,
          sectionId: entry.sectionId,
          groupId: entry.anchorKey.replace(/^og:/, ''),
        };
      }

      // section
      if (payload.kind === 'section') {
        const isTopHalf = clientY < r.top + r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTopHalf ? ('before' as const) : ('after' as const),
          sectionId: null,
          groupId: null,
          slotIndex: isTopHalf ? entry.index : entry.index + 1,
        };
      }
      const relY = (clientY - r.top) / r.height;
      if (relY < 0.25) {
        return {
          anchorKey: entry.anchorKey,
          position: 'before' as const,
          sectionId: null,
          groupId: null,
          slotIndex: entry.index,
        };
      }
      if (relY > 0.75 && entry.isCollapsed) {
        return {
          anchorKey: entry.anchorKey,
          position: 'after' as const,
          sectionId: null,
          groupId: null,
          slotIndex: entry.index + 1,
        };
      }
      return {
        anchorKey: entry.anchorKey,
        position: 'inside' as const,
        sectionId: entry.sectionId,
        groupId: null,
      };
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        outlineHoverInsertStore.clear();
        outlineDragRef.current = payload;
        setIsOutlineDragging(true);
        setDraggedOutlineKey(anchorKey);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const next = resolveOutlineTargetAt(mx, my);
      outlineDropTargetRef.current = next;
      setOutlineDropIndicatorIfChanged(next);

      if (!next) {
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          outOfBounds: true,
          ...previewInfo,
        });
        return;
      }

      let lineY: number | null = null;
      if (next.anchorKey !== 'root') {
        const targetRect = outlineTargetRefs.current
          .get(next.anchorKey)
          ?.el.getBoundingClientRect();
        if (targetRect && targetRect.height > 0) {
          lineY =
            next.position === 'before'
              ? targetRect.top - 3
              : next.position === 'after'
                ? targetRect.bottom + 3
                : targetRect.bottom + 4;
        }
      } else {
        const rootRect = outlineListRef.current?.getBoundingClientRect();
        if (rootRect && rootRect.height > 0) {
          lineY = rootRect.bottom - 8;
        }
      }
      if (lineY !== null) {
        lastLineY = lineY;
      }
      dragPreviewStore.set({
        left: lockedLeft,
        top: lastLineY,
        width: previewWidth,
        outOfBounds: false,
        ...previewInfo,
      });
    };

    const onPointerUp = () => {
      const wasActive = active;
      const target = outlineDropTargetRef.current;
      cleanup();
      setDraggedOutlineKey(null);
      outlineDropTargetRef.current = null;
      if (wasActive && target) {
        executeOutlineDrop({
          sectionId: target.sectionId,
          groupId: target.groupId,
          slotIndex: target.slotIndex,
        });
      } else {
        resetOutlineDragState();
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetOutlineDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetOutlineDragState();
      }
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
  };

  return {
    draggedIndex,
    dragDropSlot,
    isOutlineDragging,
    draggedOutlineKey,
    outlineDropIndicator,
    stopAutoScroll,
    resetFlatDragRefsAndState,
    startFlatPointerDrag,
    startOutlinePointerDrag,
  };
}

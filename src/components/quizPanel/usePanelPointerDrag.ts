import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { QuizContainerRef } from '@/lib/quizStructure';
import type {
  CachedPanelTarget,
  DragPayload,
  HoveredInsertStore,
  PanelDragPreviewStore,
  PanelDragSnapshot,
  PanelDropIndicatorState,
  PanelDropIndicatorStore,
  PanelTargetEntry,
} from './types';

interface UsePanelPointerDragOptions {
  quizId: string | null;
  canDrag: boolean;
  hasContainerStructure: boolean;
  panelRootRef: React.RefObject<HTMLDivElement | null>;
  quizListRef: React.RefObject<HTMLDivElement | null>;
  rootListRef: React.RefObject<HTMLDivElement | null>;
  panelTargetRefs: React.MutableRefObject<Map<string, PanelTargetEntry>>;
  isDraggingAnyRef: React.MutableRefObject<boolean>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  hoveredInsertStore: HoveredInsertStore;
  dropIndicatorStore: PanelDropIndicatorStore;
  dragPreviewStore: PanelDragPreviewStore;
  syncEffectiveFocusedQuestion: () => void;
  onReorderQuestion: (quizId: string, fromIndex: number, toIndex: number) => void | Promise<void>;
  onMoveQuestion?: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => void | Promise<void>;
  onMoveGroup?: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => void | Promise<void>;
  onMoveSection?: (quizId: string, sectionId: string, toIndex: number) => void | Promise<void>;
  onReorderContainerItem?: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => void | Promise<void>;
}

export function usePanelPointerDrag({
  quizId,
  canDrag,
  hasContainerStructure,
  panelRootRef,
  quizListRef,
  rootListRef,
  panelTargetRefs,
  isDraggingAnyRef,
  suppressNextClickRef,
  hoveredInsertStore,
  dropIndicatorStore,
  dragPreviewStore,
  syncEffectiveFocusedQuestion,
  onReorderQuestion,
  onMoveQuestion,
  onMoveGroup,
  onMoveSection,
  onReorderContainerItem,
}: UsePanelPointerDragOptions) {
  const dragPayloadRef = useRef<DragPayload | null>(null);
  const panelDragCleanupRef = useRef<(() => void) | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollVelocityRef = useRef(0);
  const lastDragClientYRef = useRef<number | null>(null);
  const dropIndicatorRef = useRef<PanelDropIndicatorState | null>(null);
  const draggedPanelKeyRef = useRef<string | null>(null);
  const dropInsideKeyRef = useRef<string | null>(null);

  const stopPanelAutoScroll = useCallback(() => {
    autoScrollVelocityRef.current = 0;
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      panelDragCleanupRef.current?.();
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current);
        autoScrollRafRef.current = null;
      }
    };
  }, []);

  const setPanelDropIndicator = useCallback(
    (next: PanelDropIndicatorState | null) => {
      dropIndicatorRef.current = next;
      dropIndicatorStore.set(next);
      const nextInsideKey = next && next.position === 'inside' ? next.anchorKey : null;
      if (dropInsideKeyRef.current !== nextInsideKey) {
        if (dropInsideKeyRef.current) {
          panelTargetRefs.current
            .get(dropInsideKeyRef.current)
            ?.el.removeAttribute('data-drop-inside');
        }
        if (nextInsideKey) {
          panelTargetRefs.current.get(nextInsideKey)?.el.setAttribute('data-drop-inside', 'true');
        }
        dropInsideKeyRef.current = nextInsideKey;
      }
    },
    [dropIndicatorStore, panelTargetRefs],
  );

  const setPanelDragging = useCallback(
    (active: boolean, draggedKey: string | null) => {
      isDraggingAnyRef.current = active;
      if (panelRootRef.current) {
        if (active) {
          panelRootRef.current.setAttribute('data-panel-dragging', 'true');
        } else {
          panelRootRef.current.removeAttribute('data-panel-dragging');
        }
      }
      if (draggedPanelKeyRef.current && draggedPanelKeyRef.current !== draggedKey) {
        panelTargetRefs.current
          .get(draggedPanelKeyRef.current)
          ?.el.removeAttribute('data-dragged-item');
      }
      draggedPanelKeyRef.current = draggedKey;
      if (draggedKey) {
        panelTargetRefs.current.get(draggedKey)?.el.setAttribute('data-dragged-item', 'true');
      }
      syncEffectiveFocusedQuestion();
    },
    [isDraggingAnyRef, panelRootRef, panelTargetRefs, syncEffectiveFocusedQuestion],
  );

  const executeDrop = (target: {
    sectionId: string | null;
    groupId: string | null;
    slotIndex?: number;
  }) => {
    const payload = dragPayloadRef.current;
    dragPayloadRef.current = null;
    setPanelDragging(false, null);
    setPanelDropIndicator(null);
    if (!quizId || !payload) return;

    if (payload.kind === 'question') {
      const sameContainer =
        payload.sectionId === target.sectionId && payload.groupId === target.groupId;
      if (sameContainer && target.slotIndex !== undefined) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        if (hasContainerStructure && onReorderContainerItem) {
          const container: QuizContainerRef = target.groupId
            ? { type: 'group', groupId: target.groupId }
            : target.sectionId
              ? { type: 'section', sectionId: target.sectionId }
              : { type: 'root' };
          void onReorderContainerItem(quizId, container, payload.index, toIndex);
        } else if (!hasContainerStructure) {
          void onReorderQuestion(quizId, payload.index, toIndex);
        }
        return;
      }
      if (!sameContainer) {
        void onMoveQuestion?.(quizId, payload.questionId, {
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
        onReorderContainerItem
      ) {
        if (target.slotIndex === payload.index || target.slotIndex === payload.index + 1) {
          return;
        }
        const toIndex =
          target.slotIndex > payload.index ? target.slotIndex - 1 : target.slotIndex;
        const container: QuizContainerRef = target.sectionId
          ? { type: 'section', sectionId: target.sectionId }
          : { type: 'root' };
        void onReorderContainerItem(quizId, container, payload.index, toIndex);
        return;
      }
      if (payload.sectionId !== target.sectionId) {
        void onMoveGroup?.(quizId, payload.groupId, target.sectionId, target.slotIndex);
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
      void onMoveSection?.(quizId, payload.sectionId, toIndex);
    }
  };

  const capturePanelDragSnapshot = (): PanelDragSnapshot => {
    const scrollEl = quizListRef.current;
    const startScrollTop = scrollEl?.scrollTop ?? 0;
    const listEl = rootListRef.current ?? scrollEl;
    const rawListRect = listEl?.getBoundingClientRect();
    const listRect =
      rawListRect && rawListRect.width > 0 && rawListRect.height > 0
        ? {
            left: rawListRect.left,
            right: rawListRect.right,
            top: rawListRect.top,
            bottom: rawListRect.bottom,
            width: rawListRect.width,
            height: rawListRect.height,
          }
        : null;
    const rawRootRect = rootListRef.current?.getBoundingClientRect();
    const rootRect =
      rawRootRect && rawRootRect.height > 0
        ? { bottom: rawRootRect.bottom, height: rawRootRect.height }
        : null;

    const targets: CachedPanelTarget[] = [];
    const byKey = new Map<string, CachedPanelTarget>();
    for (const entry of panelTargetRefs.current.values()) {
      const r = entry.el.getBoundingClientRect();
      if (r.height <= 0) continue;
      const cached: CachedPanelTarget = {
        entry,
        top: r.top,
        bottom: r.bottom,
        height: r.height,
      };
      targets.push(cached);
      byKey.set(entry.anchorKey, cached);
    }

    return {
      startScrollTop,
      listRectUsesRoot: Boolean(rootListRef.current),
      listRect,
      rootRect,
      targets,
      byKey,
    };
  };

  const resolvePanelDropAt = (
    payload: DragPayload,
    clientX: number,
    clientY: number,
    snapshot: PanelDragSnapshot,
  ) => {
    const scrollDelta = (quizListRef.current?.scrollTop ?? 0) - snapshot.startScrollTop;
    const listRect = snapshot.listRect;
    if (listRect) {
      const listTop = snapshot.listRectUsesRoot ? listRect.top - scrollDelta : listRect.top;
      const listBottom = snapshot.listRectUsesRoot ? listRect.bottom - scrollDelta : listRect.bottom;
      if (
        clientX < listRect.left - 32 ||
        clientX > listRect.right + 32 ||
        clientY < listTop - 32 ||
        clientY > listBottom + 32
      ) {
        return null;
      }
    }

    type TargetRect = { top: number; bottom: number; height: number };

    let bestMatch: {
      entry: PanelTargetEntry;
      rect: TargetRect;
    } | null = null;
    let topRootMatch: { entry: PanelTargetEntry; rect: TargetRect } | null = null;
    let bottomRootMatch: { entry: PanelTargetEntry; rect: TargetRect } | null = null;
    let nearestMatch: { entry: PanelTargetEntry; rect: TargetRect; dist: number } | null = null;

    for (const cached of snapshot.targets) {
      const { entry, height } = cached;
      const r: TargetRect = {
        top: cached.top - scrollDelta,
        bottom: cached.bottom - scrollDelta,
        height,
      };

      if (entry.sectionId === null && entry.groupId === null) {
        if (!topRootMatch || entry.index < topRootMatch.entry.index) {
          topRootMatch = { entry, rect: r };
        }
        if (!bottomRootMatch || entry.index > bottomRootMatch.entry.index) {
          bottomRootMatch = { entry, rect: r };
        }
      }

      if (payload.kind === 'question') {
        // valid for question, group, and section targets
      } else if (payload.kind === 'group') {
        if (entry.kind === 'question' && entry.groupId !== null) {
          continue;
        }
      } else if (payload.kind === 'section') {
        if (entry.kind !== 'section' && (entry.sectionId !== null || entry.groupId !== null)) {
          continue;
        }
      } else {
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
      if (hasContainerStructure) {
        return {
          anchorKey: 'root',
          position: 'inside' as const,
          sectionId: null,
          groupId: null,
        };
      }
      return null;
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
      if (payload.kind === 'group' || payload.kind === 'section' || entry.isPoolBacked) {
        const isTopHalf = clientY < r.top + r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTopHalf ? ('before' as const) : ('after' as const),
          sectionId: entry.sectionId,
          groupId: null,
          slotIndex: isTopHalf ? entry.index : entry.index + 1,
        };
      }
      const relY = clientY - r.top;
      const edge = Math.min(18, r.height * 0.25);
      if (relY < edge || relY > r.height - (entry.isCollapsed ? edge : 12)) {
        const isTop = relY < r.height / 2;
        return {
          anchorKey: entry.anchorKey,
          position: isTop ? ('before' as const) : ('after' as const),
          sectionId: entry.sectionId,
          groupId: null,
          slotIndex: isTop ? entry.index : entry.index + 1,
        };
      }
      return {
        anchorKey: entry.anchorKey,
        position: 'inside' as const,
        sectionId: entry.sectionId,
        groupId: entry.groupId,
      };
    }

    // section
    const relY = clientY - r.top;
    const edge = Math.min(18, r.height * 0.25);
    if (
      payload.kind === 'section' ||
      relY < edge ||
      relY > r.height - (entry.isCollapsed ? edge : 12)
    ) {
      const isTop = relY < r.height / 2;
      return {
        anchorKey: entry.anchorKey,
        position: isTop ? ('before' as const) : ('after' as const),
        sectionId: null,
        groupId: null,
        slotIndex: isTop ? entry.index : entry.index + 1,
      };
    }
    return {
      anchorKey: entry.anchorKey,
      position: 'inside' as const,
      sectionId: entry.sectionId,
      groupId: null,
    };
  };

  const computePanelLineY = (
    target: {
      anchorKey: string;
      position: 'before' | 'after' | 'inside';
    } | null,
    snapshot: PanelDragSnapshot,
  ): number | null => {
    if (!target) return null;
    const scrollDelta = (quizListRef.current?.scrollTop ?? 0) - snapshot.startScrollTop;
    if (target.anchorKey !== 'root') {
      const cached = snapshot.byKey.get(target.anchorKey);
      if (cached && cached.height > 0) {
        const top = cached.top - scrollDelta;
        const bottom = cached.bottom - scrollDelta;
        return target.position === 'before'
          ? top - 8
          : target.position === 'after'
            ? bottom + 8
            : bottom - 6;
      }
      return null;
    }
    if (snapshot.rootRect && snapshot.rootRect.height > 0) {
      return snapshot.rootRect.bottom - scrollDelta - 8;
    }
    return null;
  };

  const updatePanelAutoScroll = (
    payload: DragPayload,
    clientX: number,
    clientY: number,
    getSnapshot: () => PanelDragSnapshot | null,
  ) => {
    const scrollEl = quizListRef.current;
    if (!scrollEl || scrollEl.scrollHeight <= scrollEl.clientHeight) {
      stopPanelAutoScroll();
      return;
    }
    const EDGE_ZONE = 48;
    const MAX_SPEED = 10;
    const scrollRect = scrollEl.getBoundingClientRect();
    let velocity = 0;
    if (clientY < scrollRect.top + EDGE_ZONE && scrollEl.scrollTop > 0) {
      const ratio = Math.min(1, (scrollRect.top + EDGE_ZONE - clientY) / EDGE_ZONE);
      velocity = -Math.max(2, ratio * MAX_SPEED);
    } else if (
      clientY > scrollRect.bottom - EDGE_ZONE &&
      scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
    ) {
      const ratio = Math.min(1, (clientY - (scrollRect.bottom - EDGE_ZONE)) / EDGE_ZONE);
      velocity = Math.max(2, ratio * MAX_SPEED);
    }
    autoScrollVelocityRef.current = velocity;
    if (velocity !== 0 && autoScrollRafRef.current === null) {
      const step = () => {
        const container = quizListRef.current;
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
        const snap = getSnapshot();
        if (lastDragClientYRef.current !== null && snap) {
          const updated = resolvePanelDropAt(
            payload,
            clientX,
            lastDragClientYRef.current,
            snap,
          );
          setPanelDropIndicator(updated);
          if (updated) {
            const lineY = computePanelLineY(updated, snap);
            if (lineY !== null) {
              dragPreviewStore.updateTop(lineY);
            }
          }
        }
        autoScrollRafRef.current = window.requestAnimationFrame(step);
      };
      autoScrollRafRef.current = window.requestAnimationFrame(step);
    } else if (velocity === 0) {
      stopPanelAutoScroll();
    }
  };

  const startPanelPointerDrag = (
    e: React.PointerEvent<HTMLElement>,
    payload: DragPayload,
    draggedKey: string,
    previewLabel: string,
  ) => {
    if (!canDrag || (e.button !== undefined && e.button !== 0)) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        'button, input, textarea, select, label, a, [role="checkbox"], [role="combobox"], [role="menu"]',
      )
    ) {
      return;
    }

    panelDragCleanupRef.current?.();

    const startX = Number.isFinite(e.clientX) ? e.clientX : 0;
    const startY = Number.isFinite(e.clientY) ? e.clientY : 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const previewWidth = rect.width > 0 ? Math.min(rect.width, 320) : 260;
    const lockedLeft = rect.width > 0 ? rect.left + (rect.width - previewWidth) / 2 : 0;
    let lastLineY = rect.height > 0 ? rect.top + rect.height / 2 : startY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    let active = false;
    let dragSnapshot: PanelDragSnapshot | null = null;

    const onResize = () => {
      if (active) {
        dragSnapshot = capturePanelDragSnapshot();
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      panelDragCleanupRef.current = null;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      stopPanelAutoScroll();
      dragPreviewStore.set(null);
      dragSnapshot = null;
    };

    const resetDragState = () => {
      dragPayloadRef.current = null;
      lastDragClientYRef.current = null;
      setPanelDragging(false, null);
      setPanelDropIndicator(null);
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      const mx = Number.isFinite(moveEv.clientX) ? moveEv.clientX : 0;
      const my = Number.isFinite(moveEv.clientY) ? moveEv.clientY : 0;
      if (!active) {
        if (Math.hypot(mx - startX, my - startY) < 4) return;
        active = true;
        suppressNextClickRef.current = true;
        hoveredInsertStore.set(null);
        dragPayloadRef.current = payload;
        dragSnapshot = capturePanelDragSnapshot();
        setPanelDragging(true, draggedKey);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      if (!dragSnapshot) {
        dragSnapshot = capturePanelDragSnapshot();
      }

      lastDragClientYRef.current = my;
      const next = resolvePanelDropAt(payload, mx, my, dragSnapshot);
      setPanelDropIndicator(next);
      if (!next) {
        dragPreviewStore.set({
          left: lockedLeft,
          top: lastLineY,
          width: previewWidth,
          label: previewLabel,
          outOfBounds: true,
        });
        stopPanelAutoScroll();
        return;
      }
      const lineY = computePanelLineY(next, dragSnapshot) ?? lastLineY;
      lastLineY = lineY;
      dragPreviewStore.set({
        left: lockedLeft,
        top: lineY,
        width: previewWidth,
        label: previewLabel,
        outOfBounds: false,
      });
      updatePanelAutoScroll(payload, mx, my, () => dragSnapshot);
    };

    const onPointerUp = () => {
      const wasActive = active;
      const resolved = dropIndicatorRef.current;
      cleanup();
      if (wasActive && resolved) {
        executeDrop({
          sectionId: resolved.sectionId,
          groupId: resolved.groupId,
          slotIndex: resolved.slotIndex,
        });
      } else {
        resetDragState();
      }
    };

    const onPointerCancel = () => {
      cleanup();
      resetDragState();
    };

    const onKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape') {
        cleanup();
        resetDragState();
      }
    };

    panelDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
  };

  return {
    startPanelPointerDrag,
  };
}

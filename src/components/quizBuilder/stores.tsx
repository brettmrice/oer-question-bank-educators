import React, { useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical } from 'lucide-react';
import { QuizInsertLine } from '@/components/QuizStructureControls';
import { cn } from '@/lib/utils';

export interface SidebarDragPreviewState {
  left: number;
  top: number;
  width: number;
  label: string;
  slotLabel?: string;
  bloomShort?: string;
  difficulty?: number;
  outOfBounds?: boolean;
}

export interface SidebarDragPreviewStore {
  get: () => SidebarDragPreviewState | null;
  set: (next: SidebarDragPreviewState | null) => void;
  updateTop: (top: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createSidebarDragPreviewStore(): SidebarDragPreviewStore {
  let current: SidebarDragPreviewState | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    get: () => current,
    set: (next) => {
      if (
        current === next ||
        (current &&
          next &&
          current.left === next.left &&
          current.top === next.top &&
          current.width === next.width &&
          current.label === next.label &&
          current.slotLabel === next.slotLabel &&
          current.bloomShort === next.bloomShort &&
          current.difficulty === next.difficulty &&
          Boolean(current.outOfBounds) === Boolean(next.outOfBounds))
      ) {
        return;
      }
      current = next;
      notify();
    },
    updateTop: (top) => {
      if (!current || current.outOfBounds || current.top === top) return;
      current = { ...current, top };
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const SidebarDragPreviewPortal = React.memo(function SidebarDragPreviewPortal({
  store,
}: {
  store: SidebarDragPreviewStore;
}) {
  const dragPreview = useSyncExternalStore(store.subscribe, store.get);
  if (!dragPreview || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-drag-preview="true"
      data-out-of-bounds={dragPreview.outOfBounds ? 'true' : undefined}
      aria-hidden="true"
      style={{
        left: dragPreview.left,
        top: dragPreview.top,
        width: dragPreview.width,
      }}
      className={cn(
        'pointer-events-none fixed z-[100] -translate-y-1/2 transition-[top,opacity] duration-100 ease-out motion-reduce:transition-none',
        dragPreview.outOfBounds && 'opacity-50',
      )}
    >
      <div className="flex origin-center animate-drag-preview-squeeze items-center gap-1.5 rounded-lg border border-indigo-400/70 bg-[var(--bg-surface)]/85 px-2 py-1.5 text-left shadow-lg ring-1 ring-indigo-500/20 backdrop-blur-[1px]">
        <GripVertical className="h-3 w-3 shrink-0 text-indigo-500/80" />
        {dragPreview.slotLabel && (
          <span className="shrink-0 text-[11px] font-semibold text-[var(--text-secondary)] opacity-75 tabular-nums">
            {dragPreview.slotLabel}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--text-primary)] opacity-75">
          {dragPreview.label}
        </span>
        {dragPreview.bloomShort && (
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)] opacity-75">
            {dragPreview.bloomShort}
          </span>
        )}
        {dragPreview.difficulty !== undefined && (
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)] opacity-75 tabular-nums">
            {dragPreview.difficulty}
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
});

export function createOutlineHoverInsertStore() {
  let current: { key: string; position: 'above' | 'below' } | null = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) listener();
  };

  return {
    set(key: string, position: 'above' | 'below') {
      if (current && current.key === key && current.position === position) return;
      const prevKey = current?.key;
      current = { key, position };
      if (prevKey && prevKey !== key) notifyKey(prevKey);
      notifyKey(key);
    },
    clearIfKey(key: string) {
      if (!current || current.key !== key) return;
      current = null;
      notifyKey(key);
    },
    clear() {
      if (!current) return;
      const prevKey = current.key;
      current = null;
      notifyKey(prevKey);
    },
    getForKey(key: string): 'above' | 'below' | null {
      return current && current.key === key ? current.position : null;
    },
    subscribeKey(key: string, listener: () => void) {
      let set = listenersByKey.get(key);
      if (!set) {
        set = new Set();
        listenersByKey.set(key, set);
      }
      set.add(listener);
      return () => {
        set?.delete(listener);
        if (set && set.size === 0) listenersByKey.delete(key);
      };
    },
  };
}

export type OutlineHoverInsertStore = ReturnType<typeof createOutlineHoverInsertStore>;

export const SubscribedOutlineHoverInsert = React.memo(function SubscribedOutlineHoverInsert({
  store,
  insertKey,
  position,
  allowSection,
  allowGroup,
  onInsertSection,
  onInsertGroup,
  hoverGroup,
  hidden,
  ariaLabel,
}: {
  store: OutlineHoverInsertStore;
  insertKey: string;
  position: 'above' | 'below';
  allowSection: boolean;
  allowGroup: boolean;
  onInsertSection?: () => void;
  onInsertGroup?: () => void;
  hoverGroup: 'root' | 'sec';
  hidden: boolean;
  ariaLabel: string;
}) {
  const hoveredPos = useSyncExternalStore(
    useCallback((listener) => store.subscribeKey(insertKey, listener), [store, insertKey]),
    () => store.getForKey(insertKey),
  );
  return (
    <QuizInsertLine
      compact
      position={position}
      visible={hoveredPos === position}
      allowSection={allowSection}
      allowGroup={allowGroup}
      onInsertSection={onInsertSection}
      onInsertGroup={onInsertGroup}
      hoverGroup={hoverGroup}
      hidden={hidden}
      ariaLabel={ariaLabel}
    />
  );
});

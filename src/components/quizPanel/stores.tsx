import React, { useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical } from 'lucide-react';
import { DropIndicatorLine, QuizInsertLine } from '@/components/QuizStructureControls';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';
import type {
  FocusedQuestionStore,
  HoveredInsertStore,
  HoveredInsertTarget,
  PanelDragPreviewState,
  PanelDragPreviewStore,
  PanelDropIndicatorState,
  PanelDropIndicatorStore,
} from './types';

export function createHoveredInsertStore(): HoveredInsertStore {
  let current: HoveredInsertTarget = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) {
      listener();
    }
  };

  const set = (next: HoveredInsertTarget) => {
    if (
      current === next ||
      (current && next && current.key === next.key && current.position === next.position)
    ) {
      return;
    }
    const prevKey = current?.key;
    current = next;
    notifyKey(prevKey);
    if (next?.key && next.key !== prevKey) {
      notifyKey(next.key);
    }
  };

  return {
    getForKey: (key: string) => (current && current.key === key ? current.position : null),
    set,
    clearKey: (key: string) => {
      if (current?.key === key) {
        set(null);
      }
    },
    subscribe: (key: string, listener: () => void) => {
      let listeners = listenersByKey.get(key);
      if (!listeners) {
        listeners = new Set();
        listenersByKey.set(key, listeners);
      }
      listeners.add(listener);
      return () => {
        const setForKey = listenersByKey.get(key);
        if (!setForKey) return;
        setForKey.delete(listener);
        if (setForKey.size === 0) {
          listenersByKey.delete(key);
        }
      };
    },
  };
}

export function createFocusedQuestionStore(getValue: () => string | null): FocusedQuestionStore {
  const listeners = new Set<() => void>();
  return {
    get: getValue,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

export function createPanelDropIndicatorStore(): PanelDropIndicatorStore {
  let current: PanelDropIndicatorState | null = null;
  const listenersByKey = new Map<string, Set<() => void>>();

  const notifyKey = (key: string | undefined) => {
    if (!key) return;
    const listeners = listenersByKey.get(key);
    if (!listeners) return;
    for (const listener of listeners) {
      listener();
    }
  };

  const set = (next: PanelDropIndicatorState | null) => {
    if (
      current === next ||
      (current &&
        next &&
        current.anchorKey === next.anchorKey &&
        current.position === next.position &&
        current.sectionId === next.sectionId &&
        current.groupId === next.groupId &&
        current.slotIndex === next.slotIndex)
    ) {
      return;
    }
    const prevKey = current?.anchorKey;
    current = next;
    notifyKey(prevKey);
    if (next?.anchorKey && next.anchorKey !== prevKey) {
      notifyKey(next.anchorKey);
    }
  };

  return {
    get: () => current,
    getForKey: (anchorKey: string) =>
      current && current.anchorKey === anchorKey ? current.position : null,
    set,
    subscribe: (anchorKey: string, listener: () => void) => {
      let listeners = listenersByKey.get(anchorKey);
      if (!listeners) {
        listeners = new Set();
        listenersByKey.set(anchorKey, listeners);
      }
      listeners.add(listener);
      return () => {
        const setForKey = listenersByKey.get(anchorKey);
        if (!setForKey) return;
        setForKey.delete(listener);
        if (setForKey.size === 0) {
          listenersByKey.delete(anchorKey);
        }
      };
    },
  };
}

export function createPanelDragPreviewStore(): PanelDragPreviewStore {
  let current: PanelDragPreviewState | null = null;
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

export const SubscribedDropIndicator = React.memo(function SubscribedDropIndicator({
  anchorKey,
  store,
  mode = 'any',
}: {
  anchorKey: string;
  store: PanelDropIndicatorStore;
  mode?: 'any' | 'edge' | 'inside';
}) {
  const pos = useSyncExternalStore(
    useCallback((cb) => store.subscribe(anchorKey, cb), [store, anchorKey]),
    () => store.getForKey(anchorKey),
  );
  if (!pos) return null;
  if (mode === 'edge' && pos === 'inside') return null;
  if (mode === 'inside' && pos !== 'inside') return null;
  return <DropIndicatorLine position={pos} />;
});

export const PanelDragPreviewPortal = React.memo(function PanelDragPreviewPortal({
  store,
}: {
  store: PanelDragPreviewStore;
}) {
  const preview = useSyncExternalStore(store.subscribe, store.get);
  if (!preview || typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-drag-preview="true"
      data-out-of-bounds={preview.outOfBounds ? 'true' : undefined}
      aria-hidden="true"
      style={{
        left: preview.left,
        top: preview.top,
        width: preview.width,
      }}
      className={cn(
        'pointer-events-none fixed z-[100] -translate-y-1/2 transition-[top,opacity] duration-100 ease-out motion-reduce:transition-none',
        preview.outOfBounds && 'opacity-50',
      )}
    >
      <div className="flex origin-center animate-drag-preview-squeeze items-center gap-2 rounded-xl border border-indigo-400/70 bg-[var(--bg-surface)]/85 px-3 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg ring-1 ring-indigo-500/20 backdrop-blur-[1px]">
        <GripVertical className="h-3.5 w-3.5 shrink-0 text-indigo-500/80" />
        <span className="min-w-0 flex-1 truncate opacity-75">{preview.label}</span>
      </div>
    </div>,
    document.body,
  );
});

export const SubscribedQuizInsertLine = React.memo(function SubscribedQuizInsertLine({
  insertKey,
  position = 'above',
  store,
  ...rest
}: Omit<React.ComponentProps<typeof QuizInsertLine>, 'visible'> & {
  insertKey: string;
  store: HoveredInsertStore;
}) {
  const visible = useSyncExternalStore(
    useCallback((cb) => store.subscribe(insertKey, cb), [store, insertKey]),
    () => store.getForKey(insertKey) === position,
  );
  return <QuizInsertLine position={position} visible={visible} {...rest} />;
});

export const FocusedQuestionCounter = React.memo(function FocusedQuestionCounter({
  visibleItems,
  store,
}: {
  visibleItems: Array<{ question: QuestionRecord }>;
  store: FocusedQuestionStore;
}) {
  const effectiveFocusedId = useSyncExternalStore(store.subscribe, store.get);
  const visibleIndex = effectiveFocusedId
    ? visibleItems.findIndex(({ question }) => question.id === effectiveFocusedId)
    : 0;
  const focusedDisplayIndex =
    visibleItems.length === 0 ? '—' : String(Math.max(1, visibleIndex + 1));

  return (
    <span className="shrink-0 text-center text-xs text-[var(--text-secondary)]">
      Question <strong className="text-[var(--text-primary)]">{focusedDisplayIndex}</strong>{' '}
      of <strong className="text-[var(--text-primary)]">{visibleItems.length}</strong>
    </span>
  );
});

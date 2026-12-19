export interface ActiveQuestionStore {
  get: () => string | null;
  set: (id: string | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createActiveQuestionStore(): ActiveQuestionStore {
  let current: string | null = null;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
    set: (id: string | null) => {
      if (current === id) return;
      current = id;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark';

export interface UseThemePreferenceOptions {
  storageKey?: string;
  legacyStorageKey?: string;
  preferSystemDark?: boolean;
}

export function useThemePreference(options: UseThemePreferenceOptions = {}) {
  const {
    storageKey = 'oer_theme',
    legacyStorageKey = 'mls_oer_theme',
    preferSystemDark = false,
  } = options;

  const [theme, setTheme] = useState<ThemePreference>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved =
          window.localStorage.getItem(storageKey) ??
          (legacyStorageKey ? window.localStorage.getItem(legacyStorageKey) : null);
        if (saved === 'dark' || saved === 'light') return saved;
      } catch {
        // Ignore storage errors in restricted contexts
      }
    }
    if (typeof document !== 'undefined') {
      if (document.documentElement.getAttribute('data-theme') === 'dark') {
        return 'dark';
      }
    }
    if (preferSystemDark && typeof window !== 'undefined') {
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    try {
      window.localStorage.setItem(storageKey, theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [storageKey, theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, setTheme, toggleTheme } as const;
}

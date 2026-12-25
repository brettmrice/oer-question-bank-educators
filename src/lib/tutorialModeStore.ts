const STORAGE_KEYS: Record<'educator' | 'learner', string> = {
  educator: 'oer_tutorial_mode_educator',
  learner: 'oer_tutorial_mode_learner',
};

export function readTutorialMode(appMode: 'educator' | 'learner'): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(STORAGE_KEYS[appMode]) === '1';
  } catch {
    return false;
  }
}

export function writeTutorialMode(appMode: 'educator' | 'learner', enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEYS[appMode], enabled ? '1' : '0');
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

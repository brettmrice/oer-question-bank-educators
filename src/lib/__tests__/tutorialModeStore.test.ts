import { beforeEach, describe, expect, it } from 'vitest';
import { readTutorialMode, writeTutorialMode } from '@/lib/tutorialModeStore';

describe('tutorialModeStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('defaults to false and persists independently per app mode', () => {
    expect(readTutorialMode('educator')).toBe(false);
    expect(readTutorialMode('learner')).toBe(false);

    writeTutorialMode('educator', true);
    expect(readTutorialMode('educator')).toBe(true);
    expect(readTutorialMode('learner')).toBe(false);

    writeTutorialMode('learner', true);
    expect(readTutorialMode('learner')).toBe(true);

    writeTutorialMode('educator', false);
    expect(readTutorialMode('educator')).toBe(false);
    expect(readTutorialMode('learner')).toBe(true);
  });
});

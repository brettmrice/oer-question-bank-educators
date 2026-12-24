import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureOAuthReturnSnapshot,
  clearOAuthReturnSnapshot,
  peekOAuthReturnSnapshot,
  readEducatorViewFromUrl,
  readLearnerTabFromUrl,
  registerOAuthReturnSnapshotProvider,
  restoreUrlFromOAuthSnapshot,
  stripOAuthQueryParamsFromSearch,
  syncEducatorViewToUrl,
  syncLearnerTabToUrl,
} from '@/lib/authReturnState';
import {
  createInitialAssessmentsSessionState,
} from '@/learner/assessmentsSessionState';
import { DEFAULT_FILTERS } from '@/types/question';

describe('authReturnState', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    registerOAuthReturnSnapshotProvider(null);
  });

  afterEach(() => {
    registerOAuthReturnSnapshotProvider(null);
    vi.restoreAllMocks();
  });

  describe('URL helpers', () => {
    it('reads and syncs educator views while preserving unrelated params and hash', () => {
      window.history.replaceState(null, '', '/?foo=1#prebuilt=cat_1');
      expect(readEducatorViewFromUrl()).toBe('explore');

      syncEducatorViewToUrl('courses', { replace: true });
      expect(window.location.search).toBe('?foo=1&view=courses');
      expect(window.location.hash).toBe('#prebuilt=cat_1');
      expect(readEducatorViewFromUrl()).toBe('courses');

      syncEducatorViewToUrl('explore', { replace: false });
      expect(window.location.search).toBe('?foo=1');
      expect(window.location.hash).toBe('#prebuilt=cat_1');
      expect(readEducatorViewFromUrl()).toBe('explore');
    });

    it('reads and syncs learner tabs while preserving unrelated params and hash', () => {
      window.history.replaceState(null, '', '/?join=ABC#prebuilt=cat_2');
      expect(readLearnerTabFromUrl()).toBe('assessments');

      syncLearnerTabToUrl('history', { replace: true });
      expect(window.location.search).toBe('?join=ABC&tab=history');
      expect(window.location.hash).toBe('#prebuilt=cat_2');
      expect(readLearnerTabFromUrl()).toBe('history');

      syncLearnerTabToUrl('courses', { replace: true });
      expect(readLearnerTabFromUrl()).toBe('courses');
      expect(readLearnerTabFromUrl('?tab=educators')).toBe('assessments');

      syncLearnerTabToUrl('assessments', { replace: true });
      expect(window.location.search).toBe('?join=ABC');
      expect(window.location.hash).toBe('#prebuilt=cat_2');
    });

    it('strips only OAuth transient query params', () => {
      expect(
        stripOAuthQueryParamsFromSearch('?view=courses&code=abc&state=xyz&error=denied&error_description=no&foo=2'),
      ).toBe('?view=courses&foo=2');
      expect(stripOAuthQueryParamsFromSearch('?code=abc&state=xyz')).toBe('');
    });
  });

  describe('OAuth return snapshot', () => {
    it('captures and peeks an educator snapshot with OAuth params stripped', () => {
      window.history.replaceState(null, '', '/?view=courses&code=123&state=s#prebuilt=abc');
      registerOAuthReturnSnapshotProvider(() => ({
        appMode: 'educator',
        activeView: 'courses',
        sidebarMode: 'search',
        filtersByMode: {
          explore: DEFAULT_FILTERS,
          search: { ...DEFAULT_FILTERS, keyword: 'heme' },
        },
        quizBuilderMode: 'prebuilts',
        managedQuizId: 'quiz_1',
        managedPrebuiltId: null,
        openModal: { type: 'errata', questionId: 'q_42' },
      }));

      captureOAuthReturnSnapshot();
      const snap = peekOAuthReturnSnapshot('educator');
      expect(snap).not.toBeNull();
      expect(snap?.activeView).toBe('courses');
      expect(snap?.sidebarMode).toBe('search');
      expect(snap?.filtersByMode.search.keyword).toBe('heme');
      expect(snap?.quizBuilderMode).toBe('prebuilts');
      expect(snap?.managedQuizId).toBe('quiz_1');
      expect(snap?.openModal).toEqual({ type: 'errata', questionId: 'q_42' });
      expect(snap?.urlSearch).toBe('?view=courses');
      expect(snap?.urlHash).toBe('#prebuilt=abc');

      // peek does not clear until explicitly cleared
      expect(peekOAuthReturnSnapshot('educator')).not.toBeNull();
      clearOAuthReturnSnapshot();
      expect(peekOAuthReturnSnapshot('educator')).toBeNull();
    });

    it('isolates snapshots by appMode and expires stale snapshots', () => {
      registerOAuthReturnSnapshotProvider(() => ({
        appMode: 'learner',
        activeTab: 'stats',
        assessmentsSession: createInitialAssessmentsSessionState(),
      }));
      captureOAuthReturnSnapshot();
      expect(peekOAuthReturnSnapshot('educator')).toBeNull();

      // Re-capture and test TTL expiry
      captureOAuthReturnSnapshot();
      const key = 'mls_oer_oauth_return_state';
      const stored = JSON.parse(window.sessionStorage.getItem(key) || '{}');
      stored.savedAt = Date.now() - 16 * 60 * 1000;
      window.sessionStorage.setItem(key, JSON.stringify(stored));
      expect(peekOAuthReturnSnapshot('learner')).toBeNull();
      expect(window.sessionStorage.getItem(key)).toBeNull();
    });

    it('retries with a trimmed learner snapshot when sessionStorage throws QuotaExceededError', () => {
      const session = createInitialAssessmentsSessionState();
      session.customBuild.preview = {
        query: 'chem',
        questions: [],
        matchSource: 'lexical',
        elapsedSeconds: 1,
      };
      session.customBuild.groups = [
        {
          id: 'g1',
          title: 'Group 1',
          query: 'chem',
          matchedIds: ['q1'],
          deliveryMode: 'all',
          pickCount: 1,
          disciplineBreakdown: [],
          topicBreakdown: [],
          matchSource: 'lexical',
          weightPct: 100,
          poolQuestions: [],
          excludedCerts: [],
          isRefining: true,
        },
      ];
      registerOAuthReturnSnapshotProvider(() => ({
        appMode: 'learner',
        activeTab: 'assessments',
        assessmentsSession: session,
      }));

      const origSetItem = Storage.prototype.setItem;
      let calls = 0;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key: string,
        value: string,
      ) {
        calls += 1;
        if (calls === 1) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        return origSetItem.call(this, key, value);
      });

      captureOAuthReturnSnapshot();
      expect(calls).toBe(2);
      const snap = peekOAuthReturnSnapshot('learner');
      expect(snap?.assessmentsSession.customBuild.preview).toBeNull();
      expect(snap?.assessmentsSession.customBuild.groups[0].poolQuestions).toEqual([]);
      expect(snap?.assessmentsSession.customBuild.groups[0].isRefining).toBe(false);
    });

    it('restores dropped search params and hash from snapshot', () => {
      window.history.replaceState(null, '', '/');
      restoreUrlFromOAuthSnapshot({
        urlSearch: '?view=courses&foo=bar',
        urlHash: '#prebuilt=xyz',
      });
      expect(window.location.search).toBe('?view=courses&foo=bar');
      expect(window.location.hash).toBe('#prebuilt=xyz');
    });
  });
});

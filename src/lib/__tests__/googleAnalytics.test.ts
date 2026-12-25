import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getGoogleAnalyticsConfig,
  initGoogleAnalytics,
  isGaOptedOut,
  resetGoogleAnalyticsForTests,
  setGaOptOut,
  subscribeGaOptOut,
  trackGaEvent,
  trackGaPageView,
} from '@/lib/googleAnalytics';

describe('googleAnalytics', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    resetGoogleAnalyticsForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetGoogleAnalyticsForTests();
  });

  it('stays disabled when VITE_GA_MEASUREMENT_ID is missing or malformed', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', '');
    expect(getGoogleAnalyticsConfig()).toMatchObject({
      configured: false,
      enabled: false,
      measurementId: null,
    });
    expect(initGoogleAnalytics()).toBe(false);

    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'UA-123456-1');
    expect(getGoogleAnalyticsConfig()).toMatchObject({
      configured: false,
      enabled: false,
      measurementId: null,
    });
    expect(initGoogleAnalytics()).toBe(false);
  });

  it('stays disabled on localhost unless VITE_GA_ALLOW_DEV=true', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123456');
    vi.stubEnv('VITE_GA_ALLOW_DEV', 'false');
    expect(getGoogleAnalyticsConfig()).toMatchObject({
      configured: true,
      enabled: false,
      measurementId: 'G-TEST123456',
    });
    expect(initGoogleAnalytics()).toBe(false);
    expect(document.querySelector('script[data-oer-ga="true"]')).toBeNull();
  });

  it('initializes with Consent Mode v2 ads/personalization denied and loads gtag.js', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'g-test123456');
    vi.stubEnv('VITE_GA_ALLOW_DEV', 'true');

    expect(initGoogleAnalytics()).toBe(true);
    expect(document.querySelector('script[data-oer-ga="true"]')?.getAttribute('src')).toBe(
      'https://www.googletagmanager.com/gtag/js?id=G-TEST123456',
    );

    const calls = (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
    expect(calls[0]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);
    expect(calls[1]?.[0]).toBe('js');
    expect(calls[2]).toEqual([
      'config',
      'G-TEST123456',
      expect.objectContaining({
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      }),
    ]);

    // Idempotent second call does not inject a second script
    expect(initGoogleAnalytics()).toBe(true);
    expect(document.querySelectorAll('script[data-oer-ga="true"]')).toHaveLength(1);
  });

  it('honors opt-out before init and updates consent/disable flag when toggled', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123456');
    vi.stubEnv('VITE_GA_ALLOW_DEV', 'true');

    const listener = vi.fn();
    const unsubscribe = subscribeGaOptOut(listener);

    setGaOptOut(true);
    expect(isGaOptedOut()).toBe(true);
    expect(window['ga-disable-G-TEST123456']).toBe(true);
    expect(listener).toHaveBeenLastCalledWith(true);
    expect(initGoogleAnalytics()).toBe(false);
    expect(document.querySelector('script[data-oer-ga="true"]')).toBeNull();

    setGaOptOut(false);
    expect(isGaOptedOut()).toBe(false);
    expect(window['ga-disable-G-TEST123456']).toBe(false);
    expect(listener).toHaveBeenLastCalledWith(false);
    expect(document.querySelectorAll('script[data-oer-ga="true"]')).toHaveLength(1);

    setGaOptOut(true);
    const calls = (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
    expect(calls).toContainEqual(['consent', 'update', { analytics_storage: 'denied' }]);

    unsubscribe();
  });

  it('sends virtual page_views and curated events with app_mode while stripping PII keys', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123456');
    vi.stubEnv('VITE_GA_ALLOW_DEV', 'true');
    document.title = 'OER Test';

    trackGaPageView('Explore Questions');
    trackGaEvent('search_used', {
      search_mode: 'keyword',
      result_count: 14,
      query: 'secret text should be stripped',
      email: 'user@example.edu',
      stem: 'question text should be stripped',
    });

    const calls = (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
    expect(calls).toContainEqual([
      'event',
      'page_view',
      expect.objectContaining({
        app_mode: 'educator',
        page_path: '/educator/explore-questions',
        page_title: 'OER Test',
      }),
    ]);

    const searchCall = calls.find((c) => c[0] === 'event' && c[1] === 'search_used');
    expect(searchCall).toEqual([
      'event',
      'search_used',
      {
        search_mode: 'keyword',
        result_count: 14,
        app_mode: 'educator',
      },
    ]);
  });
});

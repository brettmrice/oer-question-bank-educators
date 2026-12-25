import { getAppMode } from '@/config/appMode';

export type GaAllowedEventName =
  | 'quiz_export'
  | 'search_used'
  | 'practice_exam_start'
  | 'practice_exam_complete'
  | 'adaptive_exam_start'
  | 'adaptive_exam_complete';

export interface GoogleAnalyticsConfig {
  configured: boolean;
  enabled: boolean;
  measurementId: string | null;
  allowDev: boolean;
}

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const GA_OPT_OUT_KEY = 'oer_ga_opt_out_v1';
const GA_SCRIPT_ATTR = 'data-oer-ga';
const MAX_PARAM_STRING_LENGTH = 80;

const FORBIDDEN_PARAM_KEYS = new Set([
  'email',
  'emails',
  'rawquery',
  'query',
  'searchtext',
  'questiontext',
  'stem',
  'quiztitle',
  'coursetitle',
  'coursename',
  'githublogin',
  'username',
  'displayname',
  'studentidentifier',
  'token',
  'accesstoken',
  'authorization',
  'password',
  'pat',
]);

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

type OptOutListener = (optedOut: boolean) => void;
const optOutListeners = new Set<OptOutListener>();
let initializedId: string | null = null;

function isLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function isMlsascpHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'mlsascp.prof' || host.endsWith('.mlsascp.prof');
}

function getValidMeasurementId(): string | null {
  const raw = String(import.meta.env.VITE_GA_MEASUREMENT_ID ?? '').trim();
  if (!raw || !GA_MEASUREMENT_ID_RE.test(raw)) return null;
  return raw.toUpperCase();
}

export function getGoogleAnalyticsConfig(): GoogleAnalyticsConfig {
  const measurementId = getValidMeasurementId();
  const allowDev =
    String(import.meta.env.VITE_GA_ALLOW_DEV ?? '').trim().toLowerCase() === 'true';
  const configured = Boolean(measurementId);
  const enabled =
    configured &&
    (!import.meta.env.DEV || allowDev) &&
    (!isLocalhost() || allowDev);

  return {
    configured,
    enabled,
    measurementId,
    allowDev,
  };
}

function readOptOutCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  try {
    const prefix = `${GA_OPT_OUT_KEY}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        const value = decodeURIComponent(trimmed.slice(prefix.length));
        if (value === '1' || value === '0') return value;
      }
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
  return null;
}

function writeOptOutCookie(optedOut: boolean): void {
  if (typeof document === 'undefined') return;
  try {
    const attrs = [
      `${GA_OPT_OUT_KEY}=${optedOut ? '1' : '0'}`,
      'Path=/',
      'Max-Age=31536000',
      'SameSite=Lax',
    ];
    if (isMlsascpHost()) attrs.push('Domain=.mlsascp.prof');
    if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
      attrs.push('Secure');
    }
    document.cookie = attrs.join('; ');
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function isGaOptedOut(): boolean {
  if (typeof window === 'undefined') return false;
  const cookieValue = readOptOutCookie();
  if (cookieValue === '1') return true;
  if (cookieValue === '0') return false;

  try {
    return window.localStorage.getItem(GA_OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function notifyOptOutListeners(optedOut: boolean): void {
  for (const listener of optOutListeners) {
    listener(optedOut);
  }
}

export function subscribeGaOptOut(listener: OptOutListener): () => void {
  optOutListeners.add(listener);
  return () => {
    optOutListeners.delete(listener);
  };
}

function setDisableFlag(measurementId: string | null, disabled: boolean): void {
  if (typeof window === 'undefined' || !measurementId) return;
  window[`ga-disable-${measurementId}`] = disabled;
}

export function setGaOptOut(optedOut: boolean): boolean {
  const { measurementId } = getGoogleAnalyticsConfig();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GA_OPT_OUT_KEY, optedOut ? '1' : '0');
    } catch {
      // Ignore storage errors in restricted contexts
    }
    writeOptOutCookie(optedOut);
    setDisableFlag(measurementId, optedOut);

    if (optedOut && typeof window.gtag === 'function') {
      window.gtag('consent', 'update', { analytics_storage: 'denied' });
    } else if (!optedOut) {
      initGoogleAnalytics();
      if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', { analytics_storage: 'granted' });
      }
    }
  }
  notifyOptOutListeners(optedOut);
  return optedOut;
}

function ensureGtagStub(): (...args: unknown[]) => void {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      // gtag.js requires the Arguments object pushed to dataLayer.
      window.dataLayer!.push(arguments);
    };
  }
  return window.gtag;
}

export function initGoogleAnalytics(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const config = getGoogleAnalyticsConfig();
  if (!config.enabled || !config.measurementId) return false;

  const { measurementId } = config;
  if (isGaOptedOut()) {
    setDisableFlag(measurementId, true);
    return false;
  }

  setDisableFlag(measurementId, false);
  if (initializedId === measurementId) return true;

  const gtag = ensureGtagStub();
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
  });
  gtag('js', new Date());
  gtag('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_domain: isMlsascpHost() ? 'mlsascp.prof' : 'auto',
    cookie_flags: 'SameSite=Lax;Secure',
  });

  if (!document.querySelector(`script[${GA_SCRIPT_ATTR}="true"]`)) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.setAttribute(GA_SCRIPT_ATTR, 'true');
    document.head.appendChild(script);
  }

  initializedId = measurementId;
  return true;
}

function sanitizeViewSlug(viewKey: string): string {
  const cleaned = viewKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'home';
}

export function trackGaPageView(viewKey: string, title?: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const config = getGoogleAnalyticsConfig();
  if (!config.enabled || !config.measurementId || isGaOptedOut()) return;
  if (!initializedId && !initGoogleAnalytics()) return;
  if (typeof window.gtag !== 'function') return;

  const appMode = getAppMode();
  const pagePath = `/${appMode}/${sanitizeViewSlug(viewKey)}`;
  window.gtag('event', 'page_view', {
    app_mode: appMode,
    page_path: pagePath,
    page_location: `${window.location.origin}${pagePath}`,
    page_title: title ?? document.title,
  });
}

function sanitizeGaParams(
  params?: Record<string, string | number | boolean | undefined>,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!params) return out;
  for (const [key, value] of Object.entries(params)) {
    if (!key || FORBIDDEN_PARAM_KEYS.has(key.toLowerCase()) || value === undefined) continue;
    if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = Math.round(value * 100) / 100;
    } else if (typeof value === 'string') {
      out[key] = value.slice(0, MAX_PARAM_STRING_LENGTH);
    }
  }
  return out;
}

export function trackGaEvent(
  eventName: GaAllowedEventName,
  params?: Record<string, string | number | boolean | undefined>,
): void {
  if (typeof window === 'undefined') return;
  const config = getGoogleAnalyticsConfig();
  if (!config.enabled || !config.measurementId || isGaOptedOut()) return;
  if (!initializedId && !initGoogleAnalytics()) return;
  if (typeof window.gtag !== 'function') return;

  window.gtag('event', eventName, {
    ...sanitizeGaParams(params),
    app_mode: getAppMode(),
  });
}

/** Test helper to clear module state between unit tests. */
export function resetGoogleAnalyticsForTests(): void {
  initializedId = null;
  optOutListeners.clear();
  if (typeof window !== 'undefined') {
    const { measurementId } = getGoogleAnalyticsConfig();
    if (measurementId) {
      delete window[`ga-disable-${measurementId}`];
    }
    delete window.dataLayer;
    delete window.gtag;
    try {
      window.localStorage.removeItem(GA_OPT_OUT_KEY);
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined') {
    document.cookie = `${GA_OPT_OUT_KEY}=; Path=/; Max-Age=0; SameSite=Lax`;
    document.querySelectorAll(`script[${GA_SCRIPT_ATTR}="true"]`).forEach((el) => el.remove());
  }
}

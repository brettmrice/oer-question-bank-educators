import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { BetaAnalyticsDataClient } from '@google-analytics/data';
import { classifyPortal, sanitizeLabel, stripQueryString, suppressSmallCells } from './privacy';
import type {
  DailyPoint,
  EventCount,
  HistorySnapshot,
  LiveTrendBucket,
  LiveWindowSnapshot,
  MinutePoint,
  OriginCount,
  PortalBreakdown,
  RangeTotals,
  RealtimeSnapshot,
  TopPage,
  VisitorOriginData,
} from './types';

const SSM_GA4_CACHE_TTL_MS = 20 * 60 * 1000;
const GA4_MAX_CONCURRENT_REPORTS = 8;

const TRACKED_EVENTS = [
  'quiz_export',
  'search_used',
  'practice_exam_start',
  'practice_exam_complete',
  'adaptive_exam_start',
  'adaptive_exam_complete',
  'landing_portal_click',
];

export const EXCLUDE_LOCAL_HOSTS_FILTER = {
  notExpression: {
    orGroup: {
      expressions: [
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'EXACT', value: 'localhost', caseSensitive: false },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'BEGINS_WITH', value: 'localhost:', caseSensitive: false },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'EXACT', value: '127.0.0.1' },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'BEGINS_WITH', value: '127.0.0.1:' },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'EXACT', value: '0.0.0.0' },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'BEGINS_WITH', value: '0.0.0.0:' },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'EXACT', value: '::1' },
          },
        },
        {
          filter: {
            fieldName: 'hostName',
            stringFilter: { matchType: 'BEGINS_WITH', value: '[::1]' },
          },
        },
      ],
    },
  },
};

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

export interface Ga4RunResponse {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string | null }> | null;
    metricValues?: Array<{ value?: string | null }> | null;
  }> | null;
}

export interface Ga4ClientLike {
  runRealtimeReport(request: Record<string, unknown>): Promise<[Ga4RunResponse, ...unknown[]]>;
  runReport(request: Record<string, unknown>): Promise<[Ga4RunResponse, ...unknown[]]>;
}

let cachedClient: BetaAnalyticsDataClient | null = null;
let cachedCredentialsParam: string | null = null;
let cachedClientExpiresAt = 0;

export function invalidateGa4ClientCache(): void {
  cachedClient = null;
  cachedCredentialsParam = null;
  cachedClientExpiresAt = 0;
}

export function isGa4AuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; status?: unknown; message?: unknown };
  if (e.code === 16 || e.status === 401) return true;
  const msg = typeof e.message === 'string' ? e.message : String(err);
  return /\b(401|UNAUTHENTICATED|invalid_grant)\b/i.test(msg);
}

function createConcurrencyLimiter(maxConcurrent: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= maxConcurrent) {
      await new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    }
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      const next = queue.shift();
      if (next) next();
    }
  };
}

function parseMetricInt(value: string | null | undefined): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

function emptyPortalBreakdown(): PortalBreakdown {
  return { landing: 0, educator: 0, learner: 0, other: 0 };
}

function formatGa4Date(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

export async function getGa4Client(
  credentialsParamName: string,
  ssm: SSMClient = new SSMClient({}),
  createClient: (credentials: ServiceAccountCredentials) => BetaAnalyticsDataClient = (
    credentials,
  ) => new BetaAnalyticsDataClient({ credentials }),
): Promise<BetaAnalyticsDataClient> {
  const now = Date.now();
  if (
    cachedClient &&
    cachedCredentialsParam === credentialsParamName &&
    now < cachedClientExpiresAt
  ) {
    return cachedClient;
  }

  const res = await ssm.send(
    new GetParameterCommand({
      Name: credentialsParamName,
      WithDecryption: true,
    }),
  );
  const raw = res.Parameter?.Value?.trim();
  if (!raw) {
    invalidateGa4ClientCache();
    throw new Error(`SSM parameter ${credentialsParamName} is empty or missing.`);
  }

  const parsed = JSON.parse(raw) as Partial<ServiceAccountCredentials>;
  if (!parsed.client_email || !parsed.private_key) {
    invalidateGa4ClientCache();
    throw new Error('GA4 service account JSON must contain client_email and private_key.');
  }

  cachedClient = createClient({
    client_email: parsed.client_email,
    private_key: parsed.private_key,
  });
  cachedCredentialsParam = credentialsParamName;
  cachedClientExpiresAt = now + SSM_GA4_CACHE_TTL_MS;
  return cachedClient;
}

export async function fetchRealtimeSnapshot(
  client: Ga4ClientLike,
  propertyId: string,
  minCellCount = 1,
): Promise<RealtimeSnapshot> {
  const property = `properties/${propertyId}`;

  let totalRes: Ga4RunResponse;
  let trendRes: Ga4RunResponse;
  let countryRes: Ga4RunResponse;
  try {
    [[totalRes], [trendRes], [countryRes]] = await Promise.all([
      client.runRealtimeReport({
        property,
        metrics: [{ name: 'activeUsers' }],
        minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      }),
      client.runRealtimeReport({
        property,
        dimensions: [{ name: 'minutesAgo' }],
        metrics: [{ name: 'activeUsers' }],
        minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
        limit: 30,
      }),
      client.runRealtimeReport({
        property,
        dimensions: [{ name: 'country' }],
        metrics: [{ name: 'activeUsers' }],
        minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
        limit: 50,
      }),
    ]);
  } catch (err) {
    if (isGa4AuthError(err)) {
      invalidateGa4ClientCache();
    }
    throw err;
  }

  const activeUsers = parseMetricInt(totalRes.rows?.[0]?.metricValues?.[0]?.value);

  const minutesMap = new Map<number, number>();
  for (const row of trendRes.rows ?? []) {
    const mins = Number(row.dimensionValues?.[0]?.value ?? -1);
    if (Number.isInteger(mins) && mins >= 0 && mins <= 29) {
      minutesMap.set(mins, parseMetricInt(row.metricValues?.[0]?.value));
    }
  }
  const minutesTrend: MinutePoint[] = [];
  for (let m = 29; m >= 0; m -= 1) {
    minutesTrend.push({ minutesAgo: m, activeUsers: minutesMap.get(m) ?? 0 });
  }

  const rawCountries = (countryRes.rows ?? []).map((row) => ({
    label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
    users: parseMetricInt(row.metricValues?.[0]?.value),
  }));
  const { items: countries, suppressedBuckets: suppressedCountryBuckets } = suppressSmallCells(
    rawCountries,
    minCellCount,
  );

  // Portal breakdown in Realtime requires `app_mode` to be registered as a GA4 custom dimension.
  let portals: PortalBreakdown | null = null;
  let portalSource: 'app_mode' | 'unavailable' = 'unavailable';
  try {
    const [portalRes] = await client.runRealtimeReport({
      property,
      dimensions: [{ name: 'customEvent:app_mode' }],
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      limit: 10,
    });
    const breakdown = emptyPortalBreakdown();
    for (const row of portalRes.rows ?? []) {
      const portal = classifyPortal(row.dimensionValues?.[0]?.value, null);
      breakdown[portal] += parseMetricInt(row.metricValues?.[0]?.value);
    }
    portals = breakdown;
    portalSource = 'app_mode';
  } catch (err) {
    if (isGa4AuthError(err)) {
      invalidateGa4ClientCache();
    }
    const message = err instanceof Error ? err.message : String(err);
    console.warn(
      JSON.stringify({
        event: 'ga4_realtime_portal_unavailable',
        reason: message,
      }),
    );
  }

  const win30m: LiveWindowSnapshot = {
    activeUsers,
    portals,
    trend: minutesTrend.map((p) => ({
      label: `${p.minutesAgo}m ago`,
      activeUsers: p.activeUsers,
    })),
    aggregation: 'deduplicated',
  };

  let windows:
    | {
        '30m': LiveWindowSnapshot;
        '1h': LiveWindowSnapshot;
        '12h': LiveWindowSnapshot;
        '24h': LiveWindowSnapshot;
      }
    | undefined;

  try {
    const tz = process.env.GA4_TIMEZONE?.trim() || 'America/New_York';
    const localParts = (d: Date) => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(d);
      const map: Record<string, string> = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = p.value;
      }
      const hour = map.hour === '24' ? '00' : map.hour;
      return {
        dateHour: `${map.year}${map.month}${map.day}${hour}`,
        dateHourMinute: `${map.year}${map.month}${map.day}${hour}${map.minute}`,
        hourLabel: `${Number(hour) % 12 === 0 ? 12 : Number(hour) % 12}${Number(hour) < 12 ? 'am' : 'pm'}`,
      };
    };

    const [[hourRes], [minRes]] = await Promise.all([
      client.runReport({
        property,
        dateRanges: [{ startDate: 'yesterday', endDate: 'today' }],
        dimensions: [{ name: 'dateHour' }, { name: 'hostName' }],
        metrics: [{ name: 'activeUsers' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ dimension: { dimensionName: 'dateHour' }, desc: true }],
        limit: 500,
      }),
      client.runReport({
        property,
        dateRanges: [{ startDate: 'yesterday', endDate: 'today' }],
        dimensions: [{ name: 'dateHourMinute' }, { name: 'hostName' }],
        metrics: [{ name: 'activeUsers' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ dimension: { dimensionName: 'dateHourMinute' }, desc: true }],
        limit: 4320,
      }),
    ]);

    const nowMs = Date.now();
    // Build hourly maps
    const hourUsers = new Map<string, number>();
    const hourPortals = new Map<string, PortalBreakdown>();
    for (const row of hourRes.rows ?? []) {
      const key = (row.dimensionValues?.[0]?.value ?? '').trim();
      const host = row.dimensionValues?.[1]?.value;
      if (!key || isLocalhostValue(host)) continue;
      const u = parseMetricInt(row.metricValues?.[0]?.value);
      hourUsers.set(key, (hourUsers.get(key) ?? 0) + u);
      let b = hourPortals.get(key);
      if (!b) {
        b = emptyPortalBreakdown();
        hourPortals.set(key, b);
      }
      b[classifyPortal(null, host)] += u;
    }

    // Build 1h window (12 × 5-minute buckets), merging 30m Realtime into trailing 6 buckets
    const minUsers = new Map<string, number>();
    const minPortals = new Map<string, PortalBreakdown>();
    for (const row of minRes.rows ?? []) {
      const key = (row.dimensionValues?.[0]?.value ?? '').trim();
      const host = row.dimensionValues?.[1]?.value;
      if (!key || isLocalhostValue(host)) continue;
      const u = parseMetricInt(row.metricValues?.[0]?.value);
      minUsers.set(key, (minUsers.get(key) ?? 0) + u);
      let b = minPortals.get(key);
      if (!b) {
        b = emptyPortalBreakdown();
        minPortals.set(key, b);
      }
      b[classifyPortal(null, host)] += u;
    }

    const rtByMinAgo = new Map<number, number>();
    for (const p of minutesTrend) {
      rtByMinAgo.set(p.minutesAgo, p.activeUsers);
    }

    // Attach per-minute portal breakdown to 30m window where available
    win30m.trend = minutesTrend.map((p) => {
      const lp = localParts(new Date(nowMs - p.minutesAgo * 60_000));
      const mp = minPortals.get(lp.dateHourMinute);
      return {
        label: `${p.minutesAgo}m ago`,
        activeUsers: p.activeUsers,
        portals: mp
          ? { landing: mp.landing, educator: mp.educator, learner: mp.learner, other: mp.other }
          : emptyPortalBreakdown(),
      };
    });

    const trend1h: LiveTrendBucket[] = [];
    const portals1h = emptyPortalBreakdown();
    let total1h = 0;
    for (let b = 11; b >= 0; b -= 1) {
      let bucketUsers = 0;
      let rtMax = 0;
      const bucketPortals = emptyPortalBreakdown();
      for (let m = b * 5 + 4; m >= b * 5; m -= 1) {
        const lp = localParts(new Date(nowMs - m * 60_000));
        bucketUsers += minUsers.get(lp.dateHourMinute) ?? 0;
        if (m <= 29) {
          rtMax = Math.max(rtMax, rtByMinAgo.get(m) ?? 0);
        }
        const mp = minPortals.get(lp.dateHourMinute);
        if (mp) {
          bucketPortals.landing += mp.landing;
          bucketPortals.educator += mp.educator;
          bucketPortals.learner += mp.learner;
          bucketPortals.other += mp.other;
          portals1h.landing += mp.landing;
          portals1h.educator += mp.educator;
          portals1h.learner += mp.learner;
          portals1h.other += mp.other;
        }
      }
      const mergedUsers = Math.max(bucketUsers, rtMax);
      total1h += mergedUsers;
      trend1h.push({
        label: `${b * 5}–${b * 5 + 5}m ago`,
        activeUsers: mergedUsers,
        portals: bucketPortals,
      });
    }

    if (win30m.portals) {
      portals1h.landing = Math.max(portals1h.landing, win30m.portals.landing);
      portals1h.educator = Math.max(portals1h.educator, win30m.portals.educator);
      portals1h.learner = Math.max(portals1h.learner, win30m.portals.learner);
      portals1h.other = Math.max(portals1h.other, win30m.portals.other);
    }

    /**
     * Multi-bucket aggregation note:
     * - `win1h` sums 12 x 5-minute buckets (`minUsers` merged with trailing `30m` Realtime max)
     *   and floors against deduplicated `win30m` totals.
     * - `win12h` / `win24h` sum hourly `dateHour` buckets floored against the shorter window.
     * These windows reflect bucket-summed interval activity (`aggregation: 'bucket_sum'`) rather
     * than cross-bucket deduplicated unique users.
     */
    const win1h: LiveWindowSnapshot = {
      activeUsers: Math.max(win30m.activeUsers, total1h),
      portals: portals1h,
      trend: trend1h,
      aggregation: 'bucket_sum',
    };

    const buildHourWindow = (count: number, minActive: number): LiveWindowSnapshot => {
      const trend: LiveTrendBucket[] = [];
      const sumPortals = emptyPortalBreakdown();
      let total = 0;
      for (let i = count - 1; i >= 0; i -= 1) {
        const dt = new Date(nowMs - i * 3600_000);
        const lp = localParts(dt);
        let u = hourUsers.get(lp.dateHour) ?? 0;
        const bp = hourPortals.get(lp.dateHour);
        const bucketPortals: PortalBreakdown = bp
          ? { landing: bp.landing, educator: bp.educator, learner: bp.learner, other: bp.other }
          : emptyPortalBreakdown();
        if (i === 0) {
          u = Math.max(u, win1h.activeUsers);
          bucketPortals.landing = Math.max(bucketPortals.landing, portals1h.landing);
          bucketPortals.educator = Math.max(bucketPortals.educator, portals1h.educator);
          bucketPortals.learner = Math.max(bucketPortals.learner, portals1h.learner);
          bucketPortals.other = Math.max(bucketPortals.other, portals1h.other);
        }
        trend.push({
          label: `${i === 0 ? 'This hour' : `${i}h ago`} (${lp.hourLabel})`,
          activeUsers: u,
          portals: bucketPortals,
        });
        total += u;
        sumPortals.landing += bucketPortals.landing;
        sumPortals.educator += bucketPortals.educator;
        sumPortals.learner += bucketPortals.learner;
        sumPortals.other += bucketPortals.other;
      }
      return {
        activeUsers: Math.max(minActive, total),
        portals: sumPortals,
        trend,
        aggregation: 'bucket_sum',
      };
    };

    const win12h = buildHourWindow(12, win1h.activeUsers);
    const win24h = buildHourWindow(24, win12h.activeUsers);

    windows = {
      '30m': win30m,
      '1h': win1h,
      '12h': win12h,
      '24h': win24h,
    };
  } catch (err) {
    if (isGa4AuthError(err)) {
      invalidateGa4ClientCache();
    }
    console.warn(
      JSON.stringify({
        event: 'ga4_live_windows_unavailable',
        reason: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    windowMinutes: 30,
    activeUsers,
    minutesTrend,
    portals,
    portalSource,
    countries,
    suppressedCountryBuckets,
    minCellThreshold: minCellCount,
    ...(windows ? { windows } : {}),
  };
}

function parseRangeTotals(res: Ga4RunResponse): RangeTotals {
  const row = res.rows?.[0];
  return {
    visitors: parseMetricInt(row?.metricValues?.[0]?.value),
    pageViews: parseMetricInt(row?.metricValues?.[1]?.value),
    sessions: parseMetricInt(row?.metricValues?.[2]?.value),
  };
}

const LOCALHOST_RE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)(:\d+)?$/i;

function isLocalhostValue(raw: string | null | undefined): boolean {
  const s = (raw ?? '').trim();
  return LOCALHOST_RE.test(s);
}

function parsePortalBreakdown(res: Ga4RunResponse, metricIndex = 0): PortalBreakdown {
  const breakdown = emptyPortalBreakdown();
  for (const row of res.rows ?? []) {
    const host = row.dimensionValues?.[0]?.value;
    if (isLocalhostValue(host)) continue;
    const portal = classifyPortal(null, host);
    breakdown[portal] += parseMetricInt(row.metricValues?.[metricIndex]?.value);
  }
  return breakdown;
}

function normalizeSourceLabel(raw: string | null | undefined): string {
  const label = sanitizeLabel(raw, 'Unknown');
  const lower = label.toLowerCase();
  if (lower === '(direct)' || lower === '(none)') return 'Direct';
  if (lower === '(not set)') return 'Unknown';
  return label;
}

function parseChannelGroups(res: Ga4RunResponse, minCellCount = 1): OriginCount[] {
  const merged = new Map<string, OriginCount>();
  for (const row of res.rows ?? []) {
    const label = sanitizeLabel(row.dimensionValues?.[0]?.value, '');
    const users = parseMetricInt(row.metricValues?.[0]?.value);
    const sessions = parseMetricInt(row.metricValues?.[1]?.value);
    if (!label || users <= 0) continue;
    const key = label.toLowerCase();
    const prev = merged.get(key);
    if (prev) {
      prev.users += users;
      prev.sessions += sessions;
    } else {
      merged.set(key, { label, users, sessions });
    }
  }
  const all = Array.from(merged.values()).sort((a, b) => b.users - a.users);
  if (minCellCount <= 1) {
    return all;
  }

  const { items } = suppressSmallCells(all, minCellCount, 'Other');
  const keptNonOther = new Set(
    items.filter((item) => item.label !== 'Other').map((item) => item.label),
  );
  const sessionsByLabel = new Map<string, number>();
  let suppressedSessions = 0;
  for (const item of all) {
    const normalized = sanitizeLabel(item.label, 'Other');
    if (keptNonOther.has(normalized)) {
      sessionsByLabel.set(normalized, (sessionsByLabel.get(normalized) ?? 0) + item.sessions);
    } else {
      suppressedSessions += item.sessions;
    }
  }
  return items.map((item) => ({
    label: item.label,
    users: item.users,
    sessions:
      item.label === 'Other'
        ? suppressedSessions
        : (sessionsByLabel.get(item.label) ?? 0),
  }));
}

function parseReferringSources(
  res: Ga4RunResponse,
  minCellCount: number,
): { sources: OriginCount[]; suppressedSourceBuckets: number } {
  const merged = new Map<string, OriginCount>();
  for (const row of res.rows ?? []) {
    const rawSource = row.dimensionValues?.[0]?.value;
    if (isLocalhostValue(rawSource)) continue;
    const label = normalizeSourceLabel(rawSource);
    const users = parseMetricInt(row.metricValues?.[0]?.value);
    const sessions = parseMetricInt(row.metricValues?.[1]?.value);
    if (users <= 0) continue;
    const key = label.toLowerCase();
    const prev = merged.get(key);
    if (prev) {
      prev.users += users;
      prev.sessions += sessions;
    } else {
      merged.set(key, { label, users, sessions });
    }
  }
  const all = Array.from(merged.values()).sort((a, b) => b.users - a.users);
  const sources: OriginCount[] = [];
  let suppressedSourceBuckets = 0;
  for (const item of all) {
    if (item.users >= minCellCount) {
      sources.push(item);
    } else {
      suppressedSourceBuckets += 1;
    }
  }
  return { sources, suppressedSourceBuckets };
}

export async function fetchHistorySnapshot(
  client: Ga4ClientLike,
  propertyId: string,
  minCellCount = 1,
  allTimeStartDate = '2024-01-01',
): Promise<Omit<HistorySnapshot, 'practiceStats'>> {
  const property = `properties/${propertyId}`;
  const limitReport = createConcurrencyLimiter(GA4_MAX_CONCURRENT_REPORTS);
  const runReport = (request: Record<string, unknown>) =>
    limitReport(async () => {
      try {
        return await client.runReport(request);
      } catch (err) {
        if (isGa4AuthError(err)) {
          invalidateGa4ClientCache();
        }
        throw err;
      }
    });

  async function fetchRangeDetails(startDate: string) {
    const [
      [channelsRes],
      [sourcesRes],
      [countriesRes],
      [usStatesRes],
      [topPagesRes],
      [eventsRes],
    ] = await Promise.all([
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 20,
      }),
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'sessionSource' }],
        metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 40,
      }),
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'country' }],
        metrics: [{ name: 'activeUsers' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 100,
      }),
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'region' }],
        metrics: [{ name: 'activeUsers' }],
        dimensionFilter: {
          andGroup: {
            expressions: [
              EXCLUDE_LOCAL_HOSTS_FILTER,
              {
                filter: {
                  fieldName: 'country',
                  stringFilter: { matchType: 'EXACT', value: 'United States' },
                },
              },
            ],
          },
        },
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 60,
      }),
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'hostName' }, { name: 'pagePath' }],
        metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
        dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
        orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
        limit: 40,
      }),
      runReport({
        property,
        dateRanges: [{ startDate, endDate: 'today' }],
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }, { name: 'activeUsers' }],
        dimensionFilter: {
          andGroup: {
            expressions: [
              EXCLUDE_LOCAL_HOSTS_FILTER,
              {
                filter: {
                  fieldName: 'eventName',
                  inListFilter: { values: TRACKED_EVENTS },
                },
              },
            ],
          },
        },
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
        limit: 20,
      }),
    ]);

    const rawCountries = (countriesRes.rows ?? []).map((row) => ({
      label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
      users: parseMetricInt(row.metricValues?.[0]?.value),
    }));
    const { items: countries, suppressedBuckets: suppressedCountryBuckets } = suppressSmallCells(
      rawCountries,
      minCellCount,
    );

    const rawUsStates = (usStatesRes.rows ?? []).map((row) => ({
      label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
      users: parseMetricInt(row.metricValues?.[0]?.value),
    }));
    const { items: usStates, suppressedBuckets: suppressedUsStateBuckets } = suppressSmallCells(
      rawUsStates,
      minCellCount,
    );

    const pageMap = new Map<string, TopPage>();
    for (const row of topPagesRes.rows ?? []) {
      const host = sanitizeLabel(row.dimensionValues?.[0]?.value, 'mlsascp.prof').toLowerCase();
      if (isLocalhostValue(host)) continue;
      const path = stripQueryString(row.dimensionValues?.[1]?.value);
      const key = `${host}|${path}`;
      const prev = pageMap.get(key);
      const pageViews = parseMetricInt(row.metricValues?.[0]?.value);
      const users = parseMetricInt(row.metricValues?.[1]?.value);
      if (prev) {
        prev.pageViews += pageViews;
        prev.users += users;
      } else {
        pageMap.set(key, { host, path, pageViews, users });
      }
    }
    const topPages = Array.from(pageMap.values())
      .filter((p) => p.pageViews > 0 && (minCellCount <= 1 || p.users >= minCellCount))
      .sort((a, b) => b.pageViews - a.pageViews)
      .slice(0, 15);

    const events: EventCount[] = (eventsRes.rows ?? [])
      .map((row) => ({
        eventName: sanitizeLabel(row.dimensionValues?.[0]?.value, ''),
        count: parseMetricInt(row.metricValues?.[0]?.value),
        users: parseMetricInt(row.metricValues?.[1]?.value),
      }))
      .filter((e) => e.eventName.length > 0 && e.users >= minCellCount);

    const sourcesParsed = parseReferringSources(sourcesRes, minCellCount);
    const origin: VisitorOriginData = {
      channels: parseChannelGroups(channelsRes, minCellCount),
      sources: sourcesParsed.sources,
      suppressedSourceBuckets: sourcesParsed.suppressedSourceBuckets,
    };

    return {
      origin,
      countries,
      suppressedCountryBuckets,
      usStates,
      suppressedUsStateBuckets,
      topPages,
      events,
    };
  }

  // Parallelize all independent GA4 Data API queries through a bounded concurrency pool (<= 8 concurrent, within GA4 quota of 10)
  const [
    [dailyRes],
    [dailyPortalsRes],
    [totals7dRes],
    [totals30dRes],
    [totals90dRes],
    [totalsAllRes],
    [portals7dRes],
    [portals30dRes],
    [portals90dRes],
    [portalsAllRes],
    details7d,
    details30d,
    details90d,
    detailsAll,
  ] = await Promise.all([
    runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'activeUsers' },
        { name: 'screenPageViews' },
        { name: 'sessions' },
      ],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      limit: 5000,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'date' }, { name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      orderBys: [{ dimension: { dimensionName: 'date' }, desc: true }],
      limit: 10000,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '6daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '89daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '6daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      limit: 25,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      limit: 25,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: '89daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      limit: 25,
    }),
    runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
      dimensionFilter: EXCLUDE_LOCAL_HOSTS_FILTER,
      limit: 25,
    }),
    fetchRangeDetails('6daysAgo'),
    fetchRangeDetails('29daysAgo'),
    fetchRangeDetails('89daysAgo'),
    fetchRangeDetails(allTimeStartDate),
  ]);

  const dailyPortalsMap = new Map<string, PortalBreakdown>();
  for (const row of dailyPortalsRes.rows ?? []) {
    const dateKey = formatGa4Date(row.dimensionValues?.[0]?.value);
    if (!dateKey) continue;
    const host = row.dimensionValues?.[1]?.value;
    if (isLocalhostValue(host)) continue;
    const portal = classifyPortal(null, host);
    let bucket = dailyPortalsMap.get(dateKey);
    if (!bucket) {
      bucket = emptyPortalBreakdown();
      dailyPortalsMap.set(dateKey, bucket);
    }
    bucket[portal] += parseMetricInt(row.metricValues?.[0]?.value);
  }

  const daily: DailyPoint[] = (dailyRes.rows ?? []).map((row) => {
    const date = formatGa4Date(row.dimensionValues?.[0]?.value);
    return {
      date,
      visitors: parseMetricInt(row.metricValues?.[0]?.value),
      pageViews: parseMetricInt(row.metricValues?.[1]?.value),
      sessions: parseMetricInt(row.metricValues?.[2]?.value),
      portals: dailyPortalsMap.get(date) ?? emptyPortalBreakdown(),
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    minCellThreshold: minCellCount,
    ranges: {
      '7d': parseRangeTotals(totals7dRes),
      '30d': parseRangeTotals(totals30dRes),
      '90d': parseRangeTotals(totals90dRes),
      allTime: parseRangeTotals(totalsAllRes),
    },
    daily,
    portals: {
      '7d': parsePortalBreakdown(portals7dRes, 0),
      '30d': parsePortalBreakdown(portals30dRes, 0),
      '90d': parsePortalBreakdown(portals90dRes, 0),
      allTime: parsePortalBreakdown(portalsAllRes, 0),
    },
    portalPageViews: {
      '7d': parsePortalBreakdown(portals7dRes, 1),
      '30d': parsePortalBreakdown(portals30dRes, 1),
      '90d': parsePortalBreakdown(portals90dRes, 1),
      allTime: parsePortalBreakdown(portalsAllRes, 1),
    },
    visitorOrigin: {
      '7d': details7d.origin,
      '30d': details30d.origin,
      '90d': details90d.origin,
      allTime: detailsAll.origin,
    },
    countries: detailsAll.countries,
    countriesByRange: {
      '7d': details7d.countries,
      '30d': details30d.countries,
      '90d': details90d.countries,
      allTime: detailsAll.countries,
    },
    suppressedCountryBuckets: detailsAll.suppressedCountryBuckets,
    suppressedCountryBucketsByRange: {
      '7d': details7d.suppressedCountryBuckets,
      '30d': details30d.suppressedCountryBuckets,
      '90d': details90d.suppressedCountryBuckets,
      allTime: detailsAll.suppressedCountryBuckets,
    },
    usStates: detailsAll.usStates,
    usStatesByRange: {
      '7d': details7d.usStates,
      '30d': details30d.usStates,
      '90d': details90d.usStates,
      allTime: detailsAll.usStates,
    },
    suppressedUsStateBuckets: detailsAll.suppressedUsStateBuckets,
    suppressedUsStateBucketsByRange: {
      '7d': details7d.suppressedUsStateBuckets,
      '30d': details30d.suppressedUsStateBuckets,
      '90d': details90d.suppressedUsStateBuckets,
      allTime: detailsAll.suppressedUsStateBuckets,
    },
    topPages: details30d.topPages,
    topPagesByRange: {
      '7d': details7d.topPages,
      '30d': details30d.topPages,
      '90d': details90d.topPages,
      allTime: detailsAll.topPages,
    },
    events: detailsAll.events,
    eventsByRange: {
      '7d': details7d.events,
      '30d': details30d.events,
      '90d': details90d.events,
      allTime: detailsAll.events,
    },
  };
}

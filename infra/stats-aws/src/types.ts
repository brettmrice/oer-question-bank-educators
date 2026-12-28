export type PortalKey = 'landing' | 'educator' | 'learner' | 'other';

export interface RegionCount {
  label: string;
  users: number;
}

export interface OriginCount {
  label: string;
  users: number;
  sessions: number;
}

export interface VisitorOriginData {
  channels: OriginCount[];
  sources: OriginCount[];
  suppressedSourceBuckets: number;
}

export interface PortalBreakdown {
  landing: number;
  educator: number;
  learner: number;
  other: number;
}

export interface MinutePoint {
  minutesAgo: number;
  activeUsers: number;
}

export interface LiveTrendBucket {
  label: string;
  activeUsers: number;
  portals?: PortalBreakdown;
}

export interface LiveWindowSnapshot {
  /**
   * Active user count for the window.
   * Note: `'30m'` is deduplicated by the GA4 Realtime API across the 30-minute window,
   * whereas `'1h'`, `'12h'`, and `'24h'` sum per-interval (`5m` or `1h`) and per-portal
   * buckets (floored by the shorter window) and therefore represent bucket-summed
   * interval activity rather than deduplicated unique visitors.
   */
  activeUsers: number;
  portals: PortalBreakdown | null;
  trend: LiveTrendBucket[];
  /** Indicates whether `activeUsers` is deduplicated (`30m`) or bucket-summed (`1h`/`12h`/`24h`). */
  aggregation?: 'deduplicated' | 'bucket_sum';
}

export interface RealtimeSnapshot {
  generatedAt: string;
  windowMinutes: number;
  activeUsers: number;
  minutesTrend: MinutePoint[];
  portals: PortalBreakdown | null;
  portalSource: 'app_mode' | 'unavailable';
  countries: RegionCount[];
  suppressedCountryBuckets: number;
  minCellThreshold: number;
  /**
   * Multi-window live snapshots:
   * - `'30m'`: deduplicated active users from GA4 Realtime API.
   * - `'1h'`: 12 x 5-minute bucket sums from `dateHourMinute` merged with `30m` Realtime.
   * - `'12h'` / `'24h'`: hourly bucket sums from `dateHour` floored by shorter windows.
   */
  windows?: {
    '30m': LiveWindowSnapshot;
    '1h': LiveWindowSnapshot;
    '12h': LiveWindowSnapshot;
    '24h': LiveWindowSnapshot;
  };
}

export interface RangeTotals {
  visitors: number;
  pageViews: number;
  sessions: number;
}

export interface DailyPoint {
  date: string;
  visitors: number;
  pageViews: number;
  sessions: number;
  portals?: PortalBreakdown;
}

export interface TopPage {
  host: string;
  path: string;
  pageViews: number;
  users: number;
}

export interface EventCount {
  eventName: string;
  count: number;
  users: number;
}

export interface DisciplinePracticeStat {
  disciplineCode: string;
  questionsAnswered: number;
  percentCorrect: number | null;
}

export interface PracticeStats {
  generatedAt: string;
  questionsAnswered: number;
  questionsAnsweredRanges?: {
    '7d': number;
    '30d': number;
    '90d': number;
    allTime: number;
  };
  questionsPercentCorrect?: number | null;
  questionsPercentCorrectRanges?: {
    '7d': number | null;
    '30d': number | null;
    '90d': number | null;
    allTime: number | null;
  };
  disciplineStats?: DisciplinePracticeStat[];
  disciplineStatsByRange?: {
    '7d': DisciplinePracticeStat[];
    '30d': DisciplinePracticeStat[];
    '90d': DisciplinePracticeStat[];
    allTime: DisciplinePracticeStat[];
  };
  distinctQuestionsPracticed: number;
  completedExams: number;
  examQuestionsCompleted: number;
  activeCourses: number;
  telemetryConfigured: boolean;
  quizExports: number;
  telemetrySessions: number;
  telemetryEvents: number;
}

export interface HistorySnapshot {
  generatedAt: string;
  minCellThreshold: number;
  ranges: {
    '7d': RangeTotals;
    '30d': RangeTotals;
    '90d': RangeTotals;
    allTime: RangeTotals;
  };
  daily: DailyPoint[];
  portals: {
    '7d'?: PortalBreakdown;
    '30d': PortalBreakdown;
    '90d'?: PortalBreakdown;
    allTime: PortalBreakdown;
  };
  portalPageViews?: {
    '7d'?: PortalBreakdown;
    '30d': PortalBreakdown;
    '90d'?: PortalBreakdown;
    allTime: PortalBreakdown;
  };
  visitorOrigin?: {
    '7d'?: VisitorOriginData;
    '30d': VisitorOriginData;
    '90d'?: VisitorOriginData;
    allTime: VisitorOriginData;
  };
  countries: RegionCount[];
  countriesByRange?: {
    '7d': RegionCount[];
    '30d': RegionCount[];
    '90d': RegionCount[];
    allTime: RegionCount[];
  };
  suppressedCountryBuckets: number;
  suppressedCountryBucketsByRange?: {
    '7d': number;
    '30d': number;
    '90d': number;
    allTime: number;
  };
  usStates: RegionCount[];
  usStatesByRange?: {
    '7d': RegionCount[];
    '30d': RegionCount[];
    '90d': RegionCount[];
    allTime: RegionCount[];
  };
  suppressedUsStateBuckets: number;
  suppressedUsStateBucketsByRange?: {
    '7d': number;
    '30d': number;
    '90d': number;
    allTime: number;
  };
  topPages: TopPage[];
  topPagesByRange?: {
    '7d': TopPage[];
    '30d': TopPage[];
    '90d': TopPage[];
    allTime: TopPage[];
  };
  events: EventCount[];
  eventsByRange?: {
    '7d': EventCount[];
    '30d': EventCount[];
    '90d': EventCount[];
    allTime: EventCount[];
  };
  practiceStats: PracticeStats | null;
}

export interface UpdaterEvent {
  mode?: 'realtime' | 'history' | 'both';
}

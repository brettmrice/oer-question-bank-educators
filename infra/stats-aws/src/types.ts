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
  activeUsers: number;
  portals: PortalBreakdown | null;
  trend: LiveTrendBucket[];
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
  usStates: RegionCount[];
  usStatesByRange?: {
    '7d': RegionCount[];
    '30d': RegionCount[];
    '90d': RegionCount[];
    allTime: RegionCount[];
  };
  suppressedUsStateBuckets: number;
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

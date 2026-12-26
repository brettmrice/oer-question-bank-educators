export type PortalKey = 'landing' | 'educator' | 'learner' | 'other';

export interface RegionCount {
  label: string;
  users: number;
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
    '30d': PortalBreakdown;
    allTime: PortalBreakdown;
  };
  countries: RegionCount[];
  suppressedCountryBuckets: number;
  usStates: RegionCount[];
  suppressedUsStateBuckets: number;
  topPages: TopPage[];
  events: EventCount[];
  practiceStats: PracticeStats | null;
}

export interface UpdaterEvent {
  mode?: 'realtime' | 'history' | 'both';
}

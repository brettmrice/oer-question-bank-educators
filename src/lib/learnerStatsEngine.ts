import type { LearnerAttemptRecord } from '@/lib/db';
import { escapeCsvCell } from '@/lib/formattedText';
import type { GlobalBenchmarkSummary } from '@/lib/learnerApi';
import type { ManifestData } from '@/types/question';

export type StatsVisibilityFilter = 'all' | 'private' | 'shared';
export type StatsKindFilter = 'all' | 'assigned' | 'prebuilt' | 'custom' | 'adaptive';

export interface LearnerStatsFilter {
  visibility: StatsVisibilityFilter;
  kind: StatsKindFilter;
  dateRangeDays: number | null; // null = all time
}

export interface DisciplineStatRow {
  disciplineCode: string;
  disciplineName: string;
  answered: number;
  correct: number;
  accuracyPct: number;
  avgTimeSec: number;
  peerMeanPct: number | null;
  peerAttemptCount: number;
  deltaVsPeer: number | null;
}

export interface CategoryStatRow {
  key: string;
  label: string;
  answered: number;
  correct: number;
  accuracyPct: number;
}

export interface TrendPoint {
  attemptId: string;
  title: string;
  kind: 'fixed' | 'adaptive';
  completedAt: string;
  scorePct: number;
  adaptiveScore: number | null;
  adaptiveTheta: number | null;
}

export interface MissedHotspot {
  topicCode: string;
  topicName: string;
  disciplineCode: string;
  answered: number;
  missed: number;
  accuracyPct: number;
}

export interface MissedQuestionHotspot {
  questionId: string;
  disciplineCode: string;
  topicCode: string;
  topicName: string;
  timesSeen: number;
  timesMissed: number;
  accuracyPct: number;
}

export interface LearnerStatsResult {
  attemptCount: number;
  totalQuestionsAnswered: number;
  totalCorrect: number;
  overallAccuracyPct: number;
  uniqueQuestionsSeen: number;
  uniqueQuestionsMastered: number;
  avgSecondsPerQuestion: number;
  correctAvgSeconds: number;
  incorrectAvgSeconds: number;
  studyStreakDays: number;
  todayAnsweredCount: number;
  latestAdaptiveScore: number | null;
  overallPeerDelta: number | null;
  disciplines: DisciplineStatRow[];
  byBloom: CategoryStatRow[];
  byDifficulty: CategoryStatRow[];
  trend: TrendPoint[];
  hotspots: MissedHotspot[];
  missedQuestions: MissedQuestionHotspot[];
}

export function filterAttemptsForStats(
  attempts: LearnerAttemptRecord[],
  filter: LearnerStatsFilter,
  nowMs: number = Date.now(),
): LearnerAttemptRecord[] {
  const cutoffMs =
    filter.dateRangeDays && filter.dateRangeDays > 0
      ? nowMs - filter.dateRangeDays * 24 * 60 * 60 * 1000
      : null;

  return attempts.filter((a) => {
    if (a.status !== 'completed') return false;
    const isShared = Boolean(a.assignmentId || (a.shares && a.shares.length > 0));
    if (filter.visibility === 'private' && isShared) return false;
    if (filter.visibility === 'shared' && !isShared) return false;
    if (filter.kind === 'prebuilt') {
      if (a.sourceType !== 'prebuilt' && a.sourceType !== 'adaptive') return false;
    } else if (filter.kind !== 'all' && a.sourceType !== filter.kind) {
      return false;
    }
    if (cutoffMs !== null) {
      const ts = Date.parse(a.completedAt ?? a.updatedAt);
      if (Number.isFinite(ts) && ts < cutoffMs) return false;
    }
    return true;
  });
}

function dayKeyUtc(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

export function computeStudyStreakDays(
  completedAttempts: LearnerAttemptRecord[],
  nowIso: string = new Date().toISOString(),
): number {
  const activeDays = new Set<string>();
  for (const a of completedAttempts) {
    const dk = dayKeyUtc(a.completedAt ?? a.updatedAt);
    if (dk) activeDays.add(dk);
  }
  if (activeDays.size === 0) return 0;

  let streak = 0;
  const cursor = new Date(nowIso);
  cursor.setUTCHours(0, 0, 0, 0);

  // Allow streak to stay alive if user studied yesterday even if not yet today
  const todayKey = cursor.toISOString().slice(0, 10);
  if (!activeDays.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!activeDays.has(cursor.toISOString().slice(0, 10))) return 0;
  }

  while (activeDays.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function computeLearnerStats(
  allAttempts: LearnerAttemptRecord[],
  filter: LearnerStatsFilter,
  manifest: ManifestData | null,
  benchmarks: GlobalBenchmarkSummary | null = null,
  nowIso: string = new Date().toISOString(),
): LearnerStatsResult {
  const nowMs = Date.parse(nowIso);
  const attempts = filterAttemptsForStats(allAttempts, filter, Number.isFinite(nowMs) ? nowMs : Date.now());
  const todayKey = dayKeyUtc(nowIso);

  let totalAnswered = 0;
  let totalCorrect = 0;
  let totalTimeMs = 0;
  let correctTimeMs = 0;
  let incorrectTimeMs = 0;
  let todayAnsweredCount = 0;

  const uniqueSeen = new Set<string>();
  const uniqueCorrectLatest = new Map<string, boolean>();
  const discMap = new Map<string, { answered: number; correct: number; timeMs: number }>();
  const topicMap = new Map<string, { disciplineCode: string; answered: number; correct: number }>();
  const questionMissMap = new Map<
    string,
    { disciplineCode: string; topicCode: string; seen: number; missed: number }
  >();
  const bloomMap = new Map<string, { answered: number; correct: number }>();
  const diffMap = new Map<string, { answered: number; correct: number }>();

  const sortedAsc = [...attempts].sort(
    (a, b) => Date.parse(a.completedAt ?? a.updatedAt) - Date.parse(b.completedAt ?? b.updatedAt),
  );

  for (const a of sortedAsc) {
    const attemptDay = dayKeyUtc(a.completedAt ?? a.updatedAt);
    for (const item of a.items) {
      if (!item.selectedOption || item.isCorrect === null) continue;
      totalAnswered += 1;
      const isRight = item.isCorrect === true;
      if (isRight) totalCorrect += 1;
      const tMs = Math.max(0, item.timeSpentMs ?? 0);
      totalTimeMs += tMs;
      if (isRight) correctTimeMs += tMs;
      else incorrectTimeMs += tMs;

      if (todayKey && attemptDay === todayKey) {
        todayAnsweredCount += 1;
      }

      uniqueSeen.add(item.questionId);
      uniqueCorrectLatest.set(item.questionId, isRight);

      const dCode = item.disciplineCode || 'UNKNOWN';
      const dEntry = discMap.get(dCode) ?? { answered: 0, correct: 0, timeMs: 0 };
      dEntry.answered += 1;
      if (isRight) dEntry.correct += 1;
      dEntry.timeMs += tMs;
      discMap.set(dCode, dEntry);

      const tCode = item.topicCode || 'UNKNOWN';
      const tEntry = topicMap.get(tCode) ?? { disciplineCode: dCode, answered: 0, correct: 0 };
      tEntry.answered += 1;
      if (isRight) tEntry.correct += 1;
      topicMap.set(tCode, tEntry);

      const qEntry = questionMissMap.get(item.questionId) ?? {
        disciplineCode: dCode,
        topicCode: tCode,
        seen: 0,
        missed: 0,
      };
      qEntry.seen += 1;
      if (!isRight) qEntry.missed += 1;
      questionMissMap.set(item.questionId, qEntry);

      const bloomKey = (item.bloomLevel || 'Unspecified').trim();
      const bEntry = bloomMap.get(bloomKey) ?? { answered: 0, correct: 0 };
      bEntry.answered += 1;
      if (isRight) bEntry.correct += 1;
      bloomMap.set(bloomKey, bEntry);

      const diffKey = String(Math.round(item.difficulty || 0));
      const dfEntry = diffMap.get(diffKey) ?? { answered: 0, correct: 0 };
      dfEntry.answered += 1;
      if (isRight) dfEntry.correct += 1;
      diffMap.set(diffKey, dfEntry);
    }
  }

  const uniqueQuestionsMastered = Array.from(uniqueCorrectLatest.values()).filter(Boolean).length;
  const overallAccuracyPct =
    totalAnswered > 0 ? Number(((totalCorrect / totalAnswered) * 100).toFixed(1)) : 0;

  const shardTopicNames = new Map<string, string>();
  if (manifest) {
    for (const s of manifest.shards) {
      shardTopicNames.set(s.topicCode, s.topicName);
    }
  }

  const disciplines: DisciplineStatRow[] = Array.from(discMap.entries())
    .map(([code, entry]) => {
      const accuracyPct = Number(((entry.correct / Math.max(1, entry.answered)) * 100).toFixed(1));
      const bench = benchmarks?.disciplines?.[code];
      const peerMeanPct = bench ? bench.meanPct : null;
      return {
        disciplineCode: code,
        disciplineName: manifest?.disciplines?.[code]?.disciplineName ?? code,
        answered: entry.answered,
        correct: entry.correct,
        accuracyPct,
        avgTimeSec: Number((entry.timeMs / Math.max(1, entry.answered) / 1000).toFixed(1)),
        peerMeanPct,
        peerAttemptCount: bench?.attemptCount ?? 0,
        deltaVsPeer: peerMeanPct !== null ? Number((accuracyPct - peerMeanPct).toFixed(1)) : null,
      };
    })
    .sort((a, b) => b.answered - a.answered);

  const peerRows = disciplines.filter((d) => d.deltaVsPeer !== null);
  const overallPeerDelta =
    peerRows.length > 0
      ? Number((peerRows.reduce((sum, r) => sum + (r.deltaVsPeer ?? 0), 0) / peerRows.length).toFixed(1))
      : null;

  const byBloom: CategoryStatRow[] = Array.from(bloomMap.entries())
    .map(([key, e]) => ({
      key,
      label: key,
      answered: e.answered,
      correct: e.correct,
      accuracyPct: Number(((e.correct / Math.max(1, e.answered)) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.answered - a.answered);

  const byDifficulty: CategoryStatRow[] = Array.from(diffMap.entries())
    .map(([key, e]) => ({
      key,
      label: key === '0' ? 'Unrated' : `Level ${key}`,
      answered: e.answered,
      correct: e.correct,
      accuracyPct: Number(((e.correct / Math.max(1, e.answered)) * 100).toFixed(1)),
    }))
    .sort((a, b) => Number(a.key) - Number(b.key));

  const trend: TrendPoint[] = sortedAsc.map((a) => ({
    attemptId: a.id,
    title: a.title,
    kind: a.kind,
    completedAt: a.completedAt ?? a.updatedAt,
    scorePct:
      typeof a.scorePct === 'number'
        ? a.scorePct
        : a.totalQuestions > 0
          ? Number(((a.correctCount / a.totalQuestions) * 100).toFixed(1))
          : 0,
    adaptiveScore: a.adaptiveScore ?? null,
    adaptiveTheta: a.adaptiveTheta ?? null,
  }));

  const adaptivePoints = trend.filter((p) => p.kind === 'adaptive' && p.adaptiveScore !== null);
  const latestAdaptiveScore =
    adaptivePoints.length > 0 ? adaptivePoints[adaptivePoints.length - 1].adaptiveScore : null;

  const hotspots: MissedHotspot[] = Array.from(topicMap.entries())
    .map(([topicCode, e]) => ({
      topicCode,
      topicName: shardTopicNames.get(topicCode) ?? topicCode,
      disciplineCode: e.disciplineCode,
      answered: e.answered,
      missed: e.answered - e.correct,
      accuracyPct: Number(((e.correct / Math.max(1, e.answered)) * 100).toFixed(1)),
    }))
    .filter((h) => h.missed > 0)
    .sort((a, b) => {
      if (a.accuracyPct !== b.accuracyPct) return a.accuracyPct - b.accuracyPct;
      return b.missed - a.missed;
    })
    .slice(0, 6);

  const missedQuestions: MissedQuestionHotspot[] = Array.from(questionMissMap.entries())
    .map(([questionId, e]) => ({
      questionId,
      disciplineCode: e.disciplineCode,
      topicCode: e.topicCode,
      topicName: shardTopicNames.get(e.topicCode) ?? e.topicCode,
      timesSeen: e.seen,
      timesMissed: e.missed,
      accuracyPct: Number((((e.seen - e.missed) / Math.max(1, e.seen)) * 100).toFixed(1)),
    }))
    .filter((q) => q.timesMissed > 0)
    .sort((a, b) => {
      if (b.timesMissed !== a.timesMissed) return b.timesMissed - a.timesMissed;
      return a.accuracyPct - b.accuracyPct;
    })
    .slice(0, 8);

  const incorrectCount = totalAnswered - totalCorrect;

  return {
    attemptCount: attempts.length,
    totalQuestionsAnswered: totalAnswered,
    totalCorrect,
    overallAccuracyPct,
    uniqueQuestionsSeen: uniqueSeen.size,
    uniqueQuestionsMastered,
    avgSecondsPerQuestion: Number((totalTimeMs / Math.max(1, totalAnswered) / 1000).toFixed(1)),
    correctAvgSeconds: Number((correctTimeMs / Math.max(1, totalCorrect) / 1000).toFixed(1)),
    incorrectAvgSeconds: Number((incorrectTimeMs / Math.max(1, incorrectCount) / 1000).toFixed(1)),
    studyStreakDays: computeStudyStreakDays(allAttempts, nowIso),
    todayAnsweredCount,
    latestAdaptiveScore,
    overallPeerDelta,
    disciplines,
    byBloom,
    byDifficulty,
    trend,
    hotspots,
    missedQuestions,
  };
}

export function exportLearnerTranscriptCsv(attempts: LearnerAttemptRecord[]): string {
  const headers = [
    'Attempt ID',
    'Completed At',
    'Title',
    'Type',
    'Mode',
    'Questions',
    'Correct',
    'Score %',
    'Adaptive Score',
    'Elapsed (s)',
    'Visibility',
  ];
  const rows = attempts
    .filter((a) => a.status === 'completed')
    .map((a) => {
      const shared = Boolean(a.assignmentId || (a.shares && a.shares.length > 0));
      return [
        a.id,
        a.completedAt ?? a.updatedAt,
        a.title,
        a.sourceType,
        a.mode,
        a.totalQuestions,
        a.correctCount,
        a.scorePct ?? '',
        a.adaptiveScore ?? '',
        a.elapsedSeconds,
        shared ? 'Shared' : 'Private',
      ]
        .map(escapeCsvCell)
        .join(',');
    });
  return [headers.join(','), ...rows].join('\r\n');
}

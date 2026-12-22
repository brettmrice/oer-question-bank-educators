import type { LearnerAttemptRecord, QuestionMasteryRecord } from '@/lib/db';
import type { ManifestData, QuestionRecord } from '@/types/question';

export type BuilderMode =
  | 'topics'
  | 'missed'
  | 'semantic'
  | 'weakest'
  | 'bookmarks'
  | 'spaced_repetition';

export interface TopicBuilderCriteria {
  disciplines: string[];
  topicCodes: string[];
  guidelines: string[];
  bloomLevels: string[];
  difficultyMin: number;
  difficultyMax: number;
  unseenOnly: boolean;
  questionCount: number;
}

export interface WeakTopicSummary {
  topicCode: string;
  disciplineCode: string;
  answered: number;
  correct: number;
  accuracyPct: number;
}

/** Deterministic Fisher-Yates shuffle with optional RNG (defaults to Math.random). */
export function shuffleItems<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const BLOOM_CODE_MAP: Record<string, string> = {
  re: 'RE',
  remember: 'RE',
  un: 'UN',
  understand: 'UN',
  ap: 'AP',
  apply: 'AP',
  an: 'AN',
  analyze: 'AN',
  analyse: 'AN',
};

export function normalizeBloomCode(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return BLOOM_CODE_MAP[clean] ?? raw.trim().toUpperCase();
}

/** Mode 1: Filter candidate question pool by topics/disciplines/guidelines/bloom/difficulty/unseen. */
export function selectTopicGuidelineQuestions(
  candidates: QuestionRecord[],
  criteria: TopicBuilderCriteria,
  masteryMap: Map<string, QuestionMasteryRecord>,
  rng: () => number = Math.random,
): QuestionRecord[] {
  const discSet = new Set(criteria.disciplines);
  const topicSet = new Set(criteria.topicCodes);
  const guideSet = new Set(criteria.guidelines);
  const bloomSet = new Set(criteria.bloomLevels.map(normalizeBloomCode));

  const filtered = candidates.filter((q) => {
    if (discSet.size > 0 && !discSet.has(q.disciplineCode)) return false;
    if (topicSet.size > 0 && !topicSet.has(q.topicCode)) return false;
    if (guideSet.size > 0 && !(q.guidelines ?? []).some((g) => guideSet.has(g))) return false;
    if (bloomSet.size > 0 && !bloomSet.has(normalizeBloomCode(q.bloomLevel ?? ''))) return false;
    if (q.difficulty < criteria.difficultyMin || q.difficulty > criteria.difficultyMax) return false;
    if (criteria.unseenOnly) {
      const m = masteryMap.get(q.id);
      if (m && m.timesSeen > 0) return false;
    }
    return true;
  });

  return shuffleItems(filtered, rng).slice(0, Math.max(1, criteria.questionCount));
}

/** Mode 2: Select previously missed question IDs, optionally filtered by discipline/topic. */
export function selectMissedQuestionIds(
  mastery: QuestionMasteryRecord[],
  options: { disciplines?: string[]; topicCodes?: string[]; limit?: number } = {},
  rng: () => number = Math.random,
): string[] {
  const discSet = new Set(options.disciplines ?? []);
  const topicSet = new Set(options.topicCodes ?? []);
  const missed = mastery.filter((m) => {
    if (m.timesSeen <= 0 || m.timesCorrect >= m.timesSeen) return false;
    if (discSet.size > 0 && !discSet.has(m.disciplineCode)) return false;
    if (topicSet.size > 0 && !topicSet.has(m.topicCode)) return false;
    return true;
  });
  // Prioritize most recently missed and lowest accuracy
  missed.sort((a, b) => {
    const aAcc = a.timesCorrect / Math.max(1, a.timesSeen);
    const bAcc = b.timesCorrect / Math.max(1, b.timesSeen);
    if (aAcc !== bAcc) return aAcc - bAcc;
    return String(b.lastMissedAt ?? '').localeCompare(String(a.lastMissedAt ?? ''));
  });
  const pool = missed.map((m) => m.questionId);
  const limit = options.limit ?? 25;
  return shuffleItems(pool.slice(0, Math.max(limit * 2, limit)), rng).slice(0, limit);
}

/** Mode 3: Select top-N question IDs from semantic/hybrid search ranking. */
export function selectSemanticRankedIds(
  rankedIds: string[],
  limit: number,
  options: { unseenOnly?: boolean; masteryMap?: Map<string, QuestionMasteryRecord> } = {},
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of rankedIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (options.unseenOnly && options.masteryMap) {
      const m = options.masteryMap.get(id);
      if (m && m.timesSeen > 0) continue;
    }
    out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

/** Mode 4: Identify learner's weakest topics from completed attempts for Smart Remediation. */
export function computeWeakestTopics(
  attempts: LearnerAttemptRecord[],
  options: { minAnswered?: number; maxTopics?: number } = {},
): WeakTopicSummary[] {
  const byTopic = new Map<string, WeakTopicSummary>();
  for (const attempt of attempts) {
    if (attempt.status !== 'completed') continue;
    for (const item of attempt.items) {
      if (!item.selectedOption || item.isCorrect === null || !item.topicCode) continue;
      const existing = byTopic.get(item.topicCode) ?? {
        topicCode: item.topicCode,
        disciplineCode: item.disciplineCode || 'UNKNOWN',
        answered: 0,
        correct: 0,
        accuracyPct: 0,
      };
      existing.answered += 1;
      if (item.isCorrect) existing.correct += 1;
      byTopic.set(item.topicCode, existing);
    }
  }
  const minAnswered = options.minAnswered ?? 1;
  const rows = Array.from(byTopic.values())
    .filter((r) => r.answered >= minAnswered)
    .map((r) => ({
      ...r,
      accuracyPct: Number(((r.correct / Math.max(1, r.answered)) * 100).toFixed(1)),
    }))
    .sort((a, b) => {
      if (a.accuracyPct !== b.accuracyPct) return a.accuracyPct - b.accuracyPct;
      return b.answered - a.answered;
    });
  return rows.slice(0, options.maxTopics ?? 5);
}

/** Mode 5: Select bookmarked question IDs from questionMastery. */
export function selectBookmarkedQuestionIds(
  mastery: QuestionMasteryRecord[],
  limit = 25,
  rng: () => number = Math.random,
): string[] {
  const ids = mastery.filter((m) => m.bookmarked).map((m) => m.questionId);
  return shuffleItems(ids, rng).slice(0, Math.max(1, limit));
}

/** Mode 6: Select spaced-repetition due question IDs ordered most overdue first. */
export function selectSpacedRepetitionDueIds(
  mastery: QuestionMasteryRecord[],
  nowIso: string = new Date().toISOString(),
  limit = 25,
): string[] {
  const nowMs = Date.parse(nowIso);
  const due = mastery
    .filter((m) => m.timesSeen > 0 && Date.parse(m.nextReviewAt) <= nowMs)
    .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt));
  return due.slice(0, Math.max(1, limit)).map((m) => m.questionId);
}

/** Helper to resolve target shards for a list of discipline/topic codes. */
export function getShardsForTopics(
  manifest: ManifestData,
  disciplines: string[],
  topicCodes: string[],
) {
  const discSet = new Set(disciplines);
  const topicSet = new Set(topicCodes);
  return manifest.shards.filter((s) => {
    if (topicSet.size > 0) return topicSet.has(s.topicCode);
    if (discSet.size > 0) return discSet.has(s.disciplineCode);
    return true;
  });
}

/** Count how many unique questions are due for spaced repetition right now. */
export function countSpacedRepetitionDue(
  mastery: QuestionMasteryRecord[],
  nowIso: string = new Date().toISOString(),
): number {
  const nowMs = Date.parse(nowIso);
  return mastery.filter((m) => m.timesSeen > 0 && Date.parse(m.nextReviewAt) <= nowMs).length;
}

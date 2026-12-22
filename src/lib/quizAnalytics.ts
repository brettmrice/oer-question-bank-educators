import {
  hasQuizSectionsOrGroups,
  isPoolBackedGroup,
  listQuizGroups,
  resolveGroupPoolSize,
  type QuizStructure,
} from '@/lib/quizStructure';
import { formatDisciplineName } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export type BlueprintTrack = 'MLS' | 'MLT' | 'Specialist';

export interface DisciplineCoverageRow {
  disciplineCode: string;
  disciplineName: string;
  count: number;
  actualPct: number;
  targetMinPct: number | null;
  targetMaxPct: number | null;
  targetLabel: string | null;
  status: 'in_range' | 'under' | 'over' | 'unweighted';
}

export interface QuizBlueprintSummary {
  track: BlueprintTrack;
  totalQuestions: number;
  pooledQuestions: number;
  hasGroups: boolean;
  disciplineRows: DisciplineCoverageRow[];
  bloomCounts: Record<'RE' | 'UN' | 'AP' | 'AN', number>;
  avgDifficulty: number;
  estimatedMinutes: number;
}

export interface EnemyPair {
  a: QuestionRecord;
  b: QuestionRecord;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeQuizBlueprint(
  questions: QuestionRecord[],
  manifest: ManifestData,
  track: BlueprintTrack = 'MLS',
  structure?: QuizStructure | null,
): QuizBlueprintSummary {
  let pooledQuestions = questions.length;
  const questionIdSet = new Set(questions.map((q) => q.id));
  const weightById = new Map<string, number>();

  let totalWeight = 0;
  const discCounts = new Map<string, number>();
  const bloomCounts: Record<'RE' | 'UN' | 'AP' | 'AN', number> = {
    RE: 0,
    UN: 0,
    AP: 0,
    AN: 0,
  };

  let diffSum = 0;
  let minutesSum = 0;

  const { hasGroups } = hasQuizSectionsOrGroups(structure);
  if (structure && hasGroups) {
    for (const { group } of listQuizGroups(structure)) {
      if (isPoolBackedGroup(group)) {
        const poolSize = resolveGroupPoolSize(group, manifest);
        const effectivePick =
          poolSize === 0 ? 0 : Math.min(Math.max(1, Math.floor(group.pickCount || 1)), poolSize);
        pooledQuestions += poolSize;
        if (effectivePick > 0 && group.poolQuery) {
          totalWeight += effectivePick;
          discCounts.set(
            group.poolQuery.disciplineCode,
            (discCounts.get(group.poolQuery.disciplineCode) ?? 0) + effectivePick,
          );
          const profile = group.poolQuery.snapshotProfile;
          const bw = profile?.bloomWeights ?? { RE: 0.25, UN: 0.25, AP: 0.25, AN: 0.25 };
          const bwSum = (bw.RE ?? 0) + (bw.UN ?? 0) + (bw.AP ?? 0) + (bw.AN ?? 0) || 1;
          bloomCounts.RE += effectivePick * ((bw.RE ?? 0) / bwSum);
          bloomCounts.UN += effectivePick * ((bw.UN ?? 0) / bwSum);
          bloomCounts.AP += effectivePick * ((bw.AP ?? 0) / bwSum);
          bloomCounts.AN += effectivePick * ((bw.AN ?? 0) / bwSum);
          diffSum += (profile?.difficultyMu ?? 3.5) * effectivePick;
          const higherBloomRatio = ((bw.AP ?? 0) + (bw.AN ?? 0)) / bwSum;
          minutesSum += effectivePick * (1.0 + 0.5 * higherBloomRatio);
        }
        continue;
      }
      const presentIds = group.questionIds.filter((id) => questionIdSet.has(id));
      if (presentIds.length === 0) continue;
      const effectivePick = Math.min(Math.max(1, Math.floor(group.pickCount || 1)), presentIds.length);
      const weight = effectivePick / presentIds.length;
      for (const id of presentIds) {
        weightById.set(id, weight);
      }
    }
  }

  for (const q of questions) {
    const w = weightById.get(q.id) ?? 1;
    totalWeight += w;
    discCounts.set(q.disciplineCode, (discCounts.get(q.disciplineCode) ?? 0) + w);
    if (q.bloomLevel === 'RE' || q.bloomLevel === 'UN' || q.bloomLevel === 'AP' || q.bloomLevel === 'AN') {
      bloomCounts[q.bloomLevel] += w;
    }
    diffSum += q.difficulty * w;
    minutesSum += (q.bloomLevel === 'AP' || q.bloomLevel === 'AN' ? 1.5 : 1.0) * w;
  }

  const total = round1(totalWeight);
  bloomCounts.RE = round1(bloomCounts.RE);
  bloomCounts.UN = round1(bloomCounts.UN);
  bloomCounts.AP = round1(bloomCounts.AP);
  bloomCounts.AN = round1(bloomCounts.AN);

  const disciplineCodes = Object.keys(manifest.disciplines).sort();
  const activeDiscCodes = new Set(
    disciplineCodes.filter((code) => (discCounts.get(code) ?? 0) > 0),
  );
  const nonLoActive = Array.from(activeDiscCodes).filter((code) => code !== 'LO');
  const isSingleSpecialtyQuiz = track === 'Specialist' && nonLoActive.length === 1;

  const disciplineRows: DisciplineCoverageRow[] = disciplineCodes.map((code) => {
    const disc = manifest.disciplines[code];
    const count = round1(discCounts.get(code) ?? 0);
    const actualPct = totalWeight > 0 ? round1((count / totalWeight) * 100) : 0;
    const weight = disc.blueprintWeights?.[track];
    let targetMinPct: number | null = weight?.minPct ?? null;
    let targetMaxPct: number | null = weight?.maxPct ?? null;
    let targetLabel: string | null = weight?.rawValue ?? null;

    let status: DisciplineCoverageRow['status'] = 'unweighted';
    if (track === 'Specialist') {
      if (isSingleSpecialtyQuiz && code === nonLoActive[0]) {
        const loMax = activeDiscCodes.has('LO')
          ? (manifest.disciplines.LO?.blueprintWeights?.Specialist?.maxPct ?? 20)
          : 0;
        targetMinPct = Math.max(0, 100 - loMax);
        targetMaxPct = 100;
        targetLabel = loMax > 0 ? `${targetMinPct}–100%` : '100%';
        status = actualPct < targetMinPct ? 'under' : actualPct > targetMaxPct ? 'over' : 'in_range';
      } else if (count === 0) {
        targetMinPct = null;
        targetMaxPct = null;
        targetLabel = null;
        status = 'unweighted';
      } else if (totalWeight > 0 && targetMinPct !== null && targetMaxPct !== null) {
        if (actualPct < targetMinPct) status = 'under';
        else if (actualPct > targetMaxPct) status = 'over';
        else status = 'in_range';
      }
    } else if (totalWeight > 0 && targetMinPct !== null && targetMaxPct !== null) {
      if (actualPct < targetMinPct) status = 'under';
      else if (actualPct > targetMaxPct) status = 'over';
      else status = 'in_range';
    }

    return {
      disciplineCode: code,
      disciplineName: formatDisciplineName(disc.disciplineName),
      count,
      actualPct,
      targetMinPct,
      targetMaxPct,
      targetLabel,
      status,
    };
  });

  return {
    track,
    totalQuestions: total,
    pooledQuestions,
    hasGroups,
    disciplineRows,
    bloomCounts,
    avgDifficulty: totalWeight > 0 ? round1(diffSum / totalWeight) : 0,
    estimatedMinutes: totalWeight > 0 ? Math.max(1, Math.round(minutesSum)) : 0,
  };
}

export function detectEnemyPairs(
  questions: QuestionRecord[],
  structure?: QuizStructure | null,
): EnemyPair[] {
  const groupInfoByQid = new Map<string, { groupId: string; pickCount: number }>();
  if (structure) {
    for (const { group } of listQuizGroups(structure)) {
      const pickCount = Math.max(1, Math.floor(group.pickCount || 1));
      for (const qid of group.questionIds) {
        groupInfoByQid.set(qid, { groupId: group.id, pickCount });
      }
    }
  }

  const indexById = new Map<string, number>();
  for (let i = 0; i < questions.length; i += 1) {
    indexById.set(questions[i].id, i);
  }

  const seenPairKeys = new Set<string>();
  const matchedIndices: Array<{ lo: number; hi: number }> = [];

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    for (let s = 0; s < q.similarIds.length; s += 1) {
      const j = indexById.get(q.similarIds[s]);
      if (j === undefined || j === i) continue;

      const lo = i < j ? i : j;
      const hi = i < j ? j : i;
      const pairKey = `${lo}:${hi}`;
      if (seenPairKeys.has(pairKey)) continue;
      seenPairKeys.add(pairKey);

      const a = questions[lo];
      const b = questions[hi];
      const aGroup = groupInfoByQid.get(a.id);
      const bGroup = groupInfoByQid.get(b.id);
      if (
        aGroup &&
        bGroup &&
        aGroup.groupId === bGroup.groupId &&
        aGroup.pickCount === 1
      ) {
        continue;
      }

      matchedIndices.push({ lo, hi });
    }
  }

  matchedIndices.sort((lhs, rhs) => lhs.lo - rhs.lo || lhs.hi - rhs.hi);
  return matchedIndices.map(({ lo, hi }) => ({
    a: questions[lo],
    b: questions[hi],
  }));
}

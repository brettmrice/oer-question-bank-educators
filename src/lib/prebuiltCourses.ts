import { buildBuiltinAdaptivePrebuilts, isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { getMatchingLevel2Keys } from '@/lib/topicHierarchyMatch';
import { formatDisciplineName } from '@/lib/utils';
import type {
  AdaptiveDisciplineWeight,
  AscpPathFacet,
  ManifestData,
  PreBuiltQuizSummary,
  ShardManifest,
} from '@/types/question';

export type PrebuiltCourseCategory =
  | 'Generalist'
  | 'Scientist'
  | 'Specialist'
  | 'Qualification';

export const PREBUILT_COURSE_CATEGORIES: ReadonlyArray<PrebuiltCourseCategory> = [
  'Generalist',
  'Scientist',
  'Specialist',
  'Qualification',
];

export type CourseNodeLevel = 'course' | 'discipline' | 'topic' | 'subtopic' | 'leaf';

export interface CourseAssessmentNode {
  id: string;
  courseId: string;
  level: CourseNodeLevel;
  label: string;
  romanNumeral?: string;
  blueprintPct?: number;
  guidelineCode: string;
  disciplineCodes: string[];
  topicCodes: string[];
  ascpSubtopic?: string;
  leafTopic?: string;
  ascpPathPrefix?: string;
  questionCount: number | null;
  targetQuestionCount: number;
  hydrated?: boolean;
  children: CourseAssessmentNode[];
}

export interface PrebuiltCourseDefinition {
  id: string;
  category: PrebuiltCourseCategory;
  guidelineCode: string;
  shortLabel: string;
  title: string;
  description: string;
  poolQuestionCount: number;
  topicCount: number;
  passingScore: number;
  basePrebuilt: PreBuiltQuizSummary;
  rootNode: CourseAssessmentNode;
}

export interface CourseNodeProgress {
  nodeId: string;
  attemptsCount: number;
  bestScorePct: number | null;
  latestScorePct: number | null;
  bestScaledScore: number | null;
  latestScaledScore: number | null;
  passed: boolean;
  attemptedCount: number;
  totalCount: number;
  pct: number;
}

export interface CourseProgressSummary {
  courseId: string;
  byNodeId: Record<string, CourseNodeProgress>;
  attemptedCount: number;
  totalCount: number;
  pct: number;
}

export interface CourseProgressAttemptLike {
  sourceId?: string | null;
  catalogId?: string | null;
  status: string;
  scorePct?: number | null;
  adaptiveScore?: number | null;
  finalScore?: number | null;
  completedAt?: string | null;
  updatedAt?: string | null;
}

export const COURSE_NODE_PREFIX = 'course_node::';

export function getTargetQuestionCountForNode(
  level: CourseNodeLevel,
  guidelineCode: string,
): number {
  switch (level) {
    case 'course':
      return guidelineCode === 'QLS' ? 50 : 100;
    case 'discipline':
      return 50;
    case 'topic':
      return 25;
    case 'subtopic':
      return 15;
    case 'leaf':
      return 10;
  }
}

function encodeNodeSegment(raw: string): string {
  return encodeURIComponent(raw.trim());
}

function buildNodeId(courseId: string, segments: string[]): string {
  if (segments.length === 0) return `${COURSE_NODE_PREFIX}${encodeNodeSegment(courseId)}`;
  return `${COURSE_NODE_PREFIX}${encodeNodeSegment(courseId)}::${segments
    .map(encodeNodeSegment)
    .join('::')}`;
}

function getShardGuidelineCount(shard: ShardManifest, guidelineCode: string): number {
  const gStats = shard.guidelineStats?.[guidelineCode];
  if (gStats) return gStats.questionCount;
  const gHist = shard.guidelineHistogram?.[guidelineCode];
  if (gHist !== undefined) return gHist;
  if (shard.guidelineStats || shard.guidelineHistogram) return 0;
  return shard.questionCount;
}

function buildSubtopicAndLeafChildren(
  courseId: string,
  guidelineCode: string,
  manifest: ManifestData,
  shard: ShardManifest,
  topicSegments: string[],
  level2Keys: string[],
): CourseAssessmentNode[] {
  const discTree = manifest.disciplines[shard.disciplineCode]?.level2Topics;
  if (!discTree || level2Keys.length === 0) return [];

  const subtopicNodes: CourseAssessmentNode[] = [];
  for (const level2Key of level2Keys) {
    const subtopicMap = discTree[level2Key];
    if (!subtopicMap) continue;
    const baseLevel2Path = `${shard.disciplineName} > ${level2Key}`;

    for (const [subtopicName, leafList] of Object.entries(subtopicMap)) {
      const subSegments = [...topicSegments, subtopicName];
      const subPath = `${baseLevel2Path} > ${subtopicName}`;
      const leaves: CourseAssessmentNode[] = [];

      const uniqueLeaves = Array.from(
        new Set(leafList.map((l) => l.trim()).filter(Boolean)),
      );
      for (const leafName of uniqueLeaves) {
        const leafSegments = [...subSegments, leafName];
        const leafPath = `${subPath} > ${leafName}`;
        leaves.push({
          id: buildNodeId(courseId, leafSegments),
          courseId,
          level: 'leaf',
          label: leafName,
          guidelineCode,
          disciplineCodes: [shard.disciplineCode],
          topicCodes: [shard.topicCode],
          ascpSubtopic: subtopicName,
          leafTopic: leafName,
          ascpPathPrefix: leafPath,
          questionCount: null,
          targetQuestionCount: getTargetQuestionCountForNode('leaf', guidelineCode),
          children: [],
        });
      }

      subtopicNodes.push({
        id: buildNodeId(courseId, subSegments),
        courseId,
        level: 'subtopic',
        label: subtopicName,
        guidelineCode,
        disciplineCodes: [shard.disciplineCode],
        topicCodes: [shard.topicCode],
        ascpSubtopic: subtopicName,
        ascpPathPrefix: subPath,
        questionCount: null,
        targetQuestionCount: getTargetQuestionCountForNode('subtopic', guidelineCode),
        children: leaves,
      });
    }
  }
  return subtopicNodes;
}

function buildTopicNodeFromShard(
  courseId: string,
  guidelineCode: string,
  manifest: ManifestData,
  shard: ShardManifest,
  parentSegments: string[],
  options?: {
    label?: string;
    romanNumeral?: string;
    blueprintPct?: number;
  },
): CourseAssessmentNode {
  const count = getShardGuidelineCount(shard, guidelineCode);
  const topicSegments = [...parentSegments, shard.topicCode];
  const level2Keys = getMatchingLevel2Keys(manifest, shard);
  const primaryLevel2Key = level2Keys[0];
  const discName = manifest.disciplines[shard.disciplineCode]?.disciplineName ?? shard.disciplineName;
  const ascpPathPrefix =
    level2Keys.length === 1 && primaryLevel2Key ? `${discName} > ${primaryLevel2Key}` : undefined;

  const children = buildSubtopicAndLeafChildren(
    courseId,
    guidelineCode,
    manifest,
    shard,
    topicSegments,
    level2Keys,
  );

  return {
    id: buildNodeId(courseId, topicSegments),
    courseId,
    level: 'topic',
    label: options?.label ?? shard.topicName,
    romanNumeral: options?.romanNumeral,
    blueprintPct: options?.blueprintPct,
    guidelineCode,
    disciplineCodes: [shard.disciplineCode],
    topicCodes: [shard.topicCode],
    ascpPathPrefix,
    questionCount: count,
    targetQuestionCount: getTargetQuestionCountForNode('topic', guidelineCode),
    hydrated: false,
    children,
  };
}

function isValidCourseCategory(raw: string | undefined): raw is PrebuiltCourseCategory {
  return (
    raw === 'Generalist' ||
    raw === 'Scientist' ||
    raw === 'Specialist' ||
    raw === 'Qualification'
  );
}

function buildCourseFromAdaptivePrebuilt(
  manifest: ManifestData,
  prebuilt: PreBuiltQuizSummary,
): PrebuiltCourseDefinition | null {
  const cfg = prebuilt.adaptiveConfig;
  if (!cfg) return null;
  const category: PrebuiltCourseCategory = isValidCourseCategory(prebuilt.section)
    ? prebuilt.section
    : 'Scientist';
  const guidelineCode = cfg.guidelineCode ?? prebuilt.id;
  const shortLabel = cfg.shortLabel ?? guidelineCode;
  const courseId = prebuilt.id;
  const rootChildren: CourseAssessmentNode[] = [];

  const shardsByTopic = new Map<string, ShardManifest>();
  for (const s of manifest.shards) {
    shardsByTopic.set(s.topicCode, s);
  }

  if (cfg.quotaDimension === 'discipline') {
    for (const w of cfg.disciplineWeights) {
      const discCode = w.disciplineCode;
      const discShards = manifest.shards.filter(
        (s) => s.disciplineCode === discCode && getShardGuidelineCount(s, guidelineCode) > 0,
      );
      if (discShards.length === 0) continue;

      const discName =
        w.label ??
        manifest.disciplines[discCode]?.disciplineName ??
        formatDisciplineName(discCode);
      const discQuestionCount = discShards.reduce(
        (sum, s) => sum + getShardGuidelineCount(s, guidelineCode),
        0,
      );
      const discSegments = [discCode];
      const topicNodes = discShards.map((shard) =>
        buildTopicNodeFromShard(courseId, guidelineCode, manifest, shard, discSegments),
      );

      rootChildren.push({
        id: buildNodeId(courseId, discSegments),
        courseId,
        level: 'discipline',
        label: discName,
        blueprintPct: w.targetPct,
        guidelineCode,
        disciplineCodes: [discCode],
        topicCodes: discShards.map((s) => s.topicCode),
        questionCount: discQuestionCount,
        targetQuestionCount: getTargetQuestionCountForNode('discipline', guidelineCode),
        children: topicNodes,
      });
    }
  } else {
    for (const w of cfg.disciplineWeights) {
      const targetTopics =
        w.topicCodes && w.topicCodes.length > 0 ? w.topicCodes : [w.disciplineCode];
      const matchingShards = targetTopics
        .map((tc) => shardsByTopic.get(tc))
        .filter((s): s is ShardManifest => Boolean(s && getShardGuidelineCount(s, guidelineCode) > 0));
      if (matchingShards.length === 0) continue;

      if (matchingShards.length === 1) {
        const shard = matchingShards[0];
        rootChildren.push(
          buildTopicNodeFromShard(courseId, guidelineCode, manifest, shard, [], {
            label: w.label ?? shard.topicName,
            romanNumeral: w.romanNumeral,
            blueprintPct: w.targetPct,
          }),
        );
      } else {
        // Grouped bucket (e.g., MI_OTHER spanning MI_03..MI_06) — expose each constituent shard as a child topic
        const groupSegments = [w.disciplineCode];
        const totalCount = matchingShards.reduce(
          (sum, s) => sum + getShardGuidelineCount(s, guidelineCode),
          0,
        );
        const childTopicNodes = matchingShards.map((shard) =>
          buildTopicNodeFromShard(courseId, guidelineCode, manifest, shard, groupSegments),
        );
        rootChildren.push({
          id: buildNodeId(courseId, groupSegments),
          courseId,
          level: 'topic',
          label: w.label ?? w.disciplineCode,
          romanNumeral: w.romanNumeral,
          blueprintPct: w.targetPct,
          guidelineCode,
          disciplineCodes: Array.from(new Set(matchingShards.map((s) => s.disciplineCode))),
          topicCodes: matchingShards.map((s) => s.topicCode),
          questionCount: totalCount,
          targetQuestionCount: getTargetQuestionCountForNode('topic', guidelineCode),
          hydrated: true,
          children: childTopicNodes,
        });
      }
    }
  }

  const rootNode: CourseAssessmentNode = {
    id: buildNodeId(courseId, []),
    courseId,
    level: 'course',
    label: prebuilt.title,
    guidelineCode,
    disciplineCodes: cfg.allowedDisciplines,
    topicCodes: Array.from(new Set(rootChildren.flatMap((c) => c.topicCodes))),
    questionCount: cfg.poolQuestionCount,
    targetQuestionCount: getTargetQuestionCountForNode('course', guidelineCode),
    children: rootChildren,
  };

  const countTopics = (node: CourseAssessmentNode): number => {
    if (node.level === 'topic') return 1;
    return node.children.reduce((acc, ch) => acc + countTopics(ch), 0);
  };

  return {
    id: courseId,
    category,
    guidelineCode,
    shortLabel,
    title: prebuilt.title,
    description: prebuilt.description,
    poolQuestionCount: cfg.poolQuestionCount,
    topicCount: countTopics(rootNode),
    passingScore: cfg.passingScore,
    basePrebuilt: prebuilt,
    rootNode,
  };
}

export function buildPrebuiltCourseCatalog(
  manifest: ManifestData,
  prebuilts: PreBuiltQuizSummary[],
): PrebuiltCourseDefinition[] {
  const adaptiveList = prebuilts.filter((p) => isAdaptivePrebuilt(p) && p.adaptiveConfig);
  const source =
    adaptiveList.length > 0 ? adaptiveList : buildBuiltinAdaptivePrebuilts(manifest);

  const courses: PrebuiltCourseDefinition[] = [];
  for (const item of source) {
    const built = buildCourseFromAdaptivePrebuilt(manifest, item);
    if (built) courses.push(built);
  }
  return courses;
}

/**
 * Hydrate a single-topic node's subtopic and leaf children with exact guideline-filtered
 * counts from `queryAscpPathFacets`, dropping 0-question entries from other certifications.
 */
export function hydrateTopicNodeFromFacets(
  course: PrebuiltCourseDefinition,
  topicNode: CourseAssessmentNode,
  facets: AscpPathFacet[],
): CourseAssessmentNode {
  if (topicNode.topicCodes.length !== 1) return topicNode;
  const targetTopicCode = topicNode.topicCodes[0];
  const relevant = facets.filter(
    (f) => f.topicCode === targetTopicCode && f.count > 0 && f.ascpPath.trim().length > 0,
  );
  if (relevant.length === 0) {
    return { ...topicNode, hydrated: true, children: [] };
  }

  const baseIdParts = topicNode.id.slice(COURSE_NODE_PREFIX.length).split('::');
  // Strip courseId segment (index 0) and decode remaining segments
  const topicSegments = baseIdParts.slice(1).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });

  const subMap = new Map<
    string,
    {
      label: string;
      pathPrefix: string;
      count: number;
      leaves: Map<string, { label: string; path: string; count: number }>;
    }
  >();

  for (const facet of relevant) {
    const segs = facet.ascpPath
      .split(' > ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length < 2) continue;

    // Standard format: Discipline > Level2 > Subtopic > Leaf
    const subtopicLabel = segs.length >= 3 ? segs[2] : segs[1];
    const subPath =
      segs.length >= 3 ? segs.slice(0, 3).join(' > ') : segs.slice(0, 2).join(' > ');
    const leafLabel = segs.length >= 4 ? segs[segs.length - 1] : null;
    const leafPath = leafLabel ? segs.join(' > ') : null;

    let subEntry = subMap.get(subtopicLabel);
    if (!subEntry) {
      subEntry = {
        label: subtopicLabel,
        pathPrefix: subPath,
        count: 0,
        leaves: new Map(),
      };
      subMap.set(subtopicLabel, subEntry);
    }
    subEntry.count += facet.count;

    if (leafLabel && leafPath) {
      const existingLeaf = subEntry.leaves.get(leafLabel);
      if (existingLeaf) {
        existingLeaf.count += facet.count;
      } else {
        subEntry.leaves.set(leafLabel, {
          label: leafLabel,
          path: leafPath,
          count: facet.count,
        });
      }
    }
  }

  const children: CourseAssessmentNode[] = Array.from(subMap.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((sub) => {
      const subSegments = [...topicSegments, sub.label];
      const leaves: CourseAssessmentNode[] = Array.from(sub.leaves.values())
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .map((leaf) => {
          const leafSegments = [...subSegments, leaf.label];
          return {
            id: buildNodeId(course.id, leafSegments),
            courseId: course.id,
            level: 'leaf',
            label: leaf.label,
            guidelineCode: course.guidelineCode,
            disciplineCodes: topicNode.disciplineCodes,
            topicCodes: topicNode.topicCodes,
            ascpSubtopic: sub.label,
            leafTopic: leaf.label,
            ascpPathPrefix: leaf.path,
            questionCount: leaf.count,
            targetQuestionCount: getTargetQuestionCountForNode('leaf', course.guidelineCode),
            hydrated: true,
            children: [],
          };
        });

      return {
        id: buildNodeId(course.id, subSegments),
        courseId: course.id,
        level: 'subtopic',
        label: sub.label,
        guidelineCode: course.guidelineCode,
        disciplineCodes: topicNode.disciplineCodes,
        topicCodes: topicNode.topicCodes,
        ascpSubtopic: sub.label,
        ascpPathPrefix: sub.pathPrefix,
        questionCount: sub.count,
        targetQuestionCount: getTargetQuestionCountForNode('subtopic', course.guidelineCode),
        hydrated: true,
        children: leaves,
      };
    });

  return {
    ...topicNode,
    questionCount: relevant.reduce((sum, f) => sum + f.count, 0),
    hydrated: true,
    children,
  };
}

export function buildAdaptiveQuizForCourseNode(
  _manifest: ManifestData,
  _prebuilts: PreBuiltQuizSummary[],
  course: PrebuiltCourseDefinition,
  node: CourseAssessmentNode,
): PreBuiltQuizSummary {
  const base = course.basePrebuilt;
  const baseCfg = base.adaptiveConfig!;

  if (node.level === 'course') {
    return {
      ...base,
      id: node.id,
      title: `${course.shortLabel} — Full Certification Course`,
      adaptiveConfig: {
        ...baseCfg,
        defaultMode: 'tutor',
      },
    };
  }

  const primaryDisc = node.disciplineCodes[0] ?? baseCfg.allowedDisciplines[0];
  const singleWeight: AdaptiveDisciplineWeight[] = [
    {
      disciplineCode: primaryDisc,
      label: node.label,
      targetPct: 100,
      minPct: 100,
      maxPct: 100,
    },
  ];
  const targetQ = node.targetQuestionCount;
  const estMinutes = Math.max(5, Math.round(targetQ * 1.5));

  return {
    ...base,
    id: node.id,
    title: `${course.shortLabel} — ${node.label}`,
    description: `Focused adaptive ${node.level} assessment aligned to the ${course.shortLabel} content guideline.`,
    questionCount: targetQ,
    estimatedMinutes: estMinutes,
    disciplineCounts: {
      [primaryDisc]: node.questionCount ?? targetQ,
    },
    adaptiveConfig: {
      ...baseCfg,
      quotaDimension: 'discipline',
      allowedDisciplines: node.disciplineCodes,
      firstHalfDisciplines: undefined,
      disciplineWeights: singleWeight,
      presets: [
        {
          id: 'quick',
          label: `${node.label} (${targetQ} Qs)`,
          questionCount: targetQ,
          timeLimitMinutes: estMinutes,
          description: `Adaptive assessment for ${node.label}.`,
        },
      ],
      defaultPresetId: 'quick',
      defaultMode: 'tutor',
      poolQuestionCount: node.questionCount ?? baseCfg.poolQuestionCount,
      shardCount: Math.max(1, node.topicCodes.length),
      scopeFilter: {
        topicCodes: node.topicCodes,
        ascpPathPrefix: node.ascpPathPrefix,
        ascpSubtopic: node.ascpSubtopic,
        leafTopic: node.leafTopic,
      },
    },
  };
}

function findNodeById(
  node: CourseAssessmentNode,
  targetId: string,
): CourseAssessmentNode | null {
  if (node.id === targetId) return node;
  for (const child of node.children) {
    const found = findNodeById(child, targetId);
    if (found) return found;
  }
  return null;
}

/**
 * Reconstruct a scoped adaptive `PreBuiltQuizSummary` from a `course_node::...` ID
 * so paused/resumed and retaken attempts work seamlessly from History.
 */
export function resolveCourseNodeQuizById(
  manifest: ManifestData,
  prebuilts: PreBuiltQuizSummary[],
  sourceId: string,
): PreBuiltQuizSummary | null {
  if (!sourceId.startsWith(COURSE_NODE_PREFIX)) return null;
  const rawParts = sourceId.slice(COURSE_NODE_PREFIX.length).split('::');
  if (rawParts.length === 0) return null;

  let courseId: string;
  try {
    courseId = decodeURIComponent(rawParts[0]);
  } catch {
    return null;
  }

  const catalog = buildPrebuiltCourseCatalog(manifest, prebuilts);
  const course = catalog.find((c) => c.id === courseId);
  if (!course) return null;

  const exact = findNodeById(course.rootNode, sourceId);
  if (exact) {
    return buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, exact);
  }

  // Fallback for dynamically hydrated subtopic/leaf nodes whose exact segment text came from parquet facets.
  const decodedRest = rawParts.slice(1).map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });
  if (decodedRest.length === 0) {
    return buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, course.rootNode);
  }

  // Locate deepest matching static ancestor (discipline or topic).
  let ancestor: CourseAssessmentNode | null = null;
  let matchedDepth = 0;
  for (let len = decodedRest.length - 1; len >= 1; len -= 1) {
    const candidateId = buildNodeId(courseId, decodedRest.slice(0, len));
    const found = findNodeById(course.rootNode, candidateId);
    if (found) {
      ancestor = found;
      matchedDepth = len;
      break;
    }
  }
  if (!ancestor) return null;

  const trailing = decodedRest.slice(matchedDepth);
  if (trailing.length === 1) {
    const syntheticSub: CourseAssessmentNode = {
      id: sourceId,
      courseId,
      level: 'subtopic',
      label: trailing[0],
      guidelineCode: course.guidelineCode,
      disciplineCodes: ancestor.disciplineCodes,
      topicCodes: ancestor.topicCodes,
      ascpSubtopic: trailing[0],
      questionCount: null,
      targetQuestionCount: getTargetQuestionCountForNode('subtopic', course.guidelineCode),
      children: [],
    };
    return buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, syntheticSub);
  }
  if (trailing.length >= 2) {
    const syntheticLeaf: CourseAssessmentNode = {
      id: sourceId,
      courseId,
      level: 'leaf',
      label: trailing[trailing.length - 1],
      guidelineCode: course.guidelineCode,
      disciplineCodes: ancestor.disciplineCodes,
      topicCodes: ancestor.topicCodes,
      ascpSubtopic: trailing[0],
      leafTopic: trailing[trailing.length - 1],
      questionCount: null,
      targetQuestionCount: getTargetQuestionCountForNode('leaf', course.guidelineCode),
      children: [],
    };
    return buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, syntheticLeaf);
  }

  return buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, ancestor);
}

export function computeCourseProgress(
  course: PrebuiltCourseDefinition,
  attempts: ReadonlyArray<CourseProgressAttemptLike>,
): CourseProgressSummary {
  const prefix = `${COURSE_NODE_PREFIX}${encodeNodeSegment(course.id)}`;
  const completedByNode = new Map<string, CourseProgressAttemptLike[]>();

  for (const att of attempts) {
    if (att.status !== 'completed') continue;
    const nodeId = att.sourceId ?? att.catalogId ?? '';
    if (!nodeId || (nodeId !== prefix && !nodeId.startsWith(`${prefix}::`))) continue;
    const list = completedByNode.get(nodeId);
    if (list) list.push(att);
    else completedByNode.set(nodeId, [att]);
  }

  const byNodeId: Record<string, CourseNodeProgress> = {};

  const computeStatsForId = (nodeId: string) => {
    const list = completedByNode.get(nodeId) ?? [];
    if (list.length === 0) {
      return {
        attemptsCount: 0,
        bestScorePct: null,
        latestScorePct: null,
        bestScaledScore: null,
        latestScaledScore: null,
        passed: false,
      };
    }
    const sorted = [...list].sort((a, b) => {
      const ta = Date.parse(a.completedAt ?? a.updatedAt ?? '') || 0;
      const tb = Date.parse(b.completedAt ?? b.updatedAt ?? '') || 0;
      return tb - ta;
    });
    const latest = sorted[0];
    let bestScorePct: number | null = null;
    let bestScaledScore: number | null = null;
    for (const a of sorted) {
      if (typeof a.scorePct === 'number' && Number.isFinite(a.scorePct)) {
        bestScorePct = bestScorePct === null ? a.scorePct : Math.max(bestScorePct, a.scorePct);
      }
      const scaled =
        typeof a.adaptiveScore === 'number' && Number.isFinite(a.adaptiveScore)
          ? a.adaptiveScore
          : typeof a.finalScore === 'number' && Number.isFinite(a.finalScore)
            ? a.finalScore
            : null;
      if (scaled !== null) {
        bestScaledScore = bestScaledScore === null ? scaled : Math.max(bestScaledScore, scaled);
      }
    }
    const latestScaled =
      typeof latest.adaptiveScore === 'number' && Number.isFinite(latest.adaptiveScore)
        ? latest.adaptiveScore
        : typeof latest.finalScore === 'number' && Number.isFinite(latest.finalScore)
          ? latest.finalScore
          : null;
    const passed =
      (bestScaledScore !== null && bestScaledScore >= course.passingScore) ||
      (bestScaledScore === null && bestScorePct !== null && bestScorePct >= 70);

    return {
      attemptsCount: list.length,
      bestScorePct: bestScorePct !== null ? Math.round(bestScorePct) : null,
      latestScorePct:
        typeof latest.scorePct === 'number' && Number.isFinite(latest.scorePct)
          ? Math.round(latest.scorePct)
          : null,
      bestScaledScore: bestScaledScore !== null ? Math.round(bestScaledScore) : null,
      latestScaledScore: latestScaled !== null ? Math.round(latestScaled) : null,
      passed,
    };
  };

  const walk = (node: CourseAssessmentNode): { attempted: number; total: number } => {
    const direct = computeStatsForId(node.id);
    if (node.children.length === 0) {
      const total = 1;
      const attempted = direct.attemptsCount > 0 ? 1 : 0;
      byNodeId[node.id] = {
        nodeId: node.id,
        ...direct,
        attemptedCount: attempted,
        totalCount: total,
        pct: attempted > 0 ? 100 : 0,
      };
      return { attempted, total };
    }

    let attemptedSum = 0;
    let totalSum = 0;
    for (const child of node.children) {
      const res = walk(child);
      attemptedSum += res.attempted;
      totalSum += res.total;
    }

    // For display on course/parent nodes, track major topic/leaf coverage cleanly.
    const selfAttempted = direct.attemptsCount > 0;
    const pct = totalSum > 0 ? Math.round((attemptedSum / totalSum) * 100) : selfAttempted ? 100 : 0;
    byNodeId[node.id] = {
      nodeId: node.id,
      ...direct,
      attemptedCount: attemptedSum,
      totalCount: totalSum,
      pct,
    };
    return { attempted: attemptedSum, total: totalSum };
  };

  walk(course.rootNode);

  // Use top-level topic count progress for concise "X / Y topics attempted" display.
  const collectTopics = (node: CourseAssessmentNode): CourseAssessmentNode[] => {
    if (node.level === 'topic') return [node];
    return node.children.flatMap(collectTopics);
  };
  const topicNodes = collectTopics(course.rootNode);
  const totalTopics = Math.max(1, topicNodes.length);
  const attemptedTopics = topicNodes.filter((t) => {
    const prog = byNodeId[t.id];
    return Boolean(prog && (prog.attemptsCount > 0 || prog.attemptedCount > 0));
  }).length;

  return {
    courseId: course.id,
    byNodeId,
    attemptedCount: attemptedTopics,
    totalCount: topicNodes.length,
    pct: topicNodes.length > 0 ? Math.round((attemptedTopics / totalTopics) * 100) : 0,
  };
}

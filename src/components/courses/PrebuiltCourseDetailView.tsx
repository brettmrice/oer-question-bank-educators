import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Loader2,
  Play,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { queryAscpPathFacets } from '@/lib/duckdb';
import {
  hydrateTopicNodeFromFacets,
  type CourseAssessmentNode,
  type CourseNodeProgress,
  type CourseProgressSummary,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import { cn } from '@/lib/utils';
import { DEFAULT_FILTERS, type ManifestData } from '@/types/question';

export interface PrebuiltCourseDetailViewProps {
  manifest: ManifestData;
  course: PrebuiltCourseDefinition;
  isJoined: boolean;
  progress: CourseProgressSummary;
  mode: 'learner' | 'educator';
  canEducatorActions?: boolean;
  onBack: () => void;
  onJoinCourse: (courseId: string) => void | Promise<void>;
  onLeaveCourse: (courseId: string) => void | Promise<void>;
  onStartNodeAdaptive: (course: PrebuiltCourseDefinition, node: CourseAssessmentNode) => void;
  onAdoptCourse?: (course: PrebuiltCourseDefinition) => void | Promise<void>;
  onAssignNode?: (course: PrebuiltCourseDefinition, node: CourseAssessmentNode) => void | Promise<void>;
}

const facetCache = new Map<string, ReturnType<typeof queryAscpPathFacets>>();

function NodeProgressBadge({ prog }: { prog?: CourseNodeProgress }) {
  if (!prog) return null;
  if (prog.attemptsCount > 0) {
    const label =
      prog.bestScaledScore !== null
        ? `Best ${prog.bestScaledScore}${prog.bestScorePct !== null ? ` • ${prog.bestScorePct}%` : ''}`
        : prog.bestScorePct !== null
          ? `Best ${prog.bestScorePct}%`
          : 'Attempted';
    return (
      <Badge
        variant="outline"
        className={cn(
          'text-[10px] tabular-nums',
          prog.passed
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
            : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
        )}
      >
        {prog.passed ? <CheckCircle2 className="mr-1 h-2.5 w-2.5" /> : null}
        {label}
      </Badge>
    );
  }
  return null;
}

export function PrebuiltCourseDetailView({
  manifest,
  course,
  isJoined,
  progress,
  mode,
  canEducatorActions = false,
  onBack,
  onJoinCourse,
  onLeaveCourse,
  onStartNodeAdaptive,
  onAdoptCourse,
  onAssignNode,
}: PrebuiltCourseDetailViewProps): React.ReactElement {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    // Expand the top-level discipline/topic group only if small; otherwise start collapsed for readability.
    return new Set<string>();
  });
  const [hydratedByNodeId, setHydratedByNodeId] = useState<Map<string, CourseAssessmentNode>>(
    () => new Map(),
  );
  const [loadingNodeIds, setLoadingNodeIds] = useState<Set<string>>(() => new Set());
  const [joinBusy, setJoinBusy] = useState(false);
  const [adoptBusy, setAdoptBusy] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrateTopicNode = useCallback(
    async (node: CourseAssessmentNode) => {
      if (node.level !== 'topic' || node.topicCodes.length !== 1 || node.hydrated) return;
      if (hydratedByNodeId.has(node.id)) return;

      const topicCode = node.topicCodes[0];
      const shard = manifest.shards.find((s) => s.topicCode === topicCode);
      if (!shard) return;

      const cacheKey = `${course.guidelineCode}::${topicCode}`;
      setLoadingNodeIds((prev) => {
        const next = new Set(prev);
        next.add(node.id);
        return next;
      });
      try {
        let pending = facetCache.get(cacheKey);
        if (!pending) {
          pending = queryAscpPathFacets([shard], {
            ...DEFAULT_FILTERS,
            guidelines: [course.guidelineCode],
          });
          facetCache.set(cacheKey, pending);
        }
        const facets = await pending;
        if (!mountedRef.current) return;
        const hydrated = hydrateTopicNodeFromFacets(course, node, facets);
        setHydratedByNodeId((prev) => {
          const next = new Map(prev);
          next.set(node.id, hydrated);
          return next;
        });
      } catch {
        facetCache.delete(cacheKey);
      } finally {
        if (mountedRef.current) {
          setLoadingNodeIds((prev) => {
            const next = new Set(prev);
            next.delete(node.id);
            return next;
          });
        }
      }
    },
    [course, manifest.shards, hydratedByNodeId],
  );

  const toggleExpand = (node: CourseAssessmentNode) => {
    const willExpand = !expandedIds.has(node.id);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
    if (willExpand && node.level === 'topic' && node.topicCodes.length === 1) {
      void hydrateTopicNode(node);
    }
  };

  const resolveNode = (node: CourseAssessmentNode): CourseAssessmentNode =>
    hydratedByNodeId.get(node.id) ?? node;

  const rootProg = progress.byNodeId[course.rootNode.id];
  const topNodes = useMemo(
    () => course.rootNode.children.map((c) => hydratedByNodeId.get(c.id) ?? c),
    [course.rootNode.children, hydratedByNodeId],
  );

  const renderNode = (rawNode: CourseAssessmentNode, depth: number): React.ReactElement => {
    const node = resolveNode(rawNode);
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedIds.has(node.id);
    const isLoading = loadingNodeIds.has(node.id);
    const prog = progress.byNodeId[node.id];
    const isLeaf = node.level === 'leaf' || (!hasChildren && !isLoading && node.hydrated);
    const effectiveQuestionCap =
      node.questionCount !== null
        ? Math.min(node.targetQuestionCount, node.questionCount)
        : node.targetQuestionCount;

    return (
      <div
        key={node.id}
        className={cn(
          depth === 0 && 'rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]',
          depth > 0 && 'border-t border-[var(--border-color)]/60',
        )}
      >
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 transition-colors hover:bg-[var(--bg-primary)]/70',
            depth === 1 && 'pl-7',
            depth === 2 && 'pl-11',
            depth >= 3 && 'pl-15',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren || (node.level === 'topic' && !node.hydrated) ? (
              <button
                type="button"
                onClick={() => toggleExpand(node)}
                aria-expanded={isExpanded}
                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.label}`}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <span className="inline-block h-6 w-6 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => {
                if (hasChildren || (node.level === 'topic' && !node.hydrated)) {
                  toggleExpand(node);
                }
              }}
              className={cn(
                'min-w-0 text-left',
                (hasChildren || (node.level === 'topic' && !node.hydrated)) && 'cursor-pointer',
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                {node.romanNumeral && (
                  <span className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                    {node.romanNumeral}.
                  </span>
                )}
                <span
                  className={cn(
                    'truncate text-[var(--text-primary)]',
                    depth === 0 ? 'text-sm font-bold' : depth === 1 ? 'text-xs font-semibold' : 'text-xs font-medium',
                  )}
                >
                  {node.label}
                </span>
                {typeof node.blueprintPct === 'number' && (
                  <Badge variant="outline" className="text-[10px] tabular-nums">
                    {node.blueprintPct}%
                  </Badge>
                )}
                {node.questionCount !== null && (
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    ({node.questionCount.toLocaleString()} Qs)
                  </span>
                )}
                <NodeProgressBadge prog={prog} />
              </div>

              {!isLeaf && prog && prog.totalCount > 0 && prog.attemptedCount > 0 && (
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1 w-24 overflow-hidden rounded-full bg-[var(--bg-primary)]">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${Math.min(100, Math.max(0, prog.pct))}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                    {prog.attemptedCount}/{prog.totalCount}
                  </span>
                </div>
              )}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {mode === 'educator' && canEducatorActions && onAssignNode && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-[11px]"
                onClick={() => void onAssignNode(course, node)}
              >
                <Send className="h-3 w-3" />
                Assign
              </Button>
            )}
            <Button
              variant={depth === 0 ? 'primary' : 'outline'}
              size="sm"
              className="h-7 gap-1 px-2.5 text-[11px]"
              disabled={node.questionCount === 0}
              onClick={() => onStartNodeAdaptive(course, node)}
            >
              <Play className="h-3 w-3" />
              Practice ({effectiveQuestionCap} Qs)
            </Button>
          </div>
        </div>

        {isExpanded && (
          <div>
            {isLoading && node.children.length === 0 ? (
              <div className="border-t border-[var(--border-color)]/60 py-3 pl-11 text-xs text-[var(--text-secondary)]">
                Loading subtopics and leaf topics…
              </div>
            ) : node.children.length > 0 ? (
              node.children.map((child) => renderNode(child, depth + 1))
            ) : node.hydrated ? (
              <div className="border-t border-[var(--border-color)]/60 py-2.5 pl-11 text-xs text-[var(--text-secondary)]">
                No further subtopics for this guideline.
              </div>
            ) : null}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          Back to Courses
        </Button>
      </div>

      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" className="font-mono text-xs font-bold">
                {course.guidelineCode}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {course.category}
              </Badge>
              {isJoined && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Joined
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {course.title}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
              {course.description}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] tabular-nums">
              <span>{course.topicCount} major topics</span>
              <span>•</span>
              <span>{course.poolQuestionCount.toLocaleString()} aligned questions</span>
              <span>•</span>
              <span>Adaptive Tutor delivery (no setup required)</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              className="gap-1.5"
              onClick={() => onStartNodeAdaptive(course, course.rootNode)}
            >
              <Play className="h-3.5 w-3.5" />
              Full Assessment ({course.rootNode.targetQuestionCount} Qs)
            </Button>

            {mode === 'educator' && canEducatorActions && onAdoptCourse && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={adoptBusy}
                onClick={async () => {
                  setAdoptBusy(true);
                  try {
                    await onAdoptCourse(course);
                  } finally {
                    setAdoptBusy(false);
                  }
                }}
              >
                <GraduationCap className="h-3.5 w-3.5" />
                {adoptBusy ? 'Adopting…' : 'Adopt as Educator Course'}
              </Button>
            )}

            {isJoined ? (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                disabled={joinBusy}
                onClick={async () => {
                  setJoinBusy(true);
                  try {
                    await onLeaveCourse(course.id);
                  } finally {
                    setJoinBusy(false);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Leave Course
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={joinBusy}
                onClick={async () => {
                  setJoinBusy(true);
                  try {
                    await onJoinCourse(course.id);
                  } finally {
                    setJoinBusy(false);
                  }
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Join Course
              </Button>
            )}
          </div>
        </div>

        {/* Overall course progress bar */}
        <div className="space-y-1.5 border-t border-[var(--border-color)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--text-primary)]">
              Course Progress: {progress.attemptedCount} / {progress.totalCount} topics attempted
            </span>
            <div className="flex items-center gap-2">
              <NodeProgressBadge prog={rootProg} />
              <span className="font-mono font-semibold text-[var(--text-secondary)]">
                {progress.pct}%
              </span>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, Math.max(0, progress.pct))}%` }}
            />
          </div>
        </div>
      </Card>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Curriculum &amp; Subassessments
          </h3>
          <span className="text-[11px] text-[var(--text-secondary)]">
            Expand any topic to drill down to a single leaf topic
          </span>
        </div>

        {topNodes.map((node) => renderNode(node, 0))}
      </div>
    </div>
  );
}

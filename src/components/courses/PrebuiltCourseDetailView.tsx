import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Infinity as InfinityIcon,
  Loader2,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import { queryAscpPathFacets } from '@/lib/duckdb';
import {
  hydrateTopicNodeFromFacets,
  type CourseAssessmentNode,
  type CourseNodeProgress,
  type CourseProgressSummary,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import { cn } from '@/lib/utils';
import { DEFAULT_FILTERS, type AdaptiveMode, type ManifestData } from '@/types/question';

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
  onStartNodeAdaptive: (
    course: PrebuiltCourseDefinition,
    node: CourseAssessmentNode,
    options: { mode: AdaptiveMode; questionCount: number; endless: boolean },
  ) => void;
  onAdoptCourse?: (course: PrebuiltCourseDefinition) => void | Promise<void>;
  onAssignNode?: (course: PrebuiltCourseDefinition, node: CourseAssessmentNode) => void | Promise<void>;
}

const BASE_QUESTION_PRESETS = [10, 25, 50, 75, 100] as const;

function getQuestionCountOptions(node: CourseAssessmentNode): Array<number | 'endless'> {
  const effectiveCap =
    node.questionCount !== null
      ? Math.min(node.targetQuestionCount, node.questionCount)
      : node.targetQuestionCount;
  const poolCap = node.questionCount ?? node.targetQuestionCount;
  const maxPreset = Math.max(poolCap, effectiveCap);
  const set = new Set<number>();
  for (const preset of BASE_QUESTION_PRESETS) {
    if (preset <= maxPreset) set.add(preset);
  }
  if (effectiveCap > 0) set.add(effectiveCap);
  if (set.size === 0) set.add(10);
  const sorted = Array.from(set).sort((a, b) => a - b);
  return [...sorted, 'endless'];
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
  const [pendingLaunchNode, setPendingLaunchNode] = useState<CourseAssessmentNode | null>(null);
  const [selectedQuestionCount, setSelectedQuestionCount] = useState<number | 'endless'>(10);
  const [selectedMode, setSelectedMode] = useState<AdaptiveMode>('tutor');
  const mountedRef = useRef(true);

  const questionCountOptions = useMemo(
    () => (pendingLaunchNode ? getQuestionCountOptions(pendingLaunchNode) : []),
    [pendingLaunchNode],
  );
  const questionCountSlider = useSlidingIndicator(
    pendingLaunchNode ? selectedQuestionCount : null,
    [questionCountOptions.length],
  );
  const deliveryModeSlider = useSlidingIndicator(
    pendingLaunchNode ? selectedMode : null,
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingLaunchNode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingLaunchNode(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingLaunchNode]);

  const openLaunchConfig = useCallback((node: CourseAssessmentNode, defaultMode: AdaptiveMode) => {
    const effectiveCap =
      node.questionCount !== null
        ? Math.min(node.targetQuestionCount, node.questionCount)
        : node.targetQuestionCount;
    setSelectedMode(defaultMode);
    setSelectedQuestionCount(effectiveCap > 0 ? effectiveCap : 10);
    setPendingLaunchNode(node);
  }, []);

  const handleBeginLaunch = () => {
    if (!pendingLaunchNode) return;
    const nodeToLaunch = pendingLaunchNode;
    const isEndless = selectedQuestionCount === 'endless';
    setPendingLaunchNode(null);
    onStartNodeAdaptive(course, nodeToLaunch, {
      mode: selectedMode,
      questionCount: isEndless ? 100 : selectedQuestionCount,
      endless: isEndless,
    });
  };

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
    const isExpandable = hasChildren || (node.level === 'topic' && !node.hydrated);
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
          onClick={() => {
            if (isExpandable) toggleExpand(node);
          }}
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 transition-colors hover:bg-[var(--bg-primary)]/70',
            isExpandable && 'cursor-pointer',
            depth === 1 && 'pl-7',
            depth === 2 && 'pl-11',
            depth >= 3 && 'pl-15',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isExpandable ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node);
                }}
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

            {depth > 0 && (() => {
              const isAttempted = prog
                ? prog.attemptsCount > 0 ||
                  (prog.totalCount > 0 && prog.attemptedCount >= prog.totalCount)
                : false;
              return isAttempted ? (
                <CheckSquare
                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-label="Attempted"
                />
              ) : (
                <Square
                  className="h-4 w-4 shrink-0 text-[var(--text-secondary)]/60"
                  aria-label="Not attempted"
                />
              );
            })()}

            <div className="min-w-0 text-left">
              <div className="flex flex-wrap items-center gap-2">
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

              {depth > 0 && !isLeaf && prog && prog.totalCount > 0 && prog.attemptedCount > 0 && (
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
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {mode === 'educator' && canEducatorActions && onAssignNode && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-[11px]"
                onClick={(e) => {
                  e.stopPropagation();
                  void onAssignNode(course, node);
                }}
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
              onClick={(e) => {
                e.stopPropagation();
                openLaunchConfig(node, 'tutor');
              }}
            >
              <Play className="h-3 w-3" />
              Practice ({effectiveQuestionCap} Qs)
            </Button>
          </div>
        </div>

        {/* Full-width Discipline Progress bar matching Course Progress (always visible when collapsed or expanded) */}
        {depth === 0 && (() => {
          const disciplineTotal =
            prog && prog.totalCount > 0
              ? prog.totalCount
              : hasChildren
                ? node.children.length
                : 1;
          const disciplineAttempted = prog ? prog.attemptedCount : 0;
          const disciplinePct = prog ? Math.min(100, Math.max(0, prog.pct)) : 0;
          return (
            <div className="space-y-1.5 border-t border-[var(--border-color)]/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  Discipline Progress: {disciplineAttempted} / {disciplineTotal} topics attempted
                </span>
                <span className="font-mono font-semibold text-[var(--text-secondary)]">
                  {disciplinePct}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${disciplinePct}%` }}
                />
              </div>
            </div>
          );
        })()}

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

  const isEndless = selectedQuestionCount === 'endless';
  const estimatedExamMinutes = isEndless ? 0 : Math.max(5, Math.round(selectedQuestionCount * 1.5));

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-3 sm:px-8">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          Back to Courses
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5 sm:px-8">
        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {course.title}
                </h2>
                {isJoined && (
                  <span className="inline-flex shrink-0 items-center gap-1 pt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Joined
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] tabular-nums">
                <span>{course.topicCount} major topics</span>
                <span>•</span>
                <span>{course.poolQuestionCount.toLocaleString()} aligned questions</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                className="gap-1.5"
                onClick={() => openLaunchConfig(course.rootNode, 'exam')}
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

        <div className="space-y-2.5 pb-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Curriculum &amp; Subassessments
            </h3>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Click any topic row to expand
            </span>
          </div>

          {topNodes.map((node) => renderNode(node, 0))}
        </div>
      </div>

      {/* Dismissible backdrop for slide-up launch config drawer */}
      {pendingLaunchNode && (
        <div
          aria-hidden="true"
          onClick={() => setPendingLaunchNode(null)}
          className="absolute inset-0 z-10 bg-slate-900/20 backdrop-blur-[1px] transition-opacity"
        />
      )}

      {/* Slide-up Config / Begin Drawer */}
      <div
        data-testid="node-launch-config-drawer"
        aria-hidden={!pendingLaunchNode}
        inert={!pendingLaunchNode}
        className={cn(
          'absolute inset-x-0 bottom-0 z-20 rounded-t-2xl border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-4 shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-8',
          pendingLaunchNode ? 'translate-y-0' : 'translate-y-full pointer-events-none',
        )}
      >
        {pendingLaunchNode && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h4 className="truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
                {pendingLaunchNode.label}
              </h4>
              <button
                type="button"
                aria-label="Close assessment setup"
                onClick={() => setPendingLaunchNode(null)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[var(--border-color)] pt-2.5 sm:justify-between">
              <div className="flex items-center justify-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Questions
                </span>
                <div
                  ref={questionCountSlider.containerRef}
                  role="radiogroup"
                  aria-label="Question Count"
                  className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                >
                  <SlidingPillIndicator
                    style={questionCountSlider.indicatorStyle}
                    animated={questionCountSlider.isAnimated}
                    className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                  />
                  {questionCountOptions.map((count) => {
                    const active = selectedQuestionCount === count;
                    const endlessOption = count === 'endless';
                    return (
                      <button
                        key={count}
                        ref={questionCountSlider.setItemRef(count)}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={endlessOption ? 'Endless' : undefined}
                        title={endlessOption ? 'Endless questions' : undefined}
                        onClick={() => setSelectedQuestionCount(count)}
                        className={cn(
                          'relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer sm:text-sm',
                          active
                            ? cn(
                                'text-[var(--cream-text)]',
                                !questionCountSlider.hasIndicator &&
                                  'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                              )
                            : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {endlessOption ? (
                          <InfinityIcon className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          count
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Mode
                </span>
                <div
                  ref={deliveryModeSlider.containerRef}
                  role="radiogroup"
                  aria-label="Delivery Mode"
                  className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                >
                  <SlidingPillIndicator
                    style={deliveryModeSlider.indicatorStyle}
                    animated={deliveryModeSlider.isAnimated}
                    className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                  />
                  {(
                    [
                      { id: 'exam', label: 'Exam Sim' },
                      { id: 'tutor', label: 'Review' },
                    ] as const
                  ).map(({ id, label }) => {
                    const active = selectedMode === id;
                    return (
                      <button
                        key={id}
                        ref={deliveryModeSlider.setItemRef(id)}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSelectedMode(id)}
                        className={cn(
                          'relative z-10 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                          active
                            ? cn(
                                'text-[var(--cream-text)]',
                                !deliveryModeSlider.hasIndicator &&
                                  'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                              )
                            : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <p className="text-center text-xs text-[var(--text-secondary)]">
              {isEndless ? (
                selectedMode === 'exam' ? (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                    questions formally delivered in untimed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">Exam Sim</strong>{' '}
                    with no hints or immediate feedback.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                    questions informally delivered in untimed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                    mode with hints and immediate rationales.
                  </>
                )
              ) : selectedMode === 'exam' ? (
                <>
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {selectedQuestionCount}
                  </strong>{' '}
                  questions formally delivered in timed{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    Exam Sim ({estimatedExamMinutes} min)
                  </strong>{' '}
                  with no hints or immediate feedback.
                </>
              ) : (
                <>
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {selectedQuestionCount}
                  </strong>{' '}
                  questions informally delivered in untimed{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                  mode with hints and immediate rationales.
                </>
              )}
            </p>

            <hr className="border-[var(--border-color)]" />

            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={handleBeginLaunch}
                className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
              >
                Begin
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

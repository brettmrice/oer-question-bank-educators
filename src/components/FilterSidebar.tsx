import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronsLeft,
  Database,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { AutocompleteSearchInput } from '@/components/AutocompleteSearchInput';
import { ExploreBookIcon } from '@/components/ExploreBookIcon';
import { SearchMagnifyContent } from '@/components/SearchMagnifyContent';
import { Select } from '@/components/ui/Select';
import { Badge, Button, Card, Checkbox as TreeCheckbox } from '@/components/ui/primitives';
import type { SemanticSearchHistoryRecord } from '@/lib/db';
import type { VocabularyIndex } from '@/lib/fuzzySearch';
import { EMPTY_BANK_SELECTION, EMPTY_BLOOM_SELECTION } from '@/lib/queryBuilder';
import { BLOOM_META, cn, formatDisciplineName } from '@/lib/utils';
import {
  DEFAULT_FILTERS,
  type AscpPathFacet,
  type FilterState,
  type ManifestData,
  type MarkFilterTag,
  type ShardManifest,
} from '@/types/question';

export interface MarkCounts {
  good: number;
  bad: number;
  notes: number;
}

export interface BenchmarkFilterCounts {
  total: number;
  easy: number;
  moderate: number;
  hard: number;
  review: number;
  fair: number;
  good: number;
}

export interface SemanticBankCounts {
  byDiscipline: Map<string, number>;
  byTopicCode: Map<string, number>;
  byAscpPath: Map<string, number>;
}

export type SemanticSearchHistoryEntry = SemanticSearchHistoryRecord;

export type SidebarMode = 'explore' | 'search';

export interface SidebarPanelData {
  ascpPathFacets: AscpPathFacet[];
  availableBloomLevels?: string[] | null;
  bloomCounts?: Record<string, number> | null;
  difficultyCount?: number;
  markCounts?: MarkCounts;
  benchmarkCounts?: BenchmarkFilterCounts | null;
  loadedCount?: number;
  facetsLoading: boolean;
}

export interface FilterSidebarProps {
  manifest: ManifestData;
  filters: FilterState;
  sidebarMode?: SidebarMode;
  onChangeSidebarMode?: (mode: SidebarMode) => void;
  exploreFilters?: FilterState;
  searchFilters?: FilterState;
  explorePanelData?: SidebarPanelData;
  searchPanelData?: SidebarPanelData;
  onUpdateExploreFilters?: (patch: Partial<FilterState>) => void;
  onUpdateSearchFilters?: (patch: Partial<FilterState>) => void;
  ascpPathFacets: AscpPathFacet[];
  availableBloomLevels?: string[] | null;
  bloomCounts?: Record<string, number> | null;
  difficultyCount?: number;
  markCounts?: MarkCounts;
  benchmarkCounts?: BenchmarkFilterCounts | null;
  loadedCount?: number;
  facetsLoading: boolean;
  onEnsureTopicFacets: (topicCodes: string[]) => void;
  activeSemanticShards: string[];
  unloadedSemanticShards?: string[];
  semanticPrompt: string;
  semanticLoading: boolean;
  semanticBankCounts?: SemanticBankCounts | null;
  semanticSearchHistory?: SemanticSearchHistoryEntry[];
  activeSemanticHistoryId?: string | null;
  searchVocabulary?: VocabularyIndex | null;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  onResetFilters: () => void;
  onOpenSemanticModal: () => void;
  onIncludeUnloadedSemanticShards?: () => void;
  onSubmitSemanticPrompt: (prompt: string) => void;
  onClearSemanticPrompt: () => void;
  onClearKeywordSearch?: () => void;
  onRestoreSemanticHistory?: (entryId: string) => void;
  onOpenSemanticLogModal?: () => void;
}

interface PathTreeNode {
  label: string;
  fullPath: string;
  count: number;
  children: PathTreeNode[];
}

function getTreeToggleButtonClass(
  checked: boolean,
  partial = false,
  sizeClass = 'h-3.5 w-3.5',
): string {
  const isPartial = partial && !checked;
  return cn(
    'inline-flex shrink-0 items-center justify-center rounded border transition-colors cursor-pointer',
    sizeClass,
    checked
      ? 'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] hover:bg-[var(--cream-surface-hover)] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]'
      : isPartial
        ? 'border-[#e5d3ba] bg-transparent text-[#363945] hover:bg-[var(--cream-surface-soft)] dark:border-[var(--cream-border)] dark:bg-transparent dark:text-[#EFE1CE]'
        : 'border-slate-300 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] dark:border-slate-600 dark:bg-transparent',
  );
}

function buildPathTree(
  facets: AscpPathFacet[],
  shard: ShardManifest,
  isSingleShardDisc: boolean,
): PathTreeNode[] {
  const roots: PathTreeNode[] = [];

  for (const facet of facets) {
    const rawSegs = facet.ascpPath
      .split(' > ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawSegs.length === 0) continue;

    let startIdx = 0;
    if (rawSegs[0]?.toLowerCase() === shard.disciplineName.toLowerCase()) {
      startIdx = 1;
    }
    if (!isSingleShardDisc && rawSegs.length > startIdx + 1) {
      startIdx += 1;
    }

    const displaySegs = rawSegs.slice(startIdx);
    if (displaySegs.length === 0) continue;

    let currentLevel = roots;
    for (let i = 0; i < displaySegs.length; i++) {
      const label = displaySegs[i];
      const fullPath = rawSegs.slice(0, startIdx + i + 1).join(' > ');
      let node = currentLevel.find((n) => n.fullPath === fullPath);
      if (!node) {
        node = { label, fullPath, count: 0, children: [] };
        currentLevel.push(node);
      }
      node.count += facet.count;
      currentLevel = node.children;
    }
  }

  return roots;
}

function toggleArrayItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

const GUIDELINE_GROUPS: ReadonlyArray<{ label: string; codes: readonly string[] }> = [
  { label: 'Generalist', codes: ['MLS', 'MLT'] },
  { label: 'Scientist', codes: ['BB', 'C', 'CG', 'H', 'M', 'MB'] },
  { label: 'Specialist', codes: ['SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB'] },
  { label: 'Qualification', codes: ['QLS'] },
];

const CERTIFICATION_TITLES: Record<string, string> = {
  MLS: 'Medical Laboratory Scientist (MLS)',
  MLT: 'Medical Laboratory Technician (MLT)',
  BB: 'Scientist in Blood Banking (BB)',
  C: 'Scientist in Chemistry (C)',
  CG: 'Scientist in Cytogenetics (CG)',
  H: 'Scientist in Hematology (H)',
  M: 'Scientist in Microbiology (M)',
  MB: 'Scientist in Molecular Biology (MB)',
  SBB: 'Specialist in Blood Banking (SBB)',
  SC: 'Specialist in Chemistry (SC)',
  SCYM: 'Specialist in Cytometry (SCYM)',
  SH: 'Specialist in Hematology (SH)',
  SM: 'Specialist in Microbiology (SM)',
  SMB: 'Specialist in Molecular Biology (SMB)',
  QLS: 'Qualification in Laboratory Safety (QLS)',
};

type SidebarSectionId =
  | 'topics'
  | 'guidelines'
  | 'bloom'
  | 'difficulty'
  | 'questionType'
  | 'marks'
  | 'benchmark'
  | 'keyword'
  | 'semantic'
  | 'searchLog';

interface CollapsibleFilterCardProps {
  title: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  disabled?: boolean;
  headerAction?: React.ReactNode;
  footer?: React.ReactNode;
  tourId?: string;
  children: React.ReactNode;
}

/**
 * Sidebar card whose body collapses down to its h2 header row.
 */
function CollapsibleFilterCard({
  title,
  collapsed,
  onToggle,
  disabled = false,
  headerAction,
  footer,
  tourId,
  children,
}: CollapsibleFilterCardProps): React.ReactElement {
  const isCollapsed = collapsed || disabled;

  const handleHeaderClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) return;
    onToggle();
  };

  return (
    <Card
      data-tour-id={tourId}
      className={cn('relative transition-opacity duration-300 ease-in-out', disabled && 'opacity-60')}
    >
      <div
        onClick={handleHeaderClick}
        className={cn(
          'group flex min-h-14 items-center justify-between gap-2 px-4 py-4 transition-colors',
          isCollapsed ? 'rounded-[11px]' : 'rounded-t-[11px]',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--cream-surface-soft)]',
        )}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={disabled ? undefined : onToggle}
          aria-expanded={!isCollapsed}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 text-left',
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-300 ease-in-out',
              isCollapsed && '-rotate-90',
              !disabled && 'group-hover:text-[var(--text-primary)]',
            )}
          />
          <h2
            className={cn(
              'truncate text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]',
              !disabled && 'group-hover:text-[var(--text-primary)]',
            )}
          >
            {title}
          </h2>
        </button>
        {headerAction}
      </div>
      <div
        inert={isCollapsed}
        className={cn(
          'grid transition-all duration-300 ease-in-out',
          isCollapsed
            ? 'grid-rows-[0fr] opacity-0 pointer-events-none invisible'
            : 'grid-rows-[1fr] opacity-100 visible',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 pb-4">{children}</div>
        </div>
      </div>
      {footer && <div className="px-4 pb-4">{footer}</div>}
    </Card>
  );
}

export interface TopicsFilterSummaryCardProps {
  totalQuestions: number;
  loadedCount: number;
  selectedCount: number;
  onCollapse?: () => void;
  className?: string;
}

/**
 * Sticky summary card rendered above the scrollable filter cards.
 */
export function TopicsFilterSummaryCard({
  totalQuestions,
  loadedCount,
  selectedCount,
  onCollapse,
  className,
}: TopicsFilterSummaryCardProps): React.ReactElement {
  const selectedPct =
    loadedCount > 0 ? Math.round((selectedCount / loadedCount) * 100) : 0;

  return (
    <Card
      data-tour-id="database-summary-card"
      onClick={onCollapse}
      role={onCollapse ? 'button' : undefined}
      tabIndex={onCollapse ? 0 : undefined}
      onKeyDown={
        onCollapse
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onCollapse();
              }
            }
          : undefined
      }
      aria-label={onCollapse ? 'Collapse filters sidebar' : undefined}
      title={onCollapse ? 'Collapse filters' : undefined}
      className={cn(
        'relative shrink-0 p-4 flex items-center justify-center',
        onCollapse
          ? 'group gap-2.5 cursor-pointer transition-colors hover:bg-[var(--cream-surface-soft)]'
          : 'gap-4',
        className,
      )}
    >
      {onCollapse && (
        <span
          aria-hidden="true"
          className="absolute left-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
        >
          <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
        </span>
      )}
      <div
        className="shrink-0 flex items-center gap-2 text-[var(--text-secondary)]"
        title="Total questions in bank"
      >
        <Database className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        <span className="text-xs font-medium tabular-nums">
          {totalQuestions.toLocaleString()}
        </span>
      </div>
      <div className="w-px self-stretch shrink-0 bg-[var(--border-color)]" aria-hidden="true" />
      <div className="shrink-0">
        <div
          className="grid grid-cols-[auto_auto_auto_auto] items-baseline gap-x-1.5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums"
          title="Loaded questions and selected questions"
        >
          <span>Loaded</span>
          <span className="text-right">
            {loadedCount.toLocaleString()}
          </span>

          <span className="col-start-1">Selected</span>
          <span className="text-right font-semibold text-[var(--text-primary)]">
            {selectedCount.toLocaleString()}
          </span>
          <span aria-hidden="true">|</span>
          <span className="whitespace-nowrap font-semibold text-[var(--text-primary)]">
            {selectedPct}%
          </span>
        </div>
      </div>
    </Card>
  );
}

interface SidebarPanelUiState {
  expandedDiscs: Record<string, boolean>;
  expandedTopics: Record<string, boolean>;
  expandedPaths: Record<string, boolean>;
  collapsedSections: Record<SidebarSectionId, boolean>;
}

const DEFAULT_PANEL_UI_STATE: SidebarPanelUiState = {
  expandedDiscs: {},
  expandedTopics: {},
  expandedPaths: {},
  collapsedSections: {
    topics: false,
    guidelines: false,
    bloom: false,
    difficulty: false,
    questionType: false,
    marks: false,
    benchmark: false,
    keyword: false,
    semantic: false,
    searchLog: false,
  },
};

const EXPLORE_AUTO_COLLAPSE_SECTIONS: SidebarSectionId[] = [
  'bloom',
  'difficulty',
  'questionType',
  'marks',
];

const SEARCH_AUTO_COLLAPSE_SECTIONS: SidebarSectionId[] = [
  'topics',
  ...EXPLORE_AUTO_COLLAPSE_SECTIONS,
];

function buildExploreCollapsedSections(
  collapsed: boolean,
): Record<SidebarSectionId, boolean> {
  return {
    ...DEFAULT_PANEL_UI_STATE.collapsedSections,
    topics: false,
    guidelines: false,
    bloom: collapsed,
    difficulty: collapsed,
    questionType: collapsed,
    marks: collapsed,
  };
}

function buildSearchCollapsedSections(
  collapsed: boolean,
  hasActiveKeyword = false,
  hasActiveSemantic = false,
): Record<SidebarSectionId, boolean> {
  const keywordCollapsed = hasActiveSemantic && !hasActiveKeyword;
  return {
    ...DEFAULT_PANEL_UI_STATE.collapsedSections,
    keyword: keywordCollapsed,
    semantic: !keywordCollapsed,
    topics: collapsed,
    guidelines: false,
    bloom: collapsed,
    difficulty: collapsed,
    questionType: collapsed,
    marks: collapsed,
  };
}

interface FilterSidebarPanelProps extends FilterSidebarProps {
  mode: SidebarMode;
  uiState: SidebarPanelUiState;
  onUpdateUiState: (updater: (prev: SidebarPanelUiState) => SidebarPanelUiState) => void;
}

function FilterSidebarPanel({
  mode,
  uiState,
  onUpdateUiState,
  manifest,
  filters,
  ascpPathFacets,
  availableBloomLevels,
  bloomCounts,
  difficultyCount = 0,
  markCounts,
  benchmarkCounts,
  loadedCount = 0,
  facetsLoading,
  onEnsureTopicFacets,
  activeSemanticShards,
  unloadedSemanticShards = [],
  semanticPrompt,
  semanticLoading,
  semanticBankCounts = null,
  semanticSearchHistory = [],
  activeSemanticHistoryId = null,
  searchVocabulary = null,
  onUpdateFilters,
  onOpenSemanticModal,
  onIncludeUnloadedSemanticShards,
  onSubmitSemanticPrompt,
  onClearSemanticPrompt,
  onClearKeywordSearch,
  onRestoreSemanticHistory,
  onOpenSemanticLogModal,
}: FilterSidebarPanelProps): React.ReactElement {
  const [keywordDraft, setKeywordDraft] = useState(filters.keyword);
  const lastDispatchedKeywordRef = useRef(filters.keyword);
  const [semanticDraft, setSemanticDraft] = useState(semanticPrompt);
  const certButtonsContainerRef = useRef<HTMLDivElement | null>(null);
  const { expandedDiscs, expandedTopics, expandedPaths, collapsedSections } = uiState;
  const setExpandedDiscs = (
    updater:
      | Record<string, boolean>
      | ((prev: Record<string, boolean>) => Record<string, boolean>),
  ) => {
    onUpdateUiState((prev) => ({
      ...prev,
      expandedDiscs:
        typeof updater === 'function' ? updater(prev.expandedDiscs) : updater,
    }));
  };
  const setExpandedTopics = (
    updater:
      | Record<string, boolean>
      | ((prev: Record<string, boolean>) => Record<string, boolean>),
  ) => {
    onUpdateUiState((prev) => ({
      ...prev,
      expandedTopics:
        typeof updater === 'function' ? updater(prev.expandedTopics) : updater,
    }));
  };
  const setExpandedPaths = (
    updater:
      | Record<string, boolean>
      | ((prev: Record<string, boolean>) => Record<string, boolean>),
  ) => {
    onUpdateUiState((prev) => ({
      ...prev,
      expandedPaths:
        typeof updater === 'function' ? updater(prev.expandedPaths) : updater,
    }));
  };
  const [pendingExpandAllTopics, setPendingExpandAllTopics] = useState<Record<string, boolean>>({});
  const hasActiveSearch =
    filters.keyword.trim().length > 0 || semanticPrompt.trim().length > 0;
  const hasExplicitBankFilter =
    filters.disciplines.length > 0 ||
    filters.topicCodes.length > 0 ||
    filters.ascpPaths.length > 0;
  const bankFiltersDisabled = mode === 'search' && !hasActiveSearch;
  const facetFiltersDisabled =
    bankFiltersDisabled || (mode === 'explore' && !hasExplicitBankFilter);

  const toggleSection = (id: SidebarSectionId) => {
    if (bankFiltersDisabled && id === 'topics') return;
    if (facetFiltersDisabled && EXPLORE_AUTO_COLLAPSE_SECTIONS.includes(id)) return;
    onUpdateUiState((prev) => {
      if (id === 'keyword' || id === 'semantic') {
        const nextCollapsed = !prev.collapsedSections[id];
        const otherId: SidebarSectionId = id === 'keyword' ? 'semantic' : 'keyword';
        return {
          ...prev,
          collapsedSections: {
            ...prev.collapsedSections,
            [id]: nextCollapsed,
            [otherId]: !nextCollapsed,
          },
        };
      }
      return {
        ...prev,
        collapsedSections: {
          ...prev.collapsedSections,
          [id]: !prev.collapsedSections[id],
        },
      };
    });
  };

  useEffect(() => {
    setSemanticDraft(semanticPrompt);
  }, [semanticPrompt]);

  useEffect(() => {
    if (filters.keyword !== lastDispatchedKeywordRef.current) {
      lastDispatchedKeywordRef.current = filters.keyword;
      setKeywordDraft(filters.keyword);
    }
  }, [filters.keyword]);

  useLayoutEffect(() => {
    let cancelled = false;
    const measure = () => {
      const container = certButtonsContainerRef.current;
      if (!container) return;
      const buttons = container.querySelectorAll<HTMLButtonElement>('button[data-cert-button="true"]');
      if (buttons.length === 0) return;

      container.style.setProperty('--cert-btn-width', '0px');
      const maxWidth = Math.ceil(
        Math.max(0, ...Array.from(buttons, (btn) => btn.getBoundingClientRect().width)),
      );
      if (maxWidth > 0) {
        container.style.setProperty('--cert-btn-width', `${maxWidth}px`);
      } else {
        container.style.removeProperty('--cert-btn-width');
      }
    };

    measure();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [manifest.guidelines, collapsedSections.guidelines]);

  const activeCertification = filters.guidelines[0] ?? null;
  const certDot = (
    <span
      aria-hidden="true"
      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#d7be9b] dark:bg-[#EFE1CE]"
    />
  );

  const applyKeywordFilter = (keyword: string) => {
    lastDispatchedKeywordRef.current = keyword;
    if (keyword.trim().length === 0) {
      if (onClearKeywordSearch) {
        onClearKeywordSearch();
      } else {
        onUpdateFilters({
          ...DEFAULT_FILTERS,
          guidelines: filters.guidelines,
        });
      }
      return;
    }
    onUpdateFilters({
      keyword,
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      bloomLevels: [],
      page: 1,
    });
  };

  const disciplineGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        name: string;
        count: number;
        mlsWeight?: string;
        shards: ShardManifest[];
      }
    >();

    for (const shard of manifest.shards) {
      const existing = map.get(shard.disciplineCode);
      if (existing) {
        existing.count += shard.questionCount;
        existing.shards.push(shard);
      } else {
        const mls = manifest.disciplines[shard.disciplineCode]?.blueprintWeights?.MLS?.rawValue;
        map.set(shard.disciplineCode, {
          code: shard.disciplineCode,
          name: shard.disciplineName,
          count: shard.questionCount,
          mlsWeight: mls,
          shards: [shard],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const nameCmp = formatDisciplineName(a.name).localeCompare(
        formatDisciplineName(b.name),
        undefined,
        { sensitivity: 'base' },
      );
      return nameCmp !== 0 ? nameCmp : a.code.localeCompare(b.code);
    });
  }, [manifest]);

  const availableQuestionTypes = useMemo(() => {
    const set = new Set<string>();
    for (const s of manifest.shards) {
      for (const qt of Object.keys(s.questionTypeHistogram)) {
        set.add(qt);
      }
    }
    return Array.from(set).sort();
  }, [manifest]);

  const treeByTopicCode = useMemo(() => {
    const facetsByTopic = new Map<string, AscpPathFacet[]>();
    for (const f of ascpPathFacets) {
      const list = facetsByTopic.get(f.topicCode);
      if (list) {
        list.push(f);
      } else {
        facetsByTopic.set(f.topicCode, [f]);
      }
    }

    const result = new Map<string, PathTreeNode[]>();
    for (const disc of disciplineGroups) {
      const isSingleShardDisc = disc.shards.length === 1;
      for (const shard of disc.shards) {
        const facets = facetsByTopic.get(shard.topicCode) ?? [];
        if (facets.length > 0) {
          result.set(shard.topicCode, buildPathTree(facets, shard, isSingleShardDisc));
        }
      }
    }
    return result;
  }, [ascpPathFacets, disciplineGroups]);

  const activeSemanticBankCounts = mode === 'search' ? semanticBankCounts : null;

  const isNodeFullySelectedForSearch = (
    node: PathTreeNode,
    parentChecked: boolean,
  ): boolean => {
    if (parentChecked || filters.ascpPaths.includes(node.fullPath)) return true;
    if (!activeSemanticBankCounts) {
      return isNodeFullySelected(node, parentChecked);
    }
    const matchingChildren = node.children.filter(
      (c) => (activeSemanticBankCounts.byAscpPath.get(c.fullPath) ?? 0) > 0,
    );
    return (
      matchingChildren.length > 0 &&
      matchingChildren.every((child) => isNodeFullySelectedForSearch(child, false))
    );
  };

  const finalizeBankSelection = (
    nextDisciplines: string[],
    nextTopicCodes: string[],
    nextAscpPaths: string[],
  ) => {
    const cleanDiscs = nextDisciplines.filter((d) => d !== EMPTY_BANK_SELECTION);
    const cleanTopics = nextTopicCodes.filter((t) => t !== EMPTY_BANK_SELECTION);
    const cleanPaths = nextAscpPaths.filter((p) => p !== EMPTY_BANK_SELECTION);
    const clearGuidelinesPatch =
      mode === 'explore' && filters.guidelines.length > 0
        ? { guidelines: DEFAULT_FILTERS.guidelines }
        : {};
    if (
      activeSemanticBankCounts &&
      cleanDiscs.length === 0 &&
      cleanTopics.length === 0 &&
      cleanPaths.length === 0
    ) {
      onUpdateFilters({
        ...clearGuidelinesPatch,
        disciplines: [],
        topicCodes: [EMPTY_BANK_SELECTION],
        ascpPaths: [],
        subtopics: [],
        leafTopics: [],
        page: 1,
      });
      return;
    }
    onUpdateFilters({
      ...clearGuidelinesPatch,
      disciplines: cleanDiscs,
      topicCodes: cleanTopics,
      ascpPaths: cleanPaths,
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  };

  const handleClearCertification = () => {
    if (mode === 'search') {
      setKeywordDraft('');
      lastDispatchedKeywordRef.current = '';
      setSemanticDraft('');
      if (semanticPrompt.trim().length > 0) {
        onClearSemanticPrompt();
      }
      if (filters.keyword.trim().length > 0 && onClearKeywordSearch) {
        onClearKeywordSearch();
      }
      onUpdateFilters({
        ...DEFAULT_FILTERS,
      });
      return;
    }
    onUpdateFilters({
      guidelines: DEFAULT_FILTERS.guidelines,
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  };

  const handleSelectCertification = (code: string) => {
    if (filters.guidelines.includes(code)) {
      handleClearCertification();
      return;
    }
    onUpdateUiState((prev) => ({
      ...prev,
      collapsedSections: {
        ...prev.collapsedSections,
        guidelines: true,
      },
    }));
    if (mode === 'search') {
      onUpdateFilters({
        guidelines: [code],
        disciplines: [],
        topicCodes: [],
        ascpPaths: [],
        subtopics: [],
        leafTopics: [],
        page: 1,
      });
      return;
    }
    const matchingTopicCodes = Array.from(
      new Set(
        manifest.shards
          .filter((s) => (s.guidelineHistogram?.[code] ?? 0) > 0)
          .map((s) => s.topicCode),
      ),
    );
    onUpdateFilters({
      guidelines: [code],
      disciplines: [],
      topicCodes: matchingTopicCodes,
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  };

  const handleToggleDiscipline = (
    disc: (typeof disciplineGroups)[number],
    isCurrentlyChecked: boolean,
  ) => {
    const discTopicCodes = new Set(disc.shards.map((s) => s.topicCode));
    const isDiscPath = (p: string) => p === disc.name || p.startsWith(`${disc.name} > `);

    if (activeSemanticBankCounts && !hasExplicitBankFilter) {
      const nextDisciplines = disciplineGroups
        .filter(
          (d) =>
            d.code !== disc.code &&
            (activeSemanticBankCounts.byDiscipline.get(d.code) ?? 0) > 0,
        )
        .map((d) => d.code);
      finalizeBankSelection(nextDisciplines, [], []);
      return;
    }

    if (isCurrentlyChecked) {
      finalizeBankSelection(
        filters.disciplines.filter((c) => c !== disc.code),
        filters.topicCodes.filter((t) => !discTopicCodes.has(t)),
        filters.ascpPaths.filter((p) => !isDiscPath(p)),
      );
    } else {
      onEnsureTopicFacets(disc.shards.map((s) => s.topicCode));
      finalizeBankSelection(
        Array.from(new Set([...filters.disciplines, disc.code])),
        filters.topicCodes.filter((t) => !discTopicCodes.has(t)),
        filters.ascpPaths.filter((p) => !isDiscPath(p)),
      );
    }
  };

  const handleToggleShard = (
    disc: (typeof disciplineGroups)[number],
    shard: ShardManifest,
    isCurrentlyChecked: boolean,
  ) => {
    const discChecked = filters.disciplines.includes(disc.code);
    const shardPrefix = `${shard.disciplineName} > ${shard.topicName}`;
    const isShardPath = (p: string) => p === shardPrefix || p.startsWith(`${shardPrefix} > `);

    if (activeSemanticBankCounts && !hasExplicitBankFilter) {
      const nextDisciplines = disciplineGroups
        .filter(
          (d) =>
            d.code !== disc.code &&
            (activeSemanticBankCounts.byDiscipline.get(d.code) ?? 0) > 0,
        )
        .map((d) => d.code);
      const nextTopicCodes = disc.shards
        .filter(
          (s) =>
            s.topicCode !== shard.topicCode &&
            (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) > 0,
        )
        .map((s) => s.topicCode);
      finalizeBankSelection(nextDisciplines, nextTopicCodes, []);
      return;
    }

    if (isCurrentlyChecked) {
      let nextDisciplines = filters.disciplines;
      let nextTopicCodes = filters.topicCodes;
      if (discChecked) {
        nextDisciplines = filters.disciplines.filter((c) => c !== disc.code);
        const siblingTopics = disc.shards
          .filter(
            (s) =>
              s.topicCode !== shard.topicCode &&
              (!activeSemanticBankCounts ||
                (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) > 0),
          )
          .map((s) => s.topicCode);
        nextTopicCodes = Array.from(new Set([...filters.topicCodes, ...siblingTopics]));
      } else {
        nextTopicCodes = filters.topicCodes.filter((t) => t !== shard.topicCode);
      }
      finalizeBankSelection(
        nextDisciplines,
        nextTopicCodes,
        filters.ascpPaths.filter((p) => !isShardPath(p)),
      );
    } else {
      onEnsureTopicFacets([shard.topicCode]);
      finalizeBankSelection(
        filters.disciplines,
        Array.from(new Set([...filters.topicCodes, shard.topicCode])),
        filters.ascpPaths.filter((p) => !isShardPath(p)),
      );
    }
  };

  const handleTogglePathNode = (
    targetNode: PathTreeNode,
    disc: (typeof disciplineGroups)[number],
    shard: ShardManifest,
    rootNodes: PathTreeNode[],
    isEffectivelyChecked: boolean,
  ) => {
    if (activeSemanticBankCounts && !hasExplicitBankFilter) {
      const nextDisciplines = disciplineGroups
        .filter(
          (d) =>
            d.code !== disc.code &&
            (activeSemanticBankCounts.byDiscipline.get(d.code) ?? 0) > 0,
        )
        .map((d) => d.code);
      const nextTopicCodes =
        disc.shards.length > 1
          ? disc.shards
              .filter(
                (s) =>
                  s.topicCode !== shard.topicCode &&
                  (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) > 0,
              )
              .map((s) => s.topicCode)
          : [];
      let nextAscpPaths = rootNodes
        .filter((n) => (activeSemanticBankCounts.byAscpPath.get(n.fullPath) ?? 0) > 0)
        .map((n) => n.fullPath);

      let currentNodes = rootNodes;
      while (currentNodes.length > 0) {
        const branch = currentNodes.find(
          (n) =>
            n.fullPath === targetNode.fullPath ||
            targetNode.fullPath.startsWith(`${n.fullPath} > `),
        );
        if (!branch) break;
        if (branch.fullPath === targetNode.fullPath) {
          nextAscpPaths = nextAscpPaths.filter(
            (p) =>
              p !== targetNode.fullPath && !p.startsWith(`${targetNode.fullPath} > `),
          );
          break;
        }
        if (nextAscpPaths.includes(branch.fullPath)) {
          nextAscpPaths = nextAscpPaths.filter((p) => p !== branch.fullPath);
          nextAscpPaths.push(
            ...branch.children
              .filter((c) => (activeSemanticBankCounts.byAscpPath.get(c.fullPath) ?? 0) > 0)
              .map((c) => c.fullPath),
          );
        }
        currentNodes = branch.children;
      }

      finalizeBankSelection(nextDisciplines, nextTopicCodes, Array.from(new Set(nextAscpPaths)));
      return;
    }

    if (!isEffectivelyChecked) {
      const nextPaths = filters.ascpPaths.filter(
        (p) => !p.startsWith(`${targetNode.fullPath} > `),
      );
      nextPaths.push(targetNode.fullPath);
      finalizeBankSelection(
        filters.disciplines,
        filters.topicCodes,
        Array.from(new Set(nextPaths)),
      );
      return;
    }

    const discChecked = filters.disciplines.includes(disc.code);
    const topicChecked = filters.topicCodes.includes(shard.topicCode);
    let nextDisciplines = [...filters.disciplines];
    let nextTopicCodes = [...filters.topicCodes];
    let nextAscpPaths = [...filters.ascpPaths];

    if (discChecked) {
      nextDisciplines = nextDisciplines.filter((c) => c !== disc.code);
      if (disc.shards.length > 1) {
        const siblingTopics = disc.shards
          .filter(
            (s) =>
              s.topicCode !== shard.topicCode &&
              (!activeSemanticBankCounts ||
                (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) > 0),
          )
          .map((s) => s.topicCode);
        nextTopicCodes = Array.from(new Set([...nextTopicCodes, ...siblingTopics]));
      }
      const matchingRoots = rootNodes
        .filter(
          (n) =>
            !activeSemanticBankCounts ||
            (activeSemanticBankCounts.byAscpPath.get(n.fullPath) ?? 0) > 0,
        )
        .map((n) => n.fullPath);
      nextAscpPaths = Array.from(new Set([...nextAscpPaths, ...matchingRoots]));
    } else if (topicChecked) {
      nextTopicCodes = nextTopicCodes.filter((t) => t !== shard.topicCode);
      const matchingRoots = rootNodes
        .filter(
          (n) =>
            !activeSemanticBankCounts ||
            (activeSemanticBankCounts.byAscpPath.get(n.fullPath) ?? 0) > 0,
        )
        .map((n) => n.fullPath);
      nextAscpPaths = Array.from(new Set([...nextAscpPaths, ...matchingRoots]));
    }

    let currentNodes = rootNodes;
    while (currentNodes.length > 0) {
      const branch = currentNodes.find(
        (n) =>
          n.fullPath === targetNode.fullPath ||
          targetNode.fullPath.startsWith(`${n.fullPath} > `),
      );
      if (!branch) break;
      if (branch.fullPath === targetNode.fullPath) {
        nextAscpPaths = nextAscpPaths.filter(
          (p) =>
            p !== targetNode.fullPath && !p.startsWith(`${targetNode.fullPath} > `),
        );
        break;
      }
      if (nextAscpPaths.includes(branch.fullPath)) {
        nextAscpPaths = nextAscpPaths.filter((p) => p !== branch.fullPath);
        nextAscpPaths.push(
          ...branch.children
            .filter(
              (c) =>
                !activeSemanticBankCounts ||
                (activeSemanticBankCounts.byAscpPath.get(c.fullPath) ?? 0) > 0,
            )
            .map((c) => c.fullPath),
        );
      }
      currentNodes = branch.children;
    }

    finalizeBankSelection(
      nextDisciplines,
      nextTopicCodes,
      Array.from(new Set(nextAscpPaths)),
    );
  };

  const isNodeFullySelected = (node: PathTreeNode, parentChecked: boolean): boolean => {
    if (parentChecked || filters.ascpPaths.includes(node.fullPath)) return true;
    return (
      node.children.length > 0 &&
      node.children.every((child) => isNodeFullySelected(child, false))
    );
  };

  const collectExpandablePaths = (nodes: PathTreeNode[]): string[] => {
    const paths: string[] = [];
    for (const node of nodes) {
      if (node.children.length > 0) {
        paths.push(node.fullPath, ...collectExpandablePaths(node.children));
      }
    }
    return paths;
  };

  useEffect(() => {
    const pendingCodes = Object.keys(pendingExpandAllTopics).filter(
      (code) => pendingExpandAllTopics[code],
    );
    if (pendingCodes.length === 0) return;
    const loadedCodes = pendingCodes.filter((code) => (treeByTopicCode.get(code)?.length ?? 0) > 0);
    if (loadedCodes.length === 0) return;

    setExpandedPaths((prev) => {
      const next = { ...prev };
      for (const code of loadedCodes) {
        for (const p of collectExpandablePaths(treeByTopicCode.get(code) ?? [])) {
          next[p] = true;
        }
      }
      return next;
    });
    setPendingExpandAllTopics((prev) => {
      const next = { ...prev };
      for (const code of loadedCodes) {
        delete next[code];
      }
      return next;
    });
  }, [treeByTopicCode, pendingExpandAllTopics]);

  const handleDoubleClickDiscipline = (
    disc: (typeof disciplineGroups)[number],
    currentlyExpanded: boolean,
  ) => {
    const nextExpanded = !currentlyExpanded;
    const codes = disc.shards.map((s) => s.topicCode);
    setExpandedDiscs((prev) => ({ ...prev, [disc.code]: nextExpanded }));
    setExpandedTopics((prev) => {
      const next = { ...prev };
      for (const c of codes) next[c] = nextExpanded;
      return next;
    });
    setExpandedPaths((prev) => {
      const next = { ...prev };
      for (const c of codes) {
        for (const p of collectExpandablePaths(treeByTopicCode.get(c) ?? [])) {
          next[p] = nextExpanded;
        }
      }
      return next;
    });
    if (nextExpanded) {
      const unloaded = codes.filter((c) => (treeByTopicCode.get(c)?.length ?? 0) === 0);
      if (unloaded.length > 0) {
        setPendingExpandAllTopics((prev) => {
          const next = { ...prev };
          for (const c of unloaded) next[c] = true;
          return next;
        });
      }
      onEnsureTopicFacets(codes);
    } else {
      setPendingExpandAllTopics((prev) => {
        const next = { ...prev };
        for (const c of codes) delete next[c];
        return next;
      });
    }
  };

  const handleDoubleClickShard = (shard: ShardManifest, currentlyExpanded: boolean) => {
    const nextExpanded = !currentlyExpanded;
    const nodes = treeByTopicCode.get(shard.topicCode) ?? [];
    setExpandedTopics((prev) => ({ ...prev, [shard.topicCode]: nextExpanded }));
    setExpandedPaths((prev) => {
      const next = { ...prev };
      for (const p of collectExpandablePaths(nodes)) {
        next[p] = nextExpanded;
      }
      return next;
    });
    if (nextExpanded) {
      if (nodes.length === 0) {
        setPendingExpandAllTopics((prev) => ({ ...prev, [shard.topicCode]: true }));
      }
      onEnsureTopicFacets([shard.topicCode]);
    } else {
      setPendingExpandAllTopics((prev) => {
        const next = { ...prev };
        delete next[shard.topicCode];
        return next;
      });
    }
  };

  const handleDoubleClickPathNode = (node: PathTreeNode, currentlyExpanded: boolean) => {
    const nextExpanded = !currentlyExpanded;
    setExpandedPaths((prev) => {
      const next = { ...prev, [node.fullPath]: nextExpanded };
      for (const p of collectExpandablePaths(node.children)) {
        next[p] = nextExpanded;
      }
      return next;
    });
  };

  const renderPathNodes = (
    nodes: PathTreeNode[],
    disc: (typeof disciplineGroups)[number],
    shard: ShardManifest,
    rootNodes: PathTreeNode[],
    parentChecked: boolean,
    depth = 0,
  ): React.ReactNode => {
    if (nodes.length === 0) return null;
    return (
      <div className={cn('space-y-1', depth > 0 && 'pl-4 border-l border-[var(--border-color)] ml-1.5')}>
        {nodes.map((node) => {
          const hasChildren = node.children.length > 0;
          const semNodeCount = activeSemanticBankCounts?.byAscpPath.get(node.fullPath) ?? 0;
          const filterNodeChecked = activeSemanticBankCounts
            ? (!hasExplicitBankFilter ? semNodeCount > 0 : isNodeFullySelectedForSearch(node, parentChecked))
            : isNodeFullySelected(node, parentChecked);
          const hasCheckedDescendant = filters.ascpPaths.some(
            (p) =>
              p.startsWith(`${node.fullPath} > `) &&
              (!activeSemanticBankCounts ||
                (activeSemanticBankCounts.byAscpPath.get(p) ?? 0) > 0),
          );
          const isChecked = activeSemanticBankCounts
            ? semNodeCount > 0 && filterNodeChecked
            : filterNodeChecked;
          const isPartial = activeSemanticBankCounts
            ? semNodeCount > 0 && !isChecked && hasCheckedDescendant
            : !isChecked && hasCheckedDescendant;
          const isExpanded = expandedPaths[node.fullPath] ?? false;
          const toggleNodeExpand = () =>
            setExpandedPaths((prev) => ({
              ...prev,
              [node.fullPath]: !isExpanded,
            }));

          return (
            <div key={node.fullPath} className="space-y-1">
              <div className="flex items-center justify-between gap-1.5 text-xs text-[var(--text-primary)]">
                {hasChildren ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <TreeCheckbox
                      checked={isChecked}
                      partial={isPartial}
                      onChange={() =>
                        handleTogglePathNode(node, disc, shard, rootNodes, filterNodeChecked)
                      }
                      ariaLabel={`Select ${node.label}`}
                    />
                    <button
                      type="button"
                      onClick={toggleNodeExpand}
                      onDoubleClick={() => handleDoubleClickPathNode(node, isExpanded)}
                      className={cn(
                        'min-w-0 flex-1 truncate text-left cursor-pointer',
                        depth === 0 ? 'font-medium text-[var(--text-primary)]' : 'text-[11px] text-[var(--text-secondary)]',
                      )}
                    >
                      {node.label}
                    </button>
                  </div>
                ) : (
                  <label className="flex min-w-0 flex-1 items-center gap-2 cursor-pointer">
                    <TreeCheckbox
                      checked={isChecked}
                      partial={isPartial}
                      onChange={() =>
                        handleTogglePathNode(node, disc, shard, rootNodes, filterNodeChecked)
                      }
                    />
                    <span className={cn('truncate', depth === 0 ? 'font-medium text-[var(--text-primary)]' : 'text-[11px] text-[var(--text-secondary)]')}>
                      {node.label}
                    </span>
                  </label>
                )}
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {(activeSemanticBankCounts ? semNodeCount : node.count).toLocaleString()}
                  </span>
                  {hasChildren ? (
                    <button
                      type="button"
                      aria-label={`Toggle ${node.label}`}
                      onClick={toggleNodeExpand}
                      onDoubleClick={() => handleDoubleClickPathNode(node, isExpanded)}
                      className={getTreeToggleButtonClass(isChecked, isPartial)}
                    >
                      {isExpanded ? (
                        <Minus className="h-3 w-3" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                    </button>
                  ) : (
                    <span className="w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </div>
              </div>
              {hasChildren &&
                isExpanded &&
                renderPathNodes(node.children, disc, shard, rootNodes, filterNodeChecked, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  const clearKeywordSearch = () => {
    setKeywordDraft('');
    applyKeywordFilter(DEFAULT_FILTERS.keyword);
  };

  const keywordSearchCard = (
    <CollapsibleFilterCard
      title={
        <span className="inline-flex items-center gap-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          {activeCertification ? (
            <>
              <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
              {certDot}{' '}
              <span>Keyword Search</span>
            </>
          ) : (
            'Keyword Search'
          )}
        </span>
      }
      collapsed={collapsedSections.keyword}
      onToggle={() => toggleSection('keyword')}
    >
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = keywordDraft.trim();
          if (trimmed) {
            applyKeywordFilter(keywordDraft);
          }
        }}
      >
        <AutocompleteSearchInput
          id="keyword-search"
          ariaLabel="Keyword Search"
          value={keywordDraft}
          onChange={(nextValue) => {
            setKeywordDraft(nextValue);
            if (nextValue.trim().length === 0 && filters.keyword.trim().length > 0) {
              applyKeywordFilter('');
            }
          }}
          vocabulary={searchVocabulary}
          placeholder="Search stem, objective, option, ID..."
          leftIcon={
            <Search className="pointer-events-none absolute left-2.5 top-2.5 z-10 h-4 w-4 text-slate-400" />
          }
          className="pl-8 bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)]"
        />
        <div className="flex items-center gap-1.5">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!keywordDraft.trim()}
            className="flex-1 h-7 text-xs"
          >
            Search/Enter
          </Button>
          {(filters.keyword || keywordDraft) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearKeywordSearch}
              className="h-7 px-2 text-xs"
            >
              Clear
            </Button>
          )}
        </div>
      </form>
    </CollapsibleFilterCard>
  );

  const semanticSearchCard = (
    <CollapsibleFilterCard
      title={
        <span className="inline-flex items-center gap-1.5">
          <Sparkles
            className={cn(
              'h-3.5 w-3.5 shrink-0',
              activeSemanticShards.length > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-indigo-600 dark:text-indigo-400',
            )}
          />
          {activeCertification ? (
            <>
              <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
              {certDot}{' '}
              <span>Semantic Search</span>
            </>
          ) : (
            'Semantic Search'
          )}
        </span>
      }
      collapsed={collapsedSections.semantic}
      onToggle={() => toggleSection('semantic')}
      headerAction={
        activeSemanticShards.length > 0 ? (
          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 text-[10px] shrink-0">
            {activeSemanticShards.length} Pack{activeSemanticShards.length === 1 ? '' : 's'}
          </Badge>
        ) : (
          <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
        )
      }
    >
      <div
        className={cn(
          'rounded-lg border p-3',
          activeSemanticShards.length > 0
            ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/30'
            : 'border-indigo-200/80 bg-indigo-50/70 dark:border-indigo-800/70 dark:bg-indigo-950/30',
        )}
      >
        {activeSemanticShards.length === 0 ? (
          <>
            <p className="text-[11px] leading-relaxed text-indigo-900/80 dark:text-indigo-200/80">
              Requires explicit consent to download the AI embedding model (~33 MB) and
              chosen topic pack(s).
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenSemanticModal}
              className="mt-2 w-full border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50"
            >
              Select Topic Packs &amp; Unlock
            </Button>
          </>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (semanticDraft.trim()) {
                onSubmitSemanticPrompt(semanticDraft.trim());
              }
            }}
          >
            {unloadedSemanticShards.length > 0 && (
              <div className="rounded border border-amber-200 bg-amber-50/80 px-2 py-1.5 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>
                  {unloadedSemanticShards.length} selected topic{unloadedSemanticShards.length === 1 ? '' : 's'} not downloaded yet.
                </span>
                {onIncludeUnloadedSemanticShards && (
                  <button
                    type="button"
                    onClick={onIncludeUnloadedSemanticShards}
                    className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
                  >
                    Download
                  </button>
                )}
              </div>
            )}
            <AutocompleteSearchInput
              ariaLabel="Semantic prompt query"
              value={semanticDraft}
              onChange={setSemanticDraft}
              vocabulary={searchVocabulary}
              placeholder="Ask a clinical concept or rule..."
              className="h-8 text-xs bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)]"
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!semanticDraft.trim() || semanticLoading}
                className="flex-1 h-7 text-xs"
              >
                {semanticLoading ? 'Searching...' : 'Search/Enter'}
              </Button>
              {semanticPrompt && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSemanticDraft('');
                    onClearSemanticPrompt();
                  }}
                  className="h-7 px-2 text-xs"
                >
                  Clear
                </Button>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenSemanticModal}
              className="w-full h-7 text-[11px] text-emerald-800 hover:bg-emerald-100/60"
            >
              Manage / Add Topic Packs
            </Button>
          </form>
        )}
      </div>
    </CollapsibleFilterCard>
  );

  const hasQuestionBankReset =
    filters.disciplines.length > 0 ||
    filters.topicCodes.length > 0 ||
    filters.ascpPaths.length > 0 ||
    filters.subtopics.length > 0 ||
    filters.leafTopics.length > 0 ||
    Object.values(expandedDiscs).some(Boolean) ||
    Object.values(expandedTopics).some(Boolean) ||
    Object.values(expandedPaths).some(Boolean);

  const hasBloomReset =
    availableBloomLevels != null
      ? filters.bloomLevels.length > 0 &&
        (filters.bloomLevels.length !== availableBloomLevels.length ||
          availableBloomLevels.some((code) => !filters.bloomLevels.includes(code)))
      : filters.bloomLevels.length > 0;

  const hasDifficultyReset =
    filters.difficultyMin !== DEFAULT_FILTERS.difficultyMin ||
    filters.difficultyMax !== DEFAULT_FILTERS.difficultyMax;

  const hasMarksReset = filters.marks.length > 0;
  const activeEmpDiff = filters.empiricalDifficulty ?? [];
  const activeDiscFlags = filters.discriminationFlags ?? [];
  const hasBenchmarkReset = activeEmpDiff.length > 0 || activeDiscFlags.length > 0;
  const hasGuidelinesReset = filters.guidelines.length > 0;

  const renderResetHeaderAction = (
    visible: boolean,
    onReset: () => void,
    disabled = facetFiltersDisabled,
  ) =>
    visible && !disabled ? (
      <Button
        variant="ghost"
        size="sm"
        onClick={onReset}
        className="h-6 px-2 text-xs shrink-0"
      >
        <RotateCcw className="h-3 w-3" />
        Reset
      </Button>
    ) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <CollapsibleFilterCard
        tourId="filter-certification"
        title={
          <span className="inline-flex items-center gap-1.5">
            {mode === 'search' ? (
              <Search
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
            ) : (
              <BookOpen
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
            )}
            {activeCertification ? (
              <>
                <span>Certification</span>{' '}
                {certDot}{' '}
                <span className="text-[var(--text-primary)]">{activeCertification}</span>
              </>
            ) : (
              'Certification'
            )}
          </span>
        }
        collapsed={collapsedSections.guidelines}
        onToggle={() => toggleSection('guidelines')}
        disabled={false}
        headerAction={renderResetHeaderAction(hasGuidelinesReset, handleClearCertification, false)}
      >
        <div ref={certButtonsContainerRef} className="space-y-2.5">
          {GUIDELINE_GROUPS.map((group) => {
            const availableSet = manifest.guidelines ? new Set(manifest.guidelines) : null;
            const visibleCodes = availableSet
              ? group.codes.filter((c) => availableSet.has(c))
              : group.codes;
            if (visibleCodes.length === 0) return null;
            return (
              <div key={group.label}>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {group.label}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleCodes.map((code) => {
                    const active = filters.guidelines.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        data-cert-button="true"
                        aria-pressed={active}
                        title={CERTIFICATION_TITLES[code] ?? code}
                        onClick={() => handleSelectCertification(code)}
                        className={cn(
                          'inline-flex items-center justify-center whitespace-nowrap rounded-md border px-2.5 py-1.5 text-[13px] leading-4 font-medium cursor-pointer transition-colors min-w-[var(--cert-btn-width,4rem)]',
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                            : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                        )}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </CollapsibleFilterCard>
      {mode === 'search' && (
        <>
          {keywordSearchCard}
          {semanticSearchCard}
        </>
      )}
      <CollapsibleFilterCard
        tourId="filter-question-bank"
        title={
          activeCertification ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
              {certDot}{' '}
              <span>Discipline Topics</span>
            </span>
          ) : (
            'Discipline Topics'
          )
        }
        collapsed={collapsedSections.topics}
        onToggle={() => toggleSection('topics')}
        disabled={bankFiltersDisabled}
        headerAction={renderResetHeaderAction(
          hasQuestionBankReset,
          () => {
            onUpdateFilters({
              ...(mode === 'explore' && filters.guidelines.length > 0
                ? { guidelines: DEFAULT_FILTERS.guidelines }
                : {}),
              disciplines: [],
              topicCodes: [],
              ascpPaths: [],
              subtopics: [],
              leafTopics: [],
              page: 1,
            });
            onUpdateUiState((prev) => ({
              ...prev,
              expandedDiscs: {},
              expandedTopics: {},
              expandedPaths: {},
            }));
          },
          bankFiltersDisabled,
        )}
      >
        <div className="space-y-2">
          {disciplineGroups.map((disc) => {
            const isSingleShardDisc = disc.shards.length === 1;
            const discChecked = filters.disciplines.includes(disc.code);
            const hasSelectedTopics = disc.shards.some(
              (s) =>
                filters.topicCodes.includes(s.topicCode) &&
                (!activeSemanticBankCounts ||
                  (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) > 0),
            );
            const hasSelectedPaths = filters.ascpPaths.some(
              (p) =>
                (p === disc.name || p.startsWith(`${disc.name} > `)) &&
                (!activeSemanticBankCounts ||
                  (activeSemanticBankCounts.byAscpPath.get(p) ?? 0) > 0),
            );
            const allShardsSelected =
              disc.shards.length > 0 &&
              disc.shards.every((s) => {
                if (
                  activeSemanticBankCounts &&
                  (activeSemanticBankCounts.byTopicCode.get(s.topicCode) ?? 0) === 0
                ) {
                  return true;
                }
                if (filters.topicCodes.includes(s.topicCode)) return true;
                const sNodes = treeByTopicCode.get(s.topicCode) ?? [];
                return (
                  sNodes.length > 0 &&
                  sNodes.every((n) => isNodeFullySelectedForSearch(n, false))
                );
              });
            const semDiscCount = activeSemanticBankCounts?.byDiscipline.get(disc.code) ?? 0;
            const filterDiscChecked = activeSemanticBankCounts
              ? !hasExplicitBankFilter
                ? semDiscCount > 0
                : semDiscCount > 0 && (discChecked || allShardsSelected)
              : discChecked || allShardsSelected;
            const isDiscChecked = filterDiscChecked;
            const isDiscPartial = activeSemanticBankCounts
              ? semDiscCount > 0 && !isDiscChecked && (hasSelectedTopics || hasSelectedPaths)
              : !isDiscChecked && (hasSelectedTopics || hasSelectedPaths);
            const isExpanded = expandedDiscs[disc.code] ?? false;
            const toggleDiscExpand = () => {
              const nextExpanded = !isExpanded;
              setExpandedDiscs((prev) => ({
                ...prev,
                [disc.code]: nextExpanded,
              }));
              if (nextExpanded && isSingleShardDisc) {
                onEnsureTopicFacets([disc.shards[0].topicCode]);
              }
            };

            return (
              <div key={disc.code} className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]">
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <TreeCheckbox
                      checked={isDiscChecked}
                      partial={isDiscPartial}
                      sizeClass="h-4 w-4"
                      onChange={() => handleToggleDiscipline(disc, filterDiscChecked)}
                      ariaLabel={`Select ${formatDisciplineName(disc.name)}`}
                    />
                    <button
                      type="button"
                      onClick={toggleDiscExpand}
                      onDoubleClick={() => handleDoubleClickDiscipline(disc, isExpanded)}
                      className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                    >
                      {formatDisciplineName(disc.name)}
                    </button>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Badge
                      className={cn(
                        'text-[10px] px-1.5 py-0 tabular-nums transition-colors',
                        isDiscChecked &&
                          'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                        !isDiscChecked &&
                          isDiscPartial &&
                          'border-[#e5d3ba] bg-transparent text-[var(--text-primary)] dark:border-[var(--cream-border)] dark:bg-transparent',
                      )}
                    >
                      {(activeSemanticBankCounts ? semDiscCount : disc.count).toLocaleString()}
                    </Badge>
                    <button
                      type="button"
                      aria-label={`Toggle ${disc.name} subtopics`}
                      onClick={toggleDiscExpand}
                      onDoubleClick={() => handleDoubleClickDiscipline(disc, isExpanded)}
                      className={getTreeToggleButtonClass(isDiscChecked, isDiscPartial, 'h-4 w-4')}
                    >
                      {isExpanded ? (
                        <Minus className="h-3 w-3" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 space-y-1.5 rounded-b-lg">
                    {isSingleShardDisc ? (
                      (() => {
                        const soleShard = disc.shards[0];
                        const nodes = treeByTopicCode.get(soleShard.topicCode) ?? [];
                        if (nodes.length === 0) {
                          return (
                            <p className="text-[11px] text-[var(--text-secondary)] py-0.5">
                              {facetsLoading ? 'Loading subtopics...' : 'No subtopics loaded.'}
                            </p>
                          );
                        }
                        return renderPathNodes(nodes, disc, soleShard, nodes, discChecked);
                      })()
                    ) : (
                      disc.shards.map((shard) => {
                        const directTopicChecked =
                          discChecked || filters.topicCodes.includes(shard.topicCode);
                        const hasPathInTopic = filters.ascpPaths.some(
                          (p) =>
                            p.startsWith(`${shard.disciplineName} > ${shard.topicName}`) &&
                            (!activeSemanticBankCounts ||
                              (activeSemanticBankCounts.byAscpPath.get(p) ?? 0) > 0),
                        );
                        const topicNodes = treeByTopicCode.get(shard.topicCode) ?? [];
                        const allTopicNodesSelected =
                          topicNodes.length > 0 &&
                          topicNodes.every((n) =>
                            isNodeFullySelectedForSearch(n, directTopicChecked),
                          );
                        const semTopicCount =
                          activeSemanticBankCounts?.byTopicCode.get(shard.topicCode) ?? 0;
                        const filterTopicChecked = activeSemanticBankCounts
                          ? !hasExplicitBankFilter
                            ? semTopicCount > 0
                            : semTopicCount > 0 && (directTopicChecked || allTopicNodesSelected)
                          : directTopicChecked || allTopicNodesSelected;
                        const topicChecked = filterTopicChecked;
                        const isTopicPartial = activeSemanticBankCounts
                          ? semTopicCount > 0 && !topicChecked && hasPathInTopic
                          : !topicChecked && hasPathInTopic;
                        const topicExpanded = expandedTopics[shard.topicCode] ?? false;
                        const toggleTopicExpand = () => {
                          const nextExpanded = !topicExpanded;
                          setExpandedTopics((prev) => ({
                            ...prev,
                            [shard.topicCode]: nextExpanded,
                          }));
                          if (nextExpanded) {
                            onEnsureTopicFacets([shard.topicCode]);
                          }
                        };

                        return (
                          <div key={shard.shardId} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <TreeCheckbox
                                  checked={topicChecked}
                                  partial={isTopicPartial}
                                  onChange={() => handleToggleShard(disc, shard, filterTopicChecked)}
                                  ariaLabel={`Select ${shard.topicName}`}
                                />
                                <button
                                  type="button"
                                  onClick={toggleTopicExpand}
                                  onDoubleClick={() => handleDoubleClickShard(shard, topicExpanded)}
                                  className="min-w-0 flex-1 truncate text-left cursor-pointer"
                                >
                                  {shard.topicName}
                                </button>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                                  {(activeSemanticBankCounts ? semTopicCount : shard.questionCount).toLocaleString()}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Toggle ${shard.topicName} subtopics`}
                                  onClick={toggleTopicExpand}
                                  onDoubleClick={() => handleDoubleClickShard(shard, topicExpanded)}
                                  className={getTreeToggleButtonClass(topicChecked, isTopicPartial)}
                                >
                                  {topicExpanded ? (
                                    <Minus className="h-3 w-3" />
                                  ) : (
                                    <Plus className="h-3 w-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                            {topicExpanded && (
                              <div className="pl-4 border-l border-[var(--border-color)] ml-1.5 py-0.5">
                                {topicNodes.length === 0 ? (
                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                    {facetsLoading ? 'Loading subtopics...' : 'No subtopics loaded.'}
                                  </p>
                                ) : (
                                  renderPathNodes(topicNodes, disc, shard, topicNodes, filterTopicChecked)
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CollapsibleFilterCard>

      <CollapsibleFilterCard
        title="Bloom's Taxonomy Level"
        collapsed={collapsedSections.bloom}
        onToggle={() => toggleSection('bloom')}
        disabled={facetFiltersDisabled}
        headerAction={renderResetHeaderAction(hasBloomReset, () =>
          onUpdateFilters({
            bloomLevels:
              availableBloomLevels != null
                ? [...availableBloomLevels]
                : DEFAULT_FILTERS.bloomLevels,
            page: 1,
          }),
        )}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(() => {
            const useShortBloomLabels =
              bloomCounts != null &&
              Object.values(bloomCounts).some((count) => count > 0);
            return (['RE', 'UN', 'AP', 'AN'] as const).map((code) => {
              const meta = BLOOM_META[code];
              const isAvailable =
                availableBloomLevels == null || availableBloomLevels.includes(code);
              const active = filters.bloomLevels.includes(code) && isAvailable;
              const count = bloomCounts?.[code] ?? 0;
              return (
                <label
                  key={code}
                  title={meta.label}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition',
                    isAvailable
                      ? 'hover:bg-[var(--cream-surface-soft)] cursor-pointer'
                      : 'opacity-50 cursor-not-allowed',
                  )}
                >
                  <TreeCheckbox
                    checked={active}
                    disabled={!isAvailable}
                    onChange={() => {
                      if (!isAvailable) return;
                      const currentClean = filters.bloomLevels.filter(
                        (c) => c !== EMPTY_BLOOM_SELECTION,
                      );
                      const toggled = toggleArrayItem(currentClean, code);
                      const nextBloom =
                        toggled.length === 0 &&
                        availableBloomLevels != null &&
                        availableBloomLevels.length > 0
                          ? [EMPTY_BLOOM_SELECTION]
                          : toggled;
                      onUpdateFilters({
                        bloomLevels: nextBloom,
                        page: 1,
                      });
                    }}
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1',
                      useShortBloomLabels ? 'truncate' : 'text-center',
                    )}
                  >
                    {useShortBloomLabels ? code : meta.label}
                  </span>
                  {count > 0 && (
                    <Badge
                      variant="outline"
                      className={cn(
                        'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                        active &&
                          'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                      )}
                    >
                      {count.toLocaleString()}
                    </Badge>
                  )}
                </label>
              );
            });
          })()}
        </div>
      </CollapsibleFilterCard>

      <CollapsibleFilterCard
        title="Difficulty"
        collapsed={collapsedSections.difficulty}
        onToggle={() => toggleSection('difficulty')}
        disabled={facetFiltersDisabled}
        headerAction={renderResetHeaderAction(hasDifficultyReset, () =>
          onUpdateFilters({
            difficultyMin: DEFAULT_FILTERS.difficultyMin,
            difficultyMax: DEFAULT_FILTERS.difficultyMax,
            page: 1,
          }),
        )}
      >
        <div className="flex items-center gap-2">
          {(() => {
            const hasLoadedQuestions = loadedCount > 0;
            const difficultyOptions = Array.from({ length: 10 }, (_, i) => i + 1);
            return (
              <>
                <Select
                  variant="splitCap"
                  accented={hasLoadedQuestions}
                  aria-label="Minimum difficulty"
                  value={String(filters.difficultyMin)}
                  onChange={(val) => {
                    const nextMin = Number(val);
                    onUpdateFilters({
                      difficultyMin: nextMin,
                      difficultyMax: Math.max(nextMin, filters.difficultyMax),
                      page: 1,
                    });
                  }}
                  options={difficultyOptions.map((n) => ({
                    value: String(n),
                    label: `Min ${n}`,
                  }))}
                  className="flex-1 min-w-0"
                />
                <span className="text-xs text-[var(--text-secondary)]">to</span>
                <Select
                  variant="splitCap"
                  accented={hasLoadedQuestions}
                  aria-label="Maximum difficulty"
                  value={String(filters.difficultyMax)}
                  onChange={(val) => {
                    const nextMax = Number(val);
                    onUpdateFilters({
                      difficultyMax: nextMax,
                      difficultyMin: Math.min(filters.difficultyMin, nextMax),
                      page: 1,
                    });
                  }}
                  options={difficultyOptions.map((n) => ({
                    value: String(n),
                    label: `Max ${n}`,
                  }))}
                  className="flex-1 min-w-0"
                />
                {difficultyCount > 0 && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                      hasLoadedQuestions &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {difficultyCount.toLocaleString()}
                  </Badge>
                )}
              </>
            );
          })()}
        </div>
      </CollapsibleFilterCard>

      {availableQuestionTypes.length > 1 && (
        <CollapsibleFilterCard
          title="Question Type"
          collapsed={collapsedSections.questionType}
          onToggle={() => toggleSection('questionType')}
          disabled={facetFiltersDisabled}
        >
          <div className="flex flex-wrap gap-1.5">
            {availableQuestionTypes.map((qt) => {
              const active = filters.questionTypes.includes(qt);
              return (
                <button
                  key={qt}
                  type="button"
                  onClick={() =>
                    onUpdateFilters({
                      questionTypes: toggleArrayItem(filters.questionTypes, qt),
                      page: 1,
                    })
                  }
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer',
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                  )}
                >
                  {qt}
                </button>
              );
            })}
          </div>
        </CollapsibleFilterCard>
      )}

      <CollapsibleFilterCard
        title="Marks"
        collapsed={collapsedSections.marks}
        onToggle={() => toggleSection('marks')}
        disabled={facetFiltersDisabled}
        headerAction={renderResetHeaderAction(hasMarksReset, () =>
          onUpdateFilters({
            marks: DEFAULT_FILTERS.marks,
            page: 1,
          }),
        )}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'good', label: 'Good', count: markCounts?.good },
              { id: 'bad', label: 'Bad', count: markCounts?.bad },
              { id: 'notes', label: 'Notes', count: markCounts?.notes },
              { id: 'unmarked', label: 'Unmarked' },
            ] as Array<{ id: MarkFilterTag; label: string; count?: number }>
          ).map((chip) => {
            const active = filters.marks.includes(chip.id);
            return (
              <label
                key={chip.id}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                <TreeCheckbox
                  checked={active}
                  onChange={() => {
                    const nextMarks = filters.marks.includes(chip.id)
                      ? filters.marks.filter((m) => m !== chip.id)
                      : [...filters.marks, chip.id];
                    onUpdateFilters({ marks: nextMarks, page: 1 });
                  }}
                />
                <span className="min-w-0 flex-1 truncate">
                  {chip.label}
                </span>
                {chip.count !== undefined && chip.count > 0 && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                      active &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {chip.count.toLocaleString()}
                  </Badge>
                )}
              </label>
            );
          })}
        </div>
      </CollapsibleFilterCard>

      {benchmarkCounts && benchmarkCounts.total > 0 && (
        <CollapsibleFilterCard
          title="Global Performance"
          collapsed={collapsedSections.benchmark}
          onToggle={() => toggleSection('benchmark')}
          disabled={facetFiltersDisabled}
          headerAction={renderResetHeaderAction(hasBenchmarkReset, () =>
            onUpdateFilters({
              empiricalDifficulty: [],
              discriminationFlags: [],
              page: 1,
            }),
          )}
        >
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Empirical Difficulty
              </div>
              <div className="grid grid-cols-1 gap-1">
                {(
                  [
                    { id: 'hard', label: 'Hard (<50%)', count: benchmarkCounts.hard },
                    { id: 'moderate', label: 'Moderate (50–79%)', count: benchmarkCounts.moderate },
                    { id: 'easy', label: 'Easy (≥80%)', count: benchmarkCounts.easy },
                  ] as const
                ).map((item) => {
                  const active = activeEmpDiff.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
                    >
                      <TreeCheckbox
                        checked={active}
                        onChange={() => {
                          const next = active
                            ? activeEmpDiff.filter((v) => v !== item.id)
                            : [...activeEmpDiff, item.id];
                          onUpdateFilters({ empiricalDifficulty: next, page: 1 });
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <Badge variant="outline" className="rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0">
                        {item.count}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>

            {benchmarkCounts.review + benchmarkCounts.fair + benchmarkCounts.good > 0 && (
              <div className="space-y-1 border-t border-[var(--border-color)] pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Discrimination (r_pb)
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {(
                    [
                      { id: 'review', label: 'Review-Flagged (<0.15)', count: benchmarkCounts.review },
                      { id: 'fair', label: 'Fair (0.15–0.24)', count: benchmarkCounts.fair },
                      { id: 'good', label: 'Good (≥0.25)', count: benchmarkCounts.good },
                    ] as const
                  ).map((item) => {
                    const active = activeDiscFlags.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
                      >
                        <TreeCheckbox
                          checked={active}
                          onChange={() => {
                            const next = active
                              ? activeDiscFlags.filter((v) => v !== item.id)
                              : [...activeDiscFlags, item.id];
                            onUpdateFilters({ discriminationFlags: next, page: 1 });
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        <Badge variant="outline" className="rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0">
                          {item.count}
                        </Badge>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </CollapsibleFilterCard>
      )}

      {mode === 'search' && semanticSearchHistory.length > 0 && (
        <CollapsibleFilterCard
          title="Search Log"
          collapsed={collapsedSections.searchLog}
          onToggle={() => toggleSection('searchLog')}
        >
          <div className="space-y-1">
            {semanticSearchHistory.slice(0, 10).map((entry) => {
              const isKeywordEntry = entry.kind === 'keyword';
              const isActiveEntry =
                activeSemanticHistoryId === entry.id &&
                (isKeywordEntry
                  ? filters.keyword.trim().length > 0
                  : semanticPrompt.trim().length > 0);
              return (
                <button
                  key={entry.id}
                  type="button"
                  title={entry.note ? `${entry.prompt} — ${entry.note}` : entry.prompt}
                  onClick={() => onRestoreSemanticHistory?.(entry.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-left transition-colors cursor-pointer',
                    isActiveEntry
                      ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)]'
                      : 'border-transparent text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                  )}
                >
                  <span className="min-w-0 flex-1 flex items-center gap-1">
                    {entry.locked && (
                      <Lock className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    {isKeywordEntry ? (
                      <Search className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <Sparkles className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {entry.prompt}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      'shrink-0 text-[10px] px-1.5 py-0 tabular-nums',
                      isActiveEntry &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {entry.resultCount.toLocaleString()}
                  </Badge>
                </button>
              );
            })}
            {semanticSearchHistory.length > 10 && onOpenSemanticLogModal && (
              <button
                type="button"
                onClick={onOpenSemanticLogModal}
                className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>View More</span>
                <Badge
                  variant="outline"
                  className="shrink-0 text-[10px] px-1.5 py-0 tabular-nums"
                >
                  {semanticSearchHistory.length.toLocaleString()}
                </Badge>
              </button>
            )}
          </div>
        </CollapsibleFilterCard>
      )}
    </div>
  );
}

/**
 * Sidebar with a non-collapsible Explore/Search mode switcher and a horizontal
 * carousel transitioning between independent Explore and Search filter panels.
 */
export function FilterSidebar(props: FilterSidebarProps): React.ReactElement {
  const {
    filters,
    sidebarMode,
    onChangeSidebarMode,
    exploreFilters,
    searchFilters,
    onUpdateFilters,
    onUpdateExploreFilters,
    onUpdateSearchFilters,
  } = props;

  const resolvedExploreFilters = exploreFilters ?? filters;
  const resolvedSearchFilters = searchFilters ?? filters;
  const resolvedUpdateExploreFilters = onUpdateExploreFilters ?? onUpdateFilters;
  const resolvedUpdateSearchFilters = onUpdateSearchFilters ?? onUpdateFilters;
  const hasExploreBankSelection =
    resolvedExploreFilters.disciplines.length > 0 ||
    resolvedExploreFilters.topicCodes.length > 0 ||
    resolvedExploreFilters.ascpPaths.length > 0;
  const hasActiveKeyword = resolvedSearchFilters.keyword.trim().length > 0;
  const hasActiveSemantic = props.semanticPrompt.trim().length > 0;
  const hasActiveSearch = hasActiveKeyword || hasActiveSemantic;
  const prevExploreSelectionRef = useRef(hasExploreBankSelection);
  const prevSearchActiveRef = useRef(hasActiveSearch);
  const prevKeywordActiveRef = useRef(hasActiveKeyword);
  const prevSemanticActiveRef = useRef(hasActiveSemantic);

  const [internalMode, setInternalMode] = useState<SidebarMode>('explore');
  const [exploreHovered, setExploreHovered] = useState(false);
  const [searchHovered, setSearchHovered] = useState(false);
  const activeMode = sidebarMode ?? internalMode;
  const [transitionState, setTransitionState] = useState<{
    from: SidebarMode;
    to: SidebarMode;
    slid: boolean;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const [uiStateByMode, setUiStateByMode] = useState<{
    explore: SidebarPanelUiState;
    search: SidebarPanelUiState;
  }>(() => ({
    explore: {
      ...DEFAULT_PANEL_UI_STATE,
      collapsedSections: buildExploreCollapsedSections(!hasExploreBankSelection),
    },
    search: {
      ...DEFAULT_PANEL_UI_STATE,
      collapsedSections: buildSearchCollapsedSections(
        !hasActiveSearch,
        hasActiveKeyword,
        hasActiveSemantic,
      ),
    },
  }));

  useEffect(() => {
    if (prevExploreSelectionRef.current === hasExploreBankSelection) return;
    prevExploreSelectionRef.current = hasExploreBankSelection;
    const nextCollapsed = !hasExploreBankSelection;
    setUiStateByMode((prev) => {
      const nextSections = { ...prev.explore.collapsedSections };
      for (const id of EXPLORE_AUTO_COLLAPSE_SECTIONS) {
        nextSections[id] = nextCollapsed;
      }
      return {
        ...prev,
        explore: {
          ...prev.explore,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasExploreBankSelection]);

  useEffect(() => {
    if (prevSearchActiveRef.current === hasActiveSearch) return;
    prevSearchActiveRef.current = hasActiveSearch;
    const nextCollapsed = !hasActiveSearch;
    setUiStateByMode((prev) => {
      const nextSections = { ...prev.search.collapsedSections };
      for (const id of SEARCH_AUTO_COLLAPSE_SECTIONS) {
        nextSections[id] = nextCollapsed;
      }
      if (!hasActiveSearch) {
        nextSections.searchLog = false;
      }
      return {
        ...prev,
        search: {
          ...prev.search,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasActiveSearch]);

  useEffect(() => {
    const prevKw = prevKeywordActiveRef.current;
    const prevSem = prevSemanticActiveRef.current;
    if (prevKw === hasActiveKeyword && prevSem === hasActiveSemantic) return;
    prevKeywordActiveRef.current = hasActiveKeyword;
    prevSemanticActiveRef.current = hasActiveSemantic;

    setUiStateByMode((prev) => {
      const nextSections = { ...prev.search.collapsedSections };
      if (hasActiveSemantic && !hasActiveKeyword) {
        nextSections.semantic = false;
        nextSections.keyword = true;
      } else if (hasActiveKeyword && !hasActiveSemantic) {
        nextSections.keyword = false;
        nextSections.semantic = true;
      } else if (hasActiveKeyword && hasActiveSemantic) {
        if (!prevSem && hasActiveSemantic) {
          nextSections.semantic = false;
          nextSections.keyword = true;
        } else if (!prevKw && hasActiveKeyword) {
          nextSections.keyword = false;
          nextSections.semantic = true;
        }
      } else if (prevSem && !prevKw) {
        nextSections.semantic = false;
        nextSections.keyword = true;
      } else {
        nextSections.keyword = false;
        nextSections.semantic = true;
      }
      return {
        ...prev,
        search: {
          ...prev.search,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasActiveKeyword, hasActiveSemantic]);

  const clearTransitionTimers = () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  };

  useEffect(() => clearTransitionTimers, []);

  const handleModeChange = (nextMode: SidebarMode) => {
    if (nextMode === activeMode) return;
    clearTransitionTimers();

    setTransitionState({ from: activeMode, to: nextMode, slid: false });
    // Double-rAF ensures the browser paints the initial transform before enabling the CSS transition.
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf1Ref.current = null;
      raf2Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = null;
        setTransitionState((prev) => (prev ? { ...prev, slid: true } : null));
      });
    });
    transitionTimerRef.current = window.setTimeout(() => {
      setTransitionState(null);
      transitionTimerRef.current = null;
    }, 340);

    if (onChangeSidebarMode) {
      onChangeSidebarMode(nextMode);
    } else {
      setInternalMode(nextMode);
    }
  };

  const isTransitioning = transitionState !== null;
  const showExplorePanel = activeMode === 'explore' || isTransitioning;
  const showSearchPanel = activeMode === 'search' || isTransitioning;
  const trackMode = transitionState
    ? transitionState.slid
      ? transitionState.to
      : transitionState.from
    : activeMode;

  const fallbackPanelData: SidebarPanelData = {
    ascpPathFacets: props.ascpPathFacets,
    availableBloomLevels: props.availableBloomLevels,
    bloomCounts: props.bloomCounts,
    difficultyCount: props.difficultyCount,
    markCounts: props.markCounts,
    loadedCount: props.loadedCount,
    facetsLoading: props.facetsLoading,
  };
  const explorePanelData = props.explorePanelData ?? fallbackPanelData;
  const searchPanelData = props.searchPanelData ?? fallbackPanelData;

  return (
    <aside className="flex flex-col gap-4">
      <div className="grid w-full grid-cols-2 gap-3" role="tablist" aria-label="Sidebar mode">
        <div data-tour-id="filter-tab-explore" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'explore'}
            onMouseEnter={() => setExploreHovered(true)}
            onMouseLeave={() => setExploreHovered(false)}
            onClick={() => handleModeChange('explore')}
            className={cn(
              'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'explore' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <ExploreBookIcon
              hovered={exploreHovered}
              isSelected={activeMode === 'explore'}
              className="h-4 w-4 shrink-0"
            />
            Explore
          </button>
        </div>
        <div data-tour-id="filter-tab-search" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'search'}
            onMouseEnter={() => setSearchHovered(true)}
            onMouseLeave={() => setSearchHovered(false)}
            onClick={() => handleModeChange('search')}
            className={cn(
              'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'search' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <SearchMagnifyContent
              hovered={searchHovered}
              isSelected={activeMode === 'search'}
            />
          </button>
        </div>
      </div>

      <div className={cn(isTransitioning && '-mx-1 px-1 overflow-x-hidden')}>
        <div
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'transform' && transitionState?.slid) {
              clearTransitionTimers();
              setTransitionState(null);
            }
          }}
          className={cn(
            'flex items-start',
            transitionState?.slid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isTransitioning ? 'w-[200%]' : 'w-full',
            isTransitioning && trackMode === 'search' ? '-translate-x-1/2' : 'translate-x-0',
          )}
        >
          {showExplorePanel && (
            <div
              inert={activeMode !== 'explore'}
              className={cn(
                isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                activeMode !== 'explore' && 'pointer-events-none',
              )}
            >
              <FilterSidebarPanel
                {...props}
                {...explorePanelData}
                mode="explore"
                uiState={uiStateByMode.explore}
                onUpdateUiState={(updater) =>
                  setUiStateByMode((prev) => ({
                    ...prev,
                    explore: updater(prev.explore),
                  }))
                }
                filters={resolvedExploreFilters}
                onUpdateFilters={resolvedUpdateExploreFilters}
              />
            </div>
          )}
          {showSearchPanel && (
            <div
              inert={activeMode !== 'search'}
              className={cn(
                isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                activeMode !== 'search' && 'pointer-events-none',
              )}
            >
              <FilterSidebarPanel
                {...props}
                {...searchPanelData}
                mode="search"
                uiState={uiStateByMode.search}
                onUpdateUiState={(updater) =>
                  setUiStateByMode((prev) => ({
                    ...prev,
                    search: updater(prev.search),
                  }))
                }
                filters={resolvedSearchFilters}
                onUpdateFilters={resolvedUpdateSearchFilters}
              />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

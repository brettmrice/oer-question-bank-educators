import type { SemanticSearchHistoryRecord } from '@/lib/db';
import type { VocabularyIndex } from '@/lib/fuzzySearch';
import { cn } from '@/lib/utils';
import type {
  AscpPathFacet,
  FilterState,
  ManifestData,
  ShardManifest,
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

export interface TopicsFilterSummaryCardProps {
  totalQuestions: number;
  loadedCount: number;
  selectedCount: number;
  onCollapse?: () => void;
  className?: string;
}

export interface PathTreeNode {
  label: string;
  fullPath: string;
  count: number;
  children: PathTreeNode[];
}

export interface DisciplineGroup {
  code: string;
  name: string;
  count: number;
  mlsWeight?: string;
  shards: ShardManifest[];
}

export type SidebarSectionId =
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

export interface SidebarPanelUiState {
  expandedDiscs: Record<string, boolean>;
  expandedTopics: Record<string, boolean>;
  expandedPaths: Record<string, boolean>;
  collapsedSections: Record<SidebarSectionId, boolean>;
}

export const DEFAULT_PANEL_UI_STATE: SidebarPanelUiState = {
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

export const EXPLORE_AUTO_COLLAPSE_SECTIONS: SidebarSectionId[] = [
  'bloom',
  'difficulty',
  'questionType',
  'marks',
];

export const SEARCH_AUTO_COLLAPSE_SECTIONS: SidebarSectionId[] = [
  'topics',
  ...EXPLORE_AUTO_COLLAPSE_SECTIONS,
];

export function buildExploreCollapsedSections(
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

export function buildSearchCollapsedSections(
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

export const GUIDELINE_GROUPS: ReadonlyArray<{ label: string; codes: readonly string[] }> = [
  { label: 'Generalist', codes: ['MLS', 'MLT'] },
  { label: 'Scientist', codes: ['BB', 'C', 'CG', 'H', 'M', 'MB'] },
  { label: 'Specialist', codes: ['SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB'] },
  { label: 'Qualification', codes: ['QLS'] },
];

export const CERTIFICATION_TITLES: Record<string, string> = {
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

export function getTreeToggleButtonClass(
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

export function buildPathTree(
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

export function collectExpandablePaths(nodes: PathTreeNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.children.length > 0) {
      paths.push(node.fullPath, ...collectExpandablePaths(node.children));
    }
  }
  return paths;
}

export function toggleArrayItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilterSecondaryCards } from '@/components/filterSidebar/FilterSecondaryCards';
import {
  FilterCertificationCard,
  FilterSearchCards,
} from '@/components/filterSidebar/FilterSidebarShared';
import { FilterTopicsTreeCard } from '@/components/filterSidebar/FilterTopicsTreeCard';
import {
  buildPathTree,
  collectExpandablePaths,
  EXPLORE_AUTO_COLLAPSE_SECTIONS,
  type DisciplineGroup,
  type FilterSidebarProps,
  type PathTreeNode,
  type SidebarMode,
  type SidebarPanelUiState,
  type SidebarSectionId,
} from '@/components/filterSidebar/types';
import { EMPTY_BANK_SELECTION } from '@/lib/queryBuilder';
import { formatDisciplineName } from '@/lib/utils';
import {
  DEFAULT_FILTERS,
  type AscpPathFacet,
  type ShardManifest,
} from '@/types/question';

export interface FilterSidebarPanelProps extends FilterSidebarProps {
  mode: SidebarMode;
  uiState: SidebarPanelUiState;
  onUpdateUiState: (updater: (prev: SidebarPanelUiState) => SidebarPanelUiState) => void;
}

export function FilterSidebarPanel({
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

  const activeCertification = filters.guidelines[0] ?? null;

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
    const map = new Map<string, DisciplineGroup>();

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

  const isNodeFullySelected = (node: PathTreeNode, parentChecked: boolean): boolean => {
    if (parentChecked || filters.ascpPaths.includes(node.fullPath)) return true;
    return (
      node.children.length > 0 &&
      node.children.every((child) => isNodeFullySelected(child, false))
    );
  };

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
    disc: DisciplineGroup,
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
    disc: DisciplineGroup,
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
    disc: DisciplineGroup,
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
    disc: DisciplineGroup,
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

  const hasQuestionBankReset =
    filters.disciplines.length > 0 ||
    filters.topicCodes.length > 0 ||
    filters.ascpPaths.length > 0 ||
    filters.subtopics.length > 0 ||
    filters.leafTopics.length > 0 ||
    Object.values(expandedDiscs).some(Boolean) ||
    Object.values(expandedTopics).some(Boolean) ||
    Object.values(expandedPaths).some(Boolean);

  return (
    <div className="flex flex-col gap-4">
      <FilterCertificationCard
        mode={mode}
        manifest={manifest}
        selectedGuidelines={filters.guidelines}
        activeCertification={activeCertification}
        collapsed={collapsedSections.guidelines}
        onToggle={() => toggleSection('guidelines')}
        onSelectCertification={handleSelectCertification}
        onClearCertification={handleClearCertification}
      />

      {mode === 'search' && (
        <FilterSearchCards
          activeCertification={activeCertification}
          keywordFilter={filters.keyword}
          keywordDraft={keywordDraft}
          onKeywordDraftChange={setKeywordDraft}
          onApplyKeyword={applyKeywordFilter}
          onClearKeyword={() => {
            setKeywordDraft('');
            applyKeywordFilter(DEFAULT_FILTERS.keyword);
          }}
          keywordCollapsed={collapsedSections.keyword}
          onToggleKeywordCollapsed={() => toggleSection('keyword')}
          semanticCollapsed={collapsedSections.semantic}
          onToggleSemanticCollapsed={() => toggleSection('semantic')}
          activeSemanticShards={activeSemanticShards}
          unloadedSemanticShards={unloadedSemanticShards}
          semanticPrompt={semanticPrompt}
          semanticDraft={semanticDraft}
          onSemanticDraftChange={setSemanticDraft}
          semanticLoading={semanticLoading}
          searchVocabulary={searchVocabulary}
          onOpenSemanticModal={onOpenSemanticModal}
          onIncludeUnloadedSemanticShards={onIncludeUnloadedSemanticShards}
          onSubmitSemanticPrompt={onSubmitSemanticPrompt}
          onClearSemanticPrompt={onClearSemanticPrompt}
        />
      )}

      <FilterTopicsTreeCard
        activeCertification={activeCertification}
        collapsed={collapsedSections.topics}
        onToggleCollapsed={() => toggleSection('topics')}
        disabled={bankFiltersDisabled}
        hasReset={hasQuestionBankReset}
        onReset={() => {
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
        }}
        disciplineGroups={disciplineGroups}
        filters={filters}
        treeByTopicCode={treeByTopicCode}
        activeSemanticBankCounts={activeSemanticBankCounts}
        hasExplicitBankFilter={hasExplicitBankFilter}
        expandedDiscs={expandedDiscs}
        expandedTopics={expandedTopics}
        expandedPaths={expandedPaths}
        facetsLoading={facetsLoading}
        onToggleDiscipline={handleToggleDiscipline}
        onDoubleClickDiscipline={handleDoubleClickDiscipline}
        onToggleDiscExpand={(disc, isExpanded, isSingleShardDisc) => {
          const nextExpanded = !isExpanded;
          setExpandedDiscs((prev) => ({ ...prev, [disc.code]: nextExpanded }));
          if (nextExpanded && isSingleShardDisc) {
            onEnsureTopicFacets([disc.shards[0].topicCode]);
          }
        }}
        onToggleShard={handleToggleShard}
        onDoubleClickShard={handleDoubleClickShard}
        onToggleTopicExpand={(topicCode, topicExpanded) => {
          const nextExpanded = !topicExpanded;
          setExpandedTopics((prev) => ({ ...prev, [topicCode]: nextExpanded }));
          if (nextExpanded) {
            onEnsureTopicFacets([topicCode]);
          }
        }}
        onTogglePathNode={handleTogglePathNode}
        onTogglePathExpand={(fullPath, isExpanded) =>
          setExpandedPaths((prev) => ({ ...prev, [fullPath]: !isExpanded }))
        }
        onDoubleClickPathNode={handleDoubleClickPathNode}
        isNodeFullySelectedForSearch={isNodeFullySelectedForSearch}
        isNodeFullySelected={isNodeFullySelected}
      />

      <FilterSecondaryCards
        mode={mode}
        filters={filters}
        collapsedSections={collapsedSections}
        facetFiltersDisabled={facetFiltersDisabled}
        onToggleSection={toggleSection}
        onUpdateFilters={onUpdateFilters}
        availableBloomLevels={availableBloomLevels}
        bloomCounts={bloomCounts}
        difficultyCount={difficultyCount}
        loadedCount={loadedCount}
        availableQuestionTypes={availableQuestionTypes}
        markCounts={markCounts}
        benchmarkCounts={benchmarkCounts}
        semanticSearchHistory={semanticSearchHistory}
        activeSemanticHistoryId={activeSemanticHistoryId}
        semanticPrompt={semanticPrompt}
        onRestoreSemanticHistory={onRestoreSemanticHistory}
        onOpenSemanticLogModal={onOpenSemanticLogModal}
      />
    </div>
  );
}

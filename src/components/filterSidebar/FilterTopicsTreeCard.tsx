import React from 'react';
import { Minus, Plus } from 'lucide-react';
import {
  CollapsibleFilterCard,
  renderCertTitleDot,
  renderFilterResetAction,
} from '@/components/filterSidebar/FilterSidebarShared';
import {
  getTreeToggleButtonClass,
  type DisciplineGroup,
  type PathTreeNode,
  type SemanticBankCounts,
} from '@/components/filterSidebar/types';
import { Badge, Checkbox as TreeCheckbox } from '@/components/ui/primitives';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { FilterState, ShardManifest } from '@/types/question';

export interface FilterTopicsTreeCardProps {
  activeCertification: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  disabled: boolean;
  hasReset: boolean;
  onReset: () => void;
  disciplineGroups: DisciplineGroup[];
  filters: FilterState;
  treeByTopicCode: Map<string, PathTreeNode[]>;
  activeSemanticBankCounts: SemanticBankCounts | null;
  hasExplicitBankFilter: boolean;
  expandedDiscs: Record<string, boolean>;
  expandedTopics: Record<string, boolean>;
  expandedPaths: Record<string, boolean>;
  facetsLoading: boolean;
  onToggleDiscipline: (disc: DisciplineGroup, isCurrentlyChecked: boolean) => void;
  onDoubleClickDiscipline: (disc: DisciplineGroup, currentlyExpanded: boolean) => void;
  onToggleDiscExpand: (disc: DisciplineGroup, isExpanded: boolean, isSingleShardDisc: boolean) => void;
  onToggleShard: (disc: DisciplineGroup, shard: ShardManifest, isCurrentlyChecked: boolean) => void;
  onDoubleClickShard: (shard: ShardManifest, currentlyExpanded: boolean) => void;
  onToggleTopicExpand: (topicCode: string, topicExpanded: boolean) => void;
  onTogglePathNode: (
    targetNode: PathTreeNode,
    disc: DisciplineGroup,
    shard: ShardManifest,
    rootNodes: PathTreeNode[],
    isEffectivelyChecked: boolean,
  ) => void;
  onTogglePathExpand: (fullPath: string, isExpanded: boolean) => void;
  onDoubleClickPathNode: (node: PathTreeNode, currentlyExpanded: boolean) => void;
  isNodeFullySelectedForSearch: (node: PathTreeNode, parentChecked: boolean) => boolean;
  isNodeFullySelected: (node: PathTreeNode, parentChecked: boolean) => boolean;
}

export function FilterTopicsTreeCard({
  activeCertification,
  collapsed,
  onToggleCollapsed,
  disabled,
  hasReset,
  onReset,
  disciplineGroups,
  filters,
  treeByTopicCode,
  activeSemanticBankCounts,
  hasExplicitBankFilter,
  expandedDiscs,
  expandedTopics,
  expandedPaths,
  facetsLoading,
  onToggleDiscipline,
  onDoubleClickDiscipline,
  onToggleDiscExpand,
  onToggleShard,
  onDoubleClickShard,
  onToggleTopicExpand,
  onTogglePathNode,
  onTogglePathExpand,
  onDoubleClickPathNode,
  isNodeFullySelectedForSearch,
  isNodeFullySelected,
}: FilterTopicsTreeCardProps): React.ReactElement {
  const renderPathNodes = (
    nodes: PathTreeNode[],
    disc: DisciplineGroup,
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

          return (
            <div key={node.fullPath} className="space-y-1">
              <div className="flex items-center justify-between gap-1.5 text-xs text-[var(--text-primary)]">
                {hasChildren ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <TreeCheckbox
                      checked={isChecked}
                      partial={isPartial}
                      onChange={() =>
                        onTogglePathNode(node, disc, shard, rootNodes, filterNodeChecked)
                      }
                      ariaLabel={`Select ${node.label}`}
                    />
                    <button
                      type="button"
                      onClick={() => onTogglePathExpand(node.fullPath, isExpanded)}
                      onDoubleClick={() => onDoubleClickPathNode(node, isExpanded)}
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
                        onTogglePathNode(node, disc, shard, rootNodes, filterNodeChecked)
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
                      onClick={() => onTogglePathExpand(node.fullPath, isExpanded)}
                      onDoubleClick={() => onDoubleClickPathNode(node, isExpanded)}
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

  return (
    <CollapsibleFilterCard
      tourId="filter-question-bank"
      title={
        activeCertification ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
            {renderCertTitleDot()}{' '}
            <span>Discipline Topics</span>
          </span>
        ) : (
          'Discipline Topics'
        )
      }
      collapsed={collapsed}
      onToggle={onToggleCollapsed}
      disabled={disabled}
      headerAction={renderFilterResetAction(hasReset, onReset, disabled)}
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

          return (
            <div key={disc.code} className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]">
              <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <TreeCheckbox
                    checked={isDiscChecked}
                    partial={isDiscPartial}
                    sizeClass="h-4 w-4"
                    onChange={() => onToggleDiscipline(disc, filterDiscChecked)}
                    ariaLabel={`Select ${formatDisciplineName(disc.name)}`}
                  />
                  <button
                    type="button"
                    onClick={() => onToggleDiscExpand(disc, isExpanded, isSingleShardDisc)}
                    onDoubleClick={() => onDoubleClickDiscipline(disc, isExpanded)}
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
                    onClick={() => onToggleDiscExpand(disc, isExpanded, isSingleShardDisc)}
                    onDoubleClick={() => onDoubleClickDiscipline(disc, isExpanded)}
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

                      return (
                        <div key={shard.shardId} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <TreeCheckbox
                                checked={topicChecked}
                                partial={isTopicPartial}
                                onChange={() => onToggleShard(disc, shard, filterTopicChecked)}
                                ariaLabel={`Select ${shard.topicName}`}
                              />
                              <button
                                type="button"
                                onClick={() => onToggleTopicExpand(shard.topicCode, topicExpanded)}
                                onDoubleClick={() => onDoubleClickShard(shard, topicExpanded)}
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
                                onClick={() => onToggleTopicExpand(shard.topicCode, topicExpanded)}
                                onDoubleClick={() => onDoubleClickShard(shard, topicExpanded)}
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
  );
}

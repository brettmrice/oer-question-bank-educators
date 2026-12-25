import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterSidebar } from '@/components/FilterSidebar';
import { DEFAULT_FILTERS, type FilterState, type ManifestData } from '@/types/question';

const minimalManifest: ManifestData = {
  version: '1.0',
  generatedAt: '2026-01-01T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 25,
  questionsWithSiblings: 0,
  similarityThreshold: 0.8,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'p.json', bytes: 0, sha256: '', count: 0 },
  subsetTags: [],
  parseSummary: {},
  disciplines: {
    BB: {
      disciplineCode: 'BB',
      disciplineName: 'Blood Bank',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
  },
  shards: [
    {
      shardId: 'BB_1',
      disciplineCode: 'BB',
      disciplineName: 'Blood Bank',
      topicCode: 'BB_1',
      topicName: 'ABO/Rh',
      questionCount: 25,
      parquet: { path: 'topics/BB_1.parquet', bytes: 100, sha256: 'abc' },
      vectors: { path: 'vectors/BB_1.vec.bin', bytes: 100, sha256: 'def' },
      ids: { path: 'vectors/BB_1.ids.json', bytes: 100, sha256: 'ghi' },
      bloomHistogram: { Apply: 25 },
      difficultyHistogram: { '3': 25 },
      questionTypeHistogram: { MC: 20, SA: 5 },
      topKeywords: [],
    },
  ],
};

const FILTER_SECTIONS = [
  'Discipline Topics',
  "Bloom's Taxonomy Level",
  'Difficulty',
  'Question Type',
  'Marks',
];

function getHeaderButton(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  const btn = heading.closest('button');
  if (!btn) throw new Error(`Header button for "${title}" not found`);
  return btn;
}

describe('FilterSidebar search mode clear & collapse behavior', () => {
  it('resets all filters, collapses all 5 filter cards, keeps Keyword open, and expands Search Log when keyword search is cleared', async () => {
    const user = userEvent.setup();
    const onClearKeywordSearch = vi.fn();

    function Harness() {
      const [searchFilters, setSearchFilters] = useState<FilterState>({
        ...DEFAULT_FILTERS,
        keyword: 'hemolysis',
        difficultyMin: 3,
        difficultyMax: 8,
        questionTypes: ['single_choice'],
        marks: ['good'],
        bloomLevels: ['Apply'],
      });

      return (
        <FilterSidebar
          manifest={minimalManifest}
          filters={searchFilters}
          sidebarMode="search"
          searchFilters={searchFilters}
          onUpdateSearchFilters={(patch) =>
            setSearchFilters((prev) => ({ ...prev, ...patch }))
          }
          ascpPathFacets={[]}
          availableBloomLevels={['Apply', 'Recall']}
          markCounts={{ good: 2, bad: 0, notes: 0 }}
          loadedCount={25}
          facetsLoading={false}
          onEnsureTopicFacets={vi.fn()}
          activeSemanticShards={['BB_1']}
          semanticPrompt=""
          semanticLoading={false}
          semanticSearchHistory={[
            {
              id: 'kw-1',
              kind: 'keyword',
              prompt: 'hemolysis',
              resultCount: 10,
              filters: searchFilters,
              activeSemanticShards: [],
              timestamp: Date.now(),
            },
          ]}
          activeSemanticHistoryId="kw-1"
          onUpdateFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onOpenSemanticModal={vi.fn()}
          onSubmitSemanticPrompt={vi.fn()}
          onClearSemanticPrompt={vi.fn()}
          onClearKeywordSearch={() => {
            onClearKeywordSearch();
            setSearchFilters(DEFAULT_FILTERS);
          }}
        />
      );
    }

    render(<Harness />);

    // While keyword search is active, all 5 filter cards are expanded
    for (const section of FILTER_SECTIONS) {
      expect(getHeaderButton(section)).toHaveAttribute('aria-expanded', 'true');
    }

    // Manually collapse Search Log while search is active
    const searchLogBtn = getHeaderButton('Search Log');
    expect(searchLogBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(searchLogBtn);
    expect(searchLogBtn).toHaveAttribute('aria-expanded', 'false');

    // Click Clear in Keyword Search
    await user.click(screen.getByRole('button', { name: /^Clear$/i }));

    expect(onClearKeywordSearch).toHaveBeenCalledTimes(1);

    // All 5 filter cards collapse
    for (const section of FILTER_SECTIONS) {
      expect(getHeaderButton(section)).toHaveAttribute('aria-expanded', 'false');
    }

    // Search Log re-expands, Keyword stays open, Semantic stays collapsed
    expect(getHeaderButton('Search Log')).toHaveAttribute('aria-expanded', 'true');
    expect(getHeaderButton('Keyword Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getHeaderButton('Semantic Search')).toHaveAttribute('aria-expanded', 'false');
  });

  it('triggers full reset and collapse when backspacing keyword input to empty', async () => {
    const user = userEvent.setup();
    const onClearKeywordSearch = vi.fn();

    function Harness() {
      const [searchFilters, setSearchFilters] = useState<FilterState>({
        ...DEFAULT_FILTERS,
        keyword: 'ab',
        difficultyMin: 2,
        difficultyMax: 9,
      });

      return (
        <FilterSidebar
          manifest={minimalManifest}
          filters={searchFilters}
          sidebarMode="search"
          searchFilters={searchFilters}
          onUpdateSearchFilters={(patch) =>
            setSearchFilters((prev) => ({ ...prev, ...patch }))
          }
          ascpPathFacets={[]}
          loadedCount={25}
          facetsLoading={false}
          onEnsureTopicFacets={vi.fn()}
          activeSemanticShards={[]}
          semanticPrompt=""
          semanticLoading={false}
          semanticSearchHistory={[
            {
              id: 'kw-1',
              kind: 'keyword',
              prompt: 'ab',
              resultCount: 5,
              filters: searchFilters,
              activeSemanticShards: [],
              timestamp: Date.now(),
            },
          ]}
          onUpdateFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onOpenSemanticModal={vi.fn()}
          onSubmitSemanticPrompt={vi.fn()}
          onClearSemanticPrompt={vi.fn()}
          onClearKeywordSearch={() => {
            onClearKeywordSearch();
            setSearchFilters(DEFAULT_FILTERS);
          }}
        />
      );
    }

    render(<Harness />);

    const input = screen.getByLabelText('Keyword Search');
    await user.clear(input);

    await waitFor(() => {
      expect(onClearKeywordSearch).toHaveBeenCalledTimes(1);
    });

    for (const section of FILTER_SECTIONS) {
      expect(getHeaderButton(section)).toHaveAttribute('aria-expanded', 'false');
    }
    expect(getHeaderButton('Search Log')).toHaveAttribute('aria-expanded', 'true');
  });

  it('collapses all 5 filter cards, keeps Semantic open, collapses Keyword, and expands Search Log when semantic search is cleared', async () => {
    const user = userEvent.setup();
    const onClearSemanticPrompt = vi.fn();

    function Harness() {
      const [prompt, setPrompt] = useState('antibody screen panel');
      const [searchFilters, setSearchFilters] = useState<FilterState>({
        ...DEFAULT_FILTERS,
        difficultyMin: 4,
        difficultyMax: 7,
        marks: ['notes'],
      });

      return (
        <FilterSidebar
          manifest={minimalManifest}
          filters={searchFilters}
          sidebarMode="search"
          searchFilters={searchFilters}
          onUpdateSearchFilters={(patch) =>
            setSearchFilters((prev) => ({ ...prev, ...patch }))
          }
          ascpPathFacets={[]}
          loadedCount={25}
          facetsLoading={false}
          onEnsureTopicFacets={vi.fn()}
          activeSemanticShards={['BB_1']}
          semanticPrompt={prompt}
          semanticLoading={false}
          semanticSearchHistory={[
            {
              id: 'sem-1',
              kind: 'semantic',
              prompt: 'antibody screen panel',
              resultCount: 8,
              filters: searchFilters,
              activeSemanticShards: ['BB_1'],
              timestamp: Date.now(),
            },
          ]}
          activeSemanticHistoryId="sem-1"
          onUpdateFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onOpenSemanticModal={vi.fn()}
          onSubmitSemanticPrompt={vi.fn()}
          onClearSemanticPrompt={() => {
            onClearSemanticPrompt();
            setPrompt('');
            setSearchFilters(DEFAULT_FILTERS);
          }}
        />
      );
    }

    render(<Harness />);

    // Collapse Search Log manually while semantic search is active
    const searchLogBtn = getHeaderButton('Search Log');
    await user.click(searchLogBtn);
    expect(searchLogBtn).toHaveAttribute('aria-expanded', 'false');

    // Click Clear in Semantic Search
    await user.click(screen.getByRole('button', { name: /^Clear$/i }));

    expect(onClearSemanticPrompt).toHaveBeenCalledTimes(1);

    for (const section of FILTER_SECTIONS) {
      expect(getHeaderButton(section)).toHaveAttribute('aria-expanded', 'false');
    }

    expect(getHeaderButton('Search Log')).toHaveAttribute('aria-expanded', 'true');
    expect(getHeaderButton('Semantic Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getHeaderButton('Keyword Search')).toHaveAttribute('aria-expanded', 'false');
  });
});

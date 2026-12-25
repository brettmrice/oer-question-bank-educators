import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FilterSidebar, type SidebarMode } from '@/components/FilterSidebar';
import { DEFAULT_FILTERS, type FilterState, type ManifestData } from '@/types/question';

const manifest: ManifestData = {
  version: '1.0',
  generatedAt: '2026-01-01T00:00:00.000Z',
  license: 'CC0-1.0',
  totalQuestions: 100,
  questionsWithSiblings: 0,
  similarityThreshold: 0.8,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'p.json', bytes: 0, sha256: '', count: 0 },
  disciplines: {
    CH: {
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
  },
  shards: [
    {
      shardId: 'CH_01',
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      topicCode: 'CH_01',
      topicName: 'Electrolytes',
      questionCount: 100,
      parquet: { path: 'topics/CH_01.parquet', bytes: 1024, sha256: 'abc' },
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: 1024, sha256: 'abc' },
      ids: { path: 'vectors/CH_01.ids.json', bytes: 1024, sha256: 'abc' },
      bloomHistogram: { RE: 50, UN: 50 },
      difficultyHistogram: { '1': 50, '2': 50 },
      questionTypeHistogram: { MC: 100 },
      topKeywords: [],
    },
  ],
  subsetTags: [],
  parseSummary: {},
};

function Harness({
  initialKeyword = 'sodium',
  initialSemanticPrompt = 'acid base',
  customManifest = manifest,
}: {
  initialKeyword?: string;
  initialSemanticPrompt?: string;
  customManifest?: ManifestData;
} = {}) {
  const [mode, setMode] = useState<SidebarMode>('explore');
  const [exploreFilters, setExploreFilters] = useState<FilterState>({
    ...DEFAULT_FILTERS,
    bloomLevels: ['RE'],
  });
  const [searchFilters, setSearchFilters] = useState<FilterState>({
    ...DEFAULT_FILTERS,
    keyword: initialKeyword,
  });
  const [semanticPrompt, setSemanticPrompt] = useState(initialSemanticPrompt);
  const clearSemantic = vi.fn(() => setSemanticPrompt(''));

  return (
    <FilterSidebar
      manifest={customManifest}
      filters={mode === 'explore' ? exploreFilters : searchFilters}
      sidebarMode={mode}
      onChangeSidebarMode={setMode}
      exploreFilters={exploreFilters}
      searchFilters={searchFilters}
      onUpdateExploreFilters={(patch) =>
        setExploreFilters((prev) => ({ ...prev, ...patch }))
      }
      onUpdateSearchFilters={(patch) =>
        setSearchFilters((prev) => ({ ...prev, ...patch }))
      }
      ascpPathFacets={[]}
      availableBloomLevels={['RE', 'UN', 'AP', 'AN']}
      loadedCount={100}
      facetsLoading={false}
      onEnsureTopicFacets={vi.fn()}
      activeSemanticShards={['CH_01']}
      semanticPrompt={semanticPrompt}
      semanticLoading={false}
      onUpdateFilters={vi.fn()}
      onResetFilters={vi.fn()}
      onOpenSemanticModal={vi.fn()}
      onSubmitSemanticPrompt={setSemanticPrompt}
      onClearSemanticPrompt={clearSemantic}
    />
  );
}

describe('FilterSidebar Explore/Search mode switcher and carousel', () => {
  it('renders Explore and Search tabs, hides Keyword Search in Explore, and places it above Question Bank in Search', () => {
    vi.useFakeTimers();
    const { container } = render(<Harness />);

    const exploreTab = screen.getByRole('tab', { name: 'Explore' });
    const searchTab = screen.getByRole('tab', { name: 'Search' });
    expect(exploreTab).toHaveAttribute('aria-selected', 'true');
    expect(searchTab).toHaveAttribute('aria-selected', 'false');

    // Keyword Search and Semantic Search are not shown in Explore mode
    expect(screen.queryByLabelText('Keyword Search')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Semantic prompt query')).not.toBeInTheDocument();

    // Switch to Search mode (starts double-rAF carousel transition)
    fireEvent.click(searchTab);
    act(() => {
      vi.advanceTimersByTime(50);
    });

    const track = container.querySelector('.w-\\[200\\%\\]');
    expect(track?.className).toContain('transition-transform');
    expect(track?.className).toContain('-translate-x-1/2');

    act(() => {
      vi.advanceTimersByTime(340);
    });

    // When settled, transition-none is active so collapsing w-[200%] -> w-full does not bounce
    const settledTrack = container.querySelector('.flex.items-start.w-full');
    expect(settledTrack?.className).toContain('transition-none');
    expect(settledTrack?.className).toContain('translate-x-0');

    expect(searchTab).toHaveAttribute('aria-selected', 'true');
    const keywordInput = screen.getByLabelText('Keyword Search') as HTMLInputElement;
    expect(keywordInput.value).toBe('sodium');

    // Certification appears above Keyword Search, Semantic Search, and Question Bank in Search mode
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Certification');
    expect(headings[1]).toBe('Keyword Search');
    expect(headings[2]).toBe('Semantic Search');
    expect(headings[3]).toBe('Discipline Topics');

    vi.useRealTimers();
  });

  it('remembers independent selections when switching between Explore and Search', () => {
    vi.useFakeTimers();
    render(<Harness />);

    const getRememberCheckbox = () =>
      screen.getByText('Remember').closest('label')?.querySelector('input[type="checkbox"], button[role="checkbox"]');

    // In Explore: Remember is checked
    const exploreRemember = getRememberCheckbox();
    expect(exploreRemember).toBeTruthy();
    if (exploreRemember instanceof HTMLInputElement) {
      expect(exploreRemember.checked).toBe(true);
    } else {
      expect(exploreRemember).toHaveAttribute('aria-checked', 'true');
    }

    // Switch to Search: Remember is unchecked, keyword is 'sodium'
    fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    const searchRemember = getRememberCheckbox();
    expect(searchRemember).toBeTruthy();
    if (searchRemember instanceof HTMLInputElement) {
      expect(searchRemember.checked).toBe(false);
    } else {
      expect(searchRemember).toHaveAttribute('aria-checked', 'false');
    }
    expect((screen.getByLabelText('Keyword Search') as HTMLInputElement).value).toBe('sodium');

    // Switch back to Explore: Remember is still checked
    fireEvent.click(screen.getByRole('tab', { name: 'Explore' }));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    const restoredRemember = getRememberCheckbox();
    expect(restoredRemember).toBeTruthy();
    if (restoredRemember instanceof HTMLInputElement) {
      expect(restoredRemember.checked).toBe(true);
    } else {
      expect(restoredRemember).toHaveAttribute('aria-checked', 'true');
    }

    vi.useRealTimers();
  });

  it('starts with Question Bank, Bloom, Difficulty, Question Type, and Marks collapsed in Search mode and auto-expands/collapses on search transitions', () => {
    vi.useFakeTimers();
    const multiTypeManifest: ManifestData = {
      ...manifest,
      shards: [
        {
          ...manifest.shards[0],
          questionTypeHistogram: { MC: 80, TF: 20 },
        },
      ],
    };

    render(
      <Harness
        initialKeyword=""
        initialSemanticPrompt=""
        customManifest={multiTypeManifest}
      />,
    );

    const getSectionButton = (title: string) => {
      const heading = screen.getByRole('heading', { level: 2, name: title });
      const button = heading.closest('button');
      expect(button).toBeTruthy();
      return button as HTMLButtonElement;
    };

    // Switch to Search mode with no active search
    fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton("Bloom's Taxonomy Level")).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Question Type')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'false');

    // Filter cards are disabled / noninteractive while no search is active, and default Reset buttons are hidden
    expect(getSectionButton('Discipline Topics')).toBeDisabled();
    expect(getSectionButton("Bloom's Taxonomy Level")).toBeDisabled();
    expect(getSectionButton('Difficulty')).toBeDisabled();
    expect(getSectionButton('Question Type')).toBeDisabled();
    expect(getSectionButton('Marks')).toBeDisabled();
    for (const title of ['Discipline Topics', "Bloom's Taxonomy Level", 'Difficulty', 'Marks']) {
      const headerRow = getSectionButton(title).parentElement!;
      expect(headerRow.querySelectorAll('button')).toHaveLength(1);
    }

    fireEvent.click(getSectionButton('Discipline Topics'));
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'false');

    // Typing a keyword does NOT initiate search on its own -> sections remain collapsed
    const keywordInput = screen.getByLabelText('Keyword Search');
    fireEvent.change(keywordInput, { target: { value: 'potassium' } });
    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'false');

    // Submitting (Enter / Search/Enter) initiates search -> auto-expands and enables all 5 sections
    fireEvent.submit(keywordInput.closest('form')!);

    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton("Bloom's Taxonomy Level")).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Question Type')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'true');

    // Manual collapse while search is active stays collapsed until search clears
    fireEvent.click(getSectionButton('Marks'));
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'false');

    // Clearing keyword input to empty -> immediately auto-collapses all 5 sections and keeps Semantic Search collapsed
    fireEvent.change(keywordInput, { target: { value: '' } });

    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton("Bloom's Taxonomy Level")).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Question Type')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'false');

    // Expanding Semantic Search collapses Keyword Search (opposite state)
    fireEvent.click(getSectionButton('Semantic Search'));
    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'false');

    // Submitting a semantic prompt -> auto-expands all 5 sections and keeps Keyword Search collapsed
    const semanticInput = screen.getByLabelText('Semantic prompt query');
    fireEvent.change(semanticInput, { target: { value: 'renal clearance' } });
    fireEvent.submit(semanticInput.closest('form')!);

    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton("Bloom's Taxonomy Level")).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Question Type')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'true');

    // Clearing semantic prompt -> auto-collapses all 5 sections, keeps Semantic Search expanded, and collapses Keyword Search
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(getSectionButton('Keyword Search')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Semantic Search')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton("Bloom's Taxonomy Level")).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Question Type')).toHaveAttribute('aria-expanded', 'false');
    expect(getSectionButton('Marks')).toHaveAttribute('aria-expanded', 'false');

    vi.useRealTimers();
  });

  it('supports Search/Enter and Clear buttons in Keyword Search', () => {
    vi.useFakeTimers();
    render(<Harness initialKeyword="" initialSemanticPrompt="" />);

    fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    const keywordInput = screen.getByLabelText('Keyword Search') as HTMLInputElement;
    const keywordForm = keywordInput.closest('form');
    expect(keywordForm).toBeTruthy();

    const searchBtn = keywordForm!.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(searchBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

    // Typing enables Search/Enter and shows Clear
    fireEvent.change(keywordInput, { target: { value: 'bilirubin' } });
    expect(searchBtn).toBeEnabled();

    // Clicking Search/Enter submits immediately without waiting for debounce and collapses Semantic Search
    fireEvent.submit(keywordForm!);
    const semanticHeading = screen.getByRole('heading', { level: 2, name: 'Semantic Search' });
    expect(semanticHeading.closest('button')).toHaveAttribute('aria-expanded', 'false');

    // Clicking Clear resets keyword input and keeps Semantic Search collapsed
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(keywordInput.value).toBe('');
    expect(semanticHeading.closest('button')).toHaveAttribute('aria-expanded', 'false');

    // Toggling Keyword Search collapses it and expands Semantic Search (opposite state)
    const keywordHeading = screen.getByRole('heading', { level: 2, name: 'Keyword Search' });
    fireEvent.click(keywordHeading.closest('button')!);
    expect(keywordHeading.closest('button')).toHaveAttribute('aria-expanded', 'false');
    expect(semanticHeading.closest('button')).toHaveAttribute('aria-expanded', 'true');

    vi.useRealTimers();
  });

  it('auto-checks matching Question Bank and Bloom items during search, keeps pill counts on deselect, and uses cream outline for partial selection', () => {
    const twoDiscManifest: ManifestData = {
      ...manifest,
      disciplines: {
        CH: {
          disciplineCode: 'CH',
          disciplineName: 'Clinical Chemistry',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
        HE: {
          disciplineCode: 'HE',
          disciplineName: 'Hematology',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
      },
      shards: [
        manifest.shards[0],
        {
          shardId: 'HE_01',
          disciplineCode: 'HE',
          disciplineName: 'Hematology',
          topicCode: 'HE_01',
          topicName: 'Hemostasis',
          questionCount: 50,
          parquet: { path: 'topics/HE_01.parquet', bytes: 1000, sha256: 'b' },
          vectors: { path: 'vectors/HE_01.vec.bin', bytes: 1000, sha256: 'b' },
          ids: { path: 'vectors/HE_01.ids.json', bytes: 100, sha256: 'b' },
          bloomHistogram: { RE: 20, UN: 30 },
          difficultyHistogram: { '1': 50 },
          questionTypeHistogram: { MC: 50 },
          topKeywords: [],
        },
      ],
    };

    const searchBankCounts = {
      byDiscipline: new Map([['CH', 12], ['HE', 5]]),
      byTopicCode: new Map([['CH_01', 12], ['HE_01', 5]]),
      byAscpPath: new Map([['Clinical Chemistry > Carbohydrates', 12]]),
    };

    const onUpdateFilters = vi.fn();
    render(
      <FilterSidebar
        manifest={twoDiscManifest}
        filters={{
          ...DEFAULT_FILTERS,
          keyword: 'glucose',
          bloomLevels: ['RE', 'UN'],
        }}
        sidebarMode="search"
        ascpPathFacets={[]}
        availableBloomLevels={['RE', 'UN']}
        bloomCounts={{ RE: 7, UN: 10 }}
        difficultyCount={17}
        markCounts={{ good: 0, bad: 0, notes: 0 }}
        loadedCount={17}
        facetsLoading={false}
        onEnsureTopicFacets={vi.fn()}
        activeSemanticShards={[]}
        unloadedSemanticShards={[]}
        semanticPrompt=""
        semanticLoading={false}
        onOpenSemanticModal={vi.fn()}
        onIncludeUnloadedSemanticShards={vi.fn()}
        onSubmitSemanticPrompt={vi.fn()}
        onClearSemanticPrompt={vi.fn()}
        semanticBankCounts={searchBankCounts}
        onUpdateFilters={onUpdateFilters}
        onResetFilters={vi.fn()}
      />,
    );

    const chemCheckbox = screen.getByLabelText('Select Chemistry') as HTMLInputElement;
    const hemaCheckbox = screen.getByLabelText('Select Hematology') as HTMLInputElement;
    expect(chemCheckbox.checked).toBe(true);
    expect(hemaCheckbox.checked).toBe(true);

    // Unchecking Chemistry materializes Hematology in filters.disciplines
    fireEvent.click(chemCheckbox);
    expect(onUpdateFilters).toHaveBeenCalledWith(
      expect.objectContaining({
        disciplines: ['HE'],
        topicCodes: [],
      }),
    );

    // Unchecking last Bloom level when only UN is left uses __NONE__ sentinel
    onUpdateFilters.mockClear();
    render(
      <FilterSidebar
        manifest={twoDiscManifest}
        filters={{
          ...DEFAULT_FILTERS,
          keyword: 'glucose',
          disciplines: ['HE'],
          bloomLevels: ['UN'],
        }}
        sidebarMode="search"
        ascpPathFacets={[]}
        availableBloomLevels={['RE', 'UN']}
        bloomCounts={{ RE: 7, UN: 10 }}
        difficultyCount={5}
        markCounts={{ good: 0, bad: 0, notes: 0 }}
        loadedCount={5}
        facetsLoading={false}
        onEnsureTopicFacets={vi.fn()}
        activeSemanticShards={[]}
        unloadedSemanticShards={[]}
        semanticPrompt=""
        semanticLoading={false}
        onOpenSemanticModal={vi.fn()}
        onIncludeUnloadedSemanticShards={vi.fn()}
        onSubmitSemanticPrompt={vi.fn()}
        onClearSemanticPrompt={vi.fn()}
        semanticBankCounts={searchBankCounts}
        onUpdateFilters={onUpdateFilters}
        onResetFilters={vi.fn()}
      />,
    );

    const understandLabels = screen.getAllByTitle('Understand');
    const unCheckbox = understandLabels[understandLabels.length - 1].querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    fireEvent.click(unCheckbox);
    expect(onUpdateFilters).toHaveBeenCalledWith(
      expect.objectContaining({
        bloomLevels: ['__NONE__'],
      }),
    );
  });

  it('keeps Question Bank expanded and collapses/disables Bloom, Difficulty, Question Type, and Marks in Explore mode until a topic is selected', () => {
    const multiTypeManifest: ManifestData = {
      ...manifest,
      shards: [
        {
          ...manifest.shards[0],
          questionTypeHistogram: { MC: 80, TF: 20 },
        },
      ],
    };

    render(<Harness customManifest={multiTypeManifest} />);

    const getSectionButton = (title: string) => {
      const heading = screen.getByRole('heading', { level: 2, name: title });
      const button = heading.closest('button');
      expect(button).toBeTruthy();
      return button as HTMLButtonElement;
    };

    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Discipline Topics')).not.toBeDisabled();

    for (const title of ["Bloom's Taxonomy Level", 'Difficulty', 'Question Type', 'Marks']) {
      const btn = getSectionButton(title);
      expect(btn).toHaveAttribute('aria-expanded', 'false');
      expect(btn).toBeDisabled();
      expect(btn.closest('.rounded-xl')?.className).toContain('opacity-60');
      expect(btn.parentElement!.querySelectorAll('button')).toHaveLength(1);
    }

    // Clicking a disabled header does not expand it
    fireEvent.click(getSectionButton('Difficulty'));
    expect(getSectionButton('Difficulty')).toHaveAttribute('aria-expanded', 'false');

    // Select Chemistry in Question Bank -> auto-expands and enables the 4 facet cards
    const chemCheckbox = screen.getByRole('checkbox', { name: 'Select Chemistry' });
    fireEvent.click(chemCheckbox);

    for (const title of ["Bloom's Taxonomy Level", 'Difficulty', 'Question Type', 'Marks']) {
      const btn = getSectionButton(title);
      expect(btn).toHaveAttribute('aria-expanded', 'true');
      expect(btn).not.toBeDisabled();
      expect(btn.closest('.rounded-xl')?.className).not.toContain('opacity-60');
    }

    // Deselect Chemistry -> auto-collapses and disables the 4 facet cards, keeping Question Bank expanded
    fireEvent.click(chemCheckbox);

    expect(getSectionButton('Certification')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Certification')).not.toBeDisabled();
    expect(getSectionButton('Discipline Topics')).toHaveAttribute('aria-expanded', 'true');
    expect(getSectionButton('Discipline Topics')).not.toBeDisabled();
    for (const title of ["Bloom's Taxonomy Level", 'Difficulty', 'Question Type', 'Marks']) {
      const btn = getSectionButton(title);
      expect(btn).toHaveAttribute('aria-expanded', 'false');
      expect(btn).toBeDisabled();
    }
  });

  it('shows the active mode prefix icon (BookOpen in Explore, Search in Search) in the Certification header', () => {
    vi.useFakeTimers();
    try {
      render(<Harness />);

      const exploreHeading = screen.getByRole('heading', { level: 2, name: 'Certification' });
      expect(exploreHeading.querySelector('svg.lucide-book-open')).toBeInTheDocument();
      expect(exploreHeading.querySelector('svg.lucide-search')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
      act(() => {
        vi.advanceTimersByTime(400);
      });

      const searchHeading = screen.getByRole('heading', { level: 2, name: 'Certification' });
      expect(searchHeading.querySelector('svg.lucide-search')).toBeInTheDocument();
      expect(searchHeading.querySelector('svg.lucide-book-open')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

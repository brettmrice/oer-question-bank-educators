import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterSidebar } from '@/components/FilterSidebar';
import { DEFAULT_FILTERS, type FilterState, type ManifestData } from '@/types/question';

const SAMPLE_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-01-01T00:00:00.000Z',
  license: 'CC0-1.0',
  totalQuestions: 20,
  questionsWithSiblings: 0,
  similarityThreshold: 0.8,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'p.json', bytes: 0, sha256: '', count: 0 },
  disciplines: {
    BB: {
      disciplineCode: 'BB',
      disciplineName: 'Blood Banking',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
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
      shardId: 'BB_01',
      disciplineCode: 'BB',
      disciplineName: 'Blood Banking',
      topicCode: 'BB_01',
      topicName: 'Blood Products',
      questionCount: 10,
      parquet: { path: 'topics/BB_01.parquet', bytes: 1024, sha256: 'abc' },
      vectors: { path: 'vectors/BB_01.vec.bin', bytes: 1024, sha256: 'abc' },
      ids: { path: 'vectors/BB_01.ids.json', bytes: 1024, sha256: 'abc' },
      bloomHistogram: { RE: 5, UN: 5 },
      difficultyHistogram: { '1': 5, '2': 5 },
      questionTypeHistogram: { MC: 10 },
      topKeywords: [],
    },
    {
      shardId: 'CH_01',
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      topicCode: 'CH_01',
      topicName: 'Enzymes',
      questionCount: 10,
      parquet: { path: 'topics/CH_01.parquet', bytes: 1024, sha256: 'abc' },
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: 1024, sha256: 'abc' },
      ids: { path: 'vectors/CH_01.ids.json', bytes: 1024, sha256: 'abc' },
      bloomHistogram: { RE: 5, UN: 5 },
      difficultyHistogram: { '1': 5, '2': 5 },
      questionTypeHistogram: { MC: 10 },
      topKeywords: [],
    },
  ],
  subsetTags: [],
  parseSummary: {},
};

function renderSidebar(
  filterOverrides: Partial<FilterState> = {},
  extraProps: Partial<React.ComponentProps<typeof FilterSidebar>> = {},
) {
  const onUpdateFilters = vi.fn();
  const filters: FilterState = { ...DEFAULT_FILTERS, ...filterOverrides };
  const result = render(
    <FilterSidebar
      manifest={SAMPLE_MANIFEST}
      filters={filters}
      ascpPathFacets={[]}
      availableBloomLevels={null}
      bloomCounts={null}
      facetsLoading={false}
      onEnsureTopicFacets={vi.fn()}
      activeSemanticShards={[]}
      semanticPrompt=""
      semanticLoading={false}
      onUpdateFilters={onUpdateFilters}
      onResetFilters={vi.fn()}
      onOpenSemanticModal={vi.fn()}
      onSubmitSemanticPrompt={vi.fn()}
      onClearSemanticPrompt={vi.fn()}
      {...extraProps}
    />,
  );
  return { ...result, onUpdateFilters };
}

describe('FilterSidebar Reset buttons', () => {
  it('hides all Reset buttons when filters are at default and no tree nodes are expanded', () => {
    renderSidebar();
    expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument();
  });

  it('shows Question Bank Reset when a bank filter is active and clears selections on click', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar({
      disciplines: ['BB'],
      topicCodes: ['BB_01'],
      ascpPaths: ['Blood Banking > Blood Products'],
      page: 3,
    });

    const resetBtns = screen.getAllByRole('button', { name: /reset/i });
    expect(resetBtns).toHaveLength(1);

    await user.click(resetBtns[0]);
    expect(onUpdateFilters).toHaveBeenCalledWith({
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  });

  it('shows Question Bank Reset when a tree node is expanded and collapses it on click', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar();

    expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /toggle blood banking subtopics/i }));
    expect(screen.getByText(/no subtopics loaded/i)).toBeInTheDocument();

    const resetBtn = screen.getByRole('button', { name: /reset/i });
    await user.click(resetBtn);

    expect(onUpdateFilters).toHaveBeenCalledWith({
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
    expect(screen.queryByText(/no subtopics loaded/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument();
  });

  it('shows Bloom Reset only when bloomLevels differs from availableBloomLevels', async () => {
    const user = userEvent.setup();
    const { rerender, onUpdateFilters } = renderSidebar(
      { topicCodes: ['BB_01'], bloomLevels: ['RE', 'UN'] },
      { availableBloomLevels: ['RE', 'UN'] },
    );
    const bloomCard = screen
      .getByRole('heading', { level: 2, name: "Bloom's Taxonomy Level" })
      .closest('div')!;
    expect(bloomCard.querySelector('button:not([aria-expanded])')).toBeNull();

    rerender(
      <FilterSidebar
        manifest={SAMPLE_MANIFEST}
        filters={{ ...DEFAULT_FILTERS, topicCodes: ['BB_01'], bloomLevels: ['RE'] }}
        ascpPathFacets={[]}
        availableBloomLevels={['RE', 'UN']}
        bloomCounts={null}
        facetsLoading={false}
        onEnsureTopicFacets={vi.fn()}
        activeSemanticShards={[]}
        semanticPrompt=""
        semanticLoading={false}
        onUpdateFilters={onUpdateFilters}
        onResetFilters={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onSubmitSemanticPrompt={vi.fn()}
        onClearSemanticPrompt={vi.fn()}
      />,
    );

    const resetBtns = screen.getAllByRole('button', { name: /reset/i });
    await user.click(resetBtns[resetBtns.length - 1]);
    expect(onUpdateFilters).toHaveBeenCalledWith({
      bloomLevels: ['RE', 'UN'],
      page: 1,
    });
  });

  it('shows Difficulty and Marks Reset only when modified from default', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar({
      topicCodes: ['BB_01'],
      difficultyMin: 3,
      marks: ['good'],
    });

    const resetBtns = screen.getAllByRole('button', { name: /reset/i });
    expect(resetBtns).toHaveLength(3);

    await user.click(resetBtns[1]);
    expect(onUpdateFilters).toHaveBeenCalledWith({
      difficultyMin: DEFAULT_FILTERS.difficultyMin,
      difficultyMax: DEFAULT_FILTERS.difficultyMax,
      page: 1,
    });

    await user.click(resetBtns[2]);
    expect(onUpdateFilters).toHaveBeenCalledWith({
      marks: DEFAULT_FILTERS.marks,
      page: 1,
    });
  });
});

describe('FilterSidebar Question Bank category ordering', () => {
  it('orders categories alphabetically by displayed name', () => {
    const manifest: ManifestData = {
      ...SAMPLE_MANIFEST,
      disciplines: {
        UA: {
          disciplineCode: 'UA',
          disciplineName: 'Urinalysis',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
        BF: {
          disciplineCode: 'BF',
          disciplineName: 'Body Fluids',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
        CH: {
          disciplineCode: 'CH',
          disciplineName: 'Clinical Chemistry',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
        CG: {
          disciplineCode: 'CG',
          disciplineName: 'Cytogenetics',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
        BB: {
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
      },
      shards: [
        { ...SAMPLE_MANIFEST.shards[0], shardId: 'UA_01', disciplineCode: 'UA', disciplineName: 'Urinalysis', topicCode: 'UA_01', topicName: 'Urine' },
        { ...SAMPLE_MANIFEST.shards[0], shardId: 'BF_01', disciplineCode: 'BF', disciplineName: 'Body Fluids', topicCode: 'BF_01', topicName: 'CSF' },
        { ...SAMPLE_MANIFEST.shards[0], shardId: 'CH_01', disciplineCode: 'CH', disciplineName: 'Clinical Chemistry', topicCode: 'CH_01', topicName: 'Enzymes' },
        { ...SAMPLE_MANIFEST.shards[0], shardId: 'CG_01', disciplineCode: 'CG', disciplineName: 'Cytogenetics', topicCode: 'CG_01', topicName: 'Karyotype' },
        { ...SAMPLE_MANIFEST.shards[0], shardId: 'BB_01', disciplineCode: 'BB', disciplineName: 'Blood Banking', topicCode: 'BB_01', topicName: 'Products' },
      ],
    };

    renderSidebar({}, { manifest });

    const categoryButtons = screen
      .getAllByRole('button', { name: /^(Blood Banking|Body Fluids|Chemistry|Cytogenetics|Urinalysis)$/ })
      .map((btn) => btn.textContent?.trim());

    expect(categoryButtons).toEqual([
      'Blood Banking',
      'Body Fluids',
      'Chemistry',
      'Cytogenetics',
      'Urinalysis',
    ]);
  });
});

describe('FilterSidebar Certification filter', () => {
  const CERT_MANIFEST: ManifestData = {
    ...SAMPLE_MANIFEST,
    guidelines: ['MLS', 'MLT', 'BB', 'C', 'SBB', 'QLS'],
    shards: [
      {
        ...SAMPLE_MANIFEST.shards[0],
        shardId: 'BB_01',
        disciplineCode: 'BB',
        disciplineName: 'Blood Banking',
        topicCode: 'BB_01',
        topicName: 'Blood Products',
        guidelineHistogram: { MLS: 10, MLT: 8, BB: 10, SBB: 10 },
      },
      {
        ...SAMPLE_MANIFEST.shards[0],
        shardId: 'BB_06',
        disciplineCode: 'BB',
        disciplineName: 'Blood Banking',
        topicCode: 'BB_06',
        topicName: 'Laboratory Operations',
        guidelineHistogram: { BB: 5, SBB: 12 },
      },
      {
        ...SAMPLE_MANIFEST.shards[1],
        shardId: 'CH_01',
        disciplineCode: 'CH',
        disciplineName: 'Chemistry',
        topicCode: 'CH_01',
        topicName: 'Enzymes',
        guidelineHistogram: { MLS: 15, C: 15 },
      },
    ],
  };

  it('renders Certification above Question Bank, default expanded, with sections, acronym buttons, and full-name tooltips', () => {
    renderSidebar({}, { manifest: CERT_MANIFEST });

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Certification');
    expect(headings[1]).toBe('Discipline Topics');

    const certHeaderBtn = screen.getByRole('heading', { level: 2, name: 'Certification' }).closest('button');
    expect(certHeaderBtn).toHaveAttribute('aria-expanded', 'true');
    expect(certHeaderBtn).not.toBeDisabled();

    expect(screen.getByText('Generalist')).toBeInTheDocument();
    expect(screen.getByText('Scientist')).toBeInTheDocument();
    expect(screen.getByText('Specialist')).toBeInTheDocument();
    expect(screen.getByText('Qualification')).toBeInTheDocument();

    const mlsBtn = screen.getByRole('button', { name: 'MLS' });
    expect(mlsBtn).toHaveAttribute('aria-pressed', 'false');
    expect(mlsBtn).toHaveAttribute('title', 'Medical Laboratory Scientist (MLS)');
    expect(screen.getByRole('button', { name: 'SBB' })).toHaveAttribute(
      'title',
      'Specialist in Blood Banking (SBB)',
    );
    expect(screen.getByRole('button', { name: 'QLS' })).toHaveAttribute(
      'title',
      'Qualification in Laboratory Safety (QLS)',
    );
  });

  it('auto-selects matching Question Bank topics when a Certification is clicked and keeps disciplines collapsed', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar({}, { manifest: CERT_MANIFEST });

    await user.click(screen.getByRole('button', { name: 'MLS' }));

    expect(onUpdateFilters).toHaveBeenCalledWith({
      guidelines: ['MLS'],
      disciplines: [],
      topicCodes: ['BB_01', 'CH_01'],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });

    // Disciplines remain collapsed
    expect(screen.queryByText('Blood Products')).not.toBeInTheDocument();
    expect(screen.queryByText('Enzymes')).not.toBeInTheDocument();
  });

  it('enforces single-select when switching to another Certification', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar(
      { guidelines: ['MLS'], topicCodes: ['BB_01', 'CH_01'] },
      { manifest: CERT_MANIFEST },
    );

    expect(screen.getByRole('button', { name: 'MLS' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'SBB' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'SBB' }));

    expect(onUpdateFilters).toHaveBeenCalledWith({
      guidelines: ['SBB'],
      disciplines: [],
      topicCodes: ['BB_01', 'BB_06'],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  });

  it('clears both Certification and Question Bank selections when clicking the active Certification or Reset', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar(
      { guidelines: ['MLS'], topicCodes: ['BB_01', 'CH_01'] },
      { manifest: CERT_MANIFEST },
    );

    await user.click(screen.getByRole('button', { name: 'MLS' }));
    expect(onUpdateFilters).toHaveBeenLastCalledWith({
      guidelines: [],
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });

    const resetBtns = screen.getAllByRole('button', { name: /reset/i });
    await user.click(resetBtns[0]);
    expect(onUpdateFilters).toHaveBeenLastCalledWith({
      guidelines: [],
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  });

  it('clears the active Certification on any manual Question Bank edit or Question Bank Reset', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar(
      { guidelines: ['MLS'], topicCodes: ['BB_01', 'CH_01'] },
      { manifest: CERT_MANIFEST },
    );

    // Unchecking Chemistry clears guidelines
    await user.click(screen.getByRole('checkbox', { name: 'Select Chemistry' }));
    expect(onUpdateFilters).toHaveBeenLastCalledWith({
      guidelines: [],
      disciplines: [],
      topicCodes: ['BB_01'],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });

    // Clicking Question Bank Reset also clears guidelines
    const resetBtns = screen.getAllByRole('button', { name: /reset/i });
    await user.click(resetBtns[1]);
    expect(onUpdateFilters).toHaveBeenLastCalledWith({
      guidelines: [],
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
  });

  it('auto-collapses Certification on select, updates both card titles, and reverts titles while staying collapsed on Question Bank edits', async () => {
    const user = userEvent.setup();

    function ControlledSidebar() {
      const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
      return (
        <FilterSidebar
          manifest={CERT_MANIFEST}
          filters={filters}
          ascpPathFacets={[]}
          availableBloomLevels={null}
          bloomCounts={null}
          facetsLoading={false}
          onEnsureTopicFacets={vi.fn()}
          activeSemanticShards={[]}
          semanticPrompt=""
          semanticLoading={false}
          onUpdateFilters={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
          onResetFilters={vi.fn()}
          onOpenSemanticModal={vi.fn()}
          onSubmitSemanticPrompt={vi.fn()}
          onClearSemanticPrompt={vi.fn()}
        />
      );
    }

    render(<ControlledSidebar />);

    // Initially expanded with plain titles
    expect(
      screen.getByRole('heading', { level: 2, name: 'Certification' }).closest('button'),
    ).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Discipline Topics' })).toBeInTheDocument();

    // Select MLS -> auto-collapses Certification and updates both titles
    await user.click(screen.getByRole('button', { name: 'MLS' }));

    const certHeading = screen.getByRole('heading', { level: 2, name: 'Certification MLS' });
    expect(certHeading.closest('button')).toHaveAttribute('aria-expanded', 'false');
    expect(certHeading.querySelector('span.text-\\[var\\(--text-primary\\)\\]')?.textContent).toBe('MLS');
    expect(certHeading.querySelector('span[aria-hidden="true"].rounded-full')).toBeInTheDocument();

    const bankHeading = screen.getByRole('heading', { level: 2, name: 'MLS Discipline Topics' });
    expect(bankHeading.querySelector('span.text-\\[var\\(--text-primary\\)\\]')?.textContent).toBe('MLS');
    expect(bankHeading.querySelector('span[aria-hidden="true"].rounded-full')).toBeInTheDocument();

    // Two Reset buttons (Certification + Question Bank)
    expect(screen.getAllByRole('button', { name: /reset/i })).toHaveLength(2);

    // Manipulate Question Bank preselect -> reverts titles, removes Certification Reset, keeps Certification collapsed
    await user.click(screen.getByRole('checkbox', { name: 'Select Chemistry' }));

    const revertedCertBtn = screen
      .getByRole('heading', { level: 2, name: 'Certification' })
      .closest('button')!;
    expect(revertedCertBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('heading', { level: 2, name: 'Discipline Topics' })).toBeInTheDocument();
    // Only Question Bank Reset remains (Certification Reset cleared)
    expect(screen.getAllByRole('button', { name: /reset/i })).toHaveLength(1);

    // User can manually expand Certification again
    await user.click(revertedCertBtn);
    expect(revertedCertBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('styles partial-select checkboxes and +/- toggle buttons with cream outline matching partial pill counts', () => {
    renderSidebar(
      { guidelines: ['MLS'], topicCodes: ['BB_01', 'CH_01'] },
      { manifest: CERT_MANIFEST },
    );

    const bbCheckbox = screen.getByRole('checkbox', { name: 'Select Blood Banking' });
    expect(bbCheckbox).toHaveAttribute('aria-checked', 'mixed');
    expect(bbCheckbox.className).toContain('border-[#e5d3ba]');
    expect(bbCheckbox.className).toContain('bg-transparent');

    const bbToggleBtn = screen.getByRole('button', { name: 'Toggle Blood Banking subtopics' });
    expect(bbToggleBtn.className).toContain('border-[#e5d3ba]');
    expect(bbToggleBtn.className).toContain('bg-transparent');
  });

  it('places Certification above Keyword/Semantic Search in Search mode, prefixes search titles, preserves cert on Question Bank narrowing and Keyword Clear, and clears search on Certification Reset', async () => {
    const user = userEvent.setup();
    const onClearSemanticPrompt = vi.fn();

    function ControlledSearchSidebar() {
      const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
      return (
        <FilterSidebar
          manifest={CERT_MANIFEST}
          filters={filters}
          sidebarMode="search"
          searchFilters={filters}
          onUpdateSearchFilters={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
          ascpPathFacets={[]}
          availableBloomLevels={null}
          bloomCounts={null}
          facetsLoading={false}
          onEnsureTopicFacets={vi.fn()}
          activeSemanticShards={[]}
          semanticPrompt=""
          semanticLoading={false}
          onUpdateFilters={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
          onResetFilters={vi.fn()}
          onOpenSemanticModal={vi.fn()}
          onSubmitSemanticPrompt={vi.fn()}
          onClearSemanticPrompt={onClearSemanticPrompt}
        />
      );
    }

    render(<ControlledSearchSidebar />);

    // Certification is above Keyword Search and Semantic Search in Search mode
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Certification');
    expect(headings[1]).toBe('Keyword Search');
    expect(headings[2]).toBe('Semantic Search');
    expect(headings[3]).toBe('Discipline Topics');

    // Selecting MLS in Search mode auto-collapses Certification, keeps topicCodes empty, and prefixes titles
    await user.click(screen.getByRole('button', { name: 'MLS' }));

    expect(
      screen.getByRole('heading', { level: 2, name: 'Certification MLS' }).closest('button'),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Keyword Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Semantic Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Discipline Topics' })).toBeInTheDocument();

    // Run a keyword search -> Question Bank enables while MLS remains active
    const keywordInput = screen.getByLabelText('Keyword Search');
    await user.type(keywordInput, 'enzyme{Enter}');
    expect(
      screen.getByRole('heading', { level: 2, name: 'MLS Discipline Topics' }).closest('button'),
    ).not.toBeDisabled();

    // Narrowing in Question Bank keeps MLS active in Search mode
    await user.click(screen.getByRole('checkbox', { name: 'Select Chemistry' }));
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Keyword Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Discipline Topics' })).toBeInTheDocument();

    // Clicking Clear in Keyword Search preserves MLS
    await user.click(screen.getByRole('button', { name: /^Clear$/i }));
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Keyword Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'MLS Semantic Search' })).toBeInTheDocument();

    // Re-run keyword search, then click Reset on Certification -> clears both cert and active search
    await user.type(screen.getByLabelText('Keyword Search'), 'bilirubin{Enter}');
    expect((screen.getByLabelText('Keyword Search') as HTMLInputElement).value).toBe('bilirubin');

    const certResetBtn = screen.getAllByRole('button', { name: /reset/i })[0];
    await user.click(certResetBtn);

    expect((screen.getByLabelText('Keyword Search') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('heading', { level: 2, name: 'Certification' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Keyword Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Semantic Search' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Discipline Topics' })).toBeInTheDocument();
  });
});

describe('CollapsibleFilterCard header hit area', () => {
  it('toggles collapse when clicking the outer header band outside the title button', async () => {
    const user = userEvent.setup();
    renderSidebar();

    const bankBtn = screen
      .getByRole('heading', { level: 2, name: 'Discipline Topics' })
      .closest('button')!;
    const headerBand = bankBtn.parentElement!;

    expect(bankBtn).toHaveAttribute('aria-expanded', 'true');
    expect(headerBand.className).toContain('min-h-14');
    expect(headerBand.className).toContain('py-4');

    await user.click(headerBand);
    expect(bankBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(headerBand);
    expect(bankBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('toggles once without double-firing when clicking the inner title button', async () => {
    const user = userEvent.setup();
    renderSidebar();

    const bankBtn = screen
      .getByRole('heading', { level: 2, name: 'Discipline Topics' })
      .closest('button')!;

    expect(bankBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(bankBtn);
    expect(bankBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('resets without collapsing when clicking the Reset button in headerAction', async () => {
    const user = userEvent.setup();
    const { onUpdateFilters } = renderSidebar({
      disciplines: ['BB'],
      topicCodes: ['BB_01'],
      page: 2,
    });

    const bankBtn = screen
      .getByRole('heading', { level: 2, name: 'Discipline Topics' })
      .closest('button')!;
    expect(bankBtn).toHaveAttribute('aria-expanded', 'true');

    const resetBtn = screen.getByRole('button', { name: /reset/i });
    await user.click(resetBtn);

    expect(onUpdateFilters).toHaveBeenCalledWith({
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      subtopics: [],
      leafTopics: [],
      page: 1,
    });
    expect(bankBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('toggles collapse when clicking the non-interactive Semantic Search headerAction badge', async () => {
    const user = userEvent.setup();
    renderSidebar(
      {},
      {
        sidebarMode: 'search',
        activeSemanticShards: ['BB_01'],
      },
    );

    const semanticBtn = screen
      .getByRole('heading', { level: 2, name: 'Semantic Search' })
      .closest('button')!;
    const packBadge = screen.getByText('1 Pack');

    expect(semanticBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(packBadge);
    expect(semanticBtn).toHaveAttribute('aria-expanded', 'true');

    await user.click(packBadge);
    expect(semanticBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not expand a disabled filter card when clicking its header band', async () => {
    const user = userEvent.setup();
    renderSidebar();

    const difficultyBtn = screen
      .getByRole('heading', { level: 2, name: 'Difficulty' })
      .closest('button')!;
    const headerBand = difficultyBtn.parentElement!;

    expect(difficultyBtn).toBeDisabled();
    expect(difficultyBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(headerBand);
    expect(difficultyBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives all certification buttons uniform width matching the widest button', () => {
    const getBcrSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function mockRect(this: HTMLElement) {
        let width = 0;
        if (this.dataset?.certButton === 'true') {
          if (this.textContent === 'C') width = 32;
          else if (this.textContent === 'SCYM') width = 63.2;
          else width = 44;
        }
        return {
          width,
          height: 28,
          top: 0,
          left: 0,
          bottom: 28,
          right: width,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      });

    try {
      const { container } = renderSidebar();
      const certButtons = Array.from(
        container.querySelectorAll<HTMLButtonElement>('button[data-cert-button="true"]'),
      );
      expect(certButtons.length).toBeGreaterThan(0);
      for (const btn of certButtons) {
        expect(btn.className).toContain('min-w-[var(--cert-btn-width,4rem)]');
      }
      const certContainer = certButtons[0].closest('.space-y-2\\.5') as HTMLElement;
      expect(certContainer.style.getPropertyValue('--cert-btn-width')).toBe('64px');
    } finally {
      getBcrSpy.mockRestore();
    }
  });
});

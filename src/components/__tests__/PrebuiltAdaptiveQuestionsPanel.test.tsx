import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrebuiltAdaptiveQuestionsPanel } from '@/components/PrebuiltAdaptiveQuestionsPanel';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import { sampleDisciplineQuestions } from '@/lib/duckdb';
import type { ManifestData, QuestionRecord } from '@/types/question';

vi.mock('@/lib/duckdb', () => ({
  sampleDisciplineQuestions: vi.fn(),
  fetchQuestionsByIds: vi.fn(),
}));

const mockManifest: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-01-01T00:00:00.000Z',
  license: 'CC0-1.0',
  totalQuestions: 2000,
  questionsWithSiblings: 200,
  similarityThreshold: 0.85,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'f32',
  centroids: {
    path: 'centroids.bin',
    bytes: 100,
    sha256: 'abc',
    dtype: 'f32',
    dim: 384,
    shardOrder: ['BB_01'],
  },
  prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 100, sha256: 'abc', count: 1 },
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
    HE: {
      disciplineCode: 'HE',
      disciplineName: 'Hematology',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
    MI: {
      disciplineCode: 'MI',
      disciplineName: 'Microbiology',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
    IM: {
      disciplineCode: 'IM',
      disciplineName: 'Immunology',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
    LO: {
      disciplineCode: 'LO',
      disciplineName: 'Laboratory Operations',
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
    UA: {
      disciplineCode: 'UA',
      disciplineName: 'Urinalysis',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
  },
  shards: ['BB', 'CH', 'HE', 'MI', 'IM', 'LO', 'BF', 'UA'].map((code) => ({
    shardId: `${code}_01`,
    topicCode: `${code}_01`,
    topicName: `${code} Topic`,
    disciplineCode: code,
    disciplineName: code,
    questionCount: 250,
    parquet: { path: `topics/${code}_01.parquet`, bytes: 100, sha256: 'abc' },
    vectors: { path: `vectors/${code}_01.vec.bin`, bytes: 100, sha256: 'abc' },
    ids: { path: `ids/${code}_01.json`, bytes: 100, sha256: 'abc' },
    bloomHistogram: { RE: 50, UN: 100, AP: 75, AN: 25 },
    difficultyHistogram: { '3': 100, '4': 100, '5': 50 },
    questionTypeHistogram: { MC: 250 },
    topKeywords: ['test'],
  })),
  subsetTags: [],
  parseSummary: {},
};

const sampleBBQuestion: QuestionRecord = {
  id: 'bb-q-1',
  displayId: 'BB-001',
  disciplineCode: 'BB',
  disciplineName: 'Blood Banking',
  topicCode: 'BB_01',
  topicName: 'ABO Grouping',
  taxonomicCode: 'BB_01',
  ascpSubtopic: 'ABO',
  leafTopic: 'Forward and Reverse Grouping',
  ascpPath: 'Blood Banking > ABO',
  subsetTags: [],
  bloomLevel: 'AP',
  difficulty: 4,
  difficultyRationale: '',
  questionType: 'MC',
  objective: '',
  questionText: 'Which antibody is expected in a group A patient?',
  options: [
    { label: 'A', text: 'Anti-B', weight: 100, feedback: 'Correct' },
    { label: 'B', text: 'Anti-A', weight: 0, feedback: 'Incorrect' },
  ],
  hint: '',
  similarIds: [],
  sourceFiles: [],
};

describe('PrebuiltAdaptiveQuestionsPanel', () => {
  const [mlsPrebuilt] = buildBuiltinAdaptivePrebuilts(mockManifest);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sampleDisciplineQuestions).mockResolvedValue([sampleBBQuestion]);
  });

  it('renders read-only clone notice, omits removed header/badge/bar elements, and recalculates Pick counts across presetId changes', () => {
    const { rerender } = render(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={mlsPrebuilt}
        manifest={mockManifest}
        presetId="full"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onCloneStaticCopy={vi.fn()}
      />,
    );

    // Removed top header elements
    expect(screen.queryByText('Medical Laboratory Scientist (MLS)')).not.toBeInTheDocument();
    expect(screen.queryByText('Pre-Built')).not.toBeInTheDocument();
    expect(screen.queryByText('ASCP BOC')).not.toBeInTheDocument();
    expect(screen.queryByText('Adaptive')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Exam length preset' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Blueprint proportion bar')).not.toBeInTheDocument();

    // Updated read-only clone notice
    expect(screen.getByText(/cannot be modified directly/i)).toBeInTheDocument();
    expect(screen.getByText(/create an editable grouped quiz with the same/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Clone to My Quizzes/i })).toBeInTheDocument();

    const bbCard = document.querySelector('[data-discipline-pull-card="BB"]') as HTMLElement;
    expect(within(bbCard).getByText('Blood Banking')).toBeInTheDocument();
    expect(within(bbCard).getByText('Sample Qs')).toBeInTheDocument();
    expect(within(bbCard).queryByText('BB')).not.toBeInTheDocument();
    expect(within(bbCard).queryByText(/ASCP 17–22%/i)).not.toBeInTheDocument();
    expect(bbCard.textContent).toContain('Pick19of 250');

    rerender(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={mlsPrebuilt}
        manifest={mockManifest}
        presetId="half"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onCloneStaticCopy={vi.fn()}
      />,
    );
    expect(bbCard.textContent).toContain('Pick10of 250');

    rerender(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={mlsPrebuilt}
        manifest={mockManifest}
        presetId="quick"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onCloneStaticCopy={vi.fn()}
      />,
    );
    expect(bbCard.textContent).toContain('Pick5of 250');
  });

  it('filters Blueprint Pull-Group Cards by activeTopicFilter and lazy-loads sample questions on expand', async () => {
    const user = userEvent.setup();
    const onClearTopicFilter = vi.fn();

    render(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={mlsPrebuilt}
        manifest={mockManifest}
        presetId="full"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={{ key: 'disc:BB', label: 'Blood Banking' }}
        onClearTopicFilter={onClearTopicFilter}
        onReturnToBank={vi.fn()}
      />,
    );

    expect(document.querySelector('[data-discipline-pull-card="BB"]')).toBeInTheDocument();
    expect(document.querySelector('[data-discipline-pull-card="CH"]')).not.toBeInTheDocument();

    const bbCard = document.querySelector('[data-discipline-pull-card="BB"]') as HTMLElement;
    expect(sampleDisciplineQuestions).not.toHaveBeenCalled();

    await user.click(within(bbCard).getByRole('button', { name: /Blood Banking/i }));
    await waitFor(() => {
      expect(sampleDisciplineQuestions).toHaveBeenCalledWith(mockManifest, 'BB', 8, {
        guidelineCode: 'MLS',
        topicCodes: undefined,
      });
    });
    expect(await within(bbCard).findByText(/Which antibody is expected/i)).toBeInTheDocument();

    const addToQuizBtn = within(bbCard).getByRole('button', { name: /Add to Quiz/i });
    const variantsBtn = within(bbCard).getByRole('button', { name: /Variants\/Remix/i });
    expect(addToQuizBtn).toBeDisabled();
    expect(variantsBtn).toBeDisabled();

    await user.click(within(bbCard).getByRole('button', { name: /Shuffle sample/i }));
    await waitFor(() => {
      expect(sampleDisciplineQuestions).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole('button', { name: /Reset/i }));
    expect(onClearTopicFilter).toHaveBeenCalled();
  });

  it('renders Roman numeral prefixes on topic-based prebuilt cards even when filtered', () => {
    const topicManifest: ManifestData = {
      ...mockManifest,
      shards: [
        { ...mockManifest.shards[0], shardId: 'BB_01', topicCode: 'BB_01', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
        { ...mockManifest.shards[0], shardId: 'BB_02', topicCode: 'BB_02', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
        { ...mockManifest.shards[0], shardId: 'BB_03', topicCode: 'BB_03', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
        { ...mockManifest.shards[0], shardId: 'BB_04', topicCode: 'BB_04', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
        { ...mockManifest.shards[0], shardId: 'BB_05', topicCode: 'BB_05', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
        { ...mockManifest.shards[0], shardId: 'BB_06', topicCode: 'BB_06', disciplineCode: 'BB', guidelineHistogram: { BB: 100 } },
      ],
    };
    const bbPrebuilt = buildBuiltinAdaptivePrebuilts(topicManifest).find(
      (p) => p.id === 'ascp_bb_adaptive_cat',
    )!;

    const { rerender } = render(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={bbPrebuilt}
        manifest={topicManifest}
        presetId="full"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
      />,
    );

    expect(screen.getByText('I | Blood Products')).toBeInTheDocument();
    expect(screen.getByText('II | Blood Group Systems')).toBeInTheDocument();
    expect(screen.getByText('VI | Laboratory Operations')).toBeInTheDocument();

    rerender(
      <PrebuiltAdaptiveQuestionsPanel
        prebuilt={bbPrebuilt}
        manifest={topicManifest}
        presetId="full"
        onSelectPresetId={vi.fn()}
        activeTopicFilter={{ key: 'disc:BB_02', label: 'Blood Group Systems' }}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
      />,
    );

    expect(screen.queryByText('I | Blood Products')).not.toBeInTheDocument();
    expect(screen.getByText('II | Blood Group Systems')).toBeInTheDocument();
  });
});

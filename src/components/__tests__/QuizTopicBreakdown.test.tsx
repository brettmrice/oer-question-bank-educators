import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  buildQuizTopicTree,
  questionMatchesTopicFilter,
  QuizReturnCard,
  QuizTopicBreakdown,
} from '@/components/QuizTopicBreakdown';
import {
  buildAdaptiveStructureScopeItems,
  buildStructureScopeItems,
} from '@/components/QuizStructuresPanel';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import type { QuizStructure } from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

function makeQuestion(
  id: string,
  overrides: Partial<QuestionRecord> = {},
): QuestionRecord {
  return {
    id,
    displayId: id.toUpperCase(),
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE_02',
    topicName: 'Disease States',
    taxonomicCode: 'HE_02-A-01',
    ascpSubtopic: 'Anemias',
    leafTopic: 'Iron Deficiency Anemia',
    ascpPath: 'Hematology > Disease States > Anemias > Iron Deficiency Anemia',
    subsetTags: [],
    bloomLevel: 'AP',
    difficulty: 5,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: `Stem for ${id}`,
    options: [],
    hint: '',
    similarIds: [],
    sourceFiles: [],
    ...overrides,
  };
}

const SAMPLE_QUIZ_QUESTIONS: QuestionRecord[] = [
  makeQuestion('q-he-1'),
  makeQuestion('q-he-2', {
    ascpSubtopic: 'Hemoglobinopathies',
    leafTopic: 'Sickle Cell Disease',
    ascpPath: 'Hematology > Disease States > Hemoglobinopathies > Sickle Cell Disease',
  }),
  makeQuestion('q-bb-1', {
    disciplineCode: 'BB',
    disciplineName: 'Blood Banking',
    topicCode: 'BB_01',
    topicName: 'Blood Products',
    ascpSubtopic: 'Red Blood Cells',
    leafTopic: 'Storage',
    ascpPath: 'Blood Banking > Blood Products > Red Blood Cells > Storage',
  }),
  makeQuestion('q-ua-1', {
    disciplineCode: 'UA',
    disciplineName: 'Urinalysis',
    topicCode: 'UA_01',
    topicName: 'Urinalysis',
    ascpSubtopic: 'Microscopic Exam',
    leafTopic: 'Hyaline Casts',
    ascpPath: 'Urinalysis > Urinalysis > Microscopic Exam > Hyaline Casts',
  }),
];

describe('QuizTopicBreakdown', () => {
  it('builds a tree of only present categories/intermediates/leaves sorted by MLS discipline order', () => {
    const tree = buildQuizTopicTree(SAMPLE_QUIZ_QUESTIONS);
    expect(tree.map((c) => `${c.code}:${c.count}`)).toEqual(['BB:1', 'UA:1', 'HE:2']);

    // Deduplicates single-shard redundant Urinalysis > Urinalysis prefix
    expect(tree[1].children[0].label).toBe('Microscopic Exam');
    expect(tree[1].children[0].children[0].label).toBe('Hyaline Casts');

    // Only present nodes exist (e.g. Chemistry is absent)
    expect(tree.find((c) => c.code === 'CH')).toBeUndefined();
  });

  it('defaults expanded to leaves, renders zero checkboxes, and places pill counts only at category and leaf levels', () => {
    render(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={null}
        onToggleFilter={vi.fn()}
      />,
    );

    const card = screen.getByLabelText('Quiz Topic Breakdown');
    // No checkboxes anywhere
    expect(within(card).queryAllByRole('checkbox')).toHaveLength(0);

    // Default expanded all the way down to leaf topics
    expect(within(card).getByRole('button', { name: 'Iron Deficiency Anemia' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Sickle Cell Disease' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Storage' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Hyaline Casts' })).toBeInTheDocument();

    // Intermediate nodes (Disease States, Blood Products, Red Blood Cells, Microscopic Exam)
    // must have a toggle button and NO pill count
    const diseaseStatesRow = within(card)
      .getByRole('button', { name: 'Disease States' })
      .closest('.flex.items-center.justify-between') as HTMLElement;
    expect(within(diseaseStatesRow).getByRole('button', { name: 'Toggle Disease States' })).toBeInTheDocument();
    expect(within(diseaseStatesRow).queryByText('2')).not.toBeInTheDocument();

    // Top category row HAS a pill count and toggle button
    const hemaRow = within(card)
      .getByRole('button', { name: 'Hematology' })
      .closest('.flex.items-center.justify-between') as HTMLElement;
    expect(within(hemaRow).getByText('2')).toBeInTheDocument();
    expect(within(hemaRow).getByRole('button', { name: 'Toggle Hematology subtopics' })).toBeInTheDocument();

    // Leaf row HAS a pill count and NO toggle button
    const idaRow = within(card)
      .getByRole('button', { name: 'Iron Deficiency Anemia' })
      .closest('.flex.items-center.justify-between') as HTMLElement;
    expect(within(idaRow).getByText('1')).toBeInTheDocument();
    expect(within(idaRow).queryByRole('button', { name: /Toggle/i })).not.toBeInTheDocument();
  });

  it('toggles expand/collapse independently from single-select topic filtering and supports Reset', async () => {
    const user = userEvent.setup();
    const onToggleFilter = vi.fn();

    const { rerender } = render(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={null}
        onToggleFilter={onToggleFilter}
      />,
    );

    // Collapse Disease States -> leaves collapse without triggering filter
    await user.click(screen.getByRole('button', { name: 'Toggle Disease States' }));
    expect(onToggleFilter).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Iron Deficiency Anemia' })).not.toBeInTheDocument();

    // Expand Disease States back
    await user.click(screen.getByRole('button', { name: 'Toggle Disease States' }));
    expect(screen.getByRole('button', { name: 'Iron Deficiency Anemia' })).toBeInTheDocument();

    // Click intermediate label -> triggers single-select filter
    await user.click(screen.getByRole('button', { name: 'Disease States' }));
    expect(onToggleFilter).toHaveBeenCalledWith({
      key: 'path:HE::Disease States',
      label: 'Disease States',
    });

    // Re-render with activeFilter -> clicking again or clicking Reset clears filter
    rerender(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={{ key: 'path:HE::Disease States', label: 'Disease States' }}
        onToggleFilter={onToggleFilter}
      />,
    );

    expect(screen.getByRole('button', { name: 'Disease States' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Disease States' }));
    expect(onToggleFilter).toHaveBeenLastCalledWith(null);

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onToggleFilter).toHaveBeenLastCalledWith(null);
  });

  it('matches questions accurately for category, intermediate, and leaf filter keys', () => {
    expect(
      SAMPLE_QUIZ_QUESTIONS.filter((q) => questionMatchesTopicFilter(q, 'disc:HE')).map((q) => q.id),
    ).toEqual(['q-he-1', 'q-he-2']);

    expect(
      SAMPLE_QUIZ_QUESTIONS.filter((q) =>
        questionMatchesTopicFilter(q, 'path:HE::Disease States'),
      ).map((q) => q.id),
    ).toEqual(['q-he-1', 'q-he-2']);

    expect(
      SAMPLE_QUIZ_QUESTIONS.filter((q) =>
        questionMatchesTopicFilter(
          q,
          'path:HE::Disease States > Hemoglobinopathies > Sickle Cell Disease',
        ),
      ).map((q) => q.id),
    ).toEqual(['q-he-2']);
  });

  it('renders Topics and Structure folder tabs at equal width with bottom fillets, preserving activeFilter across tab switches', async () => {
    const user = userEvent.setup();
    const onToggleFilter = vi.fn();

    render(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={{ key: 'disc:HE', label: 'Hematology' }}
        onToggleFilter={onToggleFilter}
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Quiz breakdown views' });
    expect(tablist).toHaveClass('grid-cols-2');

    const topicsTab = screen.getByRole('tab', { name: 'Topics' });
    const structuresTab = screen.getByRole('tab', { name: 'Structure' });
    expect(topicsTab).toHaveAttribute('aria-selected', 'true');
    expect(structuresTab).toHaveAttribute('aria-selected', 'false');
    expect(topicsTab).not.toHaveClass('transition-colors');
    expect(structuresTab).not.toHaveClass('transition-colors');
    expect(topicsTab).toHaveClass('py-2', 'bg-[var(--bg-surface)]');
    expect(structuresTab).toHaveClass(
      'py-[7px]',
      'border-[var(--border-color)]',
      'border-b-0',
      'bg-[var(--bg-primary)]',
    );
    expect(topicsTab.querySelectorAll('svg')).toHaveLength(2);
    expect(structuresTab.querySelectorAll('svg')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();

    // Switch to Structure tab -> Reset is hidden, activeFilter is NOT cleared, fillets and recessed styling swap
    await user.click(structuresTab);
    expect(structuresTab).toHaveAttribute('aria-selected', 'true');
    expect(topicsTab).toHaveAttribute('aria-selected', 'false');
    expect(structuresTab).toHaveClass('py-2', 'bg-[var(--bg-surface)]');
    expect(topicsTab).toHaveClass(
      'py-[7px]',
      'border-[var(--border-color)]',
      'border-b-0',
      'bg-[var(--bg-primary)]',
    );
    expect(topicsTab.querySelectorAll('svg')).toHaveLength(0);
    expect(structuresTab.querySelectorAll('svg')).toHaveLength(2);
    expect(onToggleFilter).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();

    // Overall card is expanded by default with Top-Level Topics, Bloom, and Difficulty column charts
    expect(screen.getByText('Overall')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Top-Level Topics (%) column chart' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: "Bloom's Taxonomy (%) column chart" })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Difficulty Level (%) column chart' })).toBeInTheDocument();
    // Single questionType ('MC') and no manifest -> Question Type chart is hidden
    expect(screen.queryByRole('img', { name: 'Question Type (%) column chart' })).not.toBeInTheDocument();

    // Switch back to Topics -> Reset is still there
    await user.click(topicsTab);
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });

  it('shows Question Type distribution when multiple types exist and renders collapsed Section/Group cards with pool-weighted Overall stats', async () => {
    const user = userEvent.setup();
    const questions: QuestionRecord[] = [
      makeQuestion('q1', { disciplineCode: 'BB', disciplineName: 'Blood Banking', bloomLevel: 'RE', difficulty: 2, questionType: 'MC' }),
      makeQuestion('q2', { disciplineCode: 'HE', disciplineName: 'Hematology', bloomLevel: 'AP', difficulty: 6, questionType: 'MS' }),
      makeQuestion('q3', { disciplineCode: 'HE', disciplineName: 'Hematology', bloomLevel: 'AN', difficulty: 8, questionType: 'MC' }),
    ];
    const structure: QuizStructure = {
      items: [
        {
          type: 'section',
          id: 'sec-1',
          title: 'Core Section',
          items: [
            { type: 'question', questionId: 'q1' },
            {
              type: 'group',
              id: 'grp-1',
              title: 'Heme Pool',
              pickCount: 1,
              questionIds: ['q2', 'q3'],
            },
          ],
        },
      ],
    };

    const scopes = buildStructureScopeItems(questions, structure);
    expect(scopes.map((s) => `${s.key}:${s.badgeText}`)).toEqual([
      'overall:2 / 3',
      'section:sec-1:2 / 3',
      'group:grp-1:1 / 2',
    ]);
    // Overall: q1 (BB, w=1) + q2 (HE, w=0.5) + q3 (HE, w=0.5) => BB 50%, HE 50%
    expect(scopes[0].distributions.topics.map((t) => `${t.label}:${t.pct}`)).toEqual([
      'BB:50',
      'HE:50',
    ]);
    // Group: equal weight inside the group => 100% HE, 50% AP / 50% AN
    expect(scopes[2].distributions.bloom.filter((b) => b.pct > 0).map((b) => `${b.label}:${b.pct}`)).toEqual([
      'AP:50',
      'AN:50',
    ]);

    const manifest = {
      shards: [{ questionTypeHistogram: { MC: 10, MS: 2 } }],
    } as unknown as ManifestData;

    render(
      <QuizTopicBreakdown
        quizId="quiz-2"
        questions={questions}
        structure={structure}
        manifest={manifest}
        activeFilter={null}
        onToggleFilter={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Structure' }));

    // Overall is expanded; Question Type chart is visible
    expect(screen.getByRole('img', { name: 'Question Type (%) column chart' })).toBeInTheDocument();

    // Section and Group cards are collapsed by default
    const secToggle = screen.getByRole('button', { name: 'Toggle Core Section distributions' });
    const grpToggle = screen.getByRole('button', { name: 'Toggle Heme Pool distributions' });
    expect(secToggle).toHaveAttribute('aria-expanded', 'false');
    expect(grpToggle).toHaveAttribute('aria-expanded', 'false');

    // Expand Heme Pool -> shows its own charts
    await user.click(grpToggle);
    expect(grpToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('img', { name: 'Top-Level Topics (%) column chart' })).toHaveLength(2);
  });
});

describe('QuizReturnCard', () => {
  it('waits until ready + 1s, pulses cream border in sync with chevron nudges, and decays 3 -> 2 -> 1 pulses across entries', () => {
    vi.useFakeTimers();
    try {
      const onReturn = vi.fn();
      const { container, rerender } = render(
        <QuizReturnCard onReturn={onReturn} cueSeq={1} isActive={true} ready={false} />,
      );

      const getCard = () => container.firstElementChild as HTMLElement;
      const getButton = () => screen.getByRole('button', { name: /Return/i });
      const getIcon = () => getButton().querySelector('svg') as SVGElement;

      // While not ready (still loading / sliding in), nothing pulses even after >1s
      expect(getButton()).toBe(getCard());
      expect(getButton()).toHaveClass('w-full', 'h-[58px]', 'return-card');
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(getCard()).not.toHaveAttribute('data-return-cue');
      expect(getCard()).not.toHaveClass('animate-return-border-pulse');

      // Once ready, waits 1000ms before starting 3 pulses (3 * 950ms = 2850ms)
      rerender(<QuizReturnCard onReturn={onReturn} cueSeq={1} isActive={true} ready={true} />);
      act(() => {
        vi.advanceTimersByTime(999);
      });
      expect(getCard()).not.toHaveAttribute('data-return-cue');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(getCard()).toHaveAttribute('data-return-cue', 'active');
      expect(getCard()).not.toHaveClass('bg-[var(--cream-surface)]');
      expect(getCard()).toHaveClass('animate-return-border-pulse');
      expect(getCard().style.animationIterationCount).toBe('3');
      expect(getIcon()).toHaveClass('animate-return-chevron-nudge');
      expect(getIcon().style.animationIterationCount).toBe('3');

      act(() => {
        vi.advanceTimersByTime(2849);
      });
      expect(getCard()).toHaveAttribute('data-return-cue', 'active');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(getCard()).not.toHaveAttribute('data-return-cue');
      expect(getCard()).not.toHaveClass('animate-return-border-pulse');
      expect(getIcon()).not.toHaveClass('animate-return-chevron-nudge');

      // 2nd entry: 1000ms delay + 2 pulses (2 * 950ms = 1900ms)
      rerender(<QuizReturnCard onReturn={onReturn} cueSeq={2} isActive={true} ready={true} />);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(getCard()).toHaveAttribute('data-return-cue', 'active');
      expect(getCard().style.animationIterationCount).toBe('2');
      expect(getIcon().style.animationIterationCount).toBe('2');

      act(() => {
        vi.advanceTimersByTime(1900);
      });
      expect(getCard()).not.toHaveAttribute('data-return-cue');

      // 3rd+ entry: 1000ms delay + 1 pulse (1 * 950ms = 950ms)
      rerender(<QuizReturnCard onReturn={onReturn} cueSeq={3} isActive={true} ready={true} />);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(getCard()).toHaveAttribute('data-return-cue', 'active');
      expect(getCard().style.animationIterationCount).toBe('1');
      expect(getIcon().style.animationIterationCount).toBe('1');

      act(() => {
        vi.advanceTimersByTime(950);
      });
      expect(getCard()).not.toHaveAttribute('data-return-cue');

      // 5th entry: still capped at 1 pulse
      rerender(<QuizReturnCard onReturn={onReturn} cueSeq={5} isActive={true} ready={true} />);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(getCard()).toHaveAttribute('data-return-cue', 'active');
      expect(getCard().style.animationIterationCount).toBe('1');
      expect(getIcon().style.animationIterationCount).toBe('1');

      fireEvent.click(getButton());
      expect(onReturn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('wires return-card hover class and return-chevron-hover wrapper around the chevron', () => {
    const { container } = render(
      <QuizReturnCard onReturn={vi.fn()} cueSeq={1} isActive={true} ready={true} />,
    );

    const card = container.firstElementChild as HTMLElement;
    const icon = screen.getByRole('button', { name: /Return/i }).querySelector('svg') as SVGElement;
    const hoverWrapper = icon.parentElement as HTMLElement;

    expect(card).toHaveClass('return-card');
    expect(hoverWrapper).toHaveClass('return-chevron-hover');
  });

  it('renders adaptive Pre-Built discipline percentages, live relative counts, and Structure calibration', async () => {
    const user = userEvent.setup();
    const onToggleFilter = vi.fn();
    const adaptivePrebuilt = {
      id: 'ascp_mls_adaptive_cat',
      title: 'Medical Laboratory Scientist',
      description: 'Adaptive CAT',
      author: 'MLS',
      license: 'CC0-1.0',
      tags: ['Pre-Built', 'ASCP BOC', 'Adaptive'],
      questionIds: [],
      questionCount: 100,
      disciplineCounts: { BB: 500, CH: 500 },
      bloomCounts: { RE: 200, UN: 400, AP: 300, AN: 100 },
      avgDifficulty: 4.1,
      estimatedMinutes: 150,
      adaptiveConfig: {
        engine: 'rasch-1pl-eap' as const,
        cutDifficulty: 4.5,
        passingScore: 400,
        scaleSlope: 140,
        allowedDisciplines: ['BB', 'CH'],
        disciplineWeights: [
          { disciplineCode: 'BB', targetPct: 50, minPct: 45, maxPct: 55 },
          { disciplineCode: 'CH', targetPct: 50, minPct: 45, maxPct: 55 },
        ],
        presets: [
          { id: 'full' as const, label: 'Full', questionCount: 100, timeLimitMinutes: 150, description: '' },
        ],
        defaultPresetId: 'full' as const,
        defaultMode: 'exam' as const,
        topKRandomization: 8,
        poolQuestionCount: 1000,
        shardCount: 2,
      },
    };
    const manifest = {
      disciplines: {
        BB: { disciplineCode: 'BB', disciplineName: 'Blood Banking', blueprintWeights: {}, totalMappedTopics: 1, level2Topics: {} },
        CH: { disciplineCode: 'CH', disciplineName: 'Chemistry', blueprintWeights: {}, totalMappedTopics: 1, level2Topics: {} },
      },
      shards: [
        { disciplineCode: 'BB', difficultyHistogram: { '4': 500 } },
        { disciplineCode: 'CH', difficultyHistogram: { '5': 500 } },
      ],
    } as unknown as ManifestData;

    render(
      <QuizTopicBreakdown
        quizId="ascp_mls_adaptive_cat"
        questions={[]}
        manifest={manifest}
        activeFilter={null}
        onToggleFilter={onToggleFilter}
        adaptivePrebuilt={adaptivePrebuilt}
        adaptiveQuestionCount={50}
      />,
    );

    expect(screen.getByText('Blood Banking')).toBeInTheDocument();
    expect(screen.getAllByText('50% · 25 Qs')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Blood Banking' }));
    expect(onToggleFilter).toHaveBeenCalledWith({ key: 'disc:BB', label: 'Blood Banking' });

    await user.click(screen.getByRole('tab', { name: 'Structure' }));
    expect(screen.queryByText('Adaptive Calibration')).not.toBeInTheDocument();
    expect(screen.getByText('Overall')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    const topicsChart = screen.getByRole('img', { name: 'Top-Level Topics (%) column chart' });
    const bloomChart = screen.getByRole('img', { name: "Bloom's Taxonomy (%) column chart" });
    const diffChart = screen.getByRole('img', { name: 'Difficulty Level (%) column chart' });
    expect(topicsChart).toBeInTheDocument();
    expect(bloomChart).toBeInTheDocument();
    expect(diffChart).toBeInTheDocument();
    expect(topicsChart.querySelector('.gap-1\\.5')).toBeInTheDocument();
    expect(bloomChart.querySelector('.gap-1\\.5')).toBeInTheDocument();
    expect(diffChart.querySelector('.gap-1\\.5')).toBeInTheDocument();
    expect(topicsChart.querySelector('.bg-indigo-500')).toBeInTheDocument();
    expect(diffChart.querySelector('.bg-indigo-500')).toBeInTheDocument();
    expect(topicsChart.querySelector('.max-w-\\[18px\\]')).not.toBeInTheDocument();
  });

  it('uses Roman numeral bar labels in blueprint order for topic-based prebuilts and discipline codes for MLS', () => {
    const manifest = {
      disciplines: {},
      shards: [
        ...['BB', 'CH', 'HE', 'MI', 'IM', 'LO', 'BF', 'UA'].map((code) => ({
          shardId: `${code}_01`,
          topicCode: `${code}_01`,
          topicName: `${code} Topic`,
          disciplineCode: code,
          disciplineName: code,
          questionCount: 100,
          bloomHistogram: { RE: 25, UN: 25, AP: 25, AN: 25 },
          difficultyHistogram: { '3': 50, '4': 50 },
          questionTypeHistogram: { MC: 100 },
          guidelineHistogram: { MLS: 100 },
        })),
        ...['MI_01', 'MI_02', 'MI_03', 'MI_07', 'MI_08'].map((tc) => ({
          shardId: tc,
          topicCode: tc,
          topicName: tc,
          disciplineCode: 'MI',
          disciplineName: 'Microbiology',
          questionCount: 100,
          bloomHistogram: { RE: 25, UN: 25, AP: 25, AN: 25 },
          difficultyHistogram: { '3': 50, '4': 50 },
          questionTypeHistogram: { MC: 100 },
          guidelineHistogram: { M: 100 },
        })),
      ],
    } as unknown as ManifestData;

    const prebuilts = buildBuiltinAdaptivePrebuilts(manifest);
    const mPrebuilt = prebuilts.find((p) => p.id === 'ascp_m_adaptive_cat')!;
    const mlsPrebuilt = prebuilts.find((p) => p.id === 'ascp_mls_adaptive_cat')!;

    const [mScope] = buildAdaptiveStructureScopeItems(mPrebuilt, manifest, 100);
    expect(mScope.distributions.topics.map((t) => t.key)).toEqual([
      'MI_01',
      'MI_02',
      'MI_OTHER',
      'MI_07',
      'MI_08',
    ]);
    expect(mScope.distributions.topics.map((t) => t.label)).toEqual(['I', 'II', 'III', 'IV', 'V']);
    expect(mScope.distributions.topics[0].tooltipLabel).toBe('I | Preanalytic Procedures');
    expect(mScope.distributions.topics[2].tooltipLabel).toBe(
      'III | Mycobacteriology, Virology, Parasitology & Mycology',
    );

    const [mlsScope] = buildAdaptiveStructureScopeItems(mlsPrebuilt, manifest, 100);
    expect(mlsScope.distributions.topics.map((t) => t.label)).toEqual([
      'BB',
      'UA',
      'BF',
      'CH',
      'HE',
      'IM',
      'MI',
      'LO',
    ]);
  });

  it('pins expanded category headers with sticky positioning and opaque background while scrolling', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={null}
        onToggleFilter={vi.fn()}
      />,
    );

    const hemaHeader = screen
      .getByRole('button', { name: 'Hematology' })
      .closest('.flex.items-center.justify-between') as HTMLElement;
    const stickyWrapper = hemaHeader.parentElement as HTMLElement;

    expect(stickyWrapper).toHaveClass(
      'sticky',
      'top-0',
      'z-20',
      '-mx-px',
      '-mt-px',
      'bg-[var(--bg-surface)]',
    );
    expect(hemaHeader).toHaveClass(
      'rounded-t-lg',
      'border',
      'border-[var(--border-color)]',
      'bg-[var(--bg-primary)]',
    );
    expect(hemaHeader).not.toHaveClass('rounded-lg');

    // Collapsing removes sticky pinning and switches back to rounded-lg
    await user.click(screen.getByRole('button', { name: 'Toggle Hematology subtopics' }));
    expect(stickyWrapper).not.toHaveClass('sticky', 'top-0', 'z-20');
    expect(hemaHeader).not.toHaveClass('rounded-t-lg');
    expect(hemaHeader).toHaveClass('rounded-lg', 'bg-[var(--bg-primary)]');

    // Expanding and selecting keeps opaque bg-[var(--bg-primary)] alongside the selected tint
    await user.click(screen.getByRole('button', { name: 'Toggle Hematology subtopics' }));
    rerender(
      <QuizTopicBreakdown
        quizId="quiz-1"
        questions={SAMPLE_QUIZ_QUESTIONS}
        activeFilter={{ key: 'disc:HE', label: 'Hematology' }}
        onToggleFilter={vi.fn()}
      />,
    );

    expect(stickyWrapper).toHaveClass('sticky', 'top-0', 'z-20');
    expect(hemaHeader).toHaveClass(
      'rounded-t-lg',
      'border',
      'bg-[var(--bg-primary)]',
      '[background-image:linear-gradient(var(--cream-surface-soft),var(--cream-surface-soft))]',
    );
  });

  it('populates TOPICS and STRUCTURE tabs for dynamic pool-backed groups and triggers discipline filtering', async () => {
    const user = userEvent.setup();
    const onToggleFilter = vi.fn();

    const poolManifest = {
      version: '1',
      generatedAt: '2026-01-01T00:00:00Z',
      license: 'CC-BY-4.0',
      totalQuestions: 1000,
      questionsWithSiblings: 0,
      similarityThreshold: 0.9,
      embeddingModel: 'test',
      sourceEmbeddingModel: 'test',
      embeddingDim: 16,
      vectorQuantization: 'int8',
      centroids: { path: '', bytes: 0, sha256: '', dtype: 'float32', dim: 16, shardOrder: [] },
      prebuiltCatalog: { path: '', bytes: 0, sha256: '', count: 0 },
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
          topicCode: 'BB_01',
          topicName: 'Blood Products',
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          questionCount: 400,
          parquet: { path: '', bytes: 0, sha256: '' },
          vectors: { path: '', bytes: 0, sha256: '' },
          ids: { path: '', bytes: 0, sha256: '' },
          bloomHistogram: { RE: 100, UN: 200, AP: 100, AN: 0 },
          difficultyHistogram: { '3': 200, '5': 200 },
          questionTypeHistogram: { MC: 400 },
          topKeywords: [],
        },
        {
          shardId: 'CH_01',
          topicCode: 'CH_01',
          topicName: 'Electrolytes',
          disciplineCode: 'CH',
          disciplineName: 'Chemistry',
          questionCount: 600,
          parquet: { path: '', bytes: 0, sha256: '' },
          vectors: { path: '', bytes: 0, sha256: '' },
          ids: { path: '', bytes: 0, sha256: '' },
          bloomHistogram: { RE: 300, UN: 0, AP: 300, AN: 0 },
          difficultyHistogram: { '4': 600 },
          questionTypeHistogram: { MC: 600 },
          topKeywords: [],
        },
      ],
      subsetTags: [],
      parseSummary: {},
    } as unknown as ManifestData;

    const poolStructure: QuizStructure = {
      items: [
        {
          type: 'group',
          id: 'grp-bb',
          title: 'Blood Banking',
          pickCount: 19,
          points: 1,
          questionIds: [],
          poolQuery: { disciplineCode: 'BB', cachedPoolCount: 400 },
        },
        {
          type: 'group',
          id: 'grp-ch',
          title: 'Chemistry',
          pickCount: 19,
          points: 1,
          questionIds: [],
          poolQuery: { disciplineCode: 'CH', cachedPoolCount: 600 },
        },
      ],
    };

    render(
      <QuizTopicBreakdown
        quizId="quiz-pool"
        questions={[]}
        structure={poolStructure}
        manifest={poolManifest}
        activeFilter={null}
        onToggleFilter={onToggleFilter}
      />,
    );

    const card = screen.getByLabelText('Quiz Topic Breakdown');
    expect(within(card).queryByText(/No quiz questions yet/i)).not.toBeInTheDocument();

    const bbBtn = within(card).getByRole('button', { name: 'Blood Banking' });
    const chBtn = within(card).getByRole('button', { name: 'Chemistry' });
    expect(bbBtn).toBeInTheDocument();
    expect(chBtn).toBeInTheDocument();

    expect(within(card).getByText('19 / 400')).toBeInTheDocument();
    expect(within(card).getByText('19 / 600')).toBeInTheDocument();

    await user.click(bbBtn);
    expect(onToggleFilter).toHaveBeenCalledWith({ key: 'disc:BB', label: 'Blood Banking' });

    // Switch to STRUCTURE tab and verify Overall + Group cards render with distributions
    await user.click(within(card).getByRole('tab', { name: 'Structure' }));
    const overallCard = card.querySelector('[data-structure-card="overall"]') as HTMLElement;
    const bbGroupCard = card.querySelector('[data-structure-card="group:grp-bb"]') as HTMLElement;
    const chGroupCard = card.querySelector('[data-structure-card="group:grp-ch"]') as HTMLElement;

    expect(overallCard).toBeInTheDocument();
    expect(within(overallCard).getByText('38 / 1,000')).toBeInTheDocument();
    expect(bbGroupCard).toBeInTheDocument();
    expect(within(bbGroupCard).getByText('Pick 19 of 400')).toBeInTheDocument();
    expect(chGroupCard).toBeInTheDocument();
    expect(within(chGroupCard).getByText('Pick 19 of 600')).toBeInTheDocument();
  });

  it('combines fixed questions and pool-backed groups in hybrid quizzes across TOPICS and STRUCTURE', () => {
    const manifest = {
      version: '1',
      generatedAt: '2026-01-01T00:00:00Z',
      license: 'CC-BY-4.0',
      totalQuestions: 500,
      questionsWithSiblings: 0,
      similarityThreshold: 0.9,
      embeddingModel: 'test',
      sourceEmbeddingModel: 'test',
      embeddingDim: 16,
      vectorQuantization: 'int8',
      centroids: { path: '', bytes: 0, sha256: '', dtype: 'float32', dim: 16, shardOrder: [] },
      prebuiltCatalog: { path: '', bytes: 0, sha256: '', count: 0 },
      disciplines: {
        BB: {
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
      },
      shards: [
        {
          shardId: 'BB_01',
          topicCode: 'BB_01',
          topicName: 'Blood Products',
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          questionCount: 500,
          parquet: { path: '', bytes: 0, sha256: '' },
          vectors: { path: '', bytes: 0, sha256: '' },
          ids: { path: '', bytes: 0, sha256: '' },
          bloomHistogram: { RE: 250, UN: 250, AP: 0, AN: 0 },
          difficultyHistogram: { '3': 500 },
          questionTypeHistogram: { MC: 500 },
          topKeywords: [],
        },
      ],
      subsetTags: [],
      parseSummary: {},
    } as unknown as ManifestData;

    const fixedBb = makeQuestion('q-bb-fixed', {
      disciplineCode: 'BB',
      disciplineName: 'Blood Banking',
      topicCode: 'BB_01',
      topicName: 'Blood Products',
      ascpSubtopic: 'Red Blood Cells',
      leafTopic: 'Storage',
      ascpPath: 'Blood Banking > Blood Products > Red Blood Cells > Storage',
      bloomLevel: 'AP',
      difficulty: 6,
    });

    const hybridStructure: QuizStructure = {
      items: [
        { type: 'question', questionId: 'q-bb-fixed' },
        {
          type: 'group',
          id: 'grp-bb-pool',
          title: 'Blood Banking Pool',
          pickCount: 9,
          points: 1,
          questionIds: [],
          poolQuery: { disciplineCode: 'BB', cachedPoolCount: 500 },
        },
      ],
    };

    const tree = buildQuizTopicTree([fixedBb], hybridStructure, manifest);
    expect(tree).toHaveLength(1);
    expect(tree[0].code).toBe('BB');
    expect(tree[0].count).toBe(10);
    expect(tree[0].poolCount).toBe(501);

    const scopes = buildStructureScopeItems([fixedBb], hybridStructure, manifest);
    expect(scopes[0].badgeText).toBe('10 / 501');
    expect(scopes[0].distributions.topics[0].count).toBe(10);
    expect(scopes[1].key).toBe('group:grp-bb-pool');
    expect(scopes[1].badgeText).toBe('9 / 500');
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuestionCard } from '@/components/QuestionCard';
import { buildCompactHeaderSteps } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

const SAMPLE_QUESTION: QuestionRecord = {
  id: 'q_abc123def456',
  displayId: 'BB_01-AN-0001',
  disciplineCode: 'BB',
  disciplineName: 'Blood Banking',
  topicCode: 'BB_01',
  topicName: 'Blood Products',
  taxonomicCode: 'BB_01-A-01',
  ascpSubtopic: 'Donors',
  leafTopic: 'Qualification',
  ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
  subsetTags: ['Core_Pool', 'A1_EE-A1'],
  bloomLevel: 'AN',
  difficulty: 6,
  difficultyRationale: 'Requires correlating athletic physiology with donor standards.',
  questionType: 'MC',
  objective: 'Evaluate asymptomatic bradycardia in conditioned donors.',
  questionText: 'An asymptomatic marathon runner presents with a regular pulse of 46 bpm. What action is required?',
  options: [
    {
      label: 'A',
      text: 'Permanent deferral',
      weight: 0,
      feedback: 'Incorrect: Sinus bradycardia in an athlete is physiological.',
    },
    {
      label: 'B',
      text: 'Qualify upon medical director approval',
      weight: 100,
      feedback: 'Correct: Conditioned athletes with pulse <50 bpm may qualify with sign-off.',
    },
  ],
  hint: 'Consider high vagal tone in conditioned athletes.',
  similarIds: ['q_111222333444'],
  sourceFiles: ['BB/BB_01/BB_01-Blood-Products_MC_AN.md'],
};

const VARIANT_QUESTION: QuestionRecord = {
  ...SAMPLE_QUESTION,
  id: 'q_111222333444',
  displayId: 'BB_01-AN-0002',
  difficulty: 7,
  questionText: 'A conditioned cyclist has a resting pulse of 44 bpm and feels well. What is the next step?',
};

describe('QuestionCard', () => {
  it('renders header bloom/difficulty, removes metadata aside, and switches variants with slide direction', async () => {
    const user = userEvent.setup();
    const onLoadVariants = vi.fn().mockResolvedValue([VARIANT_QUESTION]);

    const { container } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={true}
        onLoadVariants={onLoadVariants}
      />,
    );

    expect(screen.getByText(/BLOOM: Analyze \| DIFFICULTY: 6 \/ 10/)).toBeInTheDocument();
    expect(screen.getByText(/An asymptomatic marathon runner/)).toBeInTheDocument();
    expect(screen.getByText('Qualify upon medical director approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Suggest\/Discuss/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Metadata/i })).not.toBeInTheDocument();
    expect(container.querySelector('aside')).not.toBeInTheDocument();

    const variantBtn = screen.getByRole('button', { name: /Variants\/Remix \(2\)/i });
    await user.click(variantBtn);

    expect(onLoadVariants).toHaveBeenCalledWith(SAMPLE_QUESTION);
    const v2Btn = await screen.findByRole('button', { name: 'V2' });
    expect(v2Btn).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /\+ Remix/i })).toBeInTheDocument();

    await user.click(v2Btn);
    expect(screen.getByText(/A conditioned cyclist/)).toBeInTheDocument();
    expect(screen.getByText(/BLOOM: Analyze \| DIFFICULTY: 7 \/ 10/)).toBeInTheDocument();
    expect(container.querySelector('.animate-slide-in-right')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'V1' }));
    expect(screen.getByText(/An asymptomatic marathon runner/)).toBeInTheDocument();
    expect(container.querySelector('.animate-slide-in-left')).toBeInTheDocument();
  });

  it('keeps correct radial visible when feedback is hidden, toggles per-card feedback, and syncs with globalReveal', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
      />,
    );

    expect(screen.getByLabelText('Correct answer')).toBeInTheDocument();
    expect(screen.queryByText(/Conditioned athletes with pulse <50 bpm/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Evaluate asymptomatic bradycardia in conditioned donors\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/Consider high vagal tone/)).not.toBeInTheDocument();

    const feedbackBtn = screen.getByRole('button', { name: /Show feedback/i });
    await user.click(feedbackBtn);

    expect(screen.getByText(/Conditioned athletes with pulse <50 bpm/)).toBeInTheDocument();
    expect(screen.getByText(/Evaluate asymptomatic bradycardia in conditioned donors\./)).toBeInTheDocument();
    expect(screen.getByText(/Consider high vagal tone/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Hide feedback/i }));
    expect(screen.queryByText(/Evaluate asymptomatic bradycardia in conditioned donors\./)).not.toBeInTheDocument();

    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={true}
      />,
    );
    expect(screen.getByText(/Consider high vagal tone/)).toBeInTheDocument();
    expect(screen.getByText(/Evaluate asymptomatic bradycardia in conditioned donors\./)).toBeInTheDocument();
  });

  it('keeps Variants/Remix clickable when similarIds is empty, shows R1 for local remixes, and triggers onOpenRemix', async () => {
    const user = userEvent.setup();
    const onOpenRemix = vi.fn();
    const soloQuestion: QuestionRecord = { ...SAMPLE_QUESTION, similarIds: [] };
    const localRemixRecord = {
      id: 'remix_1',
      parentQuestionId: soloQuestion.id,
      remixedFromId: soloQuestion.id,
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
      question: {
        ...soloQuestion,
        id: 'remix_1',
        displayId: 'BB_01-AN-0001-REMIX',
        questionText: 'Remixed donor bradycardia stem for local quiz.',
      },
    };

    render(
      <QuestionCard
        question={soloQuestion}
        globalReveal={false}
        localRemixes={[localRemixRecord]}
        onOpenRemix={onOpenRemix}
      />,
    );

    const variantBtn = screen.getByRole('button', { name: /Variants\/Remix \(2\)/i });
    expect(variantBtn).not.toBeDisabled();
    await user.click(variantBtn);

    const r1Btn = screen.getByRole('button', { name: 'R1' });
    await user.click(r1Btn);
    expect(screen.getByText(/Remixed donor bradycardia stem for local quiz\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /\+ Remix/i }));
    expect(onOpenRemix).toHaveBeenCalledWith(localRemixRecord.question, soloQuestion.id);
  });

  it('uses selectedVariantIds to scope displayed variants while keeping local remixes', async () => {
    const user = userEvent.setup();
    const multiVariantQuestion: QuestionRecord = {
      ...SAMPLE_QUESTION,
      similarIds: ['q_in_selection', 'q_out_of_selection'],
    };
    const inSelectionSibling: QuestionRecord = {
      ...SAMPLE_QUESTION,
      id: 'q_in_selection',
      displayId: 'BB_01-AN-0002',
      questionText: 'In-selection variant stem.',
      similarIds: [SAMPLE_QUESTION.id],
    };
    const outOfSelectionSibling: QuestionRecord = {
      ...SAMPLE_QUESTION,
      id: 'q_out_of_selection',
      displayId: 'BB_01-AN-0003',
      questionText: 'Out-of-selection variant stem.',
      similarIds: [SAMPLE_QUESTION.id],
    };
    const localRemixRecord = {
      id: 'remix_scoped_1',
      parentQuestionId: multiVariantQuestion.id,
      remixedFromId: multiVariantQuestion.id,
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
      question: {
        ...multiVariantQuestion,
        id: 'remix_scoped_1',
        displayId: 'BB_01-AN-0001-REMIX',
        questionText: 'Scoped remix stem.',
      },
    };

    render(
      <QuestionCard
        question={multiVariantQuestion}
        globalReveal={false}
        selectedVariantIds={['q_in_selection']}
        localRemixes={[localRemixRecord]}
        onLoadVariants={async () => [inSelectionSibling, outOfSelectionSibling]}
      />,
    );

    const variantBtn = screen.getByRole('button', { name: /Variants\/Remix \(3\)/i });
    await user.click(variantBtn);

    expect(screen.getByRole('button', { name: 'V1' })).toBeInTheDocument();
    const v2Btn = await screen.findByRole('button', { name: 'V2' });
    expect(v2Btn).not.toBeDisabled();
    expect(screen.queryByRole('button', { name: 'V3' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'R1' })).toBeInTheDocument();

    await user.click(v2Btn);
    expect(screen.getByText(/In-selection variant stem\./)).toBeInTheDocument();
    expect(screen.queryByText(/Out-of-selection variant stem\./)).not.toBeInTheDocument();
  });

  it('shows trash icon and removes from active quiz when In [Quiz] button is clicked', async () => {
    const user = userEvent.setup();
    const onRemoveFromQuiz = vi.fn();
    const activeQuiz = {
      id: 'quiz_1',
      name: 'Midterm 1',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[activeQuiz]}
        activeQuizId="quiz_1"
        onRemoveFromQuiz={onRemoveFromQuiz}
      />,
    );

    const removeBtn = screen.getByRole('button', {
      name: /Remove BB_01-AN-0001 from Midterm 1/i,
    });
    expect(removeBtn).not.toBeDisabled();
    expect(removeBtn).toHaveTextContent('In Use');
    expect(removeBtn.querySelectorAll('svg')).toHaveLength(2);
    expect(screen.queryByText(/Added to/i)).not.toBeInTheDocument();

    await user.click(removeBtn);
    expect(onRemoveFromQuiz).toHaveBeenCalledWith('quiz_1', SAMPLE_QUESTION.id);
  });

  it('shows Add to Quiz when not in the active quiz', () => {
    const activeQuiz = {
      id: 'quiz_1',
      name: 'Midterm 1',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[activeQuiz]}
        activeQuizId="quiz_1"
      />,
    );

    expect(screen.getByRole('button', { name: /Add to Quiz/i })).toBeInTheDocument();
    expect(screen.queryByText(/Added to/i)).not.toBeInTheDocument();
  });

  it('applies focus emphasis when isFocused is true and dims when isFocused is false', () => {
    const { container, rerender } = render(
      <QuestionCard question={SAMPLE_QUESTION} globalReveal={false} isFocused={true} />,
    );

    const focusedCard = container.querySelector('[data-focused="true"]');
    expect(focusedCard).not.toBeNull();
    expect(focusedCard?.className).toContain('ring-[3px]');
    expect(focusedCard?.className).toContain('shadow-md');

    rerender(<QuestionCard question={SAMPLE_QUESTION} globalReveal={false} isFocused={false} />);

    const dimmedCard = container.querySelector('[data-focused="false"]');
    expect(dimmedCard).not.toBeNull();
    expect(dimmedCard?.className).toContain('opacity-65');
    expect(dimmedCard?.className).toContain('hover:border-indigo-400');
    expect(dimmedCard?.className).toContain('hover:ring-indigo-500/25');
    expect(dimmedCard?.className).not.toContain('hover:border-[var(--cream-border)]');
  });

  it('shows Reveal All when feedback is visible and toggles global reveal', async () => {
    const user = userEvent.setup();
    const onToggleGlobalReveal = vi.fn();
    const { rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        onToggleGlobalReveal={onToggleGlobalReveal}
      />,
    );

    expect(
      screen.queryByRole('button', { name: /Reveal feedback for all questions/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show feedback/i }));

    const revealAllBtn = screen.getByRole('button', {
      name: /Reveal feedback for all questions/i,
    });
    expect(revealAllBtn).toBeInTheDocument();
    await user.click(revealAllBtn);
    expect(onToggleGlobalReveal).toHaveBeenCalledTimes(1);

    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={true}
        onToggleGlobalReveal={onToggleGlobalReveal}
      />,
    );

    const hideAllBtn = screen.getByRole('button', {
      name: /Hide feedback for all questions/i,
    });
    expect(hideAllBtn).toBeInTheDocument();
    await user.click(hideAllBtn);
    expect(onToggleGlobalReveal).toHaveBeenCalledTimes(2);
  });

  it('strips leading "Clinical " from the ASCP breadcrumb', () => {
    render(
      <QuestionCard
        question={{
          ...SAMPLE_QUESTION,
          ascpPath: 'Clinical Chemistry > General Chemistry > Carbohydrates > Properties',
        }}
        globalReveal={false}
      />,
    );

    expect(
      screen.getByText('Chemistry > General Chemistry > Carbohydrates > Properties'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Clinical Chemistry > General Chemistry > Carbohydrates > Properties'),
    ).not.toBeInTheDocument();
  });

  it('builds progressive header compaction steps preserving the leaf and compacting bloom/difficulty', () => {
    const steps = buildCompactHeaderSteps(
      'Clinical Microbiology > Preanalytic Procedures > Specimen Processing, Media Selection, and Staining Procedures > Digestion Decontamination',
      'MI',
      'Analyze',
      'AN',
      3,
    );

    expect(steps).toEqual([
      {
        breadcrumb:
          'Microbiology > Preanalytic Procedures > Specimen Processing, Media Selection, and Staining Procedures > Digestion Decontamination',
        meta: 'BLOOM: Analyze | DIFFICULTY: 3 / 10',
      },
      {
        breadcrumb: 'Microbiology > Preanalytic Procedures > ... > Digestion Decontamination',
        meta: 'BLOOM: Analyze | DIFFICULTY: 3 / 10',
      },
      {
        breadcrumb: 'Microbiology > ... > Digestion Decontamination',
        meta: 'BLOOM: Analyze | DIFFICULTY: 3 / 10',
      },
      {
        breadcrumb: 'Microbiology > ... > Digestion Decontamination',
        meta: 'BL: AN | DIFF: 3 / 10',
      },
      {
        breadcrumb: 'MI > ... > Digestion Decontamination',
        meta: 'BL: AN | DIFF: 3 / 10',
      },
      {
        breadcrumb: 'MI > ... > Digestion Decontamination',
        meta: 'AN | 3 / 10',
      },
    ]);
  });

  it('compacts QuestionCard header based on row width and wraps at ultra-narrow widths to keep leaf visible', () => {
    const origGetBCR = HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect = function () {
      return {
        width: 420,
        height: 20,
        top: 0,
        left: 0,
        right: 420,
        bottom: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    };

    try {
      const { rerender } = render(
        <QuestionCard
          question={{
            ...SAMPLE_QUESTION,
            disciplineCode: 'MI',
            ascpPath:
              'Clinical Microbiology > Preanalytic Procedures > Specimen Processing > Digestion Decontamination',
          }}
          globalReveal={false}
        />,
      );

      expect(screen.getByText('MI > ... > Digestion Decontamination')).toBeInTheDocument();
      expect(screen.getByText('BL: AN | DIFF: 6 / 10')).toBeInTheDocument();

      HTMLElement.prototype.getBoundingClientRect = function () {
        return {
          width: 180,
          height: 20,
          top: 0,
          left: 0,
          right: 180,
          bottom: 20,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      };

      rerender(
        <QuestionCard
          question={{
            ...SAMPLE_QUESTION,
            id: 'q_narrow_test',
            disciplineCode: 'MI',
            ascpPath:
              'Clinical Microbiology > Preanalytic Procedures > Specimen Processing > Digestion Decontamination',
          }}
          globalReveal={false}
        />,
      );

      const leafEl = screen.getByText('MI > ... > Digestion Decontamination');
      expect(leafEl).toBeInTheDocument();
      expect(leafEl).not.toHaveClass('truncate');
      expect(screen.getByText('AN | 6 / 10')).toBeInTheDocument();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origGetBCR;
    }
  });

  it('renders optional quizPosition bar with plain-text question number, Move Up/Down buttons, and highlight styling', async () => {
    const user = userEvent.setup();
    const onMoveUp = vi.fn();
    const onMoveDown = vi.fn();

    const { container, rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizPosition={{
          index: 0,
          total: 2,
          onMoveUp,
          onMoveDown,
        }}
      />,
    );

    const numEl = screen.getByText('1');
    expect(numEl).toBeInTheDocument();
    expect(numEl.tagName).toBe('SPAN');
    expect(numEl).toHaveClass('text-base', 'font-semibold', 'tabular-nums', 'text-[var(--text-primary)]');
    expect(numEl.className).not.toContain('bg-indigo-50');
    expect(numEl.className).not.toContain('border');
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    const upBtn = screen.getByRole('button', { name: 'Move question #1 up' });
    const downBtn = screen.getByRole('button', { name: 'Move question #1 down' });
    expect(upBtn).toBeDisabled();
    expect(downBtn).not.toBeDisabled();

    await user.click(downBtn);
    expect(onMoveDown).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-highlighted="true"]')).toBeNull();

    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        isHighlighted={true}
        quizPosition={{
          index: 1,
          total: 2,
          onMoveUp,
          onMoveDown,
        }}
      />,
    );

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.queryByText('#2')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move question #2 up' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move question #2 down' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Move question #2 up' }));
    expect(onMoveUp).toHaveBeenCalledTimes(1);
    const highlighted = container.querySelector('[data-highlighted="true"]') as HTMLElement;
    expect(highlighted).toBeInTheDocument();
    expect(highlighted.className).toContain('border-indigo-500');
    expect(highlighted.className).not.toContain('bg-[var(--cream-surface-soft)]');

    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        isHighlighted={false}
        highlightFadeMs={800}
        quizPosition={{
          index: 1,
          total: 2,
          onMoveUp,
          onMoveDown,
        }}
      />,
    );

    expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
    const fading = container.querySelector('[data-highlight-fading="true"]') as HTMLElement;
    expect(fading).toBeInTheDocument();
    expect(fading.style.transitionDuration).toBe('800ms');
    expect(fading.className).toContain('ring-indigo-500/0');
  });

  it('hides everything below the question stem when collapsed, keeps full opacity when unfocused, and toggles via header button', async () => {
    const user = userEvent.setup();
    const onToggleCollapsed = vi.fn();

    const { container, rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={true}
        isFocused={false}
        collapsed={true}
        onToggleCollapsed={onToggleCollapsed}
        quizzes={[
          {
            id: 'quiz-1',
            name: 'Donor Quiz',
            description: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            questionIds: [SAMPLE_QUESTION.id],
            customPoints: {},
          },
        ]}
        activeQuizId="quiz-1"
        mark={{
          questionId: SAMPLE_QUESTION.id,
          rating: 'good',
          personalNote: 'Double check donor pulse threshold',
          bookmarkedAt: '2026-01-01T00:00:00.000Z',
        }}
        onUpdateMark={vi.fn()}
        quizPosition={{
          index: 0,
          total: 2,
          onMoveUp: vi.fn(),
          onMoveDown: vi.fn(),
        }}
      />,
    );

    const card = container.querySelector('[data-collapsed="true"]');
    expect(card).not.toBeNull();
    expect(card?.className).not.toContain('opacity-65');

    // Visible above and including the question stem
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move question #1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move question #1 down' })).not.toBeDisabled();
    expect(screen.getByText(/BLOOM: Analyze \| DIFFICULTY: 6 \/ 10/)).toBeInTheDocument();
    expect(screen.getByText(/An asymptomatic marathon runner/)).toBeInTheDocument();

    // Everything below the stem is hidden even when globalReveal={true}
    expect(screen.queryByText('Permanent deferral')).not.toBeInTheDocument();
    expect(screen.queryByText('Qualify upon medical director approval')).not.toBeInTheDocument();
    expect(screen.queryByText(/Evaluate asymptomatic bradycardia/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Consider high vagal tone/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /feedback/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Suggest\/Discuss/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Variants\/Remix/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Added to/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Double check donor pulse threshold/)).not.toBeInTheDocument();

    const expandBtn = screen.getByRole('button', { name: 'Expand question #1' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandBtn);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);

    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={true}
        isFocused={false}
        collapsed={false}
        onToggleCollapsed={onToggleCollapsed}
        quizzes={[
          {
            id: 'quiz-1',
            name: 'Donor Quiz',
            description: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            questionIds: [SAMPLE_QUESTION.id],
            customPoints: {},
          },
        ]}
        activeQuizId="quiz-1"
        mark={{
          questionId: SAMPLE_QUESTION.id,
          rating: 'good',
          personalNote: 'Double check donor pulse threshold',
          bookmarkedAt: '2026-01-01T00:00:00.000Z',
        }}
        onUpdateMark={vi.fn()}
        quizPosition={{
          index: 0,
          total: 2,
          onMoveUp: vi.fn(),
          onMoveDown: vi.fn(),
        }}
      />,
    );

    expect(container.querySelector('[data-collapsed="true"]')).toBeNull();
    const collapseBtn = screen.getByRole('button', { name: 'Collapse question #1' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Qualify upon medical director approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hide feedback/i })).toBeInTheDocument();
  });

  it('toggles collapse/expand on non-button card clicks, highlights on non-button hover, and ignores interactive controls, pop-in panels, and text selections', async () => {
    const user = userEvent.setup();
    const onToggleCollapsed = vi.fn();
    const onMoveDown = vi.fn();
    const onUpdateMark = vi.fn();

    const { container, rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        collapsed={true}
        onToggleCollapsed={onToggleCollapsed}
        onUpdateMark={onUpdateMark}
        quizPosition={{
          index: 0,
          total: 2,
          onMoveUp: vi.fn(),
          onMoveDown,
        }}
      />,
    );

    const card = container.querySelector('[data-collapsed="true"]') as HTMLElement;
    const stem = screen.getByText(/An asymptomatic marathon runner/);
    const moveDownBtn = screen.getByRole('button', { name: 'Move question #1 down' });
    const expandBtn = screen.getByRole('button', { name: 'Expand question #1' });

    // Hovering non-button space sets surface hover cue, uses indigo card hover border/ring, and keeps Expand button's cream highlight
    fireEvent.mouseOver(stem);
    expect(card).toHaveAttribute('data-surface-hovered', 'true');
    expect(card.className).toContain('cursor-pointer');
    expect(card.className).toContain('hover:border-indigo-400');
    expect(card.className).toContain('hover:ring-indigo-500/25');
    expect(card.className).not.toContain('border-[var(--cream-border)]');
    expect(card.className).not.toContain('bg-[var(--cream-surface-soft)]');
    expect(expandBtn.className.split(/\s+/)).toContain('bg-[var(--cream-surface-soft)]');

    // Moving onto a button clears the surface hover cue
    fireEvent.mouseOver(moveDownBtn);
    expect(card).not.toHaveAttribute('data-surface-hovered');

    fireEvent.mouseOver(stem);
    expect(card).toHaveAttribute('data-surface-hovered', 'true');
    fireEvent.mouseLeave(card);
    expect(card).not.toHaveAttribute('data-surface-hovered');

    // Clicking Move Down does NOT toggle collapse; clicking stem or Expand button calls once each
    await user.click(moveDownBtn);
    expect(onMoveDown).toHaveBeenCalledTimes(1);
    expect(onToggleCollapsed).not.toHaveBeenCalled();

    await user.click(stem);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);

    await user.click(expandBtn);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);

    // Rerender expanded: clicking non-button space above footer collapses, while footer/below and buttons do not
    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        collapsed={false}
        onToggleCollapsed={onToggleCollapsed}
        onUpdateMark={onUpdateMark}
        quizzes={[
          {
            id: 'quiz-1',
            name: 'Donor Quiz',
            description: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            questionIds: [SAMPLE_QUESTION.id],
            customPoints: {},
          },
        ]}
        activeQuizId="quiz-1"
        quizPosition={{
          index: 0,
          total: 2,
          onMoveUp: vi.fn(),
          onMoveDown,
        }}
      />,
    );

    const expandedCard = container.querySelector('.p-5') as HTMLElement;
    const collapseBtn = screen.getByRole('button', { name: 'Collapse question #1' });
    const feedbackBtn = screen.getByRole('button', { name: /Show feedback/i });
    const actionFooter = feedbackBtn.closest('.border-t') as HTMLElement;
    expect(actionFooter).not.toBeNull();

    // Hovering option area above Action Footer sets surface hover and highlights Collapse button
    const optionText = screen.getByText('Qualify upon medical director approval');
    fireEvent.mouseOver(optionText);
    expect(expandedCard).toHaveAttribute('data-surface-hovered', 'true');
    expect(expandedCard.className).toContain('cursor-pointer');
    expect(collapseBtn.className.split(/\s+/)).toContain('bg-[var(--cream-surface-soft)]');

    // Hovering and clicking non-button whitespace in Action Footer clears hover cue and does NOT collapse
    fireEvent.mouseOver(actionFooter);
    expect(expandedCard).not.toHaveAttribute('data-surface-hovered');
    expect(expandedCard.className).not.toContain('cursor-pointer');
    expect(collapseBtn.className.split(/\s+/)).not.toContain('bg-[var(--cream-surface-soft)]');
    fireEvent.click(actionFooter);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);

    await user.click(feedbackBtn);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);

    // Open Mark panel and click inside its non-button container -> should NOT collapse
    await user.click(screen.getByRole('button', { name: /Mark question/i }));
    const noteBtn = screen.getByRole('button', { name: /Notes/i });
    const markPanel = noteBtn.closest('[data-no-card-toggle="true"]') as HTMLElement;
    expect(markPanel).not.toBeNull();
    fireEvent.click(markPanel);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);

    // Open Variants panel and click inside its non-button container -> should NOT collapse
    await user.click(screen.getByRole('button', { name: /Variants\/Remix/i }));
    const remixBtn = screen.getByRole('button', { name: /\+ Remix/i });
    const variantsPanel = remixBtn.closest('[data-no-card-toggle="true"]') as HTMLElement;
    expect(variantsPanel).not.toBeNull();
    fireEvent.click(variantsPanel);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);

    // Active text selection suppresses card-surface collapse click
    const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'marathon runner',
    } as Selection);
    await user.click(optionText);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);
    selectionSpy.mockRestore();

    // Clicking non-button space on expanded card above Action Footer (stem or option text) collapses it
    await user.click(optionText);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(3);
  });

  it('does not add card-surface hover or click affordances when onToggleCollapsed is omitted', () => {
    const { container } = render(
      <QuestionCard question={SAMPLE_QUESTION} globalReveal={false} />,
    );

    const card = container.firstElementChild as HTMLElement;
    const stem = screen.getByText(/An asymptomatic marathon runner/);
    fireEvent.mouseOver(stem);
    expect(card).not.toHaveAttribute('data-surface-hovered');
    expect(card.className).not.toContain('cursor-pointer');
  });

  it('closes an open quiz dropdown when clicking non-button space inside the card without collapsing, suppresses hover cues while open, and still lets buttons activate', async () => {
    const user = userEvent.setup();
    const onToggleCollapsed = vi.fn();
    const onAddToQuiz = vi.fn();

    const quizzes = [
      {
        id: 'quiz-1',
        name: 'Donor Quiz',
        description: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        questionIds: [SAMPLE_QUESTION.id],
        customPoints: {},
      },
      {
        id: 'quiz-2',
        name: 'Second Quiz',
        description: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        questionIds: [],
        customPoints: {},
      },
    ];

    const { container } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        collapsed={false}
        onToggleCollapsed={onToggleCollapsed}
        quizzes={quizzes}
        activeQuizId="quiz-1"
        onAddToQuiz={onAddToQuiz}
        quizPosition={{
          index: 0,
          total: 1,
        }}
      />,
    );

    const card = container.firstElementChild as HTMLElement;
    const stem = screen.getByText(/An asymptomatic marathon runner/);
    const collapseBtn = screen.getByRole('button', { name: 'Collapse question #1' });
    const dropdownTrigger = screen.getByRole('button', {
      name: `Add ${SAMPLE_QUESTION.displayId} to another quiz`,
    });

    await user.click(dropdownTrigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Hovering non-button space while dropdown is open suppresses pointer cursor & Collapse button highlight
    fireEvent.mouseOver(stem);
    expect(card).not.toHaveAttribute('data-surface-hovered');
    expect(card.className).not.toContain('cursor-pointer');
    expect(collapseBtn.className.split(/\s+/)).not.toContain('bg-[var(--cream-surface-soft)]');

    // Clicking non-button space inside card closes dropdown WITHOUT collapsing card
    await user.click(stem);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onToggleCollapsed).not.toHaveBeenCalled();

    // Clicking non-button space a second time (now closed) collapses card
    await user.click(stem);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);

    // Re-open dropdown and click an interactive button inside card -> closes dropdown AND activates button
    await user.click(dropdownTrigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show feedback/i }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Conditioned athletes with pulse <50 bpm/),
    ).toBeInTheDocument();
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it('targets sections and groups directly from the Add to Quiz split dropdown and renders custom slot labels and selection checkbox', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onToggleSelected = vi.fn();

    const structuredQuiz = {
      id: 'quiz-struct',
      name: 'Structured Quiz',
      description: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      questionIds: [],
      customPoints: {},
      structure: {
        items: [
          {
            type: 'section' as const,
            id: 'sec_bb',
            title: 'Blood Bank',
            items: [
              {
                type: 'group' as const,
                id: 'grp_donor',
                title: 'Donor Pool',
                pickCount: 1,
                questionIds: [],
              },
            ],
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[structuredQuiz]}
        activeQuizId="quiz-struct"
        onAddToQuiz={onAddToQuiz}
        quizPosition={{
          index: 0,
          total: 1,
          label: '3a',
          selected: false,
          onToggleSelected,
        }}
      />,
    );

    expect(screen.getByText('3a')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Select question #3a/i }));
    expect(onToggleSelected).toHaveBeenCalledTimes(1);

    const dropdownTrigger = screen.getByRole('button', {
      name: `Add ${SAMPLE_QUESTION.displayId} to another quiz`,
    });
    await user.click(dropdownTrigger);
    await user.click(screen.getByRole('option', { name: /Structured Quiz/i }));
    await user.click(screen.getByText(/Pool #—: Donor Pool/i));

    expect(onAddToQuiz).toHaveBeenCalledWith('quiz-struct', SAMPLE_QUESTION.id, {
      sectionId: 'sec_bb',
      groupId: 'grp_donor',
    });
  });

  it('does not fall back to quizzes[0] when activeQuizId is null, shows general In Use without trash, and opens dropdown', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onRemoveFromQuiz = vi.fn();
    const existingQuiz = {
      id: 'quiz_1',
      name: 'Midterm 1',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[existingQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
        onRemoveFromQuiz={onRemoveFromQuiz}
      />,
    );

    const inUseBtn = screen.getByRole('button', {
      name: `${SAMPLE_QUESTION.displayId} is used in: Midterm 1`,
    });
    expect(inUseBtn).toHaveTextContent('In Use');
    expect(inUseBtn).toHaveAttribute('title', 'Used in: Midterm 1');
    expect(inUseBtn.querySelectorAll('svg')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Add to Quiz/i })).not.toBeInTheDocument();

    // Clicking general In Use opens the dropdown instead of removing directly
    await user.click(inUseBtn);
    expect(onRemoveFromQuiz).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('Midterm 1')).toBeInTheDocument();
  });

  it('opens/toggles the quiz dropdown on Add to Quiz click when no quiz is active and quizzes exist, and auto-creates only when no quizzes exist', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onQuickCreateAndAdd = vi.fn();
    const existingQuiz = {
      id: 'quiz_1',
      name: 'Midterm 1',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
    };

    const { rerender } = render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[existingQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
        onQuickCreateAndAdd={onQuickCreateAndAdd}
      />,
    );

    const addBtn = screen.getByRole('button', { name: /Add to Quiz/i });

    // Clicking Add to Quiz when no quiz is active opens the dropdown instead of auto-creating
    await user.click(addBtn);
    expect(onQuickCreateAndAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('Midterm 1')).toBeInTheDocument();

    // Clicking Add to Quiz again closes it cleanly
    await user.click(addBtn);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Re-open via Add to Quiz and select the quiz
    await user.click(addBtn);
    await user.click(screen.getByText('Midterm 1'));
    expect(onAddToQuiz).toHaveBeenCalledTimes(1);
    expect(onAddToQuiz).toHaveBeenCalledWith('quiz_1', SAMPLE_QUESTION.id, undefined);
    expect(onQuickCreateAndAdd).not.toHaveBeenCalled();

    // When no quizzes exist at all, Add to Quiz still auto-creates
    rerender(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
        onQuickCreateAndAdd={onQuickCreateAndAdd}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Add to Quiz/i }));
    expect(onQuickCreateAndAdd).toHaveBeenCalledTimes(1);
    expect(onQuickCreateAndAdd).toHaveBeenCalledWith(SAMPLE_QUESTION.id);
  });

  it('recognizes dynamic pool membership in dropdown, expands on click, and blocks adding', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const mlsQuiz = {
      id: 'quiz_mls',
      name: 'Medical Laboratory Scientist (MLS)',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_bb',
            title: 'Blood Banking',
            pickCount: 19,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB' },
          },
          {
            type: 'group' as const,
            id: 'grp_ch',
            title: 'Chemistry',
            pickCount: 19,
            questionIds: [],
            poolQuery: { disciplineCode: 'CH' },
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[mlsQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
      />,
    );

    const poolBtn = screen.getByRole('button', {
      name: `${SAMPLE_QUESTION.displayId} is in a dynamic pool in: Medical Laboratory Scientist (MLS)`,
    });
    expect(poolBtn).toHaveTextContent('In Pool');
    expect(poolBtn).toHaveAttribute(
      'title',
      'Included in a dynamic pool in: Medical Laboratory Scientist (MLS)',
    );
    expect(poolBtn.querySelectorAll('svg')).toHaveLength(1);

    await user.click(poolBtn);
    const quizOption = screen.getByRole('option', {
      name: /Medical Laboratory Scientist \(MLS\)/i,
    });
    expect(quizOption).toHaveAttribute('aria-selected', 'true');
    // Collapsed by default: pool rows are not visible yet
    expect(screen.queryByText(/Pool #1–19: Blood Banking/i)).not.toBeInTheDocument();

    // Clicking the quiz row expands it without closing the dropdown
    await user.click(quizOption);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.queryByText('Top of Quiz')).not.toBeInTheDocument();
    expect(screen.queryByText('Bottom of Quiz')).not.toBeInTheDocument();

    const bbPoolOption = screen.getByRole('option', { name: /Blood Banking/i });
    const chPoolOption = screen.getByRole('option', { name: /Chemistry/i });
    expect(bbPoolOption).toHaveAttribute('aria-selected', 'true');
    expect(bbPoolOption).toHaveAttribute('aria-disabled', 'true');
    expect(chPoolOption).toHaveAttribute('aria-selected', 'false');
    expect(chPoolOption).toHaveAttribute('aria-disabled', 'true');

    await user.click(bbPoolOption);
    expect(onAddToQuiz).not.toHaveBeenCalled();
  });

  it('shows clickable In Pool button for active quiz when question matches a dynamic pool', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onRemoveFromQuiz = vi.fn();
    const mlsQuiz = {
      id: 'quiz_mls',
      name: 'MLS Exam',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_bb',
            title: 'Blood Banking',
            pickCount: 19,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB' },
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[mlsQuiz]}
        activeQuizId="quiz_mls"
        onAddToQuiz={onAddToQuiz}
        onRemoveFromQuiz={onRemoveFromQuiz}
      />,
    );

    const poolBtn = screen.getByRole('button', { name: /is in a dynamic pool in MLS Exam/i });
    expect(poolBtn).not.toBeDisabled();
    expect(poolBtn).toHaveTextContent('In Pool');
    expect(poolBtn.querySelectorAll('svg')).toHaveLength(1);

    // Clicking In Pool opens the dropdown without adding or removing
    await user.click(poolBtn);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(onAddToQuiz).not.toHaveBeenCalled();
    expect(onRemoveFromQuiz).not.toHaveBeenCalled();

    // Clicking In Pool again toggles it closed cleanly
    await user.click(poolBtn);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('collapses unchecked structured quiz by default and expands to show Top, groups, and Bottom', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const structuredQuiz = {
      id: 'quiz_struct',
      name: 'Structured Quiz',
      description: '',
      questionIds: ['other_q'],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_fixed',
            title: 'Fixed Pool',
            pickCount: 1,
            questionIds: ['other_q'],
          },
          {
            type: 'group' as const,
            id: 'grp_dyn',
            title: 'Heme Dynamic',
            pickCount: 5,
            questionIds: [],
            poolQuery: { disciplineCode: 'HE' },
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[structuredQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Add to Quiz/i }));
    expect(screen.queryByText('Top of Quiz')).not.toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Structured Quiz/i }));
    expect(screen.getByText('Top of Quiz')).toBeInTheDocument();
    expect(screen.getByText('Bottom of Quiz')).toBeInTheDocument();

    const dynOption = screen.getByRole('option', { name: /Heme Dynamic/i });
    expect(dynOption).toHaveAttribute('aria-disabled', 'true');

    await user.click(screen.getByRole('option', { name: /Top of Quiz/i }));
    expect(onAddToQuiz).toHaveBeenCalledWith('quiz_struct', SAMPLE_QUESTION.id, { index: 0 });

    // Re-open and add to Bottom of Quiz
    await user.click(screen.getByRole('button', { name: /Add to Quiz/i }));
    await user.click(screen.getByRole('option', { name: /Structured Quiz/i }));
    await user.click(screen.getByRole('option', { name: /Bottom of Quiz/i }));
    expect(onAddToQuiz).toHaveBeenCalledWith('quiz_struct', SAMPLE_QUESTION.id, {
      index: Number.MAX_SAFE_INTEGER,
    });
  });

  it('shows green check on current explicit group and allows moving to another target', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const structuredQuiz = {
      id: 'quiz_struct',
      name: 'Structured Quiz',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_1',
            title: 'Group One',
            pickCount: 1,
            questionIds: [SAMPLE_QUESTION.id],
          },
          {
            type: 'group' as const,
            id: 'grp_2',
            title: 'Group Two',
            pickCount: 1,
            questionIds: [],
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[structuredQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: `${SAMPLE_QUESTION.displayId} is used in: Structured Quiz`,
      }),
    );
    const quizRow = screen.getByRole('option', { name: /Structured Quiz/i });
    expect(quizRow).toHaveAttribute('aria-selected', 'true');

    await user.click(quizRow);
    const g1 = screen.getByRole('option', { name: /Group One/i });
    const g2 = screen.getByRole('option', { name: /Group Two/i });
    expect(g1).toHaveAttribute('aria-selected', 'true');
    expect(g2).toHaveAttribute('aria-selected', 'false');

    await user.click(g2);
    expect(onAddToQuiz).toHaveBeenCalledWith('quiz_struct', SAMPLE_QUESTION.id, {
      groupId: 'grp_2',
    });
  });

  it('lists all matching quiz names in general In Use tooltip when activeQuizId is null', async () => {
    const user = userEvent.setup();
    const quizA = {
      id: 'quiz_a',
      name: 'Quiz A',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const quizB = {
      id: 'quiz_b',
      name: 'Quiz B',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[quizA, quizB]}
        activeQuizId={null}
        onAddToQuiz={vi.fn()}
      />,
    );

    const inUseBtn = screen.getByRole('button', {
      name: `${SAMPLE_QUESTION.displayId} is used in: Quiz A, Quiz B`,
    });
    expect(inUseBtn).toHaveTextContent('In Use');
    expect(inUseBtn).toHaveAttribute('title', 'Used in: Quiz A, Quiz B');
    expect(inUseBtn.querySelectorAll('svg')).toHaveLength(1);

    await user.click(inUseBtn);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('prioritizes general In Use over general In Pool when activeQuizId is null', () => {
    const explicitQuiz = {
      id: 'quiz_explicit',
      name: 'Quiz A',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const poolQuiz = {
      id: 'quiz_pool',
      name: 'Quiz B',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_bb',
            title: 'Blood Banking',
            pickCount: 10,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB' },
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[explicitQuiz, poolQuiz]}
        activeQuizId={null}
        onAddToQuiz={vi.fn()}
      />,
    );

    const inUseBtn = screen.getByRole('button', {
      name: `${SAMPLE_QUESTION.displayId} is used in: Quiz A`,
    });
    expect(inUseBtn).toHaveTextContent('In Use');
    expect(inUseBtn).toHaveAttribute('title', 'Used in: Quiz A');
    expect(screen.queryByText('In Pool')).not.toBeInTheDocument();
  });

  it('scopes button to active quiz when activeQuizId is set even if another quiz contains the question', () => {
    const quizA = {
      id: 'quiz_a',
      name: 'Quiz A',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const quizB = {
      id: 'quiz_b',
      name: 'Quiz B',
      description: '',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[quizA, quizB]}
        activeQuizId="quiz_b"
        onAddToQuiz={vi.fn()}
        onRemoveFromQuiz={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Add to Quiz/i })).toBeInTheDocument();
    expect(screen.queryByText('In Use')).not.toBeInTheDocument();
  });

  it('toggles removal when clicking a checked flat quiz in the dropdown', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onRemoveFromQuiz = vi.fn();
    const existingQuiz = {
      id: 'quiz_1',
      name: 'Midterm 1',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-11-22T12:00:00Z',
      updatedAt: '2026-11-22T12:00:00Z',
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[existingQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
        onRemoveFromQuiz={onRemoveFromQuiz}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: `${SAMPLE_QUESTION.displayId} is used in: Midterm 1`,
      }),
    );
    await user.click(screen.getByRole('option', { name: /Midterm 1/i }));

    expect(onRemoveFromQuiz).toHaveBeenCalledTimes(1);
    expect(onRemoveFromQuiz).toHaveBeenCalledWith('quiz_1', SAMPLE_QUESTION.id);
    expect(onAddToQuiz).not.toHaveBeenCalled();
  });

  it('toggles removal when clicking a checked sub-item in an expanded structured quiz', async () => {
    const user = userEvent.setup();
    const onAddToQuiz = vi.fn();
    const onRemoveFromQuiz = vi.fn();
    const structuredQuiz = {
      id: 'quiz_struct',
      name: 'Structured Quiz',
      description: '',
      questionIds: [SAMPLE_QUESTION.id],
      customPoints: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp_1',
            title: 'Group One',
            pickCount: 1,
            questionIds: [SAMPLE_QUESTION.id],
          },
          {
            type: 'group' as const,
            id: 'grp_2',
            title: 'Group Two',
            pickCount: 1,
            questionIds: [],
          },
        ],
      },
    };

    render(
      <QuestionCard
        question={SAMPLE_QUESTION}
        globalReveal={false}
        quizzes={[structuredQuiz]}
        activeQuizId={null}
        onAddToQuiz={onAddToQuiz}
        onRemoveFromQuiz={onRemoveFromQuiz}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: `${SAMPLE_QUESTION.displayId} is used in: Structured Quiz`,
      }),
    );
    await user.click(screen.getByRole('option', { name: /Structured Quiz/i }));
    await user.click(screen.getByRole('option', { name: /Group One/i }));

    expect(onRemoveFromQuiz).toHaveBeenCalledTimes(1);
    expect(onRemoveFromQuiz).toHaveBeenCalledWith('quiz_struct', SAMPLE_QUESTION.id);
    expect(onAddToQuiz).not.toHaveBeenCalled();
  });
});

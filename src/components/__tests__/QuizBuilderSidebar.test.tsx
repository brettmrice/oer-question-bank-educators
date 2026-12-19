import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizBuilderSidebar } from '@/components/QuizBuilderSidebar';
import { createActiveQuestionStore } from '@/lib/activeQuestionStore';
import type { QuizWorkspaceRecord } from '@/lib/db';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import { triggerBlobDownload, triggerTextDownload } from '@/lib/exporters/download';
import { fetchPrebuiltCatalog } from '@/lib/manifest';
import { parsePrebuiltLocationHash } from '@/lib/prebuiltShare';
import type { BackupStatus } from '@/lib/quizStore';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';

vi.mock('@/lib/manifest', () => ({
  fetchPrebuiltCatalog: vi.fn(),
}));

vi.mock('@/lib/duckdb', () => ({
  fetchQuestionsByIds: vi.fn(),
}));

vi.mock('@/lib/exporters/download', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/exporters/download')>();
  return {
    ...actual,
    triggerBlobDownload: vi.fn(),
    triggerTextDownload: vi.fn(),
  };
});

vi.mock('@/lib/githubApi', () => ({
  publishPrebuiltGist: vi.fn(),
}));

const mockManifest = {
  totalQuestions: 100,
  shards: [],
  prebuiltCatalog: {
    path: 'prebuilt_quizzes.json',
    bytes: 0,
    sha256: '',
    count: 2,
  },
} as unknown as ManifestData;

const mockQuizzes: QuizWorkspaceRecord[] = [
  {
    id: 'quiz-1',
    name: 'Hematology Midterm',
    description: 'Week 6 exam',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    questionIds: ['q1', 'q2', 'q3'],
    customPoints: {},
  },
  {
    id: 'quiz-2',
    name: 'Blood Bank Review',
    description: '',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    questionIds: ['q4'],
    customPoints: {},
  },
];

const mockPrebuilts: PreBuiltQuizSummary[] = [
  {
    id: 'pb-1',
    subsetKey: 'HE-CORE',
    title: 'Core Hematology Review',
    description: 'Essential red cell morphology questions',
    author: 'Faculty Author',
    license: 'CC0-1.0',
    tags: ['hematology', 'core'],
    questionIds: ['q10', 'q11'],
    questionCount: 2,
    disciplineCounts: { HE: 2 },
    bloomCounts: { RE: 2 },
    avgDifficulty: 4.5,
    estimatedMinutes: 5,
  },
  {
    id: 'pb-2',
    subsetKey: 'CH-ACID',
    title: 'Acid-Base Balance Practice',
    description: 'Blood gas interpretation drill',
    author: 'Chemistry Contributor',
    license: 'CC0-1.0',
    tags: ['chemistry', 'abg'],
    questionIds: ['q20', 'q21', 'q22'],
    questionCount: 3,
    disciplineCounts: { CH: 3 },
    bloomCounts: { AP: 3 },
    avgDifficulty: 6.2,
    estimatedMinutes: 8,
  },
];

const mockQuizQuestions: QuestionRecord[] = [
  {
    id: 'q1',
    displayId: 'HE-001',
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE-RBC',
    topicName: 'Erythrocytes',
    taxonomicCode: 'HE-01',
    ascpSubtopic: 'Anemias',
    leafTopic: 'Iron Deficiency Anemia',
    ascpPath: 'Hematology > Anemias > Iron Deficiency Anemia',
    subsetTags: [],
    bloomLevel: 'AP',
    difficulty: 6,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Stem 1',
    options: [],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
  {
    id: 'q2',
    displayId: 'BB-002',
    disciplineCode: 'BB',
    disciplineName: 'Blood Bank',
    topicCode: 'BB-ABO',
    topicName: 'Blood Groups',
    taxonomicCode: 'BB-01',
    ascpSubtopic: 'ABO System',
    leafTopic: 'ABO Discrepancy',
    ascpPath: 'Blood Bank > ABO System > ABO Discrepancy',
    subsetTags: [],
    bloomLevel: 'RE',
    difficulty: 3,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Stem 2',
    options: [],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
  {
    id: 'q3',
    displayId: 'UA-003',
    disciplineCode: 'UABF',
    disciplineName: 'Urinalysis & Body Fluids',
    topicCode: 'UA-SED',
    topicName: 'Microscopic Exam',
    taxonomicCode: 'UA-01',
    ascpSubtopic: 'Casts',
    leafTopic: 'Hyaline Casts',
    ascpPath: 'Urinalysis > Microscopic Exam > Hyaline Casts',
    subsetTags: [],
    bloomLevel: 'AN',
    difficulty: 8,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Stem 3',
    options: [],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
];

const defaultBackupStatus: BackupStatus = {
  syncMode: 'local_only',
  unsyncedQuizCount: 0,
  unsyncedBookmarkCount: 0,
  lastGistSyncAt: null,
  lastBackupAt: null,
  totalQuizzes: 2,
  totalBookmarks: 0,
};

function renderSidebar(overrides: Partial<React.ComponentProps<typeof QuizBuilderSidebar>> = {}) {
  const props: React.ComponentProps<typeof QuizBuilderSidebar> = {
    manifest: mockManifest,
    quizzes: mockQuizzes,
    activeQuizId: 'quiz-1',
    backupStatus: defaultBackupStatus,
    onSelectActiveQuiz: vi.fn(),
    onOpenQuizManager: vi.fn(),
    onCreateQuiz: vi.fn(),
    onPreviewPrebuilt: vi.fn(),
    onClonePrebuilt: vi.fn(),
    ...overrides,
  };
  return {
    props,
    ...render(<QuizBuilderSidebar {...props} />),
  };
}

describe('QuizBuilderSidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchPrebuiltCatalog).mockResolvedValue(mockPrebuilts);
    vi.mocked(fetchQuestionsByIds).mockImplementation(async (_manifest, ids) =>
      mockQuizQuestions.filter((q) => ids.includes(q.id)),
    );
  });

  it('renders header, mode tabs without count pills, and unsynced amber dot', async () => {
    renderSidebar({
      backupStatus: {
        ...defaultBackupStatus,
        unsyncedQuizCount: 2,
        unsyncedBookmarkCount: 1,
      },
    });

    const heading = screen.getByRole('heading', { name: 'Quiz Builder' });
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveClass('text-center');

    const myQuizzesTab = screen.getByRole('tab', { name: /My Quizzes/i });
    const prebuiltsTab = screen.getByRole('tab', { name: /Pre-Builts/i });

    expect(myQuizzesTab).toHaveAttribute('aria-selected', 'true');
    expect(prebuiltsTab).toHaveAttribute('aria-selected', 'false');
    expect(within(myQuizzesTab).queryByText('2')).not.toBeInTheDocument();
    expect(within(myQuizzesTab).getByLabelText('3 unsaved changes')).toBeInTheDocument();

    await waitFor(() => {
      expect(within(prebuiltsTab).queryByText('2')).not.toBeInTheDocument();
    });
  });

  it('highlights the active quiz with compact indigo border and ring, keeps inactive rows neutral, shows chevron when active, activates on first click, and opens inline Quiz Manager on second click', async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderSidebar();

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const hemaRow = screen.getByRole('button', { name: /^Hematology Midterm/i });
    const bbRow = screen.getByRole('button', { name: /^Blood Bank Review/i });

    expect(hemaRow).toHaveAttribute('aria-current', 'true');
    expect(hemaRow).toHaveClass(
      'group',
      'border-indigo-400',
      'dark:border-indigo-400/80',
      'ring-2',
      'ring-indigo-500/25',
      'dark:ring-indigo-400/25',
      'bg-[var(--bg-primary)]/40',
      'hover:bg-[var(--cream-surface-soft)]',
    );
    expect(hemaRow).not.toHaveClass(
      'border-[var(--border-color)]',
      'bg-[var(--cream-surface)]',
      'ring-1',
      'shadow-md',
    );

    expect(bbRow).not.toHaveAttribute('aria-current');
    expect(bbRow).toHaveClass(
      'group',
      'border-[var(--border-color)]',
      'bg-[var(--bg-primary)]/40',
      'hover:bg-[var(--cream-surface-soft)]',
    );
    expect(bbRow).not.toHaveClass(
      'border-indigo-400',
      'ring-2',
      'bg-[var(--cream-surface)]',
      'ring-1',
    );

    expect(screen.queryByRole('button', { name: /^Manage /i })).not.toBeInTheDocument();

    const hemaMorphIcon = hemaRow.querySelector('svg.quiz-morph-icon');
    expect(hemaMorphIcon).not.toBeNull();
    expect(hemaMorphIcon).toHaveAttribute('data-morph-state', 'chevrons');
    expect(hemaMorphIcon?.parentElement).toHaveClass('group-hover:translate-x-0.5');

    const bbMorphIcon = bbRow.querySelector('svg.quiz-morph-icon');
    expect(bbMorphIcon).not.toBeNull();
    expect(bbMorphIcon).toHaveAttribute('data-morph-state', 'sliders');
    expect(bbMorphIcon?.parentElement).not.toHaveClass('group-hover:translate-x-0.5');

    // First click on inactive quiz activates it without opening inline Quiz Manager
    await user.click(bbRow);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledTimes(1);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledWith('quiz-2');
    expect(props.onOpenQuizManager).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Inline Quiz Manager')).not.toBeInTheDocument();

    // Parent updates activeQuizId -> icon morphs to chevrons and previous active morphs back to sliders
    rerender(<QuizBuilderSidebar {...props} activeQuizId="quiz-2" />);
    const updatedHemaRow = screen.getByRole('button', { name: /^Hematology Midterm/i });
    const updatedHemaMorphIcon = updatedHemaRow.querySelector('svg.quiz-morph-icon');
    expect(updatedHemaMorphIcon).toHaveAttribute('data-morph-state', 'sliders');

    const updatedBbRow = screen.getByRole('button', { name: /^Blood Bank Review/i });
    const updatedBbMorphIcon = updatedBbRow.querySelector('svg.quiz-morph-icon');
    expect(updatedBbMorphIcon).toHaveAttribute('data-morph-state', 'chevrons');
    expect(updatedBbMorphIcon?.parentElement).toHaveClass('group-hover:translate-x-0.5');

    await user.click(updatedBbRow);
    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(inlineManager).toBeInTheDocument();

    expect(
      within(inlineManager).queryByRole('button', { name: 'Open full Quiz Manager' }),
    ).not.toBeInTheDocument();
  });

  it('switches to Pre-Builts, filters items, and opens inline Quiz Manager directly on click', async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar();

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    await user.click(screen.getByRole('tab', { name: /Pre-Builts/i }));
    expect(screen.getByRole('tab', { name: /Pre-Builts/i })).toHaveAttribute('aria-selected', 'true');

    const searchInput = screen.getByLabelText('Filter pre-built quizzes');
    await user.type(searchInput, 'Acid-Base');

    expect(screen.queryByText('Core Hematology Review')).not.toBeInTheDocument();
    const rowButton = screen.getByRole('button', { name: /Acid-Base Balance Practice/i });
    expect(rowButton).not.toHaveAttribute('aria-expanded');
    expect(rowButton).toHaveClass('group', 'flex', 'items-center');

    const chevron = rowButton.querySelector('svg.lucide-chevrons-right');
    expect(chevron).not.toBeNull();
    expect(chevron).toHaveAttribute('aria-hidden', 'true');
    expect(chevron).toHaveClass('opacity-0', 'group-hover:opacity-100', 'group-focus-visible:opacity-100');

    await user.click(rowButton);

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText('Acid-Base Balance Practice')).toBeInTheDocument();
    expect(within(inlineManager).queryByRole('button', { name: /Rename quiz/i })).not.toBeInTheDocument();

    await user.click(within(inlineManager).getByRole('button', { name: /^Preview$/i }));
    expect(props.onPreviewPrebuilt).toHaveBeenCalledWith(mockPrebuilts[1]);

    await user.click(within(inlineManager).getByRole('button', { name: /Return/i }));
    await waitFor(() => {
      expect(screen.getByRole('tabpanel', { name: 'Pre-Builts' })).toBeInTheDocument();
    });
  });

  it('supports persistent bottom New Quiz inline creation, Escape cancel, and tab switch from Pre-Builts', async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar();

    // Open inline form and cancel via Escape
    await user.click(screen.getByRole('button', { name: /New Quiz/i }));
    const input = screen.getByLabelText('New quiz name');
    expect(input).toHaveFocus();
    await user.type(input, 'Draft Name');
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('New quiz name')).not.toBeInTheDocument();
    expect(props.onCreateQuiz).not.toHaveBeenCalled();

    // Switch to Pre-Builts; persistent New Quiz button remains visible
    await user.click(screen.getByRole('tab', { name: /Pre-Builts/i }));
    expect(screen.getByRole('tab', { name: /Pre-Builts/i })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('button', { name: /New Quiz/i }));
    await user.type(screen.getByLabelText('New quiz name'), 'Fall Immunology Quiz');
    await user.click(screen.getByRole('button', { name: /^Create$/i }));

    expect(props.onCreateQuiz).toHaveBeenCalledWith('Fall Immunology Quiz');
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /My Quizzes/i })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
    expect(screen.queryByLabelText('New quiz name')).not.toBeInTheDocument();
  });

  it('slides separate My Quizzes and Pre-Builts Cards horizontally and preserves scrollTop per tab', async () => {
    renderSidebar();
    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    vi.useFakeTimers();
    try {
      // Initially only the My Quizzes tabpanel Card is mounted
      const myQuizzesPanel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
      expect(myQuizzesPanel).toBeInTheDocument();
      expect(screen.queryByRole('tabpanel', { name: 'Pre-Builts' })).not.toBeInTheDocument();

      // Simulate scrolling My Quizzes
      const myScrollEl = myQuizzesPanel.querySelector('.overflow-y-auto') as HTMLDivElement;
      expect(myScrollEl).not.toBeNull();
      myScrollEl.scrollTop = 140;

      // Toggle to Pre-Builts -> both Cards mount side-by-side inside the w-[200%] sliding track
      fireEvent.click(screen.getByRole('tab', { name: /Pre-Builts/i }));
      const duringSlidePanels = screen.getAllByRole('tabpanel', { hidden: true });
      expect(duringSlidePanels).toHaveLength(2);
      const track = myQuizzesPanel.parentElement?.parentElement;
      expect(track).toHaveClass('w-[200%]');

      // Finish the 340ms transition -> My Quizzes unmounts, Pre-Builts remains
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.queryByRole('tabpanel', { name: 'My Quizzes' })).not.toBeInTheDocument();
      expect(screen.getByRole('tabpanel', { name: 'Pre-Builts' })).toBeInTheDocument();

      // Toggle back to My Quizzes and finish transition -> saved scrollTop is restored
      fireEvent.click(screen.getByRole('tab', { name: /My Quizzes/i }));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      const restoredPanel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
      const restoredScrollEl = restoredPanel.querySelector('.overflow-y-auto') as HTMLDivElement;
      expect(restoredScrollEl.scrollTop).toBe(140);
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks duplicate quiz names with live inline validation (case- and whitespace-insensitive)', async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar();

    await user.click(screen.getByRole('button', { name: /New Quiz/i }));
    const input = screen.getByLabelText('New quiz name');
    const createButton = screen.getByRole('button', { name: /^Create$/i });

    await user.type(input, '  hematology   midterm ');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A quiz with this name already exists.',
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(createButton).toBeDisabled();

    // Pressing Enter while invalid must not call onCreateQuiz
    await user.keyboard('{Enter}');
    expect(props.onCreateQuiz).not.toHaveBeenCalled();

    // Editing to a unique name clears the alert and re-enables Create
    await user.clear(input);
    await user.type(input, 'Hematology Midterm 2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(createButton).toBeEnabled();

    await user.click(createButton);
    expect(props.onCreateQuiz).toHaveBeenCalledWith('Hematology Midterm 2');
  });

  it('renders Quiz, #Qs, and Manage headers even when empty, and shows numeric #Qs badges', async () => {
    const { rerender } = renderSidebar({ quizzes: [] });
    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });
    const emptyPanel = screen.getByRole('tabpanel', { name: 'My Quizzes' });

    expect(within(emptyPanel).getByRole('button', { name: 'Quiz' })).toBeInTheDocument();
    expect(within(emptyPanel).getByRole('button', { name: '#Qs' })).toBeInTheDocument();
    expect(within(emptyPanel).getByText('Manage')).toBeInTheDocument();

    rerender(
      <QuizBuilderSidebar
        manifest={mockManifest}
        quizzes={mockQuizzes}
        activeQuizId="quiz-1"
        backupStatus={defaultBackupStatus}
        onSelectActiveQuiz={vi.fn()}
        onOpenQuizManager={vi.fn()}
        onCreateQuiz={vi.fn()}
        onPreviewPrebuilt={vi.fn()}
        onClonePrebuilt={vi.fn()}
      />,
    );

    const panel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const hemaRow = within(panel).getByRole('button', { name: /^Hematology Midterm/i });
    const bbRow = within(panel).getByRole('button', { name: /^Blood Bank Review/i });
    expect(within(hemaRow).getByText('3')).toBeInTheDocument();
    expect(within(bbRow).getByText('1')).toBeInTheDocument();
    expect(within(panel).queryByText(/\d+\s*Qs\b/i)).not.toBeInTheDocument();
  });

  it('cycles Quiz and #Qs sorting and switches cleanly between sortable columns', async () => {
    const user = userEvent.setup();
    const sortQuizzes: QuizWorkspaceRecord[] = [
      {
        id: 'q-b',
        name: 'Microbiology Lab',
        description: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z',
        questionIds: ['1', '2'], // count 2
        customPoints: {},
      },
      {
        id: 'q-c',
        name: 'Chemistry Final',
        description: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        questionIds: ['1', '2', '3', '4', '5'], // count 5
        customPoints: {},
      },
      {
        id: 'q-a',
        name: 'Anatomy Basics',
        description: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        questionIds: ['1'], // count 1
        customPoints: {},
      },
    ];

    renderSidebar({ quizzes: sortQuizzes, activeQuizId: 'q-b' });

    const panel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const getOrderedNames = () => {
      const scrollEl = panel.querySelector('.overflow-y-auto') as HTMLDivElement;
      return Array.from(scrollEl.querySelectorAll('button:not([aria-label])')).map((btn) =>
        btn.getAttribute('title'),
      );
    };

    const quizHeader = within(panel).getByRole('button', { name: 'Quiz' });
    const countHeader = within(panel).getByRole('button', { name: '#Qs' });

    // Default incoming order (recently updated)
    expect(getOrderedNames()).toEqual(['Microbiology Lab', 'Chemistry Final', 'Anatomy Basics']);
    expect(quizHeader).toHaveAttribute('aria-pressed', 'false');
    expect(countHeader).toHaveAttribute('aria-pressed', 'false');

    // Quiz cycle: A->Z, Z->A, default
    await user.click(quizHeader);
    expect(quizHeader).toHaveAttribute('aria-pressed', 'true');
    expect(getOrderedNames()).toEqual(['Anatomy Basics', 'Chemistry Final', 'Microbiology Lab']);

    await user.click(quizHeader);
    expect(getOrderedNames()).toEqual(['Microbiology Lab', 'Chemistry Final', 'Anatomy Basics']);

    await user.click(quizHeader);
    expect(quizHeader).toHaveAttribute('aria-pressed', 'false');
    expect(getOrderedNames()).toEqual(['Microbiology Lab', 'Chemistry Final', 'Anatomy Basics']);

    // #Qs cycle: high->low, low->high, default
    await user.click(countHeader);
    expect(countHeader).toHaveAttribute('aria-pressed', 'true');
    expect(getOrderedNames()).toEqual(['Chemistry Final', 'Microbiology Lab', 'Anatomy Basics']);

    await user.click(countHeader);
    expect(getOrderedNames()).toEqual(['Anatomy Basics', 'Microbiology Lab', 'Chemistry Final']);

    await user.click(countHeader);
    expect(countHeader).toHaveAttribute('aria-pressed', 'false');
    expect(getOrderedNames()).toEqual(['Microbiology Lab', 'Chemistry Final', 'Anatomy Basics']);

    // Switching from Quiz sort directly to #Qs starts at high->low, and back to Quiz starts at A->Z
    await user.click(quizHeader);
    expect(getOrderedNames()).toEqual(['Anatomy Basics', 'Chemistry Final', 'Microbiology Lab']);

    await user.click(countHeader);
    expect(quizHeader).toHaveAttribute('aria-pressed', 'false');
    expect(countHeader).toHaveAttribute('aria-pressed', 'true');
    expect(getOrderedNames()).toEqual(['Chemistry Final', 'Microbiology Lab', 'Anatomy Basics']);

    await user.click(quizHeader);
    expect(quizHeader).toHaveAttribute('aria-pressed', 'true');
    expect(countHeader).toHaveAttribute('aria-pressed', 'false');
    expect(getOrderedNames()).toEqual(['Anatomy Basics', 'Chemistry Final', 'Microbiology Lab']);
  });

  it('transitions horizontally into inline Quiz Manager and returns smoothly on Return click', async () => {
    renderSidebar();
    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    vi.useFakeTimers();
    try {
      expect(screen.queryByLabelText('Inline Quiz Manager')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^Hematology Midterm/i }));

      const inlineManager = screen.getByLabelText('Inline Quiz Manager');
      expect(inlineManager).toBeInTheDocument();
      const outerTrack = inlineManager.parentElement;
      expect(outerTrack).toHaveClass('w-[200%]');

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.getByLabelText('Inline Quiz Manager')).toBeInTheDocument();
      expect(screen.queryByRole('tablist', { name: 'Quiz Builder mode' })).not.toBeInTheDocument();

      fireEvent.click(within(inlineManager).getByRole('button', { name: /Return/i }));
      expect(screen.getByLabelText('Inline Quiz Manager').parentElement).toHaveClass('w-[200%]');

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.queryByLabelText('Inline Quiz Manager')).not.toBeInTheDocument();
      expect(screen.getByRole('tablist', { name: 'Quiz Builder mode' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('displays 4 question columns, supports sorting, inspect, hover-remove, drag-reorder, rename, and Preview', async () => {
    const user = userEvent.setup();
    const onRenameQuiz = vi.fn();
    const onReorderQuizQuestion = vi.fn();
    const onRemoveQuestionFromQuiz = vi.fn();
    const onPreviewQuiz = vi.fn();
    const onInspectQuestion = vi.fn();

    renderSidebar({
      onRenameQuiz,
      onReorderQuizQuestion,
      onRemoveQuestionFromQuiz,
      onPreviewQuiz,
      onInspectQuestion,
    });

    await user.click(screen.getByRole('button', { name: /^Hematology Midterm/i }));

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    await waitFor(() => {
      expect(fetchQuestionsByIds).toHaveBeenCalledWith(mockManifest, ['q1', 'q2', 'q3']);
    });

    // Wait for rows to render
    await waitFor(() => {
      expect(within(inlineManager).getByText('Iron Deficiency Anemia')).toBeInTheDocument();
    });

    // Top card: quiz name (no count badge)
    expect(within(inlineManager).getByText('Hematology Midterm')).toBeInTheDocument();
    expect(within(inlineManager).queryByTitle('3 questions')).not.toBeInTheDocument();

    // 4 columns: #, [CAT] | [leafTopic], Bloom, Diff
    const row1 = within(inlineManager).getByRole('button', {
      name: 'Question 1: HE | Iron Deficiency Anemia',
    });
    const row2 = within(inlineManager).getByRole('button', {
      name: 'Question 2: BB | ABO Discrepancy',
    });
    const row3 = within(inlineManager).getByRole('button', {
      name: 'Question 3: UA | Hyaline Casts',
    });
    expect(within(row1).getByText('1')).toBeInTheDocument();
    const row1Category = within(row1).getByText('HE');
    const row1Leaf = within(row1).getByText('Iron Deficiency Anemia');
    const row1Bloom = within(row1).getByText('AP');
    const row1Diff = within(row1).getByText('6');
    expect(row1Category).toHaveClass('text-[11px]', 'font-medium', 'text-[var(--text-primary)]');
    expect(row1Category).not.toHaveClass('border', 'rounded');
    expect(row1Leaf).toHaveClass('text-[11px]', 'font-medium', 'text-[var(--text-primary)]');
    expect(row1Bloom).toHaveClass('text-center', 'text-[11px]', 'font-medium', 'text-[var(--text-primary)]');
    expect(row1Bloom).not.toHaveClass('border', 'rounded');
    expect(row1Diff).toHaveClass('text-right', 'pr-1');
    const diffHeaderCell = within(inlineManager).getByRole('button', { name: 'Diff' }).parentElement;
    expect(diffHeaderCell).toHaveClass('justify-center');
    expect(diffHeaderCell?.parentElement).toHaveClass('px-[5px]');

    expect(within(row2).getByText('2')).toBeInTheDocument();
    expect(within(row2).getByText('BB')).toBeInTheDocument();
    expect(within(row2).getByText('RE')).toBeInTheDocument();
    expect(within(row2).getByText('3')).toBeInTheDocument();

    expect(within(row3).getByText('3')).toBeInTheDocument();
    expect(within(row3).getByText('UA')).toBeInTheDocument(); // UABF -> UA
    expect(within(row3).getByText('AN')).toBeInTheDocument();
    expect(within(row3).getByText('8')).toBeInTheDocument();

    const getRowOrder = () =>
      within(inlineManager)
        .getAllByRole('button', { name: /^Question \d+:/i })
        .map((el) => el.getAttribute('aria-label'));

    expect(getRowOrder()).toEqual([
      'Question 1: HE | Iron Deficiency Anemia',
      'Question 2: BB | ABO Discrepancy',
      'Question 3: UA | Hyaline Casts',
    ]);

    // Click row -> inspects question
    await user.click(within(inlineManager).getByRole('button', { name: /Question 2: BB/i }));
    expect(onInspectQuestion).toHaveBeenCalledWith('quiz-1', mockQuizQuestions[1], 1);

    // Click hover remove -> removes without triggering inspect
    onInspectQuestion.mockClear();
    await user.click(within(inlineManager).getByRole('button', { name: 'Remove question 2' }));
    expect(onRemoveQuestionFromQuiz).toHaveBeenCalledWith('quiz-1', 'q2');
    expect(onInspectQuestion).not.toHaveBeenCalled();

    // Drag and drop reorder in default order (move row 1 -> row 3)
    const rows = within(inlineManager).getAllByRole('button', { name: /^Question \d+:/i });
    expect(rows[0]).toHaveAttribute('data-draggable', 'true');
    expect(rows[0]).toHaveClass('cursor-grab');
    rows.forEach((row, idx) => {
      const top = idx * 44;
      const rect = {
        top,
        bottom: top + 40,
        left: 0,
        right: 240,
        width: 240,
        height: 40,
        x: 0,
        y: top,
        toJSON: () => ({}),
      };
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect);
      if (row.parentElement) {
        vi.spyOn(row.parentElement, 'getBoundingClientRect').mockReturnValue(rect);
      }
    });
    const firePointer = (
      target: Element | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };
    firePointer(rows[0], 'pointerdown', 20, 20);
    firePointer(window, 'pointermove', 20, 118);
    expect(document.body.style.cursor).toBe('grabbing');
    expect(document.querySelector('[data-drag-preview="true"]')).toBeInTheDocument();
    firePointer(window, 'pointerup', 20, 118);
    expect(document.body.style.cursor).toBe('');
    expect(document.querySelector('[data-drag-preview="true"]')).not.toBeInTheDocument();
    expect(onReorderQuizQuestion).toHaveBeenCalledWith('quiz-1', 0, 2);

    // Sort by Topic -> alphabetical (BB | ..., HE | ..., UA | ...) and disables dragging
    await user.click(within(inlineManager).getByRole('button', { name: 'Topic' }));
    expect(getRowOrder()).toEqual([
      'Question 2: BB | ABO Discrepancy',
      'Question 1: HE | Iron Deficiency Anemia',
      'Question 3: UA | Hyaline Casts',
    ]);
    const sortedRows = within(inlineManager).getAllByRole('button', { name: /^Question \d+:/i });
    expect(sortedRows[0]).toHaveAttribute('data-draggable', 'false');
    expect(sortedRows[0]).toHaveClass('cursor-pointer');

    // Sort by Bloom (RE < AP < AN)
    await user.click(within(inlineManager).getByRole('button', { name: 'Bloom' }));
    expect(getRowOrder()).toEqual([
      'Question 2: BB | ABO Discrepancy',
      'Question 1: HE | Iron Deficiency Anemia',
      'Question 3: UA | Hyaline Casts',
    ]);

    // Sort by Diff (8, 6, 3)
    await user.click(within(inlineManager).getByRole('button', { name: 'Diff' }));
    expect(getRowOrder()).toEqual([
      'Question 3: UA | Hyaline Casts',
      'Question 1: HE | Iron Deficiency Anemia',
      'Question 2: BB | ABO Discrepancy',
    ]);

    // Sort by # desc -> 3, 2, 1
    await user.click(within(inlineManager).getByRole('button', { name: '#' }));
    await user.click(within(inlineManager).getByRole('button', { name: '#' }));
    expect(getRowOrder()).toEqual([
      'Question 3: UA | Hyaline Casts',
      'Question 2: BB | ABO Discrepancy',
      'Question 1: HE | Iron Deficiency Anemia',
    ]);

    // Inline rename validation & submit (clicking the quiz title inside the card opens rename)
    await user.click(within(inlineManager).getByText('Hematology Midterm'));
    let renameInput = within(inlineManager).getByLabelText('Edit quiz name');

    // Clicking inside the card keeps rename mode open; clicking outside returns to default state
    await user.click(renameInput);
    expect(within(inlineManager).getByLabelText('Edit quiz name')).toBeInTheDocument();
    await user.click(document.body);
    expect(within(inlineManager).queryByLabelText('Edit quiz name')).not.toBeInTheDocument();
    expect(onRenameQuiz).not.toHaveBeenCalled();

    // Re-open rename mode for validation & submit
    await user.click(within(inlineManager).getByText('Hematology Midterm'));
    renameInput = within(inlineManager).getByLabelText('Edit quiz name');
    await user.clear(renameInput);
    await user.type(renameInput, 'Blood Bank Review');
    expect(within(inlineManager).getByRole('alert')).toHaveTextContent(
      'A quiz with this name already exists.',
    );
    expect(within(inlineManager).getByRole('button', { name: 'Save quiz name' })).toBeDisabled();

    await user.clear(renameInput);
    await user.type(renameInput, 'Hematology Midterm Revised');
    await user.click(within(inlineManager).getByRole('button', { name: 'Save quiz name' }));
    expect(onRenameQuiz).toHaveBeenCalledWith('quiz-1', 'Hematology Midterm Revised');

    // Preview button
    await user.click(within(inlineManager).getByRole('button', { name: /Preview/i }));
    expect(onPreviewQuiz).toHaveBeenCalledWith(mockQuizzes[0], mockQuizQuestions);
  });

  it('disables Preview when managed quiz has 0 questions', async () => {
    const user = userEvent.setup();
    const emptyQuiz: QuizWorkspaceRecord = {
      id: 'quiz-empty',
      name: 'Empty Draft',
      description: '',
      createdAt: '2026-01-03T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
      questionIds: [],
      customPoints: {},
    };

    renderSidebar({ quizzes: [emptyQuiz], activeQuizId: 'quiz-empty' });
    await user.click(screen.getByRole('button', { name: /^Empty Draft/i }));

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText(/No questions in this quiz yet/i)).toBeInTheDocument();
    expect(within(inlineManager).getByRole('button', { name: /Preview/i })).toBeDisabled();
  });

  it('renders exterior left timestamp column defaulting to Updated (newest) with full tooltip outside row buttons', () => {
    const now = Date.now();
    const timedQuizzes: QuizWorkspaceRecord[] = [
      {
        id: 'q-old',
        name: 'Older Update',
        description: '',
        createdAt: new Date(now - 30 * 60_000).toISOString(),
        updatedAt: new Date(now - 3 * 24 * 3600_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
      {
        id: 'q-mid',
        name: 'Hours Update',
        description: '',
        createdAt: new Date(now - 2 * 60_000).toISOString(),
        updatedAt: new Date(now - 5 * 3600_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
      {
        id: 'q-new',
        name: 'Fresh Update',
        description: '',
        createdAt: new Date(now - 40 * 24 * 3600_000).toISOString(),
        updatedAt: new Date(now - 12 * 60_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
    ];

    renderSidebar({ quizzes: timedQuizzes, activeQuizId: 'q-new' });

    const panel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const scrollEl = panel.querySelector('.overflow-y-auto') as HTMLDivElement;
    const rowButtons = Array.from(scrollEl.querySelectorAll('button:not([aria-label])'));
    expect(rowButtons.map((b) => b.getAttribute('title'))).toEqual([
      'Fresh Update',
      'Hours Update',
      'Older Update',
    ]);

    const expectedLabels = ['12m', '5h', '3d'];
    rowButtons.forEach((btn, idx) => {
      const labelEl = btn.previousElementSibling as HTMLElement | null;
      expect(labelEl).not.toBeNull();
      expect(labelEl?.tagName).toBe('SPAN');
      expect(btn.contains(labelEl)).toBe(false);
      expect(labelEl).toHaveTextContent(expectedLabels[idx]);
      expect(labelEl?.getAttribute('title')).toMatch(/^Updated /);
    });
  });

  it('opens time sort dropdown on hover and click, supports Escape/outside close, and switches to Created (newest)', async () => {
    const user = userEvent.setup();
    const now = new Date();
    const earlierToday = new Date(now);
    earlierToday.setHours(9, 5, 0, 0);
    if (earlierToday.getTime() > now.getTime()) {
      earlierToday.setHours(0, 1, 0, 0);
    }
    const createdTodayStr = `${String(earlierToday.getHours()).padStart(2, '0')}:${String(
      earlierToday.getMinutes(),
    ).padStart(2, '0')}`;

    const multiQuizzes: QuizWorkspaceRecord[] = [
      {
        id: 'q-1',
        name: 'Created Earlier Today',
        description: '',
        createdAt: earlierToday.toISOString(),
        updatedAt: new Date(now.getTime() - 2 * 60_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
      {
        id: 'q-2',
        name: 'Created Last Month',
        description: '',
        createdAt: '2026-01-15T10:00:00.000Z',
        updatedAt: new Date(now.getTime() - 1 * 60_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
    ];

    renderSidebar({ quizzes: multiQuizzes, activeQuizId: 'q-1' });
    const panel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const sortTrigger = within(panel).getByRole('button', { name: 'Sort quizzes by date' });

    // Hover opens dropdown; mouseleave closes after grace timer
    vi.useFakeTimers();
    try {
      fireEvent.mouseEnter(sortTrigger);
      expect(screen.getByRole('menu', { name: 'Sort quizzes by date' })).toBeInTheDocument();

      fireEvent.mouseLeave(sortTrigger);
      act(() => {
        vi.advanceTimersByTime(180);
      });
      expect(screen.queryByRole('menu', { name: 'Sort quizzes by date' })).not.toBeInTheDocument();

      // Hover then click pins menu open even after mouseleave
      fireEvent.mouseEnter(sortTrigger);
      fireEvent.click(sortTrigger);
      fireEvent.mouseLeave(sortTrigger);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByRole('menu', { name: 'Sort quizzes by date' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }

    // Escape closes menu
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Sort quizzes by date' })).not.toBeInTheDocument();

    // Reopen on click, verify options, and outside mousedown closes
    await user.click(sortTrigger);
    const menu = screen.getByRole('menu', { name: 'Sort quizzes by date' });
    const updatedItem = within(menu).getByRole('menuitemradio', { name: 'Updated (newest)' });
    const createdItem = within(menu).getByRole('menuitemradio', { name: 'Created (newest)' });
    expect(updatedItem).toHaveAttribute('aria-checked', 'true');
    expect(createdItem).toHaveAttribute('aria-checked', 'false');

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu', { name: 'Sort quizzes by date' })).not.toBeInTheDocument();

    // Select Created (newest) -> re-sorts by createdAt desc and formats HH:MM + ##/##
    await user.click(sortTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: 'Created (newest)' }));
    expect(screen.queryByRole('menu', { name: 'Sort quizzes by date' })).not.toBeInTheDocument();

    const scrollEl = panel.querySelector('.overflow-y-auto') as HTMLDivElement;
    const rowButtons = Array.from(scrollEl.querySelectorAll('button:not([aria-label])'));
    expect(rowButtons.map((b) => b.getAttribute('title'))).toEqual([
      'Created Earlier Today',
      'Created Last Month',
    ]);
    expect(rowButtons[0].previousElementSibling).toHaveTextContent(createdTodayStr);
    expect(rowButtons[0].previousElementSibling?.getAttribute('title')).toMatch(/^Created /);
    expect(rowButtons[1].previousElementSibling).toHaveTextContent(/^\d{2}\/\d{2}$/);
  });

  it('keeps chosen time mode visible while Quiz/#Qs sort is active, dims icon, and resets back on 3rd click or menu selection', async () => {
    const user = userEvent.setup();
    const now = new Date();
    const quizzes: QuizWorkspaceRecord[] = [
      {
        id: 'q-alpha',
        name: 'Alpha Quiz',
        description: '',
        createdAt: new Date(now.getTime() - 2 * 24 * 3600_000).toISOString(),
        updatedAt: new Date(now.getTime() - 10 * 60_000).toISOString(),
        questionIds: ['1'],
        customPoints: {},
      },
      {
        id: 'q-zeta',
        name: 'Zeta Quiz',
        description: '',
        createdAt: new Date(now.getTime() - 60_000).toISOString(),
        updatedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
        questionIds: ['1', '2', '3'],
        customPoints: {},
      },
    ];

    renderSidebar({ quizzes, activeQuizId: 'q-alpha' });
    const panel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const sortTrigger = within(panel).getByRole('button', { name: 'Sort quizzes by date' });
    const quizHeader = within(panel).getByRole('button', { name: 'Quiz' });
    const countHeader = within(panel).getByRole('button', { name: '#Qs' });

    const getOrderedNames = () => {
      const scrollEl = panel.querySelector('.overflow-y-auto') as HTMLDivElement;
      return Array.from(scrollEl.querySelectorAll('button:not([aria-label])')).map((btn) =>
        btn.getAttribute('title'),
      );
    };

    // Switch to Created (newest): Zeta (1m ago) before Alpha (2d ago)
    await user.click(sortTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: 'Created (newest)' }));
    expect(getOrderedNames()).toEqual(['Zeta Quiz', 'Alpha Quiz']);
    expect(sortTrigger).not.toHaveClass('opacity-60');

    // Click Quiz header (A->Z): Alpha before Zeta, left column still shows Created timestamps, icon dims
    await user.click(quizHeader);
    expect(getOrderedNames()).toEqual(['Alpha Quiz', 'Zeta Quiz']);
    expect(sortTrigger).toHaveClass('opacity-60');
    const scrollEl = panel.querySelector('.overflow-y-auto') as HTMLDivElement;
    const firstRowLabel = scrollEl.querySelector('button:not([aria-label])')?.previousElementSibling;
    expect(firstRowLabel?.getAttribute('title')).toMatch(/^Created /);

    // Cycle Quiz Z->A then 3rd click resets back to Created (newest)
    await user.click(quizHeader);
    await user.click(quizHeader);
    expect(getOrderedNames()).toEqual(['Zeta Quiz', 'Alpha Quiz']);
    expect(sortTrigger).not.toHaveClass('opacity-60');

    // Sort by #Qs (high->low), then override directly from time dropdown to Updated (newest)
    await user.click(countHeader);
    expect(countHeader).toHaveAttribute('aria-pressed', 'true');
    expect(sortTrigger).toHaveClass('opacity-60');

    await user.click(sortTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: 'Updated (newest)' }));
    expect(countHeader).toHaveAttribute('aria-pressed', 'false');
    expect(sortTrigger).not.toHaveClass('opacity-60');
    expect(getOrderedNames()).toEqual(['Alpha Quiz', 'Zeta Quiz']);
  });

  it('supports controlled managedQuizId, onManageQuizChange, and pre-fetched managedQuestions without redundant fetches', async () => {
    const user = userEvent.setup();
    const onManageQuizChange = vi.fn();
    const onInspectQuestion = vi.fn();

    const { rerender } = renderSidebar({
      managedQuizId: null,
      onManageQuizChange,
      managedQuestions: [],
      managedQuestionsLoading: false,
      onInspectQuestion,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    // Clicking a quiz row notifies parent instead of calling fetchQuestionsByIds internally
    await user.click(screen.getByRole('button', { name: /^Hematology Midterm/i }));
    expect(onManageQuizChange).toHaveBeenCalledWith('quiz-1');
    expect(fetchQuestionsByIds).not.toHaveBeenCalled();

    // Parent updates managedQuizId and supplies pre-fetched questions
    rerender(
      <QuizBuilderSidebar
        manifest={mockManifest}
        quizzes={mockQuizzes}
        activeQuizId="quiz-1"
        backupStatus={defaultBackupStatus}
        onSelectActiveQuiz={vi.fn()}
        onOpenQuizManager={vi.fn()}
        onCreateQuiz={vi.fn()}
        onPreviewPrebuilt={vi.fn()}
        onClonePrebuilt={vi.fn()}
        managedQuizId="quiz-1"
        onManageQuizChange={onManageQuizChange}
        managedQuestions={mockQuizQuestions}
        managedQuestionsLoading={false}
        onInspectQuestion={onInspectQuestion}
      />,
    );

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText('Hematology Midterm')).toBeInTheDocument();
    expect(within(inlineManager).getByText('Iron Deficiency Anemia')).toBeInTheDocument();
    expect(fetchQuestionsByIds).not.toHaveBeenCalled();

    await user.click(within(inlineManager).getByRole('button', { name: /Question 2:/i }));
    expect(onInspectQuestion).toHaveBeenCalledWith('quiz-1', mockQuizQuestions[1], 1);

    await user.click(within(inlineManager).getByRole('button', { name: /Return/i }));
    expect(onManageQuizChange).toHaveBeenCalledWith(null);
  });

  it('shows horizontal insertion line indicators by midpoint, hides no-op slots, handles container dragLeave, and supports empty-space drops', async () => {
    const onReorderQuizQuestion = vi.fn();

    renderSidebar({
      managedQuizId: 'quiz-1',
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      onReorderQuizQuestion,
      onRemoveQuestionFromQuiz: vi.fn(),
    });

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    const rows = within(inlineManager).getAllByRole('button', { name: /^Question \d+:/i });
    const wrappers = rows.map((row) => row.parentElement as HTMLElement);
    const listContainer = wrappers[0].parentElement as HTMLElement;

    vi.spyOn(listContainer, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 240,
      left: 0,
      right: 240,
      width: 240,
      height: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const mockRowRects = () => {
      rows.forEach((row, idx) => {
        const top = idx * 44;
        const rect = {
          top,
          bottom: top + 40,
          left: 0,
          right: 240,
          width: 240,
          height: 40,
          x: 0,
          y: top,
          toJSON: () => ({}),
        };
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect);
        vi.spyOn(wrappers[idx], 'getBoundingClientRect').mockReturnValue(rect);
      });
    };
    mockRowRects();

    const firePointer = (
      target: Element | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };

    expect(rows[0]).toHaveClass('cursor-grab');

    // 1. Drag row 0 over bottom half of row 2 (even with horizontal pointer drift) -> after indicator on outer wrapper 2, bouncy squish on row 2, floating preview locked to column center & blue line
    firePointer(rows[0], 'pointerdown', 20, 20);
    firePointer(window, 'pointermove', 140, 118);

    expect(rows[0]).toHaveClass('opacity-40', 'border-dashed');
    expect(rows[2]).not.toHaveClass('ring-indigo-500/60');
    expect(wrappers[2].querySelector('[data-drop-indicator="after"]')).toBeInTheDocument();
    expect(rows[2].querySelector('[data-drop-indicator]')).not.toBeInTheDocument();
    expect(rows[2]).toHaveAttribute('data-drop-squish', 'up');
    expect(rows[0]).not.toHaveAttribute('data-drop-squish');
    expect(document.body.style.cursor).toBe('grabbing');
    const previewEl = document.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(previewEl).toBeInTheDocument();
    expect(previewEl.style.left).toBe('0px');
    expect(previewEl.style.top).toBe('131px');
    expect(inlineManager.querySelectorAll('[data-drop-indicator]')).toHaveLength(1);
    expect(within(inlineManager).getByRole('button', { name: 'Remove question 2' })).toHaveClass(
      'pointer-events-none',
    );

    // 2. Moving pointer outside list container clears indicator and parks preview dimmed; re-entering restores it and drops at index 2
    firePointer(window, 'pointermove', 300, 118);
    expect(inlineManager.querySelectorAll('[data-drop-indicator]')).toHaveLength(0);
    expect(previewEl).toHaveAttribute('data-out-of-bounds', 'true');
    expect(previewEl.style.top).toBe('131px');
    firePointer(window, 'pointermove', 20, 118);
    expect(previewEl).not.toHaveAttribute('data-out-of-bounds');
    expect(inlineManager.querySelectorAll('[data-drop-indicator]')).toHaveLength(1);
    firePointer(window, 'pointerup', 20, 118);
    expect(onReorderQuizQuestion).toHaveBeenCalledWith('quiz-1', 0, 2);
    expect(document.body.style.cursor).toBe('');

    // 3. Drag row 0 over top half of row 2 -> before indicator on wrapper 2, parting squish on row 1 (up) and row 2 (down), drops at index 1
    onReorderQuizQuestion.mockClear();
    firePointer(rows[0], 'pointerdown', 20, 20);
    firePointer(window, 'pointermove', 20, 96);
    expect(wrappers[2].querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('data-drop-squish', 'up');
    expect(rows[2]).toHaveAttribute('data-drop-squish', 'down');
    expect(inlineManager.querySelectorAll('[data-drop-indicator]')).toHaveLength(1);
    firePointer(window, 'pointerup', 20, 96);
    expect(onReorderQuizQuestion).toHaveBeenCalledWith('quiz-1', 0, 1);

    // 4. Drag row 2 over top half of row 0 -> before indicator on wrapper 0, drops at index 0
    onReorderQuizQuestion.mockClear();
    firePointer(rows[2], 'pointerdown', 20, 108);
    firePointer(window, 'pointermove', 20, 10);
    expect(wrappers[0].querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(inlineManager.querySelectorAll('[data-drop-indicator]')).toHaveLength(1);
    firePointer(window, 'pointerup', 20, 10);
    expect(onReorderQuizQuestion).toHaveBeenCalledWith('quiz-1', 2, 0);

    // 5. Dragging over current position STILL shows blue indicator and symmetric squish, while drop is a no-op
    onReorderQuizQuestion.mockClear();
    firePointer(rows[1], 'pointerdown', 20, 64);
    // Top half of row 1 (slot 1) -> indicator before row 1, symmetric squish on row 0 (up) and dimmed row 1 (down)
    firePointer(window, 'pointermove', 20, 50);
    expect(wrappers[1].querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(rows[0]).toHaveAttribute('data-drop-squish', 'up');
    expect(rows[1]).toHaveAttribute('data-drop-squish', 'down');
    // Bottom half of row 1 (slot 2) -> indicator before row 2, symmetric squish on dimmed row 1 (up) and row 2 (down)
    firePointer(window, 'pointermove', 20, 76);
    expect(wrappers[2].querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('data-drop-squish', 'up');
    expect(rows[2]).toHaveAttribute('data-drop-squish', 'down');
    firePointer(window, 'pointerup', 20, 76);
    expect(onReorderQuizQuestion).not.toHaveBeenCalled();

    // 6. Dropping in empty space below last row moves dragged row to the end
    onReorderQuizQuestion.mockClear();
    firePointer(rows[0], 'pointerdown', 20, 20);
    firePointer(window, 'pointermove', 20, 220);
    expect(wrappers[2].querySelector('[data-drop-indicator="after"]')).toBeInTheDocument();
    firePointer(window, 'pointerup', 20, 220);
    expect(onReorderQuizQuestion).toHaveBeenCalledWith('quiz-1', 0, 2);
  });

  it('shows active indigo border and ring even with a single quiz and moves highlight when activeQuizId changes', async () => {
    const { rerender, props } = renderSidebar({
      quizzes: [mockQuizzes[0]],
      activeQuizId: 'quiz-1',
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const singleRow = screen.getByRole('button', { name: /^Hematology Midterm/i });
    expect(singleRow).toHaveAttribute('aria-current', 'true');
    expect(singleRow).toHaveClass(
      'border-indigo-400',
      'dark:border-indigo-400/80',
      'ring-2',
      'ring-indigo-500/25',
      'dark:ring-indigo-400/25',
    );

    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={mockQuizzes}
        activeQuizId="quiz-2"
      />,
    );

    const hemaRow = screen.getByRole('button', { name: /^Hematology Midterm/i });
    const bbRow = screen.getByRole('button', { name: /^Blood Bank Review/i });

    expect(hemaRow).not.toHaveAttribute('aria-current');
    expect(hemaRow).toHaveClass('border-[var(--border-color)]');
    expect(hemaRow).not.toHaveClass('border-indigo-400', 'ring-2');

    expect(bbRow).toHaveAttribute('aria-current', 'true');
    expect(bbRow).toHaveClass(
      'border-indigo-400',
      'dark:border-indigo-400/80',
      'ring-2',
      'ring-indigo-500/25',
      'dark:ring-indigo-400/25',
    );
    expect(bbRow).not.toHaveClass('border-[var(--border-color)]');
  });

  it('deselects the active quiz when clicking blank space in the My Quizzes scroll area, and ignores clicks on quiz rows or when none is active', async () => {
    const user = userEvent.setup();
    const { container, props, rerender } = renderSidebar({
      quizzes: mockQuizzes,
      activeQuizId: 'quiz-1',
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const myQuizzesPanel = screen.getByRole('tabpanel', { name: 'My Quizzes' });
    const scrollViewport = myQuizzesPanel.querySelector('div.relative.min-h-0.flex-1 > div') as HTMLElement;
    expect(scrollViewport).not.toBeNull();

    // Clicking a quiz row's timestamp should NOT deselect
    const timestamps = myQuizzesPanel.querySelectorAll('[data-quiz-row="true"] > span');
    expect(timestamps.length).toBeGreaterThan(0);
    await user.click(timestamps[0] as HTMLElement);
    expect(props.onSelectActiveQuiz).not.toHaveBeenCalled();

    // Clicking the inactive quiz row button selects that quiz, does not deselect
    const bbRow = screen.getByRole('button', { name: /^Blood Bank Review/i });
    await user.click(bbRow);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledTimes(1);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledWith('quiz-2');
    (props.onSelectActiveQuiz as ReturnType<typeof vi.fn>).mockClear();

    // Clicking blank space in the scroll viewport deselects the active quiz
    await user.click(scrollViewport);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledTimes(1);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledWith(null);
    (props.onSelectActiveQuiz as ReturnType<typeof vi.fn>).mockClear();

    // Clicking blank space in the inner content wrapper outside quiz rows also deselects
    const innerContent = scrollViewport.firstElementChild as HTMLElement;
    expect(innerContent).not.toBeNull();
    await user.click(innerContent);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledTimes(1);
    expect(props.onSelectActiveQuiz).toHaveBeenCalledWith(null);
    (props.onSelectActiveQuiz as ReturnType<typeof vi.fn>).mockClear();

    // Rerender with activeQuizId={null}: no row has active styling, and blank-space click is a no-op
    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={mockQuizzes}
        activeQuizId={null}
      />,
    );

    const hemaRow = screen.getByRole('button', { name: /^Hematology Midterm/i });
    const bbRowAfter = screen.getByRole('button', { name: /^Blood Bank Review/i });
    expect(hemaRow).not.toHaveAttribute('aria-current');
    expect(hemaRow).not.toHaveClass('border-indigo-400', 'ring-2');
    expect(bbRowAfter).not.toHaveAttribute('aria-current');
    expect(bbRowAfter).not.toHaveClass('border-indigo-400', 'ring-2');

    await user.click(scrollViewport);
    expect(props.onSelectActiveQuiz).not.toHaveBeenCalled();
    expect(container).toBeTruthy();
  });

  it('hides Return, renders Preview and Export side-by-side when showReturnButton={false}, and slides back on external managedQuizId reset', async () => {
    const user = userEvent.setup();
    const onPreviewQuiz = vi.fn();

    const { rerender, props } = renderSidebar({
      managedQuizId: 'quiz-1',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      showReturnButton: false,
      onPreviewQuiz,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).queryByRole('button', { name: /Return/i })).not.toBeInTheDocument();

    const previewButton = within(inlineManager).getByRole('button', { name: /Preview/i });
    const exportButton = within(inlineManager).getByRole('button', { name: /^Share$/i });
    expect(previewButton).toBeInTheDocument();
    expect(exportButton).toBeInTheDocument();
    expect(previewButton).toHaveClass('w-full', 'rounded-xl');
    expect(exportButton).toHaveClass('w-full', 'rounded-xl');
    expect(previewButton.parentElement).toBe(exportButton.parentElement);
    expect(previewButton.parentElement).toHaveClass('grid', 'grid-cols-2');
    expect(exportButton).toHaveAttribute('aria-pressed', 'false');
    expect(exportButton.querySelector('svg')).toHaveClass('lucide-share');

    await user.click(previewButton);
    expect(onPreviewQuiz).toHaveBeenCalledWith(mockQuizzes[0], mockQuizQuestions);

    vi.useFakeTimers();
    try {
      rerender(
        <QuizBuilderSidebar
          {...props}
          managedQuizId={null}
          managedQuestions={[]}
        />,
      );

      expect(screen.getByLabelText('Inline Quiz Manager').parentElement).toHaveClass('w-[200%]');

      act(() => {
        vi.advanceTimersByTime(350);
      });

      expect(screen.queryByLabelText('Inline Quiz Manager')).not.toBeInTheDocument();
      expect(screen.getByRole('tablist', { name: 'Quiz Builder mode' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows delivered/pool badge in My Quizzes and renders collapsible sections/groups in inline manager', async () => {
    const user = userEvent.setup();
    const onInspectQuestion = vi.fn();
    const structuredQuizzes: QuizWorkspaceRecord[] = [
      {
        ...mockQuizzes[0],
        structure: {
          items: [
            {
              type: 'section',
              id: 'sec-1',
              title: 'Heme Part',
              shuffle: true,
              items: [
                { type: 'question', questionId: 'q1' },
                {
                  type: 'group',
                  id: 'grp-1',
                  title: 'Pool A',
                  pickCount: 1,
                  questionIds: ['q2', 'q3'],
                },
              ],
            },
          ],
        },
      },
    ];

    const { rerender, props } = renderSidebar({
      quizzes: structuredQuizzes,
      activeQuizId: 'quiz-1',
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    // Badge displays 2/3 when 1 standalone + 1 pick-1 group of 2
    expect(screen.getByText('2/3')).toBeInTheDocument();

    rerender(
      <QuizBuilderSidebar
        {...props}
        managedQuizId="quiz-1"
        onManageQuizChange={vi.fn()}
        managedQuestions={mockQuizQuestions}
        managedQuestionsLoading={false}
        onInspectQuestion={onInspectQuestion}
      />,
    );

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText('Heme Part')).toBeInTheDocument();
    expect(within(inlineManager).getByText('Pool A')).toBeInTheDocument();
    expect(within(inlineManager).queryByText('1/2')).not.toBeInTheDocument();
    expect(within(inlineManager).getByText('#2')).toBeInTheDocument();
    expect(within(inlineManager).getByText('2a')).toBeInTheDocument();
    expect(within(inlineManager).getByText('2b')).toBeInTheDocument();

    await user.click(within(inlineManager).getByRole('button', { name: /Question 2a:/i }));
    expect(onInspectQuestion).toHaveBeenCalledWith('quiz-1', mockQuizQuestions[1], 1);

    // Collapsing the group hides its member rows
    await user.click(within(inlineManager).getByRole('button', { name: /Toggle group Pool A/i }));
    expect(within(inlineManager).queryByRole('button', { name: /Question 2a:/i })).not.toBeInTheDocument();
  });

  it('supports equal-width sidebar Section/Group footer buttons, hover insert line, and horizontal outline drop line', async () => {
    const user = userEvent.setup();
    const onAddQuizSection = vi.fn();
    const onAddQuizGroup = vi.fn();
    const onInspectQuestion = vi.fn();
    const onReorderQuizContainerItem = vi.fn();

    const structuredQuizzes: QuizWorkspaceRecord[] = [
      {
        ...mockQuizzes[0],
        structure: {
          items: [
            {
              type: 'section',
              id: 'sec-1',
              title: 'Heme Part',
              shuffle: false,
              items: [
                { type: 'question', questionId: 'q1' },
                { type: 'question', questionId: 'q2' },
                {
                  type: 'group',
                  id: 'grp-1',
                  title: 'Pool A',
                  pickCount: 1,
                  questionIds: ['q3'],
                },
              ],
            },
          ],
        },
      },
    ];

    renderSidebar({
      quizzes: structuredQuizzes,
      activeQuizId: 'quiz-1',
      managedQuizId: 'quiz-1',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      onAddQuizSection,
      onAddQuizGroup,
      onInspectQuestion,
      onReorderQuizContainerItem,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    const footer = within(inlineManager).getByLabelText('Add quiz section or group');
    expect(footer).toHaveClass('grid', 'grid-cols-2');

    await user.click(within(footer).getByRole('button', { name: /\+ Section/i }));
    expect(onAddQuizSection).toHaveBeenCalledWith('quiz-1');

    await user.click(within(footer).getByRole('button', { name: /\+ Group/i }));
    expect(onAddQuizGroup).toHaveBeenCalledWith('quiz-1', null);

    // Click hover insert line (+) above the section -> + Section calls onAddQuizSection(quiz-1, 0) without inspecting
    await user.click(
      within(inlineManager).getByRole('button', {
        name: /Insert section or group before section Heme Part/i,
      }),
    );
    await user.click(
      within(within(inlineManager).getByRole('group', { name: 'Insert container options' })).getByRole(
        'button',
        { name: /\+ Section/i },
      ),
    );
    expect(onAddQuizSection).toHaveBeenCalledWith('quiz-1', 0);
    expect(onInspectQuestion).not.toHaveBeenCalled();

    // Hovering top half vs bottom half of Question 1 toggles above/below insert line and inserts at 0 vs 1
    const q1Row = within(inlineManager).getByRole('button', { name: /Question 1:/i });
    const q2Row = within(inlineManager).getByRole('button', { name: /Question 2:/i });
    const q1Wrapper = q1Row.parentElement as HTMLElement;
    const q2Wrapper = q2Row.parentElement as HTMLElement;
    vi.spyOn(q1Wrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 40,
      height: 40,
      left: 0,
      right: 260,
      width: 260,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(q2Wrapper, 'getBoundingClientRect').mockReturnValue({
      top: 44,
      bottom: 84,
      height: 40,
      left: 0,
      right: 260,
      width: 260,
      x: 0,
      y: 44,
      toJSON: () => ({}),
    });
    fireEvent.mouseMove(q1Wrapper, { clientY: 10 });
    expect(q1Wrapper.querySelector('[data-insert-position="above"]')).toHaveAttribute(
      'data-insert-visible',
      'true',
    );
    expect(q1Wrapper.querySelector('[data-insert-position="below"]')).toHaveAttribute(
      'data-insert-visible',
      'false',
    );
    fireEvent.mouseMove(q1Wrapper, { clientY: 32 });
    expect(q1Wrapper.querySelector('[data-insert-position="above"]')).toHaveAttribute(
      'data-insert-visible',
      'false',
    );
    expect(q1Wrapper.querySelector('[data-insert-position="below"]')).toHaveAttribute(
      'data-insert-visible',
      'true',
    );
    await user.click(
      within(q1Wrapper).getByRole('button', { name: /Insert group after question #1/i }),
    );
    await user.click(
      within(within(q1Wrapper).getByRole('group', { name: 'Insert container options' })).getByRole(
        'button',
        { name: /\+ Group/i },
      ),
    );
    expect(onAddQuizGroup).toHaveBeenCalledWith('quiz-1', 'sec-1', 1);

    // Drag Question 2 over Question 1 -> shows horizontal [data-drop-indicator="before"] on outer wrapper without ring-2
    const firePointer = (
      target: Element | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };
    firePointer(q2Row, 'pointerdown', 20, 60);
    firePointer(window, 'pointermove', 20, 10);
    expect(q1Wrapper.querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(q1Row.className).not.toContain('ring-2');
    firePointer(window, 'pointerup', 20, 10);
    expect(onReorderQuizContainerItem).toHaveBeenCalledWith(
      'quiz-1',
      { type: 'section', sectionId: 'sec-1' },
      1,
      0,
    );
  });

  it('disables Export when quiz has 0 questions or while loading, and slides Export panel in/out horizontally', async () => {
    const emptyQuiz: QuizWorkspaceRecord = {
      ...mockQuizzes[0],
      id: 'quiz-empty',
      questionIds: [],
    };
    const { rerender, props } = renderSidebar({
      quizzes: [emptyQuiz, mockQuizzes[1]],
      managedQuizId: 'quiz-empty',
      onManageQuizChange: vi.fn(),
      managedQuestions: [],
      managedQuestionsLoading: false,
      showReturnButton: true,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    const returnButton = within(inlineManager).getByRole('button', { name: /Return/i });
    const exportButton = within(inlineManager).getByRole('button', { name: /^Share$/i });
    expect(returnButton.parentElement).toHaveClass('grid', 'grid-cols-3');
    expect(returnButton).toHaveClass('return-card');
    expect(returnButton.querySelector('svg')?.parentElement).toHaveClass('return-chevron-hover');
    expect(exportButton).toBeDisabled();

    // Loading state also disables Export
    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={mockQuizzes}
        managedQuizId="quiz-1"
        managedQuestions={[]}
        managedQuestionsLoading={true}
      />,
    );
    expect(within(inlineManager).getByRole('button', { name: /^Share$/i })).toBeDisabled();

    // Loaded state enables Export
    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={mockQuizzes}
        managedQuizId="quiz-1"
        managedQuestions={mockQuizQuestions}
        managedQuestionsLoading={false}
      />,
    );
    const enabledExportBtn = within(inlineManager).getByRole('button', { name: /^Share$/i });
    expect(enabledExportBtn).toBeEnabled();

    vi.useFakeTimers();
    try {
      // Slide into Export card
      fireEvent.click(enabledExportBtn);
      expect(enabledExportBtn).toHaveAttribute('aria-pressed', 'true');
      expect(enabledExportBtn.className).toContain('bg-[var(--cream-surface)]');

      const exportCard = within(inlineManager).getByLabelText('Export Quiz');
      const middleTrack = exportCard.parentElement!.parentElement!;
      expect(middleTrack).toHaveClass('w-[200%]');

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).queryByLabelText('Quiz Questions')).not.toBeInTheDocument();
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();
      expect(
        within(exportCard).queryByRole('button', { name: /Back to quiz questions/i }),
      ).not.toBeInTheDocument();

      // Slide back via bottom Outline button
      const outlineReturnBtn = within(inlineManager).getByRole('button', { name: /^Outline$/i });
      expect(outlineReturnBtn).toHaveClass('return-card', 'w-full', 'min-h-[58px]');
      expect(outlineReturnBtn.querySelector('svg')?.parentElement).toHaveClass('return-chevron-hover');
      fireEvent.click(outlineReturnBtn);
      expect(within(inlineManager).getByLabelText('Quiz Questions')).toBeInTheDocument();
      expect(
        within(inlineManager).getByRole('button', { name: /^Share$/i }),
      ).toHaveAttribute('aria-pressed', 'false');

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).queryByLabelText('Export Quiz')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('slides Export view back to Outline on pointerdown or wheel/scroll outside the right sidebar without blocking outside actions', async () => {
    const outsideClickSpy = vi.fn();
    render(
      <div>
        <main>
          <button type="button" onClick={outsideClickSpy}>
            Outside Action
          </button>
        </main>
        <aside>
          <QuizBuilderSidebar
            manifest={mockManifest}
            quizzes={mockQuizzes}
            activeQuizId="quiz-1"
            backupStatus={null}
            onSelectActiveQuiz={vi.fn()}
            onOpenQuizManager={vi.fn()}
            onCreateQuiz={vi.fn()}
            managedQuizId="quiz-1"
            onManageQuizChange={vi.fn()}
            managedQuestions={mockQuizQuestions}
            managedQuestionsLoading={false}
            showReturnButton={false}
          />
        </aside>
      </div>,
    );

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    const outsideBtn = screen.getByRole('button', { name: 'Outside Action' });

    vi.useFakeTimers();
    try {
      // Open Export view
      fireEvent.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();

      // Interacting inside the right sidebar (top quiz-name card + Export card) keeps Export open
      fireEvent.pointerDown(within(inlineManager).getByText('Hematology Midterm'));
      fireEvent.wheel(within(inlineManager).getByLabelText('Export Quiz'));
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();
      expect(within(inlineManager).queryByLabelText('Quiz Questions')).not.toBeInTheDocument();

      // Clicking outside the sidebar slides Export back AND allows the outside click to proceed
      fireEvent.pointerDown(outsideBtn);
      fireEvent.click(outsideBtn);
      expect(outsideClickSpy).toHaveBeenCalledTimes(1);
      expect(within(inlineManager).getByLabelText('Quiz Questions')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).queryByLabelText('Export Quiz')).not.toBeInTheDocument();

      // Open Export view again, then wheel outside the sidebar -> slides Export back
      fireEvent.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();

      fireEvent.wheel(outsideBtn);
      expect(within(inlineManager).getByLabelText('Quiz Questions')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(within(inlineManager).queryByLabelText('Export Quiz')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets Export pane back to Questions when switching managedQuizId or emptying the quiz', async () => {
    const user = userEvent.setup();
    const { rerender, props } = renderSidebar({
      managedQuizId: 'quiz-1',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      showReturnButton: false,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    await user.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));
    await waitFor(() => {
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();
    });

    // Switch quiz -> resets back to Questions
    rerender(
      <QuizBuilderSidebar
        {...props}
        managedQuizId="quiz-2"
        managedQuestions={[mockQuizQuestions[0]]}
        managedQuestionsLoading={false}
      />,
    );
    await waitFor(() => {
      expect(within(inlineManager).queryByLabelText('Export Quiz')).not.toBeInTheDocument();
    });
    expect(within(inlineManager).getByLabelText('Quiz Questions')).toBeInTheDocument();

    // Open Export on quiz-2, then empty its questions -> resets back to Questions
    await user.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));
    await waitFor(() => {
      expect(within(inlineManager).getByLabelText('Export Quiz')).toBeInTheDocument();
    });

    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={[mockQuizzes[0], { ...mockQuizzes[1], questionIds: [] }]}
        managedQuizId="quiz-2"
        managedQuestions={[]}
        managedQuestionsLoading={false}
      />,
    );
    await waitFor(() => {
      expect(within(inlineManager).queryByLabelText('Export Quiz')).not.toBeInTheDocument();
    });
  });

  it('provides LMS, Document/Print, Share, JSON, and Community Share options inside the Export panel', async () => {
    const user = userEvent.setup();
    vi.mocked(triggerTextDownload).mockClear();
    vi.mocked(triggerBlobDownload).mockClear();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const onOpenLocalOnlyModal = vi.fn();
    const onNotice = vi.fn();
    const groupedQuiz: QuizWorkspaceRecord = {
      ...mockQuizzes[0],
      structure: {
        items: [
          {
            type: 'group',
            id: 'grp-1',
            title: 'Pool A',
            pickCount: 1,
            questionIds: ['q1', 'q2'],
          },
          { type: 'question', questionId: 'q3' },
        ],
      },
    };

    const { rerender, props } = renderSidebar({
      quizzes: [groupedQuiz, mockQuizzes[1]],
      managedQuizId: 'quiz-1',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      onOpenLocalOnlyModal,
      onNotice,
      githubSession: null,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    await user.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));

    const exportCard = await within(inlineManager).findByLabelText('Export Quiz');

    // Group Pool Mode toggle shown because quiz has a group
    const groupModeGroup = within(exportCard).getByRole('group', { name: 'Group export mode' });
    await user.click(within(groupModeGroup).getByRole('button', { name: /Drawn Form/i }));
    expect(within(groupModeGroup).getByRole('button', { name: /Drawn Form/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // D2L Brightspace .csv button is removed
    expect(
      within(exportCard).queryByRole('button', { name: /D2L Brightspace.*\.csv/i }),
    ).not.toBeInTheDocument();

    // Async text exports (Aiken, HTML, Markdown) and sync JSON export
    const aikenButton = within(exportCard).getByRole('button', { name: /Aiken Format/i });
    await user.click(aikenButton);
    await waitFor(() => {
      expect(triggerTextDownload).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringMatching(/_Aiken\.txt$/),
        'text/plain;charset=utf-8',
      );
      expect(aikenButton).toBeEnabled();
    });

    // Answer Key & Rationales checkbox is removed
    expect(within(exportCard).queryByRole('checkbox')).not.toBeInTheDocument();

    const htmlButton = within(exportCard).getByRole('button', { name: /Printable HTML/i });
    await user.click(htmlButton);
    await waitFor(() => {
      expect(triggerTextDownload).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringMatching(/_printable\.html$/),
        'text/html;charset=utf-8',
      );
      expect(htmlButton).toBeEnabled();
    });

    const markdownButton = within(exportCard).getByRole('button', { name: /Printable Markdown/i });
    await user.click(markdownButton);
    await waitFor(() => {
      expect(triggerTextDownload).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringMatching(/\.md$/),
        'text/markdown;charset=utf-8',
      );
      expect(markdownButton).toBeEnabled();
    });

    await user.click(within(exportCard).getByRole('button', { name: /Export Quiz JSON/i }));
    expect(triggerTextDownload).toHaveBeenCalledWith(
      expect.stringContaining('"Hematology Midterm"'),
      expect.stringMatching(/\.json$/),
      'application/json;charset=utf-8',
    );
    expect(onNotice).toHaveBeenCalledWith('Exported "Hematology Midterm" as JSON.');

    // Async blob exports (D2L Package, QTI 1.2, QTI 2.1, Word .docx)
    await user.click(within(exportCard).getByRole('button', { name: /D2L Brightspace Package/i }));
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        expect.stringMatching(/_D2L_Package\.zip$/),
      );
    });

    await user.click(within(exportCard).getByRole('button', { name: /IMS QTI 1\.2/i }));
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        expect.stringMatching(/_QTI_1\.2\.zip$/),
      );
    });

    await user.click(within(exportCard).getByRole('button', { name: /IMS QTI 2\.1/i }));
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        expect.stringMatching(/_QTI_2\.1\.zip$/),
      );
    });

    await user.click(within(exportCard).getByRole('button', { name: /Word Exam \+ Key/i }));
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        expect.stringMatching(/\.docx$/),
      );
    });

    // Copy Educator & Practice links
    await user.click(within(exportCard).getByRole('button', { name: /Copy Educator Remix Link/i }));
    expect(writeText).toHaveBeenCalledTimes(1);
    const parsedEducator = parsePrebuiltLocationHash(writeText.mock.calls[0][0] as string);
    expect(parsedEducator?.mode).toBe('educator');

    await user.click(within(exportCard).getByRole('button', { name: /Copy Student Practice Link/i }));
    expect(writeText).toHaveBeenCalledTimes(2);
    const parsedPractice = parsePrebuiltLocationHash(writeText.mock.calls[1][0] as string);
    expect(parsedPractice?.mode).toBe('practice');

    // Static Community Share section (no collapsible toggle, no inputs, no CC0 notice)
    expect(within(exportCard).getByText('Community Share')).toBeInTheDocument();
    expect(
      within(exportCard).queryByRole('button', { name: /Community Share/i }),
    ).not.toBeInTheDocument();
    expect(
      within(exportCard).queryByRole('button', { name: /Advanced Share/i }),
    ).not.toBeInTheDocument();
    expect(within(exportCard).queryByLabelText('Share author')).not.toBeInTheDocument();
    expect(within(exportCard).queryByLabelText('Share institution')).not.toBeInTheDocument();
    expect(within(exportCard).queryByLabelText('Share tags')).not.toBeInTheDocument();
    expect(
      within(exportCard).queryByText(/CC0 1\.0 Public Domain/i),
    ).not.toBeInTheDocument();

    // Logged out: shows Local Only — GitHub Login button, hides Submit to Community Catalog
    expect(
      within(exportCard).queryByRole('link', { name: /Submit to Community Catalog/i }),
    ).not.toBeInTheDocument();
    const localOnlyBtn = within(exportCard).getByRole('button', {
      name: /Local Only — GitHub Login/i,
    });
    await user.click(localOnlyBtn);
    expect(onOpenLocalOnlyModal).toHaveBeenCalledTimes(1);

    // Logged in: shows only Submit to Community Catalog link with author from GitHub profile
    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={[groupedQuiz, mockQuizzes[1]]}
        managedQuizId="quiz-1"
        managedQuestions={mockQuizQuestions}
        managedQuestionsLoading={false}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
        onNotice={onNotice}
        githubSession={{
          accessToken: 'tok-123',
          username: 'faculty',
          name: 'Faculty User',
          avatarUrl: 'https://example.org/avatar.png',
          scopes: ['gist'],
          connectedAt: '2026-01-01T00:00:00.000Z',
          authMethod: 'pat',
        }}
      />,
    );

    expect(
      within(exportCard).queryByRole('button', { name: /Local Only — GitHub Login/i }),
    ).not.toBeInTheDocument();
    expect(
      within(exportCard).queryByRole('button', { name: /Publish Public Pre-Built Gist/i }),
    ).not.toBeInTheDocument();
    expect(
      within(exportCard).queryByText(/CC0 1\.0 Public Domain/i),
    ).not.toBeInTheDocument();

    const catalogLink = within(exportCard).getByRole('link', {
      name: /Submit to Community Catalog/i,
    });
    expect(catalogLink).toHaveAttribute('href', expect.stringContaining('github.com'));
    expect(catalogLink).toHaveAttribute('href', expect.stringContaining('Faculty%20User'));
  });

  it('renders a separate trash button in the Manage column and confirms before deleting', async () => {
    const user = userEvent.setup();
    const onDeleteQuiz = vi.fn().mockResolvedValue(undefined);
    const onManageQuizChange = vi.fn();

    renderSidebar({
      onDeleteQuiz,
      onManageQuizChange,
    });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    const deleteBtn = screen.getByRole('button', { name: 'Delete quiz Hematology Midterm' });
    expect(deleteBtn).toBeInTheDocument();
    // Both active and inactive rows keep trash collapsed until hover/focus-within
    for (const btn of [
      deleteBtn,
      screen.getByRole('button', { name: 'Delete quiz Blood Bank Review' }),
    ]) {
      expect(btn).toHaveClass(
        'w-0',
        'opacity-0',
        'translate-x-2',
        'group-hover/row:w-7',
        'group-hover/row:opacity-100',
      );
    }
    // Separate from the row's inline-manage button
    const rowBtn = screen.getByRole('button', { name: /^Hematology Midterm/i });
    expect(rowBtn).not.toContainElement(deleteBtn);

    await user.click(deleteBtn);
    expect(onManageQuizChange).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: 'Delete Quiz?' });
    expect(within(dialog).getByText('Hematology Midterm')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Delete Quiz?' })).not.toBeInTheDocument();
    expect(onDeleteQuiz).not.toHaveBeenCalled();

    await user.click(deleteBtn);
    const reopenedDialog = screen.getByRole('dialog', { name: 'Delete Quiz?' });
    await user.click(within(reopenedDialog).getByRole('button', { name: 'Delete Quiz' }));

    await waitFor(() => {
      expect(onDeleteQuiz).toHaveBeenCalledWith('quiz-1');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Delete Quiz?' })).not.toBeInTheDocument();
    });
  });

  it('allows dragging a section in the outline above a leading root question to place it at index 0', () => {
    const onMoveQuizSection = vi.fn();

    const structuredQuizzes: QuizWorkspaceRecord[] = [
      {
        ...mockQuizzes[0],
        structure: {
          items: [
            { type: 'question', questionId: 'q1' },
            {
              type: 'section',
              id: 'sec-1',
              title: 'Heme Part',
              shuffle: false,
              items: [{ type: 'question', questionId: 'q2' }],
            },
          ],
        },
      },
    ];

    renderSidebar({
      quizzes: structuredQuizzes,
      activeQuizId: 'quiz-1',
      managedQuizId: 'quiz-1',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      showReturnButton: true,
      onReorderQuizQuestion: vi.fn(),
      onReorderQuizContainerItem: vi.fn(),
      onMoveQuizSection,
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    const q1Row = within(inlineManager).getByRole('button', { name: /Question 1:/i });
    const q1Wrapper = q1Row.parentElement as HTMLElement;
    const outlineList = q1Wrapper.parentElement as HTMLElement;
    const secLabel = within(inlineManager).getByText('Heme Part');
    const secRow = secLabel.closest('.cursor-grab') as HTMLElement;

    const makeRect = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 220,
        width: 220,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(outlineList, 'getBoundingClientRect').mockReturnValue(makeRect(0, 400));
    vi.spyOn(q1Wrapper, 'getBoundingClientRect').mockReturnValue(makeRect(10, 40));
    vi.spyOn(secRow, 'getBoundingClientRect').mockReturnValue(makeRect(60, 80));

    const firePointer = (
      target: Element | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };

    firePointer(secRow, 'pointerdown', 20, 80);
    firePointer(window, 'pointermove', 20, 20);
    expect(q1Wrapper.querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    firePointer(window, 'pointerup', 20, 20);

    expect(onMoveQuizSection).toHaveBeenCalledWith('quiz-1', 'sec-1', 0);
  });

  it('displays MLS | Medical Laboratory Scientist under Generalist section without quiz tags and opens adaptive outline + export', async () => {
    const user = userEvent.setup();
    const adaptiveItem: PreBuiltQuizSummary = {
      id: 'ascp_mls_adaptive_cat',
      section: 'Generalist',
      kind: 'adaptive',
      title: 'MLS | Medical Laboratory Scientist',
      description: 'Adaptive CAT',
      author: 'MLS OER',
      license: 'CC0-1.0',
      tags: ['Pre-Built', 'ASCP BOC', 'Adaptive'],
      questionIds: [],
      questionCount: 100,
      disciplineCounts: { BB: 500, CH: 500 },
      bloomCounts: { RE: 200, UN: 400, AP: 300, AN: 100 },
      avgDifficulty: 4.0,
      estimatedMinutes: 150,
      adaptiveConfig: {
        engine: 'rasch-1pl-eap',
        cutDifficulty: 4.5,
        passingScore: 400,
        scaleSlope: 140,
        allowedDisciplines: ['BB', 'CH'],
        disciplineWeights: [
          { disciplineCode: 'BB', targetPct: 50, minPct: 45, maxPct: 55 },
          { disciplineCode: 'CH', targetPct: 50, minPct: 45, maxPct: 55 },
        ],
        presets: [
          { id: 'full', label: 'Full', questionCount: 100, timeLimitMinutes: 150, description: '' },
          { id: 'half', label: 'Half', questionCount: 50, timeLimitMinutes: 75, description: '' },
        ],
        defaultPresetId: 'full',
        defaultMode: 'exam',
        topKRandomization: 8,
        poolQuestionCount: 1000,
        shardCount: 2,
      },
    };
    vi.mocked(fetchPrebuiltCatalog).mockResolvedValue([adaptiveItem]);
    const onInspectAdaptiveDiscipline = vi.fn();
    const { props } = renderSidebar({ onInspectAdaptiveDiscipline });

    await waitFor(() => {
      expect(fetchPrebuiltCatalog).toHaveBeenCalledWith(mockManifest);
    });

    await user.click(screen.getByRole('tab', { name: /Pre-Builts/i }));
    const prebuiltsPanel = screen.getByRole('tabpanel', { name: 'Pre-Builts' });
    expect(within(prebuiltsPanel).getByText('Generalist')).toBeInTheDocument();

    const cardBtn = within(prebuiltsPanel).getByRole('button', {
      name: 'MLS | Medical Laboratory Scientist',
    });
    const acronymEl = within(cardBtn).getByText('MLS');
    const pipeEl = within(cardBtn).getByText('|');
    const nameEl = within(cardBtn).getByText('Medical Laboratory Scientist');
    expect(acronymEl).toHaveClass('w-11', 'text-center');
    expect(pipeEl).toHaveClass('text-[var(--text-secondary)]/60');
    expect(nameEl).toBeInTheDocument();
    expect(within(cardBtn).queryByText('Pre-Built')).not.toBeInTheDocument();
    expect(within(cardBtn).queryByText('ASCP BOC')).not.toBeInTheDocument();
    expect(within(cardBtn).queryByText('Adaptive')).not.toBeInTheDocument();
    expect(within(cardBtn).queryByText(/Qs/i)).not.toBeInTheDocument();

    await user.click(cardBtn);

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText('MLS | Medical Laboratory Scientist')).toBeInTheDocument();
    expect(within(inlineManager).queryByText('Pre-Built')).not.toBeInTheDocument();
    expect(within(inlineManager).queryByText('ASCP BOC')).not.toBeInTheDocument();
    expect(within(inlineManager).queryByText('Adaptive')).not.toBeInTheDocument();
    expect(within(inlineManager).getByText('Outline')).toBeInTheDocument();
    expect(within(inlineManager).getAllByText('50 Qs')).toHaveLength(2);
    expect(within(inlineManager).getAllByText('50%')).toHaveLength(2);

    const bbRowBtn = within(inlineManager).getByRole('button', { name: /BB/i });
    expect(bbRowBtn.querySelectorAll('span')).toHaveLength(4);
    await user.click(bbRowBtn);
    expect(onInspectAdaptiveDiscipline).toHaveBeenCalledWith('BB');

    await user.click(within(inlineManager).getByRole('button', { name: /^Preview$/i }));
    expect(props.onPreviewPrebuilt).toHaveBeenCalledWith(adaptiveItem);

    await user.click(within(inlineManager).getByRole('button', { name: /^Share$/i }));
    expect(
      await within(inlineManager).findByRole('button', { name: /Copy Student Practice Link/i }),
    ).toBeInTheDocument();
    expect(
      within(inlineManager).getByRole('button', { name: /Clone to My Quizzes/i }),
    ).toBeInTheDocument();
    const outlineReturnBtn = within(inlineManager).getByRole('button', { name: /^Outline$/i });
    await user.click(outlineReturnBtn);
    expect(await within(inlineManager).findByText('Outline')).toBeInTheDocument();
  });

  it('displays topic names without Roman numerals or raw topic codes in topic-based adaptive prebuilt Outline', async () => {
    const user = userEvent.setup();
    const bbAdaptiveItem: PreBuiltQuizSummary = {
      id: 'ascp_bb_adaptive_cat',
      section: 'Scientist',
      kind: 'adaptive',
      title: 'BB | Scientist in Blood Banking',
      description: 'Adaptive CAT',
      author: 'MLS OER',
      license: 'CC0-1.0',
      tags: ['Pre-Built', 'ASCP BOC', 'Adaptive'],
      questionIds: [],
      questionCount: 100,
      disciplineCounts: { BB_01: 500, BB_02: 500 },
      bloomCounts: { RE: 200, UN: 400, AP: 300, AN: 100 },
      avgDifficulty: 4.0,
      estimatedMinutes: 150,
      adaptiveConfig: {
        engine: 'rasch-1pl-eap',
        guidelineCode: 'BB',
        quotaDimension: 'topic',
        cutDifficulty: 3.5,
        passingScore: 400,
        scaleSlope: 100,
        allowedDisciplines: ['BB'],
        disciplineWeights: [
          { disciplineCode: 'BB_01', label: 'Blood Products', romanNumeral: 'I', targetPct: 50, minPct: 45, maxPct: 55 },
          { disciplineCode: 'BB_02', label: 'Blood Group Systems', romanNumeral: 'II', targetPct: 50, minPct: 45, maxPct: 55 },
        ],
        presets: [
          { id: 'full', label: 'Full', questionCount: 100, timeLimitMinutes: 150, description: '' },
        ],
        defaultPresetId: 'full',
        defaultMode: 'exam',
        topKRandomization: 8,
        poolQuestionCount: 1000,
        shardCount: 2,
      },
    };
    vi.mocked(fetchPrebuiltCatalog).mockResolvedValue([bbAdaptiveItem]);
    renderSidebar();

    await user.click(screen.getByRole('tab', { name: /Pre-Builts/i }));
    const prebuiltsPanel = screen.getByRole('tabpanel', { name: 'Pre-Builts' });
    await user.click(
      within(prebuiltsPanel).getByRole('button', { name: 'BB | Scientist in Blood Banking' }),
    );

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    expect(within(inlineManager).getByText('Blood Products')).toBeInTheDocument();
    expect(within(inlineManager).getByText('Blood Group Systems')).toBeInTheDocument();
    expect(within(inlineManager).queryByText('BB_01')).not.toBeInTheDocument();
    expect(within(inlineManager).queryByText('I | Blood Products')).not.toBeInTheDocument();
  });

  it('highlights the active question in flat list, centers it via autoscroll, pauses on pointer hover, and disables autoscroll when custom-sorted', async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderSidebar({
      managedQuizId: 'quiz-1',
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      activeQuizQuestionId: 'q1',
    });

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    const row1 = within(inlineManager).getByRole('button', { name: /Question 1:/i });
    const row2 = within(inlineManager).getByRole('button', { name: /Question 2:/i });
    const row3 = within(inlineManager).getByRole('button', { name: /Question 3:/i });

    expect(row1).toHaveAttribute('data-active-question', 'true');
    expect(row1).toHaveAttribute('aria-current', 'true');
    expect(row1).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');
    expect(row2).not.toHaveAttribute('data-active-question');

    // Mock scrollable container and row geometries for autoscroll verification
    const scrollEl = inlineManager.querySelector('.overflow-y-auto') as HTMLDivElement | null;
    expect(scrollEl).not.toBeNull();
    if (!scrollEl) return;

    Object.defineProperty(scrollEl, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(scrollEl, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(scrollEl, 'scrollTop', { value: 0, writable: true, configurable: true });
    scrollEl.getBoundingClientRect = () =>
      ({ top: 0, bottom: 200, left: 0, right: 300, width: 300, height: 200 }) as DOMRect;
    const scrollToMock = vi.fn(({ top }: { top: number }) => {
      scrollEl.scrollTop = top;
    });
    scrollEl.scrollTo = scrollToMock as unknown as typeof scrollEl.scrollTo;

    const row3Wrapper = row3.parentElement as HTMLElement;
    row3Wrapper.getBoundingClientRect = () =>
      ({ top: 380, bottom: 420, left: 0, right: 300, width: 300, height: 40 }) as DOMRect;
    const row2Wrapper = row2.parentElement as HTMLElement;
    row2Wrapper.getBoundingClientRect = () =>
      ({ top: 180, bottom: 220, left: 0, right: 300, width: 300, height: 40 }) as DOMRect;

    // Changing activeQuizQuestionId to q3 smoothly centers row 3 (center 400 -> scrollTop 300)
    rerender(<QuizBuilderSidebar {...props} activeQuizQuestionId="q3" />);
    expect(row3).toHaveAttribute('data-active-question', 'true');
    expect(scrollToMock).toHaveBeenCalledWith({ top: 300, behavior: 'smooth' });

    // Hovering over the list pauses autoscroll
    scrollToMock.mockClear();
    fireEvent.pointerEnter(scrollEl);
    rerender(<QuizBuilderSidebar {...props} activeQuizQuestionId="q2" />);
    expect(row2).toHaveAttribute('data-active-question', 'true');
    expect(scrollToMock).not.toHaveBeenCalled();

    // Leaving the list resumes autoscroll on the next active question change
    fireEvent.pointerLeave(scrollEl);
    rerender(<QuizBuilderSidebar {...props} activeQuizQuestionId="q3" />);
    expect(scrollToMock).toHaveBeenCalled();

    // Enabling custom sort (e.g. Topic) keeps highlight but disables autoscroll
    scrollToMock.mockClear();
    await user.click(within(inlineManager).getByRole('button', { name: /^Topic$/i }));
    fireEvent.pointerLeave(scrollEl);
    rerender(<QuizBuilderSidebar {...props} activeQuizQuestionId="q2" />);
    const sortedRow2 = within(inlineManager).getByRole('button', {
      name: new RegExp(mockQuizQuestions[1].leafTopic, 'i'),
    });
    expect(sortedRow2).toHaveAttribute('data-active-question', 'true');
    expect(scrollToMock).not.toHaveBeenCalled();
  });

  it('highlights active question in structured outline and autoscrolls to collapsed parent header when container is collapsed', async () => {
    const user = userEvent.setup();
    const structuredQuiz: QuizWorkspaceRecord = {
      ...mockQuizzes[0],
      structure: {
        items: [
          {
            type: 'section',
            id: 'sec-1',
            title: 'Part A',
            items: [{ type: 'question', questionId: 'q1' }],
          },
          {
            type: 'group',
            id: 'grp-1',
            title: 'Random Pool',
            pickCount: 1,
            questionIds: ['q2', 'q3'],
          },
        ],
      },
    };

    const { props, rerender } = renderSidebar({
      quizzes: [structuredQuiz],
      managedQuizId: structuredQuiz.id,
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      activeQuizQuestionId: 'q1',
    });

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    const row1 = within(inlineManager).getByRole('button', { name: /Question 1:/i });
    expect(row1).toHaveAttribute('data-active-question', 'true');
    expect(row1).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');

    const scrollEl = inlineManager.querySelector('.overflow-y-auto') as HTMLDivElement | null;
    expect(scrollEl).not.toBeNull();
    if (!scrollEl) return;

    Object.defineProperty(scrollEl, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(scrollEl, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(scrollEl, 'scrollTop', { value: 0, writable: true, configurable: true });
    scrollEl.getBoundingClientRect = () =>
      ({ top: 0, bottom: 200, left: 0, right: 300, width: 300, height: 200 }) as DOMRect;
    const scrollToMock = vi.fn(({ top }: { top: number }) => {
      scrollEl.scrollTop = top;
    });
    scrollEl.scrollTo = scrollToMock as unknown as typeof scrollEl.scrollTo;

    // Collapse group grp-1; q2/q3 rows unmount, and scrolling into q3 autoscrolls to grp-1 header
    const toggleGroupBtn = within(inlineManager).getByRole('button', {
      name: /Toggle group Random Pool/i,
    });
    await user.click(toggleGroupBtn);
    fireEvent.pointerLeave(scrollEl);
    expect(within(inlineManager).queryByRole('button', { name: /Question .*2/i })).not.toBeInTheDocument();

    const groupHeaderEl = toggleGroupBtn.parentElement as HTMLElement;
    groupHeaderEl.getBoundingClientRect = () =>
      ({ top: 340, bottom: 380, left: 0, right: 300, width: 300, height: 40 }) as DOMRect;

    scrollToMock.mockClear();
    rerender(
      <QuizBuilderSidebar
        {...props}
        quizzes={[structuredQuiz]}
        managedQuizId={structuredQuiz.id}
        managedQuestions={mockQuizQuestions}
        activeQuizQuestionId="q3"
      />,
    );

    // Group remains collapsed and autoscroll targets the group header (center 360 -> scrollTop 260)
    expect(toggleGroupBtn).toHaveAttribute('aria-expanded', 'false');
    expect(scrollToMock).toHaveBeenCalledWith({ top: 260, behavior: 'smooth' });
  });

  it('highlights active question in non-adaptive pre-built quiz outline', async () => {
    vi.mocked(fetchQuestionsByIds).mockResolvedValue(mockQuizQuestions.slice(0, 2));
    renderSidebar({
      managedPrebuilt: {
        ...mockPrebuilts[0],
        questionIds: ['q1', 'q2'],
      },
      managedQuestions: mockQuizQuestions.slice(0, 2),
      managedQuestionsLoading: false,
      activeQuizQuestionId: 'q2',
    });

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    const activeRow = inlineManager.querySelector('[data-active-question="true"]');
    expect(activeRow).not.toBeNull();
    expect(activeRow).toHaveAttribute('aria-current', 'true');
    expect(activeRow).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');
  });

  it('updates active row attributes and classes directly via activeQuizQuestionStore without re-render', async () => {
    const store = createActiveQuestionStore();
    store.set('q1');

    renderSidebar({
      managedQuizId: mockQuizzes[0].id,
      managedQuestions: mockQuizQuestions,
      managedQuestionsLoading: false,
      activeQuizQuestionStore: store,
    });

    const inlineManager = await screen.findByLabelText('Inline Quiz Manager');
    const row1 = within(inlineManager).getByRole('button', { name: /Question 1:/i });
    const row2 = within(inlineManager).getByRole('button', { name: /Question 2:/i });
    const row3 = within(inlineManager).getByRole('button', { name: /Question 3:/i });

    expect(row1).toHaveAttribute('data-active-question', 'true');
    expect(row1).toHaveAttribute('aria-current', 'true');
    expect(row1).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');

    act(() => {
      store.set('q2');
    });

    expect(row1).not.toHaveAttribute('data-active-question');
    expect(row1).not.toHaveAttribute('aria-current');
    expect(row1).not.toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');
    expect(row2).toHaveAttribute('data-active-question', 'true');
    expect(row2).toHaveAttribute('aria-current', 'true');
    expect(row2).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');

    act(() => {
      store.set('q3');
    });

    expect(row2).not.toHaveAttribute('data-active-question');
    expect(row2).not.toHaveAttribute('aria-current');
    expect(row3).toHaveAttribute('data-active-question', 'true');
    expect(row3).toHaveAttribute('aria-current', 'true');
    expect(row3).toHaveClass('bg-[var(--cream-surface-soft)]', 'border-[var(--cream-border)]');
  });

  it('invokes onModeChange only when switching between My Quizzes and Pre-Builts', async () => {
    const user = userEvent.setup();
    const onModeChange = vi.fn();
    renderSidebar({ onModeChange });

    const prebuiltsTab = screen.getByRole('tab', { name: 'Pre-Builts' });
    const myQuizzesTab = screen.getByRole('tab', { name: 'My Quizzes' });

    await user.click(prebuiltsTab);
    expect(onModeChange).toHaveBeenCalledTimes(1);
    expect(onModeChange).toHaveBeenLastCalledWith('prebuilts');

    // Clicking the already-active tab should be a no-op
    await user.click(prebuiltsTab);
    expect(onModeChange).toHaveBeenCalledTimes(1);

    await user.click(myQuizzesTab);
    expect(onModeChange).toHaveBeenCalledTimes(2);
    expect(onModeChange).toHaveBeenLastCalledWith('myQuizzes');
  });

  it('omits chevron and pool counts on pool-backed outline pills, right-aligns #slot, uses py-1.5, and uses flex gap-1.5 for hover separators', () => {
    const poolAndFixedQuiz = {
      id: 'quiz-pool-outline',
      name: 'Pool & Fixed Quiz',
      description: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      questionIds: ['q1', 'q2'],
      customPoints: {},
      structure: {
        items: [
          {
            type: 'group' as const,
            id: 'grp-pool',
            title: 'Blood Banking',
            pickCount: 19,
            points: 1,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB', cachedPoolCount: 10792 },
          },
          {
            type: 'group' as const,
            id: 'grp-fixed',
            title: 'Fixed Pool',
            pickCount: 1,
            points: 1,
            questionIds: ['q1', 'q2'],
          },
        ],
      },
    };

    renderSidebar({
      quizzes: [poolAndFixedQuiz],
      activeQuizId: 'quiz-pool-outline',
      managedQuizId: 'quiz-pool-outline',
      onManageQuizChange: vi.fn(),
      managedQuestions: mockQuizQuestions.slice(0, 2),
      managedQuestionsLoading: false,
      onInspectQuestion: vi.fn(),
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');

    // Pool-backed group: no chevron toggle button, no 19/10,792 count, #1-19 is after title, py-1.5
    expect(
      within(inlineManager).queryByRole('button', { name: /Toggle group Blood Banking/i }),
    ).not.toBeInTheDocument();
    expect(within(inlineManager).queryByText('19/10,792')).not.toBeInTheDocument();

    const poolTitleEl = within(inlineManager).getByText('Blood Banking');
    const poolPill = poolTitleEl.parentElement as HTMLElement;
    expect(poolPill).toHaveClass('py-1.5');
    expect(poolPill.lastElementChild).toHaveTextContent('#1\u201319');

    // Outline list & group wrapper use flex flex-col gap-1.5 (not space-y-1.5) for centered hover insert lines
    const poolWrapper = poolPill.parentElement as HTMLElement;
    expect(poolWrapper).toHaveClass('flex', 'flex-col', 'gap-1.5');
    expect(poolWrapper).not.toHaveClass('space-y-1.5');
    const outlineContainer = poolWrapper.parentElement as HTMLElement;
    expect(outlineContainer).toHaveClass('flex', 'flex-col', 'gap-1.5');
    expect(outlineContainer).not.toHaveClass('space-y-1.5');

    // Fixed group with questions: keeps chevron toggle button, no 1/2 count, #20 is right-aligned
    expect(
      within(inlineManager).getByRole('button', { name: /Toggle group Fixed Pool/i }),
    ).toBeInTheDocument();
    expect(within(inlineManager).queryByText('1/2')).not.toBeInTheDocument();
    const fixedPill = within(inlineManager).getByText('Fixed Pool').parentElement as HTMLElement;
    expect(fixedPill).toHaveClass('py-1.5');
    expect(fixedPill.lastElementChild).toHaveTextContent('#20');
  });

  it('enables Preview and Share for cloned pool-backed quizzes with empty questionIds', async () => {
    const user = userEvent.setup();
    const onPreviewQuiz = vi.fn();
    const clonedPoolQuiz: QuizWorkspaceRecord = {
      id: 'quiz-cloned-mls',
      name: 'Medical Laboratory Scientist (MLS) (100 Qs)',
      description: 'Editable grouped-pool copy',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      questionIds: [],
      customPoints: {},
      structure: {
        items: [
          {
            type: 'group',
            id: 'grp-bb',
            title: 'Blood Banking',
            pickCount: 19,
            points: 1,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB', cachedPoolCount: 10792 },
          },
        ],
      },
    };

    renderSidebar({
      quizzes: [clonedPoolQuiz],
      activeQuizId: clonedPoolQuiz.id,
      managedQuizId: clonedPoolQuiz.id,
      onManageQuizChange: vi.fn(),
      managedQuestions: [],
      managedQuestionsLoading: false,
      onPreviewQuiz,
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    const previewButton = within(inlineManager).getByRole('button', { name: /Preview/i });
    const shareButton = within(inlineManager).getByRole('button', { name: /Share/i });

    expect(previewButton).toBeEnabled();
    expect(shareButton).toBeEnabled();

    await user.click(previewButton);
    expect(onPreviewQuiz).toHaveBeenCalledTimes(1);
    expect(onPreviewQuiz).toHaveBeenCalledWith(clonedPoolQuiz, []);

    await user.click(shareButton);
    const exportCard = await within(inlineManager).findByLabelText('Export Quiz');
    expect(within(exportCard).getByText('LMS Pool Size per Group')).toBeInTheDocument();
    expect(exportCard).toHaveTextContent(
      /LMS packages \(D2L, QTI\) sample 3× each pool's pick count\.\s*For example, Blood Banking samples 19 × 3 = 57 of 10,792 questions\./,
    );
    await user.click(within(exportCard).getByRole('button', { name: '5×' }));
    expect(exportCard).toHaveTextContent(
      /LMS packages \(D2L, QTI\) sample 5× each pool's pick count\.\s*For example, Blood Banking samples 19 × 5 = 95 of 10,792 questions\./,
    );
    expect(
      within(exportCard).getByRole('button', { name: /Copy Educator Remix Link/i }),
    ).toBeInTheDocument();
    expect(shareButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('uses the active pool group for the LMS sampling example, caps at pool size, and falls back when untitled', async () => {
    const user = userEvent.setup();
    const multiPoolQuiz: QuizWorkspaceRecord = {
      id: 'quiz-multi-pool',
      name: 'Multi Pool Quiz',
      description: 'Two pool groups plus an untitled group',
      questionIds: [],
      customPoints: {},
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
      structure: {
        items: [
          {
            type: 'group',
            id: 'grp-bb',
            title: 'Blood Banking',
            pickCount: 10,
            points: 1,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB', cachedPoolCount: 500 },
          },
          {
            type: 'section',
            id: 'sec-chem',
            title: 'Chemistry Section',
            items: [
              {
                type: 'group',
                id: 'grp-chem',
                title: 'Clinical Chemistry',
                pickCount: 19,
                points: 1,
                questionIds: [],
                poolQuery: { disciplineCode: 'CC', cachedPoolCount: 60 },
              },
            ],
          },
          {
            type: 'group',
            id: 'grp-untitled',
            pickCount: 4,
            points: 1,
            questionIds: [],
            poolQuery: { disciplineCode: 'HEME', cachedPoolCount: 200 },
          },
        ],
      },
    };

    const { props, rerender } = renderSidebar({
      quizzes: [multiPoolQuiz],
      activeQuizId: multiPoolQuiz.id,
      managedQuizId: multiPoolQuiz.id,
      activeQuizGroupId: 'grp-chem',
      onManageQuizChange: vi.fn(),
      managedQuestions: [],
      managedQuestionsLoading: false,
    });

    const inlineManager = screen.getByLabelText('Inline Quiz Manager');
    await user.click(within(inlineManager).getByRole('button', { name: /Share/i }));
    const exportCard = await within(inlineManager).findByLabelText('Export Quiz');

    expect(exportCard).toHaveTextContent(
      /For example, Clinical Chemistry samples 19 × 3 = 57 of 60 questions\./,
    );

    await user.click(within(exportCard).getByRole('button', { name: '5×' }));
    expect(exportCard).toHaveTextContent(
      /For example, Clinical Chemistry samples 19 × 5 = 60 of 60 questions \(capped at pool size\)\./,
    );

    rerender(<QuizBuilderSidebar {...props} activeQuizGroupId="grp-untitled" />);

    expect(exportCard).toHaveTextContent(
      /For example, HEME samples 4 × 5 = 20 of 200 questions\./,
    );
  });

  it('renders My Quizzes and Pre-Builts as standalone min-h-[58px] card-buttons in a grid-cols-2 gap-3 tablist with a top-right unsaved dot', () => {
    renderSidebar({
      backupStatus: {
        ...defaultBackupStatus,
        unsyncedQuizCount: 2,
      },
    });

    const tablist = screen.getByRole('tablist', { name: 'Quiz Builder mode' });
    expect(tablist).toHaveClass('grid', 'w-full', 'grid-cols-2', 'gap-3');

    const myQuizzesTab = screen.getByRole('tab', { name: /My Quizzes/i });
    const prebuiltsTab = screen.getByRole('tab', { name: /Pre-Builts/i });

    expect(myQuizzesTab.parentElement).toBe(tablist);
    expect(prebuiltsTab.parentElement).toBe(tablist);
    expect(myQuizzesTab).toHaveClass('min-h-[58px]', 'rounded-xl', 'shadow-2xs');
    expect(prebuiltsTab).toHaveClass('min-h-[58px]', 'rounded-xl', 'shadow-2xs');

    const unsavedDot = within(myQuizzesTab).getByLabelText('2 unsaved changes');
    expect(unsavedDot).toHaveClass('absolute', 'top-2', 'right-2', 'bg-amber-500');
  });
});

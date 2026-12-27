import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssessmentsHubView } from '@/learner/AssessmentsHubView';
import {
  createInitialAssessmentsSessionState,
  type AssessmentsSessionState,
} from '@/learner/assessmentsSessionState';
import type { ManifestData, PreBuiltQuizSummary, QuestionRecord } from '@/types/question';

const mockQuerySemanticCandidates = vi.fn();
const mockGetAutoUnlockCachedShardIds = vi.fn();

vi.mock('@/lib/duckdb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/duckdb')>();
  return {
    ...actual,
    querySemanticCandidates: (...args: unknown[]) => mockQuerySemanticCandidates(...args),
  };
});

vi.mock('@/lib/shardCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/shardCache')>();
  return {
    ...actual,
    getAutoUnlockCachedShardIds: (...args: unknown[]) => mockGetAutoUnlockCachedShardIds(...args),
  };
});

const SAMPLE_MANIFEST = {
  version: '1.0',
  totalQuestions: 50,
  disciplines: {
    HE: { disciplineName: 'Hematology' },
    BB: { disciplineName: 'Blood Bank' },
  },
  shards: [
    {
      shardId: 'HE_01',
      disciplineCode: 'HE',
      topicCode: 'HE_01',
      topicName: 'Anemias',
      questionCount: 25,
      vectors: { bytes: 1024, path: 'he.bin', sha256: 'a' },
      ids: { bytes: 256, path: 'he.ids', sha256: 'b' },
    },
    {
      shardId: 'BB_01',
      disciplineCode: 'BB',
      topicCode: 'BB_01',
      topicName: 'Blood Products',
      questionCount: 25,
      vectors: { bytes: 1024, path: 'bb.bin', sha256: 'c' },
      ids: { bytes: 256, path: 'bb.ids', sha256: 'd' },
    },
  ],
} as unknown as ManifestData;

function makeCert(
  id: string,
  section: 'Generalist' | 'Scientist' | 'Specialist' | 'Qualification',
  code: string,
  title: string,
  weights: Array<{ disciplineCode: string; label: string; targetPct: number }>,
  quotaDimension: 'discipline' | 'topic' = 'discipline',
): PreBuiltQuizSummary {
  return {
    id,
    subsetKey: id,
    section,
    kind: 'adaptive',
    title,
    description: title,
    author: 'Test',
    institution: 'AU',
    license: 'CC0-1.0',
    tags: [],
    questionIds: [],
    questionCount: 100,
    disciplineCounts: Object.fromEntries(weights.map((w) => [w.disciplineCode, 50])),
    bloomCounts: {},
    avgDifficulty: 3.5,
    estimatedMinutes: 150,
    adaptiveConfig: {
      engine: 'rasch-1pl-eap',
      shortLabel: `ASCP ${code}`,
      guidelineCode: code,
      quotaDimension,
      cutDifficulty: 3.5,
      passingScore: 400,
      scaleSlope: 100,
      allowedDisciplines: quotaDimension === 'topic' ? ['BB'] : weights.map((w) => w.disciplineCode),
      disciplineWeights: weights.map((w) => ({
        ...w,
        minPct: Math.max(0, w.targetPct - 3),
        maxPct: Math.min(100, w.targetPct + 3),
      })),
      presets: [],
      defaultPresetId: 'full',
      defaultMode: 'exam',
      topKRandomization: 8,
      poolQuestionCount: 100,
      shardCount: 2,
    },
  };
}

const SAMPLE_CERTS: PreBuiltQuizSummary[] = [
  makeCert('ascp_mls_adaptive_cat', 'Generalist', 'MLS', 'MLS | Medical Laboratory Scientist', [
    { disciplineCode: 'BB', label: 'Blood Bank', targetPct: 25 },
    { disciplineCode: 'CH', label: 'Chemistry', targetPct: 25 },
    { disciplineCode: 'HE', label: 'Hematology', targetPct: 25 },
    { disciplineCode: 'MI', label: 'Microbiology', targetPct: 25 },
  ]),
  makeCert(
    'ascp_bb_adaptive_cat',
    'Scientist',
    'BB',
    'BB | Scientist in Blood Banking',
    [
      { disciplineCode: 'BB_01', label: 'Blood Products', targetPct: 40 },
      { disciplineCode: 'BB_02', label: 'Serology', targetPct: 60 },
    ],
    'topic',
  ),
  makeCert(
    'ascp_sbb_adaptive_cat',
    'Specialist',
    'SBB',
    'SBB | Specialist in Blood Banking',
    [{ disciplineCode: 'BB_01', label: 'Blood Products', targetPct: 100 }],
    'topic',
  ),
  makeCert(
    'ascp_qls_adaptive_cat',
    'Qualification',
    'QLS',
    'QLS | Qualification in Laboratory Safety',
    [{ disciplineCode: 'QLS_01', label: 'Safety', targetPct: 100 }],
    'topic',
  ),
];

const SAMPLE_QUESTIONS: QuestionRecord[] = [
  {
    id: 'q_anemia_1',
    disciplineCode: 'HE',
    topicCode: 'HE_01',
    questionText: 'SECRET STEM: Which antibody causes cold agglutinin disease?',
    options: [
      { key: 'A', text: 'Anti-I' },
      { key: 'B', text: 'Anti-D' },
      { key: 'C', text: 'Anti-K' },
      { key: 'D', text: 'Anti-Fya' },
    ],
    correctAnswer: 'A',
    rationale: 'Anti-I is classic.',
    difficulty: 3,
    bloomLevel: 'AP',
    guidelines: ['MLS'],
    objective: '',
    ascpPath: '',
    leafTopic: '',
  } as unknown as QuestionRecord,
  {
    id: 'q_anemia_2',
    disciplineCode: 'BB',
    topicCode: 'BB_01',
    questionText: 'SECRET STEM: Cold autoimmune hemolytic anemia crossmatch?',
    options: [
      { key: 'A', text: 'Prewarm' },
      { key: 'B', text: 'Immediate spin' },
      { key: 'C', text: 'Enzyme' },
      { key: 'D', text: 'None' },
    ],
    correctAnswer: 'A',
    rationale: 'Prewarm removes cold autoantibody interference.',
    difficulty: 4,
    bloomLevel: 'AN',
    guidelines: ['MLS', 'BB'],
    objective: '',
    ascpPath: '',
    leafTopic: '',
  } as unknown as QuestionRecord,
];

describe('AssessmentsHubView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAutoUnlockCachedShardIds.mockResolvedValue([]);
    mockQuerySemanticCandidates.mockResolvedValue(SAMPLE_QUESTIONS);
  });

  it('renders Pre-Builts by default with cert sections, rebalancing topic toggles, and Begin callback', async () => {
    const user = userEvent.setup();
    const onStartAdaptive = vi.fn();
    const onOpenSignIn = vi.fn();

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        isSignedIn={false}
        onOpenSignIn={onOpenSignIn}
        onStartAdaptive={onStartAdaptive}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Pre-Builts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'MLS | Medical Laboratory Scientist' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Generalist' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Scientist' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Specialist' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Qualification' })).toHaveAttribute('aria-selected', 'false');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toEqual(['Include', 'Topic', 'Weight', 'Bank Size']);
    expect(
      screen.queryByText('Topic | #% = Distribution of topic questions in the assessment'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reset weights/i })).not.toBeInTheDocument();
    // Only the active category's cert pills are displayed
    expect(screen.queryByRole('button', { name: 'BB' })).not.toBeInTheDocument();

    // Default Question Count (100) and Delivery Mode (Exam Sim)
    expect(screen.getByRole('radio', { name: '100' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '50' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: '25' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Exam Sim' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Review' })).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          '100 questions formally delivered in timed Exam Sim (150 min) with no hints or immediate feedback.',
      ),
    ).toBeInTheDocument();

    // Signed-out amber pill below the config card includes LocalOnlyGitHubButton and triggers onOpenSignIn
    expect(screen.getByText(/Not signed in/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Local Only — GitHub Login/i }));
    expect(onOpenSignIn).toHaveBeenCalledTimes(1);

    // Qualification (QLS) defaults Question Count to 50
    await user.click(screen.getByRole('tab', { name: 'Qualification' }));
    expect(screen.getByRole('heading', { name: 'QLS | Qualification in Laboratory Safety' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '50' })).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          '50 questions formally delivered in timed Exam Sim (75 min) with no hints or immediate feedback.',
      ),
    ).toBeInTheDocument();

    // Switching category tab updates visible certs and auto-selects first cert in that tab
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('tab', { name: 'Scientist' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'BB' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'BB | Scientist in Blood Banking' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '100' })).toHaveAttribute('aria-checked', 'true');

    // Switch back to Generalist -> auto-selects MLS
    await user.click(screen.getByRole('tab', { name: 'Generalist' }));
    expect(screen.getByRole('heading', { name: 'MLS | Medical Laboratory Scientist' })).toBeInTheDocument();

    // Summary row shows initial active count, 100%, and active bank total (4 * 50 = 200)
    expect(screen.getByText('4 of 4 topics')).toBeInTheDocument();
    expect(screen.getByText('100 %')).toBeInTheDocument();
    expect(screen.getByText('200')).toBeInTheDocument();

    // Topics table lists spelled-out names with switch toggles
    const bbSwitch = screen.getByRole('switch', { name: 'Include Blood Bank' });
    const chSwitch = screen.getByRole('switch', { name: 'Include Chemistry' });
    expect(bbSwitch).toHaveAttribute('aria-checked', 'true');
    expect(chSwitch).toHaveAttribute('aria-checked', 'true');

    // Toggle off Blood Bank and Chemistry -> Hematology & Microbiology rebalance to 50% each
    await user.click(bbSwitch);
    await user.click(chSwitch);
    expect(bbSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getAllByText('50 %')).toHaveLength(2);
    // Summary row reflects 2 of 4 topics, 100 %, and active bank total 100 (while excluded rows keep 50 visible)
    expect(screen.getByText('2 of 4 topics')).toBeInTheDocument();
    expect(screen.getByText('100 %')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '100' })).toBeInTheDocument();
    expect(within(screen.getByTestId('prebuilts-panel')).getAllByText('50')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Reset weights/i })).not.toBeInTheDocument();

    // Select 25 questions and Review mode, then Begin
    await user.click(screen.getByRole('radio', { name: '25' }));
    await user.click(screen.getByRole('radio', { name: 'Review' }));
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          '25 questions informally delivered in untimed Review mode with hints and immediate rationales.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(onStartAdaptive).toHaveBeenCalledTimes(1);
    const [launched, options] = onStartAdaptive.mock.calls[0] as [
      PreBuiltQuizSummary,
      { questionCount: number; mode: string },
    ];
    expect(launched.adaptiveConfig?.allowedDisciplines).toEqual(['HE', 'MI']);
    expect(launched.adaptiveConfig?.disciplineWeights.map((w) => w.targetPct)).toEqual([50, 50]);
    expect(options).toEqual({ questionCount: 25, mode: 'tutor', endless: false });
  });

  it('hides the sign-in notice when isSignedIn is true', () => {
    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        isSignedIn={true}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Not signed in/i)).not.toBeInTheDocument();
  });

  it('switches to Custom Build, keeps search preview spoiler-free, manages groups, and launches', async () => {
    const user = userEvent.setup();
    const onLaunchCustomBuild = vi.fn();

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={onLaunchCustomBuild}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    expect(screen.getByRole('heading', { name: 'Custom Build' })).toBeInTheDocument();
    // Subtitle paragraph is removed
    expect(screen.queryByText(/Search topics semantically/i)).not.toBeInTheDocument();

    // Clicking anywhere in the title header (not just the pencil icon) enables inline rename
    await user.click(screen.getByRole('heading', { name: 'Custom Build' }));
    const renameInput = screen.getByRole('textbox', { name: 'Assessment name' });
    await user.clear(renameInput);
    await user.type(renameInput, 'Temp Name{Escape}');
    expect(screen.getByRole('heading', { name: 'Custom Build' })).toBeInTheDocument();

    // Pencil icon also enables inline rename (blank reverts)
    await user.click(screen.getByRole('button', { name: 'Rename assessment' }));
    const renameInput2 = screen.getByRole('textbox', { name: 'Assessment name' });
    await user.clear(renameInput2);
    await user.type(renameInput2, '   {Enter}');
    expect(screen.getByRole('heading', { name: 'Custom Build' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rename assessment' }));
    const renameInput3 = screen.getByRole('textbox', { name: 'Assessment name' });
    await user.clear(renameInput3);
    await user.type(renameInput3, 'Agglutinin Drill{Enter}');
    expect(screen.getByRole('heading', { name: 'Agglutinin Drill' })).toBeInTheDocument();

    // Centered search mode tabs replace the old status bar / Manage modal and top Filter: row
    expect(screen.getByRole('tab', { name: 'Clinical Keyword(s)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'AI Semantic' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
    expect(screen.queryByText('Filter:')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage' })).not.toBeInTheDocument();

    // Clicking AI Semantic when uncached opens the lightweight permission dialog; Not Now returns to keyword
    await user.click(screen.getByRole('tab', { name: 'AI Semantic' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Enable AI Semantic Search\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not Now' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Clinical Keyword(s)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'cold agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/2 matching questions/i)).toBeInTheDocument();
    // Spoiler-free: stems must NOT appear in the preview
    expect(screen.queryByText(/SECRET STEM/i)).not.toBeInTheDocument();
    // Preview chips show Scientist row (BB, H) alphabetically as "BB | 1", default all selected, never MLS or topic codes
    const bbChip = screen.getByRole('button', { name: /^BB\s*\|\s*1$/i });
    const hChip = screen.getByRole('button', { name: /^H\s*\|\s*1$/i });
    expect(bbChip).toHaveAttribute('aria-pressed', 'true');
    expect(hChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /MLS/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/BB_01/i)).not.toBeInTheDocument();

    // Before any group is added, Next is disabled and delivery config & Begin are collapsed
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.queryByRole('radio', { name: 'Review' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Exam Sim' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Begin' })).not.toBeInTheDocument();

    // Clicking a chip excludes it and decrements the match count; last active chip cannot be deselected
    await user.click(bbChip);
    expect(bbChip).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();
    await user.click(hChip);
    expect(hChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();

    // Select all button is removed; clicking the excluded chip re-enables it
    expect(screen.queryByRole('button', { name: /Select all/i })).not.toBeInTheDocument();
    await user.click(bbChip);
    expect(bbChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add as Group/i }));
    expect(screen.getByText(/Question Groups \(1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Pick' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Unseen only/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Countdown timer/i })).not.toBeInTheDocument();

    // Add a second group before proceeding to Configure step
    await user.type(searchInput, 'hemolytic');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));

    expect(screen.getByText(/Question Groups \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/overlapping question/i)).toBeInTheDocument();

    // Click Next to collapse search/groups and reveal Config & Begin
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('radio', { name: '100' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Review' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Exam Sim' })).toBeEnabled();

    // Footer matches Pre-Builts with QUESTIONS (default 100) and MODE (default Review)
    expect(screen.getByRole('radio', { name: '100' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Review' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Exam Sim' })).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          '2 questions informally delivered in untimed Review mode with hints and immediate rationales.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(onLaunchCustomBuild).toHaveBeenCalledTimes(1);
    const payload = onLaunchCustomBuild.mock.calls[0][0];
    expect(payload.title).toBe('Agglutinin Drill');
    expect(payload.questionIds.length).toBe(2);
    expect(payload.mode).toBe('tutor');
    expect(payload.timeLimitSeconds).toBeNull();
  }, 15_000);

  it('carries over paired Scientist/Specialist certs, falls back to remembered or far-left, and updates memory on carry-over', async () => {
    const user = userEvent.setup();
    const fullCerts: PreBuiltQuizSummary[] = [
      makeCert('ascp_mls_adaptive_cat', 'Generalist', 'MLS', 'MLS | Medical Laboratory Scientist', [
        { disciplineCode: 'BB', label: 'Blood Bank', targetPct: 100 },
      ]),
      makeCert('ascp_mlt_adaptive_cat', 'Generalist', 'MLT', 'MLT | Medical Laboratory Technician', [
        { disciplineCode: 'BB', label: 'Blood Bank', targetPct: 100 },
      ]),
      makeCert('ascp_bb_adaptive_cat', 'Scientist', 'BB', 'BB | Scientist in Blood Banking', [
        { disciplineCode: 'BB_01', label: 'Blood Products', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_c_adaptive_cat', 'Scientist', 'C', 'C | Scientist in Chemistry', [
        { disciplineCode: 'CH_01', label: 'General Chemistry', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_cg_adaptive_cat', 'Scientist', 'CG', 'CG | Scientist in Cytogenetics', [
        { disciplineCode: 'CG_01', label: 'Cytogenetics', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_h_adaptive_cat', 'Scientist', 'H', 'H | Scientist in Hematology', [
        { disciplineCode: 'HE_01', label: 'Hematology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_m_adaptive_cat', 'Scientist', 'M', 'M | Scientist in Microbiology', [
        { disciplineCode: 'MI_01', label: 'Microbiology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_mb_adaptive_cat', 'Scientist', 'MB', 'MB | Scientist in Molecular Biology', [
        { disciplineCode: 'MB_01', label: 'Molecular Biology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_sbb_adaptive_cat', 'Specialist', 'SBB', 'SBB | Specialist in Blood Banking', [
        { disciplineCode: 'BB_01', label: 'Blood Products', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_sc_adaptive_cat', 'Specialist', 'SC', 'SC | Specialist in Chemistry', [
        { disciplineCode: 'CH_01', label: 'General Chemistry', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_scym_adaptive_cat', 'Specialist', 'SCYM', 'SCYM | Specialist in Cytometry', [
        { disciplineCode: 'CYM_01', label: 'Cytometry', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_sh_adaptive_cat', 'Specialist', 'SH', 'SH | Specialist in Hematology', [
        { disciplineCode: 'HE_01', label: 'Hematology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_sm_adaptive_cat', 'Specialist', 'SM', 'SM | Specialist in Microbiology', [
        { disciplineCode: 'MI_01', label: 'Microbiology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_smb_adaptive_cat', 'Specialist', 'SMB', 'SMB | Specialist in Molecular Biology', [
        { disciplineCode: 'MB_01', label: 'Molecular Biology', targetPct: 100 },
      ], 'topic'),
      makeCert('ascp_qls_adaptive_cat', 'Qualification', 'QLS', 'QLS | Qualification in Laboratory Safety', [
        { disciplineCode: 'QLS_01', label: 'Safety', targetPct: 100 },
      ], 'topic'),
    ];

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={fullCerts}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    // 1. First visit to Scientist from MLS falls back to far-left (BB)
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'BB' })).toHaveAttribute('aria-pressed', 'true');

    // 2. Bidirectional carry-over across all 5 Scientist <-> Specialist pairs
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SBB' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'BB' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'H' }));
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SH' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'SC' }));
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'C' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'M' }));
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SM' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'SMB' }));
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'MB' })).toHaveAttribute('aria-pressed', 'true');

    // 3. Previously selected fallback when no carry-over pair exists
    await user.click(screen.getByRole('tab', { name: 'Generalist' }));
    await user.click(screen.getByRole('button', { name: 'MLT' }));
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'MB' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Generalist' }));
    expect(screen.getByRole('button', { name: 'MLT' })).toHaveAttribute('aria-pressed', 'true');

    // Select SCYM in Specialist, switch to Scientist -> select CG (unpaired) -> switch back restores SCYM
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    await user.click(screen.getByRole('button', { name: 'SCYM' }));
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    await user.click(screen.getByRole('button', { name: 'CG' }));
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SCYM' })).toHaveAttribute('aria-pressed', 'true');

    // 4. Carry-over updates remembered selection for the target category
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    await user.click(screen.getByRole('button', { name: 'H' }));
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SH' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Generalist' }));
    expect(screen.getByRole('button', { name: 'MLT' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Specialist' }));
    expect(screen.getByRole('button', { name: 'SH' })).toHaveAttribute('aria-pressed', 'true');

    // 5. Qualification (unpaired) -> Specialist restores SH; Scientist (unpaired) restores H
    await user.click(screen.getByRole('tab', { name: 'Qualification' }));
    expect(screen.getByRole('button', { name: 'QLS' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Scientist' }));
    expect(screen.getByRole('button', { name: 'H' })).toHaveAttribute('aria-pressed', 'true');
  }, 15_000);

  it('matches Pre-Builts footer controls, auto-times Exam Sim, and prioritizes unseen questions automatically', async () => {
    const user = userEvent.setup();
    const onLaunchCustomBuild = vi.fn();
    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[
          {
            questionId: 'q_anemia_1',
            disciplineCode: 'HE',
            topicCode: 'HE_01',
            timesSeen: 2,
            timesCorrect: 1,
            consecutiveCorrect: 1,
            lastSeenAt: '2026-12-21T00:00:00Z',
            lastMissedAt: null,
            nextReviewAt: '2026-12-25T00:00:00Z',
            bookmarked: false,
          } as unknown as import('@/lib/db').QuestionMasteryRecord,
        ]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={onLaunchCustomBuild}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/2 matching questions/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Select 25 questions and switch to Exam Sim
    await user.click(screen.getByRole('radio', { name: '25' }));
    await user.click(screen.getByRole('radio', { name: 'Exam Sim' }));
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          '2 questions formally delivered in timed Exam Sim (3 min) with no hints or immediate feedback.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(onLaunchCustomBuild).toHaveBeenCalledTimes(1);
    const payload = onLaunchCustomBuild.mock.calls[0][0];
    expect(payload.mode).toBe('exam');
    expect(payload.timeLimitSeconds).toBe(180);
    expect(payload.questionIds).toHaveLength(2);
    expect(new Set(payload.questionIds)).toEqual(new Set(['q_anemia_1', 'q_anemia_2']));
  });

  it('groups preview pills into Scientist, Specialist (exclusive), and Qualification rows with row toggles', async () => {
    const user = userEvent.setup();
    mockQuerySemanticCandidates.mockResolvedValueOnce([
      {
        ...SAMPLE_QUESTIONS[0],
        id: 'q_paired_bb_sbb',
        disciplineCode: 'BB',
        guidelines: ['BB', 'SBB', 'MLS'],
      },
      {
        ...SAMPLE_QUESTIONS[0],
        id: 'q_spec_only_sbb',
        disciplineCode: 'BB',
        guidelines: ['SBB'],
      },
      {
        ...SAMPLE_QUESTIONS[0],
        id: 'q_qual_qls',
        disciplineCode: 'QLS',
        guidelines: ['QLS'],
      },
    ]);

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'safety');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/3 matching questions/i)).toBeInTheDocument();
    // Scientist gets paired BB+SBB, Specialist gets ONLY specialist-specific SBB (1), Qualification gets QLS (1)
    const sciToggle = screen.getByRole('button', { name: 'Scientist' });
    const specToggle = screen.getByRole('button', { name: 'Specialist' });
    const qualToggle = screen.getByRole('button', { name: 'Qualification' });
    expect(screen.getByRole('button', { name: /^BB\s*\|\s*1$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^BB\s*\|\s*1$/i })).toHaveAttribute(
      'title',
      'Blood Banking',
    );
    expect(screen.getByRole('button', { name: /^SBB\s*\|\s*1$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^SBB\s*\|\s*1$/i })).toHaveAttribute(
      'title',
      'Blood Banking',
    );
    expect(screen.getByRole('button', { name: /^QLS\s*\|\s*1$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^QLS\s*\|\s*1$/i })).toHaveAttribute(
      'title',
      'Laboratory Safety',
    );

    // Toggle Specialist row off -> count drops from 3 to 2
    await user.click(specToggle);
    expect(specToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^SBB\s*\|\s*1$/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();

    // Toggle Scientist row off -> only Qualification (QLS) remains active
    await user.click(sciToggle);
    expect(sciToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();

    // Attempting to toggle off Qualification (the last active row) is blocked
    await user.click(qualToggle);
    expect(qualToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();

    // Re-enable Specialist row -> count rises to 2
    await user.click(specToggle);
    expect(specToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();
  });

  it('carries over preview pill filters across searches and isolates post-add Refine per group', async () => {
    const user = userEvent.setup();
    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    // Exclude BB in Search 1 -> Add as Group 1 (starts with Bank Size 1, collapsed)
    await user.click(await screen.findByRole('button', { name: /^BB\s*\|\s*1$/i }));
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));
    const groupRow = screen.getByRole('cell', { name: 'agglutinin' }).closest('tr')!;
    expect(within(groupRow).getByText('1')).toBeInTheDocument();
    // Collapsed group hides cert pills
    expect(screen.queryByRole('button', { name: /^BB\s*\|\s*1$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^H\s*\|\s*1$/i })).not.toBeInTheDocument();

    // Search 2 carries over BB excluded from Search 1
    await user.type(searchInput, 'hemolytic');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('button', { name: /^BB\s*\|\s*1$/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();

    // Refine Group 1: re-activating BB updates ONLY Group 1 (1 -> 2 in Bank Size), not preview
    await user.click(screen.getByRole('button', { name: 'Refine agglutinin' }));
    const allBbChips = screen.getAllByRole('button', { name: /^BB\s*\|\s*1$/i });
    expect(allBbChips).toHaveLength(2);
    // Click the group's BB chip (second in DOM, below preview)
    await user.click(allBbChips[1]);
    expect(within(groupRow).getByText('2')).toBeInTheDocument();
    // Preview's BB chip remains excluded (filter carry-over untouched)
    expect(allBbChips[0]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();
  });

  it('shows search icon on Clinical Keyword(s) toggle and updates input/button icons when switching to AI Semantic', async () => {
    const user = userEvent.setup();
    mockGetAutoUnlockCachedShardIds.mockResolvedValue(['HE_01']);

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));

    const keywordTab = screen.getByRole('tab', { name: 'Clinical Keyword(s)' });
    const semanticTab = screen.getByRole('tab', { name: 'AI Semantic' });
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    const searchButton = screen.getByRole('button', { name: 'Search' });
    const inputWrapper = searchInput.parentElement!;

    // Keyword toggle has search icon; semantic toggle has sparkles icon
    expect(inputWrapper).toHaveClass('semantic-search-input-wrap');
    expect(keywordTab.querySelector('svg.lucide-search')).toBeInTheDocument();
    expect(semanticTab.querySelector('svg.lucide-sparkles')).toBeInTheDocument();
    expect(semanticTab.querySelector('svg.lucide-sparkles')).not.toHaveClass('semantic-input-icon');

    // Default lexical mode uses search icon in input and submit button
    expect(inputWrapper.querySelector('svg.lucide-search')).toBeInTheDocument();
    expect(inputWrapper.querySelector('svg.lucide-search')).not.toHaveClass('semantic-input-icon');
    expect(inputWrapper.querySelector('svg.lucide-sparkles')).not.toBeInTheDocument();
    expect(inputWrapper.querySelector('.semantic-input-neon-trace')).not.toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-search')).toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-sparkles')).not.toBeInTheDocument();

    // Switching to AI Semantic swaps input and submit button icons to sparkles
    await user.click(semanticTab);
    const inputSparkles = inputWrapper.querySelector('svg.lucide-sparkles');
    expect(inputSparkles).toBeInTheDocument();
    expect(inputSparkles).toHaveClass('semantic-input-icon');
    const neonTrace = inputWrapper.querySelector('.semantic-input-neon-trace');
    expect(neonTrace).toBeInTheDocument();
    expect(neonTrace).toHaveAttribute('aria-hidden', 'true');
    expect(inputWrapper.querySelector('svg.lucide-search')).not.toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-sparkles')).toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-sparkles')).not.toHaveClass('semantic-input-icon');
    expect(semanticTab.querySelector('svg.lucide-sparkles')).not.toHaveClass('semantic-input-icon');
    expect(searchButton.querySelector('svg.lucide-search')).not.toBeInTheDocument();

    // Switching back to Clinical Keyword(s) restores search icon
    await user.click(keywordTab);
    expect(inputWrapper.querySelector('svg.lucide-search')).toBeInTheDocument();
    expect(inputWrapper.querySelector('svg.lucide-search')).not.toHaveClass('semantic-input-icon');
    expect(inputWrapper.querySelector('svg.lucide-sparkles')).not.toBeInTheDocument();
    expect(inputWrapper.querySelector('.semantic-input-neon-trace')).not.toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-search')).toBeInTheDocument();
    expect(searchButton.querySelector('svg.lucide-sparkles')).not.toBeInTheDocument();
  });

  it('shows all 17 cert pills at 0 immediately while searching, streams live updates, hides action buttons, and displays elapsed time on completion', async () => {
    const user = userEvent.setup();
    let capturedOnBatch: ((batch: QuestionRecord[]) => void) | undefined;
    let resolveSearch!: (value: QuestionRecord[]) => void;

    mockQuerySemanticCandidates.mockImplementationOnce(
      (
        _manifest: unknown,
        _shardIds: unknown,
        _filters: unknown,
        _denseIds: unknown,
        _tokens: unknown,
        onBatch?: (batch: QuestionRecord[]) => void,
      ) => {
        capturedOnBatch = onBatch;
        return new Promise<QuestionRecord[]>((resolve) => {
          resolveSearch = resolve;
        });
      },
    );

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'hemoglobin');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    // Immediately shows preview box with 0 matching questions and all 17 canonical pills at 0 (disabled, unfilled)
    expect(screen.getByText(/0 matching questions/i)).toBeInTheDocument();
    const zeroPills = [
      'BB', 'BF', 'C', 'CG', 'H', 'IM', 'LO', 'M', 'MB', 'UA',
      'SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB',
      'QLS',
    ];
    for (const code of zeroPills) {
      const pill = screen.getByRole('button', { name: new RegExp(`^${code}\\s*\\|\\s*0$`, 'i') });
      expect(pill).toBeDisabled();
      expect(pill).toHaveAttribute('aria-pressed', 'false');
      expect(pill).not.toHaveClass('bg-[var(--cream-icon-surface)]');
    }

    // Hides Clear, Add as Group, and Search button while searching, shows Searching... #.#s in the form
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add as Group/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    const form = searchInput.closest('form')!;
    expect(form).toHaveTextContent(/Searching\.\.\.\s+\d+\.\ds/i);

    // Stream a batch containing 1 Hematology (H) match
    expect(capturedOnBatch).toBeTypeOf('function');
    act(() => {
      capturedOnBatch!([SAMPLE_QUESTIONS[0]]);
    });

    // Live count updates and matched pill transitions to cream fill
    await waitFor(
      () => {
        const hPill = screen.getByRole('button', { name: /^H\s*\|\s*1$/i });
        expect(hPill).toHaveClass('bg-[var(--cream-icon-surface)]');
        expect(hPill).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByText(/1 matching question$/i)).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    // Resolve search with both H and BB matches
    await act(async () => {
      resolveSearch(SAMPLE_QUESTIONS);
    });

    // Final state restores action buttons, keeps 0-count pills visible and disabled, and displays Searched in #.#s in the form
    expect(await screen.findByText(/2 matching questions/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add as Group/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    expect(form).toHaveTextContent(/Searched in \d+\.\ds/i);
    expect(screen.getByRole('button', { name: /^H\s*\|\s*1$/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^BB\s*\|\s*1$/i })).toBeEnabled();
    const qLsPill = screen.getByRole('button', { name: /^QLS\s*\|\s*0$/i });
    expect(qLsPill).toBeDisabled();
    expect(qLsPill).not.toHaveClass('bg-[var(--cream-icon-surface)]');

    // Editing the search input reverts Searched in #.#s back to the Search button
    await user.type(searchInput, ' a');
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(form).not.toHaveTextContent(/Searched in/i);
  });

  it('keeps all 0-count pills visible and shows empty hint with elapsed time when search returns no matches', async () => {
    const user = userEvent.setup();
    mockQuerySemanticCandidates.mockResolvedValueOnce([]);

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'zzznomatches');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/Searched in \d+\.\ds/i)).toBeInTheDocument();
    expect(screen.getByText(/0 matching questions/i)).toBeInTheDocument();
    expect(screen.getByText(/No matching questions found\. Try broader clinical terms\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add as Group/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^BB\s*\|\s*0$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^SBB\s*\|\s*0$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^QLS\s*\|\s*0$/i })).toBeDisabled();

    // Clicking Clear reverts Searched in #.#s back to the Search button
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.queryByText(/Searched in/i)).not.toBeInTheDocument();
  });

  it('supports endless (∞) mode in both Pre-Builts and Custom Build for Review and untimed Exam Sim', async () => {
    const user = userEvent.setup();
    const onStartAdaptive = vi.fn();
    const onLaunchCustomBuild = vi.fn();

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={onStartAdaptive}
        onLaunchCustomBuild={onLaunchCustomBuild}
      />,
    );

    // Pre-Builts renders [25, 50, 75, 100, Endless] in order
    const prebuiltRadios = screen.getAllByRole('radio');
    expect(
      prebuiltRadios.slice(0, 5).map((r) => r.getAttribute('aria-label') ?? r.textContent?.trim()),
    ).toEqual(['25', '50', '75', '100', 'Endless']);

    await user.click(screen.getByRole('radio', { name: 'Endless' }));
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          'Endless questions formally delivered in untimed Exam Sim with no hints or immediate feedback.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(onStartAdaptive).toHaveBeenCalledTimes(1);
    expect(onStartAdaptive.mock.calls[0][1]).toMatchObject({
      mode: 'exam',
      endless: true,
    });

    // Switch to Custom Build, add a group, advance to Configure, and verify [25, 50, 75, 100, Endless]
    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/2 matching questions/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    const customRadios = screen.getAllByRole('radio');
    expect(
      customRadios.slice(0, 5).map((r) => r.getAttribute('aria-label') ?? r.textContent?.trim()),
    ).toEqual(['25', '50', '75', '100', 'Endless']);

    await user.click(screen.getByRole('radio', { name: 'Endless' }));
    expect(
      screen.getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          'Endless questions informally delivered in untimed Review mode with hints and immediate rationales.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Exam Sim' }));
    expect(
      within(screen.getByTestId('custom-build-panel')).getByText((_, el) =>
        el?.tagName === 'P' &&
        el.textContent ===
          'Endless questions formally delivered in untimed Exam Sim with no hints or immediate feedback.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(onLaunchCustomBuild).toHaveBeenCalledTimes(1);
    expect(onLaunchCustomBuild.mock.calls[0][0]).toMatchObject({
      mode: 'exam',
      timeLimitSeconds: null,
      endless: true,
    });
  });

  it('renders Question Groups as a Pre-Builts-style table with expandable Refine weight controls', async () => {
    const user = userEvent.setup();
    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });

    // Add group 1
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));

    // Table headers match spec
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Refine' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Group' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Weight' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Bank Size' })).toBeInTheDocument();
    expect(within(table).getByText('1 group')).toBeInTheDocument();
    expect(within(table).getAllByText('100 %')).toHaveLength(2);

    // Single group weight is locked at 100% inside expanded Refine
    await user.click(screen.getByRole('button', { name: 'Refine agglutinin' }));
    expect(screen.getByRole('spinbutton', { name: 'Weight percentage for agglutinin' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease weight for agglutinin' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase weight for agglutinin' })).toBeDisabled();

    // Add group 2 -> weights split evenly 50 / 50
    await user.type(searchInput, 'hemolytic');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));

    expect(within(table).getByText('2 groups')).toBeInTheDocument();
    const incBtn = screen.getByRole('button', { name: 'Increase weight for agglutinin' });
    expect(incBtn).toBeEnabled();
    await user.click(incBtn);
    await user.click(incBtn);

    const row1 = screen.getByRole('textbox', { name: 'Group name for agglutinin' }).closest('tr')!;
    const row2 = screen.getByRole('cell', { name: 'hemolytic' }).closest('tr')!;
    expect(within(row1).getByText('52 %')).toBeInTheDocument();
    expect(within(row2).getByText('48 %')).toBeInTheDocument();

    // Reset to even restores 50 / 50
    await user.click(screen.getByRole('button', { name: /Reset to even/i }));
    expect(within(row1).getByText('50 %')).toBeInTheDocument();
    expect(within(row2).getByText('50 %')).toBeInTheDocument();

    // Removing a group rescales remaining to 100%
    await user.click(screen.getByRole('button', { name: 'Remove group hemolytic' }));
    expect(within(table).getByText('1 group')).toBeInTheDocument();
    expect(within(row1).getByText('100 %')).toBeInTheDocument();
  });

  it('toggles Refine by clicking the group row and supports inline renaming with Query display', async () => {
    const user = userEvent.setup();
    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });

    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));

    // Clicking the group cell toggles Refine open without auto-focusing the inline input
    const groupCell = screen.getByRole('cell', { name: 'agglutinin' });
    await user.click(groupCell);

    const refineBtn = screen.getByRole('button', { name: 'Refine agglutinin' });
    expect(refineBtn).toHaveAttribute('aria-expanded', 'true');

    const nameInput = screen.getByRole('textbox', { name: 'Group name for agglutinin' });
    expect(nameInput).toHaveValue('agglutinin');
    expect(nameInput).not.toHaveFocus();

    // Clicking inside the name input does not collapse Refine
    await user.click(nameInput);
    expect(refineBtn).toHaveAttribute('aria-expanded', 'true');

    // Original query stays visible in the Refine panel header even after renaming
    expect(screen.getByText('Query')).toBeInTheDocument();
    expect(screen.getByText('agglutinin')).toBeInTheDocument();

    // Live rename + Enter blurs while keeping Refine open
    await user.clear(nameInput);
    await user.type(nameInput, 'Cold Agglutinins');
    expect(nameInput).toHaveValue('Cold Agglutinins');
    expect(screen.getByRole('button', { name: 'Refine Cold Agglutinins' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('agglutinin')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(nameInput).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Refine Cold Agglutinins' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Escape restores pre-edit name and blurs
    await user.click(nameInput);
    await user.type(nameInput, ' Temp');
    expect(nameInput).toHaveValue('Cold Agglutinins Temp');
    await user.keyboard('{Escape}');
    expect(nameInput).toHaveValue('Cold Agglutinins');
    expect(nameInput).not.toHaveFocus();

    // Clearing to blank reverts to original query on blur
    await user.click(nameInput);
    await user.clear(nameInput);
    await user.tab();
    expect(nameInput).toHaveValue('agglutinin');

    // Clicking the row again (outside the input) collapses Refine
    const row = nameInput.closest('tr')!;
    await user.click(within(row).getByText('100 %'));
    expect(screen.getByRole('button', { name: 'Refine agglutinin' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('textbox', { name: 'Group name for agglutinin' })).not.toBeInTheDocument();

    // Clicking Remove does not leave/toggle Refine unexpectedly
    await user.click(screen.getByRole('button', { name: 'Remove group agglutinin' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  }, 15_000);

  it('collapses config into Next while building and transitions cleanly to Configure step', async () => {
    const user = userEvent.setup();

    function ControlledWrapper() {
      const [session, setSession] = useState<AssessmentsSessionState>(
        createInitialAssessmentsSessionState,
      );
      return (
        <AssessmentsHubView
          manifest={SAMPLE_MANIFEST}
          prebuilts={SAMPLE_CERTS}
          mastery={[]}
          sessionState={session}
          onSessionStateChange={setSession}
          onStartAdaptive={vi.fn()}
          onLaunchCustomBuild={vi.fn()}
        />
      );
    }

    render(<ControlledWrapper />);
    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));

    // With 0 groups, Next is shown and disabled; delivery config & Begin are hidden
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.queryByRole('radio', { name: '100' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Begin' })).not.toBeInTheDocument();

    // Add a group and open its Refine panel
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);
    await user.click(screen.getByRole('button', { name: /Add as Group/i }));
    await user.click(screen.getByRole('cell', { name: 'agglutinin' }));
    expect(screen.getByRole('button', { name: 'Refine agglutinin' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Run another search and leave the preview un-added
    await user.type(searchInput, 'hemolytic');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/2 matching questions/i);

    // Clicking Next collapses Refine panels, hides search bar/mode switcher/preview, and reveals Config & Begin
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Refine agglutinin' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('textbox', { name: /Semantic topic search/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Search Mode' })).not.toBeInTheDocument();
    expect(screen.getByTestId('custom-build-preview-accordion')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(screen.getByRole('radio', { name: '100' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Config' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Begin' })).toBeInTheDocument();

    // Clicking Config returns to Build and restores the search bar and hidden un-added preview
    await user.click(screen.getByRole('button', { name: 'Config' }));
    expect(screen.getByRole('textbox', { name: /Semantic topic search/i })).toHaveValue('hemolytic');
    expect(screen.getByTestId('custom-build-preview-accordion')).toHaveAttribute(
      'aria-hidden',
      'false',
    );
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Begin' })).not.toBeInTheDocument();

    // Clicking Next again, then clicking a group row auto-collapses Config & Begin back to Next with Refine open
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('cell', { name: 'agglutinin' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Begin' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refine agglutinin' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Switching tabs persists the Configure step
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('tab', { name: 'Pre-Builts' }));
    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    expect(screen.getByRole('button', { name: 'Begin' })).toBeInTheDocument();

    // Removing the last group auto-returns to Build with Next disabled
    await user.click(screen.getByRole('button', { name: 'Remove group agglutinin' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Begin' })).not.toBeInTheDocument();
  }, 15_000);

  it('preserves Pre-Builts and Custom Build state when toggling tabs and across remounts', async () => {
    const user = userEvent.setup();

    function ControlledWrapper() {
      const [session, setSession] = useState<AssessmentsSessionState>(
        createInitialAssessmentsSessionState,
      );
      const [mounted, setMounted] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setMounted((m) => !m)}>
            Toggle Mount
          </button>
          {mounted && (
            <AssessmentsHubView
              manifest={SAMPLE_MANIFEST}
              prebuilts={SAMPLE_CERTS}
              mastery={[]}
              sessionState={session}
              onSessionStateChange={setSession}
              onStartAdaptive={vi.fn()}
              onLaunchCustomBuild={vi.fn()}
            />
          )}
        </div>
      );
    }

    render(<ControlledWrapper />);

    // Customize Pre-Builts question count and mode
    await user.click(screen.getByRole('radio', { name: '25' }));
    await user.click(screen.getByRole('radio', { name: 'Review' }));

    // Switch to Custom Build, run a search and keep preview + query active
    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    const searchInput = screen.getByRole('textbox', { name: /Semantic topic search/i });
    await user.type(searchInput, 'agglutinin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/2 matching questions/i)).toBeInTheDocument();

    // Toggle back to Pre-Builts -> Pre-Builts settings intact
    await user.click(screen.getByRole('tab', { name: 'Pre-Builts' }));
    expect(screen.getByRole('radio', { name: '25' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Review' })).toHaveAttribute('aria-checked', 'true');

    // Toggle back to Custom Build -> search query and preview still intact
    await user.click(screen.getByRole('tab', { name: 'Custom Build' }));
    expect(screen.getByRole('textbox', { name: /Semantic topic search/i })).toHaveValue('agglutinin');
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();

    // Unmount and remount AssessmentsHubView (simulating switching top-level tabs)
    await user.click(screen.getByRole('button', { name: 'Toggle Mount' }));
    await user.click(screen.getByRole('button', { name: 'Toggle Mount' }));
    expect(screen.getByRole('tab', { name: 'Custom Build' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: /Semantic topic search/i })).toHaveValue('agglutinin');
    expect(screen.getByText(/2 matching questions/i)).toBeInTheDocument();
  });

  it('renders post-exit overlay in Custom Build with Edit Existing and New Search actions', async () => {
    const user = userEvent.setup();
    const onEditExistingCustomBuild = vi.fn();
    const onStartNewCustomBuild = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        sessionState={{
          ...createInitialAssessmentsSessionState(),
          subView: 'custom',
        }}
        onSessionStateChange={vi.fn()}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
        exitedCustomBuild={{ title: 'Agglutinin Drill', savedToHistory: false }}
        onEditExistingCustomBuild={onEditExistingCustomBuild}
        onStartNewCustomBuild={onStartNewCustomBuild}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: /Continue Editing or Start Fresh\?/i });
    expect(dialog).toBeInTheDocument();
    expect(
      within(dialog).getByText(/to save this assessment to History and start fresh\./i),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Edit Existing' }));
    expect(onEditExistingCustomBuild).toHaveBeenCalledTimes(1);

    rerender(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        sessionState={{
          ...createInitialAssessmentsSessionState(),
          subView: 'custom',
        }}
        onSessionStateChange={vi.fn()}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
        exitedCustomBuild={{ title: 'Agglutinin Drill', savedToHistory: true }}
        onEditExistingCustomBuild={onEditExistingCustomBuild}
        onStartNewCustomBuild={onStartNewCustomBuild}
      />,
    );

    const dialogSaved = screen.getByRole('dialog', { name: /Continue Editing or Start Fresh\?/i });
    expect(
      within(dialogSaved).getByText(/your progress is already saved in History/i),
    ).toBeInTheDocument();

    await user.click(within(dialogSaved).getByRole('button', { name: 'New Search' }));
    expect(onStartNewCustomBuild).toHaveBeenCalledTimes(1);
  });

  it('toggles topic inclusion when clicking topic rows, avoids double-toggle on switch, and protects last active topic', async () => {
    const user = userEvent.setup();

    render(
      <AssessmentsHubView
        manifest={SAMPLE_MANIFEST}
        prebuilts={SAMPLE_CERTS}
        mastery={[]}
        onStartAdaptive={vi.fn()}
        onLaunchCustomBuild={vi.fn()}
      />,
    );

    const bbSwitch = screen.getByRole('switch', { name: 'Include Blood Bank' });
    const chSwitch = screen.getByRole('switch', { name: 'Include Chemistry' });
    const heSwitch = screen.getByRole('switch', { name: 'Include Hematology' });
    const miSwitch = screen.getByRole('switch', { name: 'Include Microbiology' });

    // Clicking the topic name cell toggles off and rebalances
    await user.click(screen.getByRole('cell', { name: 'Blood Bank' }));
    expect(bbSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('3 of 4 topics')).toBeInTheDocument();

    // Clicking an excluded topic row re-enables it
    await user.click(screen.getByRole('cell', { name: 'Blood Bank' }));
    expect(bbSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('4 of 4 topics')).toBeInTheDocument();

    // Clicking the switch button directly toggles exactly once (no double-toggle via row click)
    await user.click(bbSwitch);
    expect(bbSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('3 of 4 topics')).toBeInTheDocument();

    // Deselect two more via row cells (weight/bank size cell click works too)
    await user.click(screen.getByRole('cell', { name: 'Chemistry' }));
    const heRow = heSwitch.closest('tr')!;
    const heBankCell = within(heRow).getAllByRole('cell')[3];
    await user.click(heBankCell);

    expect(chSwitch).toHaveAttribute('aria-checked', 'false');
    expect(heSwitch).toHaveAttribute('aria-checked', 'false');
    expect(miSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('1 of 4 topics')).toBeInTheDocument();

    // Clicking the last remaining included topic row does not deselect it
    await user.click(screen.getByRole('cell', { name: 'Microbiology' }));
    expect(miSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('1 of 4 topics')).toBeInTheDocument();
  });
});

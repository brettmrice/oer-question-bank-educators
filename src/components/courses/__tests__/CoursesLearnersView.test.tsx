import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoursesLearnersView } from '@/components/courses/CoursesLearnersView';
import * as learnerApi from '@/lib/learnerApi';
import * as downloadLib from '@/lib/exporters/download';
import * as duckdb from '@/lib/duckdb';
import * as learnerBuilderEngine from '@/lib/learnerBuilderEngine';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';

vi.mock('@/lib/learnerApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/learnerApi')>();
  return {
    ...actual,
    isLearnerApiConfigured: vi.fn(() => true),
    fetchEducatorCourses: vi.fn(),
    fetchCourseRoster: vi.fn(),
    fetchCourseSharedAttempts: vi.fn(),
    updateEducatorCourse: vi.fn(),
    deleteEducatorCourse: vi.fn(),
    deleteCourseAssignment: vi.fn(),
    fetchQuestionBenchmarks: vi.fn(async () => ({ questions: {} })),
  };
});

vi.mock('@/lib/exporters/download', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/exporters/download')>();
  return {
    ...actual,
    triggerTextDownload: vi.fn(),
  };
});

vi.mock('@/lib/duckdb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/duckdb')>();
  return {
    ...actual,
    queryAdaptivePoolIndex: vi.fn(),
    queryAscpPathFacets: vi.fn(async () => []),
  };
});

const SAMPLE_COURSE: learnerApi.EducatorCourseSummary = {
  id: 'course_1',
  title: 'Hematology 401',
  term: 'Fall 2026',
  inviteCode: 'HEME-1234',
  learnerCount: 1,
  assignmentCount: 1,
  sharedAttemptCount: 0,
  archived: false,
  createdAt: '2026-12-01T00:00:00Z',
};

const SAMPLE_MANIFEST = {
  version: '1.0.0',
  generatedAt: '2026-12-01T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 20,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'm',
  sourceEmbeddingModel: 'm',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'p', bytes: 0, sha256: '', count: 0 },
  subsetTags: [],
  parseSummary: {},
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
      questionCount: 20,
      parquet: { path: 'topics/BB_01.parquet', bytes: 100, sha256: 'abc' },
      vectors: { path: 'vectors/BB_01.bin', bytes: 100, sha256: 'abc' },
      ids: { path: 'vectors/BB_01.json', bytes: 100, sha256: 'abc' },
      bloomHistogram: { AP: 20 },
      difficultyHistogram: { '4': 20 },
      questionTypeHistogram: { MC: 20 },
      guidelineHistogram: { MLS: 20 },
      topKeywords: [],
    },
  ],
} as unknown as ManifestData;

describe('CoursesLearnersView mutations, error handling, clipboard & CSV export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(learnerApi.fetchEducatorCourses).mockResolvedValue({
      courses: [SAMPLE_COURSE],
    });
    vi.mocked(learnerApi.fetchCourseRoster).mockResolvedValue({
      educatorDomain: 'augusta.edu',
      learners: [
        {
          enrollmentId: 'enr_1',
          githubId: 101,
          githubLogin: 'student1',
          courseDisplayName: 'Alice Student',
          studentIdentifier: 'S101',
          verifiedEmail: 'alice@augusta.edu',
          joinedAt: '2026-12-02T00:00:00Z',
        },
      ],
      assignments: [
        {
          id: 'asg_1',
          courseId: 'course_1',
          title: 'Midterm Quiz',
          description: '',
          mode: 'exam',
          timeLimitSeconds: 1800,
          maxAttempts: 1,
          dueAt: null,
          feedbackPolicy: 'immediate',
          payload: { questionIds: ['q1'] },
          createdAt: '2026-12-02T00:00:00Z',
        },
      ],
      invites: [],
    });
    vi.mocked(learnerApi.fetchCourseSharedAttempts).mockResolvedValue({
      attempts: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles async errors on rotate invite, delete assignment, clipboard failure, and uses ModalDialog for course deletion + triggerTextDownload for CSV', async () => {
    const user = userEvent.setup();
    const onNotice = vi.fn();
    const writeTextMock = vi.fn().mockRejectedValueOnce(new Error('Clipboard denied')).mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const confirmSpy = vi.spyOn(window, 'confirm');

    vi.mocked(learnerApi.updateEducatorCourse).mockRejectedValueOnce(new Error('Rotate failed'));
    vi.mocked(learnerApi.deleteCourseAssignment).mockRejectedValueOnce(new Error('Assignment delete failed'));
    vi.mocked(learnerApi.deleteEducatorCourse).mockResolvedValueOnce({ ok: true });

    render(
      <CoursesLearnersView
        githubToken="tok_123"
        onExit={vi.fn()}
        onNotice={onNotice}
      />,
    );

    await user.click(await screen.findByText('Hematology 401'));
    await screen.findByText('HEME-1234');

    // Clipboard failure does not emit success toast and displays error alert
    await user.click(screen.getByRole('button', { name: /Copy Join Link/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Could not copy link to clipboard/i);
    });
    expect(onNotice).not.toHaveBeenCalledWith('Copied learner invite link!');

    // Clipboard success emits notice after awaiting writeText
    await user.click(screen.getByRole('button', { name: /Copy Join Link/i }));
    await waitFor(() => {
      expect(onNotice).toHaveBeenCalledWith('Copied learner invite link!');
    });

    // Rotate invite error surfaces cleanly
    await user.click(screen.getByRole('button', { name: /Rotate/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Rotate failed');

    // Assignment delete error surfaces cleanly
    await user.click(screen.getByRole('button', { name: /^Delete$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Assignment delete failed');

    // CSV download delegates to triggerTextDownload (deferred revokeObjectURL)
    await user.click(screen.getByRole('button', { name: /D2L CSV/i }));
    expect(downloadLib.triggerTextDownload).toHaveBeenCalledWith(
      expect.any(String),
      'Hematology_401_d2l_gradebook.csv',
      'text/csv;charset=utf-8;',
    );

    // Course delete uses ModalDialog instead of window.confirm
    await user.click(screen.getByRole('button', { name: /Delete Course/i }));
    expect(confirmSpy).not.toHaveBeenCalled();
    const deleteDialog = screen.getByRole('dialog', { name: /Confirm course deletion/i });
    await user.click(within(deleteDialog).getByRole('button', { name: /Delete Course/i }));

    await waitFor(() => {
      expect(learnerApi.deleteEducatorCourse).toHaveBeenCalledWith('tok_123', 'course_1');
    });
    expect(onNotice).toHaveBeenCalledWith(
      expect.stringContaining('Deleted course "Hematology 401"'),
    );
  });

  it('uses Fisher-Yates shuffleItems when assigning a pre-built course node', async () => {
    const user = userEvent.setup();
    const shuffleSpy = vi.spyOn(learnerBuilderEngine, 'shuffleItems');

    vi.mocked(duckdb.queryAdaptivePoolIndex).mockResolvedValue({
      items: [
        { id: 'q1', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'Donors', bloomLevel: 'AP', difficulty: 4, similarIds: [] },
        { id: 'q2', disciplineCode: 'BB', topicCode: 'BB_01', ascpSubtopic: 'Donors', bloomLevel: 'AP', difficulty: 4, similarIds: [] },
      ],
      shardsByTopic: new Map(),
    });

    render(
      <CoursesLearnersView
        githubToken="tok_123"
        manifest={SAMPLE_MANIFEST}
        prebuilts={[] as PreBuiltQuizSummary[]}
        onExit={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('tab', { name: 'Pre-Builts' }));
    await user.click(screen.getByText(/MLS \| Medical Laboratory Scientist/i));
    await user.click(screen.getAllByRole('button', { name: /^Assign$/i })[0]);

    await waitFor(() => {
      expect(shuffleSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole('heading', { name: /Assign Quiz to Linked Course\(s\)/i })).toBeInTheDocument();
  });
});

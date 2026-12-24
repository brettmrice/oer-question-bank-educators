import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyCoursesView } from '@/learner/MyCoursesView';
import type { ManifestData, ShardManifest } from '@/types/question';

vi.mock('@/lib/duckdb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/duckdb')>();
  return {
    ...actual,
    queryAscpPathFacets: vi.fn(async () => [
      {
        topicCode: 'BB_01',
        ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
        count: 12,
      },
    ]),
  };
});

function makeShard(
  topicCode: string,
  disciplineCode: string,
  disciplineName: string,
  topicName: string,
  guidelineCounts: Record<string, number>,
): ShardManifest {
  const total = Object.values(guidelineCounts).reduce((a, b) => a + b, 0);
  return {
    shardId: topicCode,
    topicCode,
    topicName,
    disciplineCode,
    disciplineName,
    questionCount: total,
    parquet: { path: `topics/${topicCode}.parquet`, bytes: 100, sha256: 'abc' },
    vectors: { path: `vectors/${topicCode}.bin`, bytes: 100, sha256: 'abc' },
    ids: { path: `vectors/${topicCode}.json`, bytes: 100, sha256: 'abc' },
    bloomHistogram: { AP: total },
    difficultyHistogram: { '4': total },
    questionTypeHistogram: { MC: total },
    guidelineHistogram: guidelineCounts,
    topKeywords: [],
  };
}

const mockManifest: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-12-24T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 200,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'prebuilt.json', bytes: 0, sha256: '', count: 0 },
  subsetTags: [],
  parseSummary: {},
  disciplines: {
    BB: {
      disciplineCode: 'BB',
      disciplineName: 'Blood Banking',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {
        'Blood Products': {
          Donors: ['Qualification'],
        },
      },
    },
    QLS: {
      disciplineCode: 'QLS',
      disciplineName: 'Laboratory Safety',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {
        Management: {
          Policies: ['Compliance'],
        },
      },
    },
  },
  shards: [
    makeShard('BB_01', 'BB', 'Blood Banking', 'Blood Products', { MLS: 100, BB: 100, SBB: 100 }),
    makeShard('QLS_01', 'QLS', 'Laboratory Safety', 'Management', { QLS: 50 }),
  ],
};

describe('Pre-Built Courses UI flow', () => {
  it('switches between My Courses and Pre-builts, filters by category, joins, and launches leaf topic adaptive assessment', async () => {
    const onJoinPrebuiltCourse = vi.fn();
    const onStartPrebuiltCourseNode = vi.fn();

    render(
      <MyCoursesView
        isSignedIn={false}
        canJoinEducatorCourses={false}
        manifest={mockManifest}
        prebuilts={[]}
        joinedPrebuiltCourseIds={[]}
        enrollments={[]}
        attempts={[]}
        onGitHubLogin={vi.fn()}
        onJoinCourse={vi.fn(async () => {})}
        onUpdateIdentity={vi.fn(async () => {})}
        onUnlinkCourse={vi.fn(async () => {})}
        onUnshareAttempt={vi.fn(async () => {})}
        onJoinPrebuiltCourse={onJoinPrebuiltCourse}
        onStartPrebuiltCourseNode={onStartPrebuiltCourseNode}
      />,
    );

    // Guest sees Join a Course prompt inside My Courses
    expect(screen.getByText(/Join a Course with an Invite Code/i)).toBeInTheDocument();

    // Switch to Pre-builts tab
    fireEvent.click(screen.getByRole('tab', { name: /Pre-builts/i }));
    expect(screen.getByText(/Certification Course Catalog/i)).toBeInTheDocument();

    // Filter by Qualification category
    fireEvent.click(screen.getByRole('tab', { name: 'Qualification' }));
    expect(screen.getByText(/QLS \| Qualification in Laboratory Safety/i)).toBeInTheDocument();
    expect(screen.queryByText(/MLS \| Medical Laboratory Scientist/i)).not.toBeInTheDocument();

    // Filter back to Generalist and open MLS
    fireEvent.click(screen.getByRole('tab', { name: 'Generalist' }));
    fireEvent.click(screen.getByText(/MLS \| Medical Laboratory Scientist/i));

    // Join course
    fireEvent.click(screen.getByRole('button', { name: /Join Course/i }));
    expect(onJoinPrebuiltCourse).toHaveBeenCalledWith('ascp_mls_adaptive_cat');

    // Expand Blood Banking -> Blood Products -> Donors -> Qualification
    fireEvent.click(screen.getByRole('button', { name: /Expand Blood Banking/i }));
    fireEvent.click(screen.getByRole('button', { name: /Expand Blood Products/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Expand Donors/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Expand Donors/i }));
    expect(screen.getByText('Qualification')).toBeInTheDocument();

    // Click Practice on the leaf topic row (10 Qs)
    fireEvent.click(screen.getByRole('button', { name: /Practice \(10 Qs\)/i }));

    expect(onStartPrebuiltCourseNode).toHaveBeenCalledTimes(1);
    const [, launchedNode] = onStartPrebuiltCourseNode.mock.calls[0];
    expect(launchedNode.level).toBe('leaf');
    expect(launchedNode.label).toBe('Qualification');
    expect(launchedNode.targetQuestionCount).toBe(10);
  });
});

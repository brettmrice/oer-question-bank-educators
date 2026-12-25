import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CoursesLearnersView } from '@/components/courses/CoursesLearnersView';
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
  it('switches between My Courses and Pre-Builts, filters by category, joins, and launches leaf topic adaptive assessment', async () => {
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

    // Switch to Pre-Builts tab
    fireEvent.click(screen.getByRole('tab', { name: 'Pre-Builts' }));
    expect(screen.queryByRole('heading', { name: 'Pre-Built Courses' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText(/Computerized Adaptive Testing/i)).not.toBeInTheDocument();

    // Filter by Qualification category
    fireEvent.click(screen.getByRole('tab', { name: 'Qualification' }));
    expect(screen.getByText(/QLS \| Qualification in Laboratory Safety/i)).toBeInTheDocument();
    expect(screen.queryByText(/MLS \| Medical Laboratory Scientist/i)).not.toBeInTheDocument();

    // Filter back to Generalist and open MLS
    fireEvent.click(screen.getByRole('tab', { name: 'Generalist' }));
    fireEvent.click(screen.getByText(/MLS \| Medical Laboratory Scientist/i));
    expect(screen.queryByText(/Computerized Adaptive Testing/i)).not.toBeInTheDocument();

    // Join course
    fireEvent.click(screen.getByRole('button', { name: /Join Course/i }));
    expect(onJoinPrebuiltCourse).toHaveBeenCalledWith('ascp_mls_adaptive_cat');

    // Expand Blood Banking by clicking anywhere on the row
    fireEvent.click(screen.getByText('Blood Banking'));
    fireEvent.click(screen.getByText('Blood Products'));
    await waitFor(() => {
      expect(screen.getByText('Donors')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Donors'));
    expect(screen.getByText('Qualification')).toBeInTheDocument();

    // Click Practice on the leaf topic row (10 Qs) -> opens slide-up config drawer
    fireEvent.click(screen.getByRole('button', { name: /Practice \(10 Qs\)/i }));
    const drawer = screen.getByTestId('node-launch-config-drawer');
    expect(drawer).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByRole('radio', { name: 'Review' })).toHaveAttribute('aria-checked', 'true');

    // Switch mode to Exam Sim and click Begin
    fireEvent.click(screen.getByRole('radio', { name: 'Exam Sim' }));
    expect(screen.getByRole('radio', { name: 'Exam Sim' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Begin' }));

    expect(onStartPrebuiltCourseNode).toHaveBeenCalledTimes(1);
    const [, launchedNode, launchOptions] = onStartPrebuiltCourseNode.mock.calls[0];
    expect(launchedNode.level).toBe('leaf');
    expect(launchedNode.label).toBe('Qualification');
    expect(launchedNode.targetQuestionCount).toBe(10);
    expect(launchOptions).toEqual({ mode: 'exam', questionCount: 10, endless: false });
  });

  it('renders Educator CoursesLearnersView with floating text-only switcher, sliding panels, and tab exit from detail', () => {
    const onOpenSignIn = vi.fn();
    render(
      <CoursesLearnersView
        githubToken={null}
        onOpenSignIn={onOpenSignIn}
        manifest={mockManifest}
        prebuilts={[]}
        onExit={vi.fn()}
      />,
    );

    const loginBanner = screen.getByTestId('educator-login-banner');
    expect(loginBanner).toBeInTheDocument();
    expect(
      screen.getByText(/verified email domain associated with a/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /NAACLS-accredited program/i }),
    ).toHaveAttribute(
      'href',
      'https://naacls.org/naacls-program-search/',
    );
    expect(
      screen.getByRole('link', { name: /add and verify an email on GitHub/i }),
    ).toHaveAttribute(
      'href',
      'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account',
    );
    fireEvent.click(loginBanner.querySelector('button')!);
    expect(onOpenSignIn).toHaveBeenCalledTimes(1);

    expect(screen.queryByRole('button', { name: /Back to Explorer/i })).not.toBeInTheDocument();
    const myCoursesTab = screen.getByRole('tab', { name: 'My Courses' });
    const prebuiltsTab = screen.getByRole('tab', { name: 'Pre-Builts' });
    expect(myCoursesTab).toHaveAttribute('aria-selected', 'true');
    expect(prebuiltsTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByTestId('prebuilts-courses-panel')).toHaveAttribute('aria-hidden', 'true');

    // Slide to Pre-Builts panel
    fireEvent.click(prebuiltsTab);
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('prebuilts-courses-panel')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.queryByRole('heading', { name: 'Pre-Built Courses' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');

    // Open a course detail view inside the card
    fireEvent.click(screen.getByText(/QLS \| Qualification in Laboratory Safety/i));
    expect(screen.getByTestId('course-detail-panel')).toBeInTheDocument();
    expect(screen.queryByText(/^I\.$/)).not.toBeInTheDocument();

    // Clicking My Courses tab exits detail view back to My Courses sliding panel
    fireEvent.click(myCoursesTab);
    expect(screen.queryByTestId('course-detail-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'false');
  });
});

import { describe, expect, it } from 'vitest';
import {
  exportCanvasGradebookCsv,
  exportD2LGradebookCsv,
} from '@/lib/exporters/gradebookExporters';
import type { EducatorRosterLearner, EducatorSharedAttempt, RemoteAssignment } from '@/lib/learnerApi';

const roster: EducatorRosterLearner[] = [
  {
    enrollmentId: 'e1',
    githubId: 200,
    githubLogin: 'jdoe',
    courseDisplayName: 'Jane Doe',
    studentIdentifier: '900111222',
    verifiedEmail: 'jane@student.augusta.edu',
    joinedAt: '2026-12-01T00:00:00Z',
  },
];

const assignments: RemoteAssignment[] = [
  {
    id: 'asg_1',
    courseId: 'c1',
    title: 'Week 1 Quiz',
    description: null,
    mode: 'exam',
    timeLimitSeconds: 600,
    maxAttempts: 2,
    dueAt: null,
    feedbackPolicy: 'immediate',
    payload: {},
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const attempts: EducatorSharedAttempt[] = [
  {
    shareId: 's1',
    shareSource: 'assignment',
    sharedAt: '2026-12-02T00:00:00Z',
    assignmentId: 'asg_1',
    attemptId: 'a1',
    learnerGithubId: 200,
    githubLogin: 'jdoe',
    courseDisplayName: 'Jane Doe',
    studentIdentifier: '900111222',
    kind: 'fixed',
    sourceType: 'assigned',
    title: 'Week 1 Quiz',
    mode: 'exam',
    status: 'completed',
    totalQuestions: 10,
    correctCount: 7,
    scorePct: 70,
    adaptiveScore: null,
    elapsedSeconds: 300,
    completedAt: '2026-12-02T00:00:00Z',
    payload: {},
  },
  {
    shareId: 's2',
    shareSource: 'assignment',
    sharedAt: '2026-12-03T00:00:00Z',
    assignmentId: 'asg_1',
    attemptId: 'a2',
    learnerGithubId: 200,
    githubLogin: 'jdoe',
    courseDisplayName: 'Jane Doe',
    studentIdentifier: '900111222',
    kind: 'fixed',
    sourceType: 'assigned',
    title: 'Week 1 Quiz',
    mode: 'exam',
    status: 'completed',
    totalQuestions: 10,
    correctCount: 9,
    scorePct: 90,
    adaptiveScore: null,
    elapsedSeconds: 280,
    completedAt: '2026-12-03T00:00:00Z',
    payload: {},
  },
];

describe('gradebookExporters', () => {
  it('exports D2L Brightspace CSV with best/latest/average aggregation', () => {
    const best = exportD2LGradebookCsv(roster, assignments, attempts, 'best');
    expect(best).toContain(
      'OrgDefinedId,Username,Last Name,First Name,Email,Week 1 Quiz Points Grade <Numeric MaxPoints:100>,End-of-Line Indicator',
    );
    expect(best).toContain('900111222,jdoe,Doe,Jane,jane@student.augusta.edu,90,#');

    const avg = exportD2LGradebookCsv(roster, assignments, attempts, 'average');
    expect(avg).toContain('900111222,jdoe,Doe,Jane,jane@student.augusta.edu,80,#');
  });

  it('exports Canvas CSV format with Points Possible row and formula sanitization', () => {
    const csv = exportCanvasGradebookCsv(roster, assignments, attempts, 'latest');
    expect(csv).toContain('Student,ID,SIS User ID,SIS Login ID,Section,Email,Week 1 Quiz (asg_1)');
    expect(csv).toContain('Points Possible,,,,,,100');
    expect(csv).toContain(
      'Jane Doe,900111222,jdoe,jane@student.augusta.edu,,jane@student.augusta.edu,90',
    );

    const formulaRoster: EducatorRosterLearner[] = [
      { ...roster[0], courseDisplayName: '=CMD("calc")' },
    ];
    const safeCsv = exportCanvasGradebookCsv(formulaRoster, assignments, attempts, 'latest');
    expect(safeCsv).toContain("'=CMD");

    const spacePipeNewlineRoster: EducatorRosterLearner[] = [
      { ...roster[0], courseDisplayName: ' =CMD()', studentIdentifier: '|calc' },
      { ...roster[0], enrollmentId: 'e2', githubId: 201, courseDisplayName: 'Alice\n=SUM(1,2)' },
    ];
    const safeEdgeCsv = exportCanvasGradebookCsv(spacePipeNewlineRoster, assignments, attempts, 'latest');
    expect(safeEdgeCsv).toContain("'=CMD()");
    expect(safeEdgeCsv).toContain("'|calc");
    expect(safeEdgeCsv).not.toContain('\n=SUM(1,2)');
  });

  it('includes assigned attempts from unlinked learners while excluding unlinked manual shares', () => {
    const withUnlinked: EducatorSharedAttempt[] = [
      ...attempts,
      {
        ...attempts[0],
        shareId: 's_unlinked_asg',
        shareSource: 'assignment',
        learnerGithubId: 999,
        githubLogin: 'dropped_student',
        courseDisplayName: 'Alex Rivera',
        studentIdentifier: '900999888',
        scorePct: 84,
      },
      {
        ...attempts[0],
        shareId: 's_unlinked_manual',
        shareSource: 'manual',
        learnerGithubId: 888,
        githubLogin: 'manual_unlinked',
        courseDisplayName: 'Ghost Manual',
        studentIdentifier: '900888777',
        scorePct: 50,
      },
    ];
    const d2l = exportD2LGradebookCsv(roster, assignments, withUnlinked, 'best');
    expect(d2l).toContain('900999888,dropped_student,Rivera,Alex,,84,#');
    expect(d2l).not.toContain('manual_unlinked');

    const canvas = exportCanvasGradebookCsv(roster, assignments, withUnlinked, 'best');
    expect(canvas).toContain('Alex Rivera,900999888,dropped_student,dropped_student,,,84');
    expect(canvas).not.toContain('manual_unlinked');
  });
});

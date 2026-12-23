import { escapeCsvCell } from '@/lib/formattedText';
import type { EducatorRosterLearner, EducatorSharedAttempt, RemoteAssignment } from '@/lib/learnerApi';

export type GradeAggregation = 'best' | 'latest' | 'average';

function buildEffectiveRoster(
  roster: EducatorRosterLearner[],
  sharedAttempts: EducatorSharedAttempt[],
): EducatorRosterLearner[] {
  const seen = new Set(roster.map((l) => l.githubId));
  const extra: EducatorRosterLearner[] = [];
  for (const att of sharedAttempts) {
    if (att.shareSource !== 'assignment' || seen.has(att.learnerGithubId)) continue;
    seen.add(att.learnerGithubId);
    extra.push({
      enrollmentId: 'unlinked',
      githubId: att.learnerGithubId,
      githubLogin: att.githubLogin,
      courseDisplayName: att.courseDisplayName || att.githubLogin,
      studentIdentifier: att.studentIdentifier || '',
      joinedAt: att.sharedAt,
    });
  }
  extra.sort((a, b) =>
    (a.courseDisplayName || a.githubLogin).localeCompare(b.courseDisplayName || b.githubLogin),
  );
  return extra.length > 0 ? [...roster, ...extra] : roster;
}

function aggregateScores(
  attempts: EducatorSharedAttempt[],
  mode: GradeAggregation,
): number | null {
  const scored = attempts
    .filter((a) => a.status === 'completed' && typeof a.scorePct === 'number')
    .sort((a, b) => Date.parse(b.completedAt ?? b.sharedAt) - Date.parse(a.completedAt ?? a.sharedAt));
  if (scored.length === 0) return null;
  if (mode === 'latest') return Number((scored[0].scorePct ?? 0).toFixed(2));
  if (mode === 'best') return Number(Math.max(...scored.map((a) => a.scorePct ?? 0)).toFixed(2));
  const avg = scored.reduce((sum, a) => sum + (a.scorePct ?? 0), 0) / scored.length;
  return Number(avg.toFixed(2));
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function exportD2LGradebookCsv(
  roster: EducatorRosterLearner[],
  assignments: RemoteAssignment[],
  sharedAttempts: EducatorSharedAttempt[],
  aggregation: GradeAggregation = 'best',
): string {
  const effectiveRoster = buildEffectiveRoster(roster, sharedAttempts);
  const header = [
    'OrgDefinedId',
    'Username',
    'Last Name',
    'First Name',
    'Email',
    ...assignments.map((a) => `${a.title} Points Grade <Numeric MaxPoints:100>`),
    'End-of-Line Indicator',
  ];

  const rows = effectiveRoster.map((learner) => {
    const { firstName, lastName } = splitName(learner.courseDisplayName || learner.githubLogin);
    const cols = assignments.map((asg) => {
      const matching = sharedAttempts.filter(
        (s) => s.learnerGithubId === learner.githubId && s.assignmentId === asg.id,
      );
      const score = aggregateScores(matching, aggregation);
      return score === null ? '' : score;
    });
    return [
      learner.studentIdentifier || learner.githubLogin,
      learner.githubLogin,
      lastName,
      firstName,
      learner.verifiedEmail || '',
      ...cols,
      '#',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function exportCanvasGradebookCsv(
  roster: EducatorRosterLearner[],
  assignments: RemoteAssignment[],
  sharedAttempts: EducatorSharedAttempt[],
  aggregation: GradeAggregation = 'best',
): string {
  const effectiveRoster = buildEffectiveRoster(roster, sharedAttempts);
  const header = [
    'Student',
    'ID',
    'SIS User ID',
    'SIS Login ID',
    'Section',
    'Email',
    ...assignments.map((a) => `${a.title} (${a.id})`),
  ];

  const pointsPossibleRow = [
    'Points Possible',
    '',
    '',
    '',
    '',
    '',
    ...assignments.map(() => 100),
  ];

  const rows = effectiveRoster.map((learner) => {
    const cols = assignments.map((asg) => {
      const matching = sharedAttempts.filter(
        (s) => s.learnerGithubId === learner.githubId && s.assignmentId === asg.id,
      );
      const score = aggregateScores(matching, aggregation);
      return score === null ? '' : score;
    });
    return [
      learner.courseDisplayName || learner.githubLogin,
      learner.studentIdentifier || '',
      learner.githubLogin,
      learner.verifiedEmail || learner.githubLogin,
      '',
      learner.verifiedEmail || '',
      ...cols,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [
    header.map(escapeCsvCell).join(','),
    pointsPossibleRow.map(escapeCsvCell).join(','),
    ...rows,
  ].join('\r\n');
}

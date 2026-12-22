import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyEducatorsView } from '@/learner/MyEducatorsView';
import type { LearnerEnrollment, RemoteAssignment } from '@/lib/learnerApi';

const sampleAssignment: RemoteAssignment = {
  id: 'asg_1',
  courseId: 'course_1',
  title: 'Week 2 Hematology Quiz',
  description: 'Timed exam covering anemias',
  mode: 'exam',
  timeLimitSeconds: 600,
  maxAttempts: 2,
  dueAt: new Date(Date.now() + 86_400_000).toISOString(),
  feedbackPolicy: 'after_due_date',
  payload: { questionIds: ['q_1', 'q_2'] },
  createdAt: new Date().toISOString(),
};

const sampleEnrollment: LearnerEnrollment = {
  enrollmentId: 'enr_1',
  courseId: 'course_1',
  courseTitle: 'Hematology 401',
  term: 'Fall 2026',
  educatorLogin: 'prof_smith',
  courseDisplayName: 'Jane Doe',
  studentIdentifier: '900123',
  joinedAt: new Date().toISOString(),
  assignments: [sampleAssignment],
  sharedAttempts: [],
};

describe('MyEducatorsView', () => {
  it('renders assigned quizzes and launches onStartAssignment', () => {
    const onStartAssignment = vi.fn();
    render(
      <MyEducatorsView
        isSignedIn
        enrollments={[sampleEnrollment]}
        attempts={[]}
        onGitHubLogin={vi.fn()}
        onJoinCourse={vi.fn(async () => {})}
        onUpdateIdentity={vi.fn(async () => {})}
        onUnlinkCourse={vi.fn(async () => {})}
        onUnshareAttempt={vi.fn(async () => {})}
        onStartAssignment={onStartAssignment}
      />,
    );

    expect(screen.getByText('Week 2 Hematology Quiz')).toBeInTheDocument();
    expect(screen.getByText(/Attempts: 0 \/ 2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Assignment/i }));
    expect(onStartAssignment).toHaveBeenCalledWith(sampleEnrollment, sampleAssignment);
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyEducatorsView } from '@/learner/MyEducatorsView';
import { LearnerApiError, type LearnerEnrollment, type RemoteAssignment } from '@/lib/learnerApi';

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

  it('lets learners select among multiple matching verified emails and shows GitHub settings link on mismatch', async () => {
    const onJoinCourse = vi.fn(async () => {});
    const onPreviewCourse = vi.fn(async () => ({
      id: 'course_2',
      title: 'Chemistry 301',
      term: 'Spring 2027',
      educatorLogin: 'prof_chem',
      educatorDomain: 'augusta.edu',
      isEmailLinked: false,
      matchingEmails: ['a@augusta.edu', 'b@student.augusta.edu'],
    }));

    const { rerender } = render(
      <MyEducatorsView
        isSignedIn
        enrollments={[{ ...sampleEnrollment, verifiedEmail: 'jane@student.augusta.edu' }]}
        attempts={[]}
        onGitHubLogin={vi.fn()}
        onPreviewCourse={onPreviewCourse}
        onJoinCourse={onJoinCourse}
        onUpdateIdentity={vi.fn(async () => {})}
        onUnlinkCourse={vi.fn(async () => {})}
        onUnshareAttempt={vi.fn(async () => {})}
      />,
    );

    expect(screen.getByText('jane@student.augusta.edu')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Invite code/i), {
      target: { value: 'CHM-1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/i }));

    const select = await screen.findByRole('combobox');
    fireEvent.change(select, { target: { value: 'b@student.augusta.edu' } });
    fireEvent.click(screen.getByRole('button', { name: /Join Course/i }));

    await waitFor(() => {
      expect(onJoinCourse).toHaveBeenCalledWith(
        expect.objectContaining({
          inviteCode: 'CHM-1234',
          verifiedEmail: 'b@student.augusta.edu',
        }),
      );
    });

    const onPreviewMismatch = vi.fn(async () => {
      throw new LearnerApiError(
        'Joining this course requires a verified @augusta.edu email.',
        403,
        'domain_email_mismatch',
      );
    });
    rerender(
      <MyEducatorsView
        isSignedIn
        enrollments={[]}
        attempts={[]}
        onGitHubLogin={vi.fn()}
        onPreviewCourse={onPreviewMismatch}
        onJoinCourse={onJoinCourse}
        onUpdateIdentity={vi.fn(async () => {})}
        onUnlinkCourse={vi.fn(async () => {})}
        onUnshareAttempt={vi.fn(async () => {})}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Invite code/i), {
      target: { value: 'CHM-9999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/i }));

    const settingsLink = await screen.findByRole('link', {
      name: /GitHub Settings/i,
    });
    expect(settingsLink).toHaveAttribute('href', 'https://github.com/settings/emails');
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyCoursesView } from '@/learner/MyCoursesView';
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

describe('MyCoursesView', () => {
  it('renders assigned quizzes and launches onStartAssignment', () => {
    const onStartAssignment = vi.fn();
    render(
      <MyCoursesView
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

    expect(screen.getByRole('heading', { name: 'My Courses' })).toBeInTheDocument();
    const myCoursesTab = screen.getByRole('tab', { name: 'My Courses' });
    const prebuiltsTab = screen.getByRole('tab', { name: 'Pre-Builts' });
    expect(myCoursesTab).toHaveAttribute('aria-selected', 'true');
    expect(prebuiltsTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByTestId('prebuilts-courses-panel')).toHaveAttribute('aria-hidden', 'true');

    fireEvent.click(prebuiltsTab);
    expect(myCoursesTab).toHaveAttribute('aria-selected', 'false');
    expect(prebuiltsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('prebuilts-courses-panel')).toHaveAttribute('aria-hidden', 'false');

    fireEvent.click(myCoursesTab);
    expect(screen.getByTestId('my-courses-panel')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByText(/requested by your educator/i)).toBeInTheDocument();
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
      <MyCoursesView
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
    expect(screen.getByText(/Educator: @prof_chem/)).toBeInTheDocument();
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
      <MyCoursesView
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

    expect(screen.getByText(/haven't joined any pre-built certification courses yet/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Invite code/i), {
      target: { value: 'CHM-9999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/i }));

    const settingsLink = await screen.findByRole('link', {
      name: /GitHub Settings/i,
    });
    expect(settingsLink).toHaveAttribute('href', 'https://github.com/settings/emails');
    expect(
      screen.getByRole('link', { name: /GitHub email verification guide/i }),
    ).toHaveAttribute(
      'href',
      'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account',
    );
  });

  it('shows GitHub email verification help links in the signed-out Join a Course card', () => {
    render(
      <MyCoursesView
        isSignedIn={false}
        canJoinEducatorCourses={false}
        enrollments={[]}
        attempts={[]}
        onGitHubLogin={vi.fn()}
        onJoinCourse={vi.fn(async () => {})}
        onUpdateIdentity={vi.fn(async () => {})}
        onUnlinkCourse={vi.fn(async () => {})}
        onUnshareAttempt={vi.fn(async () => {})}
      />,
    );

    expect(
      screen.getByRole('link', { name: /add and verify an email on GitHub/i }),
    ).toHaveAttribute(
      'href',
      'https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account',
    );
    expect(
      screen.getByRole('link', { name: /Open GitHub Email Settings/i }),
    ).toHaveAttribute('href', 'https://github.com/settings/emails');
  });

  it('uses accessible ModalDialog flows for Edit Name/ID and Delete Cloud Sync Account instead of window.prompt/confirm', async () => {
    const onUpdateIdentity = vi.fn(async () => {});
    const onDeleteAccount = vi.fn(async () => {});
    const promptSpy = vi.spyOn(window, 'prompt').mockImplementation(() => null);
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => false);

    try {
      render(
        <MyCoursesView
          isSignedIn
          enrollments={[sampleEnrollment]}
          attempts={[]}
          onGitHubLogin={vi.fn()}
          onJoinCourse={vi.fn(async () => {})}
          onUpdateIdentity={onUpdateIdentity}
          onUnlinkCourse={vi.fn(async () => {})}
          onUnshareAttempt={vi.fn(async () => {})}
          onDeleteAccount={onDeleteAccount}
        />,
      );

      // Edit Name/ID opens ModalDialog
      fireEvent.click(screen.getByRole('button', { name: 'Edit Name/ID' }));
      expect(promptSpy).not.toHaveBeenCalled();
      const editDialog = screen.getByRole('dialog', { name: /Edit Roster Name \/ Student ID/i });
      expect(editDialog).toHaveAttribute('aria-modal', 'true');

      const nameInput = screen.getByLabelText(/Display name for this course/i);
      const idInput = screen.getByLabelText(/Student ID for gradebook/i);
      fireEvent.change(nameInput, { target: { value: 'Jane Q. Doe' } });
      fireEvent.change(idInput, { target: { value: '900999' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => {
        expect(onUpdateIdentity).toHaveBeenCalledWith('enr_1', {
          courseDisplayName: 'Jane Q. Doe',
          studentIdentifier: '900999',
        });
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Edit Roster Name/i })).not.toBeInTheDocument();
      });

      // Delete Cloud Sync Account opens ModalDialog
      fireEvent.click(screen.getByRole('button', { name: 'Delete Cloud Sync Account' }));
      expect(confirmSpy).not.toHaveBeenCalled();
      const deleteDialog = screen.getByRole('dialog', { name: /Delete Cloud Sync Account\?/i });
      expect(deleteDialog).toHaveAttribute('aria-modal', 'true');

      fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete Account' }));
      await waitFor(() => {
        expect(onDeleteAccount).toHaveBeenCalledTimes(1);
      });
    } finally {
      promptSpy.mockRestore();
      confirmSpy.mockRestore();
    }
  });
});

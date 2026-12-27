import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AssignQuizModal } from '@/components/courses/AssignQuizModal';
import { CoursesHubLayout } from '@/components/courses/CoursesHubLayout';
import { PrebuiltCourseDetailView } from '@/components/courses/PrebuiltCourseDetailView';
import { PrebuiltCoursesCatalog } from '@/components/courses/PrebuiltCoursesCatalog';
import { CourseDetailPanel } from '@/components/courses/learners/CourseDetailPanel';
import { MyCoursesTabContent } from '@/components/courses/learners/MyCoursesTabContent';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { refreshGitHubSessionEmails, type GitHubSession } from '@/lib/githubAuth';
import { listAdaptiveAttempts } from '@/lib/adaptiveStore';
import { queryAdaptivePoolIndex } from '@/lib/duckdb';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import { shuffleItems } from '@/lib/learnerBuilderEngine';
import {
  buildAdaptiveQuizForCourseNode,
  buildPrebuiltCourseCatalog,
  computeCourseProgress,
  type CourseAssessmentNode,
  type CourseProgressSummary,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import {
  joinPrebuiltCourse,
  leavePrebuiltCourse,
  listJoinedPrebuiltCourses,
} from '@/lib/prebuiltCourseStore';
import type { AdaptiveMode, ManifestData, PreBuiltQuizSummary } from '@/types/question';
import {
  createEducatorCourse,
  fetchCourseRoster,
  fetchCourseSharedAttempts,
  fetchEducatorCourses,
  fetchLearnerProfile,
  isLearnerApiConfigured,
  LearnerApiError,
  type EducatorCourseInvite,
  type EducatorCourseSummary,
  type EducatorRosterLearner,
  type EducatorSharedAttempt,
  type RemoteAssignment,
} from '@/lib/learnerApi';

export type EducatorCoursesSubTab = 'my-courses' | 'prebuilts';

export interface CoursesLearnersViewProps {
  githubToken: string | null;
  githubSession?: GitHubSession | null;
  onSessionChange?: (session: GitHubSession | null) => void;
  githubAuthBusy?: boolean;
  onOpenSignIn?: () => void;
  manifest?: ManifestData | null;
  prebuilts?: PreBuiltQuizSummary[];
  onStartAdaptivePreview?: (
    quiz: PreBuiltQuizSummary,
    options: { mode: AdaptiveMode; questionCount: number; autoStart: boolean },
  ) => void;
  onExit: () => void;
  onNotice?: (message: string) => void;
  onSubTabChange?: (subTab: EducatorCoursesSubTab) => void;
}

export function CoursesLearnersView({
  githubToken,
  githubSession = null,
  onSessionChange,
  githubAuthBusy = false,
  onOpenSignIn,
  manifest = null,
  prebuilts = [],
  onStartAdaptivePreview,
  onNotice,
  onSubTabChange,
}: CoursesLearnersViewProps): React.ReactElement {
  const [subTab, setSubTab] = useState<EducatorCoursesSubTab>('my-courses');
  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);

  const [selectedPrebuiltCourseId, setSelectedPrebuiltCourseId] = useState<string | null>(null);
  const [joinedPrebuiltCourseIds, setJoinedPrebuiltCourseIds] = useState<string[]>([]);
  const [adaptiveAttempts, setAdaptiveAttempts] = useState<AdaptiveAttemptRecord[]>([]);
  const [assignModalPayload, setAssignModalPayload] = useState<{
    title: string;
    description: string;
    questionIds: string[];
  } | null>(null);
  const [courses, setCourses] = useState<EducatorCourseSummary[]>([]);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [educatorDomain, setEducatorDomain] = useState<string | null>(null);
  const [roster, setRoster] = useState<EducatorRosterLearner[]>([]);
  const [invites, setInvites] = useState<EducatorCourseInvite[]>([]);
  const [assignments, setAssignments] = useState<RemoteAssignment[]>([]);
  const [sharedAttempts, setSharedAttempts] = useState<EducatorSharedAttempt[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [educatorUnverified, setEducatorUnverified] = useState(false);
  const [serverVerifiedEmails, setServerVerifiedEmails] = useState<string[] | null>(null);

  const loadCourses = useCallback(async () => {
    if (!githubToken || !isLearnerApiConfigured()) return;
    try {
      setError(null);
      const res = await fetchEducatorCourses(githubToken);
      setEducatorUnverified(false);
      setCourses(res.courses);
      setActiveCourseId((prev) =>
        prev && res.courses.some((c) => c.id === prev) ? prev : null,
      );
    } catch (err) {
      if (err instanceof LearnerApiError && err.status === 403) {
        setEducatorUnverified(true);
        setCourses([]);
        setActiveCourseId(null);
        setError(null);
        try {
          const profile = await fetchLearnerProfile(githubToken);
          setServerVerifiedEmails(profile.verifiedEmails ?? null);
        } catch {
          // fall back to SPA session emails
        }
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load courses.');
    }
  }, [githubToken]);

  const handleCheckEducatorVerification = useCallback(async (): Promise<{
    verified: boolean;
    message?: string;
  }> => {
    const activeToken = githubSession?.accessToken ?? githubToken;
    if (!activeToken) {
      return { verified: false, message: 'Sign in with GitHub first.' };
    }
    if (githubSession) {
      try {
        const refreshed = await refreshGitHubSessionEmails(githubSession);
        onSessionChange?.(refreshed);
        setServerVerifiedEmails(refreshed.verifiedEmails ?? null);
      } catch {
        // Continue to check the learner-api Worker profile directly.
      }
    }
    if (isLearnerApiConfigured()) {
      const profile = await fetchLearnerProfile(activeToken, { refresh: true });
      setServerVerifiedEmails(profile.verifiedEmails ?? null);
      if (profile.isVerifiedEducator) {
        setEducatorUnverified(false);
        await loadCourses();
        return { verified: true, message: 'Verified! Educator Courses unlocked.' };
      }
    }
    return {
      verified: false,
      message:
        'No verified NAACLS-accredited program or .edu email was found yet. Make sure the email is verified in GitHub Settings, then try again.',
    };
  }, [githubSession, githubToken, onSessionChange, loadCourses]);

  const detailReqSeqRef = useRef(0);

  const loadCourseDetail = useCallback(async () => {
    if (!githubToken || !activeCourseId || !isLearnerApiConfigured()) return;
    const seq = ++detailReqSeqRef.current;
    try {
      const [rosterRes, attRes] = await Promise.all([
        fetchCourseRoster(githubToken, activeCourseId),
        fetchCourseSharedAttempts(githubToken, activeCourseId),
      ]);
      if (seq !== detailReqSeqRef.current) return;
      setEducatorDomain(rosterRes.educatorDomain ?? null);
      setRoster(rosterRes.learners);
      setAssignments(rosterRes.assignments);
      setInvites(rosterRes.invites ?? []);
      setSharedAttempts(attRes.attempts);
    } catch (err) {
      if (seq !== detailReqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load course details.');
    }
  }, [githubToken, activeCourseId]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    void loadCourseDetail();
  }, [loadCourseDetail]);

  const loadLocalPrebuiltState = useCallback(async () => {
    try {
      const [joined, attempts] = await Promise.all([
        listJoinedPrebuiltCourses(),
        listAdaptiveAttempts(),
      ]);
      setJoinedPrebuiltCourseIds(joined.map((c) => c.courseId));
      setAdaptiveAttempts(attempts);
    } catch {
      // ignore IndexedDB errors in constrained contexts
    }
  }, []);

  useEffect(() => {
    void loadLocalPrebuiltState();
  }, [loadLocalPrebuiltState]);

  const courseCatalog = useMemo(
    () => (manifest ? buildPrebuiltCourseCatalog(manifest, prebuilts) : []),
    [manifest, prebuilts],
  );

  const joinedPrebuiltSet = useMemo(
    () => new Set(joinedPrebuiltCourseIds),
    [joinedPrebuiltCourseIds],
  );

  const progressByCourseId = useMemo(() => {
    const map: Record<string, CourseProgressSummary> = {};
    for (const course of courseCatalog) {
      map[course.id] = computeCourseProgress(course, adaptiveAttempts);
    }
    return map;
  }, [courseCatalog, adaptiveAttempts]);

  const joinedPrebuiltCourses = useMemo(
    () => courseCatalog.filter((c) => joinedPrebuiltSet.has(c.id)),
    [courseCatalog, joinedPrebuiltSet],
  );

  const selectedPrebuiltCourse = useMemo(
    () =>
      selectedPrebuiltCourseId
        ? (courseCatalog.find((c) => c.id === selectedPrebuiltCourseId) ?? null)
        : null,
    [courseCatalog, selectedPrebuiltCourseId],
  );

  const handleJoinPrebuilt = async (courseId: string) => {
    const updated = await joinPrebuiltCourse(courseId);
    setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
    onNotice?.('Pre-built course added to My Courses.');
  };

  const handleLeavePrebuilt = async (courseId: string) => {
    const updated = await leavePrebuiltCourse(courseId);
    setJoinedPrebuiltCourseIds(updated.map((c) => c.courseId));
    onNotice?.('Pre-built course removed from My Courses.');
  };

  const handleAdoptPrebuiltCourse = async (course: PrebuiltCourseDefinition) => {
    if (!githubToken || !isLearnerApiConfigured()) return;
    try {
      const res = await createEducatorCourse(githubToken, { title: course.title });
      await loadCourses();
      setActiveCourseId(res.course.id);
      setSelectedPrebuiltCourseId(null);
      setSubTab('my-courses');
      onNotice?.(
        `Adopted "${res.course.title}" as an educator course. Invite code: ${res.course.inviteCode}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adopt course.');
    }
  };

  const handleAssignPrebuiltNode = async (
    course: PrebuiltCourseDefinition,
    node: CourseAssessmentNode,
  ) => {
    if (!manifest) return;
    try {
      const res = await queryAdaptivePoolIndex(manifest, node.disciplineCodes, undefined, {
        guidelineCode: course.guidelineCode,
        scopeFilter: {
          topicCodes: node.topicCodes,
          ascpPathPrefix: node.ascpPathPrefix,
          ascpSubtopic: node.ascpSubtopic,
          leafTopic: node.leafTopic,
        },
      });
      const cap = Math.min(node.targetQuestionCount, res.items.length);
      const shuffled = shuffleItems(res.items);
      const questionIds = shuffled.slice(0, cap).map((i) => i.id);
      if (questionIds.length === 0) {
        onNotice?.('No eligible questions were found for this topic.');
        return;
      }
      setAssignModalPayload({
        title: `${course.shortLabel} — ${node.label}`,
        description: `Pre-built ${node.level} assessment aligned to ${course.shortLabel}.`,
        questionIds,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load topic questions to assign.');
    }
  };

  const emptyProgress = (courseId: string): CourseProgressSummary => ({
    courseId,
    byNodeId: {},
    attemptedCount: 0,
    totalCount: 0,
    pct: 0,
  });

  const canEducatorApi = Boolean(githubToken && isLearnerApiConfigured());

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeCourseId) ?? null,
    [courses, activeCourseId],
  );

  const detailView =
    selectedPrebuiltCourse && manifest ? (
      <PrebuiltCourseDetailView
        manifest={manifest}
        course={selectedPrebuiltCourse}
        isJoined={joinedPrebuiltSet.has(selectedPrebuiltCourse.id)}
        progress={
          progressByCourseId[selectedPrebuiltCourse.id] ??
          emptyProgress(selectedPrebuiltCourse.id)
        }
        mode="educator"
        canEducatorActions={canEducatorApi}
        onBack={() => setSelectedPrebuiltCourseId(null)}
        onJoinCourse={handleJoinPrebuilt}
        onLeaveCourse={handleLeavePrebuilt}
        onStartNodeAdaptive={(course, node, options) => {
          if (!manifest || !onStartAdaptivePreview) return;
          const quiz = buildAdaptiveQuizForCourseNode(manifest, prebuilts, course, node);
          onStartAdaptivePreview(quiz, {
            mode: options.mode,
            questionCount: options.questionCount,
            autoStart: true,
          });
        }}
        onAdoptCourse={handleAdoptPrebuiltCourse}
        onAssignNode={handleAssignPrebuiltNode}
      />
    ) : activeCourse ? (
      <CourseDetailPanel
        activeCourse={activeCourse}
        githubToken={githubToken}
        educatorDomain={educatorDomain}
        roster={roster}
        invites={invites}
        assignments={assignments}
        sharedAttempts={sharedAttempts}
        error={error}
        onBack={() => {
          setError(null);
          setActiveCourseId(null);
        }}
        onRefreshCourses={loadCourses}
        onRefreshCourseDetail={loadCourseDetail}
        onCourseDeleted={() => {
          setActiveCourseId(null);
          setEducatorDomain(null);
          setRoster([]);
          setInvites([]);
          setAssignments([]);
          setSharedAttempts([]);
        }}
        onError={setError}
        onNotice={onNotice}
      />
    ) : undefined;

  const myCoursesContent = (
    <MyCoursesTabContent
      joinedPrebuiltCourses={joinedPrebuiltCourses}
      progressByCourseId={progressByCourseId}
      onSelectPrebuiltCourse={setSelectedPrebuiltCourseId}
      onLeavePrebuiltCourse={handleLeavePrebuilt}
      canEducatorApi={canEducatorApi}
      githubToken={githubToken}
      githubSession={githubSession}
      courses={courses}
      educatorUnverified={educatorUnverified}
      serverVerifiedEmails={serverVerifiedEmails}
      error={error}
      onCheckEducatorVerification={handleCheckEducatorVerification}
      onSelectCourse={(courseId) => {
        setError(null);
        setActiveCourseId(courseId);
      }}
      onRefreshCourses={loadCourses}
      onError={setError}
      onNotice={onNotice}
    />
  );

  const prebuiltsContent = (
    <PrebuiltCoursesCatalog
      courses={courseCatalog}
      joinedCourseIds={joinedPrebuiltSet}
      progressByCourseId={progressByCourseId}
      onSelectCourse={(course) => setSelectedPrebuiltCourseId(course.id)}
    />
  );

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden px-4 pb-4 pt-1 sm:px-6">
      <CoursesHubLayout
        activeTab={subTab}
        onSelectTab={(next) => {
          setSubTab(next);
          setSelectedPrebuiltCourseId(null);
          setActiveCourseId(null);
        }}
        ariaLabel="Educator Courses View Switcher"
        variant="educator"
        detailView={detailView}
        myCoursesContent={myCoursesContent}
        prebuiltsContent={prebuiltsContent}
      />

      {!githubToken && (
        <div
          data-testid="educator-login-banner"
          className="mt-3 flex shrink-0 justify-center print:hidden"
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2 text-xs text-amber-900 shadow-xs dark:border-amber-900 dark:bg-amber-950/90 dark:text-amber-200">
            <span>
              Not signed in — sign in with a verified <code>.edu</code> or allowlisted email to create courses and view linked learners.
            </span>
            {onOpenSignIn && (
              <LocalOnlyGitHubButton
                onClick={onOpenSignIn}
                githubAuthBusy={githubAuthBusy}
              />
            )}
          </div>
        </div>
      )}

      {assignModalPayload && (
        <AssignQuizModal
          open={Boolean(assignModalPayload)}
          onClose={() => setAssignModalPayload(null)}
          githubToken={githubToken}
          githubSession={githubSession}
          onSessionChange={onSessionChange}
          manifest={manifest}
          quizTitle={assignModalPayload.title}
          quizDescription={assignModalPayload.description}
          questionIds={assignModalPayload.questionIds}
          onAssigned={(msg) => {
            setAssignModalPayload(null);
            onNotice?.(msg);
            void loadCourses();
          }}
        />
      )}
    </div>
  );
}

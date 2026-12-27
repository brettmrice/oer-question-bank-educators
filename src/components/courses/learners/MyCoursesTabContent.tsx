import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react';
import { EducatorVerificationNotice } from '@/components/courses/EducatorVerificationNotice';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { GitHubSession } from '@/lib/githubAuth';
import {
  createEducatorCourse,
  isLearnerApiConfigured,
  type EducatorCourseSummary,
} from '@/lib/learnerApi';
import type { CourseProgressSummary, PrebuiltCourseDefinition } from '@/lib/prebuiltCourses';

export interface MyCoursesTabContentProps {
  joinedPrebuiltCourses: PrebuiltCourseDefinition[];
  progressByCourseId: Record<string, CourseProgressSummary>;
  onSelectPrebuiltCourse: (courseId: string) => void;
  onLeavePrebuiltCourse: (courseId: string) => Promise<void>;
  canEducatorApi: boolean;
  githubToken: string | null;
  githubSession: GitHubSession | null;
  courses: EducatorCourseSummary[];
  educatorUnverified: boolean;
  serverVerifiedEmails: string[] | null;
  error: string | null;
  onCheckEducatorVerification: () => Promise<{ verified: boolean; message?: string }>;
  onSelectCourse: (courseId: string) => void;
  onRefreshCourses: () => Promise<void>;
  onError: (message: string | null) => void;
  onNotice?: (message: string) => void;
}

export function MyCoursesTabContent({
  joinedPrebuiltCourses,
  progressByCourseId,
  onSelectPrebuiltCourse,
  onLeavePrebuiltCourse,
  canEducatorApi,
  githubToken,
  githubSession,
  courses,
  educatorUnverified,
  serverVerifiedEmails,
  error,
  onCheckEducatorVerification,
  onSelectCourse,
  onRefreshCourses,
  onError,
  onNotice,
}: MyCoursesTabContentProps): React.ReactElement {
  const [newTitle, setNewTitle] = useState('');
  const [newTerm, setNewTerm] = useState('');

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubToken || !newTitle.trim()) return;
    try {
      const res = await createEducatorCourse(githubToken, {
        title: newTitle.trim(),
        term: newTerm.trim() || undefined,
      });
      setNewTitle('');
      setNewTerm('');
      await onRefreshCourses();
      onSelectCourse(res.course.id);
      onNotice?.(`Created course "${res.course.title}". Invite code: ${res.course.inviteCode}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to create course.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2.5 text-center">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          My Courses
        </h2>
        <hr className="border-[var(--border-color)]" />
      </div>

      {/* Joined Pre-Built Courses */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Pre-Built Courses ({joinedPrebuiltCourses.length})
          </h3>
        </div>

        {joinedPrebuiltCourses.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>
                Join a pre-built certification course to preview, practice, adopt, or assign topic-to-leaf assessments.
              </span>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {joinedPrebuiltCourses.map((course) => {
              const prog = progressByCourseId[course.id];
              const attempted = prog?.attemptedCount ?? 0;
              const total = prog?.totalCount ?? course.topicCount;
              const pct = prog?.pct ?? 0;
              return (
                <Card key={course.id} className="flex flex-col justify-between space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">
                      {course.title}
                    </h4>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Joined
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                        <span>
                          {attempted} / {total} topics attempted
                        </span>
                        <span className="font-mono font-semibold">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1 text-xs"
                        onClick={() => onSelectPrebuiltCourse(course.id)}
                      >
                        Open Course
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Leave ${course.title}`}
                        className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                        onClick={() => void onLeavePrebuiltCourse(course.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <hr className="border-[var(--border-color)]" />

      {/* Educator Courses */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          Educator Courses{canEducatorApi ? ` (${courses.length})` : ''}
        </h3>

        {!githubToken ? (
          <EducatorVerificationNotice githubSession={null} />
        ) : !isLearnerApiConfigured() ? (
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-5 text-center text-sm text-[var(--text-secondary)]">
            Learner API backend is not configured in this build. Set <code>VITE_LEARNER_API_URL</code> to enable live courses and assignments.
          </div>
        ) : educatorUnverified ? (
          <EducatorVerificationNotice
            githubSession={
              githubSession ?? {
                accessToken: githubToken,
                username: '',
                name: null,
                avatarUrl: null,
                authMethod: 'oauth',
                connectedAt: '',
                scopes: [],
                verifiedEmails: serverVerifiedEmails ?? [],
              }
            }
            verifiedEmails={serverVerifiedEmails ?? githubSession?.verifiedEmails}
            onCheckAgain={onCheckEducatorVerification}
            onNotice={onNotice}
          />
        ) : (
          <div className="space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {courses.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {courses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCourse(c.id)}
                    className="group flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-indigo-400 hover:shadow-sm cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--text-primary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                          {c.title}
                        </div>
                        {c.term && (
                          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                            {c.term}
                          </div>
                        )}
                      </div>
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                      <span>
                        {c.learnerCount} learners • {c.assignmentCount} assigned
                      </span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {c.inviteCode}
                      </Badge>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-4">
              <form onSubmit={handleCreateCourse} className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Create a Course
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
                  <Input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Course title (e.g., Hematology 401)"
                    required
                  />
                  <Input
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    placeholder="Term (e.g., Fall 2026)"
                  />
                  <Button type="submit" size="sm" className="h-9 gap-1 whitespace-nowrap">
                    <Plus className="h-3.5 w-3.5" /> Create Course
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

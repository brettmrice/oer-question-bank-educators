import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronRight, Layers } from 'lucide-react';
import { CoursesTabSwitcher } from '@/components/courses/CoursesTabSwitcher';
import { Card } from '@/components/ui/primitives';
import {
  PREBUILT_COURSE_CATEGORIES,
  type CourseProgressSummary,
  type PrebuiltCourseCategory,
  type PrebuiltCourseDefinition,
} from '@/lib/prebuiltCourses';
import { cn } from '@/lib/utils';

type CategoryFilter = 'All' | PrebuiltCourseCategory;

export interface PrebuiltCoursesCatalogProps {
  courses: ReadonlyArray<PrebuiltCourseDefinition>;
  joinedCourseIds: ReadonlySet<string>;
  progressByCourseId: Record<string, CourseProgressSummary>;
  onSelectCourse: (course: PrebuiltCourseDefinition) => void;
  defaultCategory?: CategoryFilter;
}

export function PrebuiltCoursesCatalog({
  courses,
  joinedCourseIds,
  progressByCourseId,
  onSelectCourse,
  defaultCategory = 'All',
}: PrebuiltCoursesCatalogProps): React.ReactElement {
  const [category, setCategory] = useState<CategoryFilter>(defaultCategory);

  const tabOptions = useMemo(() => {
    const presentCounts = new Map<PrebuiltCourseCategory, number>();
    for (const c of courses) {
      presentCounts.set(c.category, (presentCounts.get(c.category) ?? 0) + 1);
    }
    return [
      { id: 'All' as const, label: 'All' },
      ...PREBUILT_COURSE_CATEGORIES.filter((cat) => (presentCounts.get(cat) ?? 0) > 0).map(
        (cat) => ({ id: cat, label: cat }),
      ),
    ];
  }, [courses]);

  const groupedSections = useMemo(() => {
    const categoriesToShow: ReadonlyArray<PrebuiltCourseCategory> =
      category === 'All' ? PREBUILT_COURSE_CATEGORIES : [category];
    return categoriesToShow
      .map((cat) => ({
        category: cat,
        items: courses.filter((c) => c.category === cat),
      }))
      .filter((g) => g.items.length > 0);
  }, [courses, category]);

  if (courses.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
        No certification courses are available for the loaded question bank yet.
      </Card>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-3.5 sm:px-8">
        <div className="flex justify-center">
          <CoursesTabSwitcher
            options={tabOptions}
            value={category}
            onChange={setCategory}
            ariaLabel="Pre-Built Course Category"
            size="sm"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-5 sm:px-8">
        {groupedSections.map((group) => (
          <section key={group.category} className="space-y-3">
            {category === 'All' && (
              <div className="flex items-center gap-2 border-b border-[var(--border-color)] pb-1.5">
                <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  {group.category}
                </h3>
                <span className="text-xs text-[var(--text-secondary)]">
                  ({group.items.length})
                </span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {group.items.map((course) => {
                const isJoined = joinedCourseIds.has(course.id);
                const progress = progressByCourseId[course.id];
                const attemptedTopics = progress?.attemptedCount ?? 0;
                const totalTopics = progress?.totalCount ?? course.topicCount;
                const pct = progress?.pct ?? 0;

                return (
                  <button
                    key={course.id}
                    type="button"
                    onClick={() => onSelectCourse(course)}
                    className={cn(
                      'group flex flex-col justify-between rounded-2xl border bg-[var(--bg-surface)] p-5 text-left shadow-xs transition-all hover:border-indigo-400 hover:shadow-md cursor-pointer',
                      isJoined
                        ? 'border-emerald-300/80 dark:border-emerald-800/80'
                        : 'border-[var(--border-color)]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                        {course.title}
                      </h4>
                      {isJoined && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Joined
                        </span>
                      )}
                    </div>

                    <div className="mt-4 space-y-2.5 border-t border-[var(--border-color)]/70 pt-3">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <BookOpen className="h-3.5 w-3.5" />
                          {course.topicCount} topics • {course.poolQuestionCount.toLocaleString()} Qs
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 dark:text-indigo-400">
                          {isJoined ? 'Open' : 'View'}
                          <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>

                      {isJoined && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                            <span>
                              {attemptedTopics} / {totalTopics} topics attempted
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
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

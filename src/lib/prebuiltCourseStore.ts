import { db } from '@/lib/db';

export interface JoinedPrebuiltCourseRecord {
  courseId: string;
  joinedAt: string;
}

const APP_STATE_KEY = 'joinedPrebuiltCourses';

function normalizeRecords(raw: unknown): JoinedPrebuiltCourseRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: JoinedPrebuiltCourseRecord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const courseId = String((entry as { courseId?: unknown }).courseId ?? '').trim();
    if (!courseId || seen.has(courseId)) continue;
    seen.add(courseId);
    const joinedAtRaw = (entry as { joinedAt?: unknown }).joinedAt;
    const joinedAt =
      typeof joinedAtRaw === 'string' && joinedAtRaw.trim().length > 0
        ? joinedAtRaw
        : new Date().toISOString();
    result.push({ courseId, joinedAt });
  }
  return result;
}

export async function listJoinedPrebuiltCourses(): Promise<JoinedPrebuiltCourseRecord[]> {
  const row = await db.appState.get(APP_STATE_KEY);
  return normalizeRecords(row?.value);
}

export async function joinPrebuiltCourse(
  courseId: string,
): Promise<JoinedPrebuiltCourseRecord[]> {
  const normalizedId = courseId.trim();
  if (!normalizedId) return listJoinedPrebuiltCourses();
  const current = await listJoinedPrebuiltCourses();
  if (current.some((c) => c.courseId === normalizedId)) {
    return current;
  }
  const next: JoinedPrebuiltCourseRecord[] = [
    ...current,
    { courseId: normalizedId, joinedAt: new Date().toISOString() },
  ];
  await db.appState.put({ key: APP_STATE_KEY, value: next });
  return next;
}

export async function leavePrebuiltCourse(
  courseId: string,
): Promise<JoinedPrebuiltCourseRecord[]> {
  const normalizedId = courseId.trim();
  const current = await listJoinedPrebuiltCourses();
  const next = current.filter((c) => c.courseId !== normalizedId);
  await db.appState.put({ key: APP_STATE_KEY, value: next });
  return next;
}

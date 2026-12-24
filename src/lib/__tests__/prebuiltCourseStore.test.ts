import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { setActiveWorkspaceScope } from '@/lib/db';
import {
  joinPrebuiltCourse,
  leavePrebuiltCourse,
  listJoinedPrebuiltCourses,
} from '@/lib/prebuiltCourseStore';

describe('prebuiltCourseStore', () => {
  beforeEach(async () => {
    setActiveWorkspaceScope('local');
    const existing = await listJoinedPrebuiltCourses();
    for (const entry of existing) {
      await leavePrebuiltCourse(entry.courseId);
    }
  });

  it('joins, deduplicates, and leaves pre-built courses in the active workspace', async () => {
    expect(await listJoinedPrebuiltCourses()).toEqual([]);

    const afterJoin = await joinPrebuiltCourse('ascp_mls_adaptive_cat');
    expect(afterJoin.map((c) => c.courseId)).toEqual(['ascp_mls_adaptive_cat']);

    const afterDup = await joinPrebuiltCourse('ascp_mls_adaptive_cat');
    expect(afterDup).toHaveLength(1);

    await joinPrebuiltCourse('ascp_qls_adaptive_cat');
    expect((await listJoinedPrebuiltCourses()).map((c) => c.courseId)).toEqual([
      'ascp_mls_adaptive_cat',
      'ascp_qls_adaptive_cat',
    ]);

    const afterLeave = await leavePrebuiltCourse('ascp_mls_adaptive_cat');
    expect(afterLeave.map((c) => c.courseId)).toEqual(['ascp_qls_adaptive_cat']);
  });
});

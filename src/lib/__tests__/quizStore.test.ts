import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { clonePrebuiltToWorkspace, encodePrebuiltHashUrl, parsePrebuiltLocationHash } from '@/lib/prebuiltShare';
import {
  addQuestionsToQuiz,
  addQuizGroup,
  addQuizSection,
  buildMarkQueryConstraint,
  bulkGroupQuizQuestions,
  createQuiz,
  deleteQuiz,
  deleteQuizGroup,
  deleteQuizSection,
  duplicateQuiz,
  DuplicateQuizNameError,
  exportSingleQuizJson,
  exportWorkspaceBackupJson,
  getActiveQuizId,
  getBackupStatus,
  hasDuplicateQuizName,
  importWorkspaceBackupJson,
  isQuestionMarked,
  listQuizzes,
  makeUniqueQuizName,
  moveQuizQuestion,
  normalizeQuizName,
  NOTE_MAX_LENGTH,
  renameQuiz,
  reorderQuizQuestion,
  setQuestionPoints,
  swapQuizQuestion,
  toggleSavedQuestion,
  updateQuestionMark,
  updateQuizGroup,
  updateQuizSection,
} from '@/lib/quizStore';

describe('quizStore', () => {
  beforeEach(async () => {
    await db.quizzes.clear();
    await db.savedQuestions.clear();
    await db.appState.clear();
  });

  it('supports multi-quiz CRUD, deduplication, reordering, swapping, and point customization', async () => {
    const qz1 = await createQuiz('Fall Hematology Midterm');
    const qz2 = await createQuiz('BB_01 Donor Review');

    expect(await getActiveQuizId()).toBe(qz2.id);
    expect((await listQuizzes()).map((q) => q.id)).toContain(qz1.id);

    // Add deduplicates identical IDs
    const addRes = await addQuestionsToQuiz(qz2.id, ['q_1', 'q_2', 'q_1', 'q_3']);
    expect(addRes.addedCount).toBe(3);
    expect(addRes.quiz?.questionIds).toEqual(['q_1', 'q_2', 'q_3']);

    // Reorder q_3 to index 0
    const reordered = await reorderQuizQuestion(qz2.id, 2, 0);
    expect(reordered?.questionIds).toEqual(['q_3', 'q_1', 'q_2']);

    // Set points and swap q_1 -> q_99 (preserves customPoints)
    await setQuestionPoints(qz2.id, 'q_1', 2.5);
    const swapped = await swapQuizQuestion(qz2.id, 'q_1', 'q_99');
    expect(swapped?.questionIds).toEqual(['q_3', 'q_99', 'q_2']);
    expect(swapped?.customPoints['q_99']).toBe(2.5);
    expect(swapped?.customPoints['q_1']).toBeUndefined();

    // Rename, duplicate, and delete
    const renamed = await renameQuiz(qz1.id, 'Heme Final');
    expect(renamed?.name).toBe('Heme Final');

    const copy = await duplicateQuiz(qz2.id, 'BB_01 Copy');
    expect(copy?.questionIds).toEqual(['q_3', 'q_99', 'q_2']);

    await deleteQuiz(copy!.id);
    expect((await listQuizzes()).length).toBe(2);
  });

  it('tracks unsynced changes and supports JSON backup/restore + Pre-Built clone attribution', async () => {
    await createQuiz('Quiz Alpha', 'Desc', { questionIds: ['q_a', 'q_b'] });
    await toggleSavedQuestion('q_a');

    const statusBefore = await getBackupStatus();
    expect(statusBefore.syncMode).toBe('local_only');
    expect(statusBefore.unsyncedQuizCount).toBe(1);
    expect(statusBefore.unsyncedBookmarkCount).toBe(1);

    const backupJson = await exportWorkspaceBackupJson();
    const statusAfter = await getBackupStatus();
    expect(statusAfter.unsyncedQuizCount).toBe(0);
    expect(statusAfter.unsyncedBookmarkCount).toBe(0);

    await db.quizzes.clear();
    await db.savedQuestions.clear();

    const imported = await importWorkspaceBackupJson(backupJson, 'replace');
    expect(imported.importedQuizzes).toBe(1);
    expect(imported.importedBookmarks).toBe(1);

    const remixed = await clonePrebuiltToWorkspace(
      {
        title: 'Exit Exam 1',
        description: 'Comprehensive MLS exam',
        author: 'Augusta University',
        tags: ['A1_EE-A1'],
        questionIds: ['q_x', 'q_y'],
        license: 'CC0-1.0',
      },
      'prebuilt_a1_ee-a1',
      'https://example.org/#prebuilt=catalog:prebuilt_a1_ee-a1',
    );

    expect(remixed.name).toBe('Exit Exam 1 (Remix)');
    expect(remixed.sourcePrebuiltId).toBe('prebuilt_a1_ee-a1');
    expect(remixed.remixedFrom?.title).toBe('Exit Exam 1');
    expect(remixed.remixedFrom?.author).toBe('Augusta University');
    expect(remixed.questionIds).toEqual(['q_x', 'q_y']);
  });

  it('manages question marks, note length limits, auto-cleanup, and filter constraints', async () => {
    const longNote = 'x'.repeat(NOTE_MAX_LENGTH + 25);
    const saved = await updateQuestionMark('q_1', {
      rating: 'good',
      personalNote: longNote,
    });
    expect(saved).not.toBeNull();
    expect(saved?.personalNote.length).toBe(NOTE_MAX_LENGTH);
    expect(isQuestionMarked(saved)).toBe(true);

    const badRec = await updateQuestionMark('q_2', { rating: 'bad' });
    expect(badRec?.rating).toBe('bad');

    const map = new Map<string, NonNullable<typeof saved>>();
    if (saved) map.set('q_1', saved);
    if (badRec) map.set('q_2', badRec);

    expect(buildMarkQueryConstraint([], map)).toBeUndefined();
    expect(buildMarkQueryConstraint(['good'], map)).toEqual({
      includeIds: ['q_1'],
      includeUnmarked: false,
      allMarkedIds: undefined,
    });
    expect(buildMarkQueryConstraint(['unmarked'], map)).toEqual({
      includeIds: [],
      includeUnmarked: true,
      allMarkedIds: ['q_1', 'q_2'],
    });

    // Clearing all marks removes the record from IndexedDB
    const cleared = await updateQuestionMark('q_1', { rating: null, personalNote: '' });
    expect(cleared).toBeNull();
    expect(await db.savedQuestions.get('q_1')).toBeUndefined();
  });

  it('normalizes quiz names, rejects duplicates on create/rename, and auto-numbers duplicate/remix/merge', async () => {
    expect(normalizeQuizName('  Heme   Midterm  1 ')).toBe('heme midterm 1');
    expect(
      hasDuplicateQuizName(
        [{ id: '1', name: 'Heme Midterm 1' }],
        '  heme   midterm 1  ',
      ),
    ).toBe(true);
    expect(
      hasDuplicateQuizName(
        [{ id: '1', name: 'Heme Midterm 1' }],
        '  heme   midterm 1  ',
        '1',
      ),
    ).toBe(false);
    expect(makeUniqueQuizName('Quiz A', ['quiz a', 'Quiz A (2)'])).toBe('Quiz A (3)');
    expect(
      makeUniqueQuizName('Quiz A', ['Quiz A (Copy)', 'quiz a  (copy 2)'], {
        suffixLabel: 'Copy',
      }),
    ).toBe('Quiz A (Copy 3)');

    const q1 = await createQuiz('Fall Midterm');
    const q2 = await createQuiz('Spring Final');

    // Duplicate create rejected (exact, case-insensitive, extra spaces)
    await expect(createQuiz('Fall Midterm')).rejects.toBeInstanceOf(DuplicateQuizNameError);
    await expect(createQuiz('  fall   midterm ')).rejects.toBeInstanceOf(
      DuplicateQuizNameError,
    );

    // Rename colliding with another quiz rejected; recasing own name allowed
    await expect(renameQuiz(q2.id, '  FALL   MIDTERM  ')).rejects.toBeInstanceOf(
      DuplicateQuizNameError,
    );
    const recased = await renameQuiz(q1.id, 'fall  midterm');
    expect(recased?.name).toBe('fall  midterm');

    // Duplicate auto-numbers (Copy), (Copy 2), (Copy 3) and rejects explicit duplicate name
    const copy1 = await duplicateQuiz(q1.id);
    const copy2 = await duplicateQuiz(q1.id);
    const copy3 = await duplicateQuiz(q1.id);
    expect(copy1?.name).toBe('fall  midterm (Copy)');
    expect(copy2?.name).toBe('fall  midterm (Copy 2)');
    expect(copy3?.name).toBe('fall  midterm (Copy 3)');
    await expect(duplicateQuiz(q1.id, 'spring final')).rejects.toBeInstanceOf(
      DuplicateQuizNameError,
    );

    // Pre-Built clone auto-numbers (Remix), (Remix 2)
    const remixPayload = {
      title: 'Exit Exam 1',
      description: 'Desc',
      author: 'Author',
      tags: [],
      questionIds: ['q_1'],
      license: 'CC0-1.0' as const,
    };
    const remix1 = await clonePrebuiltToWorkspace(remixPayload, 'pb_1');
    const remix2 = await clonePrebuiltToWorkspace(remixPayload, 'pb_1');
    expect(remix1.name).toBe('Exit Exam 1 (Remix)');
    expect(remix2.name).toBe('Exit Exam 1 (Remix 2)');

    // Backup merge auto-suffixes different-ID conflicting names and preserves same-ID updates
    const mergePayload = JSON.stringify({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      license: 'CC0-1.0',
      activeQuizId: null,
      quizzes: [
        {
          id: q2.id,
          name: 'Spring Final',
          description: 'Updated via same ID',
          createdAt: q2.createdAt,
          updatedAt: new Date().toISOString(),
          questionIds: ['q_updated'],
          customPoints: {},
        },
        {
          id: 'different-id-1',
          name: '  SPRING   FINAL ',
          description: 'Collides by name with q2',
          createdAt: q2.createdAt,
          updatedAt: new Date().toISOString(),
          questionIds: ['q_other'],
          customPoints: {},
        },
      ],
      savedQuestions: [],
    });

    await importWorkspaceBackupJson(mergePayload, 'merge');
    const all = await listQuizzes();
    const updatedQ2 = all.find((q) => q.id === q2.id);
    const importedOther = all.find((q) => q.id === 'different-id-1');
    expect(updatedQ2?.name).toBe('Spring Final');
    expect(updatedQ2?.description).toBe('Updated via same ID');
    expect(importedOther?.name).toBe('SPRING   FINAL (2)');
  });

  it('persists sections and groups, keeps questionIds synced, and round-trips backups and share links', async () => {
    const qz = await createQuiz('Structured Exam', 'With pools', {
      questionIds: ['q1', 'q2', 'q3'],
    });
    const secRes = await addQuizSection(qz.id, {
      title: 'Hematology',
      description: 'Answer all items',
      shuffle: true,
    });
    expect(secRes.sectionId).toBeTruthy();

    const grpRes = await addQuizGroup(qz.id, {
      sectionId: secRes.sectionId,
      title: 'Anemia Pool',
      pickCount: 1,
      points: 2,
      questionIds: ['q1', 'q2'],
    });
    expect(grpRes.groupId).toBeTruthy();

    // Targeted add from bank directly into group
    const addedToGroup = await addQuestionsToQuiz(qz.id, ['q4'], {
      groupId: grpRes.groupId!,
    });
    expect(addedToGroup.addedCount).toBe(1);
    expect(addedToGroup.quiz?.questionIds).toEqual(['q3', 'q1', 'q2', 'q4']);

    // Update section and group metadata
    await updateQuizSection(qz.id, secRes.sectionId!, { title: 'Heme Part 1' });
    await updateQuizGroup(qz.id, grpRes.groupId!, { pickCount: 2, points: 3 });

    // Swap inside group preserves location
    const afterSwap = await swapQuizQuestion(qz.id, 'q2', 'q2_v2');
    expect(afterSwap?.questionIds).toEqual(['q3', 'q1', 'q2_v2', 'q4']);

    // Move q3 into section
    await moveQuizQuestion(qz.id, 'q3', { sectionId: secRes.sectionId! });
    // Bulk group check & duplicate
    const copy = await duplicateQuiz(qz.id, 'Structured Exam Copy');
    expect(copy?.structure?.items).toHaveLength(1);

    // Backup export + import preserves structure
    const backup = await exportWorkspaceBackupJson();
    await db.quizzes.clear();
    await importWorkspaceBackupJson(backup, 'replace');
    const restored = (await listQuizzes()).find((q) => q.name === 'Structured Exam');
    expect(restored?.structure?.items[0].type).toBe('section');

    // Share hash URL round-trip preserves structure
    const hashUrl = encodePrebuiltHashUrl(
      {
        title: restored!.name,
        description: restored!.description,
        tags: ['heme'],
        questionIds: restored!.questionIds,
        structure: restored!.structure,
        license: 'CC0-1.0',
      },
      'practice',
      'https://example.org/',
    );
    const parsed = parsePrebuiltLocationHash(hashUrl);
    expect(parsed?.payload?.structure?.items[0].type).toBe('section');

    // Non-destructive ungroup & section delete preserve questions
    await deleteQuizGroup(restored!.id, grpRes.groupId!, 'keep_items');
    const afterUngroup = await deleteQuizSection(restored!.id, secRes.sectionId!, 'keep_items');
    expect(afterUngroup?.structure).toBeUndefined();
    expect(afterUngroup?.questionIds).toEqual(['q1', 'q2_v2', 'q4', 'q3']);

    // Bulk group
    const bulkRes = await bulkGroupQuizQuestions(afterUngroup!.id, ['q1', 'q4'], {
      title: 'Bulk Pool',
    });
    expect(bulkRes.quiz?.structure?.items.some((i) => i.type === 'group')).toBe(true);
  });

  it('exports a single quiz JSON snapshot without mutating lastBackupAt and imports cleanly', async () => {
    const q1 = await createQuiz('Single Export Quiz', 'Quiz desc', {
      questionIds: ['q1', 'q2'],
      customPoints: { q1: 2 },
    });
    await createQuiz('Other Quiz', 'Should not be included', {
      questionIds: ['q3'],
    });

    const beforeStatus = await getBackupStatus();
    expect(beforeStatus.lastBackupAt).toBeNull();
    expect(beforeStatus.unsyncedQuizCount).toBe(2);

    const json = exportSingleQuizJson(q1);
    const parsed = JSON.parse(json) as {
      schemaVersion: number;
      license: string;
      activeQuizId: string | null;
      quizzes: Array<{ id: string; name: string; questionIds: string[]; customPoints: Record<string, number> }>;
      savedQuestions: unknown[];
    };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.license).toBe('CC0-1.0');
    expect(parsed.activeQuizId).toBe(q1.id);
    expect(parsed.quizzes).toHaveLength(1);
    expect(parsed.quizzes[0].id).toBe(q1.id);
    expect(parsed.quizzes[0].customPoints).toEqual({ q1: 2 });
    expect(parsed.savedQuestions).toEqual([]);

    // Does not mark workspace as backed up
    const afterExportStatus = await getBackupStatus();
    expect(afterExportStatus.lastBackupAt).toBeNull();
    expect(afterExportStatus.unsyncedQuizCount).toBe(2);

    await db.quizzes.clear();
    const res = await importWorkspaceBackupJson(json, 'replace');
    expect(res.importedQuizzes).toBe(1);
    expect(res.importedBookmarks).toBe(0);
    const restored = await listQuizzes();
    expect(restored).toHaveLength(1);
    expect(restored[0].name).toBe('Single Export Quiz');
    expect(restored[0].customPoints).toEqual({ q1: 2 });
  });

  it('moves an already-added question to top or bottom of a structured quiz via target.index', async () => {
    const qz = await createQuiz('Move Target Quiz', '', {
      questionIds: ['q1', 'q2'],
    });
    const grp = await addQuizGroup(qz.id, {
      title: 'Pool A',
      pickCount: 1,
      questionIds: ['q1', 'q2'],
    });
    expect(grp.groupId).toBeTruthy();

    const movedTop = await addQuestionsToQuiz(qz.id, ['q2'], { index: 0 });
    expect(movedTop.quiz?.structure?.items[0]).toEqual({ type: 'question', questionId: 'q2' });
    expect(movedTop.quiz?.questionIds).toEqual(['q2', 'q1']);

    const movedBottom = await addQuestionsToQuiz(qz.id, ['q2'], {
      index: Number.MAX_SAFE_INTEGER,
    });
    const items = movedBottom.quiz?.structure?.items ?? [];
    expect(items[items.length - 1]).toEqual({ type: 'question', questionId: 'q2' });
    expect(movedBottom.quiz?.questionIds).toEqual(['q1', 'q2']);
  });

  it('sanitizes customPoints and remixedQuestions during workspace backup import', async () => {
    const backup = JSON.stringify({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      license: 'CC0-1.0',
      quizzes: [
        {
          id: 'qz_sanitized',
          name: 'Sanitized Backup Quiz',
          description: '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          questionIds: ['q_1', 'q_2'],
          customPoints: { q_1: -10, q_2: 4, q_3: 99999 },
        },
      ],
      savedQuestions: [],
      remixedQuestions: [
        {
          id: 'rmx_test_1',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          question: {
            id: 'rmx_test_1',
            displayId: 'RMX-1',
            disciplineCode: 'CH',
            disciplineName: 'Chemistry',
            topicCode: 'CH_01',
            topicName: 'Carbohydrates',
            bloomLevel: 'AP',
            ascpPath: 'CH',
            objective: 'Obj',
            questionText: 'Stem?',
            hint: '',
            difficulty: 99,
            options: [{ label: 'A', text: 'Opt A', weight: 150, feedback: 'FB' }],
          },
        },
      ],
    });

    await importWorkspaceBackupJson(backup, 'replace');
    const qz = (await listQuizzes()).find((q) => q.id === 'qz_sanitized');
    expect(qz?.customPoints).toEqual({ q_2: 4 });
    const rmx = await db.remixedQuestions.get('rmx_test_1');
    expect(rmx?.question.difficulty).toBe(10);
    expect(rmx?.question.options[0].weight).toBe(100);
  });
});

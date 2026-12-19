import { describe, expect, it } from 'vitest';
import {
  addQuestionsToStructure,
  buildFullPoolDelivery,
  bulkGroupQuestionsInStructure,
  bulkMoveQuestionsToSectionInStructure,
  computeQuizNumbering,
  doesQuestionMatchPoolQuery,
  findMatchingPoolGroupIds,
  flattenStructureQuestionIds,
  formatQuizQuestionCount,
  getQuestionEffectivePoints,
  indexToLetters,
  insertGroupInStructure,
  insertSectionInStructure,
  moveGroupInStructure,
  moveQuestionInStructure,
  moveSectionInStructure,
  normalizeQuizStructure,
  pruneStructureIfFlat,
  removeGroupFromStructure,
  removeQuestionFromStructure,
  removeSectionFromStructure,
  reorderContainerItemInStructure,
  sampleQuizForDelivery,
  swapQuestionInStructure,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

function makeQuestion(id: string): QuestionRecord {
  return {
    id,
    displayId: id.toUpperCase(),
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE01',
    topicName: 'Anemias',
    taxonomicCode: 'HE-01',
    ascpSubtopic: 'Microcytic',
    leafTopic: 'Iron Deficiency',
    ascpPath: 'Hematology > Anemias > Iron Deficiency',
    subsetTags: [],
    bloomLevel: 'AP',
    difficulty: 5,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: `Stem for ${id}`,
    options: [
      { label: 'A', text: 'Opt A', weight: 100, feedback: 'Correct' },
      { label: 'B', text: 'Opt B', weight: 0, feedback: 'Wrong' },
    ],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  };
}

describe('quizStructure', () => {
  it('converts pool indices to letter suffixes', () => {
    expect(indexToLetters(0)).toBe('a');
    expect(indexToLetters(1)).toBe('b');
    expect(indexToLetters(25)).toBe('z');
    expect(indexToLetters(26)).toBe('aa');
  });

  it('normalizes flat lists, deduplicates question IDs, and preserves empty containers', () => {
    const raw: QuizStructure = {
      items: [
        { type: 'question', questionId: 'q1' },
        {
          type: 'section',
          id: 'sec1',
          title: 'Part A',
          shuffle: true,
          items: [
            { type: 'question', questionId: 'q1' }, // duplicate skipped
            {
              type: 'group',
              id: 'grp1',
              title: 'Pool A',
              pickCount: 0, // clamped to 1
              points: 2,
              questionIds: ['q2', 'q3', 'q2'],
            },
            {
              type: 'group',
              id: 'grp_empty',
              pickCount: 1,
              questionIds: [],
            },
          ],
        },
        {
          type: 'section',
          id: 'sec_empty',
          title: 'Empty Section',
          items: [],
        },
      ],
    };

    const normalized = normalizeQuizStructure(['q1', 'q2', 'q3', 'q4'], raw);
    expect(flattenStructureQuestionIds(normalized)).toEqual(['q1', 'q2', 'q3', 'q4']);
    expect(normalized.items).toHaveLength(4); // q1, sec1, sec_empty, q4
    const sec1 = normalized.items[1];
    expect(sec1.type).toBe('section');
    if (sec1.type === 'section') {
      expect(sec1.items).toHaveLength(2);
      const grp1 = sec1.items[0];
      expect(grp1.type).toBe('group');
      if (grp1.type === 'group') {
        expect(grp1.pickCount).toBe(1);
        expect(grp1.points).toBe(2);
        expect(grp1.questionIds).toEqual(['q2', 'q3']);
      }
    }
    expect(pruneStructureIfFlat(normalizeQuizStructure(['q1', 'q2']))).toBeUndefined();
  });

  it('computes continuous numbering across sections and pick-1 / pick-N groups', () => {
    const structure: QuizStructure = {
      items: [
        { type: 'question', questionId: 'q1' },
        {
          type: 'section',
          id: 'sec1',
          title: 'Hematology',
          items: [
            { type: 'question', questionId: 'q2' },
            {
              type: 'group',
              id: 'grp1',
              pickCount: 1,
              points: 2,
              questionIds: ['q3', 'q4', 'q5'],
            },
          ],
        },
        {
          type: 'section',
          id: 'sec2',
          title: 'Chemistry',
          items: [
            {
              type: 'group',
              id: 'grp2',
              pickCount: 2,
              questionIds: ['q6', 'q7', 'q8'],
            },
            { type: 'question', questionId: 'q9' },
          ],
        },
      ],
    };

    const num = computeQuizNumbering(structure);
    expect(num.deliveredCount).toBe(6); // 1 + 1 + 1 + 2 + 1
    expect(num.poolCount).toBe(9);
    expect(num.byQuestionId['q1'].label).toBe('1');
    expect(num.byQuestionId['q2'].label).toBe('2');
    expect(num.byGroupId['grp1'].slotLabel).toBe('3');
    expect(num.byQuestionId['q3'].label).toBe('3a');
    expect(num.byQuestionId['q4'].label).toBe('3b');
    expect(num.byQuestionId['q5'].label).toBe('3c');
    expect(num.byGroupId['grp2'].slotLabel).toBe('4–5');
    expect(num.byQuestionId['q6'].label).toBe('4–5a');
    expect(num.byQuestionId['q7'].label).toBe('4–5b');
    expect(num.byQuestionId['q9'].label).toBe('6');

    expect(
      formatQuizQuestionCount({
        questionIds: flattenStructureQuestionIds(structure),
        structure,
      }),
    ).toBe('6 Qs (9 pool)');
    expect(getQuestionEffectivePoints('q3', { q3: 5 }, structure)).toBe(2);
    expect(getQuestionEffectivePoints('q1', { q1: 3 }, structure)).toBe(3);
  });

  it('supports section/group CRUD, non-destructive unwrap vs destructive delete, and bulk actions', () => {
    let s = normalizeQuizStructure(['q1', 'q2', 'q3', 'q4']);
    const secRes = insertSectionInStructure(s, { title: 'Section A' });
    s = secRes.structure;
    const grpRes = bulkGroupQuestionsInStructure(s, ['q2', 'q3'], {
      title: 'Pool',
      pickCount: 1,
      points: 2,
    });
    s = grpRes.structure;
    expect(flattenStructureQuestionIds(s)).toEqual(['q1', 'q2', 'q3', 'q4']);

    s = bulkMoveQuestionsToSectionInStructure(s, ['q1'], secRes.sectionId);
    s = moveGroupInStructure(s, grpRes.groupId, secRes.sectionId);
    expect(computeQuizNumbering(s).bySectionId[secRes.sectionId]).toEqual({
      deliveredCount: 2,
      poolCount: 3,
    });

    // Non-destructive group delete unwraps q2, q3 inside Section A (q4 remains before Section A)
    const keptGroup = removeGroupFromStructure(s, grpRes.groupId, 'keep_items');
    expect(flattenStructureQuestionIds(keptGroup)).toEqual(['q4', 'q1', 'q2', 'q3']);
    expect(computeQuizNumbering(keptGroup).hasGroups).toBe(false);

    // Destructive section delete drops contained items
    const deletedSec = removeSectionFromStructure(s, secRes.sectionId, 'delete_items');
    expect(flattenStructureQuestionIds(deletedSec)).toEqual(['q4']);

    // Non-destructive section delete keeps items at root
    const keptSec = removeSectionFromStructure(s, secRes.sectionId, 'keep_items');
    expect(flattenStructureQuestionIds(keptSec)).toEqual(['q4', 'q1', 'q2', 'q3']);
  });

  it('supports targeted adds, moves, swaps, and container reordering', () => {
    let s = normalizeQuizStructure(['q1']);
    const sec = insertSectionInStructure(s, { title: 'Part 1' });
    s = sec.structure;
    const grp = insertGroupInStructure(s, { sectionId: sec.sectionId, pickCount: 1 });
    s = grp.structure;

    s = addQuestionsToStructure(s, ['q2', 'q3'], { groupId: grp.groupId });
    s = addQuestionsToStructure(s, ['q4'], { sectionId: sec.sectionId });
    expect(flattenStructureQuestionIds(s)).toEqual(['q1', 'q2', 'q3', 'q4']);

    s = swapQuestionInStructure(s, 'q2', 'q2_alt');
    expect(flattenStructureQuestionIds(s)).toEqual(['q1', 'q2_alt', 'q3', 'q4']);

    s = reorderContainerItemInStructure(s, { type: 'group', groupId: grp.groupId }, 0, 1);
    expect(flattenStructureQuestionIds(s)).toEqual(['q1', 'q3', 'q2_alt', 'q4']);

    s = moveQuestionInStructure(s, 'q4', { sectionId: null, index: 0 });
    expect(flattenStructureQuestionIds(s)).toEqual(['q4', 'q1', 'q3', 'q2_alt']);

    s = moveSectionInStructure(s, sec.sectionId, 0);
    expect(s.items[0].type).toBe('section');

    s = removeQuestionFromStructure(s, 'q3');
    expect(flattenStructureQuestionIds(s)).toEqual(['q2_alt', 'q4', 'q1']);
  });

  it('samples groups, honors section shuffle, and builds full pool delivery', () => {
    const structure: QuizStructure = {
      items: [
        { type: 'question', questionId: 'q1' },
        {
          type: 'section',
          id: 'sec1',
          title: 'Shuffled Section',
          description: 'Read carefully',
          shuffle: true,
          items: [
            {
              type: 'group',
              id: 'grp1',
              title: 'Anemia Pool',
              pickCount: 1,
              points: 3,
              questionIds: ['q2', 'q3', 'q4'],
            },
            { type: 'question', questionId: 'q5' },
          ],
        },
      ],
    };
    const qMap = new Map(
      ['q1', 'q2', 'q3', 'q4', 'q5'].map((id) => [id, makeQuestion(id)]),
    );

    // Deterministic RNG picking first/low elements
    const sample1 = sampleQuizForDelivery(structure, qMap, { q1: 2 }, () => 0.0);
    expect(sample1.totalDelivered).toBe(3);
    expect(sample1.totalPool).toBe(5);
    expect(sample1.sections).toHaveLength(2);
    expect(sample1.sections[0].items[0].points).toBe(2);
    const drawnFromPool = sample1.questions.find((i) => i.poolMeta?.groupId === 'grp1');
    expect(drawnFromPool).toBeDefined();
    expect(drawnFromPool?.points).toBe(3);
    expect(drawnFromPool?.poolMeta?.poolSize).toBe(3);

    const full = buildFullPoolDelivery(structure, qMap, { q1: 2 });
    expect(full.questions).toHaveLength(5);
    expect(full.sections[1].entries).toHaveLength(2);
    expect(full.questions[1].displayLabel).toBe('2a');
    expect(full.questions[2].displayLabel).toBe('2b');
    expect(full.questions[3].displayLabel).toBe('2c');
    expect(full.questions[4].displayLabel).toBe('3');
  });

  it('matches questions against dynamic pool queries and excludes remixes', () => {
    const q = {
      id: 'q_bb_1',
      disciplineCode: 'BB',
      topicCode: 'BB_01',
      guidelines: ['MLS', 'MLT'],
    };

    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'BB' })).toBe(true);
    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'HE' })).toBe(false);
    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'BB', topicCodes: ['BB_01', 'BB_02'] })).toBe(true);
    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'BB', topicCodes: ['BB_02'] })).toBe(false);
    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'BB', guidelineCode: 'mls' })).toBe(true);
    expect(doesQuestionMatchPoolQuery(q, { disciplineCode: 'BB', guidelineCode: 'HTL' })).toBe(false);
    expect(
      doesQuestionMatchPoolQuery(
        { ...q, id: 'remix_abc123' },
        { disciplineCode: 'BB', guidelineCode: 'MLS' },
      ),
    ).toBe(false);

    const structure: QuizStructure = {
      items: [
        {
          type: 'group',
          id: 'grp_bb',
          pickCount: 5,
          questionIds: [],
          poolQuery: { disciplineCode: 'BB', guidelineCode: 'MLS' },
        },
        {
          type: 'section',
          id: 'sec_1',
          title: 'Other',
          items: [
            {
              type: 'group',
              id: 'grp_he',
              pickCount: 5,
              questionIds: [],
              poolQuery: { disciplineCode: 'HE', guidelineCode: 'MLS' },
            },
          ],
        },
      ],
    };

    expect(Array.from(findMatchingPoolGroupIds(structure, q))).toEqual(['grp_bb']);
  });

  it('moves an existing question to top or bottom of structure via explicit index', () => {
    let s: QuizStructure = {
      items: [
        { type: 'group', id: 'grp1', pickCount: 1, questionIds: ['q1', 'q2'] },
        { type: 'question', questionId: 'q3' },
      ],
    };

    s = addQuestionsToStructure(s, ['q2'], { index: 0 });
    expect(s.items[0]).toEqual({ type: 'question', questionId: 'q2' });
    expect(flattenStructureQuestionIds(s)).toEqual(['q2', 'q1', 'q3']);

    s = addQuestionsToStructure(s, ['q2'], { index: Number.MAX_SAFE_INTEGER });
    expect(s.items[s.items.length - 1]).toEqual({ type: 'question', questionId: 'q2' });
    expect(flattenStructureQuestionIds(s)).toEqual(['q1', 'q3', 'q2']);
  });
});

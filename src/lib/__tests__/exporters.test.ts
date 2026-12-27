import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { deferRevokeObjectUrl } from '@/lib/exporters/download';
import { buildAikenText } from '@/lib/exporters/exportAiken';
import { buildD2LCsv } from '@/lib/exporters/exportD2L';
import { buildD2LPackageZip } from '@/lib/exporters/exportD2LPackage';
import { buildDocxBlob } from '@/lib/exporters/exportDocx';
import { buildPrintableHtml, buildPrintableMarkdown } from '@/lib/exporters/exportPrintable';
import { buildQti12Zip, buildQti21Zip } from '@/lib/exporters/exportQTI';
import type { QuizStructure } from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

const SAMPLE_QUESTIONS: QuestionRecord[] = [
  {
    id: 'q_8f3a1c92b4d0',
    displayId: 'BB_01-AN-0001',
    disciplineCode: 'BB',
    disciplineName: 'Blood Banking',
    topicCode: 'BB_01',
    topicName: 'Blood Products',
    taxonomicCode: 'BB_01-A-01',
    ascpSubtopic: 'Donors',
    leafTopic: 'Qualification',
    ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
    subsetTags: ['Core_Pool', 'A1_EE-A1'],
    bloomLevel: 'AN',
    difficulty: 5,
    difficultyRationale: 'Evaluate physiological bradycardia.',
    questionType: 'MC',
    objective: 'Assess conditioned athlete pulse deferral rules.',
    questionText: 'An asymptomatic marathon runner has a pulse of 46 bpm. What action is required?',
    options: [
      {
        label: 'A',
        text: 'Permanent deferral',
        weight: 0,
        feedback: 'Incorrect: Sinus bradycardia in athletes is physiological.',
      },
      {
        label: 'B',
        text: 'Qualify upon medical director approval',
        weight: 100,
        feedback: 'Correct: Bradycardia (<50 bpm) in athletes requires medical director approval.',
      },
    ],
    hint: 'Consider high vagal tone in athletes.',
    similarIds: [],
    sourceFiles: ['BB/BB_01/BB_01-Blood-Products_MC_AN.md'],
  },
];

describe('exporters', () => {
  it('generates 5-column D2L Brightspace CSV matching _D2L_Exit_Exam parity', () => {
    const csv = buildD2LCsv(SAMPLE_QUESTIONS, { q_8f3a1c92b4d0: 2 });
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('NewQuestion,MC,,,');
    expect(lines[1]).toBe('ID,BB_01-AN-0001,,,');
    expect(lines[4]).toBe('Points,2,,,');
    expect(lines[6]).toBe('Image,,,,');
    expect(lines).toContain(
      'Option,100,Qualify upon medical director approval,,Correct: Bradycardia (<50 bpm) in athletes requires medical director approval.',
    );
    expect(lines[lines.length - 1]).toBe('Feedback,,,,');
  });

  it('generates valid IMS QTI 1.2 and QTI 2.1 .zip packages', async () => {
    const blob12 = await buildQti12Zip('BB Midterm', SAMPLE_QUESTIONS, { q_8f3a1c92b4d0: 3 });
    const zip12 = await JSZip.loadAsync(await blobToArrayBuffer(blob12));
    const manifest12 = await zip12.file('imsmanifest.xml')!.async('string');
    const assess12 = await zip12.file('assessment.xml')!.async('string');
    expect(manifest12).toContain('imsqti_xmlv1p2');
    expect(assess12).toContain('<questestinterop');
    expect(assess12).toContain('marathon runner');
    expect(assess12).toContain('q_8f3a1c92b4d0_B');

    const blob21 = await buildQti21Zip('BB Midterm', SAMPLE_QUESTIONS, { q_8f3a1c92b4d0: 3 });
    const zip21 = await JSZip.loadAsync(await blobToArrayBuffer(blob21));
    const manifest21 = await zip21.file('imsmanifest.xml')!.async('string');
    const test21 = await zip21.file('assessmentTest.xml')!.async('string');
    const item21 = await zip21.file('items/q_8f3a1c92b4d0.xml')!.async('string');
    expect(manifest21).toContain('imsqti_test_xmlv2p1');
    expect(test21).toContain('<assessmentTest');
    expect(item21).toContain('<assessmentItem');
    expect(item21).toContain('<value>opt_B</value>');
    expect(item21).toContain('<modalFeedback outcomeIdentifier="FEEDBACK" identifier="opt_B" showHide="show">Correct: Bradycardia (&lt;50 bpm) in athletes requires medical director approval.</modalFeedback>');
    expect(item21).not.toContain('B) Correct:');
  });

  it('generates strict Aiken format text', () => {
    const aiken = buildAikenText(SAMPLE_QUESTIONS);
    expect(aiken).toContain('An asymptomatic marathon runner has a pulse of 46 bpm. What action is required?\n');
    expect(aiken).toContain('A. Permanent deferral\n');
    expect(aiken).toContain('B. Qualify upon medical director approval\n');
    expect(aiken).toContain('ANSWER: B');
  });

  it('generates a readable Word .docx containing student exam and answer key', async () => {
    const blob = await buildDocxBlob('Fall Exam', 'BB Review', SAMPLE_QUESTIONS);
    const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Fall Exam');
    expect(docXml).toContain('An asymptomatic marathon runner');
    expect(docXml).toContain('Educator Answer Key');
    expect(docXml).toContain('Answer: B');
  });

  it('generates printable Markdown and HTML with CC0 1.0 headers', () => {
    const md = buildPrintableMarkdown('Quiz One', SAMPLE_QUESTIONS, {}, true);
    expect(md).toContain('# Quiz One');
    expect(md).toContain('CC0 1.0');
    expect(md).toContain('Answer: B');

    const html = buildPrintableHtml('Quiz One', SAMPLE_QUESTIONS, {}, false);
    expect(html).toContain('<title>Quiz One — MLS OER</title>');
    expect(html).not.toContain('Answer Key');
  });

  it('exports sections and random groups to D2L Package .zip, QTI 1.2/2.1, Word, HTML, MD, and D2L CSV', async () => {
    const q1 = SAMPLE_QUESTIONS[0];
    const q2: QuestionRecord = {
      ...q1,
      id: 'q_pool_1',
      displayId: 'BB_01-AN-0002',
      questionText: 'Pool Variant Alpha stem?',
    };
    const q3: QuestionRecord = {
      ...q1,
      id: 'q_pool_2',
      displayId: 'BB_01-AN-0003',
      questionText: 'Pool Variant Beta stem?',
    };
    const qs = [q1, q2, q3];
    const structure: QuizStructure = {
      items: [
        {
          type: 'section',
          id: 'sec_1',
          title: 'Blood Banking Section',
          description: 'Answer carefully',
          shuffle: true,
          items: [
            { type: 'question', questionId: q1.id },
            {
              type: 'group',
              id: 'grp_1',
              title: 'Donor Pool',
              pickCount: 1,
              points: 2,
              questionIds: [q2.id, q3.id],
            },
          ],
        },
      ],
    };

    // D2L Brightspace Package (.zip)
    const d2lBlob = await buildD2LPackageZip('BB Exam', 'Midterm', qs, { [q1.id]: 1 }, structure);
    const d2lZip = await JSZip.loadAsync(await blobToArrayBuffer(d2lBlob));
    const d2lManifest = await d2lZip.file('imsmanifest.xml')!.async('string');
    const d2lQdb = await d2lZip.file('questiondb.xml')!.async('string');
    const quizFileName = Object.keys(d2lZip.files).find((n) => n.startsWith('quiz_d2l_'))!;
    expect(quizFileName).toBeDefined();
    const d2lQuiz = await d2lZip.file(quizFileName)!.async('string');
    expect(d2lManifest).toContain('d2lquestionlibrary');
    expect(d2lManifest).toContain('d2lquiz');
    expect(d2lQdb).toContain('Blood Banking Section');
    expect(d2lQdb).toContain('Donor Pool');
    expect(d2lQuiz).toContain('order_type="Random"');
    expect(d2lQuiz).toContain('<fieldlabel>qmd_numberofitems</fieldlabel>');
    expect(d2lQuiz).toContain('<fieldentry>1</fieldentry>');
    expect(d2lQuiz).toContain('<fieldentry>2.000000000</fieldentry>');

    // QTI 1.2 & QTI 2.1 sections + random pools
    const blob12 = await buildQti12Zip('BB Exam', qs, {}, structure);
    const zip12 = await JSZip.loadAsync(await blobToArrayBuffer(blob12));
    const assess12 = await zip12.file('assessment.xml')!.async('string');
    expect(assess12).toContain('title="Blood Banking Section"');
    expect(assess12).toContain('<selection_number>1</selection_number>');

    const blob21 = await buildQti21Zip('BB Exam', qs, {}, structure);
    const zip21 = await JSZip.loadAsync(await blobToArrayBuffer(blob21));
    const test21 = await zip21.file('assessmentTest.xml')!.async('string');
    expect(test21).toContain('title="Blood Banking Section"');
    expect(test21).toContain('<selection select="1"/>');
    expect(test21).toContain('<ordering shuffle="true"/>');

    // Printable Markdown & HTML: full_pool vs drawn_form
    const mdFull = buildPrintableMarkdown('BB Exam', qs, {}, true, {
      structure,
      mode: 'full_pool',
    });
    expect(mdFull).toContain('## Blood Banking Section');
    expect(mdFull).toContain('Random Pool: Pick 1 of 2');
    expect(mdFull).toContain('**2a.**');
    expect(mdFull).toContain('**2b.**');

    const mdDrawn = buildPrintableMarkdown('BB Exam', qs, {}, true, {
      structure,
      mode: 'drawn_form',
      rng: () => 0,
    });
    expect(mdDrawn).toContain('## Blood Banking Section');
    expect(mdDrawn).not.toContain('**2b.**');
    expect(mdDrawn).toContain('**Questions:** 2');

    const htmlFull = buildPrintableHtml('BB Exam', qs, {}, false, {
      structure,
      mode: 'full_pool',
    });
    expect(htmlFull).toContain('Blood Banking Section');
    expect(htmlFull).toContain('Donor Pool');

    // Word .docx drawn_form
    const docxBlob = await buildDocxBlob('BB Exam', 'Midterm', qs, {}, {
      structure,
      mode: 'drawn_form',
      rng: () => 0,
    });
    const docxZip = await JSZip.loadAsync(await blobToArrayBuffer(docxBlob));
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Blood Banking Section');

    // D2L CSV structured mode
    const csvDrawn = buildD2LCsv(qs, {}, { structure, mode: 'drawn_form', rng: () => 0 });
    expect(csvDrawn).toContain('[Blood Banking Section | Donor Pool]');
    expect(csvDrawn).toContain('Points,2,,,');
  });

  it('strips leading "Clinical " from disciplineName and ascpPath in DOCX and Printable exports', async () => {
    const chQuestion: QuestionRecord = {
      ...SAMPLE_QUESTIONS[0],
      id: 'q_ch_001',
      displayId: 'CH_01-RE-0001',
      disciplineCode: 'CH',
      disciplineName: 'Clinical Chemistry',
      topicCode: 'CH_01',
      topicName: 'Carbohydrates',
      ascpPath: 'Clinical Chemistry > Carbohydrates > Glucose',
    };

    const md = buildPrintableMarkdown('Chem Quiz', [chQuestion], {}, true);
    expect(md).toContain('Chemistry > Carbohydrates > Glucose');
    expect(md).not.toContain('Clinical Chemistry');

    const html = buildPrintableHtml('Chem Quiz', [chQuestion], {}, true);
    expect(html).toContain('Chemistry &gt; Carbohydrates &gt; Glucose');
    expect(html).not.toContain('Clinical Chemistry');

    const docxBlob = await buildDocxBlob('Chem Quiz', 'Unit 1', [chQuestion], {});
    const docxZip = await JSZip.loadAsync(await blobToArrayBuffer(docxBlob));
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Chemistry');
    expect(docXml).not.toContain('Clinical Chemistry');
  });

  it('double-escapes HTML markdown inside D2L package XML for stems and descriptions', async () => {
    const mdQuestion: QuestionRecord = {
      ...SAMPLE_QUESTIONS[0],
      id: 'q_d2l_esc',
      questionText: '**Albumin** is <3.5 g/dL & "critical"',
    };
    const structure: QuizStructure = {
      items: [
        {
          type: 'section',
          id: 'sec_esc',
          title: 'Chemistry Section',
          description: '*Hemolysis* & <2.0 g/dL',
          items: [{ type: 'question', questionId: 'q_d2l_esc' }],
        },
      ],
    };
    const zipBlob = await buildD2LPackageZip(
      'Escape Test',
      '**Quiz** with <special> & "chars"',
      [mdQuestion],
      {},
      structure,
    );
    const zip = await JSZip.loadAsync(await blobToArrayBuffer(zipBlob));
    const questionDbXml = await zip.file('questiondb.xml')!.async('string');
    const parser = new DOMParser();
    const doc = parser.parseFromString(questionDbXml.replace(/^\uFEFF/, ''), 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const mattexts = Array.from(doc.querySelectorAll('mattext')).map((el) => el.textContent ?? '');
    expect(mattexts.some((t) => t.includes('<strong>Albumin</strong>') && t.includes('&lt;3.5 g/dL'))).toBe(true);
  });

  it('neutralizes bare CR CSV row injection and coerces non-finite points/difficulty at exporter sinks', async () => {
    const crQuestion: QuestionRecord = {
      ...SAMPLE_QUESTIONS[0],
      id: 'q_cr_inj',
      questionText: 'Line1\rNewQuestion,MC\r=CMD("calc")',
      difficulty: Number.NaN as unknown as number,
    };

    const csv = buildD2LCsv([crQuestion], { q_cr_inj: -5 });
    const rows = csv.trim().split('\r\n');
    expect(rows.some((r) => r === 'NewQuestion,MC')).toBe(false);
    expect(csv).toContain('Line1 NewQuestion');

    const html = buildPrintableHtml('Coerce Test', [crQuestion], { q_cr_inj: Number.NaN }, true);
    expect(html).toContain('(1 pt)');
    expect(html).toContain('Diff 5/10');
    expect(html).not.toContain('NaN');

    const zipBlob = await buildD2LPackageZip('Coerce Test', 'Desc', [crQuestion], { q_cr_inj: 99999 });
    const zip = await JSZip.loadAsync(await blobToArrayBuffer(zipBlob));
    const qdb = await zip.file('questiondb.xml')!.async('string');
    expect(qdb).toContain('<fieldentry>1.000000000</fieldentry>');
    expect(qdb).toContain('<d2l_2p0:difficulty>5</d2l_2p0:difficulty>');
  });

  it('strips XML-illegal control characters in DOCX, handles weight>0 in QTI, clamps NaN in D2L CSV, and defers URL revocation', async () => {
    const dirtyQuestion: QuestionRecord = {
      ...SAMPLE_QUESTIONS[0],
      id: 'q_ctrl_1',
      displayId: 'BB\x00_01-AN',
      ascpPath: 'Blood Banking\x0B > Donors\x0C',
      objective: 'Safe\x08 objective',
      questionText: 'Stem text',
      difficulty: Number.NaN as unknown as number,
      hint: 'Check **vagal**\x1F tone',
      options: [
        { label: 'A', text: 'Wrong', weight: 0, feedback: 'Bad\x07 choice' },
        { label: 'B', text: 'Right', weight: 1, feedback: 'Good **choice**\x00' },
      ],
    };

    const docxBlob = await buildDocxBlob(
      'Quiz\x00 Title',
      'Quiz\x08 Desc',
      [dirtyQuestion],
      {},
      {
        structure: {
          items: [
            {
              type: 'section',
              id: 'sec_1',
              title: 'Sec\x0B Title',
              description: 'Sec\x0C Desc',
              items: [
                {
                  type: 'group',
                  id: 'grp_1',
                  title: 'Pool\x1F Title',
                  pickCount: 1,
                  points: 1,
                  questionIds: ['q_ctrl_1'],
                },
              ],
            },
          ],
        },
      },
    );
    const docxZip = await JSZip.loadAsync(await blobToArrayBuffer(docxBlob));
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    const hasIllegalXmlCtrl = Array.from(docXml).some((ch) => {
      const code = ch.charCodeAt(0);
      return (code >= 0x00 && code <= 0x08) || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f);
    });
    expect(hasIllegalXmlCtrl).toBe(false);
    expect(docXml).toContain('Answer: B');

    const qti12Blob = await buildQti12Zip('Max Weight 12', [dirtyQuestion]);
    const qti12Zip = await JSZip.loadAsync(await blobToArrayBuffer(qti12Blob));
    const assess12 = await qti12Zip.file('assessment.xml')!.async('string');
    expect(assess12).toContain('q_ctrl_1_B');

    const qti21Blob = await buildQti21Zip('Max Weight 21', [dirtyQuestion]);
    const qti21Zip = await JSZip.loadAsync(await blobToArrayBuffer(qti21Blob));
    const item21 = await qti21Zip.file('items/q_ctrl_1.xml')!.async('string');
    expect(item21).toContain('<value>opt_B</value>');

    const csvNaN = buildD2LCsv([dirtyQuestion], { q_ctrl_1: Number.POSITIVE_INFINITY });
    expect(csvNaN).toContain('Points,1,,,');
    expect(csvNaN).toContain('Difficulty,5,,,');
    expect(csvNaN).not.toContain('Infinity');
    expect(csvNaN).not.toContain('NaN');

    vi.useFakeTimers();
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      deferRevokeObjectUrl('blob:test-123', 1000);
      expect(revokeSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revokeSpy).toHaveBeenCalledWith('blob:test-123');
    } finally {
      revokeSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});

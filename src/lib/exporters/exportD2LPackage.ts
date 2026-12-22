import JSZip from 'jszip';
import { escapeXml, formatMarkdownToHtml } from '@/lib/formattedText';
import {
  computeQuizNumbering,
  normalizeQuizStructure,
  type QuizGroupNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

/** Browser-safe deterministic numeric hash matching fixed-width D2L identifiers. */
function stableNum(seed: string, digits = 7): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const combined = (BigInt(h1) << 32n) | BigInt(h2);
  const mod = 10n ** BigInt(digits);
  return (combined % mod).toString().padStart(digits, '0');
}

function sectionExtensionXml(display: boolean): string {
  const flag = display ? 'yes' : 'no';
  return `<sectionproc_extension>
      <d2l_2p0:display_section_name>${flag}</d2l_2p0:display_section_name>
      <d2l_2p0:display_section_line>${flag}</d2l_2p0:display_section_line>
      <d2l_2p0:type_display_section>0</d2l_2p0:type_display_section>
    </sectionproc_extension>`;
}

function buildD2LQuestionItemXml(
  q: QuestionRecord,
  d2lId: number,
  qLabel: string,
  qTitle: string,
  points: number,
  seed: string,
): string {
  const qCode = `QUES_${stableNum(`${seed}_q`, 7)}_${stableNum(`${seed}_v`, 7)}`;
  const objIdent = `OBJ_${stableNum(`${seed}_obj`, 7)}`;
  const lidIdent = `${qCode}_LID`;

  const optionsXml = q.options
    .map((opt, idx) => {
      const aIdent = `${qCode}_A${idx + 1}`;
      return `<flow_label class="Block">
            <response_label ident="${aIdent}">
              <flow_mat>
                <material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(opt.text))}</mattext></material>
              </flow_mat>
            </response_label>
          </flow_label>`;
    })
    .join('\n          ');

  const respConditionsXml = q.options
    .map((opt, idx) => {
      const aIdent = `${qCode}_A${idx + 1}`;
      const ifIdent = `${qCode}_IF${idx + 1}`;
      return `<respcondition title="Response Condition ${idx + 1}">
          <conditionvar>
            <varequal respident="${lidIdent}">${aIdent}</varequal>
          </conditionvar>
          <setvar action="Set">${Number(opt.weight ?? 0).toFixed(9)}</setvar>
          <displayfeedback feedbacktype="Response" linkrefid="${ifIdent}" />
        </respcondition>`;
    })
    .join('\n        ');

  const feedbacksXml = q.options
    .map((opt, idx) => {
      const ifIdent = `${qCode}_IF${idx + 1}`;
      const hasFb = Boolean(opt.feedback);
      return `<itemfeedback ident="${ifIdent}">
        <material><mattext texttype="${hasFb ? 'text/html' : 'text/plain'}">${escapeXml(hasFb ? formatMarkdownToHtml(opt.feedback || '') : '')}</mattext></material>
      </itemfeedback>`;
    })
    .join('\n      ');

  const hintXml = q.hint
    ? `\n      <itemfeedback ident="${qCode}_HINT" view="All">
        <hint feedbackstyle="Complete">
          <hintmaterial>
            <flow_mat>
              <material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(q.hint))}</mattext></material>
            </flow_mat>
          </hintmaterial>
        </hint>
      </itemfeedback>`
    : '';

  const safePoints =
    typeof points === 'number' && Number.isFinite(points) && points > 0 && points <= 1000
      ? points
      : 1;
  const safeDifficulty =
    typeof q.difficulty === 'number' && Number.isFinite(q.difficulty)
      ? Math.min(10, Math.max(1, Math.round(q.difficulty)))
      : 5;

  return `<item d2l_2p0:id="${d2lId}" ident="${objIdent}" label="${escapeXml(qLabel)}" d2l_2p0:page="1" title="${escapeXml(qTitle)}">
      <itemmetadata>
        <qtimetadata>
          <qti_metadatafield>
            <fieldlabel>qmd_computerscored</fieldlabel>
            <fieldentry>yes</fieldentry>
          </qti_metadatafield>
          <qti_metadatafield>
            <fieldlabel>qmd_questiontype</fieldlabel>
            <fieldentry>Multiple Choice</fieldentry>
          </qti_metadatafield>
          <qti_metadatafield>
            <fieldlabel>qmd_weighting</fieldlabel>
            <fieldentry>${safePoints.toFixed(9)}</fieldentry>
          </qti_metadatafield>
        </qtimetadata>
      </itemmetadata>
      <itemproc_extension>
        <d2l_2p0:difficulty>${safeDifficulty}</d2l_2p0:difficulty>
        <d2l_2p0:isbonus>no</d2l_2p0:isbonus>
        <d2l_2p0:ismandatory>no</d2l_2p0:ismandatory>
      </itemproc_extension>
      <presentation>
        <flow>
          <material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(q.questionText))}</mattext></material>
          <response_extension>
            <d2l_2p0:display_style>2</d2l_2p0:display_style>
            <d2l_2p0:enumeration>6</d2l_2p0:enumeration>
            <d2l_2p0:grading_type>0</d2l_2p0:grading_type>
          </response_extension>
          <response_lid ident="${lidIdent}" rcardinality="Single">
            <render_choice shuffle="yes">
              ${optionsXml}
            </render_choice>
          </response_lid>
        </flow>
      </presentation>
      <resprocessing>
        ${respConditionsXml}
      </resprocessing>
      ${feedbacksXml}${hintXml}
    </item>`;
}

function toSafePoints(points: unknown, fallback = 1): number {
  return typeof points === 'number' && Number.isFinite(points) && points > 0 && points <= 1000
    ? points
    : fallback;
}

function toSafeDifficulty(difficulty: unknown, fallback = 5): number {
  return typeof difficulty === 'number' && Number.isFinite(difficulty)
    ? Math.min(10, Math.max(1, Math.round(difficulty)))
    : fallback;
}

function buildItemRefXml(qLabel: string, points: number, difficulty: number): string {
  const safePts = toSafePoints(points, 1);
  const safeDiff = toSafeDifficulty(difficulty, 5);
  return `<itemref linkrefid="${escapeXml(qLabel)}" d2l_2p0:page="1">
        <d2l_2p0:file href="questiondb.xml" />
        <d2l_2p0:points>${safePts.toFixed(9)}</d2l_2p0:points>
        <d2l_2p0:difficulty>${safeDiff}</d2l_2p0:difficulty>
        <d2l_2p0:isbonus>no</d2l_2p0:isbonus>
        <d2l_2p0:ismandatory>no</d2l_2p0:ismandatory>
      </itemref>`;
}

export function buildD2LPackageFiles(
  title: string,
  description: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): {
  manifestXml: string;
  questionDbXml: string;
  quizXml: string;
  quizFilename: string;
} {
  const normalized = normalizeQuizStructure(
    questions.map((q) => q.id),
    structure,
  );
  const numbering = computeQuizNumbering(normalized);
  const qById = new Map(questions.map((q) => [q.id, q]));

  const pkgNum = stableNum(title || 'MLS_OER_Quiz', 5);
  const quizNum = stableNum(`${title || 'MLS_OER_Quiz'}_quiz`, 6);
  const quizFilename = `quiz_d2l_${quizNum}.xml`;

  let idCounter = 1;
  let itemIdx = 0;
  const usedLabels = new Set<string>();

  const nextLabelFor = (q: QuestionRecord): string => {
    const base = q.displayId || q.id;
    let candidate = base;
    let suffix = 2;
    while (usedLabels.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedLabels.add(candidate);
    return candidate;
  };

  const libRootChildren: string[] = [];
  const quizRootChildren: string[] = [];

  const renderGroup = (
    group: QuizGroupNode,
    seedPrefix: string,
  ): { libXml: string; quizXml: string } | null => {
    const resolved = group.questionIds
      .map((id) => qById.get(id))
      .filter((q): q is QuestionRecord => Boolean(q));
    if (resolved.length === 0) return null;

    idCounter += 1;
    const libSectionId = idCounter;
    const slotLabel = numbering.byGroupId[group.id]?.slotLabel ?? '';
    const groupTitle = group.title?.trim() || (slotLabel ? `Question ${slotLabel} Pool` : 'Question Pool');
    const groupPoints = group.points ?? 1;
    const effectivePick = Math.min(Math.max(1, Math.floor(group.pickCount || 1)), resolved.length);
    const seed = `${seedPrefix}/${group.id}`;

    const libItems: string[] = [];
    const quizItemRefs: string[] = [];

    for (const q of resolved) {
      idCounter += 1;
      itemIdx += 1;
      const qLabel = nextLabelFor(q);
      const qTitle = `${q.bloomLevel}-${q.leafTopic}-${String(itemIdx).padStart(2, '0')}`;
      libItems.push(
        buildD2LQuestionItemXml(q, idCounter, qLabel, qTitle, groupPoints, `${seed}/${q.id}`),
      );
      quizItemRefs.push(buildItemRefXml(qLabel, groupPoints, q.difficulty));
    }

    const libXml = `<section d2l_2p0:id="${libSectionId}" ident="SECT_${stableNum(seed, 7)}" title="${escapeXml(groupTitle)}">
      ${sectionExtensionXml(true)}
      ${libItems.join('\n      ')}
    </section>`;

    const quizGroupXml = `<section title="${escapeXml(groupTitle)}" d2l_2p0:page="1" ident="RAND_${stableNum(`${seed}_rand`, 8)}">
      <qtimetadata>
        <qti_metadatafield>
          <fieldlabel>qmd_numberofitems</fieldlabel>
          <fieldentry>${effectivePick}</fieldentry>
        </qti_metadatafield>
        <qti_metadatafield>
          <fieldlabel>qmd_weighting</fieldlabel>
          <fieldentry>${groupPoints.toFixed(9)}</fieldentry>
        </qti_metadatafield>
      </qtimetadata>
      ${sectionExtensionXml(false)}
      ${quizItemRefs.join('\n      ')}
    </section>`;

    return { libXml, quizXml: quizGroupXml };
  };

  for (const item of normalized.items) {
    if (item.type === 'question') {
      const q = qById.get(item.questionId);
      if (!q) continue;
      idCounter += 1;
      itemIdx += 1;
      const pts = customPoints[q.id] ?? 1;
      const qLabel = nextLabelFor(q);
      const qTitle = `${q.bloomLevel}-${q.leafTopic}-${String(itemIdx).padStart(2, '0')}`;
      libRootChildren.push(
        buildD2LQuestionItemXml(q, idCounter, qLabel, qTitle, pts, `${title}/${q.id}`),
      );
      quizRootChildren.push(buildItemRefXml(qLabel, pts, q.difficulty));
    } else if (item.type === 'group') {
      const built = renderGroup(item, title);
      if (built) {
        libRootChildren.push(built.libXml);
        quizRootChildren.push(built.quizXml);
      }
    } else if (item.type === 'section') {
      idCounter += 1;
      const secLibId = idCounter;
      const secSeed = `${title}/${item.id}`;
      const secLibChildren: string[] = [];
      const secQuizChildren: string[] = [];

      for (const child of item.items) {
        if (child.type === 'question') {
          const q = qById.get(child.questionId);
          if (!q) continue;
          idCounter += 1;
          itemIdx += 1;
          const pts = customPoints[q.id] ?? 1;
          const qLabel = nextLabelFor(q);
          const qTitle = `${q.bloomLevel}-${q.leafTopic}-${String(itemIdx).padStart(2, '0')}`;
          secLibChildren.push(
            buildD2LQuestionItemXml(q, idCounter, qLabel, qTitle, pts, `${secSeed}/${q.id}`),
          );
          secQuizChildren.push(buildItemRefXml(qLabel, pts, q.difficulty));
        } else {
          const built = renderGroup(child, secSeed);
          if (built) {
            secLibChildren.push(built.libXml);
            secQuizChildren.push(built.quizXml);
          }
        }
      }

      if (secLibChildren.length > 0) {
        libRootChildren.push(`<section d2l_2p0:id="${secLibId}" ident="SECT_${stableNum(secSeed, 7)}" title="${escapeXml(item.title)}">
      ${sectionExtensionXml(true)}
      ${secLibChildren.join('\n      ')}
    </section>`);

        const descMaterial = item.description
          ? `\n      <presentation_material><flow_mat><material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(item.description))}</mattext></material></flow_mat></presentation_material>`
          : '';
        const shuffleXml = item.shuffle
          ? `\n      <selection_ordering><order order_type="Random" /></selection_ordering>`
          : '';

        quizRootChildren.push(`<section title="${escapeXml(item.title)}" d2l_2p0:page="1" ident="SECT_${stableNum(`${secSeed}_quiz`, 7)}">${descMaterial}${shuffleXml}
      ${sectionExtensionXml(true)}
      ${secQuizChildren.join('\n      ')}
    </section>`);
      }
    }
  }

  const totalDelivered = Math.max(1, numbering.deliveredCount || questions.length);
  const effTimeLimit = Math.max(1, Math.round(1.2 * totalDelivered));

  const manifestXml = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="D2L_${pkgNum}" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:d2l_2p0="http://desire2learn.com/xsd/d2lcp_v2p0">
  <resources>
    <resource identifier="res_question_library" type="webcontent" d2l_2p0:material_type="d2lquestionlibrary" d2l_2p0:link_target="" href="questiondb.xml" title="Question Library" />
    <resource identifier="res_quiz_${quizNum}" type="webcontent" d2l_2p0:material_type="d2lquiz" d2l_2p0:link_target="" href="${quizFilename}" title="${escapeXml(title)}" />
  </resources>
</manifest>
`;

  const questionDbXml = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<questestinterop xmlns:d2l_2p0="http://desire2learn.com/xsd/d2lcp_v2p0">
  <objectbank ident="QLIB_${pkgNum}">
    <section d2l_2p0:id="1" ident="SECT_${stableNum(title, 7)}" title="${escapeXml(title)}">
      ${sectionExtensionXml(true)}
      ${libRootChildren.join('\n      ')}
    </section>
  </objectbank>
</questestinterop>
`;

  const quizXml = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<questestinterop xmlns:d2l_2p0="http://desire2learn.com/xsd/d2lcp_v2p0">
  <assessment d2l_2p0:id="1" title="${escapeXml(title)}" ident="res_quiz_${quizNum}">
    <rubric>
      <flow_mat>
        <material><mattext d2l_2p0:isdisplayed="yes" texttype="text/html">${escapeXml(formatMarkdownToHtml(description))}</mattext></material>
      </flow_mat>
    </rubric>
    <assessmentcontrol hide_question_pointsswitch="no" hintswitch="yes" solutionswitch="yes" feedbackswitch="yes" />
    <presentation_material>
      <flow_mat>
        <material label="page header"><mattext d2l_2p0:isdisplayed="yes" texttype="text/html" /></material>
        <material label="page footer"><mattext d2l_2p0:isdisplayed="yes" texttype="text/html" /></material>
      </flow_mat>
    </presentation_material>
    <assess_procextension>
      <d2l_2p0:intro_message d2l_2p0:isdisplayed="no" texttype="text/html" />
      <d2l_2p0:notification_email />
      <d2l_2p0:disable_right_click>no</d2l_2p0:disable_right_click>
      <d2l_2p0:disable_pager_access>yes</d2l_2p0:disable_pager_access>
      <is_active>no</is_active>
      <d2l_2p0:date_start />
      <d2l_2p0:date_end />
      <d2l_2p0:date_due />
      <d2l_2p0:has_schedule_event>no</d2l_2p0:has_schedule_event>
      <d2l_2p0:is_attempt_Rldb>no</d2l_2p0:is_attempt_Rldb>
      <d2l_2p0:is_subview_Rldb>no</d2l_2p0:is_subview_Rldb>
      <d2l_2p0:time_limit>${effTimeLimit}</d2l_2p0:time_limit>
      <d2l_2p0:show_clock>yes</d2l_2p0:show_clock>
      <d2l_2p0:enforce_time_limit>no</d2l_2p0:enforce_time_limit>
      <d2l_2p0:quiz_start_type>no</d2l_2p0:quiz_start_type>
      <d2l_2p0:grace_period>0</d2l_2p0:grace_period>
      <d2l_2p0:late_limit>2</d2l_2p0:late_limit>
      <d2l_2p0:late_limit_data>1</d2l_2p0:late_limit_data>
      <d2l_2p0:attempts_allowed>0</d2l_2p0:attempts_allowed>
      <d2l_2p0:attempt_restrictions />
      <d2l_2p0:mark_calculation_type>3</d2l_2p0:mark_calculation_type>
      <d2l_2p0:is_forward_only>no</d2l_2p0:is_forward_only>
      <d2l_2p0:paging_type_id>1</d2l_2p0:paging_type_id>
    </assess_procextension>
    <assessfeedback title="Default">
      <rubric>
        <flow_mat>
          <material><mattext texttype="no" /></material>
        </flow_mat>
      </rubric>
      <d2l_2p0:duration>0</d2l_2p0:duration>
      <d2l_2p0:response_display_type_id>2</d2l_2p0:response_display_type_id>
      <d2l_2p0:show_correct_answers>yes</d2l_2p0:show_correct_answers>
      <d2l_2p0:submission_restrictip>no</d2l_2p0:submission_restrictip>
      <d2l_2p0:show_class_average>no</d2l_2p0:show_class_average>
      <d2l_2p0:show_score_distribution>no</d2l_2p0:show_score_distribution>
    </assessfeedback>
    <section ident="CONTAINER_SECTION">
      ${quizRootChildren.join('\n      ')}
    </section>
  </assessment>
</questestinterop>
`;

  return {
    manifestXml,
    questionDbXml,
    quizXml,
    quizFilename,
  };
}

export async function buildD2LPackageZip(
  title: string,
  description: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): Promise<Blob> {
  const pkg = buildD2LPackageFiles(title, description, questions, customPoints, structure);
  const zip = new JSZip();
  zip.file('imsmanifest.xml', pkg.manifestXml);
  zip.file('questiondb.xml', pkg.questionDbXml);
  zip.file(pkg.quizFilename, pkg.quizXml);
  return zip.generateAsync({ type: 'blob' });
}

import JSZip from 'jszip';
import { escapeXml, formatMarkdownToHtml } from '@/lib/formattedText';
import {
  hasQuizSectionsOrGroups,
  normalizeQuizStructure,
  type QuizGroupNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

function safeXmlId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `id_${cleaned}`;
}

function toSafePoints(pts: unknown, fallback = 1): number {
  return typeof pts === 'number' && Number.isFinite(pts) && pts > 0 && pts <= 1000 ? pts : fallback;
}

function findMaxPositiveWeightOptionIndex(
  options: ReadonlyArray<{ weight: number }>,
): number {
  let bestIdx = -1;
  let bestWeight = 0;
  for (let i = 0; i < options.length; i += 1) {
    const w = options[i]?.weight ?? 0;
    if (w > bestWeight) {
      bestWeight = w;
      bestIdx = i;
    }
  }
  return bestIdx >= 0 ? bestIdx : 0;
}

function buildQti12ItemXml(q: QuestionRecord, pts: number): string {
  const safePts = toSafePoints(pts, 1);
  const itemId = safeXmlId(q.id);
  const correctOpt = q.options[findMaxPositiveWeightOptionIndex(q.options)];
  const correctRespId = safeXmlId(`${q.id}_${correctOpt?.label ?? 'A'}`);

  const choicesXml = q.options
    .map((opt) => {
      const respId = safeXmlId(`${q.id}_${opt.label}`);
      return `
            <response_label ident="${respId}">
              <material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(opt.text))}</mattext></material>
            </response_label>`.trim();
    })
    .join('\n');

  const feedbacksXml = q.options
    .map((opt) => {
      const fbId = safeXmlId(`fb_${q.id}_${opt.label}`);
      return `
        <itemfeedback ident="${fbId}">
          <flow_mat><material><mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(opt.feedback || ''))}</mattext></material></flow_mat>
        </itemfeedback>`.trim();
    })
    .join('\n');

  const feedbackConditionsXml = q.options
    .filter((opt) => Boolean(opt.feedback))
    .map((opt) => {
      const respId = safeXmlId(`${q.id}_${opt.label}`);
      const fbId = safeXmlId(`fb_${q.id}_${opt.label}`);
      return `<respcondition continue="Yes">
            <conditionvar><varequal respident="response1">${respId}</varequal></conditionvar>
            <displayfeedback feedbacktype="Response" linkrefid="${fbId}"/>
          </respcondition>`;
    })
    .join('\n          ');

  return `
      <item ident="${itemId}" title="${escapeXml(q.displayId)}">
        <itemmetadata>
          <qtimetadata>
            <qtimetadatafield>
              <fieldlabel>question_type</fieldlabel>
              <fieldentry>multiple_choice_question</fieldentry>
            </qtimetadatafield>
            <qtimetadatafield>
              <fieldlabel>points_possible</fieldlabel>
              <fieldentry>${safePts}</fieldentry>
            </qtimetadatafield>
          </qtimetadata>
        </itemmetadata>
        <presentation>
          <material>
            <mattext texttype="text/html">${escapeXml(formatMarkdownToHtml(q.questionText))}</mattext>
          </material>
          <response_lid ident="response1" rcardinality="Single">
            <render_choice>
              ${choicesXml}
            </render_choice>
          </response_lid>
        </presentation>
        <resprocessing>
          <outcomes>
            <decvar maxvalue="100" minvalue="0" varname="SCORE" vartype="Decimal"/>
          </outcomes>
          <respcondition continue="No">
            <conditionvar>
              <varequal respident="response1">${correctRespId}</varequal>
            </conditionvar>
            <setvar action="Set" varname="SCORE">100</setvar>
          </respcondition>
          ${feedbackConditionsXml}
        </resprocessing>
        ${feedbacksXml}
      </item>`.trim();
}

export function buildQti12Xml(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): { manifestXml: string; assessmentXml: string } {
  const assessmentId = safeXmlId(`mls_oer_${title.slice(0, 24)}`);
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(structure);

  let rootBodyXml: string;
  if (!structure || (!hasSections && !hasGroups)) {
    rootBodyXml = questions.map((q) => buildQti12ItemXml(q, customPoints[q.id] ?? 1)).join('\n');
  } else {
    const normalized = normalizeQuizStructure(
      questions.map((q) => q.id),
      structure,
    );
    const qById = new Map(questions.map((q) => [q.id, q]));

    const renderGroupXml = (group: QuizGroupNode): string => {
      const resolved = group.questionIds
        .map((id) => qById.get(id))
        .filter((q): q is QuestionRecord => Boolean(q));
      if (resolved.length === 0) return '';
      const pick = Math.min(Math.max(1, Math.floor(group.pickCount || 1)), resolved.length);
      const pts = group.points ?? 1;
      const itemsXml = resolved.map((q) => buildQti12ItemXml(q, pts)).join('\n');
      return `<section ident="${safeXmlId(group.id)}" title="${escapeXml(group.title || 'Question Group')}">
        <selection_ordering>
          <selection>
            <selection_number>${pick}</selection_number>
          </selection>
          <order order_type="Random"/>
        </selection_ordering>
        ${itemsXml}
      </section>`;
    };

    rootBodyXml = normalized.items
      .map((item) => {
        if (item.type === 'question') {
          const q = qById.get(item.questionId);
          return q ? buildQti12ItemXml(q, customPoints[q.id] ?? 1) : '';
        }
        if (item.type === 'group') {
          return renderGroupXml(item);
        }
        const secChildren = item.items
          .map((child) => {
            if (child.type === 'question') {
              const q = qById.get(child.questionId);
              return q ? buildQti12ItemXml(q, customPoints[q.id] ?? 1) : '';
            }
            return renderGroupXml(child);
          })
          .filter(Boolean)
          .join('\n');
        const descXml = item.description
          ? `<presentation_material><flow_mat><material><mattext texttype="text/plain">${escapeXml(item.description)}</mattext></material></flow_mat></presentation_material>`
          : '';
        const orderXml = item.shuffle
          ? `<selection_ordering><order order_type="Random"/></selection_ordering>`
          : '';
        return `<section ident="${safeXmlId(item.id)}" title="${escapeXml(item.title)}">
        ${descXml}
        ${orderXml}
        ${secChildren}
      </section>`;
      })
      .filter(Boolean)
      .join('\n');
  }

  const assessmentXml = `<?xml version="1.0" encoding="UTF-8"?>
<questestinterop xmlns="http://www.imsglobal.org/xsd/ims_qtiasiv1p2">
  <assessment ident="${assessmentId}" title="${escapeXml(title)}">
    <qtimetadata>
      <qtimetadatafield>
        <fieldlabel>cc_license</fieldlabel>
        <fieldentry>CC0-1.0</fieldentry>
      </qtimetadatafield>
    </qtimetadata>
    <section ident="root_section">
      ${rootBodyXml}
    </section>
  </assessment>
</questestinterop>
`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="man_${assessmentId}" xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1">
  <metadata>
    <schema>IMS Content</schema>
    <schemaversion>1.1.3</schemaversion>
  </metadata>
  <organizations/>
  <resources>
    <resource identifier="res_${assessmentId}" type="imsqti_xmlv1p2" href="assessment.xml">
      <file href="assessment.xml"/>
    </resource>
  </resources>
</manifest>
`;

  return { manifestXml, assessmentXml };
}

export async function buildQti12Zip(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): Promise<Blob> {
  const { manifestXml, assessmentXml } = buildQti12Xml(
    title,
    questions,
    customPoints,
    structure,
  );
  const zip = new JSZip();
  zip.file('imsmanifest.xml', manifestXml);
  zip.file('assessment.xml', assessmentXml);
  return zip.generateAsync({ type: 'blob' });
}

export function buildQti21PackageFiles(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): {
  manifestXml: string;
  assessmentTestXml: string;
  items: Array<{ href: string; xml: string }>;
} {
  const testId = safeXmlId(`test_${title.slice(0, 24)}`);
  const { hasSections, hasGroups } = hasQuizSectionsOrGroups(structure);

  const groupPointsByQid = new Map<string, number>();
  if (structure && hasGroups) {
    const norm = normalizeQuizStructure(
      questions.map((q) => q.id),
      structure,
    );
    for (const item of norm.items) {
      if (item.type === 'group') {
        const pts = item.points ?? 1;
        for (const qid of item.questionIds) groupPointsByQid.set(qid, pts);
      } else if (item.type === 'section') {
        for (const child of item.items) {
          if (child.type === 'group') {
            const pts = child.points ?? 1;
            for (const qid of child.questionIds) groupPointsByQid.set(qid, pts);
          }
        }
      }
    }
  }

  const usedItemIds = new Set<string>();
  const items: Array<{ href: string; xml: string; itemId: string; pts: number; qId: string }> =
    questions.map((q, idx) => {
      const baseItemId = safeXmlId(q.id);
      let itemId = baseItemId;
      let suffix = idx + 1;
      while (usedItemIds.has(itemId)) {
        itemId = `${baseItemId}_${suffix}`;
        suffix += 1;
      }
      usedItemIds.add(itemId);
      const pts = toSafePoints(
        groupPointsByQid.get(q.id) ??
          (Object.prototype.hasOwnProperty.call(customPoints, q.id) ? customPoints[q.id] : undefined),
        1,
      );
      const usedOptIds = new Set<string>();
      const optIds = q.options.map((opt, oIdx) => {
        const rawLabel =
          typeof opt.label === 'string' && opt.label.trim() ? opt.label.trim() : String(oIdx + 1);
        const baseOptId = safeXmlId(`opt_${rawLabel}`);
        let optId = baseOptId;
        if (usedOptIds.has(optId)) {
          optId = safeXmlId(`opt_${rawLabel}_${oIdx + 1}`);
        }
        usedOptIds.add(optId);
        return optId;
      });
      const correctIdx = findMaxPositiveWeightOptionIndex(q.options);
      const correctId = optIds[correctIdx] ?? safeXmlId('opt_A');

      const choicesXml = q.options
        .map((opt, oIdx) => {
          return `<simpleChoice identifier="${optIds[oIdx]}">${formatMarkdownToHtml(opt.text)}</simpleChoice>`;
        })
        .join('\n        ');

      const feedbackBlocks = q.options
        .map((opt, oIdx) => ({ opt, oIdx }))
        .filter(({ opt }) => Boolean(opt.feedback))
        .map(({ opt, oIdx }) => {
          return `<modalFeedback outcomeIdentifier="FEEDBACK" identifier="${optIds[oIdx]}" showHide="show">${escapeXml(opt.feedback)}</modalFeedback>`;
        })
        .join('\n  ');

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1"
  identifier="${itemId}"
  title="${escapeXml(q.displayId)}"
  adaptive="false"
  timeDependent="false">
  <responseDeclaration identifier="RESPONSE" cardinality="single" baseType="identifier">
    <correctResponse>
      <value>${correctId}</value>
    </correctResponse>
  </responseDeclaration>
  <outcomeDeclaration identifier="SCORE" cardinality="single" baseType="float">
    <defaultValue><value>0</value></defaultValue>
  </outcomeDeclaration>
  <outcomeDeclaration identifier="MAXSCORE" cardinality="single" baseType="float">
    <defaultValue><value>${pts}</value></defaultValue>
  </outcomeDeclaration>
  <outcomeDeclaration identifier="FEEDBACK" cardinality="single" baseType="identifier"/>
  <itemBody>
    <p>${formatMarkdownToHtml(q.questionText)}</p>
    <choiceInteraction responseIdentifier="RESPONSE" shuffle="false" maxChoices="1">
      ${choicesXml}
    </choiceInteraction>
  </itemBody>
  <responseProcessing>
    <setOutcomeValue identifier="FEEDBACK">
      <variable identifier="RESPONSE"/>
    </setOutcomeValue>
    <responseCondition>
      <responseIf>
        <match>
          <variable identifier="RESPONSE"/>
          <correct identifier="RESPONSE"/>
        </match>
        <setOutcomeValue identifier="SCORE">
          <variable identifier="MAXSCORE"/>
        </setOutcomeValue>
      </responseIf>
      <responseElse>
        <setOutcomeValue identifier="SCORE">
          <baseValue baseType="float">0</baseValue>
        </setOutcomeValue>
      </responseElse>
    </responseCondition>
  </responseProcessing>
  ${feedbackBlocks}
</assessmentItem>
`;
      return { href: `items/${itemId}.xml`, xml, itemId, pts, qId: q.id };
    });

  const itemByQid = new Map(items.map((it) => [it.qId, it]));
  const refXmlFor = (it: { itemId: string; href: string; pts: number }) =>
    `<assessmentItemRef identifier="ref_${it.itemId}" href="${it.href}"><weight identifier="WEIGHT" value="${it.pts}"/></assessmentItemRef>`;

  let sectionBodyXml: string;
  if (!structure || (!hasSections && !hasGroups)) {
    sectionBodyXml = items.map(refXmlFor).join('\n      ');
  } else {
    const normalized = normalizeQuizStructure(
      questions.map((q) => q.id),
      structure,
    );
    const renderGroupSection = (group: QuizGroupNode): string => {
      const resolved = group.questionIds
        .map((qid) => itemByQid.get(qid))
        .filter((it): it is NonNullable<typeof it> => Boolean(it));
      if (resolved.length === 0) return '';
      const pick = Math.min(Math.max(1, Math.floor(group.pickCount || 1)), resolved.length);
      return `<assessmentSection identifier="${safeXmlId(group.id)}" title="${escapeXml(group.title || 'Question Group')}" visible="false">
        <selection select="${pick}"/>
        <ordering shuffle="true"/>
        ${resolved.map(refXmlFor).join('\n        ')}
      </assessmentSection>`;
    };

    sectionBodyXml = normalized.items
      .map((item) => {
        if (item.type === 'question') {
          const it = itemByQid.get(item.questionId);
          return it ? refXmlFor(it) : '';
        }
        if (item.type === 'group') {
          return renderGroupSection(item);
        }
        const children = item.items
          .map((child) => {
            if (child.type === 'question') {
              const it = itemByQid.get(child.questionId);
              return it ? refXmlFor(it) : '';
            }
            return renderGroupSection(child);
          })
          .filter(Boolean)
          .join('\n      ');
        const rubric = item.description
          ? `<rubricBlock view="candidate"><p>${escapeXml(item.description)}</p></rubricBlock>`
          : '';
        const ordering = item.shuffle ? `<ordering shuffle="true"/>` : '';
        return `<assessmentSection identifier="${safeXmlId(item.id)}" title="${escapeXml(item.title)}" visible="true">
        ${rubric}
        ${ordering}
        ${children}
      </assessmentSection>`;
      })
      .filter(Boolean)
      .join('\n      ');
  }

  const assessmentTestXml = `<?xml version="1.0" encoding="UTF-8"?>
<assessmentTest xmlns="http://www.imsglobal.org/xsd/imsqti_v2p1"
  identifier="${testId}"
  title="${escapeXml(title)}">
  <outcomeDeclaration identifier="SCORE" cardinality="single" baseType="float">
    <defaultValue><value>0</value></defaultValue>
  </outcomeDeclaration>
  <testPart identifier="part1" navigationMode="linear" submissionMode="individual">
    <assessmentSection identifier="section1" title="${escapeXml(title)}" visible="true">
      ${sectionBodyXml}
    </assessmentSection>
  </testPart>
</assessmentTest>
`;

  const resourceItemsXml = items
    .map(
      (it) =>
        `<resource identifier="res_${it.itemId}" type="imsqti_item_xmlv2p1" href="${it.href}"><file href="${it.href}"/></resource>`,
    )
    .join('\n    ');

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="man_${testId}" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1">
  <metadata>
    <schema>QTIv2.1 Package</schema>
    <schemaversion>2.1</schemaversion>
  </metadata>
  <organizations/>
  <resources>
    <resource identifier="res_${testId}" type="imsqti_test_xmlv2p1" href="assessmentTest.xml">
      <file href="assessmentTest.xml"/>
      ${items.map((it) => `<dependency identifierref="res_${it.itemId}"/>`).join('\n      ')}
    </resource>
    ${resourceItemsXml}
  </resources>
</manifest>
`;

  return {
    manifestXml,
    assessmentTestXml,
    items: items.map(({ href, xml }) => ({ href, xml })),
  };
}

export async function buildQti21Zip(
  title: string,
  questions: QuestionRecord[],
  customPoints: Record<string, number> = {},
  structure?: QuizStructure,
): Promise<Blob> {
  const pkg = buildQti21PackageFiles(title, questions, customPoints, structure);
  const zip = new JSZip();
  zip.file('imsmanifest.xml', pkg.manifestXml);
  zip.file('assessmentTest.xml', pkg.assessmentTestXml);
  for (const item of pkg.items) {
    zip.file(item.href, item.xml);
  }
  return zip.generateAsync({ type: 'blob' });
}

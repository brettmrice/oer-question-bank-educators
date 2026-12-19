import { formatDisciplineName } from '@/lib/utils';
import type {
  AdaptiveDisciplineWeight,
  AdaptivePresetOption,
  AdaptiveQuizConfig,
  AdaptiveSnapshotProfile,
  ManifestData,
  PreBuiltQuizSummary,
} from '@/types/question';

export const ASCP_MLS_ADAPTIVE_ID = 'ascp_mls_adaptive_cat';
export const ASCP_MLT_ADAPTIVE_ID = 'ascp_mlt_adaptive_cat';

/**
 * Official ASCP BOC MLS content-area blueprint weights (MB strictly excluded).
 * UA (2-5%) and BF (3-5%) sum to 8%, centered in the 5-10% Urinalysis & Body Fluids band.
 */
export const ASCP_MLS_DISCIPLINE_WEIGHTS: AdaptiveDisciplineWeight[] = [
  { disciplineCode: 'BB', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'CH', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'HE', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'MI', targetPct: 19, minPct: 17, maxPct: 22 },
  { disciplineCode: 'IM', targetPct: 8, minPct: 5, maxPct: 10 },
  { disciplineCode: 'LO', targetPct: 8, minPct: 5, maxPct: 10 },
  { disciplineCode: 'BF', targetPct: 4, minPct: 3, maxPct: 5 },
  { disciplineCode: 'UA', targetPct: 4, minPct: 2, maxPct: 5 },
];

export const ASCP_MLS_ALLOWED_DISCIPLINES: string[] = ASCP_MLS_DISCIPLINE_WEIGHTS.map(
  (w) => w.disciplineCode,
);

export const ASCP_MLS_FIRST_HALF_DISCIPLINES: string[] = ['BB', 'CH', 'HE', 'MI'];

export function buildStandardPresets(shortLabel: string, fullLabel?: string): AdaptivePresetOption[] {
  return [
    {
      id: 'full',
      label: fullLabel ?? `Full ${shortLabel} (100 Qs)`,
      questionCount: 100,
      timeLimitMinutes: 150,
      description: `Full-length ${shortLabel} simulation (100 questions, 2h 30m).`,
    },
    {
      id: 'half',
      label: 'Half Mock (50 Qs)',
      questionCount: 50,
      timeLimitMinutes: 75,
      description: `Half-length adaptive simulation preserving ${shortLabel} blueprint proportions.`,
    },
    {
      id: 'quick',
      label: 'Quick Readiness (25 Qs)',
      questionCount: 25,
      timeLimitMinutes: 38,
      description: `Rapid adaptive readiness check preserving ${shortLabel} blueprint proportions.`,
    },
  ];
}

export const ASCP_MLS_PRESETS: AdaptivePresetOption[] = buildStandardPresets('ASCP MLS');

export function buildQlsPresets(): AdaptivePresetOption[] {
  return [
    {
      id: 'full',
      label: 'Full ASCP QLS (50 Qs)',
      questionCount: 50,
      timeLimitMinutes: 90,
      description: 'Full-length ASCP QLS simulation (50 questions, 1h 30m).',
    },
    {
      id: 'half',
      label: 'Half Mock (25 Qs)',
      questionCount: 25,
      timeLimitMinutes: 45,
      description: 'Half-length adaptive simulation preserving ASCP QLS blueprint proportions.',
    },
    {
      id: 'quick',
      label: 'Quick Readiness (15 Qs)',
      questionCount: 15,
      timeLimitMinutes: 27,
      description: 'Rapid adaptive readiness check preserving ASCP QLS blueprint proportions.',
    },
  ];
}

export const ASCP_MLS_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.08,
    UN: 0.26,
    AP: 0.4,
    AN: 0.26,
  },
  difficultyMu: 4.0,
  difficultySigma: 1.25,
};

export const ASCP_SPECIALIST_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.05,
    UN: 0.15,
    AP: 0.4,
    AN: 0.4,
  },
  difficultyMu: 5.0,
  difficultySigma: 1.25,
};

export const ASCP_CG_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.08,
    UN: 0.26,
    AP: 0.4,
    AN: 0.26,
  },
  difficultyMu: 3.2,
  difficultySigma: 1.15,
};

export const ASCP_SCYM_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.05,
    UN: 0.15,
    AP: 0.4,
    AN: 0.4,
  },
  difficultyMu: 3.8,
  difficultySigma: 1.15,
};

export const ASCP_QLS_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.08,
    UN: 0.26,
    AP: 0.4,
    AN: 0.26,
  },
  difficultyMu: 3.0,
  difficultySigma: 1.15,
};

/**
 * Official ASCP BOC MLT content-area blueprint weights (MB strictly excluded).
 * UA (2-5%) and BF (3-5%) sum to 8%, centered in the 5-10% Urinalysis & Body Fluids band.
 */
export const ASCP_MLT_DISCIPLINE_WEIGHTS: AdaptiveDisciplineWeight[] = [
  { disciplineCode: 'BB', targetPct: 17, minPct: 15, maxPct: 20 },
  { disciplineCode: 'CH', targetPct: 22, minPct: 20, maxPct: 25 },
  { disciplineCode: 'HE', targetPct: 22, minPct: 20, maxPct: 25 },
  { disciplineCode: 'MI', targetPct: 17, minPct: 15, maxPct: 20 },
  { disciplineCode: 'IM', targetPct: 7, minPct: 5, maxPct: 10 },
  { disciplineCode: 'LO', targetPct: 7, minPct: 5, maxPct: 10 },
  { disciplineCode: 'BF', targetPct: 4, minPct: 3, maxPct: 5 },
  { disciplineCode: 'UA', targetPct: 4, minPct: 2, maxPct: 5 },
];

export const ASCP_MLT_ALLOWED_DISCIPLINES: string[] = ASCP_MLT_DISCIPLINE_WEIGHTS.map(
  (w) => w.disciplineCode,
);

export const ASCP_MLT_FIRST_HALF_DISCIPLINES: string[] = ['BB', 'CH', 'HE', 'MI'];

export const ASCP_MLT_PRESETS: AdaptivePresetOption[] = buildStandardPresets('ASCP MLT');

export const ASCP_MLT_SNAPSHOT_PROFILE: AdaptiveSnapshotProfile = {
  bloomWeights: {
    RE: 0.26,
    UN: 0.4,
    AP: 0.26,
    AN: 0.08,
  },
  difficultyMu: 2.5,
  difficultySigma: 1.1,
};

interface AdaptiveBlueprintSpec {
  id: string;
  subsetKey: string;
  section: 'Generalist' | 'Scientist' | 'Specialist' | 'Qualification';
  guidelineCode: string;
  quotaDimension: 'discipline' | 'topic';
  shortLabel: string;
  title: string;
  description: string;
  cutDifficulty: number;
  passingScore: number;
  scaleSlope: number;
  allowedDisciplines: string[];
  firstHalfDisciplines?: string[];
  weights: AdaptiveDisciplineWeight[];
  presets: AdaptivePresetOption[];
  snapshotProfile: AdaptiveSnapshotProfile;
}

const SCIENTIST_AND_SPECIALIST_SPECS: AdaptiveBlueprintSpec[] = [
  // Scientist (5)
  {
    id: 'ascp_bb_adaptive_cat',
    subsetKey: 'ASCP-BB-CAT',
    section: 'Scientist',
    guidelineCode: 'BB',
    quotaDimension: 'topic',
    shortLabel: 'ASCP BB',
    title: 'BB | Scientist in Blood Banking',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC BB(ASCP) content guideline across Blood Products, Blood Group Systems, Immunology & Physiology, Serologic & Molecular Testing, Transfusion Practice, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['BB'],
    weights: [
      { disciplineCode: 'BB_01', label: 'Blood Products', romanNumeral: 'I', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'BB_02', label: 'Blood Group Systems', romanNumeral: 'II', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'BB_03', label: 'Immunology & Physiology', romanNumeral: 'III', targetPct: 15, minPct: 10, maxPct: 20 },
      { disciplineCode: 'BB_04', label: 'Serologic & Molecular Testing', romanNumeral: 'IV', targetPct: 22, minPct: 20, maxPct: 25 },
      { disciplineCode: 'BB_05', label: 'Transfusion Practice', romanNumeral: 'V', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'BB_06', label: 'Laboratory Operations', romanNumeral: 'VI', targetPct: 12, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP BB'),
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_c_adaptive_cat',
    subsetKey: 'ASCP-C-CAT',
    section: 'Scientist',
    guidelineCode: 'C',
    quotaDimension: 'topic',
    shortLabel: 'ASCP C',
    title: 'C | Scientist in Chemistry',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC C(ASCP) content guideline across General Chemistry, Proteins & Enzymes, Acid-Base/Blood Gases/Electrolytes, Special Chemistry, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['CH'],
    weights: [
      { disciplineCode: 'CH_01', label: 'General Chemistry', romanNumeral: 'I', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_02', label: 'Proteins & Enzymes', romanNumeral: 'II', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_03', label: 'Acid-Base, Blood Gases & Electrolytes', romanNumeral: 'III', targetPct: 20, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_04', label: 'Special Chemistry', romanNumeral: 'IV', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_05', label: 'Laboratory Operations', romanNumeral: 'V', targetPct: 17, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP C'),
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_cg_adaptive_cat',
    subsetKey: 'ASCP-CG-CAT',
    section: 'Scientist',
    guidelineCode: 'CG',
    quotaDimension: 'topic',
    shortLabel: 'ASCP CG',
    title: 'CG | Scientist in Cytogenetics',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC CG(ASCP) content guideline across Specimen Preparation/Culture/Harvest, Molecular Cytogenetic Testing, Chromosome Analysis & Imaging, and Laboratory Operations.',
    cutDifficulty: 3.0,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['CG'],
    weights: [
      { disciplineCode: 'CG_01', label: 'Specimen Preparation, Culture, and Harvest', romanNumeral: 'I', targetPct: 22, minPct: 20, maxPct: 25 },
      { disciplineCode: 'CG_02', label: 'Molecular Cytogenetic Testing', romanNumeral: 'II', targetPct: 19, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CG_03', label: 'Chromosome Analysis and Imaging', romanNumeral: 'III', targetPct: 47, minPct: 45, maxPct: 50 },
      { disciplineCode: 'CG_04', label: 'Laboratory Operations', romanNumeral: 'IV', targetPct: 12, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP CG'),
    snapshotProfile: ASCP_CG_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_h_adaptive_cat',
    subsetKey: 'ASCP-H-CAT',
    section: 'Scientist',
    guidelineCode: 'H',
    quotaDimension: 'topic',
    shortLabel: 'ASCP H',
    title: 'H | Scientist in Hematology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC H(ASCP) content guideline across Hematology Physiology, Disease States, Laboratory Testing, Hemostasis, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['HE'],
    weights: [
      { disciplineCode: 'HE_01', label: 'Hematology Physiology', romanNumeral: 'I', targetPct: 13, minPct: 10, maxPct: 15 },
      { disciplineCode: 'HE_02', label: 'Hematology Disease States', romanNumeral: 'II', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_03', label: 'Hematology Laboratory Testing', romanNumeral: 'III', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_04', label: 'Hemostasis', romanNumeral: 'IV', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_05', label: 'Laboratory Operations', romanNumeral: 'V', targetPct: 18, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP H'),
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_m_adaptive_cat',
    subsetKey: 'ASCP-M-CAT',
    section: 'Scientist',
    guidelineCode: 'M',
    quotaDimension: 'topic',
    shortLabel: 'ASCP M',
    title: 'M | Scientist in Microbiology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC M(ASCP) content guideline across Preanalytic Procedures, Bacteriology, Mycobacteriology/Virology/Parasitology/Mycology, Postanalytic Procedures, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['MI'],
    weights: [
      { disciplineCode: 'MI_01', label: 'Preanalytic Procedures', romanNumeral: 'I', targetPct: 12, minPct: 10, maxPct: 15 },
      { disciplineCode: 'MI_02', label: 'Analytic Procedures for Bacteriology', romanNumeral: 'II', targetPct: 48, minPct: 45, maxPct: 55 },
      {
        disciplineCode: 'MI_OTHER',
        label: 'Mycobacteriology, Virology, Parasitology & Mycology',
        romanNumeral: 'III',
        topicCodes: ['MI_03', 'MI_04', 'MI_05', 'MI_06'],
        targetPct: 22,
        minPct: 20,
        maxPct: 30,
      },
      { disciplineCode: 'MI_07', label: 'Postanalytic Procedures', romanNumeral: 'IV', targetPct: 7, minPct: 5, maxPct: 10 },
      { disciplineCode: 'MI_08', label: 'Laboratory Operations', romanNumeral: 'V', targetPct: 11, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP M'),
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_mb_adaptive_cat',
    subsetKey: 'ASCP-MB-CAT',
    section: 'Scientist',
    guidelineCode: 'MB',
    quotaDimension: 'topic',
    shortLabel: 'ASCP MB',
    title: 'MB | Scientist in Molecular Biology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC MB(ASCP) content guideline across Molecular Science, Molecular Techniques, Applications of Molecular Testing, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['MB'],
    weights: [
      { disciplineCode: 'MB_01', label: 'Molecular Science', romanNumeral: 'I', targetPct: 22, minPct: 20, maxPct: 25 },
      { disciplineCode: 'MB_02', label: 'Molecular Techniques', romanNumeral: 'II', targetPct: 33, minPct: 30, maxPct: 35 },
      { disciplineCode: 'MB_03', label: 'Applications of Molecular Testing', romanNumeral: 'III', targetPct: 28, minPct: 25, maxPct: 30 },
      { disciplineCode: 'MB_04', label: 'Laboratory Operations', romanNumeral: 'IV', targetPct: 17, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP MB'),
    snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
  },

  // Specialist (5)
  {
    id: 'ascp_sbb_adaptive_cat',
    subsetKey: 'ASCP-SBB-CAT',
    section: 'Specialist',
    guidelineCode: 'SBB',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SBB',
    title: 'SBB | Specialist in Blood Banking',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SBB(ASCP) content guideline, including specialist-only topics and Laboratory Administration.',
    cutDifficulty: 4.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['BB'],
    weights: [
      { disciplineCode: 'BB_01', label: 'Blood Products', romanNumeral: 'I', targetPct: 13, minPct: 10, maxPct: 15 },
      { disciplineCode: 'BB_02', label: 'Blood Group Systems', romanNumeral: 'II', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'BB_03', label: 'Immunology & Physiology', romanNumeral: 'III', targetPct: 20, minPct: 15, maxPct: 25 },
      { disciplineCode: 'BB_04', label: 'Serologic & Molecular Testing', romanNumeral: 'IV', targetPct: 22, minPct: 20, maxPct: 25 },
      { disciplineCode: 'BB_05', label: 'Transfusion Practice', romanNumeral: 'V', targetPct: 16, minPct: 15, maxPct: 20 },
      { disciplineCode: 'BB_06', label: 'Laboratory Operations & Administration', romanNumeral: 'VI', targetPct: 12, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP SBB'),
    snapshotProfile: ASCP_SPECIALIST_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_sc_adaptive_cat',
    subsetKey: 'ASCP-SC-CAT',
    section: 'Specialist',
    guidelineCode: 'SC',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SC',
    title: 'SC | Specialist in Chemistry',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SC(ASCP) content guideline, including specialist-only topics and Laboratory Administration.',
    cutDifficulty: 4.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['CH'],
    weights: [
      { disciplineCode: 'CH_01', label: 'General Chemistry', romanNumeral: 'I', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_02', label: 'Proteins & Enzymes', romanNumeral: 'II', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_03', label: 'Acid-Base, Blood Gases & Electrolytes', romanNumeral: 'III', targetPct: 20, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_04', label: 'Special Chemistry', romanNumeral: 'IV', targetPct: 21, minPct: 15, maxPct: 25 },
      { disciplineCode: 'CH_05', label: 'Laboratory Operations & Administration', romanNumeral: 'V', targetPct: 17, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP SC'),
    snapshotProfile: ASCP_SPECIALIST_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_scym_adaptive_cat',
    subsetKey: 'ASCP-SCYM-CAT',
    section: 'Specialist',
    guidelineCode: 'SCYM',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SCYM',
    title: 'SCYM | Specialist in Cytometry',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SCYM(ASCP) content guideline across Instrumentation, Panel/Experiment Design, Applications, Data, and Laboratory Operations.',
    cutDifficulty: 3.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['CYM'],
    weights: [
      { disciplineCode: 'CYM_01', label: 'Instrumentation', romanNumeral: 'I', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'CYM_02', label: 'Panel/Experiment Design', romanNumeral: 'II', targetPct: 27, minPct: 25, maxPct: 30 },
      { disciplineCode: 'CYM_03', label: 'Applications', romanNumeral: 'III', targetPct: 27, minPct: 25, maxPct: 30 },
      { disciplineCode: 'CYM_04', label: 'Data', romanNumeral: 'IV', targetPct: 17, minPct: 15, maxPct: 20 },
      { disciplineCode: 'CYM_05', label: 'Laboratory Operations', romanNumeral: 'V', targetPct: 12, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP SCYM'),
    snapshotProfile: ASCP_SCYM_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_sh_adaptive_cat',
    subsetKey: 'ASCP-SH-CAT',
    section: 'Specialist',
    guidelineCode: 'SH',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SH',
    title: 'SH | Specialist in Hematology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SH(ASCP) content guideline, including specialist-only topics and Laboratory Administration.',
    cutDifficulty: 4.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['HE'],
    weights: [
      { disciplineCode: 'HE_01', label: 'Hematology Physiology', romanNumeral: 'I', targetPct: 13, minPct: 10, maxPct: 15 },
      { disciplineCode: 'HE_02', label: 'Hematology Disease States', romanNumeral: 'II', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_03', label: 'Hematology Laboratory Testing', romanNumeral: 'III', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_04', label: 'Hemostasis', romanNumeral: 'IV', targetPct: 23, minPct: 20, maxPct: 25 },
      { disciplineCode: 'HE_05', label: 'Laboratory Operations & Administration', romanNumeral: 'V', targetPct: 18, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP SH'),
    snapshotProfile: ASCP_SPECIALIST_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_sm_adaptive_cat',
    subsetKey: 'ASCP-SM-CAT',
    section: 'Specialist',
    guidelineCode: 'SM',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SM',
    title: 'SM | Specialist in Microbiology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SM(ASCP) content guideline, including specialist-only susceptibility/pathogen topics and Laboratory Administration.',
    cutDifficulty: 4.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['MI'],
    weights: [
      { disciplineCode: 'MI_01', label: 'Preanalytic Procedures', romanNumeral: 'I', targetPct: 8, minPct: 5, maxPct: 10 },
      { disciplineCode: 'MI_02', label: 'Analytic Procedures for Bacteriology', romanNumeral: 'II', targetPct: 36, minPct: 30, maxPct: 40 },
      {
        disciplineCode: 'MI_OTHER',
        label: 'Mycobacteriology, Virology, Parasitology & Mycology',
        romanNumeral: 'III',
        topicCodes: ['MI_03', 'MI_04', 'MI_05', 'MI_06'],
        targetPct: 35,
        minPct: 25,
        maxPct: 35,
      },
      { disciplineCode: 'MI_07', label: 'Postanalytic Procedures', romanNumeral: 'IV', targetPct: 8, minPct: 5, maxPct: 10 },
      { disciplineCode: 'MI_08', label: 'Laboratory Operations & Administration', romanNumeral: 'V', targetPct: 13, minPct: 10, maxPct: 15 },
    ],
    presets: buildStandardPresets('ASCP SM'),
    snapshotProfile: ASCP_SPECIALIST_SNAPSHOT_PROFILE,
  },
  {
    id: 'ascp_smb_adaptive_cat',
    subsetKey: 'ASCP-SMB-CAT',
    section: 'Specialist',
    guidelineCode: 'SMB',
    quotaDimension: 'topic',
    shortLabel: 'ASCP SMB',
    title: 'SMB | Specialist in Molecular Biology',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC SMB(ASCP) content guideline, including Laboratory Administration.',
    cutDifficulty: 4.5,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['MB'],
    weights: [
      { disciplineCode: 'MB_01', label: 'Molecular Science', romanNumeral: 'I', targetPct: 10, minPct: 5, maxPct: 10 },
      { disciplineCode: 'MB_02', label: 'Molecular Techniques', romanNumeral: 'II', targetPct: 35, minPct: 30, maxPct: 35 },
      { disciplineCode: 'MB_03', label: 'Applications of Molecular Testing', romanNumeral: 'III', targetPct: 35, minPct: 30, maxPct: 35 },
      { disciplineCode: 'MB_04', label: 'Laboratory Operations & Administration', romanNumeral: 'IV', targetPct: 20, minPct: 15, maxPct: 20 },
    ],
    presets: buildStandardPresets('ASCP SMB'),
    snapshotProfile: ASCP_SPECIALIST_SNAPSHOT_PROFILE,
  },

  // Qualification (1)
  {
    id: 'ascp_qls_adaptive_cat',
    subsetKey: 'ASCP-QLS-CAT',
    section: 'Qualification',
    guidelineCode: 'QLS',
    quotaDimension: 'topic',
    shortLabel: 'ASCP QLS',
    title: 'QLS | Qualification in Laboratory Safety',
    description:
      'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP BOC QLS(ASCP) 50-question content guideline across Management, General Safety, Chemical Safety, Biohazard Control, and Physical Environment.',
    cutDifficulty: 3.0,
    passingScore: 400,
    scaleSlope: 100,
    allowedDisciplines: ['QLS'],
    weights: [
      { disciplineCode: 'QLS_01', label: 'Management', romanNumeral: 'I', targetPct: 20, minPct: 18, maxPct: 22 },
      { disciplineCode: 'QLS_02', label: 'General Safety', romanNumeral: 'II', targetPct: 20, minPct: 18, maxPct: 22 },
      { disciplineCode: 'QLS_03', label: 'Chemical Safety', romanNumeral: 'III', targetPct: 20, minPct: 18, maxPct: 22 },
      { disciplineCode: 'QLS_04', label: 'Biohazard Control', romanNumeral: 'IV', targetPct: 20, minPct: 18, maxPct: 22 },
      { disciplineCode: 'QLS_05', label: 'Physical Environment', romanNumeral: 'V', targetPct: 20, minPct: 18, maxPct: 22 },
    ],
    presets: buildQlsPresets(),
    snapshotProfile: ASCP_QLS_SNAPSHOT_PROFILE,
  },
];

export function isAdaptivePrebuilt(
  item: Pick<PreBuiltQuizSummary, 'kind' | 'adaptiveConfig'> | null | undefined,
): boolean {
  return Boolean(item && (item.kind === 'adaptive' || item.adaptiveConfig));
}

export function buildAdaptiveBucketMap(
  cfg: Pick<AdaptiveQuizConfig, 'quotaDimension' | 'disciplineWeights'>,
): Record<string, string> | undefined {
  if (cfg.quotaDimension !== 'topic') return undefined;
  const map: Record<string, string> = {};
  for (const w of cfg.disciplineWeights) {
    if (w.topicCodes && w.topicCodes.length > 0) {
      for (const tc of w.topicCodes) {
        map[tc] = w.disciplineCode;
      }
    } else {
      map[w.disciplineCode] = w.disciplineCode;
    }
  }
  return map;
}

export function formatAdaptiveBucketLabel(
  code: string,
  weights?: ReadonlyArray<AdaptiveDisciplineWeight>,
): string {
  const match = weights?.find((w) => w.disciplineCode === code);
  if (match?.label) return match.label;
  return formatDisciplineName(code);
}

interface PoolSummary {
  poolQuestionCount: number;
  shardCount: number;
  disciplineCounts: Record<string, number>;
  bloomCounts: Record<string, number>;
  avgDifficulty: number;
  activeWeights: AdaptiveDisciplineWeight[];
}

function summarizeGuidelinePool(
  manifest: ManifestData,
  allowedDisciplines: string[],
  guidelineCode: string,
  quotaDimension: 'discipline' | 'topic',
  weights: AdaptiveDisciplineWeight[],
): PoolSummary {
  const allowedSet = new Set(allowedDisciplines);
  const bucketMap =
    quotaDimension === 'topic'
      ? buildAdaptiveBucketMap({ quotaDimension, disciplineWeights: weights })
      : undefined;

  const disciplineCounts: Record<string, number> = {};
  const bloomCounts: Record<string, number> = {};
  let poolQuestionCount = 0;
  let shardCount = 0;
  let weightedDiffSum = 0;

  for (const shard of manifest.shards) {
    if (!allowedSet.has(shard.disciplineCode)) continue;

    const gStats = shard.guidelineStats?.[guidelineCode];
    const gHistCount = shard.guidelineHistogram?.[guidelineCode];
    const hasGuidelineMeta = Boolean(shard.guidelineStats || shard.guidelineHistogram);

    const shardQCount = gStats
      ? gStats.questionCount
      : gHistCount !== undefined
        ? gHistCount
        : hasGuidelineMeta
          ? 0
          : shard.questionCount;

    if (shardQCount <= 0) continue;

    shardCount += 1;
    poolQuestionCount += shardQCount;

    const bucketKey =
      quotaDimension === 'topic'
        ? (bucketMap?.[shard.topicCode] ?? shard.topicCode)
        : shard.disciplineCode;
    disciplineCounts[bucketKey] = (disciplineCounts[bucketKey] ?? 0) + shardQCount;

    const bloomHist = gStats?.bloomHistogram ?? shard.bloomHistogram ?? {};
    for (const [bloom, count] of Object.entries(bloomHist)) {
      bloomCounts[bloom] = (bloomCounts[bloom] ?? 0) + count;
    }

    const diffHist = gStats?.difficultyHistogram ?? shard.difficultyHistogram ?? {};
    for (const [diffStr, count] of Object.entries(diffHist)) {
      const diff = Number(diffStr);
      if (Number.isFinite(diff) && count > 0) {
        weightedDiffSum += diff * count;
      }
    }
  }

  const avgDifficulty =
    poolQuestionCount > 0 ? Math.round((weightedDiffSum / poolQuestionCount) * 100) / 100 : 3.5;

  const activeWeights = weights.filter((w) => (disciplineCounts[w.disciplineCode] ?? 0) > 0);

  return {
    poolQuestionCount,
    shardCount,
    disciplineCounts,
    bloomCounts,
    avgDifficulty,
    activeWeights,
  };
}

function buildPrebuiltFromSpec(manifest: ManifestData, spec: AdaptiveBlueprintSpec): PreBuiltQuizSummary | null {
  const summary = summarizeGuidelinePool(
    manifest,
    spec.allowedDisciplines,
    spec.guidelineCode,
    spec.quotaDimension,
    spec.weights,
  );
  if (summary.shardCount === 0 || summary.poolQuestionCount === 0) {
    return null;
  }

  const activeBuckets = summary.activeWeights.map((w) => w.disciplineCode);
  const activeDisciplines =
    spec.quotaDimension === 'discipline' ? activeBuckets : spec.allowedDisciplines;
  const defaultPreset = spec.presets.find((p) => p.id === 'full') ?? spec.presets[0];

  return {
    id: spec.id,
    subsetKey: spec.subsetKey,
    section: spec.section,
    kind: 'adaptive',
    title: spec.title,
    description: spec.description,
    author: 'MLS OER Core Collection',
    institution: 'Augusta University',
    license: 'CC0-1.0',
    tags: ['Pre-Built', 'ASCP BOC', 'Adaptive', spec.guidelineCode],
    questionIds: [],
    questionCount: defaultPreset?.questionCount ?? 100,
    disciplineCounts: summary.disciplineCounts,
    bloomCounts: summary.bloomCounts,
    avgDifficulty: summary.avgDifficulty,
    estimatedMinutes: defaultPreset?.timeLimitMinutes ?? 150,
    adaptiveConfig: {
      engine: 'rasch-1pl-eap',
      shortLabel: spec.shortLabel,
      guidelineCode: spec.guidelineCode,
      quotaDimension: spec.quotaDimension,
      cutDifficulty: spec.cutDifficulty,
      passingScore: spec.passingScore,
      scaleSlope: spec.scaleSlope,
      allowedDisciplines: activeDisciplines,
      firstHalfDisciplines: spec.firstHalfDisciplines?.filter((d) =>
        activeDisciplines.includes(d),
      ),
      disciplineWeights: summary.activeWeights,
      presets: spec.presets,
      defaultPresetId: 'full',
      defaultMode: 'exam',
      topKRandomization: 8,
      poolQuestionCount: summary.poolQuestionCount,
      shardCount: summary.shardCount,
      snapshotProfile: spec.snapshotProfile,
    },
  };
}

export function buildBuiltinAdaptivePrebuilts(manifest: ManifestData): PreBuiltQuizSummary[] {
  const generalistSpecs: AdaptiveBlueprintSpec[] = [
    {
      id: ASCP_MLS_ADAPTIVE_ID,
      subsetKey: 'ASCP-MLS-CAT',
      section: 'Generalist',
      guidelineCode: 'MLS',
      quotaDimension: 'discipline',
      shortLabel: 'ASCP MLS',
      title: 'MLS | Medical Laboratory Scientist',
      description:
        'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP MLS content blueprint across Blood Banking, Chemistry, Hematology, Microbiology, Immunology, Lab Operations, Urinalysis, and Body Fluids (Molecular Biology excluded).',
      cutDifficulty: 3.5,
      passingScore: 400,
      scaleSlope: 100,
      allowedDisciplines: ASCP_MLS_ALLOWED_DISCIPLINES,
      firstHalfDisciplines: ASCP_MLS_FIRST_HALF_DISCIPLINES,
      weights: ASCP_MLS_DISCIPLINE_WEIGHTS,
      presets: ASCP_MLS_PRESETS,
      snapshotProfile: ASCP_MLS_SNAPSHOT_PROFILE,
    },
    {
      id: ASCP_MLT_ADAPTIVE_ID,
      subsetKey: 'ASCP-MLT-CAT',
      section: 'Generalist',
      guidelineCode: 'MLT',
      quotaDimension: 'discipline',
      shortLabel: 'ASCP MLT',
      title: 'MLT | Medical Laboratory Technician',
      description:
        'Computerized Adaptive Testing (Rasch 1PL-IRT / Bayesian EAP) aligned to the official ASCP MLT content blueprint across Blood Banking, Chemistry, Hematology, Microbiology, Immunology, Lab Operations, Urinalysis, and Body Fluids (Molecular Biology excluded).',
      cutDifficulty: 2.5,
      passingScore: 400,
      scaleSlope: 115,
      allowedDisciplines: ASCP_MLT_ALLOWED_DISCIPLINES,
      firstHalfDisciplines: ASCP_MLT_FIRST_HALF_DISCIPLINES,
      weights: ASCP_MLT_DISCIPLINE_WEIGHTS,
      presets: ASCP_MLT_PRESETS,
      snapshotProfile: ASCP_MLT_SNAPSHOT_PROFILE,
    },
  ];

  const allSpecs = [...generalistSpecs, ...SCIENTIST_AND_SPECIALIST_SPECS];
  const results: PreBuiltQuizSummary[] = [];
  for (const spec of allSpecs) {
    const built = buildPrebuiltFromSpec(manifest, spec);
    if (built) results.push(built);
  }
  return results;
}

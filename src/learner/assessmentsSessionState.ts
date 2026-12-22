import type { CustomBuildGroup } from '@/lib/learnerAssessmentBuilder';
import type { AdaptiveMode, QuestionRecord } from '@/types/question';

export type QuestionCountChoice = 25 | 50 | 75 | 100 | 'endless';
export type CustomBuildStep = 'build' | 'configure';

export interface SearchPreview {
  query: string;
  questions: QuestionRecord[];
  matchSource: 'semantic' | 'lexical';
  elapsedSeconds: number | null;
}

export interface ManagedCustomBuildGroup extends CustomBuildGroup {
  weightPct: number;
  poolQuestions: QuestionRecord[];
  excludedCerts: string[];
  isRefining: boolean;
}

export interface PrebuiltsSessionState {
  selectedCertId: string;
  activeCertSection: string;
  lastSelectedBySection: Record<string, string>;
  excludedByCert: Record<string, string[]>;
  selectedQuestionCount: QuestionCountChoice;
  selectedDeliveryMode: AdaptiveMode;
}

export interface CustomBuildSessionState {
  step: CustomBuildStep;
  buildTitle: string;
  query: string;
  searchMode: 'lexical' | 'semantic';
  showSearchedStatus: boolean;
  searchError: string | null;
  preview: SearchPreview | null;
  excludedPreviewCerts: string[];
  groups: ManagedCustomBuildGroup[];
  shuffleAll: boolean;
  selectedQuestionCount: QuestionCountChoice;
  deliveryMode: 'tutor' | 'exam';
}

export interface AssessmentsSessionState {
  subView: 'prebuilts' | 'custom';
  prebuilts: PrebuiltsSessionState;
  customBuild: CustomBuildSessionState;
}

export function createInitialPrebuiltsSessionState(): PrebuiltsSessionState {
  return {
    selectedCertId: '',
    activeCertSection: 'Generalist',
    lastSelectedBySection: {},
    excludedByCert: {},
    selectedQuestionCount: 100,
    selectedDeliveryMode: 'exam',
  };
}

export function createInitialCustomBuildSessionState(): CustomBuildSessionState {
  return {
    step: 'build',
    buildTitle: 'Custom Build',
    query: '',
    searchMode: 'lexical',
    showSearchedStatus: false,
    searchError: null,
    preview: null,
    excludedPreviewCerts: [],
    groups: [],
    shuffleAll: true,
    selectedQuestionCount: 100,
    deliveryMode: 'tutor',
  };
}

export function createInitialAssessmentsSessionState(): AssessmentsSessionState {
  return {
    subView: 'prebuilts',
    prebuilts: createInitialPrebuiltsSessionState(),
    customBuild: createInitialCustomBuildSessionState(),
  };
}

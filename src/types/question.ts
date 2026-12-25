export interface AssetMeta {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BlueprintWeight {
  track: string;
  rawLabel: string;
  rawValue: string;
  minPct: number | null;
  maxPct: number | null;
}

export interface DisciplineManifest {
  disciplineCode: string;
  disciplineName: string;
  blueprintWeights: Record<string, BlueprintWeight>;
  totalMappedTopics: number;
  level2Topics: Record<string, Record<string, string[]>>;
  level2TopicsByGuideline?: Record<string, Record<string, Record<string, string[]>>>;
}

export interface GuidelineShardStats {
  questionCount: number;
  bloomHistogram: Record<string, number>;
  difficultyHistogram: Record<string, number>;
}

export interface ShardManifest {
  shardId: string;
  topicCode: string;
  topicName: string;
  disciplineCode: string;
  disciplineName: string;
  questionCount: number;
  parquet: AssetMeta;
  vectors: AssetMeta;
  vectorsGzip?: AssetMeta;
  ids: AssetMeta;
  bloomHistogram: Record<string, number>;
  difficultyHistogram: Record<string, number>;
  questionTypeHistogram: Record<string, number>;
  guidelineHistogram?: Record<string, number>;
  guidelineStats?: Record<string, GuidelineShardStats>;
  topKeywords: string[];
}

export interface ManifestData {
  version: string;
  generatedAt: string;
  license: string;
  partialTopicsFilter?: string[] | null;
  totalQuestions: number;
  questionsWithSiblings: number;
  similarityThreshold: number;
  embeddingModel: string;
  sourceEmbeddingModel: string;
  embeddingDim: number;
  vectorQuantization: string;
  centroids: AssetMeta & {
    dtype: string;
    dim: number;
    shardOrder: string[];
  };
  prebuiltCatalog: AssetMeta & {
    count: number;
  };
  vocabulary?: AssetMeta & {
    count: number;
  };
  questionIndex?: AssetMeta & {
    count: number;
  };
  disciplines: Record<string, DisciplineManifest>;
  shards: ShardManifest[];
  guidelines?: string[];
  subsetTags: string[];
  parseSummary: Record<string, number>;
}

export type AdaptiveMode = 'exam' | 'tutor';
export type AdaptivePresetId = 'full' | 'half' | 'quick';
export type PassFailBand =
  | 'clear_pass'
  | 'borderline_pass'
  | 'borderline_fail'
  | 'clear_fail';

export interface AdaptivePresetOption {
  id: AdaptivePresetId;
  label: string;
  questionCount: number;
  timeLimitMinutes: number;
  description: string;
}

export interface AdaptiveDisciplineWeight {
  disciplineCode: string;
  label?: string;
  romanNumeral?: string;
  topicCodes?: string[];
  targetPct: number;
  minPct: number;
  maxPct: number;
}

export interface AdaptiveSnapshotProfile {
  bloomWeights: Record<string, number>;
  difficultyMu: number;
  difficultySigma: number;
}

export interface AdaptivePoolScopeFilter {
  topicCodes?: string[];
  ascpSubtopic?: string;
  leafTopic?: string;
  ascpPathPrefix?: string;
}

export interface AdaptiveQuizConfig {
  engine: 'rasch-1pl-eap' | 'irt-2pl-eap';
  shortLabel?: string;
  guidelineCode?: string;
  quotaDimension?: 'discipline' | 'topic';
  cutDifficulty: number;
  passingScore: number;
  scaleSlope: number;
  allowedDisciplines: string[];
  firstHalfDisciplines?: string[];
  disciplineWeights: AdaptiveDisciplineWeight[];
  presets: AdaptivePresetOption[];
  defaultPresetId: AdaptivePresetId;
  defaultMode: AdaptiveMode;
  topKRandomization: number;
  poolQuestionCount: number;
  shardCount: number;
  snapshotProfile?: AdaptiveSnapshotProfile;
  scopeFilter?: AdaptivePoolScopeFilter;
}

export interface PreBuiltQuizSummary {
  id: string;
  subsetKey?: string;
  section?: string;
  kind?: 'static' | 'adaptive';
  title: string;
  description: string;
  author: string;
  institution?: string;
  license: string;
  tags: string[];
  questionIds: string[];
  questionCount: number;
  disciplineCounts: Record<string, number>;
  bloomCounts: Record<string, number>;
  avgDifficulty: number;
  estimatedMinutes: number;
  customPoints?: Record<string, number>;
  structure?: unknown;
  adaptiveConfig?: AdaptiveQuizConfig;
}

export interface QuestionOption {
  label: string;
  text: string;
  weight: number;
  feedback: string;
}

export interface QuestionRecord {
  id: string;
  displayId: string;
  disciplineCode: string;
  disciplineName: string;
  topicCode: string;
  topicName: string;
  taxonomicCode: string;
  ascpSubtopic: string;
  leafTopic: string;
  ascpPath: string;
  guidelines?: string[];
  subsetTags: string[];
  bloomLevel: 'RE' | 'UN' | 'AP' | 'AN' | string;
  difficulty: number;
  difficultyRationale: string;
  questionType: string;
  objective: string;
  questionText: string;
  options: QuestionOption[];
  hint: string;
  similarIds: string[];
  sourceFiles: string[];
}

export type SortOption =
  | 'difficulty_asc'
  | 'difficulty_desc'
  | 'bloom_asc'
  | 'bloom_desc'
  | 'topic_asc'
  | 'topic_desc'
  | 'empirical_hardest'
  | 'empirical_easiest'
  | 'discrimination_asc';

export type MarkFilterTag = 'good' | 'bad' | 'notes' | 'unmarked';

export interface BenchmarkQueryConstraint {
  includeIds?: string[];
  sortOrderIds?: string[];
}

export interface MarkQueryConstraint {
  includeIds?: string[];
  includeUnmarked?: boolean;
  allMarkedIds?: string[];
  excludeIds?: string[];
}

export interface FilterState {
  disciplines: string[];
  topicCodes: string[];
  subtopics: string[];
  leafTopics: string[];
  ascpPaths: string[];
  bloomLevels: string[];
  difficultyMin: number;
  difficultyMax: number;
  guidelines: string[];
  subsetTags: string[];
  questionTypes: string[];
  marks: MarkFilterTag[];
  markConstraint?: MarkQueryConstraint;
  empiricalDifficulty?: Array<'easy' | 'moderate' | 'hard'>;
  discriminationFlags?: Array<'review' | 'fair' | 'good'>;
  benchmarkConstraint?: BenchmarkQueryConstraint;
  keyword: string;
  sortBy: SortOption;
  page: number;
  pageSize: number;
}

export interface SubtopicFacet {
  ascpSubtopic: string;
  leafTopic: string;
  count: number;
}

export interface AscpPathFacet {
  topicCode: string;
  ascpPath: string;
  count: number;
}

export const DEFAULT_FILTERS: FilterState = {
  disciplines: [],
  topicCodes: [],
  subtopics: [],
  leafTopics: [],
  ascpPaths: [],
  bloomLevels: [],
  difficultyMin: 1,
  difficultyMax: 10,
  guidelines: [],
  subsetTags: [],
  questionTypes: [],
  marks: [],
  empiricalDifficulty: [],
  discriminationFlags: [],
  keyword: '',
  sortBy: 'difficulty_asc',
  page: 1,
  pageSize: 25,
};

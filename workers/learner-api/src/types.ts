export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerExportedHandler<E> {
  fetch(request: Request, env: E, ctx?: ExecutionContextLike): Promise<Response>;
}

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface LearnerApiEnv {
  DB: D1DatabaseLike;
  /** Optional physically isolated D1 database for anonymous interaction research telemetry. */
  TELEMETRY_DB?: D1DatabaseLike;
  /** Optional Bearer token protecting GET /api/telemetry/export. */
  TELEMETRY_EXPORT_TOKEN?: string;
  /** Optional Bearer token protecting GET /api/telemetry/impact-summary (falls back to TELEMETRY_EXPORT_TOKEN). */
  IMPACT_SUMMARY_TOKEN?: string;
  /** Optional private GitHub repository (owner/repo) storing exported telemetry snapshots. */
  TELEMETRY_DATASET_REPO?: string;
  /** Optional fine-grained GitHub token with Administration:write (or repo collaborator) access. */
  TELEMETRY_REPO_TOKEN?: string;
  ALLOWED_ORIGINS?: string;
  EDUCATOR_EMAIL_ALLOWLIST?: string;
  EDUCATOR_AUTO_ALLOW_EDU?: string;
  EDUCATOR_REQUIRE_APPROVAL?: string;
  ALLOW_NON_INSTITUTIONAL_LEARNERS?: string;
  REQUIRE_TIMED_ATTEMPT_START?: string;
  BENCHMARK_DEDUP_SALT?: string;
  MIN_BENCHMARK_SAMPLE?: string;
  TRUST_CLOUDFRONT_VIEWER_IP?: string;
  CLOUDFRONT_ORIGIN_SECRET?: string;
  API_IP_RATE_LIMIT?: string;
  AUTH_VERIFY_RATE_LIMIT?: string;
  RATE_LIMITER?: RateLimiterBinding;
  RATE_LIMITER_API_IP?: RateLimiterBinding;
  RATE_LIMITER_AUTH?: RateLimiterBinding;
  RATE_LIMITER_WRITE?: RateLimiterBinding;
  RATE_LIMITER_MODERATE?: RateLimiterBinding;
  RATE_LIMITER_SENSITIVE?: RateLimiterBinding;
}

export interface VerifiedGitHubUser {
  githubId: number;
  githubLogin: string;
  displayName: string | null;
  verifiedEmails: string[];
  isInstitutionalLearner: boolean;
  isVerifiedEducator: boolean;
  educatorEmail: string | null;
}

export interface AttemptItemPayload {
  questionId: string;
  disciplineCode: string;
  topicCode: string;
  guidelineCode?: string;
  selectedOption: string | null;
  correctOption?: string;
  isCorrect: boolean | null;
  timeSpentMs?: number;
}

export interface AttemptUpsertBody {
  id?: string;
  kind: 'fixed' | 'adaptive';
  sourceType: 'assigned' | 'prebuilt' | 'custom' | 'adaptive';
  sourceId?: string | null;
  assignmentId?: string | null;
  title: string;
  mode: 'tutor' | 'exam';
  status: 'in_progress' | 'completed';
  totalQuestions: number;
  correctCount: number;
  scorePct?: number | null;
  adaptiveScore?: number | null;
  adaptiveTheta?: number | null;
  elapsedSeconds?: number;
  startedAt: string;
  completedAt?: string | null;
  updatedAt?: string;
  payload: Record<string, unknown>;
  items?: AttemptItemPayload[];
}

export type AssignmentAnswerKeyMap = Record<string, string>;

export interface GradedSummary {
  totalQuestions: number;
  correctCount: number;
  scorePct: number | null;
}

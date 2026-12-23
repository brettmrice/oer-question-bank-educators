import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Input } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import type { QuestionMasteryRecord } from '@/lib/db';
import { querySemanticCandidates } from '@/lib/duckdb';
import {
  computeHybridRrfRanking,
  extractClinicalQueryTokens,
} from '@/lib/hybridRanker';
import {
  assembleCustomBuildQuestionIds,
  computeCustomBuildDeliverySummary,
  distributeEvenGroupWeights,
  rebalanceCustomGroupWeightsOnChange,
  scaleCustomGroupWeightsOnAdd,
  scaleCustomGroupWeightsOnRemove,
} from '@/lib/learnerAssessmentBuilder';
import {
  createInitialCustomBuildSessionState,
  type CustomBuildSessionState,
  type ManagedCustomBuildGroup,
  type QuestionCountChoice,
  type SearchPreview,
} from '@/learner/assessmentsSessionState';
import {
  cancelActiveDownloads,
  downloadAndActivateShards,
  runHybridSemanticSearch,
  type SemanticDownloadSnapshot,
} from '@/lib/semanticClient';
import { getAutoUnlockCachedShardIds } from '@/lib/shardCache';
import { cn, formatBytes } from '@/lib/utils';
import { DEFAULT_FILTERS, type ManifestData, type QuestionRecord } from '@/types/question';

export type { QuestionCountChoice };

const APPROX_MODEL_BYTES = 33 * 1024 * 1024;
const QUESTION_COUNT_OPTIONS: ReadonlyArray<QuestionCountChoice> = [25, 50, 75, 100, 'endless'];
const EMPTY_QUESTIONS: QuestionRecord[] = [];

type CertSection = 'Scientist' | 'Specialist' | 'Qualification';
const CERT_SECTION_ORDER: ReadonlyArray<CertSection> = ['Scientist', 'Specialist', 'Qualification'];
const CANONICAL_SECTION_CERTS: Record<CertSection, ReadonlyArray<string>> = {
  Scientist: ['BB', 'BF', 'C', 'CG', 'H', 'IM', 'LO', 'M', 'MB', 'UA'],
  Specialist: ['SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB'],
  Qualification: ['QLS'],
};
const SCIENTIST_CERTS = new Set(['BB', 'C', 'CG', 'H', 'M', 'MB']);
const SPECIALIST_CERTS = new Set(['SBB', 'SC', 'SCYM', 'SH', 'SM', 'SMB']);
const QUALIFICATION_CERTS = new Set(['QLS']);
const DISCIPLINE_TO_CERT_FALLBACK: Record<string, string> = {
  BB: 'BB',
  CH: 'C',
  HE: 'H',
  MI: 'M',
  MB: 'MB',
  CG: 'CG',
  BF: 'BF',
  IM: 'IM',
  LO: 'LO',
  UA: 'UA',
  CYM: 'SCYM',
  QLS: 'QLS',
};

const CERT_FULL_NAMES: Record<string, string> = {
  BB: 'Blood Banking',
  C: 'Chemistry',
  CG: 'Cytogenetics',
  H: 'Hematology',
  M: 'Microbiology',
  MB: 'Molecular Biology',
  SBB: 'Blood Banking',
  SC: 'Chemistry',
  SCYM: 'Cytometry',
  SH: 'Hematology',
  SM: 'Microbiology',
  SMB: 'Molecular Biology',
  QLS: 'Laboratory Safety',
  BF: 'Body Fluids',
  IM: 'Immunology',
  LO: 'Laboratory Operations',
  UA: 'Urinalysis',
};

export interface CustomBuildLaunchPayload {
  title: string;
  mode: 'tutor' | 'exam';
  timeLimitSeconds: number | null;
  questionIds: string[];
  endless?: boolean;
}

export interface ExitedCustomBuildPrompt {
  title: string;
  savedToHistory: boolean;
}

export interface CustomBuildPanelProps {
  manifest: ManifestData | null;
  mastery: QuestionMasteryRecord[];
  sessionState?: CustomBuildSessionState;
  onSessionStateChange?: React.Dispatch<React.SetStateAction<CustomBuildSessionState>>;
  isLaunching?: boolean;
  onLaunchCustomBuild: (payload: CustomBuildLaunchPayload) => Promise<void> | void;
  exitedCustomBuild?: ExitedCustomBuildPrompt | null;
  onEditExistingCustomBuild?: () => void;
  onStartNewCustomBuild?: () => Promise<void> | void;
}

type CertPillRow = {
  section: CertSection;
  items: Array<{ code: string; count: number }>;
};

function computeEffectiveExcludedSet(
  visibleCodes: string[],
  excludedCerts: string[],
): Set<string> {
  const raw = new Set(excludedCerts);
  if (visibleCodes.length > 0 && visibleCodes.every((code) => raw.has(code))) {
    return new Set<string>();
  }
  return raw;
}

function toggleCertInList(
  code: string,
  visibleCodes: string[],
  excludedSet: ReadonlySet<string>,
  prev: string[],
): string[] {
  if (excludedSet.has(code)) {
    return prev.filter((c) => c !== code);
  }
  const remaining = visibleCodes.filter((c) => c !== code && !excludedSet.has(c)).length;
  if (remaining === 0) return prev;
  return prev.includes(code) ? prev : [...prev, code];
}

function toggleRowInList(
  section: CertSection,
  rows: CertPillRow[],
  visibleCodes: string[],
  excludedSet: ReadonlySet<string>,
  prev: string[],
): string[] {
  const row = rows.find((r) => r.section === section);
  if (!row || row.items.length === 0) return prev;
  const rowCodes = row.items.filter((item) => item.count > 0).map((item) => item.code);
  if (rowCodes.length === 0) return prev;
  const rowCodeSet = new Set(rowCodes);
  const allExcluded = rowCodes.every((c) => excludedSet.has(c));
  if (allExcluded) {
    return prev.filter((c) => !rowCodeSet.has(c));
  }
  const hasActiveOutside = visibleCodes.some(
    (c) => !rowCodeSet.has(c) && !excludedSet.has(c),
  );
  if (!hasActiveOutside) return prev;
  const next = new Set(prev);
  for (const c of rowCodes) next.add(c);
  return Array.from(next);
}

function CertPillRows({
  rows,
  excludedSet,
  isSearching = false,
  displayCounts,
  onToggleCert,
  onToggleRow,
}: {
  rows: CertPillRow[];
  excludedSet: ReadonlySet<string>;
  isSearching?: boolean;
  displayCounts?: ReadonlyMap<string, number>;
  onToggleCert: (code: string) => void;
  onToggleRow: (section: CertSection) => void;
}): React.ReactElement {
  return (
    <div className="space-y-1.5">
      {rows.map((row) => {
        const rowHasAnyCount = row.items.some((item) => item.count > 0);
        const rowHasActive = row.items.some((item) => item.count > 0 && !excludedSet.has(item.code));
        const rowDisabled = isSearching || !rowHasAnyCount;
        return (
          <div key={row.section} className="flex items-center gap-2">
            <button
              type="button"
              disabled={rowDisabled}
              onClick={() => onToggleRow(row.section)}
              aria-pressed={rowHasActive}
              title={`Toggle all ${row.section} topics`}
              className={cn(
                'w-24 shrink-0 text-left text-[11px] font-semibold transition-colors',
                rowDisabled
                  ? 'text-[var(--text-secondary)] opacity-60 cursor-default'
                  : rowHasActive
                    ? 'text-[var(--text-primary)] hover:text-[var(--cream-text)] cursor-pointer'
                    : 'text-[var(--text-secondary)] opacity-60 hover:opacity-100 cursor-pointer',
              )}
            >
              {row.section}
            </button>
            <div className="flex flex-1 flex-wrap items-center gap-1.5">
              {row.items.map((item) => {
                const shownCount = displayCounts?.get(item.code) ?? item.count;
                const hasMatches = shownCount > 0;
                const isExcluded = excludedSet.has(item.code);
                const included = hasMatches && !isExcluded;
                const pillDisabled = isSearching || item.count === 0;
                return (
                  <button
                    key={item.code}
                    type="button"
                    disabled={pillDisabled}
                    onClick={() => onToggleCert(item.code)}
                    aria-pressed={included}
                    title={CERT_FULL_NAMES[item.code] ?? item.code}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors duration-300',
                      included
                        ? 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] opacity-60',
                      pillDisabled
                        ? 'cursor-default'
                        : included
                          ? 'cursor-pointer'
                          : 'hover:opacity-100 cursor-pointer',
                    )}
                  >
                    <span>{item.code}</span>
                    <span className="opacity-45">|</span>
                    <span>{shownCount}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function getQuestionCertBucket(q: QuestionRecord): { section: CertSection; code: string } | null {
  const codes = (q.guidelines ?? [])
    .map((raw) => raw.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const sci = codes.find((c) => SCIENTIST_CERTS.has(c));
  if (sci) return { section: 'Scientist', code: sci };

  const spec = codes.find((c) => SPECIALIST_CERTS.has(c));
  if (spec) return { section: 'Specialist', code: spec };

  const qual = codes.find((c) => QUALIFICATION_CERTS.has(c));
  if (qual) return { section: 'Qualification', code: qual };

  const fallback = DISCIPLINE_TO_CERT_FALLBACK[q.disciplineCode] ?? q.disciplineCode;
  if (!fallback) return null;
  if (SPECIALIST_CERTS.has(fallback)) return { section: 'Specialist', code: fallback };
  if (QUALIFICATION_CERTS.has(fallback)) return { section: 'Qualification', code: fallback };
  return { section: 'Scientist', code: fallback };
}

function buildCertBreakdownBySection(
  questions: QuestionRecord[],
  options?: { includeZeroCerts?: boolean },
): Array<{ section: CertSection; items: Array<{ code: string; count: number }> }> {
  const includeZeroCerts = options?.includeZeroCerts ?? false;
  const bySection = new Map<CertSection, Map<string, number>>();
  for (const section of CERT_SECTION_ORDER) {
    const sectionMap = new Map<string, number>();
    if (includeZeroCerts) {
      for (const code of CANONICAL_SECTION_CERTS[section]) {
        sectionMap.set(code, 0);
      }
    }
    bySection.set(section, sectionMap);
  }

  for (const q of questions) {
    const bucket = getQuestionCertBucket(q);
    if (!bucket) continue;
    const sectionMap = bySection.get(bucket.section)!;
    sectionMap.set(bucket.code, (sectionMap.get(bucket.code) ?? 0) + 1);
  }

  const rows = CERT_SECTION_ORDER.map((section) => {
    const sectionMap = bySection.get(section)!;
    const items = Array.from(sectionMap.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => a.code.localeCompare(b.code));
    return { section, items };
  });

  return includeZeroCerts ? rows : rows.filter((row) => row.items.length > 0);
}

const COUNT_TWEEN_DURATION_MS = 220;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function useAnimatedCountMap(
  targets: ReadonlyMap<string, number>,
  animate: boolean,
): ReadonlyMap<string, number> {
  const [displayed, setDisplayed] = useState<ReadonlyMap<string, number>>(() => new Map(targets));
  const displayedRef = useRef<Map<string, number>>(new Map(targets));

  useEffect(() => {
    if (!animate || prefersReducedMotion()) {
      const next = new Map(targets);
      displayedRef.current = next;
      setDisplayed(next);
      return;
    }

    const startValues = new Map(displayedRef.current);
    let hasChange = false;
    for (const [key, targetVal] of targets.entries()) {
      const fromVal = startValues.get(key) ?? 0;
      if (fromVal !== targetVal) {
        hasChange = true;
        break;
      }
    }
    if (!hasChange) {
      return;
    }

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(1, elapsed / COUNT_TWEEN_DURATION_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = new Map<string, number>();

      for (const [key, targetVal] of targets.entries()) {
        const fromVal = startValues.get(key) ?? 0;
        const val = progress >= 1 ? targetVal : Math.round(fromVal + (targetVal - fromVal) * eased);
        next.set(key, val);
      }

      displayedRef.current = next;
      setDisplayed(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [targets, animate]);

  return animate ? displayed : targets;
}

function buildCertBreakdown(questions: QuestionRecord[]): Array<{ code: string; count: number }> {
  const counts = new Map<string, number>();
  for (const q of questions) {
    const bucket = getQuestionCertBucket(q);
    if (!bucket) continue;
    counts.set(bucket.code, (counts.get(bucket.code) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export function CustomBuildPanel({
  manifest,
  mastery,
  sessionState,
  onSessionStateChange,
  isLaunching = false,
  onLaunchCustomBuild,
  exitedCustomBuild = null,
  onEditExistingCustomBuild,
  onStartNewCustomBuild,
}: CustomBuildPanelProps): React.ReactElement {
  const [internalSession, setInternalSession] = useState<CustomBuildSessionState>(
    createInitialCustomBuildSessionState,
  );
  const session = sessionState ?? internalSession;
  const setSession = onSessionStateChange ?? setInternalSession;

  const {
    step = 'build',
    buildTitle,
    query,
    searchMode,
    showSearchedStatus,
    searchError,
    preview,
    excludedPreviewCerts,
    groups,
    shuffleAll,
    selectedQuestionCount,
    deliveryMode,
  } = session;

  const updateSession = useCallback(
    (patch: Partial<CustomBuildSessionState>) => {
      setSession((prev) => ({ ...prev, ...patch }));
    },
    [setSession],
  );

  const setBuildTitle = useCallback((next: string) => updateSession({ buildTitle: next }), [updateSession]);
  const setQuery = useCallback((next: string) => updateSession({ query: next }), [updateSession]);
  const setSearchMode = useCallback((next: 'lexical' | 'semantic') => updateSession({ searchMode: next }), [updateSession]);
  const setShowSearchedStatus = useCallback((next: boolean) => updateSession({ showSearchedStatus: next }), [updateSession]);
  const setSearchError = useCallback((next: string | null) => updateSession({ searchError: next }), [updateSession]);
  const setPreview = useCallback(
    (next: SearchPreview | null | ((prev: SearchPreview | null) => SearchPreview | null)) => {
      setSession((prev) => ({
        ...prev,
        preview: typeof next === 'function' ? next(prev.preview) : next,
      }));
    },
    [setSession],
  );
  const setExcludedPreviewCerts = useCallback(
    (next: string[] | ((prev: string[]) => string[])) => {
      setSession((prev) => ({
        ...prev,
        excludedPreviewCerts: typeof next === 'function' ? next(prev.excludedPreviewCerts) : next,
      }));
    },
    [setSession],
  );
  const setGroups = useCallback(
    (
      next:
        | ManagedCustomBuildGroup[]
        | ((prev: ManagedCustomBuildGroup[]) => ManagedCustomBuildGroup[]),
    ) => {
      setSession((prev) => ({
        ...prev,
        groups: typeof next === 'function' ? next(prev.groups) : next,
      }));
    },
    [setSession],
  );
  const setShuffleAll = useCallback((next: boolean) => updateSession({ shuffleAll: next }), [updateSession]);
  const setSelectedQuestionCount = useCallback((next: QuestionCountChoice) => updateSession({ selectedQuestionCount: next }), [updateSession]);
  const setDeliveryMode = useCallback((next: 'tutor' | 'exam') => updateSession({ deliveryMode: next }), [updateSession]);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(buildTitle);
  const skipTitleBlurCommitRef = useRef(false);
  const preEditGroupTitlesRef = useRef<Record<string, string>>({});
  const skipGroupBlurIdRef = useRef<string | null>(null);

  const [cachedShardIds, setCachedShardIds] = useState<string[]>([]);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [isSavingNewSearch, setIsSavingNewSearch] = useState(false);
  const [downloadSnapshot, setDownloadSnapshot] = useState<SemanticDownloadSnapshot | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [isSearching, setIsSearching] = useState(false);
  const [searchElapsedSeconds, setSearchElapsedSeconds] = useState(0);
  const searchRunIdRef = useRef(0);
  const searchStartMsRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isSearching) return;
    if (searchStartMsRef.current === null) {
      searchStartMsRef.current = performance.now();
    }
    const timer = window.setInterval(() => {
      const startMs = searchStartMsRef.current;
      if (startMs === null) return;
      const elapsed = Math.max(0, (performance.now() - startMs) / 1000);
      setSearchElapsedSeconds(elapsed);
    }, 100);
    return () => {
      window.clearInterval(timer);
    };
  }, [isSearching]);

  const masteryMap = useMemo(
    () => new Map(mastery.map((m) => [m.questionId, m])),
    [mastery],
  );

  const estimatedDownloadBytes = useMemo(() => {
    if (!manifest) return APPROX_MODEL_BYTES;
    return (
      APPROX_MODEL_BYTES +
      manifest.shards.reduce((sum, s) => sum + s.vectors.bytes + s.ids.bytes, 0)
    );
  }, [manifest]);

  const refreshCachedShards = useCallback(async () => {
    if (!manifest) {
      setCachedShardIds([]);
      return;
    }
    try {
      const ids = await getAutoUnlockCachedShardIds(manifest);
      setCachedShardIds(ids);
    } catch {
      setCachedShardIds([]);
    }
  }, [manifest]);

  useEffect(() => {
    void refreshCachedShards();
  }, [refreshCachedShards]);

  const previewQuestions = preview?.questions ?? EMPTY_QUESTIONS;

  const previewCertRows = useMemo(
    () => buildCertBreakdownBySection(previewQuestions, { includeZeroCerts: true }),
    [previewQuestions],
  );

  const allVisiblePreviewCodes = useMemo(
    () =>
      previewCertRows.flatMap((row) =>
        row.items.filter((item) => item.count > 0).map((item) => item.code),
      ),
    [previewCertRows],
  );

  const effectiveExcludedSet = useMemo(
    () => computeEffectiveExcludedSet(allVisiblePreviewCodes, excludedPreviewCerts),
    [allVisiblePreviewCodes, excludedPreviewCerts],
  );

  const activePreviewQuestions = useMemo(() => {
    if (effectiveExcludedSet.size === 0) return previewQuestions;
    return previewQuestions.filter((q) => {
      const bucket = getQuestionCertBucket(q);
      if (!bucket) return true;
      return !effectiveExcludedSet.has(bucket.code);
    });
  }, [previewQuestions, effectiveExcludedSet]);

  const targetPreviewCountMap = useMemo(() => {
    const map = new Map<string, number>();
    map.set('__total__', activePreviewQuestions.length);
    for (const row of previewCertRows) {
      for (const item of row.items) {
        map.set(item.code, item.count);
      }
    }
    return map;
  }, [activePreviewQuestions.length, previewCertRows]);

  const displayPreviewCountMap = useAnimatedCountMap(targetPreviewCountMap, isSearching);
  const displayedPreviewTotal =
    displayPreviewCountMap.get('__total__') ?? activePreviewQuestions.length;

  const effectiveGroupEntries = useMemo(() => {
    return groups.map((g) => {
      const pool = g.poolQuestions;
      const rows = buildCertBreakdownBySection(pool);
      const visibleCodes = rows.flatMap((row) => row.items.map((item) => item.code));
      const effExcluded = computeEffectiveExcludedSet(visibleCodes, g.excludedCerts);
      const activeQuestions =
        effExcluded.size === 0
          ? pool
          : pool.filter((q) => {
              const bucket = getQuestionCertBucket(q);
              if (!bucket) return true;
              return !effExcluded.has(bucket.code);
            });
      const activeIds = activeQuestions.map((q) => q.id);
      return {
        group: {
          ...g,
          matchedIds: activeIds,
          pickCount: activeIds.length,
        },
        rows,
        visibleCodes,
        effExcluded,
      };
    });
  }, [groups]);

  const effectiveGroups = useMemo(
    () => effectiveGroupEntries.map((entry) => entry.group),
    [effectiveGroupEntries],
  );

  const deliverySummary = useMemo(
    () => computeCustomBuildDeliverySummary(effectiveGroups),
    [effectiveGroups],
  );

  const totalGroupWeight = useMemo(
    () => groups.reduce((sum, g) => sum + g.weightPct, 0),
    [groups],
  );

  const evenGroupWeights = useMemo(
    () => distributeEvenGroupWeights(groups.length),
    [groups.length],
  );

  const isAlreadyEvenWeights = useMemo(
    () =>
      groups.length <= 1 ||
      groups.every((g, idx) => g.weightPct === evenGroupWeights[idx]),
    [groups, evenGroupWeights],
  );

  const togglePreviewCert = (code: string) => {
    setExcludedPreviewCerts((prev) =>
      toggleCertInList(code, allVisiblePreviewCodes, effectiveExcludedSet, prev),
    );
  };

  const togglePreviewRow = (section: CertSection) => {
    setExcludedPreviewCerts((prev) =>
      toggleRowInList(section, previewCertRows, allVisiblePreviewCodes, effectiveExcludedSet, prev),
    );
  };

  const handleSelectSearchMode = (mode: 'lexical' | 'semantic') => {
    setShowSearchedStatus(false);
    if (mode === 'lexical') {
      setSearchMode('lexical');
      return;
    }
    if (cachedShardIds.length > 0) {
      setSearchMode('semantic');
      return;
    }
    setDownloadError(null);
    setDownloadSnapshot(null);
    setConsentModalOpen(true);
  };

  const handleDenyConsent = () => {
    if (downloadSnapshot?.isDownloading) {
      cancelActiveDownloads();
    }
    setDownloadSnapshot(null);
    setDownloadError(null);
    setConsentModalOpen(false);
    setSearchMode('lexical');
  };

  const handleAllowDownload = async () => {
    if (!manifest) return;
    setDownloadError(null);
    try {
      const allShardIds = manifest.shards.map((s) => s.shardId);
      const activated = await downloadAndActivateShards(
        manifest,
        allShardIds,
        setDownloadSnapshot,
      );
      if (activated.length === 0) {
        setSearchMode('lexical');
        setConsentModalOpen(false);
        return;
      }
      setCachedShardIds(activated);
      await refreshCachedShards();
      setSearchMode('semantic');
      setShowSearchedStatus(false);
      setConsentModalOpen(false);
      setDownloadSnapshot(null);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Failed to download the AI semantic model.',
      );
      setDownloadSnapshot(null);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (!manifest) return;
    if (trimmed.length < 2) {
      setSearchError('Enter at least 2 characters to search topics.');
      return;
    }

    const runId = ++searchRunIdRef.current;
    const searchStart = performance.now();
    searchStartMsRef.current = searchStart;

    const allShardIds = manifest.shards.map((s) => s.shardId);
    const useSemantic = searchMode === 'semantic' && cachedShardIds.length > 0;
    const initialSource: 'semantic' | 'lexical' = useSemantic ? 'semantic' : 'lexical';

    setSearchError(null);
    setSearchElapsedSeconds(0);
    setShowSearchedStatus(false);
    setIsSearching(true);
    setPreview({
      query: trimmed,
      questions: [],
      matchSource: initialSource,
      elapsedSeconds: null,
    });

    const streamedSeen = new Set<string>();
    const streamedQuestions: QuestionRecord[] = [];
    const handleBatch = (batch: QuestionRecord[]) => {
      if (searchRunIdRef.current !== runId) return;
      let added = false;
      for (const q of batch) {
        if (!q.id || streamedSeen.has(q.id)) continue;
        streamedSeen.add(q.id);
        streamedQuestions.push(q);
        added = true;
      }
      if (added) {
        const snapshot = [...streamedQuestions];
        setPreview((prev) => (prev ? { ...prev, questions: snapshot } : prev));
      }
    };

    try {
      let matchedQuestions: QuestionRecord[] = [];
      let matchSource: 'semantic' | 'lexical' = initialSource;

      if (useSemantic) {
        const semOut = await runHybridSemanticSearch(
          manifest,
          trimmed,
          cachedShardIds,
          DEFAULT_FILTERS,
          handleBatch,
        );
        matchedQuestions = semOut.items.map((item) => item.question);
        matchSource = 'semantic';
      } else {
        const tokens = extractClinicalQueryTokens(trimmed);
        const candidates = await querySemanticCandidates(
          manifest,
          allShardIds,
          DEFAULT_FILTERS,
          [],
          tokens,
          handleBatch,
        );
        const ranked = computeHybridRrfRanking(candidates, trimmed, [], 100);
        matchedQuestions = ranked.map((r) => r.question);
        matchSource = 'lexical';
      }

      if (searchRunIdRef.current !== runId) return;

      const seen = new Set<string>();
      const uniqueQuestions: QuestionRecord[] = [];
      for (const q of matchedQuestions) {
        if (!q.id || seen.has(q.id)) continue;
        seen.add(q.id);
        uniqueQuestions.push(q);
      }

      const elapsedSeconds = Math.max(0, (performance.now() - searchStart) / 1000);
      setSearchElapsedSeconds(elapsedSeconds);
      setShowSearchedStatus(true);
      setPreview({
        query: trimmed,
        questions: uniqueQuestions,
        matchSource,
        elapsedSeconds,
      });
    } catch (err) {
      if (searchRunIdRef.current !== runId) return;
      setSearchError(err instanceof Error ? err.message : 'Search failed. Please try again.');
      setShowSearchedStatus(false);
      setPreview(null);
    } finally {
      if (searchRunIdRef.current === runId) {
        searchStartMsRef.current = null;
        setIsSearching(false);
      }
    }
  };

  const handleAddGroup = () => {
    if (!preview || activePreviewQuestions.length === 0) return;
    const matchedIds = activePreviewQuestions.map((q) => q.id);
    const newGroup: ManagedCustomBuildGroup = {
      id: `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: preview.query,
      query: preview.query,
      matchedIds,
      deliveryMode: 'all',
      pickCount: matchedIds.length,
      disciplineBreakdown: buildCertBreakdown(activePreviewQuestions),
      topicBreakdown: [],
      matchSource: preview.matchSource,
      poolQuestions: preview.questions,
      excludedCerts: Array.from(effectiveExcludedSet),
      isRefining: false,
      weightPct: 100,
    };
    setSession((prev) => {
      const nextWeights = scaleCustomGroupWeightsOnAdd(prev.groups.map((g) => g.weightPct));
      const updatedExisting = prev.groups.map((g, idx) => ({
        ...g,
        weightPct: nextWeights[idx] ?? g.weightPct,
      }));
      return {
        ...prev,
        groups: [
          ...updatedExisting,
          { ...newGroup, weightPct: nextWeights[nextWeights.length - 1] ?? 100 },
        ],
        query: '',
        preview: null,
        showSearchedStatus: false,
        searchError: null,
      };
    });
  };

  const updateGroup = (id: string, patch: Partial<ManagedCustomBuildGroup>) => {
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };

  const toggleGroupRefine = (group: ManagedCustomBuildGroup) => {
    if (group.isRefining) {
      updateGroup(group.id, {
        isRefining: false,
        title: group.title.trim() || group.query,
      });
    } else {
      setSession((prev) => ({
        ...prev,
        step: 'build',
        groups: prev.groups.map((g) =>
          g.id === group.id ? { ...g, isRefining: true } : g,
        ),
      }));
    }
  };

  const removeGroup = (id: string) => {
    setSession((prev) => {
      const removedIndex = prev.groups.findIndex((g) => g.id === id);
      if (removedIndex === -1) return prev;
      const nextWeights = scaleCustomGroupWeightsOnRemove(
        prev.groups.map((g) => g.weightPct),
        removedIndex,
      );
      const remaining = prev.groups
        .filter((g) => g.id !== id)
        .map((g, idx) => ({
          ...g,
          weightPct: nextWeights[idx] ?? g.weightPct,
        }));
      return {
        ...prev,
        step: remaining.length === 0 ? 'build' : prev.step,
        groups: remaining,
      };
    });
  };

  const handleGroupWeightChange = (id: string, nextWeight: number) => {
    setGroups((prev) => {
      const idx = prev.findIndex((g) => g.id === id);
      if (idx === -1) return prev;
      const nextWeights = rebalanceCustomGroupWeightsOnChange(
        prev.map((g) => g.weightPct),
        idx,
        nextWeight,
      );
      return prev.map((g, i) => ({
        ...g,
        weightPct: nextWeights[i] ?? g.weightPct,
      }));
    });
  };

  const handleResetEvenWeights = () => {
    setGroups((prev) => {
      const nextWeights = distributeEvenGroupWeights(prev.length);
      return prev.map((g, idx) => ({
        ...g,
        weightPct: nextWeights[idx] ?? g.weightPct,
      }));
    });
  };

  const isEndless = selectedQuestionCount === 'endless';
  const deliverableCount = isEndless
    ? deliverySummary.uniquePoolTotal
    : groups.length > 0
      ? Math.min(selectedQuestionCount, deliverySummary.uniquePoolTotal)
      : selectedQuestionCount;
  const estimatedExamMinutes = isEndless ? 0 : Math.round(deliverableCount * 1.5);

  const handleBegin = async () => {
    if (effectiveGroups.length === 0 || deliverySummary.uniquePoolTotal === 0) return;
    const questionIds = assembleCustomBuildQuestionIds(effectiveGroups, {
      shuffleAll,
      targetCount: isEndless ? deliverySummary.uniquePoolTotal : selectedQuestionCount,
      masteryMap,
    });
    if (questionIds.length === 0) return;

    const label = buildTitle.trim() || 'Custom Build';

    await onLaunchCustomBuild({
      title: label,
      mode: deliveryMode,
      timeLimitSeconds:
        !isEndless && deliveryMode === 'exam'
          ? Math.max(1, Math.round(questionIds.length * 1.5)) * 60
          : null,
      questionIds,
      endless: isEndless,
    });
  };

  const isConfigureStep = step === 'configure' && groups.length > 0;
  const canProceed = effectiveGroups.length > 0 && deliverySummary.uniquePoolTotal > 0;

  const handleNext = () => {
    if (!canProceed) return;
    setSession((prev) => ({
      ...prev,
      step: 'configure',
      groups: prev.groups.map((g) =>
        g.isRefining
          ? { ...g, isRefining: false, title: g.title.trim() || g.query }
          : g,
      ),
    }));
  };

  const handleBack = () => {
    updateSession({ step: 'build' });
  };

  const searchModeSlider = useSlidingIndicator(!isConfigureStep ? searchMode : null);
  const questionCountSlider = useSlidingIndicator(
    isConfigureStep ? selectedQuestionCount : null,
  );
  const deliveryModeSlider = useSlidingIndicator(isConfigureStep ? deliveryMode : null);
  const SearchModeIcon = searchMode === 'semantic' ? Sparkles : Search;

  const hasGroups = groups.length > 0;
  const canBegin = canProceed && !isLaunching;

  const startTitleEdit = () => {
    skipTitleBlurCommitRef.current = false;
    setTitleDraft(buildTitle);
    setIsEditingTitle(true);
  };

  const commitTitleEdit = () => {
    if (skipTitleBlurCommitRef.current) {
      skipTitleBlurCommitRef.current = false;
      return;
    }
    const nextTitle = titleDraft.trim() || 'Custom Build';
    setBuildTitle(nextTitle);
    setTitleDraft(nextTitle);
    setIsEditingTitle(false);
  };

  const cancelTitleEdit = () => {
    skipTitleBlurCommitRef.current = true;
    setTitleDraft(buildTitle);
    setIsEditingTitle(false);
  };

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      {/* Top header + collapsible search mode switcher + search bar */}
      <div className="shrink-0">
        <div className="space-y-2.5 text-center">
          <div
            onClick={isEditingTitle ? undefined : startTitleEdit}
            className={cn(
              'flex min-h-[2rem] w-full items-center justify-center gap-1.5 rounded-xl px-2 transition-colors',
              !isEditingTitle && 'group cursor-pointer hover:bg-[var(--bg-primary)]/45',
            )}
          >
            {isEditingTitle ? (
              <Input
                autoFocus
                value={titleDraft}
                aria-label="Assessment name"
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitleEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelTitleEdit();
                  }
                }}
                className="h-9 max-w-md text-center text-lg font-bold tracking-tight sm:text-xl"
              />
            ) : (
              <>
                <h2
                  title={buildTitle}
                  className="truncate text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl"
                >
                  {buildTitle}
                </h2>
                <button
                  type="button"
                  aria-label="Rename assessment"
                  title="Rename assessment"
                  onClick={(e) => {
                    e.stopPropagation();
                    startTitleEdit();
                  }}
                  className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
          <hr className="border-[var(--border-color)]" />
        </div>

        <div
          aria-hidden={isConfigureStep}
          inert={isConfigureStep}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
            isConfigureStep
              ? 'pointer-events-none grid-rows-[0fr] opacity-0'
              : 'grid-rows-[1fr] opacity-100',
          )}
        >
          <div className="overflow-hidden">
            <div
              className={cn(
                'space-y-2.5 pt-2.5 pb-0.5 transition-transform duration-300 ease-out motion-reduce:transition-none',
                isConfigureStep ? '-translate-y-2' : 'translate-y-0',
              )}
            >
              {/* Centered search mode segmented pill matching Pre-Builts category tabs */}
              <div className="flex justify-center">
          <div
            ref={searchModeSlider.containerRef}
            role="tablist"
            aria-label="Search Mode"
            className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
          >
            <SlidingPillIndicator
              style={searchModeSlider.indicatorStyle}
              animated={searchModeSlider.isAnimated}
              className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
            />
            <button
              ref={searchModeSlider.setItemRef('lexical')}
              type="button"
              role="tab"
              aria-selected={searchMode === 'lexical'}
              onClick={() => handleSelectSearchMode('lexical')}
              className={cn(
                'relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                searchMode === 'lexical'
                  ? cn(
                      'text-[var(--cream-text)]',
                      !searchModeSlider.hasIndicator &&
                        'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                    )
                  : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
              )}
            >
              <Search className="h-3.5 w-3.5" />
              Clinical Keyword(s)
            </button>
            <button
              ref={searchModeSlider.setItemRef('semantic')}
              type="button"
              role="tab"
              aria-selected={searchMode === 'semantic'}
              onClick={() => handleSelectSearchMode('semantic')}
              className={cn(
                'relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                searchMode === 'semantic'
                  ? cn(
                      'text-[var(--cream-text)]',
                      !searchModeSlider.hasIndicator &&
                        'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                    )
                  : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Semantic
            </button>
          </div>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
          <div className="semantic-search-input-wrap relative flex-1">
            <SearchModeIcon
              className={cn(
                'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]',
                searchMode === 'semantic' && 'semantic-input-icon',
              )}
            />
            {searchMode === 'semantic' && (
              <span
                aria-hidden="true"
                className="semantic-input-neon-trace pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              />
            )}
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowSearchedStatus(false);
              }}
              placeholder="e.g., cold agglutinin hemolytic anemia, beta-lactamase, quality control..."
              aria-label="Semantic topic search"
              className="pl-9 text-sm"
            />
          </div>
          {isSearching ? (
            <div
              role="status"
              aria-live="polite"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 px-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Searching... {searchElapsedSeconds.toFixed(1)}s</span>
            </div>
          ) : showSearchedStatus &&
            preview?.elapsedSeconds !== null &&
            preview?.elapsedSeconds !== undefined ? (
            <div
              role="status"
              aria-live="polite"
              className="inline-flex h-9 shrink-0 items-center px-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums"
            >
              Searched in {preview.elapsedSeconds.toFixed(1)}s
            </div>
          ) : (
            <Button type="submit" disabled={!manifest} className="gap-1.5 shrink-0">
              <SearchModeIcon className="h-4 w-4" />
              Search
            </Button>
          )}
        </form>

              {searchError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                  {searchError}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable middle section: preview + groups list */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {/* Spoiler-free search preview */}
        {preview && (
          <div
            data-testid="custom-build-preview-accordion"
            aria-hidden={isConfigureStep}
            inert={isConfigureStep}
            className={cn(
              'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
              isConfigureStep
                ? 'pointer-events-none grid-rows-[0fr] opacity-0'
                : 'grid-rows-[1fr] opacity-100',
            )}
          >
            <div className="overflow-hidden">
              <div
                className={cn(
                  'pb-3 transition-transform duration-300 ease-out motion-reduce:transition-none',
                  isConfigureStep ? '-translate-y-2' : 'translate-y-0',
                )}
              >
                <div className="rounded-xl border border-[var(--cream-border)] bg-[var(--cream-surface-soft)] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {displayedPreviewTotal} matching question
                    {displayedPreviewTotal === 1 ? '' : 's'}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {preview.matchSource === 'semantic'
                      ? 'AI Semantic + Clinical'
                      : 'Clinical Keyword(s)'}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Query: &ldquo;{preview.query}&rdquo; — stems &amp; answers stay hidden until you
                  begin.
                </p>
              </div>
              {!isSearching && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      searchRunIdRef.current += 1;
                      setPreview(null);
                      setShowSearchedStatus(false);
                    }}
                  >
                    Clear
                  </Button>
                  {activePreviewQuestions.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddGroup}
                      className="gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add as Group
                    </Button>
                  )}
                </div>
              )}
            </div>

            <CertPillRows
              rows={previewCertRows}
              excludedSet={effectiveExcludedSet}
              isSearching={isSearching}
              displayCounts={displayPreviewCountMap}
              onToggleCert={togglePreviewCert}
              onToggleRow={togglePreviewRow}
            />

                  {!isSearching && activePreviewQuestions.length === 0 && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      No matching questions found. Try broader clinical terms.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Question Groups List */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Layers className="h-4 w-4 text-[var(--text-secondary)]" />
              <span>Question Groups ({groups.length})</span>
            </div>

            {groups.length >= 2 && (
              <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setShuffleAll(true)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                    shuffleAll
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Shuffle className="h-3 w-3" />
                  Shuffle All
                </button>
                <button
                  type="button"
                  onClick={() => setShuffleAll(false)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                    !shuffleAll
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Keep Group Order
                </button>
              </div>
            )}
          </div>

          {groups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-color)] bg-[var(--bg-primary)]/50 px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
              No question groups added yet. Search a topic above and click{' '}
              <strong className="text-[var(--text-primary)]">Add as Group</strong> to start building
              your assessment.
            </div>
          ) : (
            <div className="space-y-2">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    <th scope="col" className="w-16 pb-1.5 pr-2 text-left font-semibold">
                      Refine
                    </th>
                    <th scope="col" className="pb-1.5 px-2 text-left font-semibold">
                      Group
                    </th>
                    <th scope="col" className="w-20 pb-1.5 px-2 text-right font-semibold">
                      Weight
                    </th>
                    <th scope="col" className="w-24 pb-1.5 px-2 text-right font-semibold">
                      Bank Size
                    </th>
                    <th scope="col" className="w-9 pb-1.5 pl-1">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]/60">
                  {groups.map((group, idx) => {
                    const entry = effectiveGroupEntries[idx];
                    const eff = entry.group;
                    const poolCount = eff.matchedIds.length;
                    const maxWeight = Math.max(1, 100 - (groups.length - 1));
                    const isSingleGroup = groups.length <= 1;
                    const displayName = group.title.trim() || group.query;

                    return (
                      <React.Fragment key={group.id}>
                        <tr
                          onClick={() => toggleGroupRefine(group)}
                          className="group cursor-pointer transition-colors hover:bg-[var(--bg-primary)]/45"
                        >
                          <td className="py-1.5 pr-2 text-left">
                            <button
                              type="button"
                              aria-expanded={group.isRefining}
                              aria-label={`Refine ${displayName}`}
                              title="Refine group"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleGroupRefine(group);
                              }}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                                group.isRefining
                                  ? 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]'
                                  : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] group-hover:border-[var(--cream-border)]/70 group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)]',
                              )}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              {group.isRefining ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </td>
                          <td
                            title={group.isRefining ? undefined : displayName}
                            className={cn(
                              'py-1.5 px-2 font-medium text-[var(--text-primary)]',
                              !group.isRefining && 'truncate',
                            )}
                          >
                            {group.isRefining ? (
                              <input
                                type="text"
                                value={group.title}
                                placeholder={group.query}
                                aria-label={`Group name for ${group.query}`}
                                onClick={(e) => e.stopPropagation()}
                                onFocus={() => {
                                  preEditGroupTitlesRef.current[group.id] =
                                    group.title.trim() || group.query;
                                }}
                                onChange={(e) =>
                                  updateGroup(group.id, { title: e.target.value })
                                }
                                onBlur={(e) => {
                                  if (skipGroupBlurIdRef.current === group.id) {
                                    skipGroupBlurIdRef.current = null;
                                    return;
                                  }
                                  updateGroup(group.id, {
                                    title: e.target.value.trim() || group.query,
                                  });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    skipGroupBlurIdRef.current = group.id;
                                    updateGroup(group.id, {
                                      title:
                                        preEditGroupTitlesRef.current[group.id] ||
                                        group.query,
                                    });
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="h-7 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-sm font-medium text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--cream-border)] focus:ring-2 focus:ring-[var(--cream-icon-surface)]"
                              />
                            ) : (
                              displayName
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {group.weightPct} %
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                            {poolCount.toLocaleString()}
                          </td>
                          <td className="py-1.5 pl-1 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeGroup(group.id);
                              }}
                              aria-label={`Remove group ${displayName}`}
                              title={`Remove ${displayName}`}
                              className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>

                        {group.isRefining && (
                          <tr className="bg-[var(--bg-primary)]/40">
                            <td colSpan={5} className="px-2 py-2.5">
                              <div className="space-y-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)]/70 pb-3">
                                  <div className="flex min-h-7 min-w-0 flex-1 items-center">
                                    <div className="flex min-w-0 items-baseline gap-1.5">
                                      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                        Query
                                      </span>
                                      <span
                                        title={group.query}
                                        className="truncate text-xs font-medium text-[var(--text-primary)]"
                                      >
                                        {group.query}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2">
                                    {!isSingleGroup && (
                                      <button
                                        type="button"
                                        disabled={isAlreadyEvenWeights}
                                        aria-label="Reset to even"
                                        title="Reset weights to even"
                                        onClick={handleResetEvenWeights}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-default disabled:opacity-45 cursor-pointer"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    <div className="flex items-center gap-2">
                                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                        Weight
                                      </span>
                                      <div className="inline-flex items-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]">
                                        <button
                                          type="button"
                                          disabled={isSingleGroup || group.weightPct <= 1}
                                          aria-label={`Decrease weight for ${displayName}`}
                                          onClick={() =>
                                            handleGroupWeightChange(group.id, group.weightPct - 1)
                                          }
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-l-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                        >
                                          <Minus className="h-3 w-3" />
                                        </button>
                                        <div className="inline-flex items-center border-x border-[var(--border-color)] px-1.5">
                                          <input
                                            type="number"
                                            min={1}
                                            max={maxWeight}
                                            step={1}
                                            disabled={isSingleGroup}
                                            aria-label={`Weight percentage for ${displayName}`}
                                            value={group.weightPct}
                                            onChange={(e) => {
                                              const parsed = parseInt(e.target.value, 10);
                                              if (Number.isNaN(parsed)) return;
                                              handleGroupWeightChange(group.id, parsed);
                                            }}
                                            className="h-7 w-11 bg-transparent text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)] outline-none disabled:cursor-not-allowed disabled:opacity-60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                          />
                                          <span className="pr-1 font-mono text-[11px] text-[var(--text-secondary)]">
                                            %
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          disabled={isSingleGroup || group.weightPct >= maxWeight}
                                          aria-label={`Increase weight for ${displayName}`}
                                          onClick={() =>
                                            handleGroupWeightChange(group.id, group.weightPct + 1)
                                          }
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-r-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                        >
                                          <Plus className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {entry.rows.length === 0 ? (
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    No matching topics available for this group.
                                  </p>
                                ) : (
                                  <CertPillRows
                                    rows={entry.rows}
                                    excludedSet={entry.effExcluded}
                                    onToggleCert={(code) =>
                                      updateGroup(group.id, {
                                        excludedCerts: toggleCertInList(
                                          code,
                                          entry.visibleCodes,
                                          entry.effExcluded,
                                          group.excludedCerts,
                                        ),
                                      })
                                    }
                                    onToggleRow={(section) =>
                                      updateGroup(group.id, {
                                        excludedCerts: toggleRowInList(
                                          section,
                                          entry.rows,
                                          entry.visibleCodes,
                                          entry.effExcluded,
                                          group.excludedCerts,
                                        ),
                                      })
                                    }
                                  />
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)]">
                    <td className="py-2 pr-2 text-left text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                      Total
                    </td>
                    <td className="py-2 px-2 text-left font-medium text-[var(--text-secondary)]">
                      {groups.length} {groups.length === 1 ? 'group' : 'groups'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {totalGroupWeight} %
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {deliverySummary.uniquePoolTotal.toLocaleString()}
                    </td>
                    <td className="py-2 pl-1" />
                  </tr>
                </tfoot>
              </table>

              {groups.length >= 2 && deliverySummary.overlapCount > 0 && (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {deliverySummary.overlapCount} overlapping question
                  {deliverySummary.overlapCount === 1 ? '' : 's'} across groups will be automatically
                  deduplicated.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom footer: collapsible Config accordion + Next / (< Config, Begin) action row */}
      <div className="shrink-0">
        <div
          aria-hidden={!isConfigureStep}
          inert={!isConfigureStep}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
            isConfigureStep
              ? 'grid-rows-[1fr] opacity-100'
              : 'pointer-events-none grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden">
            <div
              className={cn(
                'space-y-2.5 pb-2.5 transition-transform duration-300 ease-out motion-reduce:transition-none',
                isConfigureStep ? 'translate-y-0' : 'translate-y-2',
              )}
            >
              <div
                aria-disabled={!hasGroups}
                className={cn(
                  'flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[var(--border-color)] pt-2.5 transition-opacity sm:justify-between',
                  !hasGroups && 'pointer-events-none select-none opacity-45',
                )}
              >
                <div className="flex items-center justify-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Questions
                  </span>
                  <div
                    ref={questionCountSlider.containerRef}
                    role="radiogroup"
                    aria-label="Question Count"
                    className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                  >
                    <SlidingPillIndicator
                      style={questionCountSlider.indicatorStyle}
                      animated={questionCountSlider.isAnimated}
                      className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                    />
                    {QUESTION_COUNT_OPTIONS.map((count) => {
                      const active = selectedQuestionCount === count;
                      const endlessOption = count === 'endless';
                      return (
                        <button
                          key={count}
                          ref={questionCountSlider.setItemRef(count)}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={!hasGroups}
                          aria-label={endlessOption ? 'Endless' : undefined}
                          title={endlessOption ? 'Endless questions' : undefined}
                          onClick={() => setSelectedQuestionCount(count)}
                          className={cn(
                            'relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1 font-mono text-xs font-semibold tabular-nums transition-colors sm:text-sm',
                            hasGroups ? 'cursor-pointer' : 'cursor-not-allowed',
                            active
                              ? cn(
                                  'text-[var(--cream-text)]',
                                  !questionCountSlider.hasIndicator &&
                                    'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                                )
                              : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {endlessOption ? (
                            <InfinityIcon className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            count
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Mode
                  </span>
                  <div
                    ref={deliveryModeSlider.containerRef}
                    role="radiogroup"
                    aria-label="Delivery Mode"
                    className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                  >
                    <SlidingPillIndicator
                      style={deliveryModeSlider.indicatorStyle}
                      animated={deliveryModeSlider.isAnimated}
                      className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                    />
                    {(
                      [
                        { id: 'exam', label: 'Exam Sim' },
                        { id: 'tutor', label: 'Review' },
                      ] as const
                    ).map(({ id, label }) => {
                      const active = deliveryMode === id;
                      return (
                        <button
                          key={id}
                          ref={deliveryModeSlider.setItemRef(id)}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={!hasGroups}
                          onClick={() => setDeliveryMode(id)}
                          className={cn(
                            'relative z-10 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors sm:text-sm',
                            hasGroups ? 'cursor-pointer' : 'cursor-not-allowed',
                            active
                              ? cn(
                                  'text-[var(--cream-text)]',
                                  !deliveryModeSlider.hasIndicator &&
                                    'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                                )
                              : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <p
                className={cn(
                  'text-center text-xs text-[var(--text-secondary)]',
                  !hasGroups && 'opacity-60',
                )}
              >
                {!hasGroups ? (
                  'Add a question group above to configure delivery.'
                ) : isEndless ? (
                  deliveryMode === 'exam' ? (
                    <>
                      <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                      questions formally delivered in untimed{' '}
                      <strong className="font-semibold text-[var(--text-primary)]">Exam Sim</strong>{' '}
                      with no hints or immediate feedback.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                      questions informally delivered in untimed{' '}
                      <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                      mode with hints and immediate rationales.
                    </>
                  )
                ) : deliveryMode === 'exam' ? (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">
                      {deliverableCount}
                    </strong>{' '}
                    question{deliverableCount === 1 ? '' : 's'} formally delivered in timed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">
                      Exam Sim ({estimatedExamMinutes} min)
                    </strong>{' '}
                    with no hints or immediate feedback.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-[var(--text-primary)]">
                      {deliverableCount}
                    </strong>{' '}
                    question{deliverableCount === 1 ? '' : 's'} informally delivered in untimed{' '}
                    <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                    mode with hints and immediate rationales.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <hr className="border-[var(--border-color)]" />

        <div className="flex items-center justify-center gap-2.5 pt-2.5">
          {!isConfigureStep ? (
            <Button
              type="button"
              variant="outline"
              disabled={!canProceed}
              onClick={handleNext}
              className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
            >
              Next
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleBack}
                className="gap-1 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Config
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!canBegin}
                onClick={handleBegin}
                className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
              >
                {isLaunching ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Starting...
                  </>
                ) : (
                  'Begin'
                )}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Post-exit overlay when returning mid-quiz from a Custom Build assessment */}
      {exitedCustomBuild && !consentModalOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-slate-950/35 p-4 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-build-post-exit-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3
                  id="custom-build-post-exit-title"
                  className="text-base font-semibold text-[var(--text-primary)]"
                >
                  Continue Editing or Start Fresh?
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  You exited{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    &ldquo;{exitedCustomBuild.title}&rdquo;
                  </strong>{' '}
                  before finishing. Edit your existing groups to adjust this build, or start a new
                  search
                  {exitedCustomBuild.savedToHistory
                    ? ' (your progress is already saved in History).'
                    : ' to save this assessment to History and start fresh.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSavingNewSearch}
                onClick={() => {
                  if (onEditExistingCustomBuild) {
                    onEditExistingCustomBuild();
                  } else {
                    updateSession({ step: 'build' });
                  }
                }}
              >
                Edit Existing
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSavingNewSearch}
                onClick={async () => {
                  setIsSavingNewSearch(true);
                  try {
                    await onStartNewCustomBuild?.();
                  } finally {
                    setIsSavingNewSearch(false);
                  }
                }}
              >
                {isSavingNewSearch ? 'Saving...' : 'New Search'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Lightweight AI Semantic permission modal overlaying the Custom Build card */}
      {consentModalOpen && manifest && (
        <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-slate-950/35 p-4 backdrop-blur-[2px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-semantic-consent-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <h3
                  id="ai-semantic-consent-title"
                  className="text-base font-semibold text-[var(--text-primary)]"
                >
                  Enable AI Semantic Search?
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  To run AI Semantic search privately on your device, the app needs to download the
                  local embedding model and topic vectors (about{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {formatBytes(estimatedDownloadBytes)}
                  </strong>
                  ). No queries leave your browser.
                </p>
              </div>
            </div>

            {downloadSnapshot?.isDownloading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>Downloading model &amp; vectors...</span>
                  <span className="font-mono font-medium text-[var(--text-primary)]">
                    {downloadSnapshot.overallPercent}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                  <div
                    className="h-full rounded-full bg-[var(--cream-text)] transition-all duration-200"
                    style={{ width: `${downloadSnapshot.overallPercent}%` }}
                  />
                </div>
              </div>
            )}

            {downloadError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {downloadError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {downloadSnapshot?.isDownloading ? (
                <Button type="button" variant="outline" size="sm" onClick={handleDenyConsent}>
                  Cancel
                </Button>
              ) : downloadError ? (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={handleDenyConsent}>
                    Return to Keyword Search
                  </Button>
                  <Button type="button" size="sm" onClick={() => void handleAllowDownload()}>
                    Try Again
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={handleDenyConsent}>
                    Not Now
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAllowDownload()}
                    className="gap-1.5"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Allow &amp; Download
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

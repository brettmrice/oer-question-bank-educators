import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  Clock,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import type { LearnerAttemptRecord, QuestionMasteryRecord } from '@/lib/db';
import {
  computeWeakestTopics,
  countSpacedRepetitionDue,
  type BuilderMode,
  type TopicBuilderCriteria,
} from '@/lib/learnerBuilderEngine';
import { cn, formatDisciplineName } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

export interface BuildRequest {
  mode: BuilderMode;
  deliveryMode: 'tutor' | 'exam';
  questionCount: number;
  timeLimitMinutes: number | null;
  topicCriteria?: TopicBuilderCriteria;
  semanticQuery?: string;
  unseenOnly?: boolean;
  missedDisciplines?: string[];
  title: string;
}

export interface AssessmentBuilderViewProps {
  manifest: ManifestData | null;
  attempts: LearnerAttemptRecord[];
  mastery: QuestionMasteryRecord[];
  initialMode?: BuilderMode;
  isBuilding: boolean;
  buildError: string | null;
  onBuildAndStart: (request: BuildRequest) => Promise<void> | void;
}

const BUILDER_TABS: Array<{ id: BuilderMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'topics', label: 'Topics & Guidelines', icon: BookOpen },
  { id: 'missed', label: 'Missed & Retake', icon: AlertCircle },
  { id: 'semantic', label: 'Semantic Search', icon: Search },
  { id: 'weakest', label: 'Weakest Areas', icon: Target },
  { id: 'bookmarks', label: 'Bookmarked', icon: Bookmark },
  { id: 'spaced_repetition', label: 'Spaced Repetition', icon: RefreshCw },
];

const BLOOM_OPTIONS: Array<{ code: 'RE' | 'UN' | 'AP' | 'AN'; label: string }> = [
  { code: 'RE', label: 'Remember (RE)' },
  { code: 'UN', label: 'Understand (UN)' },
  { code: 'AP', label: 'Apply (AP)' },
  { code: 'AN', label: 'Analyze (AN)' },
];

export function AssessmentBuilderView({
  manifest,
  attempts,
  mastery,
  initialMode = 'topics',
  isBuilding,
  buildError,
  onBuildAndStart,
}: AssessmentBuilderViewProps): React.ReactElement {
  const [builderMode, setBuilderMode] = useState<BuilderMode>(initialMode);
  const [deliveryMode, setDeliveryMode] = useState<'tutor' | 'exam'>('tutor');
  const [questionCount, setQuestionCount] = useState(15);
  const [timed, setTimed] = useState(false);
  const [minutesPerQuestion, setMinutesPerQuestion] = useState(1.5);

  // Mode 1: Topics & Guidelines
  const [selectedDiscs, setSelectedDiscs] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedBlooms, setSelectedBlooms] = useState<string[]>([]);
  const [difficultyMin, setDifficultyMin] = useState(1);
  const [difficultyMax, setDifficultyMax] = useState(10);
  const [selectedGuidelines, setSelectedGuidelines] = useState<string[]>([]);
  const [unseenOnly, setUnseenOnly] = useState(false);

  // Mode 3: Semantic
  const [semanticQuery, setSemanticQuery] = useState('');

  const disciplines = useMemo(
    () => (manifest ? Object.keys(manifest.disciplines).sort() : []),
    [manifest],
  );

  const availableShards = useMemo(() => {
    if (!manifest) return [];
    if (selectedDiscs.length === 0) return manifest.shards;
    const set = new Set(selectedDiscs);
    return manifest.shards.filter((s) => set.has(s.disciplineCode));
  }, [manifest, selectedDiscs]);

  const missedCount = useMemo(
    () => mastery.filter((m) => m.timesSeen > 0 && m.timesCorrect < m.timesSeen).length,
    [mastery],
  );
  const bookmarkCount = useMemo(() => mastery.filter((m) => m.bookmarked).length, [mastery]);
  const dueCount = useMemo(() => countSpacedRepetitionDue(mastery), [mastery]);
  const weakestTopics = useMemo(() => computeWeakestTopics(attempts, { maxTopics: 5 }), [attempts]);

  const toggleInList = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const estimatedMinutes = timed ? Math.max(5, Math.round(questionCount * minutesPerQuestion)) : null;

  const canLaunch = (() => {
    if (isBuilding) return false;
    if (builderMode === 'semantic') return semanticQuery.trim().length >= 3;
    if (builderMode === 'missed') return missedCount > 0;
    if (builderMode === 'bookmarks') return bookmarkCount > 0;
    if (builderMode === 'spaced_repetition') return dueCount > 0;
    if (builderMode === 'weakest') return weakestTopics.length > 0;
    return true;
  })();

  const handleLaunch = async () => {
    let title = 'Custom Practice Assessment';
    if (builderMode === 'topics') {
      const discLabel = selectedDiscs.length > 0 ? selectedDiscs.join(', ') : 'All Disciplines';
      title = `Custom Quiz: ${discLabel} (${questionCount} Qs)`;
    } else if (builderMode === 'missed') {
      title = `Missed Questions Review (${questionCount} Qs)`;
    } else if (builderMode === 'semantic') {
      title = `Semantic Set: "${semanticQuery.trim().slice(0, 36)}"`;
    } else if (builderMode === 'weakest') {
      title = `Weakest Areas Remediation`;
    } else if (builderMode === 'bookmarks') {
      title = `Bookmarked Questions Deck`;
    } else if (builderMode === 'spaced_repetition') {
      title = `Spaced Repetition Review`;
    }

    await onBuildAndStart({
      mode: builderMode,
      deliveryMode,
      questionCount,
      timeLimitMinutes: estimatedMinutes,
      unseenOnly,
      semanticQuery: semanticQuery.trim(),
      missedDisciplines: selectedDiscs,
      topicCriteria: {
        disciplines: selectedDiscs,
        topicCodes: selectedTopics,
        guidelines: selectedGuidelines,
        bloomLevels: selectedBlooms,
        difficultyMin,
        difficultyMax,
        unseenOnly,
        questionCount,
      },
      title,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          Build Custom Assessment
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Choose a targeted builder mode. Questions remain hidden until you launch the assessment.
        </p>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2">
        {BUILDER_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setBuilderMode(id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors sm:text-sm',
              builderMode === id
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Mode-Specific Builder Controls */}
        <Card className="space-y-5 p-6 lg:col-span-2">
          {builderMode === 'topics' && (
            <>
              <div className="space-y-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Disciplines <span className="font-normal text-[var(--text-secondary)]">(blank = all)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {disciplines.map((code) => {
                    const active = selectedDiscs.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleInList(selectedDiscs, code, setSelectedDiscs)}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                          active
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200'
                            : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {formatDisciplineName(code)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Topics <span className="font-normal text-[var(--text-secondary)]">(optional filter)</span>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border-color)] p-2">
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(
                      availableShards
                        .reduce((map, shard) => {
                          if (!map.has(shard.topicCode)) {
                            map.set(shard.topicCode, {
                              topicCode: shard.topicCode,
                              topicName: shard.topicName,
                            });
                          }
                          return map;
                        }, new Map<string, { topicCode: string; topicName: string }>())
                        .values(),
                    ).map((topic) => {
                      const active = selectedTopics.includes(topic.topicCode);
                      return (
                        <button
                          key={topic.topicCode}
                          type="button"
                          onClick={() => toggleInList(selectedTopics, topic.topicCode, setSelectedTopics)}
                          className={cn(
                            'rounded-md border px-2.5 py-1 text-[11px] transition-colors',
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {topic.topicCode}: {topic.topicName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {manifest?.guidelines && manifest.guidelines.length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Certification Guidelines <span className="font-normal text-[var(--text-secondary)]">(optional)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {manifest.guidelines.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => toggleInList(selectedGuidelines, g, setSelectedGuidelines)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs',
                          selectedGuidelines.includes(g)
                            ? 'border-indigo-600 bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200'
                            : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                        )}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">Bloom&apos;s Level</div>
                  <div className="flex flex-wrap gap-1.5">
                    {BLOOM_OPTIONS.map((b) => (
                      <button
                        key={b.code}
                        type="button"
                        onClick={() => toggleInList(selectedBlooms, b.code, setSelectedBlooms)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs',
                          selectedBlooms.includes(b.code)
                            ? 'border-indigo-600 bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200'
                            : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                        )}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Difficulty Range ({difficultyMin}–{difficultyMax})
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={difficultyMin}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDifficultyMin(Math.min(v, difficultyMax));
                      }}
                      className="w-full accent-indigo-600"
                    />
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={difficultyMax}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDifficultyMax(Math.max(v, difficultyMin));
                      }}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={unseenOnly}
                  onChange={(e) => setUnseenOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Only include questions I haven&apos;t seen yet
              </label>
            </>
          )}

          {builderMode === 'missed' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Previously Missed Questions
                </h2>
                <Badge variant={missedCount > 0 ? 'default' : 'outline'}>
                  {missedCount} available
                </Badge>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Automatically pulls questions you missed on prior attempts, prioritized by lowest accuracy and most recent miss.
              </p>
              <div className="flex flex-wrap gap-2">
                {disciplines.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleInList(selectedDiscs, code, setSelectedDiscs)}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-xs',
                      selectedDiscs.includes(code)
                        ? 'border-indigo-600 bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                    )}
                  >
                    {formatDisciplineName(code)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {builderMode === 'semantic' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Concept / Semantic Search Assessment
                </h2>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Describe a clinical concept, organism, or lab principle in plain English. We will assemble the closest matching questions for you to practice.
              </p>
              <Input
                value={semanticQuery}
                onChange={(e) => setSemanticQuery(e.target.value)}
                placeholder="e.g., cold agglutinin hemolytic anemia workup"
                className="text-sm"
              />
              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={unseenOnly}
                  onChange={(e) => setUnseenOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Prefer unseen questions
              </label>
            </div>
          )}

          {builderMode === 'weakest' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Weakest Areas Remediation
              </h2>
              {weakestTopics.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  Complete at least one assessment first so we can detect your lowest-performing topics automatically.
                </p>
              ) : (
                <div className="space-y-2">
                  {weakestTopics.map((topic) => (
                    <div
                      key={topic.topicCode}
                      className="flex items-center justify-between rounded-lg border border-[var(--border-color)] p-3 text-sm"
                    >
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">
                          {topic.topicCode} ({topic.disciplineCode})
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {topic.correct} / {topic.answered} correct
                        </div>
                      </div>
                      <Badge variant="outline">{topic.accuracyPct}%</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {builderMode === 'bookmarks' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Bookmarked Deck</h2>
                <Badge>{bookmarkCount} saved</Badge>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Quiz yourself on questions you bookmarked during Tutor mode or post-attempt review.
              </p>
            </div>
          )}

          {builderMode === 'spaced_repetition' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Spaced Repetition Due Queue
                </h2>
                <Badge>{dueCount} due now</Badge>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Missed questions reset to 1 day; correct streaks expand across 1d → 3d → 7d → 14d → 30d intervals.
              </p>
            </div>
          )}
        </Card>

        {/* Right Column: Delivery Settings & Launch */}
        <Card className="flex flex-col justify-between gap-5 p-6">
          <div className="space-y-5">
            <div className="space-y-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">Delivery Mode</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('tutor')}
                  className={cn(
                    'rounded-lg border p-2.5 text-left text-xs transition-colors',
                    deliveryMode === 'tutor'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100'
                      : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                  )}
                >
                  <div className="font-semibold">Tutor Mode</div>
                  <div className="mt-0.5 text-[11px] opacity-80">Instant rationales &amp; hints</div>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMode('exam')}
                  className={cn(
                    'rounded-lg border p-2.5 text-left text-xs transition-colors',
                    deliveryMode === 'exam'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100'
                      : 'border-[var(--border-color)] text-[var(--text-secondary)]',
                  )}
                >
                  <div className="font-semibold">Exam Sim</div>
                  <div className="mt-0.5 text-[11px] opacity-80">Feedback after submit</div>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-[var(--text-primary)]">Question Count</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  {questionCount}
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={75}
                step={5}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
              <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                <span>5</span>
                <span>25</span>
                <span>50</span>
                <span>75</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={timed}
                  onChange={(e) => setTimed(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <Clock className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                Enable countdown timer
              </label>
              {timed && (
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>Pace: {minutesPerQuestion} min/Q</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Total: {estimatedMinutes} min
                  </span>
                </div>
              )}
              {timed && (
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.5}
                  value={minutesPerQuestion}
                  onChange={(e) => setMinutesPerQuestion(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              )}
            </div>
          </div>

          <div className="space-y-2">
            {buildError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {buildError}
              </div>
            )}
            <Button
              size="md"
              disabled={!canLaunch}
              onClick={handleLaunch}
              className="w-full gap-2"
            >
              {isBuilding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Building Assessment...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Start Assessment
                </>
              )}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

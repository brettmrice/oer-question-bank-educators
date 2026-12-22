import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  Copy,
  CopyPlus,
  Download,
  ExternalLink,
  FolderPlus,
  GitBranch,
  GraduationCap,
  HardDrive,
  KeyRound,
  Layers,
  Link2,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import { BlueprintBalanceMeter } from '@/components/BlueprintBalanceMeter';
import { FormattedText } from '@/components/FormattedText';
import { QuizExportButtons } from '@/components/QuizExportButtons';
import {
  ContainerDeleteMenu,
  GroupSimilarVariantsPicker,
  QuizMoveTargetMenu,
} from '@/components/QuizStructureControls';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Select } from '@/components/ui/Select';
import { Badge, Button, Drawer, Input, Separator, Skeleton } from '@/components/ui/primitives';
import { getGitHubConfig } from '@/config/github';
import type { QuizWorkspaceRecord, SemanticSearchHistoryRecord } from '@/lib/db';
import { fetchQuestionsByIds } from '@/lib/duckdb';
import { sanitizeFilename, triggerTextDownload } from '@/lib/exporters/download';
import {
  publishPrebuiltGist,
  restoreWorkspaceFromPrivateGist,
  syncWorkspaceToPrivateGist,
} from '@/lib/githubApi';
import {
  hasGistScope,
  signInWithPersonalToken,
  signOutGitHub,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import type { LastLocalImportBatch } from '@/lib/localImport';
import {
  buildPrebuiltCatalogIssueUrl,
  encodePrebuiltHashUrl,
  type PrebuiltSharePayload,
} from '@/lib/prebuiltShare';
import { detectEnemyPairs } from '@/lib/quizAnalytics';
import { sanitizeGitHubUrl } from '@/lib/urlSafety';
import {
  addQuestionsToQuiz,
  addQuizGroup,
  addQuizSection,
  createQuiz,
  deleteQuiz,
  deleteQuizGroup,
  deleteQuizSection,
  duplicateQuiz,
  DuplicateQuizNameError,
  exportWorkspaceBackupJson,
  hasDuplicateQuizName,
  importWorkspaceBackupJson,
  moveQuizGroup,
  moveQuizQuestion,
  moveQuizSection,
  removeQuestionFromQuiz,
  renameQuiz,
  reorderQuizContainerItem,
  reorderQuizQuestion,
  setQuestionPoints,
  swapQuizQuestion,
  updateQuizGroup,
  updateQuizSection,
  type BackupStatus,
} from '@/lib/quizStore';
import {
  computeQuizNumbering,
  formatQuizQuestionCount,
  hasPoolBackedGroups,
  hasQuizSectionsOrGroups,
  listQuizGroups,
  listQuizSections,
  normalizeQuizStructure,
  resolveGroupPoolSize,
  type QuizContainerRef,
  type QuizGroupNode,
  type QuizSectionNode,
  type QuizStructure,
} from '@/lib/quizStructure';
import { BLOOM_META, cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export interface QuizManagerDrawerProps {
  open: boolean;
  focusNewQuizRequest?: number;
  manifest: ManifestData;
  quizzes: QuizWorkspaceRecord[];
  activeQuizId: string | null;
  backupStatus: BackupStatus | null;
  githubSession: GitHubSession | null;
  onGitHubSessionChange: (session: GitHubSession | null) => void;
  onOpenFeedbackDrawer?: () => void;
  onClose: () => void;
  onWorkspaceChanged: (nextActiveId?: string | null) => Promise<void>;
  onSelectActiveQuiz: (quizId: string) => Promise<void>;
  onLaunchPractice: (
    title: string,
    questions: QuestionRecord[],
    subtitle?: string,
    options?: {
      structure?: QuizStructure;
      customPoints?: Record<string, number>;
      isEducatorPreview?: boolean;
    },
  ) => void;
  onNotice: (msg: string) => void;
  linkedSemanticSearches?: SemanticSearchHistoryRecord[];
  onRestoreSemanticSearch?: (entryId: string) => void;
  lastLocalImportBatch?: LastLocalImportBatch | null;
  localGuestCount?: number;
  onOpenLocalImportModal?: () => void;
  onUndoLocalImport?: () => Promise<void> | void;
}

type ManagerTab = 'questions' | 'blueprint' | 'export' | 'share';

export function QuizManagerDrawer({
  open,
  focusNewQuizRequest = 0,
  manifest,
  quizzes,
  activeQuizId,
  backupStatus,
  githubSession,
  onGitHubSessionChange,
  onOpenFeedbackDrawer,
  onClose,
  onWorkspaceChanged,
  onSelectActiveQuiz,
  onLaunchPractice,
  onNotice,
  linkedSemanticSearches = [],
  onRestoreSemanticSearch,
  lastLocalImportBatch = null,
  localGuestCount = 0,
  onOpenLocalImportModal,
  onUndoLocalImport,
}: QuizManagerDrawerProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<ManagerTab>('questions');
  const [newQuizName, setNewQuizName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const newQuizInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || focusNewQuizRequest <= 0) return;
    const timer = window.setTimeout(() => {
      newQuizInputRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [open, focusNewQuizRequest]);
  const [editingName, setEditingName] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const [quizQuestions, setQuizQuestions] = useState<QuestionRecord[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);

  // Swap Variant inline picker state
  const [swapTargetId, setSwapTargetId] = useState<string | null>(null);
  const [swapCandidates, setSwapCandidates] = useState<QuestionRecord[]>([]);
  const [swapLoading, setSwapLoading] = useState(false);
  const [variantsPickerGroupId, setVariantsPickerGroupId] = useState<string | null>(null);

  // Share as Pre-Built fields
  const [shareAuthor, setShareAuthor] = useState('');
  const [shareInstitution, setShareInstitution] = useState('');
  const [shareTags, setShareTags] = useState('');
  const [copiedMode, setCopiedMode] = useState<string | null>(null);

  // GitHub Gist Sync & Public Pre-Built Gist state
  const canUseGist = hasGistScope(githubSession);
  const [gistSyncBusy, setGistSyncBusy] = useState(false);
  const [showPatBox, setShowPatBox] = useState(false);
  const [patDraft, setPatDraft] = useState('');
  const [sharedDevice, setSharedDevice] = useState(false);
  const [publishedPrebuiltGist, setPublishedPrebuiltGist] = useState<{
    gistId: string;
    htmlUrl: string;
    shareUrl: string;
    practiceShareUrl: string;
  } | null>(null);
  const [publishingGist, setPublishingGist] = useState(false);

  const githubConfig = getGitHubConfig();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeQuiz = useMemo(
    () => quizzes.find((q) => q.id === activeQuizId) ?? quizzes[0] ?? null,
    [quizzes, activeQuizId],
  );

  useEffect(() => {
    if (activeQuiz) {
      setRenameDraft(activeQuiz.name);
      setDescDraft(activeQuiz.description);
    }
    setEditingName(false);
    setRenameError(null);
    setSwapTargetId(null);
    setVariantsPickerGroupId(null);
  }, [activeQuiz?.id]);

  const isDuplicateNewQuizName = useMemo(
    () => hasDuplicateQuizName(quizzes, newQuizName),
    [quizzes, newQuizName],
  );
  const newQuizError = isDuplicateNewQuizName
    ? 'A quiz with this name already exists.'
    : createError;

  const isDuplicateRename = useMemo(
    () => (activeQuiz ? hasDuplicateQuizName(quizzes, renameDraft, activeQuiz.id) : false),
    [quizzes, renameDraft, activeQuiz],
  );
  const activeRenameError = isDuplicateRename
    ? 'A quiz with this name already exists.'
    : renameError;

  useEffect(() => {
    let cancelled = false;
    if (!open || !activeQuiz || activeQuiz.questionIds.length === 0) {
      setQuizQuestions([]);
      setQuestionsLoading(false);
      return;
    }

    setQuestionsLoading(true);
    fetchQuestionsByIds(manifest, activeQuiz.questionIds)
      .then((res) => {
        if (!cancelled) {
          setQuizQuestions(res);
          setQuestionsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQuizQuestions([]);
          setQuestionsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, manifest, activeQuiz?.id, activeQuiz?.questionIds]);

  const enemyPairs = useMemo(
    () => detectEnemyPairs(quizQuestions, activeQuiz?.structure),
    [quizQuestions, activeQuiz?.structure],
  );
  const activeQuestionIdSet = useMemo(
    () => new Set(activeQuiz?.questionIds ?? []),
    [activeQuiz?.questionIds],
  );
  const activeStructure = useMemo(
    () =>
      activeQuiz
        ? normalizeQuizStructure(activeQuiz.questionIds, activeQuiz.structure)
        : null,
    [activeQuiz],
  );
  const activeNumbering = useMemo(
    () => (activeStructure ? computeQuizNumbering(activeStructure) : null),
    [activeStructure],
  );
  const { hasSections: activeHasSections, hasGroups: activeHasGroups } =
    hasQuizSectionsOrGroups(activeStructure);
  const activeHasStructure = activeHasSections || activeHasGroups;
  const activeSections = useMemo(
    () => (activeStructure ? listQuizSections(activeStructure) : []),
    [activeStructure],
  );
  const activeGroups = useMemo(
    () => (activeStructure ? listQuizGroups(activeStructure) : []),
    [activeStructure],
  );
  const quizQuestionsById = useMemo(
    () => new Map(quizQuestions.map((q) => [q.id, q])),
    [quizQuestions],
  );
  const [draftPoints, setDraftPoints] = useState<Record<string, string>>({});
  const pointTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    setDraftPoints({});
    const timers = pointTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [activeQuiz?.id]);

  const schedulePointCommit = (
    quizId: string,
    questionId: string,
    rawVal: string,
    immediate = false,
  ) => {
    setDraftPoints((prev) => ({ ...prev, [questionId]: rawVal }));
    const key = `${quizId}:${questionId}`;
    const existingTimer = pointTimersRef.current.get(key);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pointTimersRef.current.delete(key);
    }
    const commit = async () => {
      await setQuestionPoints(quizId, questionId, Number(rawVal));
      await onWorkspaceChanged(quizId);
    };
    if (immediate) {
      void commit();
      return;
    }
    const timerId = window.setTimeout(() => {
      pointTimersRef.current.delete(key);
      void commit();
    }, 250);
    pointTimersRef.current.set(key, timerId);
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuizName.trim();
    if (!trimmed || isDuplicateNewQuizName) return;
    setCreateError(null);
    try {
      const created = await createQuiz(trimmed, '', { activate: true });
      setNewQuizName('');
      await onWorkspaceChanged(created.id);
    } catch (err) {
      if (err instanceof DuplicateQuizNameError) {
        setCreateError(err.message);
        return;
      }
      throw err;
    }
  };

  const handleSaveRename = async () => {
    if (!activeQuiz || !renameDraft.trim() || isDuplicateRename) return;
    setRenameError(null);
    try {
      await renameQuiz(activeQuiz.id, renameDraft, descDraft);
      setEditingName(false);
      await onWorkspaceChanged(activeQuiz.id);
    } catch (err) {
      if (err instanceof DuplicateQuizNameError) {
        setRenameError(err.message);
        return;
      }
      throw err;
    }
  };

  const handleDuplicate = async () => {
    if (!activeQuiz) return;
    const copy = await duplicateQuiz(activeQuiz.id);
    if (copy) {
      await onWorkspaceChanged(copy.id);
    }
  };

  const handleDelete = async () => {
    if (!activeQuiz) return;
    await deleteQuiz(activeQuiz.id);
    await onWorkspaceChanged();
  };

  const handleDownloadBackup = async () => {
    const json = await exportWorkspaceBackupJson();
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      json,
      `mls_oer_workspace_backup_${dateStamp}.json`,
      'application/json;charset=utf-8',
    );
    await onWorkspaceChanged(activeQuiz?.id);
    onNotice('Downloaded JSON recovery snapshot of your quizzes and saved questions.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importWorkspaceBackupJson(text, 'merge');
      await onWorkspaceChanged();
      onNotice(
        `Imported ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s) into local IndexedDB.`,
      );
    } catch (err: unknown) {
      onNotice(
        `Backup import failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const openSwapPicker = async (question: QuestionRecord) => {
    if (swapTargetId === question.id) {
      setSwapTargetId(null);
      return;
    }
    setSwapTargetId(question.id);
    setSwapLoading(true);
    try {
      const candidates = await fetchQuestionsByIds(manifest, question.similarIds);
      setSwapCandidates(candidates);
    } catch {
      setSwapCandidates([]);
    } finally {
      setSwapLoading(false);
    }
  };

  const handleSwap = async (oldId: string, newId: string) => {
    if (!activeQuiz) return;
    await swapQuizQuestion(activeQuiz.id, oldId, newId);
    setSwapTargetId(null);
    await onWorkspaceChanged(activeQuiz.id);
  };

  const sharePayload: PrebuiltSharePayload | null = useMemo(() => {
    if (!activeQuiz || (activeQuiz.questionIds.length === 0 && !hasPoolBackedGroups(activeQuiz.structure))) return null;
    const parsedTags = shareTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return {
      title: activeQuiz.name,
      description: activeQuiz.description,
      author: shareAuthor.trim() || undefined,
      institution: shareInstitution.trim() || undefined,
      tags: parsedTags.length > 0 ? parsedTags : activeQuiz.tags ?? ['educator-shared'],
      questionIds: activeQuiz.questionIds,
      customPoints: activeQuiz.customPoints,
      ...(activeQuiz.structure ? { structure: activeQuiz.structure } : {}),
      license: 'CC0-1.0',
    };
  }, [activeQuiz, shareAuthor, shareInstitution, shareTags]);

  const copyShareUrl = async (mode: 'educator' | 'practice') => {
    if (!sharePayload) return;
    const url = encodePrebuiltHashUrl(sharePayload, mode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      onNotice(`Share URL ready: ${url}`);
    }
  };

  const handleSyncGist = async () => {
    if (!githubSession) return;
    setGistSyncBusy(true);
    try {
      const res = await syncWorkspaceToPrivateGist(githubSession.accessToken);
      await onWorkspaceChanged(activeQuiz?.id ?? null);
      onNotice(`Synced workspace to private GitHub Gist (${res.gistId.slice(0, 8)}…).`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handleRestoreGist = async () => {
    if (!githubSession) return;
    setGistSyncBusy(true);
    try {
      const res = await restoreWorkspaceFromPrivateGist(githubSession.accessToken, 'merge');
      await onWorkspaceChanged(activeQuiz?.id ?? null);
      onNotice(
        `Restored ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s) from private GitHub Gist.`,
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handleConnectPat = async (e: React.FormEvent) => {
    e.preventDefault();
    setGistSyncBusy(true);
    try {
      const session = await signInWithPersonalToken(patDraft, { sharedDevice });
      onGitHubSessionChange(session);
      setPatDraft('');
      setShowPatBox(false);
      onNotice(`Connected GitHub Gist Sync as @${session.username}.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handlePublishPrebuiltGist = async () => {
    if (!githubSession || !sharePayload) return;
    setPublishingGist(true);
    try {
      const res = await publishPrebuiltGist(githubSession.accessToken, sharePayload);
      setPublishedPrebuiltGist(res);
      onNotice(`Published public Pre-Built Gist (${res.gistId.slice(0, 8)}…).`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishingGist(false);
    }
  };

  const unsyncedTotal =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
      title="My Quizzes & Export Workspace"
      subtitle="Manage multiple quizzes, inspect blueprint coverage, export to LMS/Word, or share as Pre-Built."
    >
      <div className="space-y-5">
        {/* Explicit No-Cloud-Backend Usage Storage Disclosure & Backup Guardrail */}
        <div
          className={cn(
            'rounded-xl border p-3.5 text-xs space-y-2.5',
            unsyncedTotal > 0
              ? 'border-amber-300 bg-amber-50/80 text-amber-950'
              : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-primary)]',
          )}
        >
          <div className="flex items-start gap-2">
            <HardDrive className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="space-y-1">
              <p className="font-semibold">
                Local Browser Storage Only — No Cloud User Database
              </p>
              <p className="leading-relaxed opacity-90">
                Because this $0 static OER does not store personal usage on a dedicated cloud
                server, your quizzes, bookmarks, and notes live strictly in this browser&apos;s
                IndexedDB. Downloading a <strong>JSON Backup</strong> or connecting{' '}
                <strong>Private GitHub Gist Sync</strong> is <strong>required</strong> to
                preserve and track usage across devices or browser clears.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/70">
            <span className="font-medium">
              {unsyncedTotal > 0 ? (
                <>
                  Unsaved changes: <strong>{backupStatus?.unsyncedQuizCount ?? 0}</strong>{' '}
                  quiz(zes), <strong>{backupStatus?.unsyncedBookmarkCount ?? 0}</strong>{' '}
                  bookmark(s) since last backup
                </>
              ) : (
                <>
                  Workspace backed up ({backupStatus?.totalQuizzes ?? quizzes.length} quizzes)
                </>
              )}
            </span>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="bg-[var(--bg-surface)] h-7 text-xs"
              >
                <Upload className="h-3 w-3" />
                Import JSON
              </Button>
              <Button
                variant={unsyncedTotal > 0 ? 'primary' : 'outline'}
                size="sm"
                onClick={handleDownloadBackup}
                className="h-7 text-xs"
              >
                <Download className="h-3 w-3" />
                Download JSON Snapshot
              </Button>
            </div>
          </div>

          {/* GitHub Private Gist Sync Controls */}
          <div className="pt-2 border-t border-amber-200/70 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px]">
                <GitHubIcon className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                {githubSession ? (
                  <span>
                    GitHub Gist Sync connected as <strong>@{githubSession.username}</strong>
                    {backupStatus?.syncMode === 'gist_synced' && ' (Synced)'}
                  </span>
                ) : (
                  <span>Optional: Sync quizzes across devices using your own Private GitHub Gist</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {githubSession ? (
                  <>
                    {canUseGist ? (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={gistSyncBusy}
                          onClick={handleSyncGist}
                          className="bg-[var(--bg-surface)] h-7 text-xs"
                        >
                          <Cloud className="h-3 w-3 text-indigo-600" />
                          {gistSyncBusy ? 'Syncing...' : 'Sync to Private Gist'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={gistSyncBusy}
                          onClick={handleRestoreGist}
                          className="bg-[var(--bg-surface)] h-7 text-xs"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Restore Gist
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-amber-800 dark:text-amber-300">
                          Basic (Learner) permissions — Gist access required to sync.
                        </span>
                        {githubConfig.isOAuthConfigured && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              try {
                                startGitHubOAuthFlow({
                                  sharedDevice: githubSession.sharedDevice,
                                });
                              } catch (err) {
                                onNotice(err instanceof Error ? err.message : String(err));
                              }
                            }}
                            className="bg-[var(--bg-surface)] h-7 text-xs"
                          >
                            <Cloud className="h-3 w-3 text-indigo-600" />
                            Authorize Gist Sync
                          </Button>
                        )}
                      </>
                    )}
                    {localGuestCount > 0 && onOpenLocalImportModal && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={onOpenLocalImportModal}
                        className="bg-[var(--bg-surface)] h-7 text-xs"
                      >
                        Review local data ({localGuestCount})
                      </Button>
                    )}
                    {lastLocalImportBatch && onUndoLocalImport && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void onUndoLocalImport()}
                        className="bg-[var(--bg-surface)] h-7 text-xs text-amber-700 border-amber-300 dark:text-amber-300 dark:border-amber-800"
                      >
                        Undo last local import
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await signOutGitHub();
                        onGitHubSessionChange(null);
                      }}
                      className="h-7 text-xs"
                    >
                      <LogOut className="h-3 w-3" />
                      Disconnect
                    </Button>
                  </>
                ) : (
                  <>
                    {githubConfig.isOAuthConfigured && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          try {
                            startGitHubOAuthFlow({ sharedDevice });
                          } catch (err) {
                            onNotice(err instanceof Error ? err.message : String(err));
                          }
                        }}
                        className="bg-[var(--bg-surface)] h-7 text-xs"
                      >
                        <GitHubIcon className="h-3 w-3" />
                        Sign in with GitHub
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowPatBox((prev) => !prev)}
                      className="bg-[var(--bg-surface)] h-7 text-xs"
                    >
                      <KeyRound className="h-3 w-3" />
                      Connect via Token (PAT)
                    </Button>
                    {onOpenFeedbackDrawer && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={onOpenFeedbackDrawer}
                        className="h-7 text-xs"
                      >
                        Auth Options
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {!githubSession && (
              <label className="flex items-center gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharedDevice}
                  onChange={(e) => setSharedDevice(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <span>Shared / public computer (session-only login &amp; clear cached data on disconnect)</span>
              </label>
            )}

            {showPatBox && !githubSession && (
              <form onSubmit={handleConnectPat} className="flex flex-wrap gap-2">
                <Input
                  type="password"
                  value={patDraft}
                  onChange={(e) => setPatDraft(e.target.value)}
                  placeholder="Paste GitHub PAT (with gist scope)..."
                  aria-label="GitHub PAT for private gist sync"
                  className="h-7 flex-1 min-w-[200px] text-xs bg-[var(--bg-surface)]"
                />
                <Button type="submit" variant="primary" size="sm" disabled={gistSyncBusy} className="h-7 text-xs">
                  {gistSyncBusy ? 'Connecting...' : 'Connect'}
                </Button>
              </form>
            )}
          </div>
        </div>

        {/* Create Quiz & Switch Active Quiz */}
        <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 space-y-3">
          <form onSubmit={handleCreateQuiz} className="flex flex-wrap gap-2">
            <Input
              ref={newQuizInputRef}
              aria-label="New quiz name"
              aria-invalid={Boolean(newQuizError)}
              aria-describedby={newQuizError ? 'drawer-new-quiz-error' : undefined}
              value={newQuizName}
              onChange={(e) => {
                setNewQuizName(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder="Create a new quiz (e.g., Fall 2026 Hematology Midterm)..."
              className={cn(
                'flex-1 min-w-[220px]',
                newQuizError && 'border-rose-400 focus-visible:ring-rose-500',
              )}
            />
            <Button
              type="submit"
              variant="primary"
              disabled={!newQuizName.trim() || isDuplicateNewQuizName}
            >
              <Plus className="h-4 w-4" />
              Create Quiz
            </Button>
          </form>
          {newQuizError && (
            <p id="drawer-new-quiz-error" role="alert" className="text-xs text-rose-600">
              {newQuizError}
            </p>
          )}

          {quizzes.length > 0 && activeQuiz && (
            <div className="pt-3 border-t border-[var(--border-color)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <label
                    htmlFor="active-quiz-select"
                    className="text-xs font-semibold text-[var(--text-secondary)] shrink-0"
                  >
                    Active Quiz:
                  </label>
                  <Select
                    id="active-quiz-select"
                    value={activeQuiz.id}
                    onChange={onSelectActiveQuiz}
                    className="flex-1 min-w-0"
                    triggerClassName="w-full font-semibold"
                    options={quizzes.map((q) => ({
                      value: q.id,
                      label: `${q.name} (${formatQuizQuestionCount(q)})`,
                    }))}
                  />
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenameError(null);
                      if (activeQuiz) {
                        setRenameDraft(activeQuiz.name);
                        setDescDraft(activeQuiz.description);
                      }
                      setEditingName((prev) => !prev);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Rename
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleDuplicate}>
                    <CopyPlus className="h-3.5 w-3.5" />
                    Duplicate
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleDelete}
                    className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
              </div>

              {editingName && (
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 space-y-2">
                  <Input
                    aria-label="Edit quiz title"
                    aria-invalid={Boolean(activeRenameError)}
                    aria-describedby={activeRenameError ? 'drawer-rename-quiz-error' : undefined}
                    value={renameDraft}
                    onChange={(e) => {
                      setRenameDraft(e.target.value);
                      if (renameError) setRenameError(null);
                    }}
                    placeholder="Quiz title"
                    className={cn(
                      activeRenameError && 'border-rose-400 focus-visible:ring-rose-500',
                    )}
                  />
                  {activeRenameError && (
                    <p id="drawer-rename-quiz-error" role="alert" className="text-xs text-rose-600">
                      {activeRenameError}
                    </p>
                  )}
                  <Input
                    aria-label="Edit quiz description"
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    placeholder="Optional course / assessment description..."
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingName(false);
                        setRenameError(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!renameDraft.trim() || isDuplicateRename}
                      onClick={handleSaveRename}
                    >
                      Save Details
                    </Button>
                  </div>
                </div>
              )}

              {activeQuiz.remixedFrom && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                  <GitBranch className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  <span>
                    Remixed from Pre-Built:{' '}
                    <strong>{activeQuiz.remixedFrom.title}</strong>
                    {activeQuiz.remixedFrom.author
                      ? ` by ${activeQuiz.remixedFrom.author}`
                      : ''}
                  </span>
                </div>
              )}

              {(() => {
                const quizLinkedSearches = linkedSemanticSearches.filter((s) =>
                  s.linkedQuizIds?.includes(activeQuiz.id),
                );
                if (quizLinkedSearches.length === 0) return null;
                return (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 dark:border-indigo-800/70 dark:bg-indigo-950/30 px-3 py-2 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                      <Link2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      Linked Semantic Searches
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quizLinkedSearches.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            onRestoreSemanticSearch?.(entry.id);
                            onClose();
                          }}
                          title={entry.note ? `${entry.prompt} — ${entry.note}` : entry.prompt}
                          className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-white dark:border-indigo-700 dark:bg-slate-900 px-2 py-1 text-xs font-medium text-indigo-950 dark:text-indigo-100 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
                        >
                          <span className="max-w-[200px] truncate">{entry.prompt}</span>
                          <Badge className="text-[10px] px-1.5 py-0 tabular-nums">
                            {entry.resultCount.toLocaleString()}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Active Quiz Tabs */}
        {!activeQuiz ? (
          <div className="rounded-xl border border-dashed border-[var(--border-color)] p-8 text-center text-sm text-[var(--text-secondary)]">
            Create your first quiz above to start adding questions and exporting to D2L, QTI,
            Aiken, or Word.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-color)] pb-2">
              {(
                [
                  ['questions', `Questions (${formatQuizQuestionCount(activeQuiz)})`],
                  ['blueprint', 'Blueprint'],
                  ['export', 'Export'],
                  ['share', 'Share as Pre-Built'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                    activeTab === tabKey
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[var(--bg-primary)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'questions' && (
              <div className="space-y-3">
                {/* Structure Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/50 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={async () => {
                        await addQuizSection(activeQuiz.id);
                        await onWorkspaceChanged(activeQuiz.id);
                      }}
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-indigo-600" />
                      + Section
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={async () => {
                        await addQuizGroup(activeQuiz.id, { sectionId: null });
                        await onWorkspaceChanged(activeQuiz.id);
                      }}
                    >
                      <Layers className="h-3.5 w-3.5 text-indigo-600" />
                      + Group
                    </Button>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {formatQuizQuestionCount(activeQuiz)}
                  </span>
                </div>

                {/* Enemy Question Warnings */}
                {enemyPairs.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                      <span>
                        Enemy Question Warning: {enemyPairs.length} near-duplicate pair
                        {enemyPairs.length === 1 ? '' : 's'} detected (cosine &gt; 0.90)
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {enemyPairs.map((pair) => (
                        <div
                          key={`${pair.a.id}-${pair.b.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-[var(--bg-surface)] px-3 py-2 text-xs"
                        >
                          <span className="text-[var(--text-primary)]">
                            <strong className="font-mono">{pair.a.displayId}</strong> and{' '}
                            <strong className="font-mono">{pair.b.displayId}</strong> test
                            nearly identical content.
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => openSwapPicker(pair.b)}
                            >
                              <RefreshCw className="h-3 w-3" />
                              Swap {pair.b.displayId}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px] text-rose-600"
                              onClick={async () => {
                                await removeQuestionFromQuiz(activeQuiz.id, pair.b.id);
                                await onWorkspaceChanged(activeQuiz.id);
                              }}
                            >
                              Remove
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {questionsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : quizQuestions.length === 0 && !activeHasStructure ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-color)] p-8 text-center text-xs text-[var(--text-secondary)]">
                    This quiz has no questions yet. Click{' '}
                    <strong>+ Add to Quiz</strong> on any question card in the Explorer.
                  </div>
                ) : activeHasStructure && activeStructure ? (
                  <div className="space-y-3">
                    {(() => {
                      const renderDrawerQuestionRow = (
                        q: QuestionRecord,
                        ctx: {
                          sectionId: string | null;
                          groupId: string | null;
                          containerIndex: number;
                          containerTotal: number;
                          groupPoints?: number;
                        },
                      ) => {
                        const bloom = BLOOM_META[q.bloomLevel];
                        const pts = ctx.groupPoints ?? activeQuiz.customPoints[q.id] ?? 1;
                        const isSwapOpen = swapTargetId === q.id;
                        const slotLabel =
                          activeNumbering?.byQuestionId[q.id]?.label ??
                          String(ctx.containerIndex + 1);
                        const containerRef: QuizContainerRef = ctx.groupId
                          ? { type: 'group', groupId: ctx.groupId }
                          : ctx.sectionId
                            ? { type: 'section', sectionId: ctx.sectionId }
                            : { type: 'root' };

                        return (
                          <div
                            key={q.id}
                            className={cn(
                              'rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3.5 space-y-2.5',
                              !isSwapOpen && 'cv-auto-card',
                            )}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
                                    #{slotLabel}
                                  </span>
                                  <span className="text-[11px] font-medium text-[var(--text-primary)]">
                                    {q.disciplineCode}
                                  </span>
                                  <span aria-hidden="true" className="text-[10px] text-[var(--text-secondary)]/50">
                                    |
                                  </span>
                                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                    {q.displayId}
                                  </span>
                                  {bloom && (
                                    <>
                                      <span aria-hidden="true" className="text-[10px] text-[var(--text-secondary)]/50">
                                        |
                                      </span>
                                      <span title={bloom.label} className="text-[11px] font-medium text-[var(--text-primary)]">
                                        {bloom.short}
                                      </span>
                                    </>
                                  )}
                                  <span aria-hidden="true" className="text-[10px] text-[var(--text-secondary)]/50">
                                    |
                                  </span>
                                  <span className="text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                                    Diff {q.difficulty}
                                  </span>
                                </div>
                                <p className="text-xs font-medium text-[var(--text-primary)] line-clamp-2">
                                  <FormattedText text={q.questionText} />
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-1 shrink-0">
                                {ctx.groupId ? (
                                  <Badge variant="outline" className="text-[10px] mr-1 tabular-nums">
                                    {pts} pt{pts === 1 ? '' : 's'} (group)
                                  </Badge>
                                ) : (
                                  <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] mr-1">
                                    Pts
                                    <input
                                      type="number"
                                      min={0.5}
                                      step={0.5}
                                      value={draftPoints[q.id] ?? String(pts)}
                                      aria-label={`Points for ${q.displayId}`}
                                      onChange={(e) => {
                                        schedulePointCommit(activeQuiz.id, q.id, e.target.value, false);
                                      }}
                                      onBlur={(e) => {
                                        if (draftPoints[q.id] !== undefined) {
                                          schedulePointCommit(activeQuiz.id, q.id, e.target.value, true);
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          schedulePointCommit(
                                            activeQuiz.id,
                                            q.id,
                                            e.currentTarget.value,
                                            true,
                                          );
                                        }
                                      }}
                                      className="h-7 w-14 rounded border border-[var(--border-color)] px-1.5 text-xs text-[var(--text-primary)]"
                                    />
                                  </label>
                                )}
                                <QuizMoveTargetMenu
                                  kind="question"
                                  sections={activeSections}
                                  groups={activeGroups}
                                  currentSectionId={ctx.sectionId}
                                  currentGroupId={ctx.groupId}
                                  ariaLabel={`Move ${q.displayId}`}
                                  isAtQuizTop={
                                    ctx.sectionId === null &&
                                    ctx.groupId === null &&
                                    ctx.containerIndex <= 0
                                  }
                                  isAtQuizBottom={
                                    ctx.sectionId === null &&
                                    ctx.groupId === null &&
                                    ctx.containerIndex >= ctx.containerTotal - 1
                                  }
                                  onMoveToTop={async () => {
                                    await moveQuizQuestion(activeQuiz.id, q.id, {
                                      sectionId: null,
                                      groupId: null,
                                      index: 0,
                                    });
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onMoveToBottom={async () => {
                                    await moveQuizQuestion(activeQuiz.id, q.id, {
                                      sectionId: null,
                                      groupId: null,
                                    });
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onMoveToTarget={async (target) => {
                                    await moveQuizQuestion(activeQuiz.id, q.id, target);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  disabled={ctx.containerIndex === 0}
                                  aria-label={`Move ${q.displayId} up`}
                                  onClick={async () => {
                                    await reorderQuizContainerItem(
                                      activeQuiz.id,
                                      containerRef,
                                      ctx.containerIndex,
                                      ctx.containerIndex - 1,
                                    );
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  disabled={ctx.containerIndex >= ctx.containerTotal - 1}
                                  aria-label={`Move ${q.displayId} down`}
                                  onClick={async () => {
                                    await reorderQuizContainerItem(
                                      activeQuiz.id,
                                      containerRef,
                                      ctx.containerIndex,
                                      ctx.containerIndex + 1,
                                    );
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                {q.similarIds.length > 0 && (
                                  <Button
                                    variant={isSwapOpen ? 'primary' : 'outline'}
                                    size="sm"
                                    className="h-7 px-2 text-[11px]"
                                    onClick={() => openSwapPicker(q)}
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                    Swap Variant
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove ${q.displayId}`}
                                  onClick={async () => {
                                    await removeQuestionFromQuiz(activeQuiz.id, q.id);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  className="text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>

                            {isSwapOpen && (
                              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2">
                                <div className="flex items-center justify-between text-xs font-semibold text-indigo-950">
                                  <span>Choose a similar variant to swap in-place:</span>
                                  <button
                                    type="button"
                                    onClick={() => setSwapTargetId(null)}
                                    className="text-[11px] text-indigo-700 hover:underline cursor-pointer"
                                  >
                                    Close
                                  </button>
                                </div>
                                {swapLoading ? (
                                  <Skeleton className="h-12 w-full" />
                                ) : swapCandidates.length === 0 ? (
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    No sibling variants found.
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {swapCandidates.map((cand) => {
                                      const alreadyInQuiz = activeQuestionIdSet.has(cand.id);
                                      return (
                                        <div
                                          key={cand.id}
                                          className="flex items-center justify-between gap-2 rounded border border-indigo-200 bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-mono font-semibold text-[var(--text-primary)] mr-1.5">
                                              {cand.displayId}
                                            </span>
                                            <span className="text-[var(--text-primary)] line-clamp-1">
                                              <FormattedText text={cand.questionText} />
                                            </span>
                                          </div>
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={alreadyInQuiz}
                                            onClick={() => handleSwap(q.id, cand.id)}
                                            className="h-6 px-2 text-[11px] shrink-0"
                                          >
                                            {alreadyInQuiz ? 'Already in quiz' : 'Use Variant'}
                                          </Button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      };

                      const renderDrawerGroup = (
                        group: QuizGroupNode,
                        sectionId: string | null,
                        containerIndex: number,
                        containerTotal: number,
                      ) => {
                        const slotLabel = activeNumbering?.byGroupId[group.id]?.slotLabel ?? '—';
                        const resolved = group.questionIds
                          .map((id) => quizQuestionsById.get(id))
                          .filter((q): q is QuestionRecord => Boolean(q));
                        const pickerOpen = variantsPickerGroupId === group.id;
                        const parentRef: QuizContainerRef = sectionId
                          ? { type: 'section', sectionId }
                          : { type: 'root' };

                        return (
                          <div
                            key={group.id}
                            className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-indigo-950/20 p-3 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <Badge variant="accent" className="font-mono text-[10px] shrink-0">
                                  #{slotLabel}
                                </Badge>
                                <Input
                                  aria-label={`Group title for #${slotLabel}`}
                                  defaultValue={group.title ?? ''}
                                  placeholder="Random Group title (optional)..."
                                  onBlur={async (e) => {
                                    const next = e.target.value.trim();
                                    if (next !== (group.title ?? '')) {
                                      await updateQuizGroup(activeQuiz.id, group.id, { title: next });
                                      await onWorkspaceChanged(activeQuiz.id);
                                    }
                                  }}
                                  className="h-7 min-w-[140px] flex-1 text-xs font-semibold bg-[var(--bg-surface)]"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <label className="inline-flex items-center gap-1 rounded border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px]">
                                  <span>Pick</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={group.pickCount}
                                    aria-label={`Drawer pick count for ${group.title || `#${slotLabel}`}`}
                                    onChange={async (e) => {
                                      const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                                      await updateQuizGroup(activeQuiz.id, group.id, { pickCount: val });
                                      await onWorkspaceChanged(activeQuiz.id);
                                    }}
                                    className="w-10 bg-transparent text-center font-mono font-semibold"
                                  />
                                  <span>of {resolveGroupPoolSize(group, manifest).toLocaleString()}</span>
                                </label>
                                <label className="inline-flex items-center gap-1 rounded border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px]">
                                  <span>Pts</span>
                                  <input
                                    type="number"
                                    min={0.5}
                                    step={0.5}
                                    value={group.points ?? 1}
                                    aria-label={`Drawer points for ${group.title || `#${slotLabel}`}`}
                                    onChange={async (e) => {
                                      const val = Number(e.target.value);
                                      if (Number.isFinite(val) && val > 0) {
                                        await updateQuizGroup(activeQuiz.id, group.id, { points: val });
                                        await onWorkspaceChanged(activeQuiz.id);
                                      }
                                    }}
                                    className="w-11 bg-transparent text-center font-mono font-semibold"
                                  />
                                </label>
                                <Button
                                  type="button"
                                  variant={pickerOpen ? 'secondary' : 'outline'}
                                  size="sm"
                                  onClick={() =>
                                    setVariantsPickerGroupId((prev) =>
                                      prev === group.id ? null : group.id,
                                    )
                                  }
                                  className="h-7 gap-1 px-2 text-xs"
                                >
                                  <GitBranch className="h-3 w-3 text-indigo-600" />
                                  + Similar
                                </Button>
                                <QuizMoveTargetMenu
                                  kind="group"
                                  sections={activeSections}
                                  currentSectionId={sectionId}
                                  ariaLabel={`Move group #${slotLabel}`}
                                  isAtQuizTop={sectionId === null && containerIndex <= 0}
                                  isAtQuizBottom={
                                    sectionId === null && containerIndex >= containerTotal - 1
                                  }
                                  onMoveToTop={async () => {
                                    await moveQuizGroup(activeQuiz.id, group.id, null, 0);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onMoveToBottom={async () => {
                                    await moveQuizGroup(activeQuiz.id, group.id, null);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onMoveToTarget={async (target) => {
                                    await moveQuizGroup(
                                      activeQuiz.id,
                                      group.id,
                                      target.sectionId,
                                      target.index,
                                    );
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={containerIndex === 0}
                                  aria-label={`Move group #${slotLabel} up`}
                                  onClick={async () => {
                                    await reorderQuizContainerItem(
                                      activeQuiz.id,
                                      parentRef,
                                      containerIndex,
                                      containerIndex - 1,
                                    );
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={containerIndex >= containerTotal - 1}
                                  aria-label={`Move group #${slotLabel} down`}
                                  onClick={async () => {
                                    await reorderQuizContainerItem(
                                      activeQuiz.id,
                                      parentRef,
                                      containerIndex,
                                      containerIndex + 1,
                                    );
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                <ContainerDeleteMenu
                                  kind="group"
                                  itemCount={resolveGroupPoolSize(group, manifest)}
                                  onDeleteKeepItems={async () => {
                                    await deleteQuizGroup(activeQuiz.id, group.id, 'keep_items');
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onDeleteWithItems={async () => {
                                    await deleteQuizGroup(activeQuiz.id, group.id, 'delete_items');
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                />
                              </div>
                            </div>

                            {pickerOpen && (
                              <GroupSimilarVariantsPicker
                                manifest={manifest}
                                groupId={group.id}
                                groupQuestions={resolved}
                                quizQuestionIds={activeQuiz.questionIds}
                                open={pickerOpen}
                                onClose={() => setVariantsPickerGroupId(null)}
                                onAddVariantsToGroup={async (gid, ids) => {
                                  await addQuestionsToQuiz(activeQuiz.id, ids, { groupId: gid });
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                              />
                            )}

                            {resolved.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-indigo-300 px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                                Empty group — use Move on any question or + Similar above.
                              </p>
                            ) : (
                              <div className="space-y-2 pl-2 border-l-2 border-indigo-300/80">
                                {resolved.map((q, gIdx) =>
                                  renderDrawerQuestionRow(q, {
                                    sectionId,
                                    groupId: group.id,
                                    containerIndex: gIdx,
                                    containerTotal: resolved.length,
                                    groupPoints: group.points ?? 1,
                                  }),
                                )}
                              </div>
                            )}
                          </div>
                        );
                      };

                      const renderDrawerSection = (
                        section: QuizSectionNode,
                        rootIdx: number,
                        rootTotal: number,
                      ) => {
                        const secNum = activeNumbering?.bySectionId[section.id];
                        return (
                          <div
                            key={section.id}
                            className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]/40 p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <Input
                                  aria-label={`Section title: ${section.title}`}
                                  defaultValue={section.title}
                                  onBlur={async (e) => {
                                    const next = e.target.value.trim();
                                    if (next && next !== section.title) {
                                      await updateQuizSection(activeQuiz.id, section.id, { title: next });
                                      await onWorkspaceChanged(activeQuiz.id);
                                    }
                                  }}
                                  className="h-7 min-w-[140px] flex-1 text-xs font-semibold bg-[var(--bg-surface)]"
                                />
                                <Badge variant="outline" className="text-[10px] shrink-0 tabular-nums">
                                  {secNum?.poolCount ?? 0} Qs
                                </Badge>
                              </div>

                              <div className="flex flex-wrap items-center gap-1 shrink-0">
                                <Button
                                  type="button"
                                  variant={section.shuffle ? 'secondary' : 'outline'}
                                  size="sm"
                                  aria-pressed={Boolean(section.shuffle)}
                                  onClick={async () => {
                                    await updateQuizSection(activeQuiz.id, section.id, {
                                      shuffle: !section.shuffle,
                                    });
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  className="h-7 gap-1 px-2 text-xs"
                                >
                                  <Shuffle className="h-3 w-3" />
                                  Shuffle
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={async () => {
                                    await addQuizGroup(activeQuiz.id, { sectionId: section.id });
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  className="h-7 gap-1 px-2 text-xs"
                                >
                                  <Layers className="h-3 w-3 text-indigo-600" />
                                  + Group
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={rootIdx === 0}
                                  aria-label={`Move section ${section.title} up`}
                                  onClick={async () => {
                                    await moveQuizSection(activeQuiz.id, section.id, rootIdx - 1);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={rootIdx >= rootTotal - 1}
                                  aria-label={`Move section ${section.title} down`}
                                  onClick={async () => {
                                    await moveQuizSection(activeQuiz.id, section.id, rootIdx + 1);
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                <ContainerDeleteMenu
                                  kind="section"
                                  itemCount={secNum?.poolCount ?? 0}
                                  onDeleteKeepItems={async () => {
                                    await deleteQuizSection(activeQuiz.id, section.id, 'keep_items');
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                  onDeleteWithItems={async () => {
                                    await deleteQuizSection(activeQuiz.id, section.id, 'delete_items');
                                    await onWorkspaceChanged(activeQuiz.id);
                                  }}
                                />
                              </div>
                            </div>

                            <Input
                              aria-label={`Instructions for ${section.title}`}
                              defaultValue={section.description ?? ''}
                              placeholder="Optional section instructions..."
                              onBlur={async (e) => {
                                const next = e.target.value.trim();
                                if (next !== (section.description ?? '')) {
                                  await updateQuizSection(activeQuiz.id, section.id, {
                                    description: next,
                                  });
                                  await onWorkspaceChanged(activeQuiz.id);
                                }
                              }}
                              className="h-7 text-xs bg-[var(--bg-surface)]"
                            />

                            {section.items.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-[var(--border-color)] px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                                Empty section — use Move on any question or + Group above.
                              </p>
                            ) : (
                              <div className="space-y-2.5">
                                {section.items.map((child, cIdx) => {
                                  if (child.type === 'group') {
                                    return renderDrawerGroup(
                                      child,
                                      section.id,
                                      cIdx,
                                      section.items.length,
                                    );
                                  }
                                  const q = quizQuestionsById.get(child.questionId);
                                  return q
                                    ? renderDrawerQuestionRow(q, {
                                        sectionId: section.id,
                                        groupId: null,
                                        containerIndex: cIdx,
                                        containerTotal: section.items.length,
                                      })
                                    : null;
                                })}
                              </div>
                            )}
                          </div>
                        );
                      };

                      return activeStructure.items.map((item, rootIdx) => {
                        if (item.type === 'section') {
                          return renderDrawerSection(item, rootIdx, activeStructure.items.length);
                        }
                        if (item.type === 'group') {
                          return renderDrawerGroup(item, null, rootIdx, activeStructure.items.length);
                        }
                        const q = quizQuestionsById.get(item.questionId);
                        return q
                          ? renderDrawerQuestionRow(q, {
                              sectionId: null,
                              groupId: null,
                              containerIndex: rootIdx,
                              containerTotal: activeStructure.items.length,
                            })
                          : null;
                      });
                    })()}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {quizQuestions.map((q, idx) => {
                      const bloom = BLOOM_META[q.bloomLevel];
                      const pts = activeQuiz.customPoints[q.id] ?? 1;
                      const isSwapOpen = swapTargetId === q.id;

                      return (
                        <div
                          key={q.id}
                          className={cn(
                            'rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3.5 space-y-2.5',
                            !isSwapOpen && 'cv-auto-card',
                          )}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-[var(--text-secondary)]">
                                  #{idx + 1}
                                </span>
                                <span className="text-[11px] font-medium text-[var(--text-primary)]">
                                  {q.disciplineCode}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[10px] text-[var(--text-secondary)]/50"
                                >
                                  |
                                </span>
                                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                  {q.displayId}
                                </span>
                                {bloom && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[10px] text-[var(--text-secondary)]/50"
                                    >
                                      |
                                    </span>
                                    <span
                                      title={bloom.label}
                                      className="text-[11px] font-medium text-[var(--text-primary)]"
                                    >
                                      {bloom.short}
                                    </span>
                                  </>
                                )}
                                <span
                                  aria-hidden="true"
                                  className="text-[10px] text-[var(--text-secondary)]/50"
                                >
                                  |
                                </span>
                                <span className="text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                                  Diff {q.difficulty}
                                </span>
                              </div>
                              <p className="text-xs font-medium text-[var(--text-primary)] line-clamp-2">
                                <FormattedText text={q.questionText} />
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1 shrink-0">
                              <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] mr-1">
                                Pts
                                <input
                                  type="number"
                                  min={0.5}
                                  step={0.5}
                                  value={draftPoints[q.id] ?? String(pts)}
                                  aria-label={`Points for ${q.displayId}`}
                                  onChange={(e) => {
                                    schedulePointCommit(activeQuiz.id, q.id, e.target.value, false);
                                  }}
                                  onBlur={(e) => {
                                    if (draftPoints[q.id] !== undefined) {
                                      schedulePointCommit(activeQuiz.id, q.id, e.target.value, true);
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      schedulePointCommit(
                                        activeQuiz.id,
                                        q.id,
                                        e.currentTarget.value,
                                        true,
                                      );
                                    }
                                  }}
                                  className="h-7 w-14 rounded border border-[var(--border-color)] px-1.5 text-xs text-[var(--text-primary)]"
                                />
                              </label>
                              <QuizMoveTargetMenu
                                kind="question"
                                sections={[]}
                                groups={[]}
                                currentSectionId={null}
                                currentGroupId={null}
                                ariaLabel={`Move ${q.displayId}`}
                                isAtQuizTop={idx === 0}
                                isAtQuizBottom={idx === quizQuestions.length - 1}
                                onMoveToTop={async () => {
                                  await reorderQuizQuestion(activeQuiz.id, idx, 0);
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                                onMoveToBottom={async () => {
                                  await reorderQuizQuestion(
                                    activeQuiz.id,
                                    idx,
                                    quizQuestions.length - 1,
                                  );
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                                onMoveToTarget={async (target) => {
                                  await moveQuizQuestion(activeQuiz.id, q.id, target);
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                              />
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={idx === 0}
                                aria-label={`Move ${q.displayId} up`}
                                onClick={async () => {
                                  await reorderQuizQuestion(activeQuiz.id, idx, idx - 1);
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={idx === quizQuestions.length - 1}
                                aria-label={`Move ${q.displayId} down`}
                                onClick={async () => {
                                  await reorderQuizQuestion(activeQuiz.id, idx, idx + 1);
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              {q.similarIds.length > 0 && (
                                <Button
                                  variant={isSwapOpen ? 'primary' : 'outline'}
                                  size="sm"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => openSwapPicker(q)}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Swap Variant
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Remove ${q.displayId}`}
                                onClick={async () => {
                                  await removeQuestionFromQuiz(activeQuiz.id, q.id);
                                  await onWorkspaceChanged(activeQuiz.id);
                                }}
                                className="text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          {isSwapOpen && (
                            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2">
                              <div className="flex items-center justify-between text-xs font-semibold text-indigo-950">
                                <span>Choose a similar variant to swap in-place:</span>
                                <button
                                  type="button"
                                  onClick={() => setSwapTargetId(null)}
                                  className="text-[11px] text-indigo-700 hover:underline cursor-pointer"
                                >
                                  Close
                                </button>
                              </div>
                              {swapLoading ? (
                                <Skeleton className="h-12 w-full" />
                              ) : swapCandidates.length === 0 ? (
                                <p className="text-xs text-[var(--text-secondary)]">
                                  No sibling variants found.
                                </p>
                              ) : (
                                <div className="space-y-1.5">
                                  {swapCandidates.map((cand) => {
                                    const alreadyInQuiz = activeQuestionIdSet.has(cand.id);
                                    return (
                                      <div
                                        key={cand.id}
                                        className="flex items-center justify-between gap-2 rounded border border-indigo-200 bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
                                      >
                                        <div className="min-w-0">
                                          <span className="font-mono font-semibold text-[var(--text-primary)] mr-1.5">
                                            {cand.displayId}
                                          </span>
                                          <span className="text-[var(--text-primary)] line-clamp-1">
                                            <FormattedText text={cand.questionText} />
                                          </span>
                                        </div>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          disabled={alreadyInQuiz}
                                          onClick={() => handleSwap(q.id, cand.id)}
                                          className="h-6 px-2 text-[11px] shrink-0"
                                        >
                                          {alreadyInQuiz ? 'Already in quiz' : 'Use Variant'}
                                        </Button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'blueprint' && (
              <BlueprintBalanceMeter
                questions={quizQuestions}
                manifest={manifest}
                structure={activeQuiz.structure}
              />
            )}

            {activeTab === 'export' && (
              <div className="space-y-4">
                <p className="text-xs text-[var(--text-secondary)]">
                  Export <strong>{activeQuiz.name}</strong> ({formatQuizQuestionCount(activeQuiz, manifest)})
                  under <strong>CC0 1.0 Public Domain</strong> into LMS packages, Word
                  documents, or printable formats:
                </p>
                <QuizExportButtons
                  title={activeQuiz.name}
                  description={activeQuiz.description}
                  questions={quizQuestions}
                  manifest={manifest}
                  customPoints={activeQuiz.customPoints}
                  structure={activeQuiz.structure}
                  onNotice={onNotice}
                />
              </div>
            )}

            {activeTab === 'share' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
                    <Share2 className="h-4 w-4 text-indigo-600" />
                    Share &ldquo;{activeQuiz.name}&rdquo; as a Pre-Built Quiz
                  </div>
                  <p className="text-xs text-indigo-900/80">
                    Colleagues can open your Pre-Built link to export directly or{' '}
                    <strong>Clone &amp; Remix</strong> it, while students can use the{' '}
                    <strong>Student Self-Practice</strong> link with answers hidden until
                    submission.
                  </p>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={shareAuthor}
                      onChange={(e) => setShareAuthor(e.target.value)}
                      placeholder="Optional Author Name"
                      className="h-8 text-xs bg-[var(--bg-surface)]"
                    />
                    <Input
                      value={shareInstitution}
                      onChange={(e) => setShareInstitution(e.target.value)}
                      placeholder="Optional Institution (e.g., Augusta University)"
                      className="h-8 text-xs bg-[var(--bg-surface)]"
                    />
                  </div>
                  <Input
                    value={shareTags}
                    onChange={(e) => setShareTags(e.target.value)}
                    placeholder="Optional comma-separated tags (e.g., midterm, hematology, fall-2026)"
                    className="h-8 text-xs bg-[var(--bg-surface)]"
                  />

                  <Separator />

                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!sharePayload}
                      onClick={() => copyShareUrl('educator')}
                    >
                      {copiedMode === 'educator' ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied Educator Link
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Educator Remix Link
                        </>
                      )}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!sharePayload}
                      onClick={() => copyShareUrl('practice')}
                      className="bg-[var(--bg-surface)]"
                    >
                      {copiedMode === 'practice' ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied Practice Link
                        </>
                      ) : (
                        <>
                          <GraduationCap className="h-3.5 w-3.5 text-indigo-600" />
                          Copy Student Practice Link
                        </>
                      )}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={quizQuestions.length === 0}
                      onClick={() => {
                        onClose();
                        onLaunchPractice(
                          activeQuiz.name,
                          quizQuestions,
                          activeQuiz.description,
                          {
                            structure: activeQuiz.structure,
                            customPoints: activeQuiz.customPoints,
                            isEducatorPreview: true,
                          },
                        );
                      }}
                      className="bg-[var(--bg-surface)]"
                    >
                      <Play className="h-3.5 w-3.5 text-emerald-600" />
                      Preview Student Self-Practice
                    </Button>

                    {sharePayload && (
                      <a
                        href={buildPrebuiltCatalogIssueUrl(sharePayload)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-primary)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Submit to Community Catalog
                      </a>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!sharePayload || !githubSession || !canUseGist || publishingGist}
                      onClick={handlePublishPrebuiltGist}
                      className="bg-[var(--bg-surface)] sm:col-span-2"
                    >
                      <Cloud className="h-3.5 w-3.5 text-indigo-600" />
                      {publishingGist
                        ? 'Publishing Public Gist...'
                        : githubSession
                          ? canUseGist
                            ? 'Publish Permanent Public Pre-Built Gist'
                            : 'Authorize Gist Access Above to Publish Public Pre-Built Gist'
                          : 'Connect GitHub Above to Publish Public Pre-Built Gist'}
                    </Button>
                  </div>

                  {publishedPrebuiltGist && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Public Pre-Built Gist Published</span>
                        {sanitizeGitHubUrl(publishedPrebuiltGist.htmlUrl) && (
                          <a
                            href={sanitizeGitHubUrl(publishedPrebuiltGist.htmlUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium underline"
                          >
                            View on GitHub
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="bg-[var(--bg-surface)] h-7 text-xs"
                          onClick={async () => {
                            await navigator.clipboard.writeText(publishedPrebuiltGist.shareUrl);
                            onNotice('Copied short Gist Educator Remix URL.');
                          }}
                        >
                          <Copy className="h-3 w-3" />
                          Copy Short Educator URL (#prebuilt=gist:...)
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="bg-[var(--bg-surface)] h-7 text-xs"
                          onClick={async () => {
                            await navigator.clipboard.writeText(publishedPrebuiltGist.practiceShareUrl);
                            onNotice('Copied short Gist Student Practice URL.');
                          }}
                        >
                          <Copy className="h-3 w-3" />
                          Copy Short Student Practice URL
                        </Button>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-[var(--text-secondary)]">
                    All shared Pre-Built quizzes are dedicated under CC0 1.0 Public Domain.
                    Backup filename suggestion:{' '}
                    <code className="font-mono">{sanitizeFilename(activeQuiz.name)}.json</code>
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

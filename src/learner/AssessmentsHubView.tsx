import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Infinity as InfinityIcon } from 'lucide-react';
import { LocalOnlyGitHubButton } from '@/components/LocalOnlyGitHubButton';
import { Button } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import {
  createInitialAssessmentsSessionState,
  type AssessmentsSessionState,
  type CustomBuildSessionState,
  type PrebuiltsSessionState,
  type QuestionCountChoice,
} from '@/learner/assessmentsSessionState';
import {
  CustomBuildPanel,
  type CustomBuildLaunchPayload,
  type ExitedCustomBuildPrompt,
} from '@/learner/CustomBuildPanel';
import {
  ASCP_MLS_ADAPTIVE_ID,
  isAdaptivePrebuilt,
} from '@/lib/adaptiveCatalog';
import type { QuestionMasteryRecord } from '@/lib/db';
import {
  buildCustomizedAdaptivePrebuilt,
  rebalanceTopicWeights,
} from '@/lib/learnerAssessmentBuilder';
import { cn, formatDisciplineName } from '@/lib/utils';
import type {
  AdaptiveDisciplineWeight,
  AdaptiveMode,
  ManifestData,
  PreBuiltQuizSummary,
} from '@/types/question';

export type AssessmentsSubView = 'prebuilts' | 'custom';

export interface AdaptiveLaunchOptions {
  questionCount: number;
  mode: AdaptiveMode;
  endless?: boolean;
}

export interface AssessmentsHubViewProps {
  manifest: ManifestData | null;
  prebuilts: PreBuiltQuizSummary[];
  mastery: QuestionMasteryRecord[];
  sessionState?: AssessmentsSessionState;
  onSessionStateChange?: React.Dispatch<React.SetStateAction<AssessmentsSessionState>>;
  isLaunching?: boolean;
  isSignedIn?: boolean;
  hideLoginBanner?: boolean;
  hasBottomBanner?: boolean;
  githubAuthBusy?: boolean;
  onOpenSignIn?: () => void;
  onStartAdaptive: (quiz: PreBuiltQuizSummary, options: AdaptiveLaunchOptions) => void;
  onLaunchCustomBuild: (payload: CustomBuildLaunchPayload) => Promise<void> | void;
  exitedCustomBuild?: ExitedCustomBuildPrompt | null;
  onEditExistingCustomBuild?: () => void;
  onStartNewCustomBuild?: () => Promise<void> | void;
}

const QUESTION_COUNT_OPTIONS: ReadonlyArray<QuestionCountChoice> = [25, 50, 75, 100, 'endless'];

const SECTION_ORDER: ReadonlyArray<'Generalist' | 'Scientist' | 'Specialist' | 'Qualification'> = [
  'Generalist',
  'Scientist',
  'Specialist',
  'Qualification',
];

const CERT_CARRYOVER_PAIRS: Record<string, string> = {
  BB: 'SBB',
  SBB: 'BB',
  C: 'SC',
  SC: 'C',
  H: 'SH',
  SH: 'H',
  M: 'SM',
  SM: 'M',
  MB: 'SMB',
  SMB: 'MB',
};

const DISCIPLINE_FULL_NAMES: Record<string, string> = {
  BB: 'Blood Bank',
  CH: 'Chemistry',
  HE: 'Hematology',
  MI: 'Microbiology',
  IM: 'Immunology',
  LO: 'Laboratory Operations',
  BF: 'Body Fluids',
  UA: 'Urinalysis',
  MB: 'Molecular Biology',
  CG: 'Cytogenetics',
  CYM: 'Cytometry',
  QLS: 'Laboratory Safety',
};

function resolveTopicDisplayName(
  weight: AdaptiveDisciplineWeight,
  manifest: ManifestData | null,
): string {
  if (weight.label && weight.label.trim().length > 0) {
    return weight.label;
  }
  const fromManifest = manifest?.disciplines?.[weight.disciplineCode]?.disciplineName;
  if (fromManifest && fromManifest.trim().length > 0) {
    return formatDisciplineName(fromManifest);
  }
  return DISCIPLINE_FULL_NAMES[weight.disciplineCode] ?? formatDisciplineName(weight.disciplineCode);
}

export function AssessmentsHubView({
  manifest,
  prebuilts,
  mastery,
  sessionState,
  onSessionStateChange,
  isLaunching = false,
  isSignedIn = false,
  hideLoginBanner = false,
  hasBottomBanner,
  githubAuthBusy = false,
  onOpenSignIn,
  onStartAdaptive,
  onLaunchCustomBuild,
  exitedCustomBuild,
  onEditExistingCustomBuild,
  onStartNewCustomBuild,
}: AssessmentsHubViewProps): React.ReactElement {
  const [internalSession, setInternalSession] = useState<AssessmentsSessionState>(
    createInitialAssessmentsSessionState,
  );
  const session = sessionState ?? internalSession;
  const setSession = onSessionStateChange ?? setInternalSession;

  const { subView } = session;
  const {
    selectedCertId,
    activeCertSection,
    lastSelectedBySection,
    excludedByCert,
    selectedQuestionCount,
    selectedDeliveryMode,
  } = session.prebuilts;

  const updatePrebuilts = useCallback(
    (updater: (prev: PrebuiltsSessionState) => PrebuiltsSessionState) => {
      setSession((prev) => ({ ...prev, prebuilts: updater(prev.prebuilts) }));
    },
    [setSession],
  );

  const setCustomBuildState = useCallback<React.Dispatch<React.SetStateAction<CustomBuildSessionState>>>(
    (action) => {
      setSession((prev) => ({
        ...prev,
        customBuild: typeof action === 'function' ? action(prev.customBuild) : action,
      }));
    },
    [setSession],
  );

  const setSubView = useCallback(
    (next: AssessmentsSubView) => {
      setSession((prev) => (prev.subView === next ? prev : { ...prev, subView: next }));
    },
    [setSession],
  );

  const adaptiveCerts = useMemo(
    () => prebuilts.filter((p) => isAdaptivePrebuilt(p) && p.adaptiveConfig),
    [prebuilts],
  );

  const groupedCerts = useMemo(() => {
    const map = new Map<string, PreBuiltQuizSummary[]>();
    for (const section of SECTION_ORDER) {
      map.set(section, []);
    }
    for (const cert of adaptiveCerts) {
      const sec = cert.section ?? 'Scientist';
      const bucket = map.get(sec);
      if (bucket) {
        bucket.push(cert);
      } else {
        map.set(sec, [cert]);
      }
    }
    return SECTION_ORDER.map((section) => ({
      section,
      items: map.get(section) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [adaptiveCerts]);

  const defaultCertId = useMemo(() => {
    if (adaptiveCerts.some((c) => c.id === ASCP_MLS_ADAPTIVE_ID)) {
      return ASCP_MLS_ADAPTIVE_ID;
    }
    return adaptiveCerts[0]?.id ?? '';
  }, [adaptiveCerts]);

  useEffect(() => {
    if (
      defaultCertId &&
      (!selectedCertId || !adaptiveCerts.some((c) => c.id === selectedCertId))
    ) {
      const defaultCert = adaptiveCerts.find((c) => c.id === defaultCertId);
      const sec = defaultCert?.section ?? groupedCerts[0]?.section ?? 'Generalist';
      const defaultCount: QuestionCountChoice =
        defaultCert?.adaptiveConfig?.guidelineCode === 'QLS' ? 50 : 100;
      updatePrebuilts((prev) => ({
        ...prev,
        selectedCertId: defaultCertId,
        activeCertSection: sec,
        lastSelectedBySection: prev.lastSelectedBySection[sec]
          ? prev.lastSelectedBySection
          : { ...prev.lastSelectedBySection, [sec]: defaultCertId },
        selectedQuestionCount: prev.selectedCertId ? prev.selectedQuestionCount : defaultCount,
      }));
    }
  }, [adaptiveCerts, defaultCertId, groupedCerts, selectedCertId, updatePrebuilts]);

  useEffect(() => {
    if (
      groupedCerts.length > 0 &&
      !groupedCerts.some((g) => g.section === activeCertSection)
    ) {
      updatePrebuilts((prev) => ({ ...prev, activeCertSection: groupedCerts[0].section }));
    }
  }, [groupedCerts, activeCertSection, updatePrebuilts]);

  const activeSectionGroup = useMemo(
    () =>
      groupedCerts.find((g) => g.section === activeCertSection) ??
      groupedCerts[0] ??
      null,
    [groupedCerts, activeCertSection],
  );

  const selectedCert = useMemo(
    () => adaptiveCerts.find((c) => c.id === selectedCertId) ?? adaptiveCerts[0] ?? null,
    [adaptiveCerts, selectedCertId],
  );

  const handleSelectCert = (cert: PreBuiltQuizSummary) => {
    const isSwitching = cert.id !== selectedCertId;
    const sec = cert.section ?? activeSectionGroup?.section;
    const nextCount: QuestionCountChoice | null = isSwitching
      ? cert.adaptiveConfig?.guidelineCode === 'QLS'
        ? 50
        : 100
      : null;
    updatePrebuilts((prev) => ({
      ...prev,
      selectedCertId: cert.id,
      lastSelectedBySection: sec
        ? { ...prev.lastSelectedBySection, [sec]: cert.id }
        : prev.lastSelectedBySection,
      selectedQuestionCount: nextCount ?? prev.selectedQuestionCount,
    }));
  };

  const handleSelectCertSection = (section: string) => {
    const group = groupedCerts.find((g) => g.section === section);
    if (!group || group.items.length === 0 || group.items.some((c) => c.id === selectedCertId)) {
      updatePrebuilts((prev) => ({ ...prev, activeCertSection: section }));
      return;
    }

    const currentCode = selectedCert?.adaptiveConfig?.guidelineCode;
    const carryCode = currentCode ? CERT_CARRYOVER_PAIRS[currentCode] : undefined;
    const carryMatch = carryCode
      ? group.items.find((c) => c.adaptiveConfig?.guidelineCode === carryCode)
      : undefined;
    const rememberedId = lastSelectedBySection[section];
    const rememberedMatch = rememberedId
      ? group.items.find((c) => c.id === rememberedId)
      : undefined;
    const nextCert = carryMatch ?? rememberedMatch ?? group.items[0];
    const nextCount: QuestionCountChoice =
      nextCert.adaptiveConfig?.guidelineCode === 'QLS' ? 50 : 100;

    updatePrebuilts((prev) => ({
      ...prev,
      activeCertSection: section,
      selectedCertId: nextCert.id,
      lastSelectedBySection: { ...prev.lastSelectedBySection, [section]: nextCert.id },
      selectedQuestionCount: nextCert.id !== prev.selectedCertId ? nextCount : prev.selectedQuestionCount,
    }));
  };

  const allWeightCodes = useMemo(
    () => selectedCert?.adaptiveConfig?.disciplineWeights.map((w) => w.disciplineCode) ?? [],
    [selectedCert],
  );

  const excludedForCert = useMemo(
    () => new Set(selectedCert ? (excludedByCert[selectedCert.id] ?? []) : []),
    [excludedByCert, selectedCert],
  );

  const selectedTopicSet = useMemo(
    () => new Set(allWeightCodes.filter((code) => !excludedForCert.has(code))),
    [allWeightCodes, excludedForCert],
  );

  const rebalancedWeightsMap = useMemo(() => {
    const weights = selectedCert?.adaptiveConfig?.disciplineWeights ?? [];
    const rebalanced = rebalanceTopicWeights(weights, selectedTopicSet);
    return new Map(rebalanced.map((w) => [w.disciplineCode, w.targetPct]));
  }, [selectedCert, selectedTopicSet]);

  const totalActiveWeight = useMemo(() => {
    let sum = 0;
    for (const code of selectedTopicSet) {
      sum += rebalancedWeightsMap.get(code) ?? 0;
    }
    return sum;
  }, [selectedTopicSet, rebalancedWeightsMap]);

  const activeBankTotal = useMemo(() => {
    if (!selectedCert) return 0;
    let sum = 0;
    for (const code of selectedTopicSet) {
      sum += selectedCert.disciplineCounts[code] ?? 0;
    }
    return sum;
  }, [selectedCert, selectedTopicSet]);

  const handleToggleTopic = (code: string) => {
    if (!selectedCert) return;
    const certId = selectedCert.id;
    updatePrebuilts((prev) => {
      const currentExcluded = new Set(prev.excludedByCert[certId] ?? []);
      if (currentExcluded.has(code)) {
        currentExcluded.delete(code);
      } else {
        const remaining = allWeightCodes.filter(
          (c) => c !== code && !currentExcluded.has(c),
        ).length;
        // Prevent deselecting the last remaining active topic
        if (remaining === 0) return prev;
        currentExcluded.add(code);
      }
      return {
        ...prev,
        excludedByCert: {
          ...prev.excludedByCert,
          [certId]: Array.from(currentExcluded),
        },
      };
    });
  };

  const showPrebuilts = subView === 'prebuilts' && Boolean(selectedCert && selectedCert.adaptiveConfig);

  const subViewSlider = useSlidingIndicator(subView);
  const categorySlider = useSlidingIndicator(
    showPrebuilts ? (activeSectionGroup?.section ?? null) : null,
    [groupedCerts.length],
  );
  const questionCountSlider = useSlidingIndicator(
    showPrebuilts ? selectedQuestionCount : null,
  );
  const deliveryModeSlider = useSlidingIndicator(
    showPrebuilts ? selectedDeliveryMode : null,
  );

  const isEndless = selectedQuestionCount === 'endless';
  const estimatedExamMinutes = isEndless ? 0 : Math.round(selectedQuestionCount * 1.5);

  const handleBeginPrebuilt = () => {
    if (!selectedCert) return;
    const customized = buildCustomizedAdaptivePrebuilt(selectedCert, selectedTopicSet);
    onStartAdaptive(customized, {
      questionCount: isEndless ? 100 : selectedQuestionCount,
      mode: selectedDeliveryMode,
      endless: isEndless,
    });
  };

  const effectiveHasBottomBanner = hasBottomBanner ?? (!isSignedIn && !hideLoginBanner);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center">
      {/* Pinned top segmented pill switcher: Pre-Builts | Custom Build */}
      <div className="sticky top-[61px] z-20 flex w-full justify-center py-2.5">
        <div
          ref={subViewSlider.containerRef}
          role="tablist"
          aria-label="Assessment Builder Mode"
          data-tour-id="learner-assessments-toggle"
          className="relative inline-flex items-center gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface-blur)] p-1 shadow-xs backdrop-blur-md"
        >
          <SlidingPillIndicator
            style={subViewSlider.indicatorStyle}
            animated={subViewSlider.isAnimated}
            className="rounded-xl bg-[var(--cream-icon-surface)] shadow-xs"
          />
          <button
            ref={subViewSlider.setItemRef('prebuilts')}
            type="button"
            role="tab"
            aria-selected={subView === 'prebuilts'}
            onClick={() => setSubView('prebuilts')}
            className={cn(
              'relative z-10 rounded-xl px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              subView === 'prebuilts'
                ? cn(
                    'text-[var(--cream-text)]',
                    !subViewSlider.hasIndicator && 'bg-[var(--cream-icon-surface)] shadow-xs',
                  )
                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
            )}
          >
            Pre-Builts
          </button>
          <button
            ref={subViewSlider.setItemRef('custom')}
            type="button"
            role="tab"
            aria-selected={subView === 'custom'}
            onClick={() => setSubView('custom')}
            className={cn(
              'relative z-10 rounded-xl px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              subView === 'custom'
                ? cn(
                    'text-[var(--cream-text)]',
                    !subViewSlider.hasIndicator && 'bg-[var(--cream-icon-surface)] shadow-xs',
                  )
                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
            )}
          >
            Custom Build
          </button>
        </div>
      </div>

      {/* Viewport-fitted centered config card */}
      <div
        data-tour-id="learner-assessments-config"
        className={cn(
          'relative mt-1 flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-sm',
          effectiveHasBottomBanner
            ? 'h-[calc(100dvh-16.5rem)] min-h-[480px]'
            : 'h-[calc(100dvh-13.5rem)] min-h-[520px]',
        )}
      >
        <div
          className={cn(
            'flex h-full w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            subView === 'custom' ? '-translate-x-1/2' : 'translate-x-0',
          )}
        >
          <div
            data-testid="prebuilts-panel"
            aria-hidden={subView !== 'prebuilts'}
            inert={subView !== 'prebuilts'}
            className={cn(
              'h-full w-1/2 shrink-0 px-6 py-4 sm:px-8',
              subView !== 'prebuilts' && 'pointer-events-none',
            )}
          >
            {selectedCert && selectedCert.adaptiveConfig ? (
            <div className="flex h-full flex-col justify-between gap-2.5">
              {/* Top section: Selected cert heading + category tabs + cert pills */}
              <div className="shrink-0 space-y-3">
                <div className="space-y-2.5 text-center">
                  <h2
                    title={selectedCert.title}
                    className="truncate text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl"
                  >
                    {selectedCert.title}
                  </h2>
                  <hr className="border-[var(--border-color)]" />
                </div>

                <div className="space-y-2.5">
                  <div className="flex justify-center">
                    <div
                      ref={categorySlider.containerRef}
                      role="tablist"
                      aria-label="Certification Category"
                      className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
                    >
                      <SlidingPillIndicator
                        style={categorySlider.indicatorStyle}
                        animated={categorySlider.isAnimated}
                        className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                      />
                      {groupedCerts.map(({ section }) => {
                        const isActive = activeSectionGroup?.section === section;
                        return (
                          <button
                            key={section}
                            ref={categorySlider.setItemRef(section)}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => handleSelectCertSection(section)}
                            className={cn(
                              'relative z-10 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                              isActive
                                ? cn(
                                    'text-[var(--cream-text)]',
                                    !categorySlider.hasIndicator &&
                                      'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                                  )
                                : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            {section}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeSectionGroup && (
                    <div
                      role="tabpanel"
                      aria-label={`${activeSectionGroup.section} Certifications`}
                      className="flex flex-wrap items-center justify-center gap-2"
                    >
                      {activeSectionGroup.items.map((cert) => {
                        const code = cert.adaptiveConfig?.guidelineCode ?? cert.id;
                        const active = cert.id === selectedCert.id;
                        return (
                          <button
                            key={cert.id}
                            type="button"
                            title={cert.title}
                            aria-pressed={active}
                            onClick={() => handleSelectCert(cert)}
                            className={cn(
                              'min-w-[4.5rem] rounded-xl border px-3 py-1.5 text-sm transition-colors cursor-pointer',
                              active
                                ? 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)] font-semibold text-[var(--cream-text)] shadow-xs'
                                : 'border-[var(--border-color)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                            )}
                          >
                            {code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Middle section: Compact Topics table */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <table className="w-full table-fixed border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        <th scope="col" className="w-16 pb-1.5 pr-2 text-left font-semibold">
                          Include
                        </th>
                        <th scope="col" className="pb-1.5 px-2 text-left font-semibold">
                          Topic
                        </th>
                        <th scope="col" className="w-20 pb-1.5 px-2 text-right font-semibold">
                          Weight
                        </th>
                        <th scope="col" className="w-24 pb-1.5 pl-2 text-right font-semibold">
                          Bank Size
                        </th>
                      </tr>
                    </thead>
                    <tbody key={selectedCert.id} className="divide-y divide-[var(--border-color)]/60">
                      {selectedCert.adaptiveConfig.disciplineWeights.map((w) => {
                        const isSelected = selectedTopicSet.has(w.disciplineCode);
                        const pct = isSelected
                          ? (rebalancedWeightsMap.get(w.disciplineCode) ?? w.targetPct)
                          : 0;
                        const bankSize = selectedCert.disciplineCounts[w.disciplineCode] ?? 0;
                        const label = resolveTopicDisplayName(w, manifest);
                        const isLastSelected = isSelected && selectedTopicSet.size <= 1;

                        return (
                          <tr
                            key={w.disciplineCode}
                            onClick={() => {
                              if (!isLastSelected) {
                                handleToggleTopic(w.disciplineCode);
                              }
                            }}
                            className={cn(
                              'select-none transition-[opacity,background-color]',
                              isLastSelected
                                ? 'cursor-not-allowed'
                                : 'cursor-pointer hover:bg-[var(--cream-surface-soft)]',
                              !isSelected && 'opacity-55',
                            )}
                          >
                            <td className="py-1 pr-2 text-left">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isSelected}
                                aria-label={`Include ${label}`}
                                disabled={isLastSelected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleTopic(w.disciplineCode);
                                }}
                                className={cn(
                                  'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                                  isSelected
                                    ? 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)]'
                                    : 'border-[var(--border-color)] bg-[var(--bg-primary)]',
                                  isLastSelected ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                                )}
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-xs transition-transform',
                                    isSelected
                                      ? 'translate-x-[1.125rem] bg-[var(--cream-text)]'
                                      : 'translate-x-0.5 bg-[var(--text-secondary)]/60',
                                  )}
                                />
                              </button>
                            </td>
                            <td
                              title={label}
                              className="truncate py-1 px-2 font-medium text-[var(--text-primary)]"
                            >
                              {label}
                            </td>
                            <td className="py-1 px-2 text-right font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                              {isSelected ? `${pct} %` : '0 %'}
                            </td>
                            <td className="py-1 pl-2 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                              {bankSize.toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)]">
                        <td className="py-2 pr-2 text-left text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                          Total
                        </td>
                        <td className="py-2 px-2 text-left text-[var(--text-secondary)] font-medium">
                          {selectedTopicSet.size} of {allWeightCodes.length} topics
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {totalActiveWeight} %
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums">
                          {activeBankTotal.toLocaleString()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Inline Question Count & Delivery Mode row + Pinned bottom Begin footer */}
              <div className="shrink-0 space-y-2.5">
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[var(--border-color)] pt-2.5 sm:justify-between">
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
                            aria-label={endlessOption ? 'Endless' : undefined}
                            title={endlessOption ? 'Endless questions' : undefined}
                            onClick={() =>
                              updatePrebuilts((prev) => ({
                                ...prev,
                                selectedQuestionCount: count,
                              }))
                            }
                            className={cn(
                              'relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer sm:text-sm',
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
                        const active = selectedDeliveryMode === id;
                        return (
                          <button
                            key={id}
                            ref={deliveryModeSlider.setItemRef(id)}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() =>
                              updatePrebuilts((prev) => ({
                                ...prev,
                                selectedDeliveryMode: id,
                              }))
                            }
                            className={cn(
                              'relative z-10 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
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

                <p className="text-center text-xs text-[var(--text-secondary)]">
                  {isEndless ? (
                    selectedDeliveryMode === 'exam' ? (
                      <>
                        <strong className="font-semibold text-[var(--text-primary)]">Endless</strong>{' '}
                        questions formally delivered in untimed{' '}
                        <strong className="font-semibold text-[var(--text-primary)]">
                          Exam Sim
                        </strong>{' '}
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
                  ) : selectedDeliveryMode === 'exam' ? (
                    <>
                      <strong className="font-semibold text-[var(--text-primary)]">
                        {selectedQuestionCount}
                      </strong>{' '}
                      questions formally delivered in timed{' '}
                      <strong className="font-semibold text-[var(--text-primary)]">
                        Exam Sim ({estimatedExamMinutes} min)
                      </strong>{' '}
                      with no hints or immediate feedback.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-[var(--text-primary)]">
                        {selectedQuestionCount}
                      </strong>{' '}
                      questions informally delivered in untimed{' '}
                      <strong className="font-semibold text-[var(--text-primary)]">Review</strong>{' '}
                      mode with hints and immediate rationales.
                    </>
                  )}
                </p>

                <hr className="border-[var(--border-color)]" />

                <div className="flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isLaunching}
                    onClick={handleBeginPrebuilt}
                    className="min-w-32 rounded-xl border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-sm hover:bg-[var(--cream-surface-soft)]"
                  >
                    Begin
                  </Button>
                </div>
              </div>
            </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-[var(--text-secondary)]">
                No certification exams are available yet.
              </div>
            )}
          </div>
          <div
            data-testid="custom-build-panel"
            aria-hidden={subView !== 'custom'}
            inert={subView !== 'custom'}
            className={cn(
              'h-full w-1/2 shrink-0 px-6 py-4 sm:px-8',
              subView !== 'custom' && 'pointer-events-none',
            )}
          >
            <CustomBuildPanel
              manifest={manifest}
              mastery={mastery}
              sessionState={session.customBuild}
              onSessionStateChange={setCustomBuildState}
              isLaunching={isLaunching}
              onLaunchCustomBuild={onLaunchCustomBuild}
              exitedCustomBuild={exitedCustomBuild}
              onEditExistingCustomBuild={onEditExistingCustomBuild}
              onStartNewCustomBuild={onStartNewCustomBuild}
            />
          </div>
        </div>
      </div>

      {!isSignedIn && !hideLoginBanner && (
        <div className="mt-3 inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 shadow-xs dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <span>Not signed in — sign in to sync progress and track trends in Stats.</span>
          <LocalOnlyGitHubButton
            onClick={onOpenSignIn}
            githubAuthBusy={githubAuthBusy}
          />
        </div>
      )}
    </div>
  );
}

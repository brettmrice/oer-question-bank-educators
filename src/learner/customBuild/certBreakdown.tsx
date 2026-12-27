import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { QuestionRecord } from '@/types/question';

export type CertSection = 'Scientist' | 'Specialist' | 'Qualification';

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

export type CertPillRow = {
  section: CertSection;
  items: Array<{ code: string; count: number }>;
};

export function computeEffectiveExcludedSet(
  visibleCodes: string[],
  excludedCerts: string[],
): Set<string> {
  const raw = new Set(excludedCerts);
  if (visibleCodes.length > 0 && visibleCodes.every((code) => raw.has(code))) {
    return new Set<string>();
  }
  return raw;
}

export function toggleCertInList(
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

export function toggleRowInList(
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

export function CertPillRows({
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

export function getQuestionCertBucket(
  q: QuestionRecord,
): { section: CertSection; code: string } | null {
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

export function buildCertBreakdownBySection(
  questions: QuestionRecord[],
  options?: { includeZeroCerts?: boolean },
): CertPillRow[] {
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

export function useAnimatedCountMap(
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

export function buildCertBreakdown(
  questions: QuestionRecord[],
): Array<{ code: string; count: number }> {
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

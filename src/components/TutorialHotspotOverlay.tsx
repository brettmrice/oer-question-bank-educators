import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import {
  getTutorialHotspotsForMode,
  type TutorialHotspotDefinition,
  type TutorialHotspotPlacement,
} from '@/config/tutorialHotspots';
import { cn } from '@/lib/utils';

export interface TutorialHotspotOverlayProps {
  enabled: boolean;
  appMode: 'educator' | 'learner';
}

interface MatchedHotspot {
  def: TutorialHotspotDefinition;
  el: HTMLElement;
}

const POPOVER_WIDTH = 288;
const POPOVER_EST_HEIGHT = 150;

const PLACEMENT_CLASSES: Record<TutorialHotspotPlacement, string> = {
  'top-right': '-top-2.5 -right-2.5',
  'top-left': '-top-2.5 -left-2.5',
  'inset-top-right': 'top-1.5 right-1.5',
  'inset-top-left': 'top-1.5 left-1.5',
  'inset-left': 'top-1/2 -translate-y-1/2 left-1.5',
  'inset-right': 'top-1/2 -translate-y-1/2 right-1.5',
  'bottom-center': 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2',
  right: 'top-1/2 -translate-y-1/2 -right-7',
  left: 'top-1/2 -translate-y-1/2 -left-7',
};

function computePopoverStyle(buttonEl: HTMLElement | null): React.CSSProperties {
  if (!buttonEl || typeof window === 'undefined') {
    return { top: 12, left: 12, width: POPOVER_WIDTH };
  }
  const rect = buttonEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(POPOVER_WIDTH, vw - 24);
  const gap = 8;
  const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), vw - width - 12);

  if (rect.bottom + gap + POPOVER_EST_HEIGHT > vh - 12 && rect.top - gap >= 12) {
    const bottom = Math.max(12, vh - rect.top + gap);
    return { bottom, left, width };
  }

  const top = Math.min(Math.max(12, rect.bottom + gap), vh - POPOVER_EST_HEIGHT - 12);
  return { top, left, width };
}

function findMatchedHotspots(appMode: 'educator' | 'learner'): MatchedHotspot[] {
  if (typeof document === 'undefined' || typeof window === 'undefined') return [];
  const defs = getTutorialHotspotsForMode(appMode);
  const results: MatchedHotspot[] = [];

  for (const def of defs) {
    let matched: HTMLElement | null = null;
    try {
      const candidates = document.querySelectorAll(def.selector);
      for (const candidate of candidates) {
        if (!(candidate instanceof HTMLElement)) continue;
        if (!candidate.isConnected) continue;
        if (candidate.closest('[inert]')) continue;
        if (window.getComputedStyle(candidate).display === 'none') continue;
        matched = candidate;
        break;
      }
    } catch {
      continue;
    }
    if (matched) {
      results.push({ def, el: matched });
    }
  }

  return results;
}

function areMatchesEqual(a: MatchedHotspot[], b: MatchedHotspot[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].def.id !== b[i].def.id || a[i].el !== b[i].el) {
      return false;
    }
  }
  return true;
}

export function TutorialHotspotOverlay({
  enabled,
  appMode,
}: TutorialHotspotOverlayProps): React.ReactElement | null {
  const [matches, setMatches] = useState<MatchedHotspot[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [targetHoveredId, setTargetHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);

  const matchesRef = useRef<MatchedHotspot[]>([]);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const patchedPositionRef = useRef<Map<HTMLElement, string>>(new Map());
  const rafRef = useRef<number | null>(null);

  const syncAnchorPositions = useCallback((nextMatches: MatchedHotspot[]) => {
    const activeEls = new Set(nextMatches.map((m) => m.el));

    // Restore inline position on elements no longer tracked
    for (const [el, prevPosition] of patchedPositionRef.current.entries()) {
      if (!activeEls.has(el)) {
        el.style.position = prevPosition;
        patchedPositionRef.current.delete(el);
      }
    }

    // Ensure every active anchor is a positioning context for its absolute badge
    for (const { el } of nextMatches) {
      if (patchedPositionRef.current.has(el)) continue;
      if (window.getComputedStyle(el).position === 'static') {
        patchedPositionRef.current.set(el, el.style.position);
        el.style.position = 'relative';
      }
    }
  }, []);

  const refreshMatches = useCallback(() => {
    const next = findMatchedHotspots(appMode);
    syncAnchorPositions(next);
    matchesRef.current = next;
    setMatches((prev) => (areMatchesEqual(prev, next) ? prev : next));
  }, [appMode, syncAnchorPositions]);

  useEffect(() => {
    if (!enabled) {
      for (const [el, prevPosition] of patchedPositionRef.current.entries()) {
        el.style.position = prevPosition;
      }
      patchedPositionRef.current.clear();
      matchesRef.current = [];
      setMatches([]);
      setHoveredId(null);
      setTargetHoveredId(null);
      setPinnedId(null);
      setPopoverStyle(null);
      return;
    }

    refreshMatches();

    const scheduleRefresh = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        refreshMatches();
      });
    };

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver((mutations) => {
            const hasExternal = mutations.some((m) => {
              const target = m.target;
              if (!(target instanceof Element)) return true;
              if (target.closest('[data-tutorial-hotspot], [data-tutorial-popover]')) return false;
              if (m.type === 'childList') {
                const nodes = [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)];
                if (
                  nodes.length > 0 &&
                  nodes.every(
                    (n) =>
                      n instanceof Element &&
                      (n.hasAttribute('data-tutorial-hotspot') ||
                        n.hasAttribute('data-tutorial-popover')),
                  )
                ) {
                  return false;
                }
              }
              return true;
            });
            if (!hasExternal) return;
            scheduleRefresh();
          })
        : null;

    observer?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-tour-id', 'inert', 'hidden'],
    });

    const patchedMap = patchedPositionRef.current;
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      observer?.disconnect();
      for (const [el, prevPosition] of patchedMap.entries()) {
        el.style.position = prevPosition;
      }
      patchedMap.clear();
    };
  }, [enabled, appMode, refreshMatches]);

  // Dismiss any open tooltip popover on scroll so it never detaches from its scrolled card
  useEffect(() => {
    if (!enabled) return;
    const handleScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) return;
      setHoveredId((prev) => (prev === null ? prev : null));
      setPinnedId((prev) => (prev === null ? prev : null));
    };
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, [enabled]);

  // Subtle pop on the ? icon while hovering over its associated target element
  useEffect(() => {
    if (!enabled) return;

    const findInnermostHotspotId = (target: Node): string | null => {
      let bestId: string | null = null;
      let bestEl: Element | null = null;
      let bestArea = Infinity;

      for (const { def, el } of matchesRef.current) {
        if (!el.contains(target)) continue;
        if (!bestEl || bestEl.contains(el)) {
          bestEl = el;
          bestId = def.id;
          const r = el.getBoundingClientRect();
          bestArea = r.width * r.height;
        } else if (!el.contains(bestEl)) {
          const r = el.getBoundingClientRect();
          const area = r.width * r.height;
          if (area < bestArea) {
            bestEl = el;
            bestId = def.id;
            bestArea = area;
          }
        }
      }

      return bestId;
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) {
        setTargetHoveredId((prev) => (prev === null ? prev : null));
        return;
      }
      if (popoverRef.current?.contains(target)) return;
      const matchedId = findInnermostHotspotId(target);
      setTargetHoveredId((prev) => (prev === matchedId ? prev : matchedId));
    };

    const handleMouseLeave = () => {
      setTargetHoveredId((prev) => (prev === null ? prev : null));
    };

    document.addEventListener('mouseover', handleMouseOver);
    document.documentElement.addEventListener('mouseleave', handleMouseLeave);
    return () => {
      document.removeEventListener('mouseover', handleMouseOver);
      document.documentElement.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [enabled]);

  // Dismiss pinned popover on Escape or outside click
  useEffect(() => {
    if (!enabled || !pinnedId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinnedId(null);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target)) return;
      const pinnedBtn = buttonRefs.current[pinnedId];
      if (pinnedBtn?.contains(target)) return;
      setPinnedId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [enabled, pinnedId]);

  const activeId = pinnedId ?? hoveredId;
  const activeMatch = activeId ? matches.find((m) => m.def.id === activeId) ?? null : null;

  // Measure tooltip position relative to its ? button whenever the active hotspot changes
  useEffect(() => {
    if (!enabled || !activeId) {
      setPopoverStyle(null);
      return;
    }
    const updatePosition = () => {
      setPopoverStyle(computePopoverStyle(buttonRefs.current[activeId] ?? null));
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [enabled, activeId]);

  if (!enabled) return null;

  return (
    <>
      <div
        aria-label="Tutorial help overlay"
        data-tutorial-overlay="true"
        className="pointer-events-none hidden"
      />

      {matches.map(({ def, el }) => {
        const isActive = activeId === def.id;
        const isPinned = pinnedId === def.id;
        const isTargetHovered = targetHoveredId === def.id;
        const placementClass = PLACEMENT_CLASSES[def.placement ?? 'top-right'];

        return createPortal(
          <button
            key={def.id}
            ref={(node) => {
              buttonRefs.current[def.id] = node;
            }}
            type="button"
            data-tutorial-hotspot="true"
            data-hotspot-id={def.id}
            data-target-hovered={isTargetHovered ? 'true' : undefined}
            aria-label={`Help: ${def.title}`}
            aria-expanded={isActive}
            onMouseEnter={() => setHoveredId(def.id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === def.id ? null : prev))}
            onFocus={() => setHoveredId(def.id)}
            onBlur={() => setHoveredId((prev) => (prev === def.id ? null : prev))}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setPinnedId((prev) => (prev === def.id ? null : def.id));
            }}
            className={cn(
              'absolute z-20 flex h-6 w-6 items-center justify-center rounded-full border shadow-md transition-transform duration-150 ease-out motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer print:hidden',
              placementClass,
              isActive || isPinned
                ? 'scale-110 border-indigo-600 bg-indigo-600 text-white'
                : isTargetHovered
                  ? 'scale-115 border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)] shadow-lg ring-2 ring-[var(--cream-border)]/80 hover:bg-indigo-600 hover:border-indigo-600 hover:text-white'
                  : 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)] hover:scale-110 hover:bg-indigo-600 hover:border-indigo-600 hover:text-white',
            )}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </button>,
          el,
          def.id,
        );
      })}

      {activeMatch &&
        popoverStyle &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            data-tutorial-popover="true"
            aria-label={activeMatch.def.title}
            style={popoverStyle}
            className="pointer-events-auto fixed z-50 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3.5 shadow-xl print:hidden"
            onMouseEnter={() => setHoveredId(activeMatch.def.id)}
            onMouseLeave={() =>
              setHoveredId((prev) => (prev === activeMatch.def.id ? null : prev))
            }
          >
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-xs font-bold text-[var(--text-primary)]">
                {activeMatch.def.title}
              </h4>
              {pinnedId === activeMatch.def.id && (
                <button
                  type="button"
                  onClick={() => setPinnedId(null)}
                  aria-label="Close help tip"
                  className="shrink-0 rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              {activeMatch.def.description}
            </p>
            {activeMatch.def.tip && (
              <p className="mt-2 rounded-lg border border-[var(--cream-border)]/70 bg-[var(--cream-surface-soft)] px-2.5 py-1.5 text-[11px] leading-snug text-[var(--cream-text)]">
                <strong className="font-semibold">Tip:</strong> {activeMatch.def.tip}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

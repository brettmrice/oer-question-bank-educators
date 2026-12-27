import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchQuestionBenchmarkCatalog,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  type QuestionBenchmark,
  type QuestionBenchmarkCatalogResponse,
} from '@/lib/learnerApi';
import type { FilterState, QuestionRecord } from '@/types/question';
import {
  buildBenchmarkConstraintForFilters,
  computeBenchmarkCounts,
  MAX_CACHED_BENCHMARKS,
} from './EducatorQueryHelpers';

export function useEducatorBenchmarkCatalog(
  exploreFilters: FilterState,
  searchFilters: FilterState,
) {
  const [benchmarkCatalog, setBenchmarkCatalog] = useState<QuestionBenchmarkCatalogResponse | null>(
    null,
  );

  useEffect(() => {
    if (!isLearnerApiConfigured()) return;
    let cancelled = false;
    void fetchQuestionBenchmarkCatalog()
      .then((res) => {
        if (!cancelled) setBenchmarkCatalog(res);
      })
      .catch(() => {
        if (!cancelled) setBenchmarkCatalog(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const benchmarkCounts = useMemo(
    () => computeBenchmarkCounts(benchmarkCatalog),
    [benchmarkCatalog],
  );

  const exploreFiltersWithBenchmarks = useMemo(
    () => ({
      ...exploreFilters,
      benchmarkConstraint: buildBenchmarkConstraintForFilters(exploreFilters, benchmarkCatalog),
    }),
    [exploreFilters, benchmarkCatalog],
  );

  const searchFiltersWithBenchmarks = useMemo(
    () => ({
      ...searchFilters,
      benchmarkConstraint: buildBenchmarkConstraintForFilters(searchFilters, benchmarkCatalog),
    }),
    [searchFilters, benchmarkCatalog],
  );

  return {
    benchmarkCatalog,
    benchmarkCounts,
    exploreFiltersWithBenchmarks,
    searchFiltersWithBenchmarks,
  };
}

export function useQuestionBenchmarksLru(
  displayedItems: Array<{ question: QuestionRecord }>,
): Record<string, QuestionBenchmark> {
  const [questionBenchmarks, setQuestionBenchmarks] = useState<Record<string, QuestionBenchmark>>(
    {},
  );
  const fetchedBenchmarkIdsRef = useRef<Set<string>>(new Set());

  // PERF-04: Cap fetchedBenchmarkIdsRef & questionBenchmarks at MAX_CACHED_BENCHMARKS (LRU)
  useEffect(() => {
    if (!isLearnerApiConfigured() || displayedItems.length === 0) return;
    const fetchedSet = fetchedBenchmarkIdsRef.current;
    const missingIds: string[] = [];
    for (const item of displayedItems) {
      const id = item.question.id;
      if (fetchedSet.has(id)) {
        fetchedSet.delete(id);
        fetchedSet.add(id);
      } else {
        missingIds.push(id);
      }
    }
    if (missingIds.length === 0) return;
    const batch = Array.from(new Set(missingIds)).slice(0, 250);
    for (const id of batch) {
      fetchedSet.add(id);
    }
    const evictedIds: string[] = [];
    while (fetchedSet.size > MAX_CACHED_BENCHMARKS) {
      const oldest = fetchedSet.values().next().value;
      if (oldest === undefined) break;
      fetchedSet.delete(oldest);
      evictedIds.push(oldest);
    }

    let cancelled = false;
    void fetchQuestionBenchmarks(batch)
      .then((res) => {
        if (cancelled) return;
        setQuestionBenchmarks((prev) => {
          const next: Record<string, QuestionBenchmark> = { ...prev, ...res.questions };
          for (const id of evictedIds) {
            delete next[id];
          }
          const keys = Object.keys(next);
          if (keys.length > MAX_CACHED_BENCHMARKS) {
            const overflow = keys.length - MAX_CACHED_BENCHMARKS;
            let removed = 0;
            for (const k of keys) {
              if (removed >= overflow) break;
              if (!fetchedSet.has(k)) {
                delete next[k];
                removed += 1;
              }
            }
            if (removed < overflow) {
              for (const k of Object.keys(next)) {
                if (removed >= overflow) break;
                delete next[k];
                fetchedSet.delete(k);
                removed += 1;
              }
            }
          }
          return next;
        });
      })
      .catch(() => {
        for (const id of batch) fetchedSet.delete(id);
      });
    return () => {
      cancelled = true;
    };
  }, [displayedItems]);

  return questionBenchmarks;
}

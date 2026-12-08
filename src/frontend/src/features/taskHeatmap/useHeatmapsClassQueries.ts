/**
 * Per-class query seam for the standalone Heatmaps surface.
 *
 * @remarks
 * Split out of `useHeatmapsPageData` so the class-query contract has one owner
 * with its own spec and the orchestration facade stays below the 500-LOC
 * module-size gate (per `docs/developer/frontend/frontend-architecture.md`).
 *
 * Owns one `useQueries` entry per selected class, keyed
 * `queryKeys.abClass(classId)` in selected-class order. The query list is
 * derived from the class IDs, so removing a class unmounts only that class's
 * query observer and stops only its transport; the other classes' queries and
 * cache entries are untouched.
 *
 * **Loaded set, and how `isPending` differs from `isFetching`.** A class is
 * *loaded* while its query currently holds a document — including cached data
 * retained across a rejected refetch. It is *pending* while it holds no
 * document at all (an initial load, or a re-load after the class left and
 * rejoined the selection). `isPending` is therefore what gates the loaded set
 * and the surface's loading state, while `isFetching` (any transport in flight,
 * including refetches of already-loaded queries) is only the refresh-busy
 * signal: a refetch in flight on a loaded class is neither pending nor an
 * availability change. A settled query with no document — a rejected read or a
 * `null` resolution — is a load failure: the class leaves the loaded set, joins
 * `failedClassIds`, and `onLoadedSetShrink` fires once for that transition. A
 * cached-refetch rejection and a plain de-selection never fire it — a
 * de-selected class leaves the query list entirely rather than settling
 * without a document.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQueries, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import { getABClassQueryOptions } from '@/query/sharedQueries';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';

/** One loaded class document paired with its class ID. */
export type HeatmapsClassDocument = Readonly<{
  /** The class's selection identity. */
  classId: string;
  /** The loaded document. */
  classFull: ClassFull;
}>;

/** Combined per-class query state consumed by the orchestration facade. */
export type HeatmapsClassQueriesResult = Readonly<{
  /** Raw per-class query results, in selected-class order (for refetch / status reads). */
  queryResults: ReadonlyArray<UseQueryResult<ClassFull | null, Error>>;
  /** Loaded documents in selected-class order (loaded classes only). */
  classDocuments: ReadonlyArray<HeatmapsClassDocument>;
  /** IDs of selected classes whose query currently holds a document, in selected-class order. */
  loadedClassIds: readonly string[];
  /** IDs of selected classes settled with no document, in selected-class order. */
  failedClassIds: readonly string[];
  /** `true` while any selected class's query is fetching (including refetches). */
  isFetching: boolean;
  /** Refetch every selected class's query. */
  refetch: () => void;
}>;

/**
 * Run one `getABClass` query per selected class and derive the loaded set.
 *
 * @param {readonly string[]} classIds - The selected class IDs, in selection order.
 * @param {() => void} onLoadedSetShrink - Called once when a still-selected class
 *   settles with no document (a load-kind failure on first load or a re-load);
 *   never for a cached-refetch rejection or a de-selection.
 * @returns {HeatmapsClassQueriesResult} The per-class query results and the
 *   loaded/failed class sets.
 */
export function useHeatmapsClassQueries(
  classIds: readonly string[],
  onLoadedSetShrink: () => void
): HeatmapsClassQueriesResult {
  const classQueryOptions = useMemo<ReadonlyArray<UseQueryOptions<ClassFull | null, Error>>>(() => {
    return classIds.map(
      (classId: string): UseQueryOptions<ClassFull | null, Error> =>
        getABClassQueryOptions(classId) as unknown as UseQueryOptions<ClassFull | null, Error>
    );
  }, [classIds]);

  const combined = useQueries({
    queries: classQueryOptions,
    combine: (
      results: ReadonlyArray<UseQueryResult<ClassFull | null, Error>>
    ): Omit<HeatmapsClassQueriesResult, 'refetch'> => {
      const classDocuments: HeatmapsClassDocument[] = [];
      const loadedClassIds: string[] = [];
      const failedClassIds: string[] = [];
      results.forEach((result, index) => {
        const classId = classIds[index];
        if (result.data != null) {
          // Loaded — including cached data retained across a rejected refetch.
          classDocuments.push({ classId, classFull: result.data });
          loadedClassIds.push(classId);
          return;
        }
        if (!result.isPending) {
          // Settled with no document: a load-kind failure.
          failedClassIds.push(classId);
        }
      });
      return {
        queryResults: results,
        classDocuments,
        loadedClassIds,
        failedClassIds,
        isFetching: results.some((result) => result.isFetching),
      };
    },
  });

  const { queryResults, classDocuments, loadedClassIds, failedClassIds, isFetching } = combined;

  // Loaded-set shrink detection: fire the callback once per transition into
  // "settled with no document" for a still-selected class. The previous set is
  // compared against the current one, so an unchanged failed set (including a
  // cached-refetch rejection, which never joins it) never re-fires, and a
  // de-selection (which only shrinks the failed set) never fires either.
  const previouslyFailedClassIds = useRef<ReadonlySet<string>>(new Set<string>());
  useEffect(() => {
    const previous = previouslyFailedClassIds.current;
    const hasNewlyFailedClass = failedClassIds.some((classId) => !previous.has(classId));
    previouslyFailedClassIds.current = new Set(failedClassIds);
    if (hasNewlyFailedClass) {
      onLoadedSetShrink();
    }
  }, [failedClassIds, onLoadedSetShrink]);

  const refetch = useCallback((): void => {
    queryResults.forEach((result) => {
      void result.refetch();
    });
  }, [queryResults]);

  return { queryResults, classDocuments, loadedClassIds, failedClassIds, isFetching, refetch };
}

/**
 * Derived-state helpers for the standalone Heatmaps orchestration hook.
 *
 * @remarks
 * Extracted from `useHeatmapsPageData.ts` (mirroring `useClassPageData.helpers.ts`)
 * so the facade stays below the 500-LOC module-size gate, per
 * `docs/developer/frontend/frontend-architecture.md`. These helpers own the
 * refresh-busy derivation over the Heatmaps surface's owned query families.
 */

import type { UseQueryResult } from '@tanstack/react-query';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { PageDatasetState } from '@/hooks/usePageDataset/usePageDataset';
import type { SelectionState } from './selectionCascade';
import { areStringArraysEqual } from './useHeatmapsSelectionModel';
import type { AnalysedHeatmapsClass } from './useHeatmapsAnalysis';
import type { HeatmapsClassDocument } from './useHeatmapsClassQueries';

/** The first analysed class's fields for the transitional single-class clamp. */
export type FirstAnalysedEntryFields = Readonly<{
  /** The first analysed class's loaded document, or null when nothing is analysed. */
  classFull: ClassFull | null;
  /** The first analysed class's selection identity, or null when nothing is analysed. */
  classId: string | null;
  /** The first analysed class's averaging result, or null when nothing is analysed. */
  averagingResult: AveragingResult | null;
}>;
import { computeHeatmapsSurfaceState, type HeatmapsSurfaceState } from './heatmapsSurfaceState';

/**
 * Derive the combined surface state from the first selected class's query.
 *
 * @remarks
 * Unwraps the possibly-absent query result for the first selected class (no
 * class selected leaves it undefined) into `computeHeatmapsSurfaceState`'s
 * single-class inputs, keeping the null-coalescing out of the facade. The
 * pending input is the caller's already-widened any-selected-class flag.
 *
 * @param {string | null} firstSelectedClassId - The first selected class ID, or null.
 * @param {UseQueryResult<ClassFull | null, Error> | undefined} firstSelectedClassQuery -
 *   The first selected class's query result, absent when no class is selected.
 * @param {boolean} isAnySelectedClassPending - Whether ANY selected class is pending.
 * @param {PageDatasetState} adpDatasetState - The ADP dataset state.
 * @param {Error | null} analyserError - The analyser error.
 * @param {Error | null} adapterError - The adapter error.
 * @returns {HeatmapsSurfaceState} The combined surface state.
 */
export function computeFirstSelectedClassSurfaceState(
  firstSelectedClassId: string | null,
  firstSelectedClassQuery: UseQueryResult<ClassFull | null, Error> | undefined,
  isAnySelectedClassPending: boolean,
  adpDatasetState: PageDatasetState,
  analyserError: Error | null,
  adapterError: Error | null
): HeatmapsSurfaceState {
  // Destructuring defaults keep the absent-query normalisation to one branch.
  const {
    data = null,
    isSuccess = false,
    isError = false,
    error = null,
  } = firstSelectedClassQuery ?? {};
  return computeHeatmapsSurfaceState(
    firstSelectedClassId,
    data,
    isSuccess,
    isError,
    error,
    isAnySelectedClassPending,
    adpDatasetState,
    analyserError,
    adapterError
  );
}

/**
 * Derive the global refresh-busy signal from the owned query families.
 *
 * @param {boolean} isAnyClassQueryFetching - Whether any selected class query fetches.
 * @param {UseQueryResult<AssignmentDefinitionPartialsResponse>} adpQuery - The ADP dataset query.
 * @param {ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>} assignmentQueryResults - Per-assignment queries.
 * @returns {boolean} `true` while any owned query is fetching.
 */
export function isAnyHeatmapQueryFetching(
  isAnyClassQueryFetching: boolean,
  adpQuery: UseQueryResult<AssignmentDefinitionPartialsResponse>,
  assignmentQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>
): boolean {
  return (
    isAnyClassQueryFetching ||
    adpQuery.isFetching ||
    assignmentQueryResults.some((query) => query.isFetching)
  );
}

/**
 * Derive the global refresh-busy signal from the owned query families and the
 * deferral lag (topics filter options only, so topic-only changes do not flash).
 *
 * @param {boolean} isAnyClassQueryFetching - Whether any selected class query fetches.
 * @param {UseQueryResult<AssignmentDefinitionPartialsResponse>} adpQuery - The ADP dataset query.
 * @param {ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>} assignmentQueryResults - Per-assignment queries.
 * @param {SelectionState} urgent - The urgent selection state.
 * @param {SelectionState} deferred - The deferred selection state.
 * @returns {boolean} `true` while any owned query is fetching or the pipeline inputs lag.
 */
export function isHeatmapsRefreshing(
  isAnyClassQueryFetching: boolean,
  adpQuery: UseQueryResult<AssignmentDefinitionPartialsResponse>,
  assignmentQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>,
  urgent: SelectionState,
  deferred: SelectionState
): boolean {
  return (
    isAnyHeatmapQueryFetching(isAnyClassQueryFetching, adpQuery, assignmentQueryResults) ||
    !areStringArraysEqual(urgent.classIds, deferred.classIds) ||
    !areStringArraysEqual(urgent.definitionKeys, deferred.definitionKeys)
  );
}

/**
 * Derive the first analysed class's fields for the transitional single-class clamp.
 *
 * @remarks
 * The null-coalescing lives here so the facade's complexity stays within its
 * budget. The result is memoised by the caller on the analysed-classes array,
 * so its identity is stable across bare rerenders.
 *
 * @param {readonly AnalysedHeatmapsClass[]} analysedClasses - The analysed classes, in selected-class order.
 * @returns {FirstAnalysedEntryFields} The first analysed entry's fields, or nulls when nothing is analysed.
 */
export function computeFirstAnalysedEntryFields(
  analysedClasses: readonly AnalysedHeatmapsClass[]
): FirstAnalysedEntryFields {
  const first = analysedClasses.at(0);
  if (first === undefined) {
    return { classFull: null, classId: null, averagingResult: null };
  }
  return {
    classFull: first.classFull,
    classId: first.classFull.classId,
    averagingResult: first.averagingResult,
  };
}

/**
 * Derive the first loaded class document, or null when none is loaded.
 *
 * @param {ReadonlyArray<HeatmapsClassDocument>} classDocuments - Loaded documents in selected-class order.
 * @returns {ClassFull | null} The first loaded document, or null.
 */
export function computeFirstLoadedClass(
  classDocuments: ReadonlyArray<HeatmapsClassDocument>
): ClassFull | null {
  return classDocuments.at(0)?.classFull ?? null;
}

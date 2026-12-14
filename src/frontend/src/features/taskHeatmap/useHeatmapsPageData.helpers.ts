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
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { SelectionState } from './selectionCascade';
import { areStringArraysEqual } from './useHeatmapsSelectionModel';
import type { HeatmapsClassDocument } from './useHeatmapsClassQueries';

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

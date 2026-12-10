/**
 * Surface-state and blocking-error derivation for the standalone Heatmaps hook.
 *
 * @remarks
 * Pure, deterministic helpers that derive the discriminated {@link HeatmapsSurfaceState}.
 * {@link computeMultiClassSurfaceState} is the production entry point: with one selected
 * class it keeps today's per-class mapping (query errors → dataset failures → the global
 * merge/preview-assembly throw → analyser/adapter errors), and with two or more it derives
 * from the settled per-class `exclusions` — per-class failures feed the partial-class
 * notice instead of blocking, and only every selected class failing blocks as
 * `allClassesFailed`. When no class is selected, the surface is `ready` once
 * the selector datasets are usable (selector-only readiness); the disabled class query
 * is inert, so it never forces a `loading` state on its own.
 *
 * These helpers are extracted from `useHeatmapsPageData.ts` to keep that module under the
 * 500-LOC module-size gate, and to isolate the pure
 * surface-state derivation (per `docs/developer/frontend/frontend-architecture.md`).
 */

import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  computeDatasetBlockingReason,
  type PageDatasetState,
} from '@/hooks/usePageDataset/usePageDataset';
import { toError } from '@/errors/normaliseUnknownError';
import type { HeatmapsAnalysisExclusion, HeatmapsClassFailureKind } from './useHeatmapsAnalysis';

/**
 * Structured error for the Heatmaps surface, per the Class Page error taxonomy
 * (query errors → dataset failures → global-stage errors → per-class service errors).
 */
export type HeatmapsPageError =
  | { readonly type: 'classNotFound' }
  | { readonly type: 'classQueryError'; readonly cause: Error }
  | { readonly type: 'assignmentDefinitionPartialsFailed' }
  | { readonly type: 'assignmentDefinitionPartialsUntrustworthy' }
  | { readonly type: 'analyserError'; readonly cause: Error }
  | { readonly type: 'adapterError'; readonly cause: Error }
  | { readonly type: 'allClassesFailed' }
  | { readonly type: 'heatmapAssemblyError'; readonly cause: Error };

/**
 * Discriminated union for the Heatmaps combined surface state.
 *
 * - `loading`: at least one input is still loading and no blocking condition applies.
 * - `blocking`: one of the error-precedence conditions applies.
 * - `ready`: warm-up datasets are selector-ready with no class, OR class selected and the
 *   analyser + merged adapter produced valid results. Derived results are non-null only here.
 */
export type HeatmapsSurfaceState =
  | { readonly status: 'loading' }
  | { readonly status: 'blocking'; readonly error: HeatmapsPageError }
  | { readonly status: 'ready' };

/**
 * Derive a blocking error from the per-class query result.
 *
 * @param {ClassFull | null} classFull - The class query data.
 * @param {boolean} isSuccess - Whether the query succeeded.
 * @param {boolean} isError - Whether the query errored.
 * @param {Error | null} error - The query error.
 * @returns {HeatmapsPageError | null} A blocking error, or `null`.
 */
export function computeQueryBlockingError(
  classFull: ClassFull | null,
  isSuccess: boolean,
  isError: boolean,
  error: Error | null
): HeatmapsPageError | null {
  if (classFull === null && isSuccess) {
    return { type: 'classNotFound' };
  }
  if (isError) {
    return {
      type: 'classQueryError',
      cause: toError(error),
    };
  }
  return null;
}

/**
 * Derive a blocking error from the assignment-definition-partials dataset state.
 *
 * Delegates the precedence decision to the shared {@link computeDatasetBlockingReason}
 * (kept in `hooks/usePageDataset` so classPage and heatmaps cannot drift), then maps
 * the neutral reason onto the heatmaps error union:
 * - `failed` / `queryError` → `assignmentDefinitionPartialsFailed`
 * - `untrustworthy` → `assignmentDefinitionPartialsUntrustworthy`
 * - `none` → `null`
 *
 * @param {PageDatasetState} datasetState - The ADP dataset state.
 * @returns {HeatmapsPageError | null} A blocking error, or `null`.
 */
export function computeDatasetBlockingError(
  datasetState: PageDatasetState
): HeatmapsPageError | null {
  const reason = computeDatasetBlockingReason(datasetState);

  switch (reason.kind) {
    case 'failed':
    case 'queryError': {
      return { type: 'assignmentDefinitionPartialsFailed' };
    }
    case 'untrustworthy': {
      return { type: 'assignmentDefinitionPartialsUntrustworthy' };
    }
    case 'none': {
      return null;
    }
  }
}

/**
 * Derive a blocking error from the service-layer (adapter / analyser) errors.
 *
 * @param {Error | null} adapterError - The adapter error.
 * @param {Error | null} analyserError - The analyser error.
 * @returns {HeatmapsPageError | null} A blocking error, or `null`.
 */
export function computeServiceError(
  adapterError: Error | null,
  analyserError: Error | null
): HeatmapsPageError | null {
  if (adapterError !== null) {
    return { type: 'adapterError', cause: adapterError };
  }
  if (analyserError !== null) {
    return { type: 'analyserError', cause: analyserError };
  }
  return null;
}

/**
 * Derive the combined surface state from the resolved inputs.
 *
 * Error precedence (first applicable wins): per-class query errors, then dataset
 * failures, then service-layer errors. When no blocking condition applies and the
 * class query is still pending, the surface is `loading`; otherwise `ready`. When
 * no class is selected, the surface is `ready` once the selector datasets are usable
 * (selector-only readiness) — the disabled class query is inert.
 *
 * @param {string | null} classId - The selected class ID.
 * @param {ClassFull | null} classFull - The class query data.
 * @param {boolean} isClassSuccess - Whether the class query succeeded.
 * @param {boolean} isClassError - Whether the class query errored.
 * @param {Error | null} classError - The class query error.
 * @param {boolean} isClassPending - Whether the class query is pending.
 * @param {PageDatasetState} adpDatasetState - The ADP dataset state.
 * @param {Error | null} analyserError - The analyser error.
 * @param {Error | null} adapterError - The adapter error.
 * @returns {HeatmapsSurfaceState} The combined surface state.
 */
export function computeHeatmapsSurfaceState(
  classId: string | null,
  classFull: ClassFull | null,
  isClassSuccess: boolean,
  isClassError: boolean,
  classError: Error | null,
  isClassPending: boolean,
  adpDatasetState: PageDatasetState,
  analyserError: Error | null,
  adapterError: Error | null
): HeatmapsSurfaceState {
  if (classId === null) {
    const datasetError = computeDatasetBlockingError(adpDatasetState);
    return datasetError === null
      ? { status: 'ready' }
      : { status: 'blocking', error: datasetError };
  }

  const queryError = computeQueryBlockingError(classFull, isClassSuccess, isClassError, classError);
  if (queryError !== null) {
    return { status: 'blocking', error: queryError };
  }

  const datasetError = computeDatasetBlockingError(adpDatasetState);
  if (datasetError !== null) {
    return { status: 'blocking', error: datasetError };
  }

  const serviceError = computeServiceError(adapterError, analyserError);
  if (serviceError !== null) {
    return { status: 'blocking', error: serviceError };
  }

  if (isClassPending) {
    return { status: 'loading' };
  }

  return { status: 'ready' };
}

/**
 * The first exclusion of the supplied kind's error, or null.
 *
 * @param {readonly HeatmapsAnalysisExclusion[]} exclusions - The per-class exclusions.
 * @param {HeatmapsClassFailureKind} kind - The failure kind to find.
 * @returns {Error | null} The first matching exclusion's error, or null.
 */
function firstExclusionErrorOfKind(
  exclusions: readonly HeatmapsAnalysisExclusion[],
  kind: HeatmapsClassFailureKind
): Error | null {
  const exclusion = exclusions.find((candidate) => candidate.kind === kind);
  if (exclusion === undefined) {
    return null;
  }
  return exclusion.error;
}

/** Inputs for the multi-class surface-state derivation, supplied by the owning facade. */
export type MultiClassSurfaceStateInputs = Readonly<{
  /** The selected class IDs, in selection order. */
  classIds: readonly string[];
  /** The first selected class's query result, absent when no class is selected. */
  firstSelectedClassQuery: UseQueryResult<ClassFull | null, Error> | undefined;
  /** Whether ANY selected class query is pending (holds no data). */
  isAnySelectedClassPending: boolean;
  /** The settled per-class exclusions (load / analysis / projection). */
  exclusions: readonly HeatmapsAnalysisExclusion[];
  /** The definition dataset state. */
  adpDatasetState: PageDatasetState;
  /** The global merge / preview-assembly error, or null. */
  assemblyError: Error | null;
}>;

/**
 * One selected class's normalised query state for the single-class branch.
 */
type HeatmapsClassQuerySnapshot = Readonly<{
  data: ClassFull | null;
  isSuccess: boolean;
  isError: boolean;
  error: Error | null;
  isPending: boolean;
}>;

/**
 * Normalise the possibly-absent first selected class's query result.
 *
 * @param {UseQueryResult<ClassFull | null, Error> | undefined} query - The
 *   first selected class's query result, absent when no class is selected.
 * @returns {HeatmapsClassQuerySnapshot} The normalised snapshot.
 */
function normaliseClassQuerySnapshot(
  query: UseQueryResult<ClassFull | null, Error> | undefined
): HeatmapsClassQuerySnapshot {
  if (query === undefined) {
    return { data: null, isSuccess: false, isError: false, error: null, isPending: false };
  }
  return {
    data: query.data ?? null,
    isSuccess: query.isSuccess,
    isError: query.isError,
    error: query.error,
    isPending: query.isPending,
  };
}

/**
 * Derive the single selected class's service-layer error from its exclusions.
 *
 * @param {readonly HeatmapsAnalysisExclusion[]} exclusions - The per-class exclusions.
 * @param {string} classId - The selected class's ID.
 * @returns {HeatmapsPageError | null} The service error mapped from the class's
 *   own exclusions, or null.
 */
function computeSingleClassServiceError(
  exclusions: readonly HeatmapsAnalysisExclusion[],
  classId: string
): HeatmapsPageError | null {
  const selectedExclusions = exclusions.filter((exclusion) => exclusion.classId === classId);
  return computeServiceError(
    firstExclusionErrorOfKind(selectedExclusions, 'projection'),
    firstExclusionErrorOfKind(selectedExclusions, 'analysis')
  );
}

/**
 * Derive the combined surface state for a single selected class from its query.
 *
 * @remarks
 * Today's per-class blocking mapping is unchanged (per-class query errors →
 * dataset failures → global-stage errors → per-class service errors), and the
 * single selected class raises no partial-class notice.
 *
 * @param {MultiClassSurfaceStateInputs} inputs - The multi-class inputs.
 * @param {string} classId - The selected class's ID.
 * @returns {HeatmapsSurfaceState} The combined surface state.
 */
function computeSingleClassSurfaceState(
  inputs: MultiClassSurfaceStateInputs,
  classId: string
): HeatmapsSurfaceState {
  const { exclusions, adpDatasetState, assemblyError } = inputs;
  const { data, isSuccess, isError, error, isPending } = normaliseClassQuerySnapshot(
    inputs.firstSelectedClassQuery
  );
  const queryError = computeQueryBlockingError(data, isSuccess, isError, error);
  if (queryError !== null) {
    return { status: 'blocking', error: queryError };
  }
  const datasetError = computeDatasetBlockingError(adpDatasetState);
  if (datasetError !== null) {
    return { status: 'blocking', error: datasetError };
  }
  if (assemblyError !== null) {
    return {
      status: 'blocking',
      error: { type: 'heatmapAssemblyError', cause: assemblyError },
    };
  }
  const serviceError = computeSingleClassServiceError(exclusions, classId);
  if (serviceError !== null) {
    return { status: 'blocking', error: serviceError };
  }
  if (isPending) {
    return { status: 'loading' };
  }
  return { status: 'ready' };
}

/**
 * Derive the combined surface state for two or more selected classes from the
 * settled per-class exclusions.
 *
 * @remarks
 * Per-class query and service failures never block individually while another
 * selected class may still settle; the failed set is reported through the
 * partial-class notice instead, and only every selected class failing
 * collapses into `allClassesFailed`.
 *
 * @param {MultiClassSurfaceStateInputs} inputs - The multi-class inputs.
 * @returns {HeatmapsSurfaceState} The combined surface state.
 */
function computeSeveralClassesSurfaceState(
  inputs: MultiClassSurfaceStateInputs
): HeatmapsSurfaceState {
  const { classIds, exclusions, adpDatasetState, assemblyError } = inputs;

  const datasetError = computeDatasetBlockingError(adpDatasetState);
  if (datasetError !== null) {
    return { status: 'blocking', error: datasetError };
  }

  if (assemblyError !== null) {
    return {
      status: 'blocking',
      error: { type: 'heatmapAssemblyError', cause: assemblyError },
    };
  }

  const hasEverySelectedClassFailed = classIds.every((classId) =>
    exclusions.some((exclusion) => exclusion.classId === classId)
  );
  if (hasEverySelectedClassFailed) {
    return { status: 'blocking', error: { type: 'allClassesFailed' } };
  }

  if (inputs.isAnySelectedClassPending) {
    return { status: 'loading' };
  }

  return { status: 'ready' };
}

/**
 * Derive the combined surface state from the multi-class inputs.
 *
 * @remarks
 * Error precedence: dataset failures, then the global merge/preview-assembly
 * throw, then per-class failures. A single selected class keeps today's
 * blocking mapping (rejected read → `classQueryError`, `null` resolution →
 * `classNotFound`, analyser throw → `analyserError`, projection throw →
 * `adapterError`) and raises no partial-class notice. With two or more classes
 * selected, per-class failures never block individually — only every selected
 * class failing collapses into `allClassesFailed`, because there are no
 * successful classes to contrast the failures with.
 *
 * A selected class query is *pending* while it holds no data (an initial load,
 * or a re-load after a class add or removal); a refetch in flight on a query
 * that already has data is not pending, so a manual Refresh leaves a ready
 * surface ready.
 *
 * @param {MultiClassSurfaceStateInputs} inputs - The multi-class inputs.
 * @returns {HeatmapsSurfaceState} The combined surface state.
 */
export function computeMultiClassSurfaceState(
  inputs: MultiClassSurfaceStateInputs
): HeatmapsSurfaceState {
  const { classIds } = inputs;

  if (classIds.length === 0) {
    const datasetError = computeDatasetBlockingError(inputs.adpDatasetState);
    return datasetError === null
      ? { status: 'ready' }
      : { status: 'blocking', error: datasetError };
  }

  // Single selected class: today's per-class blocking mapping is unchanged.
  if (classIds.length === 1) {
    return computeSingleClassSurfaceState(inputs, classIds[0]);
  }

  return computeSeveralClassesSurfaceState(inputs);
}

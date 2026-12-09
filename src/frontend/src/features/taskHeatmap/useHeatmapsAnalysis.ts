/**
 * Per-class analysis stage for the standalone Heatmaps surface.
 *
 * @remarks
 * Owns the per-class stage of the Heatmaps analysis contract: for every
 * loaded selected class that belongs to the deferred selection it shapes the
 * class to its selected definition instances, runs `DataAnalysisService.analyse()`
 * with a one-class `classes` array and one-class `classIds` filter, and projects
 * the result through the merged adapter. Zero-instance classes are skipped
 * (they are not failures and `analyse()` is never called for them), while
 * analyser and adapter throws are classified as `analysis` and `projection`
 * exclusions so a failed class never discards another class's successful
 * result. Extracted from `useHeatmapsPageData` so the facade stays under the
 * module-size gate and the analysed-class entry seam has one owner.
 *
 * The per-class read classification is driven by the `queryResults` entries
 * (index-aligned with `classIds`): a still-pending query is neither analysed
 * nor excluded (the surface's loading state owns that window), while a query
 * that rejected — a refetch rejection retaining its cached document included —
 * or settled without a document is a `load` exclusion for that wave.
 *
 * **Transitional render clamp (Section 4).** Until the multi-class merge lands
 * (Section 5), the scalar `analyserResult` / `mergedResult` fields surface the
 * FIRST analysed class's projections through the existing single-class merge,
 * and `analyserError` / `adapterError` surface the first exclusion of each
 * kind. No later section may depend on this clamp.
 *
 * **Memoisation.** The per-class read states are re-derived each render (the
 * `queryResults` array identity is not stable across renders), so they are
 * content-stabilised against the previous render's states: the analysis below
 * re-runs only when a class's document, read flags or error actually changes.
 * The previous value is held in state and re-committed through React's guarded
 * set-state-during-render pattern, and the returned derivations are memoised
 * on the analysis result, so downstream memos stay referentially stable.
 */

import { useMemo, useState } from 'react';
import { replaceEqualDeep, type UseQueryResult } from '@tanstack/react-query';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { PageDatasetState } from '@/hooks/usePageDataset/usePageDataset';
import { runHeatmapsClassPipeline } from './heatmapsPipeline';
import { expandDefinitionAssignmentIds } from './useHeatmapsSelectionModel';

/** Inputs for the per-class analysis stage, supplied by the owning facade. */
export type HeatmapsAnalysisInputs = Readonly<{
  /** Urgent selected class IDs, in query-list order. */
  classIds: readonly string[];
  /** Per-class query results, index-aligned with `classIds`. */
  queryResults: ReadonlyArray<UseQueryResult<ClassFull | null, Error>>;
  /** The deferred selection's class IDs; the per-class pipeline runs for these only. */
  deferredClassIds: readonly string[];
  /** The deferred selection's definition keys, expanded to instance IDs per class. */
  deferredDefinitionKeys: readonly string[];
  /** Warm-up definition partials; null until ready. */
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null;
  /** The definition dataset state gating the pipeline. */
  adpDatasetState: PageDatasetState;
}>;

/** One successfully analysed class, in the seam the page post-analysis wrapper consumes. */
export type AnalysedHeatmapsClass = Readonly<{
  /** The analysed class's loaded document. */
  classFull: ClassFull;
  /** That class's averaging result. */
  averagingResult: AveragingResult;
}>;

/** The per-class failure kinds the analysis stage reports. */
export type HeatmapsClassFailureKind = 'load' | 'analysis' | 'projection';

/** One class excluded from the analysis stage, with its failure kind and error. */
export type HeatmapsAnalysisExclusion = Readonly<{
  classId: string;
  kind: HeatmapsClassFailureKind;
  error: Error;
}>;

/** Result of the per-class analysis stage. */
export type HeatmapsAnalysisResult = Readonly<{
  /** One entry per analysed class, in selected-class order. */
  analysedClasses: readonly AnalysedHeatmapsClass[];
  /** One entry per excluded class, naming the class and its failure kind. */
  exclusions: readonly HeatmapsAnalysisExclusion[];
  /** Transitional single-class clamp: the first analysed class's averaging result. */
  analyserResult: AveragingResult | null;
  /** Transitional single-class clamp: the first analysed class's merged projection. */
  mergedResult: MergedHeatmapResult | null;
  /** The first analysis-kind exclusion's error, or null. */
  analyserError: Error | null;
  /** The first projection-kind exclusion's error, or null. */
  adapterError: Error | null;
  /**
   * The first analysed class's expanded instance assignment IDs, from the same
   * deferred-selection stage the analysis ran in, so the merged-preview
   * assembly's inputs move in one derivation stage.
   */
  firstAnalysedAssignmentIds: readonly string[];
}>;

/** One class's read state, classified per render from its query result. */
type HeatmapsClassReadState = Readonly<{
  classId: string;
  classFull: ClassFull | null;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
}>;

/** An analysed class with the merged projection the render clamp consumes. */
type AnalysedClassWithProjection = Readonly<{
  classFull: ClassFull;
  averagingResult: AveragingResult;
  mergedResult: MergedHeatmapResult;
  selectedAssignmentIds: readonly string[];
}>;

/** One class's outcome from the per-class stage loop. */
type ClassStageOutcome =
  | { readonly status: 'skip' }
  | { readonly status: 'analysed'; readonly analysed: AnalysedClassWithProjection }
  | { readonly status: 'excluded'; readonly exclusion: HeatmapsAnalysisExclusion };

/** The transitional single-class clamp's derived scalar fields. */
type FirstClassClamp = Readonly<{
  analyserResult: AveragingResult | null;
  mergedResult: MergedHeatmapResult | null;
  analyserError: Error | null;
  adapterError: Error | null;
}>;

/** The empty instance-ID placeholder, kept at module scope for identity stability. */
const EMPTY_ASSIGNMENT_IDS: readonly string[] = [];

/**
 * Derive one selected class's read state from its index-aligned query result.
 *
 * @param {string} classId - The class's selection identity.
 * @param {UseQueryResult<ClassFull | null, Error>} queryResult - The class's query result.
 * @returns {HeatmapsClassReadState} The class's read state.
 */
function deriveClassReadState(
  classId: string,
  queryResult: UseQueryResult<ClassFull | null, Error>
): HeatmapsClassReadState {
  return {
    classId,
    classFull: queryResult.data ?? null,
    isPending: queryResult.isPending,
    isError: queryResult.isError,
    error: queryResult.error,
  };
}

/**
 * Derive each selected class's read state from its index-aligned query result.
 *
 * @param {readonly string[]} classIds - The selected class IDs, in query-list order.
 * @param {ReadonlyArray<UseQueryResult<ClassFull | null, Error>>} queryResults -
 *   The per-class query results, index-aligned with `classIds`.
 * @returns {ReadonlyArray<HeatmapsClassReadState>} One read state per selected class.
 */
function deriveClassReadStates(
  classIds: readonly string[],
  queryResults: ReadonlyArray<UseQueryResult<ClassFull | null, Error>>
): ReadonlyArray<HeatmapsClassReadState> {
  return classIds.map((classId, index) => deriveClassReadState(classId, queryResults[index]));
}

/**
 * Compare two per-class read-state lists entry-wise.
 *
 * @param {ReadonlyArray<HeatmapsClassReadState> | null} previous - The previous states.
 * @param {ReadonlyArray<HeatmapsClassReadState>} next - The freshly derived states.
 * @returns {boolean} `true` when both lists hold the same document, flags and error per class.
 */
function areClassReadStatesEqual(
  previous: ReadonlyArray<HeatmapsClassReadState> | null,
  next: ReadonlyArray<HeatmapsClassReadState>
): boolean {
  if (previous?.length !== next.length) {
    return false;
  }
  return previous.every((entry, index) => {
    const nextEntry = next.at(index);
    if (nextEntry === undefined) {
      return false;
    }
    return (
      entry.classId === nextEntry.classId &&
      entry.classFull === nextEntry.classFull &&
      entry.isPending === nextEntry.isPending &&
      entry.isError === nextEntry.isError &&
      entry.error === nextEntry.error
    );
  });
}

/**
 * Whether the definition dataset is usable for the pipeline: not failed and
 * not untrustworthy. Kept on the primitive dataset-state fields so callers'
 * memos depend on a boolean, not the dataset-state object identity.
 *
 * @param {PageDatasetState} adpDatasetState - The definition dataset state.
 * @returns {boolean} `true` when the pipeline may run against the dataset.
 */
function hasUsableDefinitionDataset(adpDatasetState: PageDatasetState): boolean {
  return (
    !adpDatasetState.isDatasetFailed &&
    (!adpDatasetState.isDatasetReady || adpDatasetState.isDatasetTrustworthy)
  );
}

/**
 * Classify one class's per-class stage outcome from its read state.
 *
 * @param {string} classId - The class's selection identity.
 * @param {HeatmapsClassReadState} readState - The class's read state.
 * @param {readonly string[]} deferredDefinitionKeys - The deferred selection's definition keys.
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - The definition registry.
 * @returns {ClassStageOutcome} The class's stage outcome.
 */
function classifyClassStage(
  classId: string,
  readState: HeatmapsClassReadState,
  deferredDefinitionKeys: readonly string[],
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse
): ClassStageOutcome {
  if (readState.isPending) {
    return { status: 'skip' };
  }
  if (readState.isError || readState.classFull === null) {
    return {
      status: 'excluded',
      exclusion: {
        classId,
        kind: 'load',
        error: readState.error ?? new Error(`Class ${classId} resolved with no document`),
      },
    };
  }
  const classFull = readState.classFull;
  const selectedAssignmentIds = expandDefinitionAssignmentIds(deferredDefinitionKeys, [classFull]);
  const outcome = runHeatmapsClassPipeline(
    classFull,
    assignmentDefinitionPartials,
    selectedAssignmentIds
  );
  if (outcome.status === 'analysed') {
    return {
      status: 'analysed',
      analysed: {
        classFull,
        averagingResult: outcome.averagingResult,
        mergedResult: outcome.mergedResult,
        selectedAssignmentIds,
      },
    };
  }
  if (outcome.status === 'excluded') {
    return { status: 'excluded', exclusion: { classId, kind: outcome.kind, error: outcome.error } };
  }
  // `skipped`: a zero-instance class contributes no analysis, no error and
  // no exclusion.
  return { status: 'skip' };
}

/**
 * Run the per-class analysis stage over the deferred selected classes.
 *
 * @remarks
 * Pure stage loop over the read states (which stamp their own class identity,
 * so the loop pairs each document with its own class): a loaded class outside
 * the deferred selection is neither analysed nor excluded.
 *
 * @param {object} stageInputs - The stage inputs.
 * @param {ReadonlyArray<HeatmapsClassReadState>} stageInputs.classReadStates - Per-class read states in query-list order.
 * @param {readonly string[]} stageInputs.deferredClassIds - The deferred selection's class IDs.
 * @param {readonly string[]} stageInputs.deferredDefinitionKeys - The deferred selection's definition keys.
 * @param {AssignmentDefinitionPartialsResponse | null} stageInputs.assignmentDefinitionPartials - The definition registry.
 * @param {boolean} stageInputs.hasUsableDataset - Whether the definition dataset is usable.
 * @returns {object} The analysed classes (with their projections) and the exclusions.
 */
function analyseDeferredClasses(stageInputs: {
  classReadStates: ReadonlyArray<HeatmapsClassReadState>;
  deferredClassIds: readonly string[];
  deferredDefinitionKeys: readonly string[];
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null;
  hasUsableDataset: boolean;
}): {
  analysed: ReadonlyArray<AnalysedClassWithProjection>;
  exclusions: ReadonlyArray<HeatmapsAnalysisExclusion>;
} {
  const {
    classReadStates,
    deferredClassIds,
    deferredDefinitionKeys,
    assignmentDefinitionPartials,
    hasUsableDataset,
  } = stageInputs;

  const analysed: AnalysedClassWithProjection[] = [];
  const exclusions: HeatmapsAnalysisExclusion[] = [];

  // Without usable definition partials no class can be analysed: the surface's
  // dataset blocking state owns this window, so no class is excluded either.
  if (assignmentDefinitionPartials === null || !hasUsableDataset) {
    return { analysed, exclusions };
  }

  classReadStates.forEach((readState) => {
    const classId = readState.classId;
    if (!deferredClassIds.includes(classId)) {
      return;
    }
    const outcome = classifyClassStage(
      classId,
      readState,
      deferredDefinitionKeys,
      assignmentDefinitionPartials
    );
    if (outcome.status === 'analysed') {
      analysed.push(outcome.analysed);
    } else if (outcome.status === 'excluded') {
      exclusions.push(outcome.exclusion);
    }
  });

  return { analysed, exclusions };
}

/**
 * The first exclusion of the supplied kind's error, or null.
 *
 * @param {ReadonlyArray<HeatmapsAnalysisExclusion>} exclusions - The exclusions.
 * @param {HeatmapsClassFailureKind} kind - The failure kind to find.
 * @returns {Error | null} The first matching exclusion's error, or null.
 */ function firstExclusionError(
  exclusions: ReadonlyArray<HeatmapsAnalysisExclusion>,
  kind: HeatmapsClassFailureKind
): Error | null {
  return exclusions.find((exclusion) => exclusion.kind === kind)?.error ?? null;
}

/**
 * Derive the transitional single-class clamp's scalar fields.
 *
 * @param {ReadonlyArray<AnalysedClassWithProjection>} analysed - The analysed classes.
 * @param {ReadonlyArray<HeatmapsAnalysisExclusion>} exclusions - The exclusions.
 * @returns {FirstClassClamp} The clamp's scalar fields.
 */
function deriveFirstClassClamp(
  analysed: ReadonlyArray<AnalysedClassWithProjection>,
  exclusions: ReadonlyArray<HeatmapsAnalysisExclusion>
): FirstClassClamp {
  const first = analysed.at(0);
  return {
    analyserResult: first?.averagingResult ?? null,
    mergedResult: first?.mergedResult ?? null,
    analyserError: firstExclusionError(exclusions, 'analysis'),
    adapterError: firstExclusionError(exclusions, 'projection'),
  };
}

/**
 * Stabilise an array input's reference against its content: test doubles
 * rebuild their input arrays every render; this gate keeps the committed
 * reference while the content is shallowly unchanged.
 *
 * @typeParam T - The element type.
 * @param {ReadonlyArray<T>} value - The array input, freshly built per render.
 * @returns {ReadonlyArray<T>} The committed array reference for the current content.
 */
function useStableArray<T>(value: ReadonlyArray<T>): ReadonlyArray<T> {
  const [committed, setCommitted] = useState<ReadonlyArray<T>>(value);
  const isSameContent =
    committed.length === value.length &&
    committed.every((entry, index) => entry === value.at(index));
  const stable = isSameContent ? committed : value;
  if (stable !== committed) {
    setCommitted(stable);
  }
  return stable;
}

/**
 * Run the per-class analysis stage over the loaded selected classes.
 *
 * @remarks
 * The array inputs and the definition registry are content-stabilised, so the
 * analysis memo re-runs only when an input's content actually changes.
 *
 * @param {HeatmapsAnalysisInputs} inputs - The per-class analysis inputs.
 * @returns {HeatmapsAnalysisResult} The analysed-class entries and the
 *   transitional single-class clamped results.
 */
export function useHeatmapsAnalysis(inputs: HeatmapsAnalysisInputs): HeatmapsAnalysisResult {
  const {
    classIds,
    queryResults,
    deferredClassIds,
    deferredDefinitionKeys,
    assignmentDefinitionPartials,
    adpDatasetState,
  } = inputs;

  // Content-stabilised deferred inputs: the doubles rebuild these arrays every
  // render, so the analysis memo keys on their committed references.
  const stableDeferredClassIds = useStableArray(deferredClassIds);
  const stableDeferredDefinitionKeys = useStableArray(deferredDefinitionKeys);

  // Content-stabilised per-class read states (see the module JSDoc): the
  // analysis memo keys on this reference while every class's document, read
  // flags and error are unchanged.
  const [committedReadStates, setCommittedReadStates] =
    useState<ReadonlyArray<HeatmapsClassReadState> | null>(null);
  const derivedReadStates = useMemo<ReadonlyArray<HeatmapsClassReadState>>(
    () => deriveClassReadStates(classIds, queryResults),
    [classIds, queryResults]
  );
  const classReadStates =
    committedReadStates !== null && areClassReadStatesEqual(committedReadStates, derivedReadStates)
      ? committedReadStates
      : derivedReadStates;
  if (classReadStates !== committedReadStates) {
    setCommittedReadStates(classReadStates);
  }

  // The definition registry is content-stabilised because the warm-up dataset
  // doubles rebuild a deep-equal registry object on every render (production
  // React Query already structural-shares `adpQuery.data`): the analysis memo
  // must not re-run — and re-invoke `analyse()` — while the registry is
  // deep-equal; identical references short-circuit inside `replaceEqualDeep`.
  const [committedPartials, setCommittedPartials] =
    useState<AssignmentDefinitionPartialsResponse | null>(null);
  const stableDefinitionPartials = replaceEqualDeep(
    committedPartials,
    assignmentDefinitionPartials
  );
  if (stableDefinitionPartials !== committedPartials) {
    setCommittedPartials(stableDefinitionPartials);
  }

  // The dataset trust gate reads the dataset state's primitive fields, so the
  // memo does not depend on the dataset-state object identity (rebuilt per
  // render by the dataset hook).
  const hasUsableDataset = hasUsableDefinitionDataset(adpDatasetState);

  const { analysed, exclusions } = useMemo<{
    analysed: ReadonlyArray<AnalysedClassWithProjection>;
    exclusions: ReadonlyArray<HeatmapsAnalysisExclusion>;
  }>(() => {
    return analyseDeferredClasses({
      classReadStates,
      deferredClassIds: stableDeferredClassIds,
      deferredDefinitionKeys: stableDeferredDefinitionKeys,
      assignmentDefinitionPartials: stableDefinitionPartials,
      hasUsableDataset,
    });
  }, [
    classReadStates,
    stableDeferredClassIds,
    stableDeferredDefinitionKeys,
    stableDefinitionPartials,
    hasUsableDataset,
  ]);

  // TRANSITIONAL (Section 4): single-class render clamp — the facade renders
  // only the first analysed class's projections through the existing
  // single-class merge; Section 5's multi-class merge removes this clamp. The
  // returned derivation is memoised on the analysis result so a bare rerender
  // returns the same array and entry objects, keeping consumers' downstream
  // memos referentially stable.
  const analysedClasses = useMemo<readonly AnalysedHeatmapsClass[]>(
    () => analysed.map(({ classFull, averagingResult }) => ({ classFull, averagingResult })),
    [analysed]
  );

  const firstAnalysedAssignmentIds = useMemo<readonly string[]>(
    () => analysed.at(0)?.selectedAssignmentIds ?? EMPTY_ASSIGNMENT_IDS,
    [analysed]
  );

  const clamp = deriveFirstClassClamp(analysed, exclusions);

  return {
    analysedClasses,
    exclusions,
    analyserResult: clamp.analyserResult,
    mergedResult: clamp.mergedResult,
    analyserError: clamp.analyserError,
    adapterError: clamp.adapterError,
    firstAnalysedAssignmentIds,
  };
}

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
 * **Multi-class merge.** `mergeClassHeatmaps` merges every analysed projection
 * into the multi-class `mergedResult`. The surface state derives blocking errors
 * from the settled `exclusions`, and the multi-class page post-analysis wrapper
 * consumes `analysedClasses`. The first-analysed `analyserResult` and the
 * first-of-kind error scalars are convenience values retained for their spec
 * pins with no production consumer.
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
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import { mergeClassHeatmaps } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { PageDatasetState } from '@/hooks/usePageDataset/usePageDataset';
import { logPipelineError, runHeatmapsClassPipeline } from './heatmapsPipeline';
import { buildAssignmentIdsByClassId } from './heatmapsPreviewQueries';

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
  /** The first analysed class's averaging result; a first-analysed convenience retained for its spec pins. */
  analyserResult: AveragingResult | null;
  /** The merged multi-class heatmap built from every analysed projection; null when nothing is analysed. */
  mergedResult: MergedHeatmapResult | null;
  /**
   * The first analysis-kind exclusion's error, derived from `exclusions`.
   * @remarks The multi-class surface state derives blocking errors from `exclusions`,
   * leaving this scalar without a production consumer; it is retained only by the
   * hook's spec pins.
   */
  analyserError: Error | null;
  /**
   * The first projection-kind exclusion's error, derived from `exclusions`.
   * @remarks The multi-class surface state derives blocking errors from `exclusions`,
   * leaving this scalar without a production consumer; it is retained only by the
   * hook's spec pins.
   */
  adapterError: Error | null;
}>;

/** One class's read state, classified per render from its query result. */
type HeatmapsClassReadState = Readonly<{
  classId: string;
  classFull: ClassFull | null;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
}>;

/** An analysed class with the per-class projection the multi-class merge consumes. */
type AnalysedClassWithProjection = Readonly<{
  classFull: ClassFull;
  averagingResult: AveragingResult;
  /** The class's projection; nullable to match the pipeline outcome type. */
  classProjection: ClassHeatmapProjection | null;
}>;

/** One class's outcome from the per-class stage loop. */
type ClassStageOutcome =
  | { readonly status: 'skip' }
  | { readonly status: 'analysed'; readonly analysed: AnalysedClassWithProjection }
  | { readonly status: 'excluded'; readonly exclusion: HeatmapsAnalysisExclusion };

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
 * @param {readonly string[]} selectedAssignmentIds - The class's precomputed
 *   selected assignment instance IDs (expanded once for all loaded classes).
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - The definition registry.
 * @returns {ClassStageOutcome} The class's stage outcome.
 */
function classifyClassStage(
  classId: string,
  readState: HeatmapsClassReadState,
  selectedAssignmentIds: readonly string[],
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse
): ClassStageOutcome {
  if (readState.isPending) {
    return { status: 'skip' };
  }
  if (readState.isError || readState.classFull === null) {
    const error = readState.error ?? new Error(`Class ${classId} resolved with no document`);
    return {
      status: 'excluded',
      exclusion: { classId, kind: 'load', error },
    };
  }
  const classFull = readState.classFull;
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
        classProjection: outcome.classProjection,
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

  const deferredClassIdSet = new Set(deferredClassIds);
  // Expand the deferred definitions once over every loaded class, grouped by class.
  const loadedClassDocuments: Array<{ classId: string; classFull: ClassFull }> = [];
  classReadStates.forEach((readState) => {
    if (readState.classFull !== null) {
      loadedClassDocuments.push({ classId: readState.classId, classFull: readState.classFull });
    }
  });
  const assignmentIdsByClassId = buildAssignmentIdsByClassId(
    deferredDefinitionKeys,
    loadedClassDocuments
  );

  classReadStates.forEach((readState) => {
    const classId = readState.classId;
    if (!deferredClassIdSet.has(classId)) {
      return;
    }
    const outcome = classifyClassStage(
      classId,
      readState,
      assignmentIdsByClassId.get(classId) ?? [],
      assignmentDefinitionPartials
    );
    if (outcome.status === 'analysed') {
      analysed.push(outcome.analysed);
    } else if (outcome.status === 'excluded') {
      // The synthesised no-document error is logged once here; real query
      // rejections are already logged by the transport.
      if (outcome.exclusion.kind === 'load' && readState.error === null) {
        logPipelineError('useHeatmapsAnalysis.analyseDeferredClasses', outcome.exclusion.error, {
          classId,
        });
      }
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
 * @returns {HeatmapsAnalysisResult} The analysed-class entries, the settled
 *   exclusions and the first-analysed `analyserResult` convenience.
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

  // The multi-class merge below owns the render path's `mergedResult`, and the
  // multi-class surface state derives blocking errors from `exclusions`. The
  // multi-class page post-analysis wrapper consumes `analysedClasses`; the
  // first-analysed `analyserResult` and the first-of-kind error scalars are
  // convenience values retained for their spec pins with no production
  // consumer. Derived fields are memoised on the analysis result.
  const analysedClasses = useMemo<readonly AnalysedHeatmapsClass[]>(
    () => analysed.map(({ classFull, averagingResult }) => ({ classFull, averagingResult })),
    [analysed]
  );

  // Multi-class merge (Section 5): every analysed projection, in selected-class
  // order, merged into one `MergedHeatmapResult`. The deferred selection's
  // length is `selectedClassCount`, because it counts excluded and zero-instance
  // classes too. The pipeline reports a missing step payload as an exclusion, so
  // the null filter only narrows the outcome type for the merge.
  const mergedResult = useMemo<MergedHeatmapResult | null>(() => {
    const definedProjections = analysed.flatMap((entry) =>
      entry.classProjection === null ? [] : [entry.classProjection]
    );
    if (definedProjections.length === 0) {
      return null;
    }
    return mergeClassHeatmaps(definedProjections, stableDeferredClassIds.length);
  }, [analysed, stableDeferredClassIds]);

  const firstAnalysedClass = analysed.at(0);
  return {
    analysedClasses,
    exclusions,
    analyserResult: firstAnalysedClass?.averagingResult ?? null,
    mergedResult,
    analyserError: firstExclusionError(exclusions, 'analysis'),
    adapterError: firstExclusionError(exclusions, 'projection'),
  };
}

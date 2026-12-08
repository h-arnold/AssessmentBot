/**
 * Orchestration hook for the standalone Heatmaps surface.
 *
 * @remarks
 * Mirrors `useClassPageData`'s pipeline — warm-up selector datasets, one class
 * query per selected class, synchronous averaging analysis over input-shaped
 * assignments, merged adapter projection, per-instance preview queries, merged
 * lookup/status assembly, discriminated surface state, and a refresh entry
 * point — WITHOUT importing `features/classPage/**` (permanent dependency rule).
 *
 * The heavy lifting is delegated to feature-local helpers (separate modules keep
 * this facade below the 500-LOC module-size gate, per
 * `docs/developer/frontend/frontend-architecture.md`):
 *
 * - `heatmapsSurfaceState.ts` — pure surface-state / blocking-error derivation.
 * - `heatmapsPipeline.ts` — analyser + merged-adapter pipeline with boundary diagnostics.
 * - `assembleMergedPreviewData.ts` — merged preview lookup / status assembly.
 * - `useHeatmapsSelectionModel` — selection state/dispatch (backed by the pure
 *   `selectionCascade` reducer), option derivation and definition expansion.
 * - `useHeatmapsClassQueries` — the per-class query seam: one `useQueries`
 *   entry per selected class plus the loaded/failed class sets. It replaces
 *   the former single-class `classFullQuery` fetch.
 *
 * **Per-class queries.** Every selected class gets one `getABClass` query keyed
 * `queryKeys.abClass(classId)`; removing a class stops only that query. The
 * loaded set is the classes whose query currently holds a document (cached data
 * retained across a rejected refetch included). `classFull` is derived from the
 * first loaded document and serves the one-class title and summary paths — it
 * is never a second source of truth. A still-selected class settling with no
 * document fires `onLoadedSetShrink`, bound to the selection model's
 * `pruneToAvailable`, so topic/definition selections prune against the
 * shrunken loaded set; until the partial-class failure work lands, a failed
 * class is otherwise omitted from the analysis rows without notification and
 * without a blocking taxonomy of its own.
 *
 * **Analyser input shaping.** `classes` is passed as the analysed `ClassFull`
 * with its `assignments` replaced by the expanded instance assignment IDs (the
 * selected definitions' instances in that class), and `filter.classIds` carries
 * only that class. The analyser ignores `filter.classIds` and its definition-key
 * filters would wrongly include sibling instances, so input shaping owns scoping
 * (no `topicKeys` / `assignmentDefinitionKeys` filters). The analyser call is
 * wrapped in try/catch so schema drift fails safe as a blocking error.
 *
 * **Deferred derivation.** The urgent `selection` drives the controls, option
 * lists and both `useQueries` lists so fetches start immediately. A deferred
 * copy (`useDeferredValue`) drives `shouldRunHeatmapsPipeline`,
 * `runHeatmapsPipeline`, merged-preview assembly, the table's `heatmapResult`
 * and the selection-summary cards, so the pipeline stays on its committed
 * result — with stable references — while React recomputes at interruptible
 * priority. The pipeline runs for the first deferred class only, fed that
 * class's loaded document: a loaded class is analysed only when it belongs to
 * the deferred selection, so a cached-class switch during the lag cannot pair
 * mismatched inputs.
 *
 * **Per-instance preview queries.** One `useQueries` call over the urgent
 * expanded `(classId, assignmentId)` instances across every loaded class keeps
 * the dynamic list inside the rules-of-hooks invariant. The `combine` output is
 * referentially stable (React Query's `replaceEqualDeep`), and the assembly
 * keys on a deferred copy of it, so the urgent render never rebuilds the
 * expensive merged lookup. Pairing is by `assignmentId`; a deferred-selected
 * instance with no matching result yet is synthesised as a pending input by
 * `buildPreviewInputsByAssignmentId`, so `assembleMergedPreviewData`'s
 * missing-input throw stays the fail-loud invariant.
 */

import { useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { useQueries, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import { getAssignmentQueryOptions } from '@/query/sharedQueries';
import { usePageDataset } from '@/hooks/usePageDataset/usePageDataset';
import { toError } from '@/errors/normaliseUnknownError';
import { usePagePostAnalysisTasks } from '@/hooks/usePagePostAnalysisTasks';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassPartial } from '@/services/googleClassrooms/classPartialsService';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { SelectionState } from './selectionCascade';
import {
  expandDefinitionAssignmentIds,
  getFirstSelectedClassId,
  useHeatmapsSelectionModel,
  useHeatmapsSelectionState,
  type HeatmapsSelectionOption,
} from './useHeatmapsSelectionModel';
import {
  assembleMergedPreviewData,
  type MergedPreviewAssemblyResult,
} from './assembleMergedPreviewData';
import {
  buildPreviewInputsByAssignmentId,
  expandDefinitionPreviewInstances,
  type AssignmentPreviewCombined,
} from './heatmapsPreviewQueries';
import {
  shouldRunHeatmapsPipeline,
  runHeatmapsPipeline,
  logPipelineError,
} from './heatmapsPipeline';
import { type HeatmapsPageError, type HeatmapsSurfaceState } from './heatmapsSurfaceState';
import { useHeatmapsClassQueries } from './useHeatmapsClassQueries';
import {
  isHeatmapsRefreshing,
  computeFirstSelectedClassSurfaceState,
} from './useHeatmapsPageData.helpers';

export type { HeatmapsPageError, HeatmapsSurfaceState } from './heatmapsSurfaceState';

/** Complete typed return value of {@link useHeatmapsPageData}. */
export type HeatmapsPageData = Readonly<{
  /** Current selection state (classIds / topicKeys / definitionKeys). */
  selection: SelectionState;
  /** Class options derived by the selection model from the warm-up class partials. */
  classOptions: readonly HeatmapsSelectionOption[];
  /** Topic options derived by the selection model from the loaded selected classes. */
  topicOptions: readonly HeatmapsSelectionOption[];
  /** Definition options derived by the selection model, narrowed by the active topics. */
  definitionOptions: readonly HeatmapsSelectionOption[];
  /** Warm-up assignment-definition partials dataset; null until ready. */
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null;
  /** The first loaded class document; null while no selected class has loaded. */
  classFull: ClassFull | null;
  /** Loaded documents per selected class, in selected-class order (loaded classes only). */
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  /** IDs of the selected classes whose query currently holds a document, in selected-class order. */
  loadedClassIds: readonly string[];
  /** IDs of the selected classes settled with no document, in selected-class order. */
  failedClassIds: readonly string[];
  /** The deferred selection's class IDs, lagging the urgent selection by the deferral. */
  deferredClassIds: readonly string[];
  /** Derived analyser result — non-null only when `surfaceState.status === 'ready'`. */
  analyserResult: AveragingResult | null;
  /** Derived merged adapter result — non-null only when `surfaceState.status === 'ready'`. */
  mergedResult: MergedHeatmapResult | null;
  /** Merged preview lookup + status map — non-null only when `surfaceState.status === 'ready'`. */
  mergedPreview: MergedPreviewAssemblyResult | null;
  /** The structured error (null when not blocking). */
  error: HeatmapsPageError | null;
  /** Combined surface state — a discriminated union (`loading` | `blocking` | `ready`). */
  surfaceState: HeatmapsSurfaceState;
  /** Select the classes; atomically cascades topics and definitions via the selection model. */
  selectClasses: (classIds: readonly string[]) => void;
  /** Change the active topic set (narrows the definitions via the selection model). */
  changeTopics: (topicKeys: readonly string[]) => void;
  /** Change the selected definitions; instances are expanded from the loaded classes. */
  changeDefinitions: (definitionKeys: readonly string[]) => void;
  /** `true` while owned queries fetch or the deferred pipeline inputs lag the selection (accessible busy semantics). */
  isRefreshing: boolean;
  /** Manual refresh: re-runs every class query + ADP dataset + enabled assignment queries. */
  refetch: () => void;
}>;

/**
 * Data orchestrator hook for the standalone Heatmaps surface.
 *
 * @returns {HeatmapsPageData} Typed data result with surface state and selection actions.
 */
export function useHeatmapsPageData(): HeatmapsPageData {
  // -----------------------------------------------------------------------
  // 0. Selection state (owned by the selection model, no auto-selections)
  // -----------------------------------------------------------------------

  const { selection, dispatch: dispatchSelection } = useHeatmapsSelectionState();

  // The urgent value drives the controls, option lists and query lists. This
  // deferred copy drives every expensive derivation (see the module JSDoc).
  const deferredSelection: SelectionState = useDeferredValue(selection);

  // -----------------------------------------------------------------------
  // 1. Warm-up selector datasets (fail-closed semantics)
  // -----------------------------------------------------------------------

  const { query: classPartialsQuery } = usePageDataset<ClassPartial[]>('classPartials');
  const { query: adpQuery, datasetState: adpDatasetState } =
    usePageDataset<AssignmentDefinitionPartialsResponse>('assignmentDefinitionPartials');

  const classPartials = (classPartialsQuery.data ?? null) as ClassPartial[] | null;
  const assignmentDefinitionPartials = (adpQuery.data ??
    null) as AssignmentDefinitionPartialsResponse | null;

  // -----------------------------------------------------------------------
  // 2. Per-class queries — one getABClass entry per selected class
  // -----------------------------------------------------------------------

  // The urgent selection drives the query list, so a newly selected class's
  // document starts loading immediately. The shrink callback is deferred
  // through a request flag: the query seam's effect fires during a commit
  // before the selection model (instantiated below, from these queries'
  // loaded documents) exists, so the flag is consumed by the effect below the
  // model, which dispatches that render's `pruneToAvailable` — the prune must
  // see the post-shrink availability map, not the previous commit's.
  const hasPendingLoadedSetShrinkRef = useRef(false);
  const onLoadedSetShrink = useCallback((): void => {
    hasPendingLoadedSetShrinkRef.current = true;
  }, []);
  const classQueries = useHeatmapsClassQueries(selection.classIds, onLoadedSetShrink);
  const { classDocuments, loadedClassIds, failedClassIds, queryResults } = classQueries;

  // The first loaded document serves the one-class title and summary paths;
  // it is a derivation of the loaded set, never a second source of truth.
  const classFull: ClassFull | null = classDocuments[0]?.classFull ?? null;

  // -----------------------------------------------------------------------
  // 2b. Selection model — availability, options and definition expansion
  // -----------------------------------------------------------------------

  const loadedClasses = useMemo<ReadonlyArray<ClassFull>>(
    () => classDocuments.map((entry) => entry.classFull),
    [classDocuments]
  );
  const selectionModel = useHeatmapsSelectionModel({
    selection,
    dispatch: dispatchSelection,
    classPartials,
    assignmentDefinitionPartials,
    loadedClasses,
  });

  // Consume a pending loaded-set shrink (see the query-seam wiring above): this
  // effect runs after the query seam's shrink effect in the same commit, so the
  // prune dispatches against this render's already-shrunken availability map.
  useEffect(() => {
    if (!hasPendingLoadedSetShrinkRef.current) {
      return;
    }
    hasPendingLoadedSetShrinkRef.current = false;
    selectionModel.pruneToAvailable();
  });

  // -----------------------------------------------------------------------
  // 3. Pipeline guard — dataset trust check BEFORE running analyser/adapter
  // -----------------------------------------------------------------------

  // The pipeline runs for the first deferred class only (per-class invocation
  // lands with the analysis-pipeline work), fed that class's loaded document.
  // Resolving the document by the deferred class ID is the cached-class-switch
  // pairing guard: a loaded class from a newer selection is never paired with
  // the previous selection's deferred assignment IDs. An empty selection never
  // matches, so no separate null guard is needed.
  const deferredClassId = getFirstSelectedClassId(deferredSelection.classIds);
  const deferredPipelineClassFull = useMemo<ClassFull | null>(() => classDocuments.find((entry) => entry.classId === deferredClassId)?.classFull ?? null, [classDocuments, deferredClassId]);

  // The deferred definition keys expand to the analysed class's instance IDs.
  const deferredExpandedAssignmentIds = useMemo<readonly string[]>(() => {
    return expandDefinitionAssignmentIds(
      deferredSelection.definitionKeys,
      deferredPipelineClassFull === null ? [] : [deferredPipelineClassFull]
    );
  }, [deferredSelection, deferredPipelineClassFull]);

  const shouldRunPipeline = useMemo<boolean>(() => {
    return shouldRunHeatmapsPipeline(
      deferredPipelineClassFull,
      deferredExpandedAssignmentIds,
      adpDatasetState,
      deferredClassId
    );
  }, [deferredPipelineClassFull, deferredExpandedAssignmentIds, adpDatasetState, deferredClassId]);

  // -----------------------------------------------------------------------
  // 4-5. Analyser + merged-adapter pipeline (synchronous, memoised)
  // -----------------------------------------------------------------------

  const [analyserResult, analyserError, mergedResult, adapterError] = useMemo<
    readonly [AveragingResult | null, Error | null, MergedHeatmapResult | null, Error | null]
  >(() => {
    return shouldRunPipeline
      ? runHeatmapsPipeline(
          deferredPipelineClassFull,
          assignmentDefinitionPartials,
          deferredClassId,
          deferredExpandedAssignmentIds
        )
      : [null, null, null, null];
  }, [
    shouldRunPipeline,
    deferredPipelineClassFull,
    assignmentDefinitionPartials,
    deferredClassId,
    deferredExpandedAssignmentIds,
  ]);

  // -----------------------------------------------------------------------
  // 6. Per-instance preview queries (enablement keyed to the urgent selection)
  // -----------------------------------------------------------------------

  // Preview queries are driven through `useQueries` (a single hook call over the
  // urgent expanded (classId, assignmentId) instances across every loaded class) so
  // the dynamic list never violates the React rules-of-hooks invariant that
  // `useQuery` must not be called inside a loop.
  //
  // The `combine` callback projects each per-assignment `UseQueryResult` into the minimal
  // `AssignmentPreviewResult` payload the merged-preview assembly actually consumes. React Query
  // applies `replaceEqualDeep` structural sharing to the combined value, so `previewResults` is
  // referentially stable when the underlying query data and status are deep-equal. The
  // merged-preview assembly keys on a deferred copy of `previewResults` (plus the deferred
  // pipeline inputs) rather than the urgent combined value, so the urgent render never rebuilds
  // the expensive merged-lookup Map. The raw `UseQueryResult`s stay urgent and are surfaced (under
  // `rawResults`) for `refetch` / busy derivation.
  const expandedPreviewInstances = useMemo<readonly { classId: string; assignmentId: string }[]>(
    () => expandDefinitionPreviewInstances(selection.definitionKeys, classDocuments),
    [selection.definitionKeys, classDocuments]
  );

  const assignmentPreviewCombined: AssignmentPreviewCombined = useQueries({
    queries: expandedPreviewInstances.map(
      (instance): UseQueryOptions<AssignmentFull | null, Error> => {
        return getAssignmentQueryOptions(
          instance.classId,
          instance.assignmentId
        ) as unknown as UseQueryOptions<AssignmentFull | null, Error>;
      }
    ),
    combine: (
      results: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>
    ): AssignmentPreviewCombined => {
      return {
        previewResults: results.map((result, index: number) => {
          return {
            assignmentId: expandedPreviewInstances[index].assignmentId,
            isPending: result.isPending,
            isError: result.isError,
            data: result.data ?? null,
          };
        }),
        rawResults: results,
      };
    },
  });

  // The urgent preview results above start fetches immediately, but the expensive
  // merged-preview assembly must not rebuild on the urgent render. A deferred copy
  // lets that assembly depend only on deferred inputs; pairing is by `assignmentId`,
  // so a deferred assignment with no matching result yet is synthesised as
  // pending by `buildPreviewInputsByAssignmentId`.
  const deferredPreviewResults = useDeferredValue(assignmentPreviewCombined.previewResults);

  // -----------------------------------------------------------------------
  // 7. Merged preview lookup + status assembly
  // -----------------------------------------------------------------------

  // Assemble the merged preview lookup + status map from deferred inputs only, so
  // the urgent render never rebuilds the expensive O(m·S·I) lookup. Pairing is by
  // `assignmentId` against the deferred preview results; a deferred assignment with
  // no matching result is synthesised as pending by `buildPreviewInputsByAssignmentId`,
  // so assembly's missing-input throw stays a wiring-regression invariant rather
  // than a removal-during-lag failure.
  // `buildCellPreviewLookup` fails fast (throws) when an `AssignmentFull` is missing
  // `assignmentDefinition`; that throw is caught here, logged, and surfaced as the
  // feature's `adapterError` branch rather than escaping to the app-level error
  // boundary. `buildCellPreviewLookup`'s throw is intentionally preserved (fail-fast
  // discipline); only the boundary catches.
  const { mergedPreview, assemblyError } = useMemo<{
    mergedPreview: MergedPreviewAssemblyResult | null;
    assemblyError: Error | null;
  }>(() => {
    if (mergedResult === null) {
      return { mergedPreview: null, assemblyError: null };
    }
    try {
      const inputs = buildPreviewInputsByAssignmentId(
        deferredExpandedAssignmentIds,
        deferredPreviewResults
      );
      return {
        mergedPreview: assembleMergedPreviewData(inputs, mergedResult.taskColumns),
        assemblyError: null,
      };
    } catch (error: unknown) {
      logPipelineError('useHeatmapsPageData.assembleMergedPreviewData', error, {
        classId: deferredClassId,
      });
      return { mergedPreview: null, assemblyError: toError(error) };
    }
  }, [mergedResult, deferredExpandedAssignmentIds, deferredPreviewResults, deferredClassId]);

  // -----------------------------------------------------------------------
  // 8. Surface state — error precedence, then loading, then ready
  // -----------------------------------------------------------------------

  // The assembly invariant throw is surfaced as the feature's `adapterError` blocking
  // branch, taking precedence over any empty analyser error when both are absent.
  const effectiveAdapterError: Error | null = assemblyError ?? adapterError;

  // The surface state keeps its single-class inputs, fed the first selected class
  // and that class's query state — except the pending input, which is true when ANY
  // selected class is pending so no partial table renders mid-load. The first
  // selected class's query result is index-aligned with its class ID (both come
  // from the same list), and is absent when no class is selected.
  const firstSelectedClassId = getFirstSelectedClassId(selection.classIds);
  const firstSelectedClassQuery = queryResults[0];
  const isAnySelectedClassPending = queryResults.some((result) => result.isPending);

  const surfaceState: HeatmapsSurfaceState = useMemo<HeatmapsSurfaceState>(() => {
    return computeFirstSelectedClassSurfaceState(
      firstSelectedClassId,
      firstSelectedClassQuery,
      isAnySelectedClassPending,
      adpDatasetState,
      analyserError,
      effectiveAdapterError
    );
  }, [
    firstSelectedClassId,
    firstSelectedClassQuery,
    isAnySelectedClassPending,
    adpDatasetState,
    analyserError,
    effectiveAdapterError,
  ]);

  const error: HeatmapsPageError | null =
    surfaceState.status === 'blocking' ? surfaceState.error : null;

  // The post-analysis binding consumes the deferred pipeline values so its work
  // trails the selection by the deferral lag and coalesces under rapid changes.
  usePagePostAnalysisTasks(
    surfaceState.status,
    deferredPipelineClassFull,
    assignmentDefinitionPartials,
    analyserResult,
    deferredClassId
  );

  // -----------------------------------------------------------------------
  // 9. Refresh — re-run every class query, the ADP dataset, and enabled assignment queries
  // -----------------------------------------------------------------------

  // Busy also covers the deferral lag itself: the pipeline's inputs are the
  // deferred class selection and its expanded instance IDs, so a recompute with
  // no in-flight fetch still counts as a refresh. Topic-only changes do not
  // feed the pipeline and so do not flash.
  const isRefreshing: boolean = isHeatmapsRefreshing(
    classQueries.isFetching,
    adpQuery,
    assignmentPreviewCombined.rawResults,
    selection,
    deferredSelection
  );

  // Retry handler: unconditionally re-runs all three owned query families. This is
  // an intentional simplicity/precision trade-off — retrying all families is always
  // sufficient to recover the failed input, and scoping the refetch to only the
  // failed family was considered but rejected as not worth the added state-mapping
  // complexity (the failed input is always included by the broader retry).
  const refetch = useCallback((): void => {
    classQueries.refetch();
    adpQuery.refetch();
    assignmentPreviewCombined.rawResults.forEach(
      (query: UseQueryResult<AssignmentFull | null, Error>) => query.refetch()
    );
  }, [classQueries, adpQuery, assignmentPreviewCombined]);

  // -----------------------------------------------------------------------
  // Return
  // -----------------------------------------------------------------------

  return {
    selection,
    classOptions: selectionModel.classOptions,
    topicOptions: selectionModel.topicOptions,
    definitionOptions: selectionModel.definitionOptions,
    assignmentDefinitionPartials,
    classFull,
    classDocuments,
    loadedClassIds,
    failedClassIds,
    deferredClassIds: deferredSelection.classIds,
    analyserResult,
    mergedResult,
    mergedPreview,
    error,
    surfaceState,
    selectClasses: selectionModel.selectClasses,
    changeTopics: selectionModel.changeTopics,
    changeDefinitions: selectionModel.changeDefinitions,
    isRefreshing,
    refetch,
  };
}

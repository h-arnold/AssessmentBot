/**
 * Orchestration hook for the standalone Heatmaps surface.
 *
 * @remarks
 * Mirrors `useClassPageData`'s pipeline — warm-up selector datasets, per-class
 * query on selection, synchronous averaging analysis over input-shaped
 * assignments, merged adapter projection, per-selected-assignment preview queries,
 * merged lookup/status assembly, discriminated surface state, and a refresh entry
 * point — WITHOUT importing `features/classPage/**` (permanent dependency rule).
 *
 * The heavy lifting is delegated to feature-local helpers (kept in separate modules
 * to honour the 500-LOC module-size gate
 * (per `docs/developer/frontend/frontend-architecture.md`)):
 *
 * - `heatmapsSurfaceState.ts` — pure surface-state / blocking-error derivation.
 * - `heatmapsPipeline.ts` — synchronous analyser + merged-adapter pipeline
 *   with boundary diagnostics.
 * - `assembleMergedPreviewData.ts` — merged preview lookup / status assembly.
 * - `useHeatmapsSelectionModel` — selection state/dispatch (backed by the pure
 *   `selectionCascade` reducer), option derivation and definition expansion.
 *
 * TRANSITIONAL single-class scope: until the per-class query and analysis seams
 * (`useHeatmapsClassQueries` / `useHeatmapsAnalysis`) replace them, only the first
 * selected class is fetched, the pipeline and preview queries run for that class's
 * expanded instances, and `mergedResult` is still the single-class merge.
 *
 * Nullability contract (parity with `useClassPageData`): `analyserResult`,
 * `mergedResult`, and `mergedPreview` are non-null only when
 * `surfaceState.status === 'ready'` AND a class with selections is present. The page
 * must branch on `surfaceState.status` before reading them.
 *
 * **Analyser input shaping.** `classes` is passed as the single selected `ClassFull`
 * with its `assignments` replaced by the *expanded instance assignment IDs* (the
 * selected definitions' instances in the loaded class), and `filter.classIds`
 * carries only the selected class. The analyser ignores `filter.classIds` and its
 * definition-key filters would wrongly include sibling instances, so input shaping
 * owns scoping (no `topicKeys` / `assignmentDefinitionKeys` filters). The analyser
 * call is wrapped in try/catch so any schema drift fails safe as a blocking error.
 *
 * **Memoisation.** The analyser/adapter pipeline memo key includes the deferred
 * selection's expanded instance IDs and first selected class, as well as `classFull`
 * and `assignmentDefinitionPartials`. Both feed the analyser input, so omitting
 * either would reuse stale results when the selection changes without `classFull`
 * changing (the staleness-guard analogue of `useClassPageData`'s class-in-key note).
 *
 * **Deferred derivation.** The urgent `selection` drives the selector controls,
 * option lists and the per-instance `useQueries` list so fetches start
 * immediately. A deferred copy of the whole selection (`useDeferredValue`) drives
 * `shouldRunHeatmapsPipeline`, `runHeatmapsPipeline`, merged-preview assembly, the
 * table's `heatmapResult` and (through `mergedResult`) the selection-summary cards.
 * The pipeline therefore stays on its committed result — with stable references —
 * while React recomputes at interruptible priority. The gate additionally requires
 * the loaded class to match the deferred selection's first class, so a cached-class
 * switch during the lag cannot pair mismatched inputs.
 *
 * **Per-instance preview queries.** Enabled only for urgently selected
 * definitions' expanded instances. They are driven through `useQueries` (a single
 * hook call over the expanded instance-ID list) so the dynamic list of queries
 * never violates the React rules-of-hooks invariant that `useQuery` must not be
 * called inside a loop. A deferred copy of the preview results is paired to the
 * deferred instance IDs by `assignmentId` (a Map), never by array index across two
 * different selections; keying the assembly on that deferred copy keeps the urgent
 * render from rebuilding the expensive merged lookup. A deferred-selected instance
 * with no matching result yet is synthesised as a pending input by
 * `buildPreviewInputsByAssignmentId`, so assembly never sees a missing input and
 * `assembleMergedPreviewData`'s missing-input throw stays the fail-loud invariant.
 */

import { useCallback, useDeferredValue, useMemo } from 'react';
import {
  useQueries,
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { getABClassQueryOptions, getAssignmentQueryOptions } from '@/query/sharedQueries';
import { queryKeys } from '@/query/queryKeys';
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
  areStringArraysEqual,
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
  buildDisabledQueryOptions,
  buildPreviewInputsByAssignmentId,
  type AssignmentPreviewCombined,
} from './heatmapsPreviewQueries';
import {
  shouldRunHeatmapsPipeline,
  runHeatmapsPipeline,
  logPipelineError,
} from './heatmapsPipeline';
import {
  computeHeatmapsSurfaceState,
  type HeatmapsPageError,
  type HeatmapsSurfaceState,
} from './heatmapsSurfaceState';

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
  /** Raw per-class query data (null when no class selected / pending / errored). */
  classFull: ClassFull | null;
  /** The full `useQuery` result for the per-class query (for refetch, status). */
  classFullQuery: UseQueryResult<ClassFull | null, Error>;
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
  /** Change the selected definitions; instances are expanded from the loaded class. */
  changeDefinitions: (definitionKeys: readonly string[]) => void;
  /** `true` while owned queries fetch or the deferred pipeline inputs lag the selection (accessible busy semantics). */
  isRefreshing: boolean;
  /** Manual refresh: re-runs class query + ADP dataset + enabled assignment queries. */
  refetch: () => void;
}>;

/**
 * Derive the global refresh-busy signal from the owned query families.
 *
 * @param {UseQueryResult<ClassFull | null, Error>} classFullQuery - The per-class query.
 * @param {UseQueryResult<AssignmentDefinitionPartialsResponse>} adpQuery - The ADP dataset query.
 * @param {ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>} assignmentQueryResults - Per-assignment queries.
 * @returns {boolean} `true` while any owned query is fetching.
 */
function isAnyHeatmapQueryFetching(
  classFullQuery: UseQueryResult<ClassFull | null, Error>,
  adpQuery: UseQueryResult<AssignmentDefinitionPartialsResponse>,
  assignmentQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>
): boolean {
  return (
    classFullQuery.isFetching ||
    adpQuery.isFetching ||
    assignmentQueryResults.some((query) => query.isFetching)
  );
}

/**
 * Derive the global refresh-busy signal from the owned query families and the
 * deferral lag (topics filter options only, so topic-only changes do not flash).
 *
 * @param {UseQueryResult<ClassFull | null, Error>} classFullQuery - The per-class query.
 * @param {UseQueryResult<AssignmentDefinitionPartialsResponse>} adpQuery - The ADP dataset query.
 * @param {ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>} assignmentQueryResults - Per-assignment queries.
 * @param {SelectionState} urgent - The urgent selection state.
 * @param {SelectionState} deferred - The deferred selection state.
 * @returns {boolean} `true` while any owned query is fetching or the pipeline inputs lag.
 */
function isHeatmapsRefreshing(
  classFullQuery: UseQueryResult<ClassFull | null, Error>,
  adpQuery: UseQueryResult<AssignmentDefinitionPartialsResponse>,
  assignmentQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>,
  urgent: SelectionState,
  deferred: SelectionState
): boolean {
  return (
    isAnyHeatmapQueryFetching(classFullQuery, adpQuery, assignmentQueryResults) ||
    !areStringArraysEqual(urgent.classIds, deferred.classIds) ||
    !areStringArraysEqual(urgent.definitionKeys, deferred.definitionKeys)
  );
}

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

  // TRANSITIONAL: only `classIds[0]`'s document is fetched; other selected classes
  // stay in state, unfetched. The per-class query seam (`useHeatmapsClassQueries`)
  // replaces this.
  const selectedClassId = getFirstSelectedClassId(selection.classIds);

  // The urgent value drives the controls, option lists and per-instance
  // fetches. This deferred copy drives every expensive derivation (see the
  // module JSDoc).
  const deferredSelection: SelectionState = useDeferredValue(selection);
  const deferredClassId = getFirstSelectedClassId(deferredSelection.classIds);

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
  // 2. Per-class query — view-entry fetch via getABClass for `classIds[0]`
  // -----------------------------------------------------------------------

  const classQueryOptions: UseQueryOptions<ClassFull | null, Error> =
    selectedClassId === null
      ? buildDisabledQueryOptions<ClassFull | null>(queryKeys.abClass('__none__'))
      : (getABClassQueryOptions(selectedClassId) as unknown as UseQueryOptions<
          ClassFull | null,
          Error
        >);
  const classFullQuery: UseQueryResult<ClassFull | null, Error> = useQuery<ClassFull | null, Error>(
    classQueryOptions
  );
  const classFull: ClassFull | null = classFullQuery.data ?? null;

  // -----------------------------------------------------------------------
  // 2b. Selection model — availability, options and definition expansion
  // -----------------------------------------------------------------------

  // At most the one fetched document today; the per-class query work widens this.
  const loadedClasses = useMemo<ReadonlyArray<ClassFull>>(
    () => (classFull === null ? [] : [classFull]),
    [classFull]
  );
  const selectionModel = useHeatmapsSelectionModel({
    selection,
    dispatch: dispatchSelection,
    classPartials,
    assignmentDefinitionPartials,
    loadedClasses,
  });

  // -----------------------------------------------------------------------
  // 3. Pipeline guard — dataset trust check BEFORE running analyser/adapter
  // -----------------------------------------------------------------------

  // The deferred definition keys expand to the loaded class's instance IDs.
  const deferredExpandedAssignmentIds = useMemo<readonly string[]>(
    () => expandDefinitionAssignmentIds(deferredSelection.definitionKeys, loadedClasses),
    [deferredSelection, loadedClasses]
  );

  const shouldRunPipeline = useMemo<boolean>(
    () => {
      return shouldRunHeatmapsPipeline(
        classFull,
        deferredExpandedAssignmentIds,
        adpDatasetState,
        deferredClassId
      );
    },
    [classFull, deferredExpandedAssignmentIds, adpDatasetState, deferredClassId]
  );

  // -----------------------------------------------------------------------
  // 4-5. Analyser + merged-adapter pipeline (synchronous, memoised)
  // -----------------------------------------------------------------------

  const [analyserResult, analyserError, mergedResult, adapterError] = useMemo<
    readonly [AveragingResult | null, Error | null, MergedHeatmapResult | null, Error | null]
  >(() => {
    return shouldRunPipeline
      ? runHeatmapsPipeline(
          classFull,
          assignmentDefinitionPartials,
          deferredClassId,
          deferredExpandedAssignmentIds
        )
      : [null, null, null, null];
  }, [
    shouldRunPipeline,
    classFull,
    assignmentDefinitionPartials,
    deferredClassId,
    deferredExpandedAssignmentIds,
  ]);

  // -----------------------------------------------------------------------
  // 6. Per-selected-assignment preview queries (enablement keyed to the urgent selection)
  // -----------------------------------------------------------------------

  // Per-selected-assignment preview queries. They are driven through `useQueries` (a single
  // hook call over the urgent expanded instance IDs) so the dynamic list never violates
  // the React rules-of-hooks invariant that `useQuery` must not be called inside a loop.
  //
  // The `combine` callback projects each per-assignment `UseQueryResult` into the minimal
  // `AssignmentPreviewResult` payload the merged-preview assembly actually consumes. React Query
  // applies `replaceEqualDeep` structural sharing to the combined value, so `previewResults` is
  // referentially stable when the underlying query data and status are deep-equal. The
  // merged-preview assembly keys on a deferred copy of `previewResults` (plus the deferred
  // pipeline inputs) rather than the urgent combined value, so the urgent render never rebuilds
  // the expensive merged-lookup Map. The raw `UseQueryResult`s stay urgent and are surfaced (under
  // `rawResults`) for `refetch` / busy derivation.
  const assignmentPreviewCombined: AssignmentPreviewCombined = useQueries({
    queries: selectionModel.expandedAssignmentIds.map(
      (assignmentId: string): UseQueryOptions<AssignmentFull | null, Error> => {
        const options: UseQueryOptions<AssignmentFull | null, Error> =
          selectedClassId === null
            ? buildDisabledQueryOptions<AssignmentFull | null>(
                getAssignmentQueryOptions('__none__', assignmentId).queryKey
              )
            : (getAssignmentQueryOptions(
                classFull?.classId ?? selectedClassId,
                assignmentId
              ) as unknown as UseQueryOptions<AssignmentFull | null, Error>);
        return options;
      }
    ),
    combine: (
      results: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>
    ): AssignmentPreviewCombined => {
      return {
        previewResults: results.map((result, index: number) => {
          return {
            assignmentId: selectionModel.expandedAssignmentIds[index],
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
  // so a deferred-selected assignment with no matching result yet is synthesised as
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

  const surfaceState: HeatmapsSurfaceState = useMemo<HeatmapsSurfaceState>(() => {
    return computeHeatmapsSurfaceState(
      selectedClassId,
      classFull,
      classFullQuery.isSuccess,
      classFullQuery.isError,
      classFullQuery.error,
      classFullQuery.isPending,
      adpDatasetState,
      analyserError,
      effectiveAdapterError
    );
  }, [
    selectedClassId,
    classFull,
    classFullQuery.isSuccess,
    classFullQuery.isError,
    classFullQuery.error,
    classFullQuery.isPending,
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
    classFull,
    assignmentDefinitionPartials,
    analyserResult,
    deferredClassId
  );

  // -----------------------------------------------------------------------
  // 9. Refresh — re-run class query, ADP dataset, and enabled assignment queries
  // -----------------------------------------------------------------------

  // Busy also covers the deferral lag itself: the pipeline's inputs are the
  // deferred class selection and its expanded instance IDs, so a recompute with
  // no in-flight fetch still counts as a refresh. Topic-only changes do not
  // feed the pipeline and so do not flash.
  const isRefreshing: boolean = isHeatmapsRefreshing(
    classFullQuery,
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
    classFullQuery.refetch();
    adpQuery.refetch();
    assignmentPreviewCombined.rawResults.forEach(
      (query: UseQueryResult<AssignmentFull | null, Error>) => query.refetch()
    );
  }, [classFullQuery, adpQuery, assignmentPreviewCombined]);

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
    classFullQuery,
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

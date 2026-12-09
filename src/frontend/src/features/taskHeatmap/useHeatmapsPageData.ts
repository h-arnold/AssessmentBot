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
 * - `useHeatmapsAnalysis` — the per-class analysis stage: one analyser +
 *   merged-adapter run per loaded deferred class, with the per-class
 *   load/analysis/projection exclusion taxonomy and the analysed-class
 *   `{ classFull, averagingResult }` entries.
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
 * copy (`useDeferredValue`) drives `runHeatmapsPipeline`, merged-preview assembly, the
 * table's `heatmapResult` and the selection-summary cards, so the pipeline stays on its
 * committed result — with stable references — while React recomputes at interruptible
 * priority. The per-class analysis runs for every loaded class in the deferred
 * selection (owned by `useHeatmapsAnalysis`): a loaded class is analysed only
 * when it belongs to the deferred selection, so a cached-class switch during
 * the lag cannot pair mismatched inputs. Until Section 5's multi-class merge,
 * the render path consumes only the first analysed class's projections through
 * the existing single-class merge (transitional clamp).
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

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  replaceEqualDeep,
  useQueries,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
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
import { logPipelineError } from './heatmapsPipeline';
import { useHeatmapsAnalysis } from './useHeatmapsAnalysis';
import { type HeatmapsPageError, type HeatmapsSurfaceState } from './heatmapsSurfaceState';
import { useHeatmapsClassQueries } from './useHeatmapsClassQueries';
import {
  computeFirstAnalysedEntryFields,
  computeFirstLoadedClass,
  computeFirstSelectedClassSurfaceState,
  isHeatmapsRefreshing,
  type FirstAnalysedEntryFields,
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
  /** First analysed class's averaging result (transitional single-class clamp; Section 5's multi-class merge replaces it). */
  analyserResult: AveragingResult | null;
  /** First analysed class's merged projection (transitional single-class clamp; Section 5's multi-class merge replaces it). */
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
  const classFull: ClassFull | null = computeFirstLoadedClass(classDocuments);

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
  // 3-5. Per-class analysis pipeline (synchronous, memoised)
  // -----------------------------------------------------------------------

  // The per-class stage analyses every loaded class in the deferred selection,
  // each shaped to its own selected-definition instances under a one-class
  // `classes` array and one-class `classIds` filter, and classifies the
  // load / analysis / projection exclusions per class (owned by
  // `useHeatmapsAnalysis`). A loaded class outside the deferred selection is
  // the cached-class-switch guard's stale leftover and is not analysed.
  const {
    analysedClasses,
    analyserResult,
    mergedResult,
    analyserError,
    adapterError,
    firstAnalysedAssignmentIds,
  } = useHeatmapsAnalysis({
    classIds: selection.classIds,
    queryResults,
    deferredClassIds: deferredSelection.classIds,
    deferredDefinitionKeys: deferredSelection.definitionKeys,
    assignmentDefinitionPartials,
    adpDatasetState,
  });

  // TRANSITIONAL (Section 4): single-class render clamp. The multi-class merge
  // lands in Section 5; until then the surface renders only the first analysed
  // class's projections through the existing single-class merge, and the
  // post-analysis binding and merged-preview assembly are fed that one entry.
  // No other section may depend on this clamp. The derived fields are memoised
  // on the analysed-classes array, so a bare rerender keeps their identity and
  // the assembly memo below does not re-run. The expanded assignment IDs come
  // from the analysis stage's own deferred-selection stage, so the assembly's
  // inputs all move in one derivation stage.
  const firstAnalysed = useMemo<FirstAnalysedEntryFields>(
    () => computeFirstAnalysedEntryFields(analysedClasses),
    [analysedClasses]
  );
  const firstAnalysedClassId: string | null = firstAnalysed.classId;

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

  // The deferred preview results are content-stabilised because the warm-up
  // doubles rebuild a deep-equal combined payload on every render (production
  // React Query structural-shares combine output; this gate makes the hook
  // robust to doubles that do not): the assembly memo below must not re-run
  // while the payload is deep-equal. Identical references short-circuit inside
  // `replaceEqualDeep`.
  const [committedPreviewResults, setCommittedPreviewResults] = useState(deferredPreviewResults);
  const stableDeferredPreviewResults = replaceEqualDeep(
    committedPreviewResults,
    deferredPreviewResults
  );
  if (stableDeferredPreviewResults !== committedPreviewResults) {
    setCommittedPreviewResults(stableDeferredPreviewResults);
  }

  // -----------------------------------------------------------------------
  // 7. Merged preview lookup + status assembly
  // -----------------------------------------------------------------------

  // Assemble the merged preview lookup + status map from deferred inputs only, so
  // the urgent render never rebuilds the expensive O(m·S·I) lookup. Pairing is by
  // `assignmentId` against the deferred preview results; a deferred assignment with
  // no matching result is synthesised as pending by `buildPreviewInputsByAssignmentId`,
  // so assembly's missing-input throw stays a wiring-regression invariant rather
  // than a removal-during-lag failure. `buildCellPreviewLookup` fails fast (throws)
  // when an `AssignmentFull` is missing `assignmentDefinition`; that throw is caught
  // here, logged, and surfaced as the feature's `adapterError` branch rather than
  // escaping to the app-level error boundary; only the boundary catches.
  const { mergedPreview, assemblyError } = useMemo<{
    mergedPreview: MergedPreviewAssemblyResult | null;
    assemblyError: Error | null;
  }>(() => {
    if (mergedResult === null) {
      return { mergedPreview: null, assemblyError: null };
    }
    try {
      const inputs = buildPreviewInputsByAssignmentId(
        firstAnalysedAssignmentIds,
        stableDeferredPreviewResults
      );
      return {
        mergedPreview: assembleMergedPreviewData(inputs, mergedResult.taskColumns),
        assemblyError: null,
      };
    } catch (error: unknown) {
      logPipelineError('useHeatmapsPageData.assembleMergedPreviewData', error, {
        classId: firstAnalysedClassId,
      });
      return { mergedPreview: null, assemblyError: toError(error) };
    }
  }, [
    mergedResult,
    firstAnalysedAssignmentIds,
    stableDeferredPreviewResults,
    firstAnalysedClassId,
  ]);

  // -----------------------------------------------------------------------
  // 8. Surface state — error precedence, then loading, then ready
  // -----------------------------------------------------------------------

  // TRANSITIONAL (Section 8): with two or more classes selected, per-class
  // `analysis`/`projection` exclusions stay structured in `useHeatmapsAnalysis`'s
  // `exclusions`, unrendered until Section 8 owns the multi-class surface state and
  // the partial-class notification; the global preview-assembly error still blocks.
  const isSingleClassSelection: boolean = selection.classIds.length <= 1;

  // The surface state is fed the first selected class, its index-aligned query result
  // (absent when no class is selected) and a pending flag that is true when ANY selected
  // class is pending, so no partial table renders mid-load.
  const firstSelectedClassId = getFirstSelectedClassId(selection.classIds);
  const firstSelectedClassQuery = queryResults[0];
  const isAnySelectedClassPending = queryResults.some((result) => result.isPending);

  const surfaceState: HeatmapsSurfaceState = useMemo<HeatmapsSurfaceState>(() => {
    return computeFirstSelectedClassSurfaceState(
      firstSelectedClassId,
      firstSelectedClassQuery,
      isAnySelectedClassPending,
      adpDatasetState,
      isSingleClassSelection ? analyserError : null,
      assemblyError ?? (isSingleClassSelection ? adapterError : null)
    );
  }, [
    firstSelectedClassId,
    firstSelectedClassQuery,
    isAnySelectedClassPending,
    adpDatasetState,
    isSingleClassSelection,
    analyserError,
    assemblyError,
    adapterError,
  ]);

  const error: HeatmapsPageError | null =
    surfaceState.status === 'blocking' ? surfaceState.error : null;

  // The post-analysis binding consumes the first analysed entry so its work
  // trails the selection by the deferral lag and coalesces under rapid changes;
  // it stays single-class this section (the multi-class page wrapper arrives
  // with the post-analysis lifecycle extension).
  usePagePostAnalysisTasks(
    surfaceState.status,
    firstAnalysed.classFull,
    assignmentDefinitionPartials,
    firstAnalysed.averagingResult,
    firstAnalysedClassId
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

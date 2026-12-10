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
 *   load/analysis/projection exclusion taxonomy, the analysed-class
 *   `{ classFull, averagingResult }` entries, and the multi-class
 *   `mergedResult` merged from every analysed projection.
 * - `useHeatmapsPreview` — the per-instance preview stage: one `useQueries`
 *   entry per expanded `(classId, assignmentId)` instance, the
 *   deferred-result stabilisation, and the merged-preview lookup/status
 *   assembly from the merged result's instance-level `sourceAssignments`.
 *
 * **Per-class queries.** Every selected class gets one `getABClass` query keyed
 * `queryKeys.abClass(classId)`; removing a class stops only that query. The
 * loaded set is the classes whose query currently holds a document (cached data
 * retained across a rejected refetch included). `classFull` is derived from the
 * first loaded document and serves the one-class title and summary paths — it
 * is never a second source of truth. A still-selected class settling with no
 * document fires `onLoadedSetShrink`, bound to the selection model's
 * `pruneToAvailable`, so topic/definition selections prune against the
 * shrunken loaded set. Exclusion is never silent: the settled per-class
 * failures (a cached refetch rejection included) are named in the set-keyed
 * partial-class notice, and only every selected class failing blocks the
 * surface as `allClassesFailed`.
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
 * the lag cannot pair mismatched inputs. The multi-class merge combines every
 * analysed projection into one `mergedResult` for the table.
 *
 * **Per-instance preview queries.** The preview block — expanded
 * `(classId, assignmentId)` instances, the `useQueries` + `combine` projection,
 * the deferred-result stabilisation and the merged-preview assembly — is owned
 * by `useHeatmapsPreview` (a single hook call over the urgent expanded instances
 * keeps the dynamic list inside the rules-of-hooks invariant). The `combine`
 * output is referentially stable (React Query's `replaceEqualDeep`), and the
 * assembly keys on a deferred copy of it, so the urgent render never rebuilds
 * the expensive merged lookup. Pairing is by `(classId, assignmentId)`; a
 * deferred-selected instance with no matching result yet is synthesised as a
 * pending input by `buildPreviewInputsForInstances`, so
 * `assembleMergedPreviewData`'s missing-input throw stays the fail-loud
 * invariant.
 */

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { App } from 'antd';
import { replaceEqualDeep, type UseQueryResult } from '@tanstack/react-query';
import { usePageDataset } from '@/hooks/usePageDataset/usePageDataset';
import { usePagePostAnalysisTasks } from '@/hooks/usePagePostAnalysisTasks';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassPartial } from '@/services/googleClassrooms/classPartialsService';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { SelectionState } from './selectionCascade';
import { resolveClassDisplayName } from '../shared/classDisplay';
import {
  useHeatmapsSelectionModel,
  useHeatmapsSelectionState,
  type HeatmapsSelectionOption,
} from './useHeatmapsSelectionModel';
import type { MergedPreviewAssemblyResult } from './assembleMergedPreviewData';
import { useHeatmapsAnalysis } from './useHeatmapsAnalysis';
import {
  type HeatmapsPageError,
  type HeatmapsSurfaceState,
  computeMultiClassSurfaceState,
} from './heatmapsSurfaceState';
import { useHeatmapsClassQueries } from './useHeatmapsClassQueries';
import { useHeatmapsPreview } from './useHeatmapsPreview';
import { PartialClassNoticeOwner, type PartialClassNoticeEntry } from './partialClassNotice';
import {
  computeFirstAnalysedEntryFields,
  computeFirstLoadedClass,
  isHeatmapsRefreshing,
  type FirstAnalysedEntryFields,
} from './useHeatmapsPageData.helpers';

export type { HeatmapsPageError, HeatmapsSurfaceState } from './heatmapsSurfaceState';

/** The selected-class count from which the multi-class gates apply. */
const MULTI_CLASS_SELECTION_COUNT = 2;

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
  /** First analysed class's averaging result (transitional until Section 9's multi-class post-analysis wrapper). */
  analyserResult: AveragingResult | null;
  /** Multi-class merged result over every analysed projection; null when nothing is analysed. */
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
  // the cached-class-switch guard's stale leftover and is not analysed. The
  // hook also merges every analysed projection into the multi-class
  // `mergedResult` that the table renders, and reports each excluded class
  // with its failure kind for the partial-class notice above.
  const { analysedClasses, analyserResult, mergedResult, exclusions } = useHeatmapsAnalysis({
    classIds: selection.classIds,
    queryResults,
    deferredClassIds: deferredSelection.classIds,
    deferredDefinitionKeys: deferredSelection.definitionKeys,
    assignmentDefinitionPartials,
    adpDatasetState,
  });

  // TRANSITIONAL (Section 9): the first analysed entry remains for the
  // post-analysis binding until Section 9's multi-class lifecycle replaces it.
  // Derived fields stay memoised on the analysed-classes array.
  const firstAnalysed = useMemo<FirstAnalysedEntryFields>(
    () => computeFirstAnalysedEntryFields(analysedClasses),
    [analysedClasses]
  );
  const firstAnalysedClassId: string | null = firstAnalysed.classId;

  // -----------------------------------------------------------------------
  // 6. Preview queries + assembly (extracted to useHeatmapsPreview)
  // -----------------------------------------------------------------------

  // The preview block — expanded (classId, assignmentId) instances, the
  // `useQueries` + `combine` projection, the deferred-result stabilisation and
  // the merged-preview assembly — is owned by `useHeatmapsPreview`, keeping
  // this facade under the module-size gate. Only the assembly outputs cross
  // the seam; the raw per-instance query results stay available for the
  // refresh-busy derivation below.
  const { mergedPreview, assemblyError, previewQueryResults } = useHeatmapsPreview({
    selection,
    classDocuments,
    mergedResult,
  });

  // -----------------------------------------------------------------------
  // 8. Surface state — error precedence, then loading, then ready
  // -----------------------------------------------------------------------

  // The failed set is the per-class analysis stage's exclusions: per-class
  // query and service failures never block while another selected class may
  // still settle — they are named in the partial-class notice instead, and
  // only every selected class failing collapses into `allClassesFailed`.
  const isAnySelectedClassPending = queryResults.some((result) => result.isPending);
  const firstSelectedClassQuery = queryResults[0];

  const surfaceState: HeatmapsSurfaceState = useMemo<HeatmapsSurfaceState>(() => {
    return computeMultiClassSurfaceState({
      classIds: selection.classIds,
      firstSelectedClassQuery,
      isAnySelectedClassPending,
      exclusions,
      adpDatasetState,
      assemblyError,
    });
  }, [
    selection.classIds,
    firstSelectedClassQuery,
    isAnySelectedClassPending,
    exclusions,
    adpDatasetState,
    assemblyError,
  ]);

  const error: HeatmapsPageError | null =
    surfaceState.status === 'blocking' ? surfaceState.error : null;

  // -----------------------------------------------------------------------
  // 8b. Partial-class notice — one set-keyed sticky warning per failed class set
  // -----------------------------------------------------------------------

  const noticeOwnerId = useId();
  const [noticeOwner] = useState(() => new PartialClassNoticeOwner(noticeOwnerId));
  const { notification } = App.useApp();
  useEffect(() => noticeOwner.mount(), [noticeOwner]);

  // The entries follow the partial-state contract: at least one selected class
  // analysed successfully AND at least one was excluded, on a settled wave.
  // They are gated off while nothing has been analysed yet (the deferral's
  // catch-up frames, or a no-definitions selection) and for a single selected
  // class, whose failures keep today's blocking mapping. Each label resolves
  // the class display name from its loaded document, or from the warm-up class
  // partials while it has none.
  const hasAnalysedClasses = analysedClasses.length > 0;
  const noticeEntries = useMemo<readonly PartialClassNoticeEntry[]>(() => {
    if (
      surfaceState.status !== 'ready' ||
      selection.classIds.length < MULTI_CLASS_SELECTION_COUNT ||
      !hasAnalysedClasses
    ) {
      return [];
    }
    return exclusions.map((exclusion) => {
      const document = classDocuments.find((entry) => entry.classId === exclusion.classId);
      const partial =
        classPartials?.find((candidate) => candidate.classId === exclusion.classId) ?? null;
      return {
        classId: exclusion.classId,
        classLabel: resolveClassDisplayName(
          document?.classFull.className ?? partial?.className ?? null
        ),
        kind: exclusion.kind,
      };
    });
  }, [
    surfaceState,
    selection.classIds,
    hasAnalysedClasses,
    exclusions,
    classDocuments,
    classPartials,
  ]);

  // The entries are content-stabilised (mirroring the preview assembly's gate)
  // so the sync effect below runs on a changed failed-class set or gate, not
  // on the query doubles' per-render payload identities. The `exclusions`
  // array itself stays in the effect's inputs as the settlement wave's
  // identity: a new wave with the same set re-syncs and updates the notice in
  // place, while a pure re-render holds the committed reference and syncs
  // nothing.
  const [committedNoticeEntries, setCommittedNoticeEntries] = useState<
    readonly PartialClassNoticeEntry[]
  >([]);
  const stableNoticeEntries = replaceEqualDeep(committedNoticeEntries, noticeEntries);
  if (stableNoticeEntries !== committedNoticeEntries) {
    setCommittedNoticeEntries(stableNoticeEntries);
  }

  useEffect(() => {
    noticeOwner.sync(notification, stableNoticeEntries);
  }, [noticeOwner, notification, exclusions, stableNoticeEntries]);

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
    previewQueryResults,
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
    previewQueryResults.forEach((query: UseQueryResult<AssignmentFull | null, Error>) =>
      query.refetch()
    );
  }, [classQueries, adpQuery, previewQueryResults]);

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

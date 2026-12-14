/**
 * Per-instance preview pipeline for the standalone Heatmaps surface.
 *
 * @remarks
 * Owns the preview stage extracted from `useHeatmapsPageData` so the facade
 * stays below the 500-LOC module-size gate, per
 * `docs/developer/frontend/frontend-architecture.md`: the expanded
 * `(classId, assignmentId)` instances, the `useQueries` + `combine`
 * projection, the deferred assembly input, and the merged-preview
 * assembly memo with its error logging.
 *
 * **One query per expanded `(classId, assignmentId)` instance.** The urgent
 * `selection` drives the query list so a newly selected instance's read starts
 * immediately, and the dynamic list stays inside the Rules of Hooks —
 * `useQuery` must not be called inside a loop. The `combine` callback
 * carries each instance's `classId`, so a definition shared across classes
 * yields one class-aware payload per class instance.
 *
 * **Deferred derivation.** The assembly keys on a deferred copy of the
 * `combine` output, so the urgent render never rebuilds the expensive merged
 * lookup.
 *
 * **Assembly pairing.** The merged result's instance-level `sourceAssignments`
 * pairs with the deferred preview results via `buildPreviewInputsForInstances`,
 * so every merged column's instance has a preview input and the assembly's
 * missing-input throw stays the fail-loud wiring-regression guard.
 */

import { useDeferredValue, useMemo } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { getAssignmentQueryOptions } from '@/query/sharedQueries';
import { toError } from '@/errors/normaliseUnknownError';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import {
  assembleMergedPreviewData,
  type MergedPreviewAssemblyResult,
} from './assembleMergedPreviewData';
import {
  buildPreviewInputsForInstances,
  expandDefinitionPreviewInstances,
  type AssignmentPreviewCombined,
} from './heatmapsPreviewQueries';
import { logPipelineError } from './heatmapsPipeline';
import type { SelectionState } from './selectionCascade';

/** Inputs for the per-instance preview pipeline, supplied by the owning facade. */
export type HeatmapsPreviewInputs = Readonly<{
  /** The urgent selection; its definition keys drive the preview query list. */
  selection: SelectionState;
  /** Loaded documents per selected class, in selected-class order. */
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  /** The merged result whose instance list and task columns drive assembly. */
  mergedResult: MergedHeatmapResult | null;
}>;

/** Result of the per-instance preview pipeline. */
export type HeatmapsPreviewResult = Readonly<{
  /**
   * The assembly state: `idle` when there is no merged result to assemble;
   * `ready` carrying the merged preview lookup + status map; `failed` carrying
   * the structured throw, which the facade surfaces as its
   * `heatmapAssemblyError` blocking branch.
   */
  assembly:
    | Readonly<{ status: 'idle' }>
    | Readonly<{ status: 'ready'; mergedPreview: MergedPreviewAssemblyResult }>
    | Readonly<{ status: 'failed'; error: Error }>;
  /** Raw per-instance query results, for refetch / busy derivation. */
  previewQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>;
}>;

/**
 * Run the per-instance preview pipeline for the standalone Heatmaps surface.
 *
 * @param {HeatmapsPreviewInputs} inputs - The preview pipeline inputs.
 * @returns {HeatmapsPreviewResult} The assembly state and the raw per-instance query results.
 */
export function useHeatmapsPreview(inputs: HeatmapsPreviewInputs): HeatmapsPreviewResult {
  const { selection, classDocuments, mergedResult } = inputs;

  // The urgent expanded (classId, assignmentId) instances across every loaded
  // class drive the query list: one preview query per instance, not per
  // definition, so fetches start immediately on the urgent render.
  const expandedPreviewInstances = useMemo(
    () => expandDefinitionPreviewInstances(selection.definitionKeys, classDocuments),
    [selection.definitionKeys, classDocuments]
  );

  // The `combine` callback projects each per-instance `UseQueryResult` into the
  // minimal `AssignmentPreviewResult` payload the merged-preview assembly
  // consumes, carrying each instance's `classId` so a definition shared across
  // classes pairs to the correct class's rows.
  const assignmentPreviewCombined: AssignmentPreviewCombined = useQueries({
    queries: expandedPreviewInstances.map((instance) =>
      getAssignmentQueryOptions(instance.classId, instance.assignmentId)
    ),
    combine: (
      results: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>
    ): AssignmentPreviewCombined => {
      return {
        previewResults: results.map((result, index: number) => {
          return {
            classId: expandedPreviewInstances[index].classId,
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
  // lets that assembly depend only on deferred inputs; pairing is by
  // `(classId, assignmentId)`, so a deferred instance with no matching result yet
  // is synthesised as pending by `buildPreviewInputsForInstances`.
  const deferredPreviewResults = useDeferredValue(assignmentPreviewCombined.previewResults);

  // Assemble the merged preview lookup + status map from deferred inputs only, so
  // the urgent render never rebuilds the expensive O(m·S·I) lookup. Pairing is by
  // `(classId, assignmentId)` against the deferred preview results; a deferred
  // instance with no matching result is synthesised as pending by
  // `buildPreviewInputsForInstances`, so assembly's missing-input throw stays a
  // fail-loud wiring-regression guard rather than a removal-during-lag failure.
  // `buildCellPreviewLookup` fails fast (throws) when an `AssignmentFull` is
  // missing `assignmentDefinition`; that throw is caught here, logged, and
  // surfaced as the feature's `heatmapAssemblyError` blocking branch rather
  // than escaping to the app-level error boundary; only the boundary catches.
  const assembly = useMemo<HeatmapsPreviewResult['assembly']>(() => {
    if (mergedResult === null) {
      return { status: 'idle' };
    }
    try {
      const inputs = buildPreviewInputsForInstances(
        mergedResult.sourceAssignments,
        deferredPreviewResults
      );
      return {
        status: 'ready',
        mergedPreview: assembleMergedPreviewData(inputs, mergedResult.taskColumns),
      };
    } catch (error: unknown) {
      logPipelineError('useHeatmapsPreview.assembleMergedPreviewData', error, {
        analysedClassIds: [
          ...new Set(mergedResult.sourceAssignments.map((entry) => entry.classId)),
        ],
      });
      return { status: 'failed', error: toError(error) };
    }
  }, [mergedResult, deferredPreviewResults]);

  return {
    assembly,
    previewQueryResults: assignmentPreviewCombined.rawResults,
  };
}

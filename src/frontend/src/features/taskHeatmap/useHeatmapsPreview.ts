/**
 * Per-instance preview pipeline for the standalone Heatmaps surface.
 *
 * @remarks
 * Owns the preview stage extracted from `useHeatmapsPageData` so the facade
 * stays below the 500-LOC module-size gate, per
 * `docs/developer/frontend/frontend-architecture.md`: the expanded
 * `(classId, assignmentId)` instances, the `useQueries` + `combine`
 * projection, the deferred-result stabilisation, and the merged-preview
 * assembly memo with its error logging.
 *
 * **One query per expanded `(classId, assignmentId)` instance.** The urgent
 * `selection` drives the query list so a newly selected instance's read starts
 * immediately, and the dynamic list stays inside the rules-of-hooks invariant
 * that `useQuery` must not be called inside a loop. The `combine` callback
 * carries each instance's `classId`, so a definition shared across classes
 * yields one class-aware payload per class instance.
 *
 * **Deferred derivation.** The `combine` output is referentially stable
 * (React Query's `replaceEqualDeep`), and the assembly keys on a deferred,
 * content-stabilised copy of it, so the urgent render never rebuilds the
 * expensive merged lookup.
 *
 * **Assembly pairing.** The merged result's instance-level `sourceAssignments`
 * pairs with the deferred preview results via `buildPreviewInputsForInstances`,
 * so every merged column's instance has a preview input and the assembly's
 * missing-input throw stays the fail-loud wiring-regression invariant.
 */

import { useDeferredValue, useMemo, useState } from 'react';
import {
  replaceEqualDeep,
  useQueries,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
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
  /** Merged preview lookup + status map — null when nothing is assembled. */
  mergedPreview: MergedPreviewAssemblyResult | null;
  /** The structured assembly error (null when assembly succeeded or was skipped). */
  assemblyError: Error | null;
  /** Raw per-instance query results, for refetch / busy derivation. */
  previewQueryResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>;
}>;

/**
 * Run the per-instance preview pipeline for the standalone Heatmaps surface.
 *
 * @param {HeatmapsPreviewInputs} inputs - The preview pipeline inputs.
 * @returns {HeatmapsPreviewResult} The merged preview, its assembly error and the raw query results.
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

  // Assemble the merged preview lookup + status map from deferred inputs only, so
  // the urgent render never rebuilds the expensive O(m·S·I) lookup. Pairing is by
  // `(classId, assignmentId)` against the deferred preview results; a deferred
  // instance with no matching result is synthesised as pending by
  // `buildPreviewInputsForInstances`, so assembly's missing-input throw stays a
  // wiring-regression invariant rather than a removal-during-lag failure.
  // `buildCellPreviewLookup` fails fast (throws) when an `AssignmentFull` is
  // missing `assignmentDefinition`; that throw is caught here, logged, and
  // surfaced as the feature's `heatmapAssemblyError` blocking branch rather
  // than escaping to the app-level error boundary; only the boundary catches.
  const { mergedPreview, assemblyError } = useMemo<{
    mergedPreview: MergedPreviewAssemblyResult | null;
    assemblyError: Error | null;
  }>(() => {
    if (mergedResult === null) {
      return { mergedPreview: null, assemblyError: null };
    }
    try {
      const inputs = buildPreviewInputsForInstances(
        mergedResult.sourceAssignments,
        stableDeferredPreviewResults
      );
      return {
        mergedPreview: assembleMergedPreviewData(inputs, mergedResult.taskColumns),
        assemblyError: null,
      };
    } catch (error: unknown) {
      logPipelineError('useHeatmapsPageData.assembleMergedPreviewData', error, {
        analysedClassIds: [
          ...new Set(mergedResult.sourceAssignments.map((entry) => entry.classId)),
        ],
      });
      return { mergedPreview: null, assemblyError: toError(error) };
    }
  }, [mergedResult, stableDeferredPreviewResults]);

  return {
    mergedPreview,
    assemblyError,
    previewQueryResults: assignmentPreviewCombined.rawResults,
  };
}

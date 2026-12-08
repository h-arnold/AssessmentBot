import { type UseQueryResult } from '@tanstack/react-query';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentPreviewInput } from './assembleMergedPreviewData';
import { buildCellPreviewLookup, type CellPreviewLookup } from './buildCellPreviewLookup';

/**
 * Shared empty lookup used when an assignment has no usable preview payload.
 *
 * `CellPreviewLookup` is a `ReadonlyMap`, so the compile-time type already
 * forbids mutation; this module-level `EMPTY_LOOKUP` is never written to by
 * production code, so `Object.freeze` is unnecessary. (Note the frozen
 * `NOT_ATTEMPTED_METRIC` precedent in `heatmapAdapter.ts` freezes a plain
 * object, where freeze genuinely protects the fields — unlike a Map, whose
 * `set`/`delete` internal slots ignore `Object.freeze`.) Keeping the shared
 * constant preserves referential stability for the no-preview branch.
 */
const EMPTY_LOOKUP: CellPreviewLookup = new Map();

/**
 * Minimal per-assignment query state consumed when assembling the merged preview.
 *
 * @remarks
 * This is the projected shape the `useQueries` `combine` callback returns for each
 * selected assignment. `useQueries` applies `replaceEqualDeep` structural sharing to
 * the combined result, so this payload is referentially stable when the underlying
 * query data and status are deep-equal — which is what lets the `mergedPreview` memo
 * key on it without a manual signature and without re-running on every render.
 */
type AssignmentPreviewResult = Readonly<{
  /** The contributing assignment identifier. */
  assignmentId: string;
  /** Whether this assignment's full-read query is still pending. */
  isPending: boolean;
  /** Whether this assignment's full-read query errored. */
  isError: boolean;
  /** The full-read payload (null when absent). */
  data: AssignmentFull | null;
}>;

/**
 * Combined output of the per-selected-assignment `useQueries` `combine` callback.
 *
 * Exposes the minimal projected preview payloads (referentially stable) plus the raw
 * per-assignment `UseQueryResult`s needed for `refetch`/`isRefreshing` wiring.
 */
export type AssignmentPreviewCombined = Readonly<{
  /** Minimal projected preview payloads, one per selected assignment. */
  previewResults: ReadonlyArray<AssignmentPreviewResult>;
  /** Raw per-assignment query results (for refetch / busy derivation). */
  rawResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>;
}>;

/** One expanded assignment instance paired with its owning class. */
export type AssignmentPreviewInstance = Readonly<{
  /** The class document the instance belongs to. */
  classId: string;
  /** The assignment instance's ID. */
  assignmentId: string;
}>;

/**
 * Expand selected definition keys into their `(classId, assignmentId)` instances
 * across the loaded class documents.
 *
 * @param {readonly string[]} definitionKeys - The selected definition keys, in click order.
 * @param {ReadonlyArray<{ classId: string; classFull: ClassFull }>} classDocuments -
 *   Loaded documents of the currently selected classes, in selected-class order.
 * @returns {ReadonlyArray<AssignmentPreviewInstance>} One entry per matching
 *   assignment instance, ordered by definition selection order first, then
 *   selected-class order, then `ClassFull.assignments` order within each class.
 *   A definition with no instance in a loaded class contributes nothing for
 *   that class.
 */
export function expandDefinitionPreviewInstances(
  definitionKeys: readonly string[],
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>
): ReadonlyArray<AssignmentPreviewInstance> {
  const instances: AssignmentPreviewInstance[] = [];
  for (const definitionKey of definitionKeys) {
    for (const { classId, classFull } of classDocuments) {
      for (const assignment of classFull.assignments) {
        if (assignment.assignmentDefinitionKey === definitionKey) {
          instances.push({ classId, assignmentId: assignment.assignmentId });
        }
      }
    }
  }
  return instances;
}

/**
 * Build a per-assignment preview input from its projected query state.
 *
 * @param {string} assignmentId - The assignment identifier.
 * @param {AssignmentPreviewResult} queryResult - The projected assignment query state.
 * @returns {AssignmentPreviewInput} The preview input (lookup built defensively).
 *
 * @remarks
 * The enriched `AssignmentFull` lookup is built whenever `data` is present; the
 * transport contract validates its required embedded `assignmentDefinition`
 * fields before this data reaches the hook.
 */
export function buildPreviewInput(
  assignmentId: string,
  queryResult: AssignmentPreviewResult
): AssignmentPreviewInput {
  const data = queryResult.data;
  const lookup: CellPreviewLookup = data == null ? EMPTY_LOOKUP : buildCellPreviewLookup(data);
  return {
    assignmentId,
    lookup,
    isLoading: queryResult.isPending,
    hasError: queryResult.isError,
  };
}

/**
 * Pair a deferred assignment selection with deferred preview results by
 * `assignmentId`.
 *
 * @param {readonly string[]} assignmentIds - The deferred selection's assignment IDs.
 * @param {AssignmentPreviewCombined['previewResults']} previewResults - Deferred preview results.
 * @returns {AssignmentPreviewInput[]} One input per deferred assignment, in selection order.
 *
 * @remarks
 * Pairing is by ID because the two lists legitimately differ during the deferral
 * lag. A deferred assignment absent from the supplied preview results (for example
 * when the deferred selection advances to an assignment whose committed preview
 * result has not settled) is synthesised as a pending input, mirroring a
 * not-yet-returned fetch, so assembly never sees a missing input and no error flash
 * is raised. The `assembleMergedPreviewData` missing-input throw remains the
 * fail-loud wiring-regression invariant.
 */
export function buildPreviewInputsByAssignmentId(
  assignmentIds: readonly string[],
  previewResults: AssignmentPreviewCombined['previewResults']
): AssignmentPreviewInput[] {
  const previewById = new Map(previewResults.map((preview) => [preview.assignmentId, preview]));
  return assignmentIds.map((assignmentId: string): AssignmentPreviewInput => {
    const preview = previewById.get(assignmentId);
    return buildPreviewInput(
      assignmentId,
      preview ?? { assignmentId, isPending: true, isError: false, data: null }
    );
  });
}

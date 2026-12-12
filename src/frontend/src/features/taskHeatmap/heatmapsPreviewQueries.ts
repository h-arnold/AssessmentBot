import { type UseQueryResult } from '@tanstack/react-query';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { buildMergedRowKey } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import { type AssignmentPreviewInput } from './assembleMergedPreviewData';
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
 * expanded `(classId, assignmentId)` instance. `useQueries` applies `replaceEqualDeep`
 * structural sharing to the combined result, so this payload is referentially stable
 * when the underlying query data and status are deep-equal — which is what lets the
 * `mergedPreview` memo key on it without a manual signature and without re-running
 * on every render.
 */
export type AssignmentPreviewResult = Readonly<{
  /** The contributing instance's class ID. */
  classId: string;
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
 * Combined output of the per-expanded-instance `useQueries` `combine` callback.
 *
 * Exposes the minimal projected preview payloads (referentially stable) plus the raw
 * per-instance `UseQueryResult`s needed for `refetch`/`isRefreshing` wiring.
 */
export type AssignmentPreviewCombined = Readonly<{
  /** Minimal projected preview payloads, one per expanded instance. */
  previewResults: ReadonlyArray<AssignmentPreviewResult>;
  /** Raw per-instance query results (for refetch / busy derivation). */
  rawResults: ReadonlyArray<UseQueryResult<AssignmentFull | null, Error>>;
}>;

/** One expanded assignment instance paired with its owning class. */
export type AssignmentPreviewInstance = Readonly<{
  /** The class document the instance belongs to. */
  classId: string;
  /** The assignment instance's ID. */
  assignmentId: string;
  /** The definition the instance was expanded from. */
  definitionKey: string;
}>;

/**
 * Expand selected definition keys into their `(classId, assignmentId)` instances
 * across the loaded class documents, attaching the matched definition key.
 *
 * @param {readonly string[]} definitionKeys - The selected definition keys, in click order.
 * @param {ReadonlyArray<{ classId: string; classFull: ClassFull }>} classDocuments - Loaded
 *   documents of the currently selected classes, in selected-class order.
 * @returns {ReadonlyArray<AssignmentPreviewInstance>} One entry per matching
 *   assignment instance carrying its matched definition key, ordered by
 *   definition selection order first, then selected-class order, then
 *   `ClassFull.assignments` order within each class. A definition with no
 *   instance in a loaded class contributes nothing for that class.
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
          instances.push({ classId, assignmentId: assignment.assignmentId, definitionKey });
        }
      }
    }
  }
  return instances;
}

/**
 * Group the expanded definition instances by class, so the analysis stage reads
 * each class's assignment IDs without re-walking the definitions per class.
 *
 * @param {readonly string[]} definitionKeys - The selected definition keys, in click order.
 * @param {ReadonlyArray<{ classId: string; classFull: ClassFull }>} classDocuments - Loaded
 *   documents of the currently selected classes, in selected-class order.
 * @returns {ReadonlyMap<string, readonly string[]>} Assignment IDs per class, in
 *   expansion order; a class with no matching instance has no entry.
 */
export function buildAssignmentIdsByClassId(
  definitionKeys: readonly string[],
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>
): ReadonlyMap<string, readonly string[]> {
  const assignmentIdsByClassId = new Map<string, string[]>();
  for (const { classId, assignmentId } of expandDefinitionPreviewInstances(
    definitionKeys,
    classDocuments
  )) {
    const classAssignmentIds = assignmentIdsByClassId.get(classId) ?? [];
    classAssignmentIds.push(assignmentId);
    assignmentIdsByClassId.set(classId, classAssignmentIds);
  }
  return assignmentIdsByClassId;
}

/**
 * Build a per-assignment preview input from its projected query state.
 *
 * @param {AssignmentPreviewInstance} instance - The expanded `(classId, assignmentId)` instance.
 * @param {AssignmentPreviewResult} queryResult - The projected instance query state.
 * @returns {AssignmentPreviewInput} The preview input (lookup built defensively).
 *
 * @remarks
 * The enriched `AssignmentFull` lookup is built whenever `data` is present, keyed
 * by the merged row identity (`classId::studentId`) so a student in two selected
 * classes cannot collide. The transport contract validates the required embedded
 * `assignmentDefinition` fields before this data reaches the hook.
 */
export function buildPreviewInput(
  instance: AssignmentPreviewInstance,
  queryResult: AssignmentPreviewResult
): AssignmentPreviewInput {
  const data = queryResult.data;
  const lookup: CellPreviewLookup =
    data == null
      ? EMPTY_LOOKUP
      : buildCellPreviewLookup(data, (submission) =>
          buildMergedRowKey(instance.classId, submission.studentId)
        );
  return {
    classId: instance.classId,
    assignmentId: instance.assignmentId,
    definitionKey: instance.definitionKey,
    lookup,
    isLoading: queryResult.isPending,
    hasError: queryResult.isError,
  };
}

/**
 * Pair expanded preview instances with deferred preview results by
 * `(classId, assignmentId)`.
 *
 * @param {ReadonlyArray<AssignmentPreviewInstance>} instances - The expanded `(classId, assignmentId, definitionKey)` instances.
 * @param {AssignmentPreviewCombined['previewResults']} previewResults - Deferred preview results.
 * @returns {AssignmentPreviewInput[]} One input per instance, in instance order.
 *
 * @remarks
 * Pairing is by `(classId, assignmentId)` so a definition shared across classes
 * pairs each class's instance to its own result. An instance absent from the
 * supplied preview results (for example when the deferred selection advances to
 * an instance whose committed preview result has not settled) is synthesised as
 * a pending input, mirroring a not-yet-returned fetch, so assembly never sees a
 * missing input and no error flash is raised. The `assembleMergedPreviewData`
 * missing-input throw remains the fail-loud wiring-regression invariant.
 */
export function buildPreviewInputsForInstances(
  instances: ReadonlyArray<AssignmentPreviewInstance>,
  previewResults: ReadonlyArray<AssignmentPreviewResult>
): AssignmentPreviewInput[] {
  const previewByClass = new Map<string, Map<string, AssignmentPreviewResult>>();
  for (const preview of previewResults) {
    let byAssignmentId = previewByClass.get(preview.classId);
    if (byAssignmentId === undefined) {
      byAssignmentId = new Map<string, AssignmentPreviewResult>();
      previewByClass.set(preview.classId, byAssignmentId);
    }
    byAssignmentId.set(preview.assignmentId, preview);
  }
  return instances.map((instance): AssignmentPreviewInput => {
    const preview = previewByClass.get(instance.classId)?.get(instance.assignmentId);
    return buildPreviewInput(
      instance,
      preview ?? {
        classId: instance.classId,
        assignmentId: instance.assignmentId,
        isPending: true,
        isError: false,
        data: null,
      }
    );
  });
}

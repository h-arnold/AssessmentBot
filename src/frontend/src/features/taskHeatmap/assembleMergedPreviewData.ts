/**
 * Merged cell-preview lookup / status assembly for the standalone Heatmaps surface.
 *
 * @remarks
 * Merges per-instance `CellPreviewLookup`s into one
 * `classId::studentId → taskKey → CellPreviewData` map and builds the complete
 * `previewStatusByTaskKey` status map consumed by `TaskHeatmapTable`'s merged mode.
 * The merged row identity is composed once by `buildMergedRowKey` in
 * `heatmapAdapter.merged.multiClass.ts`; this module keys rows opaquely and never
 * constructs or parses a row key.
 *
 * **First-wins in `columnOrder`.** Columns arrive in the merged adapter's stable
 * order (selected-class order, then definition order, then `ClassFull.assignments`
 * order, deduplicated by `taskKey`). When two assignment instances share a
 * composite `taskKey`, the first occurrence in `columnOrder` wins for the merged
 * lookup cell, preserving the analyser's accumulator-semantics merge (identical
 * metrics for a shared `taskKey`). The input lookups are already row-keyed, so the
 * merge keys rows opaquely and never splits a row by class.
 *
 * **Status coverage.** Every selected assignment's taskKeys are represented in
 * `previewStatusByTaskKey`; a shared `taskKey` aggregates over EVERY column
 * sharing it, across all contributing instances, with precedence
 * error > loading > ready (any instance errored → error; else any pending →
 * loading; else ready). The merged column list is deduplicated by `taskKey`,
 * so a column's status additionally folds in every sibling instance of its
 * definition — one instance's full-read failure or pending load flags the
 * whole shared column. This is what lets the merged table flag only the affected
 * columns when an instance full-read fails, while still rendering every other
 * column's scores.
 */

import type { CellPreviewData, CellPreviewLookup } from './buildCellPreviewLookup';
import type { MergedHeatmapTaskColumn } from '@/services/dataAnalysis/heatmapAdapter.merged';

/** Per-assignment preview input: its built lookup plus its query state. */
export type AssignmentPreviewInput = Readonly<{
  /** The contributing assignment instance's class ID. */
  classId: string;
  /** The contributing assignment identifier. */
  assignmentId: string;
  /** The definition the instance was expanded from. */
  definitionKey: string;
  /**
   * taskKey → cell-preview lookup for this assignment, keyed by the opaque
   * merged row key (`classId::studentId`).
   */
  lookup: CellPreviewLookup;
  /** Whether this assignment's full-read query is still pending. */
  isLoading: boolean;
  /** Whether this assignment's full-read query errored. */
  hasError: boolean;
}>;

/** Per-task-key preview status. */
export type PreviewStatus = Readonly<{
  isLoading: boolean;
  hasError: boolean;
}>;

/** Assembly result: merged lookup plus the complete per-taskKey status map. */
export type MergedPreviewAssemblyResult = Readonly<{
  mergedLookup: CellPreviewLookup;
  previewStatusByTaskKey: ReadonlyMap<string, PreviewStatus>;
}>;

/**
 * Merge a single assignment's lookup into the accumulated merged lookup,
 * first-wins per (rowKey, taskKey).
 *
 * @param {Map<string, Map<string, CellPreviewData>>} mergedLookup - The accumulated merged lookup.
 * @param {CellPreviewLookup} lookup - The per-assignment lookup to merge in.
 */
function mergeLookupInto(
  mergedLookup: Map<string, Map<string, CellPreviewData>>,
  lookup: CellPreviewLookup
): void {
  for (const [rowKey, inner] of lookup) {
    let rowMap = mergedLookup.get(rowKey);
    if (!rowMap) {
      rowMap = new Map<string, CellPreviewData>();
      mergedLookup.set(rowKey, rowMap);
    }
    for (const [taskKey, cell] of inner) {
      if (!rowMap.has(taskKey)) {
        rowMap.set(taskKey, cell);
      }
    }
  }
}

/**
 * Derive the ordered, de-duplicated list of `assignmentId`s from `columnOrder`,
 * recording the first-occurrence order and the set of seen IDs.
 *
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} columnOrder - Stable merged column order.
 * @returns {{ ordered: string[]; seen: Set<string> }} The ordered IDs and the seen set.
 */
function deriveOrderedAssignmentIds(columnOrder: ReadonlyArray<MergedHeatmapTaskColumn>): {
  ordered: string[];
  seen: Set<string>;
} {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const column of columnOrder) {
    if (seen.has(column.assignmentId)) {
      continue;
    }
    seen.add(column.assignmentId);
    ordered.push(column.assignmentId);
  }
  return { ordered, seen };
}

/**
 * Merge per-instance lookups in `columnOrder` order (first-wins per
 * (rowKey, taskKey)), then apply a defensive secondary pass for any input whose
 * `assignmentId` is not represented in `columnOrder` so no cells are dropped.
 *
 * @param {ReadonlyArray<AssignmentPreviewInput>} inputs - Per-assignment lookups and query state.
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} columnOrder - Stable merged column order.
 * @param {ReadonlyMap<string, AssignmentPreviewInput>} inputById - Lookup of input by assignmentId.
 * @returns {Map<string, Map<string, CellPreviewData>>} The merged lookup.
 */
function mergeLookupsInColumnOrder(
  inputs: ReadonlyArray<AssignmentPreviewInput>,
  columnOrder: ReadonlyArray<MergedHeatmapTaskColumn>,
  inputById: ReadonlyMap<string, AssignmentPreviewInput>
): Map<string, Map<string, CellPreviewData>> {
  const { ordered, seen } = deriveOrderedAssignmentIds(columnOrder);
  const mergedLookup = new Map<string, Map<string, CellPreviewData>>();
  for (const assignmentId of ordered) {
    const input = inputById.get(assignmentId);
    if (input) {
      mergeLookupInto(mergedLookup, input.lookup);
    }
  }
  for (const input of inputs) {
    if (!seen.has(input.assignmentId)) {
      mergeLookupInto(mergedLookup, input.lookup);
    }
  }
  return mergedLookup;
}

/**
 * Aggregate one taskKey's status with a further contributing instance's state,
 * precedence error > loading > ready: any instance errored → error (with
 * `isLoading` cleared, because `TaskMetricPreviewContent` checks `isLoading`
 * first); else any pending → loading; else ready.
 *
 * @param {PreviewStatus | undefined} existing - The taskKey's status so far, absent on first occurrence.
 * @param {AssignmentPreviewInput} input - The contributing instance's input.
 * @returns {PreviewStatus} The aggregated status.
 */
function aggregateStatus(
  existing: PreviewStatus | undefined,
  input: AssignmentPreviewInput
): PreviewStatus {
  const accumulated = existing ?? { isLoading: false, hasError: false };
  const hasError = accumulated.hasError || input.hasError;
  return { isLoading: (accumulated.isLoading || input.isLoading) && !hasError, hasError };
}

/**
 * Group the preview inputs by definitionKey, preserving each group's input order.
 *
 * @param {ReadonlyArray<AssignmentPreviewInput>} inputs - Per-instance preview inputs.
 * @returns {Map<string, AssignmentPreviewInput[]>} Inputs per definitionKey, in input order.
 */
function groupPreviewInputsByDefinitionKey(
  inputs: ReadonlyArray<AssignmentPreviewInput>
): Map<string, AssignmentPreviewInput[]> {
  const inputsByDefinitionKey = new Map<string, AssignmentPreviewInput[]>();
  for (const input of inputs) {
    const group = inputsByDefinitionKey.get(input.definitionKey);
    if (group) {
      group.push(input);
    } else {
      inputsByDefinitionKey.set(input.definitionKey, [input]);
    }
  }
  return inputsByDefinitionKey;
}

/**
 * Build the per-taskKey preview-status map from `columnOrder`: every distinct
 * taskKey represented, its status aggregated over EVERY instance input of the
 * taskKey's definition — since `taskKey = definitionKey::taskId`, instances of
 * the same definition are the contributing set — with precedence
 * error > loading > ready.
 *
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} columnOrder - Stable merged column order.
 * @param {ReadonlyArray<AssignmentPreviewInput>} inputs - Per-instance preview inputs, grouped by
 *   `definitionKey` once before the column loop.
 * @param {ReadonlyMap<string, AssignmentPreviewInput>} inputById - Lookup of input by assignmentId.
 * @returns {Map<string, PreviewStatus>} The per-taskKey status map.
 */
function buildPreviewStatusByTaskKey(
  columnOrder: ReadonlyArray<MergedHeatmapTaskColumn>,
  inputs: ReadonlyArray<AssignmentPreviewInput>,
  inputById: ReadonlyMap<string, AssignmentPreviewInput>
): Map<string, PreviewStatus> {
  const inputsByDefinitionKey = groupPreviewInputsByDefinitionKey(inputs);
  const statusByTaskKey = new Map<string, PreviewStatus>();
  for (const column of columnOrder) {
    const input = inputById.get(column.assignmentId);
    if (input === undefined) {
      throw new Error(
        `assembleMergedPreviewData: no preview input for assignmentId "${column.assignmentId}" (taskKey "${column.taskKey}")`
      );
    }
    const definitionInputs = inputsByDefinitionKey.get(column.definitionKey) ?? [];
    let status: PreviewStatus | undefined;
    for (const instanceInput of definitionInputs) {
      status = aggregateStatus(status, instanceInput);
    }
    statusByTaskKey.set(column.taskKey, status ?? aggregateStatus(undefined, input));
  }
  return statusByTaskKey;
}

/**
 * Merge per-instance cell-preview lookups into one
 * `classId::studentId → taskKey → CellPreviewData` map (first-wins in
 * `columnOrder` order) and build `previewStatusByTaskKey` covering EVERY
 * selected assignment's taskKeys, aggregating a shared taskKey's status over
 * every column sharing it with precedence error > loading > ready.
 *
 * @remarks
 * Driving the lookup merge by `columnOrder` guarantees the merged cell is
 * sourced from the first column-order occurrence, matching the merged adapter's
 * documented merge-parity contract. The input lookups are already row-keyed, so
 * the merge keys rows opaquely. A defensive secondary pass then merges any input
 * whose `assignmentId` is not represented in `columnOrder` so no cells are
 * silently dropped.
 *
 * @param {ReadonlyArray<AssignmentPreviewInput>} inputs - Per-assignment lookups and query state.
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} columnOrder - Stable merged column order
 *   (from `adaptMetricsToMergedHeatmap` output); carries `taskKey` + `assignmentId` so status
 *   maps onto the correct assignment's taskKeys.
 * @returns {MergedPreviewAssemblyResult} The merged lookup and status map.
 */
export function assembleMergedPreviewData(
  inputs: ReadonlyArray<AssignmentPreviewInput>,
  columnOrder: ReadonlyArray<MergedHeatmapTaskColumn>
): MergedPreviewAssemblyResult {
  const inputById = new Map(inputs.map((input) => [input.assignmentId, input]));

  // Merge lookups in columnOrder order (first occurrence wins) so the merged
  // cell is sourced from the first contributing instance in stable column order.
  const mergedLookup = mergeLookupsInColumnOrder(inputs, columnOrder, inputById);

  // Build the per-taskKey status map: every distinct taskKey represented, its
  // status aggregated over every contributing instance of its definition.
  const previewStatusByTaskKey = buildPreviewStatusByTaskKey(columnOrder, inputs, inputById);

  return { mergedLookup, previewStatusByTaskKey };
}

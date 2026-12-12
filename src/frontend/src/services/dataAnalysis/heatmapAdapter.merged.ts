import type { AveragingResult, PerStudentTaskMetric, TaskDisplayMetric } from './dataAnalysis.zod';
import type { ClassFull } from '../googleClassrooms/classDetail/classDetailService.zod';
import type {
  AssignmentDefinitionPartial,
  AssignmentDefinitionPartialsResponse,
} from '../assignmentDefinition/assignmentDefinitionPartials.zod';
import {
  buildCellsForStudent,
  buildTaskColumns,
  groupMetricsByStudent,
  resolveAssignmentPartial,
  warnForMissingTaskMetrics,
  type HeatmapTaskColumn,
} from './heatmapAdapter';

/**
 * A column descriptor for a single task in the merged heatmap table, extending
 * the shared base projection with the full assignment identity consumed by the
 * standalone Heatmaps surface's adaptive tier grouping and selection bar.
 *
 * @remarks
 * Extends {@link HeatmapTaskColumn} with the merged-specific assignment
 * identity (`assignmentId`, `definitionKey`, `assignmentName`) so the
 * standalone Heatmaps surface can group columns into adaptive tiers and render
 * the selection bar without reshaping the view model. `taskKey` is the
 * composite `${definitionKey}::${taskId}` shared with the analyser's
 * per-student-task accumulators.
 *
 * `includedInAttemptBaseline` is inherited from the shared base projection:
 * the merged chain passes an explicit `null` baseline set (absolute mode), so
 * every merged column is included.
 */
export interface MergedHeatmapTaskColumn extends HeatmapTaskColumn {
  assignmentId: string;
  definitionKey: string;
  assignmentName: string;
}

/**
 * The row fields shared by the per-class projection rows and the multi-class
 * merged result rows: one row per student with one cell per task column.
 */
export interface MergedHeatmapBaseRow {
  studentId: string;
  studentName: string;
  cells: ReadonlyArray<{
    completeness: TaskDisplayMetric;
    accuracy: TaskDisplayMetric;
    spag: TaskDisplayMetric;
  }>;
}

/**
 * One class's projected merged-heatmap view model, produced by
 * {@link adaptMetricsToMergedHeatmap}.
 *
 * @remarks
 * The per-class stage of the multi-class heatmap contract: one projection per
 * analysed class, consumed by {@link mergeClassHeatmaps} in selected-class
 * order. `className` carries the class's raw stored name — `null` when the
 * class has no name — so display-name resolution stays with the multi-class
 * merge. `sourceAssignments` records the class's selected assignment instances
 * in `selectedAssignmentIds` order (without `classId`; the merge stamps it),
 * and `taskColumns` carries the class's deduplicated, classFull-ordered union
 * of task columns.
 */
export interface ClassHeatmapProjection {
  classId: string;
  className: string | null;
  sourceAssignments: ReadonlyArray<{
    assignmentId: string;
    definitionKey: string;
    assignmentName: string;
  }>;
  taskColumns: ReadonlyArray<MergedHeatmapTaskColumn>;
  rows: ReadonlyArray<MergedHeatmapBaseRow>;
}

/**
 * The multi-class merged heatmap view model, produced by
 * {@link mergeClassHeatmaps}.
 *
 * @remarks
 * This is a distinct type from {@link HeatmapResult} (which stays byte-identical).
 * It merges every analysed class's projection: `classIds` lists the classes that
 * contributed rows in selected-class order; `sourceAssignments` stays
 * instance-level — one entry per contributing class assignment instance, each
 * carrying its `classId`, deliberately not deduplicated by definition because
 * `buildAdaptiveTierGroups` counts instances per `definitionKey` to decide the
 * `(shared definition)` suffix and preserves first-appearance group order;
 * `taskColumns` is the union of the per-class columns, deduplicated by `taskKey`
 * and ordered by first appearance in selected-class order; and `selectedClassCount`
 * records the number of classes selected when the result was built (including
 * excluded and zero-instance classes), which is distinct from `classIds.length`.
 */
export interface MergedHeatmapResult {
  classIds: readonly string[];
  sourceAssignments: ReadonlyArray<{
    classId: string;
    assignmentId: string;
    definitionKey: string;
    assignmentName: string;
  }>;
  taskColumns: ReadonlyArray<MergedHeatmapTaskColumn>;
  selectedClassCount: number;
  rows: ReadonlyArray<MergedHeatmapResultRow>;
}

/**
 * One merged result row: the shared {@link MergedHeatmapBaseRow} fields plus
 * the merged identity the merge stamps on — the opaque `rowKey` and the
 * contributing class's `classId` and resolved `className`.
 */
export interface MergedHeatmapResultRow extends MergedHeatmapBaseRow {
  rowKey: string;
  classId: string;
  className: string;
}

/**
 * Build merged task-column descriptors from a warm-up assignment-definition
 * partial, annotating each with the full assignment identity.
 *
 * @param {AssignmentDefinitionPartial} partial - The assignment-definition
 *   partial whose tasks define the column set.
 * @param {string} assignmentId - The contributing assignment identifier.
 * @param {string} assignmentName - The resolved assignment name (partial
 *   `primaryTitle`).
 * @returns {MergedHeatmapTaskColumn[]} Ordered merged task-column descriptors
 *   carrying full identity.
 *
 * @remarks
 * The merged heatmap never enters baseline mode, so the shared base projection
 * receives an explicit `null` baseline set (absolute mode: every column
 * included) — an omitted or defaulted argument would be an un-instructed
 * default.
 */
function buildMergedTaskColumns(
  partial: AssignmentDefinitionPartial,
  assignmentId: string,
  assignmentName: string
): MergedHeatmapTaskColumn[] {
  // Reuse the complete shared base projection
  // mapping, then augment each entry with the full assignment identity.
  return buildTaskColumns(partial, null).map((column) => {
    return {
      ...column,
      assignmentId,
      definitionKey: partial.definitionKey,
      assignmentName,
    };
  });
}

/**
 * Project an `AveragingResult` into one class's `ClassHeatmapProjection` spanning
 * the class's selected assignment instances.
 *
 * @param {AveragingResult} analyserResult - The analysis result containing
 *   per-student-task metrics.
 * @param {ClassFull} classFull - The full class data including assignment
 *   instances and roster.
 * @param {ReadonlyArray<string>} selectedAssignmentIds - The assignment
 *   identifiers to merge (selected in the builder surface).
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials -
 *   The warm-up assignment-definition partials dataset. Task columns and titles
 *   are sourced from the entry matching each assignment's `definitionKey`.
 * @returns {ClassHeatmapProjection} The class's projection: task columns,
 *   per-student rows, and the class identity the merge stamps onto merged
 *   rows and source assignments.
 * @throws {TaskTitlesUnavailableError} When a selected assignment's
 *   `definitionKey` has no matching warm-up partial.
 * @throws {Error} If a `selectedAssignmentId` is not present in
 *   `classFull.assignments`.
 *
 * @remarks
 * **Input shaping, not analyser filter keys.** The analyser consumes the single
 * `ClassFull` passed by the caller; it ignores `filter.classIds` and its
 * definition-key filter would wrongly include *sibling* instances of the same
 * definition. We therefore scope the projection to exactly the selected
 * assignment instances here (the same `classFull.assignments` array the caller
 * shaped before analysis), deriving the `taskKey → assignment identity` mapping
 * from `classFull.assignments` restricted to `selectedAssignmentIds`.
 *
 * **Dedupe-by-taskKey is correct.** Per-student metrics are keyed by
 * `taskKey = ${definitionKey}::${taskId}` (no assignment-ID component), so two
 * selected instances sharing a definition key feed identical accumulators. The
 * projected `taskColumns` therefore collapse duplicate `taskKey`s to a single
 * column set; the collapsed column's identity (`assignmentId`, `assignmentName`)
 * is taken from the FIRST occurrence in `classFull.assignments` order, and its
 * cells are identical whether one or both instances are selected (merge parity).
 *
 * Column order follows `classFull.assignments` (restricted to selected IDs);
 * within an assignment, tasks follow the partial's task order. `sourceAssignments`
 * preserve the caller's `selectedAssignmentIds` order. Rows cover every class
 * student; missing `(studentId, taskKey)` pairs fall back to the frozen
 * not-attempted metric.
 *
 * The multi-class `MergedHeatmapResult` is assembled from these projections by
 * `mergeClassHeatmaps` in `./heatmapAdapter.merged.multiClass`.
 */
export function adaptMetricsToMergedHeatmap(
  analyserResult: AveragingResult,
  classFull: ClassFull,
  selectedAssignmentIds: ReadonlyArray<string>,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse
): ClassHeatmapProjection {
  // Resolve every selected assignment in selection order, validating presence
  // and warm-up partial availability up front (fail fast, no catch-and-ignore).
  const selectedMeta = resolveSelectedAssignmentMeta(
    classFull,
    selectedAssignmentIds,
    assignmentDefinitionPartials
  );

  const sourceAssignments = selectedMeta.map((meta) => {
    return {
      assignmentId: meta.assignmentId,
      definitionKey: meta.definitionKey,
      assignmentName: meta.assignmentName,
    };
  });

  // Task columns follow classFull.assignments order (restricted to selected IDs),
  // deduplicated by taskKey; identity comes from the FIRST classFull occurrence.
  const taskColumns = buildMergedTaskColumnsInClassOrder(classFull, selectedMeta);

  const columnTaskKeys = new Set(taskColumns.map((column) => column.taskKey));
  const metricsByStudent = groupMetricsByStudent(analyserResult, classFull.classId, columnTaskKeys);
  if (analyserResult.perStudentTaskMetrics !== undefined) {
    warnForMissingTaskMetrics(
      'adaptMetricsToMergedHeatmap',
      classFull.classId,
      taskColumns,
      metricsByStudent
    );
  }

  const rows = classFull.students.map((student) => {
    return buildCellsForStudent(
      student.id,
      student.name,
      metricsByStudent.get(student.id) ?? new Map<string, PerStudentTaskMetric>(),
      taskColumns
    );
  });

  return {
    classId: classFull.classId,
    className: classFull.className ?? null,
    sourceAssignments,
    taskColumns,
    rows,
  };
}

/** Resolved metadata for one selected assignment instance. */
type SelectedAssignmentMeta = {
  assignmentId: string;
  definitionKey: string;
  assignmentName: string;
  partial: AssignmentDefinitionPartial;
};

/**
 * Validate and resolve every selected assignment in selection order into its
 * merged-adapter metadata.
 *
 * @param {ClassFull} classFull - The full class data.
 * @param {ReadonlyArray<string>} selectedAssignmentIds - The selected assignment IDs.
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - The
 *   warm-up partials dataset.
 * @returns {SelectedAssignmentMeta[]} Resolved metadata per selected assignment,
 *   in `selectedAssignmentIds` order.
 * @throws {Error} If an ID is not present in `classFull.assignments`.
 * @throws {TaskTitlesUnavailableError} If a selected definition key has no partial.
 */
function resolveSelectedAssignmentMeta(
  classFull: ClassFull,
  selectedAssignmentIds: ReadonlyArray<string>,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse
): SelectedAssignmentMeta[] {
  // Build the assignment lookup once (O(A)) so resolving each selected ID is a
  // single O(1) map read rather than a repeated linear `.find` over assignments.
  const assignmentById = new Map(classFull.assignments.map((a) => [a.assignmentId, a] as const));
  const meta: SelectedAssignmentMeta[] = [];
  for (const assignmentId of selectedAssignmentIds) {
    const { definitionKey, partial } = resolveAssignmentPartial(
      classFull,
      assignmentId,
      assignmentDefinitionPartials,
      assignmentById
    );
    meta.push({
      assignmentId,
      definitionKey,
      assignmentName: partial.primaryTitle,
      partial,
    });
  }
  return meta;
}

/**
 * Build the merged task-column list from resolved metadata, following
 * `classFull.assignments` order (restricted to selected IDs) and de-duplicating
 * by composite `taskKey`; identity is taken from the FIRST classFull occurrence.
 *
 * @param {ClassFull} classFull - The full class data.
 * @param {SelectedAssignmentMeta[]} selectedMeta - Resolved selected-assignment
 *   metadata in selection order.
 * @returns {MergedHeatmapTaskColumn[]} Ordered, de-duplicated merged columns.
 */
function buildMergedTaskColumnsInClassOrder(
  classFull: ClassFull,
  selectedMeta: SelectedAssignmentMeta[]
): MergedHeatmapTaskColumn[] {
  const metaById = new Map(selectedMeta.map((m) => [m.assignmentId, m]));
  const selectedIdSet = new Set(selectedMeta.map((m) => m.assignmentId));
  const taskColumns: MergedHeatmapTaskColumn[] = [];
  const seenTaskKeys = new Set<string>();

  for (const assignment of classFull.assignments) {
    if (!selectedIdSet.has(assignment.assignmentId)) {
      continue;
    }
    const meta = metaById.get(assignment.assignmentId);
    if (!meta) {
      continue;
    }
    for (const column of buildMergedTaskColumns(
      meta.partial,
      meta.assignmentId,
      meta.assignmentName
    )) {
      if (seenTaskKeys.has(column.taskKey)) {
        continue;
      }
      seenTaskKeys.add(column.taskKey);
      taskColumns.push(column);
    }
  }
  return taskColumns;
}

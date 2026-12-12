/**
 * Multi-class merge for the standalone Heatmaps surface.
 *
 * @remarks
 * The global stage of the multi-class heatmap contract: merges the per-class
 * projections produced by `adaptMetricsToMergedHeatmap` (one per analysed
 * class, in selected-class order) into the single multi-class
 * `MergedHeatmapResult` the Heatmaps surface renders.
 *
 * Merge rules (SPEC "Merged result contract"):
 * - `sourceAssignments` is concatenated from every projection in projection
 *   order (selected-class order), each entry stamped with its projection's
 *   `classId`. It stays instance-level and is deliberately never deduplicated
 *   by definition: `buildAdaptiveTierGroups` counts instances per
 *   `definitionKey` to decide the `(shared definition)` suffix and preserves
 *   first-appearance group order, so a definition-deduplicated list would make
 *   the count permanently 1 and silently remove the shared-definition header.
 * - `taskColumns` is the union of the per-class columns, deduplicated by
 *   `taskKey` and ordered by first appearance in projection order; the
 *   surviving column keeps the first occurrence's identity.
 * - `classIds` lists the classes that contributed rows, in selection order.
 * - `selectedClassCount` is passed through unchanged: it counts the classes
 *   selected when the result is built, including excluded and zero-instance
 *   classes, so it is distinct from `classIds.length`.
 * - Rows: one per `(classId, studentId)` pair, keyed `rowKey =
 *   '${classId}::${studentId}'`, `className` resolved through the shared
 *   `resolveClassDisplayName` rule, and cells expanded to the merged column
 *   list, filling the shared not-attempted metric for columns the row's class
 *   does not contribute.
 * - Row order: resolved class display name ascending, then the shared
 *   `compareStudentNames` ordering (which tie-breaks on `studentId`); the
 *   sort's stability keeps projection order for rows that compare equal.
 */

import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
  MergedHeatmapTaskColumn,
} from './heatmapAdapter.merged';
import type { TaskDisplayMetric } from './dataAnalysis.zod';
import { NOT_ATTEMPTED_METRIC } from './heatmapAdapter';
import { compareStudentNames } from './compareStudentNames';
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';

/**
 * Separator joining a row's class ID and student ID in its merged `rowKey`.
 *
 * @remarks
 * The composite mirrors the analyser's `taskKey` discipline, with the class ID
 * in place of the definition key. The merged preview assembly owns translating
 * a `rowKey` back to its `(classId, studentId)` pair; the table never parses
 * one.
 */
const ROW_KEY_SEPARATOR = '::';

/**
 * Compose a merged row's opaque `rowKey` from its class ID and student ID.
 *
 * @remarks
 * The single composition of the merged row identity. The merged preview lookup
 * keys its cells by the same value, so a divergence would silently empty every
 * merged preview; both layers import this helper instead of rebuilding it.
 *
 * @param {string} classId - The contributing class's ID.
 * @param {string} studentId - The student's ID within the class.
 * @returns {string} The composed row key.
 */
export function buildMergedRowKey(classId: string, studentId: string): string {
  return `${classId}${ROW_KEY_SEPARATOR}${studentId}`;
}

/**
 * The shared not-attempted cell filling merged columns a row's class does not
 * contribute, built once from the frozen {@link NOT_ATTEMPTED_METRIC}.
 */
const NOT_ATTEMPTED_CELL: Readonly<{
  completeness: TaskDisplayMetric;
  accuracy: TaskDisplayMetric;
  spag: TaskDisplayMetric;
}> = Object.freeze({
  completeness: NOT_ATTEMPTED_METRIC,
  accuracy: NOT_ATTEMPTED_METRIC,
  spag: NOT_ATTEMPTED_METRIC,
});

/** A merged row, as emitted by {@link mergeClassHeatmaps}. */
type MergedHeatmapRow = MergedHeatmapResult['rows'][number];

/** A merged cell: the three criterion display metrics for one task. */
type MergedHeatmapCell = MergedHeatmapRow['cells'][number];

/** A projection row as supplied to the merge, before identity is stamped. */
type ProjectionRow = ClassHeatmapProjection['rows'][number];

/**
 * Build the union of the per-class task columns, deduplicated by `taskKey` in
 * first-appearance order; the surviving column keeps the first occurrence's
 * identity.
 *
 * @param {ReadonlyArray<ClassHeatmapProjection>} projections - The per-class
 *   projections, in selected-class order.
 * @returns {MergedHeatmapTaskColumn[]} The deduplicated merged column list.
 */
function buildMergedColumns(
  projections: ReadonlyArray<ClassHeatmapProjection>
): MergedHeatmapTaskColumn[] {
  const taskColumns: MergedHeatmapTaskColumn[] = [];
  const seenTaskKeys = new Set<string>();
  for (const projection of projections) {
    for (const column of projection.taskColumns) {
      if (seenTaskKeys.has(column.taskKey)) {
        continue;
      }
      seenTaskKeys.add(column.taskKey);
      taskColumns.push(column);
    }
  }
  return taskColumns;
}

/**
 * Build one projection's `taskKey → cells index` map, reused across that
 * projection's rows: each row's `cells` index-align with the projection's
 * `taskColumns`, so the map is row-independent.
 *
 * @param {ClassHeatmapProjection} projection - The projection whose columns to index.
 * @returns {Map<string, number>} Each task key's index into the projection's
 *   `taskColumns` and its rows' `cells`.
 */
function buildCellIndexByTaskKey(projection: ClassHeatmapProjection): Map<string, number> {
  const cellIndexByTaskKey = new Map<string, number>();
  projection.taskColumns.forEach((column, index) => {
    cellIndexByTaskKey.set(column.taskKey, index);
  });
  return cellIndexByTaskKey;
}

/**
 * Expand one projection row's cells to the merged column list.
 *
 * @param {ProjectionRow} row - The projection row whose cells to expand.
 * @param {ReadonlyMap<string, number>} cellIndexByTaskKey - The row's
 *   projection's `taskKey → cells index` map, built once per projection.
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} taskColumns - The merged
 *   column list.
 * @returns {MergedHeatmapCell[]} One cell per merged column, in merged order;
 *   the shared not-attempted cell fills columns the row's class does not
 *   contribute.
 *
 * @remarks
 * Cells are matched by `taskKey` rather than by column position, so a merged
 * list that reorders or unions columns cannot mis-assign a cell. A
 * projection's own `taskColumns` are deduplicated by `taskKey`, so one map
 * entry per key is lossless; a cell absent from the row's own columns falls
 * back to the shared not-attempted cell.
 */
function buildMergedRowCells(
  row: ProjectionRow,
  cellIndexByTaskKey: ReadonlyMap<string, number>,
  taskColumns: ReadonlyArray<MergedHeatmapTaskColumn>
): MergedHeatmapCell[] {
  return taskColumns.map((column) => {
    const cellIndex = cellIndexByTaskKey.get(column.taskKey);
    const cell = cellIndex === undefined ? undefined : row.cells.at(cellIndex);
    return cell ?? NOT_ATTEMPTED_CELL;
  });
}

/**
 * Compare two resolved class display names, case-insensitively.
 *
 * @param {string} a - The first resolved class display name.
 * @param {string} b - The second resolved class display name.
 * @returns {number} Negative if `a` precedes `b`, positive if it follows, zero if equal.
 */
export function compareClassDisplayNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

/**
 * Compare two merged rows by resolved class display name, then by the shared
 * student-name ordering (which tie-breaks on `studentId`).
 *
 * @param {MergedHeatmapRow} a - The first row.
 * @param {MergedHeatmapRow} b - The second row.
 * @returns {number} Negative if `a` precedes `b`, positive if it follows, zero if equal.
 */
function compareMergedRows(a: MergedHeatmapRow, b: MergedHeatmapRow): number {
  const classCmp = compareClassDisplayNames(a.className, b.className);
  if (classCmp !== 0) {
    return classCmp;
  }
  return compareStudentNames(a, b);
}

/**
 * Merge per-class heatmap projections into the multi-class merged result.
 *
 * @param {ReadonlyArray<ClassHeatmapProjection>} projections - One projection
 *   per analysed class, in selected-class order, each carrying that class's
 *   columns, rows and source assignments (`adaptMetricsToMergedHeatmap`'s
 *   output).
 * @param {number} selectedClassCount - The number of classes selected when the
 *   result is built, including excluded and zero-instance classes.
 * @returns {MergedHeatmapResult} The multi-class merged heatmap.
 *
 * @remarks
 * `sourceAssignments` stays instance-level — one entry per contributing class
 * assignment instance, each stamped with its projection's `classId` — and is
 * deliberately never deduplicated by definition: `buildAdaptiveTierGroups`
 * counts instances per `definitionKey` to decide the `(shared definition)`
 * suffix and preserves first-appearance group order, so a definition-deduplicated
 * list would make the count permanently 1 and silently remove the
 * shared-definition header. `selectedClassCount` is passed through unchanged
 * because it counts the classes selected when the result is built — including
 * excluded and zero-instance classes — and is therefore distinct from
 * `classIds.length`.
 */
export function mergeClassHeatmaps(
  projections: ReadonlyArray<ClassHeatmapProjection>,
  selectedClassCount: number
): MergedHeatmapResult {
  const taskColumns = buildMergedColumns(projections);

  const sourceAssignments = projections.flatMap((projection) => {
    return projection.sourceAssignments.map((sourceAssignment) => {
      return {
        ...sourceAssignment,
        classId: projection.classId,
      };
    });
  });

  const classIds = projections
    .filter((projection) => projection.rows.length > 0)
    .map((projection) => projection.classId);

  const rows = projections
    .flatMap((projection) => {
      const className = resolveClassDisplayName(projection.className);
      const cellIndexByTaskKey = buildCellIndexByTaskKey(projection);
      return projection.rows.map((row): MergedHeatmapRow => {
        return {
          rowKey: buildMergedRowKey(projection.classId, row.studentId),
          classId: projection.classId,
          className,
          studentId: row.studentId,
          studentName: row.studentName,
          cells: buildMergedRowCells(row, cellIndexByTaskKey, taskColumns),
        };
      });
    })
    .toSorted(compareMergedRows);

  return { classIds, sourceAssignments, taskColumns, selectedClassCount, rows };
}

/**
 * Task Heatmap table component.
 *
 * Renders a grouped-header Ant Design Table from a structurally-narrowed
 * heatmap view model (`TaskHeatmapData`). The leading columns — the Class
 * column when more than one class is selected (via the shared
 * `buildClassColumn` helper), then Forename and Surname — are fixed at the
 * start: the name columns derive their display values from the stored
 * single-string `studentName` via the shared `splitStudentName` helper and
 * sort by their own derived value with a `studentId` tie-break. The default
 * initial order remains full-name ascending via the `rows.toSorted`
 * pre-sort with the unchanged `compareStudentNames` comparator, applied only
 * when rows carry no class identity: merged rows keep the adapter's class →
 * student-name → `studentId` order. Each task
 * column groups three metric sub-columns (Completeness, Accuracy, SPaG) with
 * score-range filters and a SPEC-ordered metric comparator.
 *
 * Column construction, popover content, per-column preview-status resolution,
 * and the adaptive assignment-tier grouping live in the co-located
 * `taskHeatmapTableColumns.tsx` helper module (extracted when this component
 * breached the 500-line split gate). The component owns local filter state
 * (keyed by column key), row sorting, the no-submissions and baseline captions,
 * and the memoised column tree.
 *
 * @see docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md §3.7
 */

import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { Table, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import type { FilterValue } from 'antd/es/table/interface';

import { compareStudentNames } from '@/services/dataAnalysis/compareStudentNames';
import { buildClassColumn } from '../shared/class/classHeatmapColumns';
import { buildStudentNameColumns } from '../shared/studentNameTableColumns';
import {
  buildAdaptiveTierGroups,
  buildTaskMetricSubColumns,
  resolveColumnPreviewStatus,
  type TaskHeatmapColumn,
  type TaskHeatmapData,
  type TaskHeatmapRow,
} from './taskHeatmapTableColumns';
import type { CellPreviewLookup } from './buildCellPreviewLookup';
import type { PreviewStatus } from './assembleMergedPreviewData';
import { BASELINE_CAPTION, buildTaskHeaderPresentation } from './taskHeatmapColumnMarking';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Render a heatmap table from a structurally-narrowed heatmap view model.
 *
 * @remarks
 * **Sticky split render.** The table sets `sticky` with Ant Design's default
 * offsets (`0`), so it renders as a header table inside
 * `.ant-table-header.ant-table-sticky-holder` above a body table inside
 * `.ant-table-body`. Ant Design copies `aria-label="Task Heatmap"` onto both
 * tables, so the accessible name resolves to two table elements. That
 * duplication is accepted (SPEC.md decision 8) and must not be deduplicated.
 *
 * **Structural-subset typing (why not generics).** The prop type is a plain
 * structural contract (`TaskHeatmapData`) rather than a generic over the two
 * adapter output types. Both `HeatmapResult` (embedded) and
 * `MergedHeatmapResult` (merged) satisfy it structurally with no casts: the
 * column element requires only `{ taskKey; taskId; taskTitle;
 * averageContribution; includedInAttemptBaseline }` plus optional
 * assignment-identity fields, and the result requires only `rows` /
 * `taskColumns` plus optional `sourceAssignments` and `selectedClassCount`
 * signals. A generic would
 * force callers to thread the adapter type through every render path for no
 * behavioural gain — the table reads only the subset it needs and branches on
 * the optional `sourceAssignments` count, never on surface identity.
 *
 * **Record-driven row identity.** Rows key on `record.rowKey ??
 * record.studentId`: merged rows carry `${classId}::${studentId}`, so a
 * student in two classes renders as two distinct rows whose previews resolve
 * through their own class row key, while the embedded path's rows carry no
 * row key and keep today's `studentId` keys.
 *
 * **Conditional Class column.** The Class column renders first, fixed at the
 * start before Forename, only when `selectedClassCount` exceeds 1 — the count
 * of classes selected when the result was built, including excluded and
 * zero-instance classes — never the contributing `classIds`; an absent count
 * (the embedded path) means no Class column.
 *
 * **Two-mode preview-status contract.** Preview status resolves per
 * `taskKey` via the optional `previewStatusByTaskKey` map when supplied
 * (present entry wins; missing entry falls back to the aggregate booleans),
 * and falls back entirely to the aggregate `isAssignmentLoading` /
 * `showAssignmentError` booleans when the map is absent — keeping the embedded
 * render byte-identical.
 *
 * **Known-error fallback.** `classPartialPreviewLookup` supplies the class
 * snapshot's known explicit `E` cells. It is consulted only while the full read
 * is pending or failed, so a settled full read always wins.
 *
 * @param {Readonly<{ heatmapResult: TaskHeatmapData; cellPreviewLookup: CellPreviewLookup | null; classPartialPreviewLookup?: CellPreviewLookup; isAssignmentLoading: boolean; showAssignmentError: boolean; previewStatusByTaskKey?: ReadonlyMap<string, PreviewStatus> }>} props - Component properties.
 * @returns {JSX.Element} The rendered table.
 */
export function TaskHeatmapTable({
  heatmapResult,
  cellPreviewLookup,
  classPartialPreviewLookup,
  isAssignmentLoading,
  showAssignmentError,
  previewStatusByTaskKey,
}: Readonly<{
  heatmapResult: TaskHeatmapData;
  cellPreviewLookup: CellPreviewLookup | null;
  classPartialPreviewLookup?: CellPreviewLookup;
  isAssignmentLoading: boolean;
  showAssignmentError: boolean;
  previewStatusByTaskKey?: ReadonlyMap<string, PreviewStatus>;
}>): JSX.Element {
  const { taskColumns, rows, sourceAssignments, selectedClassCount } = heatmapResult;

  // ── Table-level filter state lifted from the onChange callback ──────────
  const [tableFilters, setTableFilters] = useState<Record<string, FilterValue | null>>({});

  // ── Memoised derived values ─────────────────────────────────────────────

  // Pre-sort by student name ascending so the default sort order is applied
  // to the initial render — only when rows carry no class identity. Merged
  // rows keep the adapter's class → student-name → studentId order. Ant
  // Design Table applies subsequent sorter changes over the dataSource prop.
  const sortedRows = useMemo(() => {
    if (rows.some((row) => row.classId !== undefined)) {
      return rows;
    }
    return rows.toSorted(compareStudentNames);
  }, [rows]);

  // The Class column keys on the selected class count — the count of classes
  // selected when the result was built, including excluded and zero-instance
  // classes, never the contributing classIds. The explicit guard below treats
  // an absent count (the embedded path) as no Class column.
  const shouldShowClassColumn = selectedClassCount !== undefined && selectedClassCount > 1;

  // Determine whether every cell across every row is not-attempted (the "no
  // submissions" empty-state variant). The guard includes `taskColumns.length > 0`
  // to prevent a false caption when the assignment has zero tasks.
  const hasNoSubmissions = useMemo(() => {
    return (
      taskColumns.length > 0 &&
      rows.length > 0 &&
      rows.every((row) => {
        return row.cells.every((cell) => {
          return (
            cell.completeness.state === 'notAttempted' &&
            cell.accuracy.state === 'notAttempted' &&
            cell.spag.state === 'notAttempted'
          );
        });
      })
    );
  }, [rows, taskColumns]);

  // The baseline caption shows exactly when at least one task column sits
  // outside the attempt baseline; an empty column list never shows it.
  const hasBaselineOffColumn = useMemo(
    () => taskColumns.some((column) => !column.includedInAttemptBaseline),
    [taskColumns]
  );

  // Adaptive assignment-tier grouping (merged mode, ≥2 sources). Hoisted into
  // its own memo keyed on `[sourceAssignments, taskColumns]` so filter and
  // cell state changes recompute only the column tree, not the grouping.
  const tierGroups = useMemo(() => {
    return sourceAssignments && sourceAssignments.length > 1
      ? buildAdaptiveTierGroups(sourceAssignments, taskColumns)
      : null;
  }, [sourceAssignments, taskColumns]);

  const columns: TableColumnsType<TaskHeatmapRow> = useMemo(() => {
    // ── Class (conditional fixed leading column, multi-class only) ──
    // Rendered first, before Forename, only when more than one class is
    // selected; its construction lives in the shared helper module.
    const classColumn = shouldShowClassColumn ? buildClassColumn<TaskHeatmapRow>() : null;

    // ── Forename / Surname (top-level fixed columns, no children) ──
    // Both columns stay fixed at the start so the split name pair scrolls as
    // one unit while the table itself carries the sticky behaviour. Neither
    // column carries a `defaultSortOrder`: the default full-name ascending
    // order comes from the `sortedRows` pre-sort above (unchanged
    // `compareStudentNames`), and Ant Design applies the per-column derived
    // sorter only after a header click.
    const [forenameColumn, surnameColumn] = buildStudentNameColumns<TaskHeatmapRow>();

    const leadingColumns: TableColumnsType<TaskHeatmapRow> =
      classColumn === null
        ? [forenameColumn, surnameColumn]
        : [classColumn, forenameColumn, surnameColumn];

    // ── Per-task group columns (built once, indexed by task position) ─
    const groupedTaskColumns = taskColumns.map((taskColumn: TaskHeatmapColumn, taskIndex) => {
      const status = resolveColumnPreviewStatus(
        taskColumn.taskKey,
        previewStatusByTaskKey,
        isAssignmentLoading,
        showAssignmentError
      );
      const title = taskColumn.taskTitle ?? taskColumn.taskId;
      return {
        key: taskColumn.taskKey,
        ...buildTaskHeaderPresentation(title, taskColumn.averageContribution, {
          includedInAttemptBaseline: taskColumn.includedInAttemptBaseline,
        }),
        children: buildTaskMetricSubColumns(
          taskColumn,
          taskIndex,
          tableFilters,
          cellPreviewLookup,
          status.isLoading,
          status.hasError,
          classPartialPreviewLookup
        ),
      };
    });

    // ── Adaptive assignment tier (merged mode, ≥2 sources) ────────
    // Single source (including the embedded path, where `sourceAssignments`
    // is absent) renders the same two-tier DOM as today: no parent group.
    if (tierGroups) {
      const taskTierColumns = tierGroups.map((group) => {
        return {
          key: group.key,
          title: group.title,
          children: group.columnIndices.map((index) => groupedTaskColumns[index]!),
        };
      });
      return [...leadingColumns, ...taskTierColumns];
    }

    return [...leadingColumns, ...groupedTaskColumns];
  }, [
    taskColumns,
    tableFilters,
    cellPreviewLookup,
    classPartialPreviewLookup,
    isAssignmentLoading,
    showAssignmentError,
    previewStatusByTaskKey,
    tierGroups,
    shouldShowClassColumn,
  ]);

  return (
    <>
      {hasNoSubmissions && (
        <Typography.Paragraph role="status" aria-live="polite">
          No submissions yet
        </Typography.Paragraph>
      )}
      {hasBaselineOffColumn && (
        <Typography.Paragraph role="status" aria-live="polite" type="secondary">
          {BASELINE_CAPTION}
        </Typography.Paragraph>
      )}
      <Table<TaskHeatmapRow>
        rowKey={(record) => record.rowKey ?? record.studentId}
        columns={columns}
        dataSource={sortedRows}
        pagination={{ pageSize: 50, showSizeChanger: true }}
        size="small"
        bordered
        scroll={{ x: 'max-content' }}
        sticky
        aria-label="Task Heatmap"
        onChange={(_pagination, filters): void => {
          setTableFilters(filters);
        }}
      />
    </>
  );
}

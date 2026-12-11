/**
 * Shared Class column for the multi-class Task Heatmap table.
 *
 * Owns the conditional leading column's construction — its fixed placement
 * before the student-name pair, its visible class value and its display-name
 * sorter — keeping it out of `features/taskHeatmap/taskHeatmapTableColumns.tsx`,
 * which is already near the 500-line module-size gate. The class display-name
 * rule stays the shared `resolveClassDisplayName` helper; this module adds no
 * second label rule.
 */

import type { JSX } from 'react';
import { Typography } from 'antd';
import type { TableColumnType } from 'antd';

import { resolveClassDisplayName } from './classDisplay';
import { compareClassDisplayNames } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import { APP_COL_WIDTH_CLASS } from '@/theme/spacing';

/** Structural row fields required by the shared Class column. */
type ClassHeatmapTableRow = Readonly<{
  classId?: string;
  className?: string;
  studentId: string;
}>;

/**
 * Build the shared Class column for a table row type.
 *
 * The column stays fixed at the table's start edge before Forename, renders
 * each row's class display name as visible text (never tooltip-only), and
 * deliberately omits `defaultSortOrder`: the merged adapter's class →
 * student-name order stands on first render, matching the name columns'
 * pattern. The sorter compares the resolved class display name via the merge
 * module's shared `compareClassDisplayNames`, tying on `classId` then
 * `studentId`.
 *
 * @returns {TableColumnType<Row>} The Class column definition.
 */
export function buildClassColumn<Row extends ClassHeatmapTableRow>(): TableColumnType<Row> {
  return {
    key: 'class',
    title: 'Class',
    fixed: 'start',
    width: APP_COL_WIDTH_CLASS,
    sorter: {
      compare: (a: Row, b: Row): number => {
        const classComparison = compareClassDisplayNames(
          resolveClassDisplayName(a.className),
          resolveClassDisplayName(b.className)
        );
        if (classComparison !== 0) {
          return classComparison;
        }
        const idComparison = (a.classId ?? '').localeCompare(b.classId ?? '');
        if (idComparison !== 0) {
          return idComparison;
        }
        return a.studentId.localeCompare(b.studentId);
      },
    },
    render: (_: unknown, record: Row): JSX.Element => {
      const displayName = resolveClassDisplayName(record.className);
      return <Typography.Text>{displayName}</Typography.Text>;
    },
  };
}

/**
 * Contract tests for `mergeClassHeatmaps`.
 *
 * @remarks
 * This suite pins the multi-class merge contract delivered by
 * `mergeClassHeatmaps(projections, selectedClassCount)` in
 * `./heatmapAdapter.merged.multiClass`:
 *
 * Pinned contract:
 * - Input: one `ClassHeatmapProjection` per analysed class in selected-class
 *   order (columns, rows and source assignments already projected by
 *   `adaptMetricsToMergedHeatmap`), plus the number of classes selected when
 *   the result is built, including excluded and zero-instance classes.
 * - Output: the multi-class merged result — `classIds` for the classes that
 *   contributed rows in selection order, instance-level `sourceAssignments`
 *   each carrying its `classId`, `taskColumns` deduplicated by `taskKey` in
 *   first-appearance order, `selectedClassCount`, and rows carrying
 *   `rowKey`/`classId`/`className` with cells expanded to the merged column
 *   list (not-attempted fill for columns the row's class does not contribute).
 * - Row order: class display name ascending (`(unnamed class)` for a null
 *   name), then the shared `compareStudentNames` ordering within each class.
 * - Fixture policy: the merge consumes per-class projections, which are not a
 *   synthetic-corpus view (the `medium` profile is transport-shaped data and
 *   does not expose projection inputs), so local builders are used, matching
 *   the sibling merged-adapter spec's precedent.
 */

import { describe, expect, it } from 'vitest';

import type { ClassHeatmapProjection, MergedHeatmapTaskColumn } from './heatmapAdapter.merged';
import { mergeClassHeatmaps } from './heatmapAdapter.merged.multiClass';
import { compareStudentNames } from './compareStudentNames';
import { buildAdaptiveTierGroups } from '@/features/taskHeatmap/taskHeatmapTableColumns';
import { UNNAMED_CLASS_LABEL } from '@/features/shared/class/classDisplay';
import { createComputedMetricResult } from '@/test/dataAnalysis/fixtures';

// ---------------------------------------------------------------------------
// Fixture constants
// ---------------------------------------------------------------------------

// Definition keys: `dk_shared` drives the dedupe and parity cases, while
// `dk_alpha` and `dk_beta` drive the single-definition and column-union cases.
const DK_SHARED = 'dk_shared';
const DK_ALPHA = 'dk_alpha';
const DK_BETA = 'dk_beta';

/** Task IDs of the shared definition; two tasks exercise the dedupe. */
const SHARED_TASKS = ['task_shared_1', 'task_shared_2'] as const;
/** Single task ID of the alpha definition. */
const ALPHA_TASK = 'task_alpha_1';
/** Single task ID of the beta definition. */
const BETA_TASK = 'task_beta_1';

// Resolved assignment names, one per definition.
const NAME_ALPHA = 'Alpha Assessment';
const NAME_BETA = 'Beta Assessment';
const NAME_SHARED = 'Shared Topics Assessment';

/** Student ID present in two classes at once (row-key collision case). */
const SHARED_STUDENT_ID = 'shared-student';
/** Class ID of the only contributing class in the zero-instance case. */
const CLASS_ID_CONTRIBUTOR = 'class-contributor';

/**
 * Distinct computed metric values for fixture cells; any distinct values
 * work, so expectations can never pass on a swapped lookup.
 */
const METRIC_FIRST = 2;
const METRIC_SECOND = 3;
const METRIC_THIRD = 5;
const METRIC_FOURTH = 7;
const METRIC_FIFTH = 11;

// Selected-class counts, named so no test body carries a numeric literal.
const ONE_SELECTED_CLASS = 1;
const TWO_SELECTED_CLASSES = 2;
const THREE_SELECTED_CLASSES = 3;
/** Row count when one student ID appears in two selected classes. */
const TWO_MERGED_ROWS = 2;

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

/** A fixture cell: the three criterion display metrics for one task. */
type FixtureCell = ClassHeatmapProjection['rows'][number]['cells'][number];

/** A fixture row as supplied to the merge inside a projection. */
type FixtureRow = ClassHeatmapProjection['rows'][number];

/** One contributing assignment instance inside a fixture projection. */
type FixtureSourceAssignment = ClassHeatmapProjection['sourceAssignments'][number];

/**
 * Build the composite `${definitionKey}::${taskId}` task key.
 *
 * @param {string} definitionKey - The definition key.
 * @param {string} taskId - The stable task identifier.
 * @returns {string} The composite task key.
 */
function taskKeyFor(definitionKey: string, taskId: string): string {
  return `${definitionKey}::${taskId}`;
}

/**
 * Build a cell whose three criteria all carry the given computed value.
 *
 * @param {number} value - The metric value applied to all three criteria.
 * @returns {FixtureCell} A cell with computed metric results.
 */
function buildCell(value: number): FixtureCell {
  return {
    completeness: createComputedMetricResult({ value }),
    accuracy: createComputedMetricResult({ value }),
    spag: createComputedMetricResult({ value }),
  };
}

/**
 * Build one merged task-column descriptor for a fixture projection.
 *
 * @param {string} taskId - The stable task identifier.
 * @param {string} definitionKey - The owning definition key.
 * @param {string} assignmentId - The contributing assignment instance.
 * @param {string} assignmentName - The resolved assignment name.
 * @returns {MergedHeatmapTaskColumn} A full merged task-column descriptor.
 */
function buildTaskColumn(
  taskId: string,
  definitionKey: string,
  assignmentId: string,
  assignmentName: string
): MergedHeatmapTaskColumn {
  return {
    taskKey: taskKeyFor(definitionKey, taskId),
    taskId,
    taskTitle: `${taskId} title`,
    averageContribution: { effectiveWeight: 1, includedInAverage: true },
    includedInAttemptBaseline: true,
    assignmentId,
    definitionKey,
    assignmentName,
  };
}

/**
 * Build one source-assignment entry for a fixture projection.
 *
 * @param {string} assignmentId - The assignment instance identifier.
 * @param {string} definitionKey - The assignment's definition key.
 * @param {string} assignmentName - The resolved assignment name.
 * @returns {FixtureSourceAssignment} A source-assignment entry without class identity.
 */
function buildSourceAssignment(
  assignmentId: string,
  definitionKey: string,
  assignmentName: string
): FixtureSourceAssignment {
  return { assignmentId, definitionKey, assignmentName };
}

/**
 * Build one fixture row with one cell per given metric value.
 *
 * @param {string} studentId - The student identifier.
 * @param {string} studentName - The student display name.
 * @param {readonly number[]} cellValues - One metric value per task column.
 * @returns {FixtureRow} A fixture row whose cells match the given values.
 */
function buildRow(
  studentId: string,
  studentName: string,
  cellValues: readonly number[]
): FixtureRow {
  return {
    studentId,
    studentName,
    cells: cellValues.map((value) => buildCell(value)),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('mergeClassHeatmaps — two-class merge', () => {
  it('merges two classes into rows ordered by class then student name with selection-ordered classIds', () => {
    const classEightBee: ClassHeatmapProjection = {
      classId: 'class-8b',
      className: '8B',
      sourceAssignments: [buildSourceAssignment('asg-8b-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-8b-1', NAME_ALPHA)],
      rows: [
        buildRow('s-2', 'Bob', [METRIC_FIRST]),
        buildRow('s-1', 'Alice', [METRIC_SECOND]),
        buildRow('s-5', 'Sam', [METRIC_THIRD]),
        buildRow('s-4', 'Sam', [METRIC_FOURTH]),
      ],
    };
    const classSevenAy: ClassHeatmapProjection = {
      classId: 'class-7a',
      className: '7A',
      sourceAssignments: [buildSourceAssignment('asg-7a-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-7a-1', NAME_ALPHA)],
      rows: [buildRow('s-9', 'Cara', [METRIC_FIFTH]), buildRow('s-3', 'Ann', [METRIC_FIRST])],
    };

    const result = mergeClassHeatmaps([classEightBee, classSevenAy], TWO_SELECTED_CLASSES);

    // classIds follow selection order, not the name-sorted row order.
    expect(result.classIds).toEqual(['class-8b', 'class-7a']);

    // Rows are grouped by class display name ascending, then ordered by
    // student name with the studentId tie-break (Sam s-4 before Sam s-5).
    expect(result.rows.map((row) => row.rowKey)).toEqual([
      'class-7a::s-3',
      'class-7a::s-9',
      'class-8b::s-1',
      'class-8b::s-2',
      'class-8b::s-4',
      'class-8b::s-5',
    ]);

    // Every row carries its own class identity and resolved class name.
    expect(result.rows.map((row) => `${row.classId}|${row.className}`)).toEqual([
      'class-7a|7A',
      'class-7a|7A',
      'class-8b|8B',
      'class-8b|8B',
      'class-8b|8B',
      'class-8b|8B',
    ]);
  });

  it('keeps a student ID present in two classes as two rows with distinct row keys and per-class metrics', () => {
    const classOne: ClassHeatmapProjection = {
      classId: 'class-one',
      className: 'Class One',
      sourceAssignments: [buildSourceAssignment('asg-one-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-one-1', NAME_ALPHA)],
      rows: [buildRow(SHARED_STUDENT_ID, 'Sam Shared', [METRIC_FIRST])],
    };
    const classTwo: ClassHeatmapProjection = {
      classId: 'class-two',
      className: 'Class Two',
      sourceAssignments: [buildSourceAssignment('asg-two-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-two-1', NAME_ALPHA)],
      rows: [buildRow(SHARED_STUDENT_ID, 'Sam Shared', [METRIC_SECOND])],
    };

    const result = mergeClassHeatmaps([classOne, classTwo], TWO_SELECTED_CLASSES);

    // One row per (classId, studentId) pair, with distinct row keys.
    expect(result.rows).toHaveLength(TWO_MERGED_ROWS);
    expect(result.rows.map((row) => row.rowKey)).toEqual([
      'class-one::shared-student',
      'class-two::shared-student',
    ]);
    expect(result.rows.map((row) => row.studentId)).toEqual([SHARED_STUDENT_ID, SHARED_STUDENT_ID]);
    expect(result.rows.map((row) => row.classId)).toEqual(['class-one', 'class-two']);

    // Each row's cells come from its own class's metrics: the class-one row
    // carries the class-one values and would fail a swapped lookup.
    const firstRow = result.rows[0];
    const secondRow = result.rows[1];
    expect(firstRow.cells[0].completeness.value).toBe(METRIC_FIRST);
    expect(firstRow.cells[0].accuracy.value).toBe(METRIC_FIRST);
    expect(firstRow.cells[0].spag.value).toBe(METRIC_FIRST);
    expect(secondRow.cells[0].completeness.value).toBe(METRIC_SECOND);
    expect(secondRow.cells[0].accuracy.value).toBe(METRIC_SECOND);
    expect(secondRow.cells[0].spag.value).toBe(METRIC_SECOND);
  });
});

describe('mergeClassHeatmaps — column union and instance-level source assignments', () => {
  it('deduplicates task columns by taskKey for a shared definition and keeps one source assignment per class', () => {
    const classA: ClassHeatmapProjection = {
      classId: 'class-a',
      className: 'Class A',
      sourceAssignments: [buildSourceAssignment('asg-a-1', DK_SHARED, NAME_SHARED)],
      taskColumns: [
        buildTaskColumn(SHARED_TASKS[0], DK_SHARED, 'asg-a-1', NAME_SHARED),
        buildTaskColumn(SHARED_TASKS[1], DK_SHARED, 'asg-a-1', NAME_SHARED),
      ],
      rows: [buildRow('s-1', 'Ann', [METRIC_FIRST, METRIC_SECOND])],
    };
    const classB: ClassHeatmapProjection = {
      classId: 'class-b',
      className: 'Class B',
      sourceAssignments: [buildSourceAssignment('asg-b-1', DK_SHARED, NAME_SHARED)],
      taskColumns: [
        buildTaskColumn(SHARED_TASKS[0], DK_SHARED, 'asg-b-1', NAME_SHARED),
        buildTaskColumn(SHARED_TASKS[1], DK_SHARED, 'asg-b-1', NAME_SHARED),
      ],
      rows: [buildRow('s-1', 'Ann', [METRIC_THIRD, METRIC_FOURTH])],
    };

    const result = mergeClassHeatmaps([classA, classB], TWO_SELECTED_CLASSES);

    // One column set for the shared definition, deduplicated by taskKey.
    expect(result.taskColumns).toHaveLength(SHARED_TASKS.length);
    expect(result.taskColumns.map((column) => column.taskKey)).toEqual([
      taskKeyFor(DK_SHARED, SHARED_TASKS[0]),
      taskKeyFor(DK_SHARED, SHARED_TASKS[1]),
    ]);
    // The deduplicated columns keep the first contributing class's instance identity.
    expect(result.taskColumns.map((column) => column.assignmentId)).toEqual(['asg-a-1', 'asg-a-1']);

    // sourceAssignments stays instance level: one entry per class, each with
    // its own classId.
    expect(result.sourceAssignments).toEqual([
      {
        classId: 'class-a',
        ...buildSourceAssignment('asg-a-1', DK_SHARED, NAME_SHARED),
      },
      {
        classId: 'class-b',
        ...buildSourceAssignment('asg-b-1', DK_SHARED, NAME_SHARED),
      },
    ]);
  });

  it('expands every row to the merged column count and fills a short class with not-attempted metrics', () => {
    // The two-column class leads so merged order is beta then alpha and the
    // short class's fill lands before its own cell: an append-only fill fails.
    const classTwoColumns: ClassHeatmapProjection = {
      classId: 'class-b',
      className: 'Class B',
      sourceAssignments: [
        buildSourceAssignment('asg-b-2', DK_BETA, NAME_BETA),
        buildSourceAssignment('asg-b-1', DK_ALPHA, NAME_ALPHA),
      ],
      taskColumns: [
        buildTaskColumn(BETA_TASK, DK_BETA, 'asg-b-2', NAME_BETA),
        buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-b-1', NAME_ALPHA),
      ],
      rows: [buildRow('s-1', 'Ann', [METRIC_THIRD, METRIC_SECOND])],
    };
    const classOneColumn: ClassHeatmapProjection = {
      classId: 'class-a',
      className: 'Class A',
      sourceAssignments: [buildSourceAssignment('asg-a-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-a-1', NAME_ALPHA)],
      rows: [buildRow('s-1', 'Ann', [METRIC_FIRST])],
    };

    const result = mergeClassHeatmaps([classTwoColumns, classOneColumn], TWO_SELECTED_CLASSES);

    // Merged columns are the taskKey union in first-appearance order.
    expect(result.taskColumns.map((column) => column.taskKey)).toEqual([
      taskKeyFor(DK_BETA, BETA_TASK),
      taskKeyFor(DK_ALPHA, ALPHA_TASK),
    ]);

    // Every row expands to the merged column count.
    const mergedColumnCount = result.taskColumns.length;
    for (const row of result.rows) {
      expect(row.cells).toHaveLength(mergedColumnCount);
    }

    // The short class's row: the filled beta position first, its own alpha cell second.
    const shortClassRow = result.rows.find((row) => row.classId === 'class-a')!;
    const filledCellMetrics = Object.values(shortClassRow.cells[0]);
    for (const metric of filledCellMetrics) {
      expect(metric.state).toBe('notAttempted');
      expect(metric.value).toBe('N');
    }
    expect(shortClassRow.cells[1].completeness.value).toBe(METRIC_FIRST);

    // The two-column class's own cells keep their values at both positions.
    const twoColumnRow = result.rows.find((row) => row.classId === 'class-b')!;
    expect(twoColumnRow.cells.map((cell) => cell.completeness.value)).toEqual([
      METRIC_THIRD,
      METRIC_SECOND,
    ]);

    // sourceAssignments keeps projection order — the two-column class's own
    // sequence, then the short class's — so a definition-regrouping merge fails.
    expect(
      result.sourceAssignments.map((entry) => `${entry.classId}:${entry.definitionKey}`)
    ).toEqual(['class-b:dk_beta', 'class-b:dk_alpha', 'class-a:dk_alpha']);
  });
});

describe('mergeClassHeatmaps — class naming, single-class parity and selected count', () => {
  it('resolves a null class name to the unnamed class label and orders rows by the resolved display name', () => {
    const nullClass: ClassHeatmapProjection = {
      classId: 'class-null',
      className: null,
      sourceAssignments: [buildSourceAssignment('asg-null-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-null-1', NAME_ALPHA)],
      rows: [buildRow('s-1', 'Ann', [METRIC_FIRST])],
    };
    const artClass: ClassHeatmapProjection = {
      classId: 'class-art',
      className: 'Art',
      sourceAssignments: [buildSourceAssignment('asg-art-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-art-1', NAME_ALPHA)],
      rows: [buildRow('s-2', 'Bob', [METRIC_SECOND])],
    };
    const biologyClass: ClassHeatmapProjection = {
      classId: 'class-bio',
      className: 'Biology',
      sourceAssignments: [buildSourceAssignment('asg-bio-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-bio-1', NAME_ALPHA)],
      rows: [buildRow('s-3', 'Cara', [METRIC_THIRD])],
    };

    // Pass the classes in a deliberately non-alphabetical selection order.
    const result = mergeClassHeatmaps([biologyClass, nullClass, artClass], THREE_SELECTED_CLASSES);

    // Rows are grouped by the resolved display name ascending, with the
    // unnamed class resolving to the shared label.
    expect(result.rows.map((row) => [row.className, row.studentId])).toEqual([
      [UNNAMED_CLASS_LABEL, 's-1'],
      ['Art', 's-2'],
      ['Biology', 's-3'],
    ]);
    expect(result.rows[0].classId).toBe('class-null');
  });

  it('reproduces single-class tier grouping and student-name row order for repeated definition instances', () => {
    const input: ClassHeatmapProjection = {
      classId: 'class-single',
      className: 'Single Class',
      sourceAssignments: [
        buildSourceAssignment('asg-s-1', DK_SHARED, NAME_SHARED),
        buildSourceAssignment('asg-s-2', DK_SHARED, NAME_SHARED),
        buildSourceAssignment('asg-s-3', DK_BETA, NAME_BETA),
      ],
      taskColumns: [
        buildTaskColumn(SHARED_TASKS[0], DK_SHARED, 'asg-s-1', NAME_SHARED),
        buildTaskColumn(SHARED_TASKS[1], DK_SHARED, 'asg-s-1', NAME_SHARED),
        buildTaskColumn(BETA_TASK, DK_BETA, 'asg-s-3', NAME_BETA),
      ],
      rows: [
        buildRow('s-3', 'Carol', [METRIC_FIRST, METRIC_SECOND, METRIC_THIRD]),
        buildRow('s-1', 'Alice', [METRIC_FOURTH, METRIC_FIFTH, METRIC_FIRST]),
        buildRow('s-2', 'Bob', [METRIC_SECOND, METRIC_THIRD, METRIC_FOURTH]),
      ],
    };

    const result = mergeClassHeatmaps([input], ONE_SELECTED_CLASS);

    // The merged columns pass the single class's columns through unchanged.
    expect(result.taskColumns).toEqual(input.taskColumns);

    // Tier grouping computed from the merged result deep-equals the grouping
    // derived from the input's own source assignments with classId
    // added, so the repeated definition keeps the shared-definition suffix and
    // the first-appearance group order.
    const expectedGroups = buildAdaptiveTierGroups(
      input.sourceAssignments.map((entry) => ({ ...entry, classId: input.classId })),
      input.taskColumns
    );
    const mergedGroups = buildAdaptiveTierGroups(result.sourceAssignments, result.taskColumns);
    expect(mergedGroups).toEqual(expectedGroups);

    // Group order and the shared-definition suffix are pinned explicitly.
    expect(mergedGroups.map((group) => group.key)).toEqual([DK_SHARED, DK_BETA]);
    expect(mergedGroups[0].title).toBe(`${NAME_SHARED} (shared definition)`);
    expect(mergedGroups[1].title).toBe(NAME_BETA);

    // Row order within the single class equals the shared student-name order.
    const expectedStudentOrder = [...input.rows]
      .toSorted(compareStudentNames)
      .map((row) => row.studentId);
    expect(result.rows.map((row) => row.studentId)).toEqual(expectedStudentOrder);

    // Single-class parity of the merged metadata.
    expect(result.classIds).toEqual(['class-single']);
    expect(result.selectedClassCount).toBe(ONE_SELECTED_CLASS);
  });

  it('records two selected classes when only one contributes, keeping classIds at the contributing class', () => {
    const contributor: ClassHeatmapProjection = {
      classId: CLASS_ID_CONTRIBUTOR,
      className: 'Contributor Class',
      sourceAssignments: [buildSourceAssignment('asg-contributor-1', DK_ALPHA, NAME_ALPHA)],
      taskColumns: [buildTaskColumn(ALPHA_TASK, DK_ALPHA, 'asg-contributor-1', NAME_ALPHA)],
      rows: [buildRow('s-1', 'Ann', [METRIC_FIRST])],
    };

    // Two classes were selected, but only one produced a projection.
    const result = mergeClassHeatmaps([contributor], TWO_SELECTED_CLASSES);

    expect(result.selectedClassCount).toBe(TWO_SELECTED_CLASSES);
    expect(result.classIds).toEqual([CLASS_ID_CONTRIBUTOR]);
    expect(result.rows.map((row) => row.classId)).toEqual([CLASS_ID_CONTRIBUTOR]);
    expect(result.rows.map((row) => row.rowKey)).toEqual([`${CLASS_ID_CONTRIBUTOR}::s-1`]);
    expect(result.sourceAssignments.map((entry) => entry.classId)).toEqual([CLASS_ID_CONTRIBUTOR]);
  });
});

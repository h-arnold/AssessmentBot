/**
 * Tests for `TaskHeatmapTable`'s merged class-aware controls: the Class column
 * sorter's display-name comparison and tie-breaks, and the unchanged
 * score-range filter and pagination behaviour for merged rows.
 *
 * The conditional Class column, `classId::studentId` row identity and the
 * class-then-student ordering live in
 * `TaskHeatmapTable.merged.multiClass.spec.tsx`.
 */

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import {
  screen,
  cleanup,
  waitFor,
  within,
  fireEvent,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import { mergeClassHeatmaps } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import { UNNAMED_CLASS_LABEL } from '@/features/shared/class/classDisplay';
import { buildCell, getRenderedRowKeys } from '@/test/taskHeatmapTableTestHelpers';
import {
  buildMediumMergedResult,
  MEDIUM_TWO_CLASS_COUNT,
  renderTable,
} from '@/test/taskHeatmap/mergedClassAwareTableTestSupport';

let user: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  user = userEvent.setup();
});
afterEach(() => {
  cleanup();
});

// ===========================================================================
// Class column sorter and unchanged controls
//
// These suites cover the merged table's Class sorter tie-breaks and the
// unchanged score-range filter and pagination behaviour for merged rows.
// ===========================================================================

// ---------------------------------------------------------------------------
// Equal-class-name sorter fixture (local boundary)
//
// Boundary fixture: the canonical profiles express no two classes with equal
// display names (only one `medium` class has a null name), so the Class
// sorter's classId and studentId tie-breaks need two null-named classes built
// locally and merged through the real merge, which resolves both to
// `(unnamed class)`. Within each class the student-name order disagrees with
// the studentId order, so a name-based fallback comparator would fail.
// ---------------------------------------------------------------------------

/** First tied class's ID (sorts before the second). */
const TIED_CLASS_A_ID = 'class-a';
/** Second tied class's ID. */
const TIED_CLASS_B_ID = 'class-b';
/** The tied classes' definition key. */
const TIED_DEFINITION_KEY = 'def-tie';
/** The tied classes' task ID. */
const TIED_TASK_ID = 'task-1';
/** The tied classes' rendered task title. */
const TIED_TASK_TITLE = 'Tie Task';

/** The first tied class's students: name order disagrees with studentId order. */
const TIED_CLASS_A_STUDENTS = [
  { studentId: 's-2', studentName: 'Zed Aardvark' },
  { studentId: 's-9', studentName: 'Amy Ashdown' },
] as const;

/** The second tied class's students: name order disagrees with studentId order. */
const TIED_CLASS_B_STUDENTS = [
  { studentId: 's-1', studentName: 'Dan Eyre' },
  { studentId: 's-4', studentName: 'Bernice Cole' },
] as const;

/** Ascending Class-sorted order: equal class names resolve by classId, then studentId. */
const TIED_ASCENDING_ROW_KEYS = [
  `${TIED_CLASS_A_ID}::s-2`,
  `${TIED_CLASS_A_ID}::s-9`,
  `${TIED_CLASS_B_ID}::s-1`,
  `${TIED_CLASS_B_ID}::s-4`,
];

/** Descending Class-sorted order: the full comparator inverted. */
const TIED_DESCENDING_ROW_KEYS = [
  `${TIED_CLASS_B_ID}::s-4`,
  `${TIED_CLASS_B_ID}::s-1`,
  `${TIED_CLASS_A_ID}::s-9`,
  `${TIED_CLASS_A_ID}::s-2`,
];

/**
 * Build one tied-class-name projection for the sorter fixture.
 *
 * @param {string} classId - The projection's class ID.
 * @param {ReadonlyArray<Readonly<{ studentId: string; studentName: string }>>} students -
 *   The projection's students.
 * @returns {ClassHeatmapProjection} One tied-class projection with a null stored name.
 */
function buildTiedClassProjection(
  classId: string,
  students: ReadonlyArray<Readonly<{ studentId: string; studentName: string }>>
): ClassHeatmapProjection {
  return {
    classId,
    className: null,
    sourceAssignments: [
      {
        assignmentId: `assignment-${classId}`,
        definitionKey: TIED_DEFINITION_KEY,
        assignmentName: 'Tie Assignment',
      },
    ],
    taskColumns: [
      {
        taskKey: `${TIED_DEFINITION_KEY}::${TIED_TASK_ID}`,
        taskId: TIED_TASK_ID,
        taskTitle: TIED_TASK_TITLE,
        averageContribution: { effectiveWeight: 1, includedInAverage: true },
        includedInAttemptBaseline: true,
        assignmentId: `assignment-${classId}`,
        definitionKey: TIED_DEFINITION_KEY,
        assignmentName: 'Tie Assignment',
      },
    ],
    rows: students.map((student) => {
      return {
        studentId: student.studentId,
        studentName: student.studentName,
        cells: [buildCell({})],
      };
    }),
  };
}

/**
 * Build a two-class merged result whose classes share one display name.
 *
 * @remarks
 * Both classes carry a null stored name, so the real merge resolves both to
 * `(unnamed class)`. Within each class the student-name order disagrees with
 * the studentId order, so a comparator that fell back to student name instead
 * of `studentId` would invert each class's rows. The cross-class student
 * names also interleave under the merge's own student-name tie-break, so a
 * comparator without a classId level fails too.
 *
 * @returns {MergedHeatmapResult} A merged result with two equal class names.
 */
function buildTiedClassNamesMergedResult(): MergedHeatmapResult {
  return mergeClassHeatmaps(
    [
      buildTiedClassProjection(TIED_CLASS_A_ID, TIED_CLASS_A_STUDENTS),
      buildTiedClassProjection(TIED_CLASS_B_ID, TIED_CLASS_B_STUDENTS),
    ],
    MEDIUM_TWO_CLASS_COUNT
  );
}

/**
 * Compare two strings for order-independent multiset comparisons.
 *
 * @param {string} a - The first string.
 * @param {string} b - The second string.
 * @returns {number} Negative when `a` precedes `b`, positive when it follows.
 */
function compareStrings(a: string, b: string): number {
  return a.localeCompare(b);
}

// ---------------------------------------------------------------------------
// Differing-class-names sorter fixture (canonical medium)
//
// The canonical medium two-class merged result pairs class-0's null name —
// resolved to `(unnamed class)` — with the named `Synthetic Class 2`, so the
// Class sorter's primary display-name comparison, which the equal-name
// fixture above cannot reach, orders the two groups.
// ---------------------------------------------------------------------------

/** The two display-name groups the medium two-class result must hold. */
const DIFFERING_NAME_GROUP_COUNT = 2;

/**
 * Build the expected ascending Class-sorted row keys for one merged result.
 *
 * @remarks
 * Independent oracle over the composed merged rows: `(unnamed class)` precedes
 * the named class ascending, and within one display-name group every row ties
 * on class name and classId, so the comparator's studentId tie-break orders
 * the group.
 *
 * @param {MergedHeatmapResult['rows']} rows - The merged result's rows.
 * @returns {string[]} The expected ascending Class-sorted row keys.
 */
function buildClassSortedRowKeys(rows: MergedHeatmapResult['rows']): string[] {
  const byStudentId = (a: (typeof rows)[number], b: (typeof rows)[number]): number =>
    a.studentId.localeCompare(b.studentId);
  const unnamedRows = rows.filter((row) => row.className === UNNAMED_CLASS_LABEL);
  const namedRows = rows.filter((row) => row.className !== UNNAMED_CLASS_LABEL);
  return [...unnamedRows.toSorted(byStudentId), ...namedRows.toSorted(byStudentId)].map(
    (row) => row.rowKey
  );
}

describe('TaskHeatmapTable Class column sorter', () => {
  it('sorts by class display name and resolves equal class names by classId then studentId on Class header clicks', async () => {
    const result = buildTiedClassNamesMergedResult();
    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    const classHeader = screen.getByRole('columnheader', { name: 'Class' });
    const sorter = classHeader.querySelector('.ant-table-column-sorters');
    expect(sorter).toBeInTheDocument();

    // First click: ascending. Both classes display as "(unnamed class)", so
    // the classId tie-break keeps each class's rows together and ordered by
    // studentId — a comparator without the classId level would interleave the
    // classes by student name, and one that fell back to student name instead
    // of studentId would invert each class's rows.
    await user.click(sorter!);
    expect(getRenderedRowKeys(container)).toEqual(TIED_ASCENDING_ROW_KEYS);

    // Second click: descending inverts the full comparator, so the classId
    // tie-break still keeps each class's rows contiguous.
    await user.click(sorter!);
    expect(getRenderedRowKeys(container)).toEqual(TIED_DESCENDING_ROW_KEYS);
  });

  it('sorts differing class display names ascending then descending on Class header clicks', async () => {
    const result = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);

    // Fixture guards: the two-class medium result must pair the unnamed class
    // with exactly one named class, so the sorter's primary display-name
    // comparison — not the classId or studentId tie-breaks — orders the
    // groups; and the Class-sorted order must differ from the merged default
    // order, so the ascending click cannot pass vacuously.
    const displayNames = new Set(result.rows.map((row) => row.className));
    if (displayNames.size !== DIFFERING_NAME_GROUP_COUNT || !displayNames.has(UNNAMED_CLASS_LABEL)) {
      throw new Error(
        'Fixture precondition: the medium two-class fixture must mix the unnamed class with one named class.'
      );
    }
    const ascendingRowKeys = buildClassSortedRowKeys(result.rows);
    const mergedOrder = result.rows.map((row) => row.rowKey);
    if (ascendingRowKeys.every((key, index) => key === mergedOrder[index])) {
      throw new Error(
        'Fixture precondition: the Class-sorted ascending order must differ from the merged default order.'
      );
    }

    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    const classHeader = screen.getByRole('columnheader', { name: 'Class' });
    const sorter = classHeader.querySelector('.ant-table-column-sorters');
    expect(sorter).toBeInTheDocument();

    // First click: ascending — `(unnamed class)` precedes the named class,
    // and each display-name group's rows follow the studentId tie-break.
    await user.click(sorter!);
    expect(getRenderedRowKeys(container)).toEqual(ascendingRowKeys);

    // Second click: descending inverts the full comparator, so the named
    // class group now leads and each group's rows are reversed.
    await user.click(sorter!);
    expect(getRenderedRowKeys(container)).toEqual(ascendingRowKeys.toReversed());
  });
});

describe('TaskHeatmapTable merged filters and pagination', () => {
  // The dropdown-spec-proven happy-dom pattern: rc-slider reads the deprecated
  // `which`/`keyCode` fields, which userEvent.keyboard leaves at zero, so the
  // keyboard step is dispatched with explicit key codes.
  const ARROW_RIGHT_KEY = 'ArrowRight';
  const ARROW_RIGHT_KEY_CODE = 39;
  /** Inclusive lower bound the one-step filter lands on (one slider step up from 0). */
  const FILTER_MIN_INCLUSIVE_SCORE = 0.5;
  /** The aria-label text separating a cell label's task title from its metric name. */
  const COMPLETENESS_LABEL_MARK = ', Completeness:';

  /**
   * Read one rendered row's first-task Completeness label prefix.
   *
   * @param {Element} row - The rendered table row.
   * @returns {string} The `<studentName>, <taskTitle>, Completeness:` prefix, or an
   *   empty string when the row carries no completeness cell.
   */
  function getRowLabelPrefix(row: Element): string {
    const labelCell = [...row.querySelectorAll('td')].find((cell) =>
      (cell.getAttribute('aria-label') ?? '').includes(COMPLETENESS_LABEL_MARK)
    );
    if (labelCell === undefined) {
      return '';
    }
    const label = labelCell.getAttribute('aria-label') ?? '';
    return label.slice(0, label.indexOf(COMPLETENESS_LABEL_MARK) + COMPLETENESS_LABEL_MARK.length);
  }

  /**
   * Read every rendered body row's first-task Completeness label prefix.
   *
   * @remarks
   * Row-key forms differ across the red/green boundary (bare `studentId` vs
   * `classId::studentId`), so the filtered row set is compared through these
   * key-form-independent label prefixes rather than `data-row-key` values.
   *
   * @param {HTMLElement} container - The rendered container.
   * @returns {string[]} Prefixes in rendered row order.
   */
  function getRenderedRowLabelPrefixes(container: HTMLElement): string[] {
    return [
      ...container.querySelectorAll(':scope .ant-table-body tbody tr.ant-table-row'),
    ].map((row) => getRowLabelPrefix(row));
  }

  it('filters merged rows with a per-task score-range filter', async () => {
    const result = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);
    // Fixture guard: label prefixes identify rows only while student names are
    // unique across the whole merged row set.
    const studentNames = result.rows.map((row) => row.studentName);
    if (new Set(studentNames).size !== studentNames.length) {
      throw new Error('Fixture precondition: merged fixture student names must be unique.');
    }
    // Independent oracle over the composed rows: the first task column's
    // completeness must be computed and within the stepped range.
    const expectedRows = result.rows.filter((row) => {
      const completeness = row.cells.at(0)?.completeness;
      return (
        completeness?.state === 'computed' &&
        completeness.value >= FILTER_MIN_INCLUSIVE_SCORE
      );
    });
    if (expectedRows.length === 0 || expectedRows.length === result.rows.length) {
      throw new Error(
        'Fixture precondition: the filter must drop at least one row and keep at least one.'
      );
    }
    const firstTaskColumn = result.taskColumns.at(0);
    if (firstTaskColumn === undefined) {
      throw new Error('Fixture precondition: the merged fixture must carry a task column.');
    }
    const firstTaskTitle = firstTaskColumn.taskTitle ?? firstTaskColumn.taskId;
    const expectedPrefixes = expectedRows.map(
      (row) => `${row.studentName}, ${firstTaskTitle}${COMPLETENESS_LABEL_MARK}`
    );

    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    const task1CompletenessHeader = screen.getAllByRole('columnheader', {
      name: /completeness/i,
    })[0];
    const filterButton = within(task1CompletenessHeader).getByRole('button');
    await user.click(filterButton);

    const sliders = await screen.findAllByRole('slider');
    const lowerHandle = sliders.find(
      (handle): boolean => handle.getAttribute('aria-valuenow') === '0'
    );
    expect(lowerHandle).toBeDefined();

    // One keyboard step moves the lower bound to 0.5 and confirms the filter,
    // dropping the not-attempted, error and zero-score rows.
    fireEvent.keyDown(lowerHandle!, {
      key: ARROW_RIGHT_KEY,
      keyCode: ARROW_RIGHT_KEY_CODE,
      which: ARROW_RIGHT_KEY_CODE,
    });
    fireEvent.keyUp(lowerHandle!, {
      key: ARROW_RIGHT_KEY,
      keyCode: ARROW_RIGHT_KEY_CODE,
      which: ARROW_RIGHT_KEY_CODE,
    });

    await waitFor(() => {
      expect(getRenderedRowLabelPrefixes(container).toSorted(compareStrings)).toEqual(
        expectedPrefixes.toSorted(compareStrings)
      );
    });
  });

  it('paginates merged rows fifty per page with a size changer', () => {
    const base = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);
    // Pagination boundary fixture: no canonical class carries more than fifty
    // students, so the merged rows are cloned with suffixed identities to
    // exceed the page size.
    const EXPECTED_PAGE_SIZE = 50;
    const PAGINATION_CLONE_COPIES = 3;
    const clonedRows = [...base.rows];
    for (let copyIndex = 1; copyIndex <= PAGINATION_CLONE_COPIES; copyIndex += 1) {
      for (const row of base.rows) {
        const studentId = `${row.studentId}-copy-${copyIndex}`;
        clonedRows.push({
          ...row,
          rowKey: `${row.classId}::${studentId}`,
          studentId,
          studentName: `${row.studentName} (copy ${copyIndex})`,
        });
      }
    }
    const result: MergedHeatmapResult = { ...base, rows: clonedRows };

    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // Fifty merged rows per page, with the size changer available.
    expect(
      container.querySelectorAll(':scope .ant-table-body tbody tr.ant-table-row')
    ).toHaveLength(EXPECTED_PAGE_SIZE);
    expect(container.querySelector(':scope .ant-pagination')).not.toBeNull();
    expect(
      container.querySelector(':scope .ant-pagination .ant-pagination-options .ant-select')
    ).not.toBeNull();
  });
});

/**
 * Tests for `TaskHeatmapTable`'s merged class-aware contract: the conditional
 * fixed Class column keyed on `selectedClassCount`, `classId::studentId` row
 * identity for shared student IDs, and the class-then-student ordering of
 * merged rows.
 *
 * The Class column sorter and the unchanged score-range filter and pagination
 * behaviour for merged rows live in
 * `TaskHeatmapTable.merged.multiClassControls.spec.tsx`.
 */

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  MergedHeatmapResult,
  MergedHeatmapTaskColumn,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import { compareStudentNames } from '@/services/dataAnalysis/compareStudentNames';
import { UNNAMED_CLASS_LABEL } from '@/features/shared/class/classDisplay';
import type { CellPreviewData, CellPreviewLookup } from './buildCellPreviewLookup';
import { buildCell, getRenderedRowKeys } from '@/test/taskHeatmapTableTestHelpers';
import {
  buildMediumMergedResult,
  MEDIUM_ONE_CLASS_COUNT,
  MEDIUM_TWO_CLASS_COUNT,
  remountLastRenderedTable,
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
// Merged Class column, row identity and ordering
//
// These suites cover the merged table's class-aware contract: the conditional
// fixed Class column keyed on `selectedClassCount` (never `classIds.length`),
// `classId::studentId` row identity for shared student IDs, and the class-
// then-student ordering with contiguous class groups.
// ===========================================================================

// ---------------------------------------------------------------------------
// Shared-student collision fixture (local boundary)
//
// Boundary fixture: the canonical profiles contain no `studentId` shared
// across classes, so the row-identity collision is expressed locally as a
// merged result whose two classes each carry the same student.
// ---------------------------------------------------------------------------

/** First colliding class's ID. */
const COLLISION_CLASS_A_ID = 'class-collision-a';
/** Second colliding class's ID. */
const COLLISION_CLASS_B_ID = 'class-collision-b';
/** The student ID shared by both colliding classes. */
const COLLISION_STUDENT_ID = 's-shared';
/** The shared student's display name. */
const COLLISION_STUDENT_NAME = 'Darcy Quinn';
/** The collision fixture's definition key. */
const COLLISION_DEFINITION_KEY = 'def-collision';
/** The collision fixture's task ID. */
const COLLISION_TASK_ID = 'task-1';
/** The collision fixture's rendered task title. */
const COLLISION_TASK_TITLE = 'Collision Task';
/** The collision fixture's composite task key. */
const COLLISION_TASK_KEY = `${COLLISION_DEFINITION_KEY}::${COLLISION_TASK_ID}`;
/** The shared student's completeness score in the first colliding class. */
const COLLISION_CLASS_A_SCORE = 4;
/** The shared student's completeness score in the second colliding class. */
const COLLISION_CLASS_B_SCORE = 2;
/** Row count of the collision fixture. */
const COLLISION_ROW_COUNT = 2;

/**
 * Build one collision-fixture row for one colliding class.
 *
 * @param {string} classId - The row's class ID; also composes its row key.
 * @param {string} className - The row's resolved class display name.
 * @param {number} completenessValue - The row's completeness score.
 * @returns {MergedHeatmapResult['rows'][number]} One collision-fixture row.
 */
function buildCollisionRowForClass(
  classId: string,
  className: string,
  completenessValue: number
): MergedHeatmapResult['rows'][number] {
  return {
    rowKey: `${classId}::${COLLISION_STUDENT_ID}`,
    classId,
    className,
    studentId: COLLISION_STUDENT_ID,
    studentName: COLLISION_STUDENT_NAME,
    cells: [buildCell({ completenessValue })],
  };
}

/**
 * Build a two-class merged result where both classes carry the SAME student ID.
 *
 * @returns {MergedHeatmapResult} A merged result whose rows collide on `studentId`.
 */
function buildCollisionMergedResult(): MergedHeatmapResult {
  const taskColumns: MergedHeatmapTaskColumn[] = [
    {
      taskKey: COLLISION_TASK_KEY,
      taskId: COLLISION_TASK_ID,
      taskTitle: COLLISION_TASK_TITLE,
      averageContribution: { effectiveWeight: 1, includedInAverage: true },
      includedInAttemptBaseline: true,
      assignmentId: 'assignment-collision-a',
      definitionKey: COLLISION_DEFINITION_KEY,
      assignmentName: 'Collision Assignment',
    },
  ];
  return {
    classIds: [COLLISION_CLASS_A_ID, COLLISION_CLASS_B_ID],
    sourceAssignments: [
      {
        classId: COLLISION_CLASS_A_ID,
        assignmentId: 'assignment-collision-a',
        definitionKey: COLLISION_DEFINITION_KEY,
        assignmentName: 'Collision Assignment',
      },
      {
        classId: COLLISION_CLASS_B_ID,
        assignmentId: 'assignment-collision-b',
        definitionKey: COLLISION_DEFINITION_KEY,
        assignmentName: 'Collision Assignment',
      },
    ],
    taskColumns,
    selectedClassCount: MEDIUM_TWO_CLASS_COUNT,
    rows: [
      buildCollisionRowForClass(COLLISION_CLASS_A_ID, 'Class Alpha', COLLISION_CLASS_A_SCORE),
      buildCollisionRowForClass(COLLISION_CLASS_B_ID, 'Class Beta', COLLISION_CLASS_B_SCORE),
    ],
  };
}

/**
 * Collapse a per-row class-name sequence to one entry per contiguous run.
 *
 * @param {ReadonlyArray<string | undefined>} classNames - Class names in render order.
 * @returns {Array<string | undefined>} One entry per contiguous class run.
 */
function collapseToContiguousRuns(
  classNames: ReadonlyArray<string | undefined>
): Array<string | undefined> {
  const runs: Array<string | undefined> = [];
  let lastRun: string | undefined;
  for (const className of classNames) {
    if (lastRun === className) {
      continue;
    }
    runs.push(className);
    lastRun = className;
  }
  return runs;
}

/**
 * Read the first header row's cell texts in document order.
 *
 * @param {HTMLElement} container - The rendered container.
 * @returns {string[]} The leading header row's texts.
 */
function getFirstHeaderRowTexts(container: HTMLElement): string[] {
  return [...container.querySelectorAll(':scope .ant-table-header thead tr:first-child th')].map(
    (header) => header.textContent ?? ''
  );
}

/**
 * Find a header label's index in the first header row, failing loudly when absent.
 *
 * @param {string[]} texts - The first header row's texts.
 * @param {string} label - The header label to find.
 * @returns {number} The label's column position.
 */
function indexOfHeaderText(texts: string[], label: string): number {
  if (!texts.includes(label)) {
    throw new Error(`Expected a "${label}" column header in the leading header row.`);
  }
  return texts.indexOf(label);
}

/**
 * Open one metric cell's popover by its exact accessible label and return the
 * popover node.
 *
 * @remarks
 * Mirrors `openTaskPopover`'s remount pattern: antd v6 reuses a single popup
 * node across triggers and under jsdom never rebinds it to a second trigger,
 * so each popover opens on a fresh mount of the captured render props (via the
 * support module's `remountLastRenderedTable`).
 *
 * @param {string} accessibleLabel - The cell's exact accessible label.
 * @returns {Promise<HTMLElement>} The opened Ant Design popover element.
 */
async function openPopoverForAccessibleLabel(accessibleLabel: string): Promise<HTMLElement> {
  remountLastRenderedTable();
  const cell = screen.getAllByLabelText((content): boolean => content === accessibleLabel)[0];
  const trigger = cell.querySelector('button');
  expect(trigger).toBeInTheDocument();
  await user.hover(trigger!);
  await waitFor(() => {
    const popovers = document.querySelectorAll('.ant-popover');
    const last = [...popovers].pop() ?? null;
    const inner = last?.querySelector('.ant-popover-content');
    expect(inner).toBeTruthy();
    expect((inner as HTMLElement)?.childElementCount ?? 0).toBeGreaterThan(0);
  });
  const popovers = document.querySelectorAll('.ant-popover');
  return ([...popovers].pop() ?? null) as HTMLElement;
}

describe('TaskHeatmapTable merged class column', () => {
  it('hides the Class column when a single class is selected', () => {
    const result = buildMediumMergedResult(MEDIUM_ONE_CLASS_COUNT, MEDIUM_ONE_CLASS_COUNT);
    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    expect(screen.queryByRole('columnheader', { name: 'Class' })).not.toBeInTheDocument();

    // The leading column order is unchanged: Forename then Surname.
    const texts = getFirstHeaderRowTexts(container);
    expect(indexOfHeaderText(texts, 'Forename')).toBeLessThan(indexOfHeaderText(texts, 'Surname'));
  });

  it('renders the Class column first, before Forename, fixed at the start, when two classes are selected', () => {
    const result = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);
    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // Fixed-start rendering, asserted the way the sticky split renders it.
    const classHeader = screen.getByRole('columnheader', { name: 'Class' });
    expect(classHeader).toHaveClass('ant-table-cell-fix-start');

    // First column header, preceding Forename and Surname.
    const texts = getFirstHeaderRowTexts(container);
    const classIndex = indexOfHeaderText(texts, 'Class');
    expect(classIndex).toBe(0);
    expect(classIndex).toBeLessThan(indexOfHeaderText(texts, 'Forename'));
    expect(indexOfHeaderText(texts, 'Forename')).toBeLessThan(indexOfHeaderText(texts, 'Surname'));
  });

  it('keeps the Class column and renders only the contributing class rows when two classes are selected but one contributes none', () => {
    const result = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_ONE_CLASS_COUNT);
    if (result.classIds.length !== MEDIUM_ONE_CLASS_COUNT) {
      throw new Error('Fixture precondition: one class must contribute rows.');
    }
    const contributingClassIds = new Set(result.rows.map((row) => row.classId));
    if (contributingClassIds.size !== MEDIUM_ONE_CLASS_COUNT) {
      throw new Error('Fixture precondition: rows must come from one contributing class.');
    }
    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // The Class column keys on the selected class count (2), which exceeds the
    // contributing class count (1), so it must still render.
    expect(screen.getByRole('columnheader', { name: 'Class' })).toBeInTheDocument();

    // Only the contributing class's rows render, in the merged result's order.
    const renderedKeys = getRenderedRowKeys(container);
    expect(renderedKeys).toEqual(result.rows.map((row) => row.rowKey));
    for (const rowKey of renderedKeys) {
      expect(rowKey).toContain(`${result.classIds[0]}::`);
    }
  });

  it('hides the Class column when the selected class count is one despite two contributing classes', () => {
    const result = buildMediumMergedResult(MEDIUM_ONE_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);
    if (result.classIds.length !== MEDIUM_TWO_CLASS_COUNT) {
      throw new Error('Fixture precondition: two classes must contribute rows.');
    }
    renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // Visibility keys on the selected class count (1), never classIds.length (2).
    expect(screen.queryByRole('columnheader', { name: 'Class' })).not.toBeInTheDocument();
  });
});

describe('TaskHeatmapTable merged row identity and preview resolution', () => {
  it('keys rows on classId::studentId so a student in two classes renders as two distinct rows', () => {
    const result = buildCollisionMergedResult();
    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // Both rows render, each under its own composite row key.
    expect(
      container.querySelectorAll(':scope .ant-table-body tbody tr.ant-table-row')
    ).toHaveLength(COLLISION_ROW_COUNT);
    expect(getRenderedRowKeys(container)).toEqual(result.rows.map((row) => row.rowKey));
  });

  it('resolves each shared-student row preview through its own class row key', async () => {
    const result = buildCollisionMergedResult();
    const classACellData: CellPreviewData = {
      artifactType: 'TEXT',
      artifactContent: 'Alpha class evidence',
      reasoning: { completeness: null, accuracy: null, spag: null },
      errors: { completeness: null, accuracy: null, spag: null },
      sourceUrl: null,
    };
    const classBCellData: CellPreviewData = {
      artifactType: 'TEXT',
      artifactContent: 'Beta class evidence',
      reasoning: { completeness: null, accuracy: null, spag: null },
      errors: { completeness: null, accuracy: null, spag: null },
      sourceUrl: null,
    };
    const lookup: CellPreviewLookup = new Map<string, Map<string, CellPreviewData>>([
      [
        `${COLLISION_CLASS_A_ID}::${COLLISION_STUDENT_ID}`,
        new Map([[COLLISION_TASK_KEY, classACellData]]),
      ],
      [
        `${COLLISION_CLASS_B_ID}::${COLLISION_STUDENT_ID}`,
        new Map([[COLLISION_TASK_KEY, classBCellData]]),
      ],
    ]);
    renderTable({
      heatmapResult: result,
      cellPreviewLookup: lookup,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // The row-keyed lookup carries each class's own evidence; a student in two
    // classes must see each class's own preview, not the other's and not an
    // empty one resolved through the bare studentId.
    const classAPopover = await openPopoverForAccessibleLabel(
      `${COLLISION_STUDENT_NAME}, ${COLLISION_TASK_TITLE}, Completeness: ${COLLISION_CLASS_A_SCORE}`
    );
    expect(classAPopover.textContent).toContain('Alpha class evidence');
    expect(classAPopover.textContent).not.toContain('Beta class evidence');

    const classBPopover = await openPopoverForAccessibleLabel(
      `${COLLISION_STUDENT_NAME}, ${COLLISION_TASK_TITLE}, Completeness: ${COLLISION_CLASS_B_SCORE}`
    );
    expect(classBPopover.textContent).toContain('Beta class evidence');
    expect(classBPopover.textContent).not.toContain('Alpha class evidence');
  });
});

describe('TaskHeatmapTable merged row ordering', () => {
  it('keeps the adapter class-then-student row order with contiguous class groups', () => {
    const result = buildMediumMergedResult(MEDIUM_TWO_CLASS_COUNT, MEDIUM_TWO_CLASS_COUNT);

    // Fixture guards: the unnamed class group leads, and a pure student-name
    // sort would NOT reproduce the merged order — otherwise this suite could
    // not detect a regression to the old global name pre-sort.
    if (result.rows[0]?.className !== UNNAMED_CLASS_LABEL) {
      throw new Error('Fixture precondition: the unnamed class group must lead the merged rows.');
    }
    const mergedOrder = result.rows.map((row) => row.rowKey);
    const nameSortedOrder = result.rows
      .toSorted(compareStudentNames)
      .map((row) => row.rowKey);
    const isNameSortedOrder = mergedOrder.every((key, index) => key === nameSortedOrder[index]);
    if (isNameSortedOrder) {
      throw new Error(
        'Fixture precondition: a pure student-name sort must differ from the merged row order.'
      );
    }

    const { container } = renderTable({
      heatmapResult: result,
      cellPreviewLookup: null,
      isAssignmentLoading: false,
      showAssignmentError: false,
    });

    // The table renders the merged adapter order — class display name, then
    // student name — without re-sorting merged rows by student name alone.
    expect(getRenderedRowKeys(container)).toEqual(mergedOrder);

    // Class groups are contiguous: each class name appears in one block.
    const classNameByKey = new Map(result.rows.map((row) => [row.rowKey, row.className]));
    const renderedClassRuns = collapseToContiguousRuns(
      getRenderedRowKeys(container).map((key) => classNameByKey.get(key))
    );
    expect(new Set(renderedClassRuns).size).toBe(renderedClassRuns.length);
  });
});

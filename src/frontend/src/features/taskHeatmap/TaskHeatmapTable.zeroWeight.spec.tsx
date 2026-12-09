import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TaskHeatmapTable } from './TaskHeatmapTable';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import { buildCell, buildHeatmapResult } from '@/test/taskHeatmapTableTestHelpers';
import {
  ZERO_WEIGHT_EXPLANATION,
  BASELINE_CAPTION,
  EXCLUDED_COLUMN_FIRST_CLASS,
  EXCLUDED_COLUMN_GROUP_CLASS,
  EXCLUDED_COLUMN_LAST_CLASS,
  EXCLUDED_COLUMN_TOOLTIP_TARGET_CLASS,
  getExcludedMetricEdgeClass,
} from './taskHeatmapColumnMarking';

const SINGLE_METRIC_INDEX = 0;
const SINGLE_METRIC_COUNT = 1;

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => {
  cleanup();
});

/**
 * Render a locally cloned embedded result with only its first task excluded.
 * @returns {ReturnType<typeof render>} The rendered table.
 */
function renderEmbeddedZeroWeightTable() {
  const base = buildHeatmapResult();
  const result = {
    ...base,
    taskColumns: base.taskColumns.map((column, index) => {
      return index === 0
        ? {
            ...column,
            averageContribution: { effectiveWeight: 0, includedInAverage: false },
          }
        : { ...column };
    }),
    rows: base.rows.map((row) => ({ ...row, cells: [...row.cells] })),
  };

  return render(
    <TaskHeatmapTable
      heatmapResult={result}
      cellPreviewLookup={null}
      isAssignmentLoading={false}
      showAssignmentError={false}
    />
  );
}

/**
 * Build a minimal merged adapter-shaped boundary model with one excluded task.
 * @returns {MergedHeatmapResult} The local merged boundary model.
 */
function buildMergedZeroWeightResult(): MergedHeatmapResult {
  return {
    classIds: ['class-1'],
    sourceAssignments: [
      {
        classId: 'class-1',
        assignmentId: 'assignment-1',
        definitionKey: 'definition-1',
        assignmentName: 'Parent tier',
      },
      {
        classId: 'class-1',
        assignmentId: 'assignment-2',
        definitionKey: 'definition-2',
        assignmentName: 'Other tier',
      },
    ],
    taskColumns: [
      {
        taskKey: 'definition-1::zero-task',
        taskId: 'zero-task',
        taskTitle: 'Merged zero-weight task',
        averageContribution: { effectiveWeight: 0, includedInAverage: false },
        includedInAttemptBaseline: true,
        assignmentId: 'assignment-1',
        definitionKey: 'definition-1',
        assignmentName: 'Parent tier',
      },
      {
        taskKey: 'definition-2::positive-task',
        taskId: 'positive-task',
        taskTitle: 'Merged positive task',
        averageContribution: { effectiveWeight: 1, includedInAverage: true },
        includedInAttemptBaseline: true,
        assignmentId: 'assignment-2',
        definitionKey: 'definition-2',
        assignmentName: 'Other tier',
      },
    ],
    selectedClassCount: 1,
    rows: [
      {
        rowKey: 'class-1::student-1',
        classId: 'class-1',
        className: 'Class A',
        studentId: 'student-1',
        studentName: 'Student One',
        cells: [buildCell({ completenessValue: 4 }), buildCell({ completenessValue: 3 })],
      },
    ],
  };
}

describe('TaskHeatmapTable zero-weight presentation', () => {
  it('marks a single zero-weight metric as both the first and last group edge', () => {
    const edgeClass = getExcludedMetricEdgeClass(
      SINGLE_METRIC_INDEX,
      SINGLE_METRIC_COUNT,
      { effectiveWeight: 0, includedInAverage: false },
      { includedInAttemptBaseline: true }
    );

    expect(edgeClass).toContain(EXCLUDED_COLUMN_FIRST_CLASS);
    expect(edgeClass).toContain(EXCLUDED_COLUMN_LAST_CLASS);
  });

  it('shows the exact explanation on pointer hover', async () => {
    const { container } = renderEmbeddedZeroWeightTable();

    const headerName = `Task 1; ${ZERO_WEIGHT_EXPLANATION}`;
    const title = container.querySelector('.' + EXCLUDED_COLUMN_TOOLTIP_TARGET_CLASS);
    if (!(title instanceof HTMLElement)) {
      throw new TypeError('Expected the zero-weight tooltip target span to render.');
    }
    expect(screen.getByRole('columnheader', { name: headerName })).toHaveAttribute(
      'aria-label',
      headerName
    );
    expect(container.querySelectorAll('.' + EXCLUDED_COLUMN_TOOLTIP_TARGET_CLASS)).toHaveLength(1);

    await user.hover(title);
    expect(await screen.findByText(ZERO_WEIGHT_EXPLANATION)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: headerName })).toBeInTheDocument();
  });

  it('keeps positive task titles plain and marks only the independently zero-weight embedded group', () => {
    const { container } = renderEmbeddedZeroWeightTable();

    expect(screen.getByRole('columnheader', { name: 'Task 2' })).toBeInTheDocument();
    expect(screen.queryByLabelText(`Task 2 ${ZERO_WEIGHT_EXPLANATION}`)).not.toBeInTheDocument();
    expect(screen.queryByText(ZERO_WEIGHT_EXPLANATION)).not.toBeInTheDocument();

    const zeroHeader = screen.getByRole('columnheader', {
      name: `Task 1; ${ZERO_WEIGHT_EXPLANATION}`,
    });
    expect(zeroHeader).toHaveClass(EXCLUDED_COLUMN_GROUP_CLASS);
    const metricHeaders = screen.getAllByRole('columnheader', {
      name: /completeness|accuracy|spag/i,
    });
    expect(metricHeaders[0]).toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);
    expect(metricHeaders[2]).toHaveClass(EXCLUDED_COLUMN_LAST_CLASS);
    expect(metricHeaders[3]).not.toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);

    const bodyCells = [...container.querySelectorAll(':scope tbody tr[data-row-key="s-1"] td')];
    expect(bodyCells[2]).toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);
    expect(bodyCells[4]).toHaveClass(EXCLUDED_COLUMN_LAST_CLASS);
    expect(bodyCells[5]).not.toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);
    expect(screen.getAllByLabelText('Student One, Task 1, Completeness: 5')[0]).toBeInTheDocument();

    // Zero-weight marking alone never introduces the baseline caption.
    expect(screen.queryByText(BASELINE_CAPTION)).not.toBeInTheDocument();
  });

  it('preserves numeric zero-weight scores, genuine N and E as distinct rendered cell states', () => {
    const base = buildHeatmapResult();
    const result = {
      ...base,
      taskColumns: base.taskColumns.map((column, index) => {
        return index === 0
          ? { ...column, averageContribution: { effectiveWeight: 0, includedInAverage: false } }
          : { ...column };
      }),
    };
    render(
      <TaskHeatmapTable
        heatmapResult={result}
        cellPreviewLookup={null}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );

    expect(screen.getAllByLabelText('Student One, Task 1, Completeness: 5')[0]).toBeInTheDocument();
    expect(
      screen.getAllByLabelText('Student Three, Task 1, Completeness: N')[0]
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText('Student Two, Task 2, Completeness: E')[0]).toBeInTheDocument();
    expect(screen.queryByText('Excluded')).not.toBeInTheDocument();
  });

  it('keeps the zero-weight score cell conditional-format background unchanged', () => {
    const baseline = buildHeatmapResult();
    const baselineRender = render(
      <TaskHeatmapTable
        heatmapResult={baseline}
        cellPreviewLookup={null}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );
    const baselineCell = screen.getAllByLabelText(
      'Student One, Task 1, Completeness: 5'
    )[0] as HTMLElement;
    const baselineBackground = baselineCell.style.backgroundColor;
    baselineRender.unmount();

    const excludedColumnResult = {
      ...baseline,
      taskColumns: baseline.taskColumns.map((column, index) => {
        return index === 0
          ? { ...column, averageContribution: { effectiveWeight: 0, includedInAverage: false } }
          : { ...column };
      }),
    };
    render(
      <TaskHeatmapTable
        heatmapResult={excludedColumnResult}
        cellPreviewLookup={null}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );

    const excludedCell = screen.getAllByLabelText(
      'Student One, Task 1, Completeness: 5'
    )[0] as HTMLElement;
    expect(excludedCell.style.backgroundColor).toBe(baselineBackground);
    expect(excludedCell.textContent).toBe('5');
  });

  it('applies per-task markers inside merged assignment tiers without marking parent or sticky columns', () => {
    const { container } = render(
      <TaskHeatmapTable
        heatmapResult={buildMergedZeroWeightResult()}
        cellPreviewLookup={null}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );

    const mergedHeaderName = `Merged zero-weight task; ${ZERO_WEIGHT_EXPLANATION}`;
    const mergedHeader = screen.getByRole('columnheader', { name: mergedHeaderName });
    expect(mergedHeader).toHaveClass(EXCLUDED_COLUMN_GROUP_CLASS);
    expect(screen.getByRole('columnheader', { name: 'Parent tier' })).not.toHaveClass(
      EXCLUDED_COLUMN_GROUP_CLASS
    );
    expect(screen.getByRole('columnheader', { name: 'Forename' })).not.toHaveClass(
      EXCLUDED_COLUMN_GROUP_CLASS
    );
    expect(screen.getByRole('columnheader', { name: 'Surname' })).not.toHaveClass(
      EXCLUDED_COLUMN_GROUP_CLASS
    );

    const markedSpan = container.querySelector('.' + EXCLUDED_COLUMN_TOOLTIP_TARGET_CLASS);
    if (!(markedSpan instanceof HTMLElement)) {
      throw new TypeError('Expected the merged zero-weight tooltip target span to render.');
    }
    expect(markedSpan).toBeInTheDocument();
    const completeness = screen.getAllByRole('columnheader', { name: /completeness/i });
    expect(completeness[0]).toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);
    expect(completeness[1]).not.toHaveClass(EXCLUDED_COLUMN_FIRST_CLASS);

    const studentRow = container.querySelector(':scope tbody tr[data-row-key="student-1"]');
    expect(studentRow).not.toBeNull();
    const scoreMatches = within(studentRow as HTMLElement).getAllByLabelText(
      'Student One, Merged zero-weight task, Completeness: 4'
    );
    expect(scoreMatches[0]).toBeInTheDocument();
    expect(scoreMatches[0]).toHaveTextContent('4');
  });
});

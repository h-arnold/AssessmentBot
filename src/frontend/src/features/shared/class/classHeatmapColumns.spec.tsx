/**
 * Tests for `buildClassColumn` — the shared leading Class column.
 *
 * @remarks
 * The cases pin the column's structural contract (key, title, fixed placement,
 * width and absent default sort order), its visible class display name
 * including the unnamed fallback, and its display-name sorter with the
 * `classId` then `studentId` tie-breaks.
 */

import type { ReactNode } from 'react';
import type { TableColumnType } from 'antd';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildClassColumn } from './classHeatmapColumns';
import { UNNAMED_CLASS_LABEL } from './classDisplay';
import { APP_COL_WIDTH_CLASS } from '@/theme/spacing';

/** The row shape the shared column renders. */
type Row = Readonly<{
  classId?: string;
  className?: string;
  studentId: string;
}>;

/** The column's sorter narrowed to its compare definition. */
type RowSorter = Readonly<{ compare: (a: Row, b: Row) => number }>;

/**
 * Build the shared column for the local row shape.
 * @returns {TableColumnType<Row>} The Class column under test.
 */
function buildColumn(): TableColumnType<Row> {
  return buildClassColumn<Row>();
}

/**
 * Narrow the column sorter to its compare definition.
 * @param {TableColumnType<Row>} column - The column under test.
 * @returns {RowSorter} The sorter definition.
 */
function readSorter(column: TableColumnType<Row>): RowSorter {
  return column.sorter as RowSorter;
}

/**
 * Render the column's cell content for one row.
 * @param {TableColumnType<Row>} column - The column under test.
 * @param {Row} record - The row to render.
 * @returns {void}
 */
function renderCell(column: TableColumnType<Row>, record: Row): void {
  const cell = column.render?.(undefined, record, 0) as ReactNode;
  render(<>{cell}</>);
}

describe('buildClassColumn structure', () => {
  it('fixes the Class column at the start edge with the shared width', () => {
    const column = buildColumn();

    expect(column.key).toBe('class');
    expect(column.title).toBe('Class');
    expect(column.fixed).toBe('start');
    expect(column.width).toBe(APP_COL_WIDTH_CLASS);
    expect(column.defaultSortOrder).toBeUndefined();
  });
});

describe('buildClassColumn rendering', () => {
  it('renders the resolved class display name as visible text', () => {
    renderCell(buildColumn(), { classId: 'class-a', className: '7A', studentId: 's1' });

    expect(screen.getByText('7A')).toBeVisible();
  });

  it('renders the unnamed fallback when the row has no class name', () => {
    renderCell(buildColumn(), { classId: 'class-a', studentId: 's1' });

    expect(screen.getByText(UNNAMED_CLASS_LABEL)).toBeVisible();
  });
});

describe('buildClassColumn sorter', () => {
  it('compares display names case-insensitively', () => {
    const { compare } = readSorter(buildColumn());

    expect(
      compare({ className: 'alpha', studentId: 's1' }, { className: 'Beta', studentId: 's2' })
    ).toBeLessThan(0);
    expect(
      compare({ className: 'Beta', studentId: 's1' }, { className: 'alpha', studentId: 's2' })
    ).toBeGreaterThan(0);
  });

  it('treats names differing only in case as equal', () => {
    const { compare } = readSorter(buildColumn());

    expect(
      compare(
        { classId: 'class-a', className: 'ALPHA', studentId: 's1' },
        { classId: 'class-a', className: 'alpha', studentId: 's1' }
      )
    ).toBe(0);
  });

  it('ties equal display names on class ID', () => {
    const { compare } = readSorter(buildColumn());

    expect(
      compare(
        { classId: 'class-a', className: '7A', studentId: 's9' },
        { classId: 'class-b', className: '7A', studentId: 's1' }
      )
    ).toBeLessThan(0);
  });

  it('ties equal display names and class IDs on student ID', () => {
    const { compare } = readSorter(buildColumn());

    expect(
      compare(
        { classId: 'class-a', className: '7A', studentId: 's1' },
        { classId: 'class-a', className: '7A', studentId: 's2' }
      )
    ).toBeLessThan(0);
  });

  it('ties an unnamed row to another unnamed row on class ID', () => {
    const { compare } = readSorter(buildColumn());

    expect(
      compare({ classId: 'class-a', studentId: 's9' }, { classId: 'class-b', studentId: 's1' })
    ).toBeLessThan(0);
  });
});

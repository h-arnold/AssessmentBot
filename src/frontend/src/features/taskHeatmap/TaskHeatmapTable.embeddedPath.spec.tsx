/**
 * Tests for `TaskHeatmapTable`'s embedded path.
 *
 * The merged multi-class contract lives in
 * `TaskHeatmapTable.merged.multiClass.spec.tsx`.
 *
 * @see docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md §3.7
 */

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, within, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TaskHeatmapTable } from './TaskHeatmapTable';

import {
  buildHeatmapResult,
  getHeatmapCellByLabel,
  getRenderedRowKeys,
  POPULATED_LOOKUP,
} from '@/test/taskHeatmapTableTestHelpers';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => {
  cleanup();
});

// ===========================================================================
// Embedded path — the class-page heatmap result carries no class identity, no
// composite row key and no selected-class count, so its rendering and its
// studentId-keyed preview lookup must stay unchanged.
// ===========================================================================

describe('TaskHeatmapTable embedded path', () => {
  it('renders the embedded single-class heatmap without a Class column and keeps studentId row keys', () => {
    const { container } = render(
      <TaskHeatmapTable
        heatmapResult={buildHeatmapResult()}
        cellPreviewLookup={null}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );

    // No Class column renders for the embedded path.
    expect(screen.queryByRole('columnheader', { name: 'Class' })).not.toBeInTheDocument();

    // The leading headers and the default full-name row order are unchanged:
    // Forename then Surname, rows s-1, s-3, s-2 keyed by bare studentId.
    expect(screen.getByRole('columnheader', { name: 'Forename' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Surname' })).toBeInTheDocument();
    expect(getRenderedRowKeys(container)).toEqual(['s-1', 's-3', 's-2']);
  });

  it('resolves the embedded preview lookup through studentId when rows carry no row key', async () => {
    render(
      <TaskHeatmapTable
        heatmapResult={buildHeatmapResult()}
        cellPreviewLookup={POPULATED_LOOKUP}
        isAssignmentLoading={false}
        showAssignmentError={false}
      />
    );

    // The populated lookup is keyed by bare studentId; the embedded rows carry
    // no row key, so the preview must keep resolving through studentId.
    const cell = getHeatmapCellByLabel('Student One, Task 1, Completeness: 5');
    await user.hover(within(cell).getByRole('button'));

    await waitFor(() => {
      const popover = document.querySelector('.ant-popover');
      expect(popover).not.toBeNull();
      expect(popover!.textContent).toContain('Student answered the question correctly.');
    });
  });
});

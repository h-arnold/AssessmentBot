/**
 * Component tests for the Heatmaps builder surface (`HeatmapBuilderSurface`).
 *
 * @remarks
 * Pins the selection bar, content-region precedence and refresh affordances.
 * `useHeatmapsPageData` is mocked at the module seam; the mock shape follows the
 * real `HeatmapsPageData` contract. antd v6.6.7's `optionRender` has no `selected`
 * flag, so checkbox `checked` must come from selected-value membership.
 * Empty-state copy comes from `pageContent.heatmaps`, not hard-coded strings. The
 * accessibility block pins the live status as a sibling of the busy region.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HeatmapsSurfaceState } from './heatmapsSurfaceState';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { createAssignmentPartial } from '@/test/dataAnalysis/fixtures';
import {
  createHeatmapClassFull,
  createHeatmapDefinitionPartial,
} from '@/test/dataAnalysis/heatmapFixtures';
import {
  ASSIGNMENT_DEFINITION_PARTIALS,
  ASSIGNMENTS_PLACEHOLDER,
  CLASS_FULL,
  CLASS_PLACEHOLDER,
  DISABLED_REASON,
  NO_ASSIGNMENTS_EMPTY_COPY,
  NO_CLASS_EMPTY_COPY,
  PAGE_TITLE,
  READY_CLASS_QUERY,
  SELECTOR_CONTROL_COUNT,
  TOPICS_PLACEHOLDER,
  buildMergedResult,
  renderSurface,
} from '@/test/heatmapBuilderSurfaceTestHelpers';

// Mock the orchestration hook at the module seam. The stub does not import it yet,
// so the mock is inert against the placeholder; the green surface will consume it.
vi.mock('./useHeatmapsPageData', () => {
  return {
    useHeatmapsPageData: vi.fn(),
  };
});

/** The empty selection: no classes, no topics, no definitions. */
const EMPTY_SELECTION = { classIds: [], topicKeys: [], definitionKeys: [] } as const;
/** One class selected and no definitions: the dependent controls have no options. */
const SINGLE_CLASS_NO_DEFINITIONS = { classIds: ['class-1'], topicKeys: [], definitionKeys: [] } as const;
/** One class and one selected definition. */
const SINGLE_CLASS_ONE_DEFINITION = { classIds: ['class-1'], topicKeys: [], definitionKeys: ['def1'] } as const;

// ===========================================================================
// Tests
// ===========================================================================

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('HeatmapBuilderSurface — selection bar', () => {
  it('renders three labelled controls in order: classes, topics, assignments', () => {
    renderSurface({
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
    });

    const comboboxes = screen.getAllByRole('combobox');
    expect(comboboxes).toHaveLength(SELECTOR_CONTROL_COUNT);

    // Visible labels carry the accessible names; order is fixed per the layout spec.
    // Assert via the accessible name (not a raw `aria-label` attribute) so a green
    // implementation that wires labels through `aria-labelledby` still satisfies the test.
    expect(comboboxes[0]).toHaveAccessibleName(/classes/i);
    expect(comboboxes[1]).toHaveAccessibleName(/topics/i);
    expect(comboboxes[2]).toHaveAccessibleName(/assignments/i);
  });

  it('disables topics and assignments with an accessible reason until a class is chosen', () => {
    // No class selected → dependent selectors disabled, reason discoverable (not tooltip-only).
    renderSurface({
      selection: EMPTY_SELECTION,
    });

    const topics = screen.getByRole('combobox', { name: /topics/i });
    const assignments = screen.getByRole('combobox', { name: /assignments/i });

    expect(topics).toBeDisabled();
    expect(assignments).toBeDisabled();

    // The reason must be discoverable by assistive tech (Tooltip content rendered in DOM).
    const reason = screen.getByText(DISABLED_REASON);
    expect(reason).toHaveAttribute('id', 'heatmap-selection-disabled-reason');
    // Both dependent controls use the same DOM-present reason, not colour alone.
    expect(topics).toHaveAttribute('aria-describedby', 'heatmap-selection-disabled-reason');
    expect(assignments).toHaveAttribute('aria-describedby', 'heatmap-selection-disabled-reason');
    expect(topics).toHaveAccessibleDescription(DISABLED_REASON);
    expect(assignments).toHaveAccessibleDescription(DISABLED_REASON);
  });

  it('shows action-describing placeholders for all three selectors', () => {
    // With the multi-select controls the placeholders render while the selections
    // are empty, so the nothing-selected state exercises all three at once.
    renderSurface({
      selection: EMPTY_SELECTION,
    });

    expect(screen.getByText(CLASS_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByText(TOPICS_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByText(ASSIGNMENTS_PLACEHOLDER)).toBeInTheDocument();
  });

  it('lists assignment options in class-assignment order (not re-sorted by title)', async () => {
    // The class lists assignments in order a1 (def-z) then a2 (def-a); their
    // resolved titles are "Zebra Task" then "Apple Task" — alphabetically
    // reversed. A re-sort by title would flip the order, so asserting the
    // observed order proves the surface preserves `ClassFull.assignments` order
    // (assignment options preserve `ClassFull.assignments` order; re-sorting by title is forbidden).
    const orderedClassFull: ClassFull = createHeatmapClassFull({
      classId: 'class-1',
      assignments: [
        {
          ...createAssignmentPartial({ assignmentId: 'a1', definitionKey: 'def-z', submissions: [] }),
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
        {
          ...createAssignmentPartial({ assignmentId: 'a2', definitionKey: 'def-a', submissions: [] }),
          updatedAt: '2025-02-01T00:00:00.000Z',
        },
      ],
    });
    const orderedPartials: AssignmentDefinitionPartialsResponse = [
      createHeatmapDefinitionPartial({
        definitionKey: 'def-z',
        primaryTitle: 'Zebra Task',
        taskId: 'tZ',
        taskTitle: 'Task Z',
      }),
      createHeatmapDefinitionPartial({
        definitionKey: 'def-a',
        primaryTitle: 'Apple Task',
        taskId: 'tA',
        taskTitle: 'Task A',
      }),
    ];

    renderSurface({
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: orderedClassFull,
      classFullQuery: READY_CLASS_QUERY,
      assignmentDefinitionPartials: orderedPartials,
    });

    const assignments = screen.getByRole('combobox', { name: /assignments/i });
    await user.click(assignments);

    const optionNames = screen.getAllByRole('option').map((option) => option.textContent?.trim());
    expect(optionNames).toEqual(['Zebra Task', 'Apple Task']);
  });
});

describe('HeatmapBuilderSurface — checkbox options', () => {
  it('reflects controlled selection membership via the derived optionRender checked state', async () => {
    // 'def1' is selected; 'def2' is not. The Checkbox checked state must be derived from
    // membership of option.value in the controlled selection — NOT from a (non-existent)
    // option.selected flag (see file header for the pinned antd v6 accessor).
    // Per finding C1 the assignment options are labelled by the RESOLVED `primaryTitle`
    // (from `assignmentDefinitionPartials`), so options are located by title, not by id.
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      assignmentDefinitionPartials: ASSIGNMENT_DEFINITION_PARTIALS,
    });

    const assignments = screen.getByRole('combobox', { name: /assignments/i });
    await user.click(assignments);

    // Each rendered option exposes a Checkbox whose checked state tracks membership.
    // Options are resolved by definition partial title: def1 → 'Title def1', def2 → 'Title def2'.
    const selectedAssignmentOption = screen.getByRole('option', { name: /title def1/i });
    const unselectedAssignmentOption = screen.getByRole('option', { name: /title def2/i });

    const selectedAssignmentCheckbox = within(selectedAssignmentOption).getByRole('checkbox');
    const unselectedAssignmentCheckbox = within(unselectedAssignmentOption).getByRole('checkbox');

    // A-N1 removed the redundant explicit `aria-checked` prop; Ant Design's Checkbox
    // derives checked state on the native input, so assert the `checked` state instead.
    expect(selectedAssignmentCheckbox).toBeChecked();
    expect(unselectedAssignmentCheckbox).not.toBeChecked();
  });

  it('narrows options client-side via the search box', async () => {
    // Per finding C1 the assignment options are labelled by the RESOLVED `primaryTitle`
    // (from `assignmentDefinitionPartials`), so the search narrows options by title.
    renderSurface({
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      assignmentDefinitionPartials: ASSIGNMENT_DEFINITION_PARTIALS,
    });

    const assignments = screen.getByRole('combobox', { name: /assignments/i });
    await user.click(assignments);

    // Search narrows the option list without a server round-trip. In antd v6.6.7
    // the search surface for a searchable Select IS the combobox (no separate
    // `searchbox`-role node is rendered), so the query targets that element.
    await user.type(assignments, 'Title def1');
    expect(screen.getByRole('option', { name: /title def1/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /title def2/i })).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — content-region precedence matrix', () => {
  it('renders a shape-matched skeleton in the initial loading state', () => {
    renderSurface({
      surfaceState: { status: 'loading' } as HeatmapsSurfaceState,
    });

    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
  });

  it('renders a blocking Result in the blocking state (layout-spec deviation from Alert)', () => {
    renderSurface({
      surfaceState: {
        status: 'blocking',
        error: { type: 'classNotFound' },
      } as HeatmapsSurfaceState,
    });

    // The layout spec documents Result (not Alert) for the primary content region.
    expect(document.querySelector('.ant-result')).toBeInTheDocument();
  });

  it('renders the no-class Empty guidance when no class is selected', () => {
    renderSurface({
      selection: EMPTY_SELECTION,
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    });

    expect(screen.getByText(NO_CLASS_EMPTY_COPY)).toBeInTheDocument();
    expect(document.querySelector('.ant-empty')).toBeInTheDocument();
  });

  it('renders the no-assignments Empty guidance when a class is loaded but none selected', () => {
    renderSurface({
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    });

    expect(screen.getByText(NO_ASSIGNMENTS_EMPTY_COPY)).toBeInTheDocument();
    expect(document.querySelector('.ant-empty')).toBeInTheDocument();
  });

  it('renders the merged-table Card when ready with selections', () => {
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: buildMergedResult(),
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    });

    // The merged table is the TaskHeatmapTable; assert its body scroll region.
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
  });

  it('gives the blocking state precedence over empty-state candidates when both co-occur', () => {
    // Both a blocking error AND a no-class condition are present; blocking must win.
    renderSurface({
      selection: EMPTY_SELECTION,
      surfaceState: {
        status: 'blocking',
        error: { type: 'classNotFound' },
      } as HeatmapsSurfaceState,
    });

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    expect(screen.queryByText(NO_CLASS_EMPTY_COPY)).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — refresh', () => {
  it('triggers the hook refetch when the Refresh button is clicked', async () => {
    const refetch = vi.fn();
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: buildMergedResult(),
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      refetch,
    });

    const refreshButton = screen.getByRole('button', { name: /refresh/i });
    await user.click(refreshButton);

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('exposes a busy affordance on the content region (not the disabled button) while isRefreshing is true', () => {
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: buildMergedResult(),
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      isRefreshing: true,
    });

    const refreshButton = screen.getByRole('button', { name: /refresh/i });
    // The Refresh button is disabled for the affordance, but NOT aria-busy: a
    // disabled native button is removed from the accessibility tree, so its
    // aria-busy would never be announced (per the background-refresh standard).
    expect(refreshButton).toBeDisabled();
    expect(refreshButton).not.toHaveAttribute('aria-busy');

    // The persistent content region carries the busy signal instead.
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    // A visually-hidden live status announces the background refresh.
    expect(screen.getByText(/refreshing heatmap/i)).toBeInTheDocument();
  });

  it('keeps the merged table visible across a background refresh', () => {
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: buildMergedResult(),
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      isRefreshing: true,
    });

    // Visible data persists during refresh — no skeleton flash, body region stays mounted.
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — deferred selection transient', () => {
  it('keeps the merged table visible with Refresh disabled while the deferred recompute lags', () => {
    // The hook raises `isRefreshing` while the deferred pipeline inputs differ from
    // the urgent selection, even with no fetch in flight. That coupling disables
    // Refresh during the lag and keeps the previous table on screen (no flash).
    renderSurface({
      selection: {
        classIds: ['class-1'],
        topicKeys: [],
        definitionKeys: ['def1', 'def2'],
      },
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: buildMergedResult(),
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      isRefreshing: true,
    });

    expect(screen.getByRole('button', { name: /refresh/i })).toBeDisabled();
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it('renders the defensive skeleton and busy region on the empty-to-selected transition', () => {
    // The deferred pipeline has not produced a merged result yet, so the surface
    // shows its defensive skeleton instead of flashing the no-assignments Empty.
    renderSurface({
      selection: SINGLE_CLASS_ONE_DEFINITION,
      classFull: CLASS_FULL,
      classFullQuery: READY_CLASS_QUERY,
      mergedResult: null,
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      isRefreshing: true,
    });

    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByText(NO_ASSIGNMENTS_EMPTY_COPY)).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — chrome title derivation', () => {
  it('shows the page title and a Refresh action when no class is selected', () => {
    renderSurface({
      selection: EMPTY_SELECTION,
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    });

    // Heading derives from pageContent.heatmaps.heading when no class is chosen.
    expect(screen.getByRole('heading', { name: PAGE_TITLE })).toBeInTheDocument();
    // The chrome always renders the Refresh action (per the layout spec).
    expect(screen.getByRole('button', { name: /refresh/i })).toBeInTheDocument();
  });

  it.each([
    {
      state: 'one selected class with a loaded document and a non-null class name',
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: CLASS_FULL,
      expectedTitle: 'Test Class 7A',
    },
    {
      state: 'two selected classes even though the first document is loaded',
      selection: { classIds: ['class-1', 'class-2'], topicKeys: [], definitionKeys: [] },
      classFull: CLASS_FULL,
      expectedTitle: PAGE_TITLE,
    },
    {
      state: 'one selected class whose loaded document has a null class name',
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: { ...CLASS_FULL, className: null },
      expectedTitle: PAGE_TITLE,
    },
    {
      state: 'one selected class whose document is not loaded',
      selection: SINGLE_CLASS_NO_DEFINITIONS,
      classFull: null,
      expectedTitle: PAGE_TITLE,
    },
  ])('derives the title from $state', ({ selection, classFull, expectedTitle }) => {
    renderSurface({
      selection,
      classFull,
      classFullQuery: READY_CLASS_QUERY,
      surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    });

    expect(screen.getByRole('heading', { name: expectedTitle })).toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — content-region accessibility semantics', () => {
  it('places the live status beside the busy content region rather than inside it', () => {
    renderSurface({ isRefreshing: true });

    const status = screen.getByRole('status');
    const busy = status.nextElementSibling;
    if (!(busy instanceof HTMLElement)) throw new TypeError('Expected the busy content region');
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(status.nextElementSibling).toBe(busy);
    expect(status.parentElement).toBe(busy.parentElement);
    expect(busy).not.toContainElement(status);
    expect(busy.querySelector('span.sr-only[role="status"]')).toBeNull();
  });

  it.each([
    {
      state: 'a background refresh',
      overrides: { isRefreshing: true },
      text: 'Refreshing heatmap…',
    },
    {
      state: 'the initial load',
      overrides: { surfaceState: { status: 'loading' } as HeatmapsSurfaceState },
      text: 'Loading heatmap content',
    },
    { state: 'a ready, idle surface', overrides: {}, text: '' },
  ])('announces $state in the live status', ({ overrides, text }) => {
    renderSurface(overrides);

    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it.each([
    {
      state: 'the initial load',
      overrides: { surfaceState: { status: 'loading' } as HeatmapsSurfaceState },
    },
    {
      state: 'the defensive fallback with selections but no merged result',
      overrides: {
        selection: SINGLE_CLASS_ONE_DEFINITION,
        classFull: CLASS_FULL,
        classFullQuery: READY_CLASS_QUERY,
        mergedResult: null,
        surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      },
    },
  ])('renders an unwrapped skeleton during $state', ({ overrides }) => {
    renderSurface(overrides);

    const busy = screen.getByRole('status').nextElementSibling;
    // The bare skeleton must carry no live wrapper inside the busy region.
    expect(busy?.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(busy?.querySelector('[aria-live], [role="status"]')).toBeNull();
  });
});

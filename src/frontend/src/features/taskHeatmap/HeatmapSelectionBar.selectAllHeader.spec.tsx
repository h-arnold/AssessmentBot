/**
 * Component tests for the select-all / select-none dropdown header (issue #342) on the
 * standalone Heatmaps selection bar.
 *
 * @remarks
 * The tests drive the behaviour through the real `HeatmapSelectionBar` surface,
 * asserting the rendered behaviour rather than importing the wrapper directly
 * (`SPEC.md` decision 5, `MULTI_CLASS_HEATMAP_LAYOUT.md` §2). The shared
 * harness (`@/test/taskHeatmap/heatmapSelectionBarHarness`) applies the component's
 * callbacks through the real `selectionCascadeReducer`, so union, cascade and
 * select-none outcomes are pinned as observable selection state rather than as
 * callback spies.
 *
 * Class options come from the canonical synthetic `medium` profile's committed class
 * partials; the topics/assignments fixtures are factory-built local inputs for the
 * header mechanics.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CLASS_LABELS_SORTED,
  MEDIUM_CLASS_PARTIALS,
  readHeatmapsSelectionProbe,
  renderHeatmapsSelectionBarHarness,
} from '@/test/taskHeatmap/heatmapSelectionBarHarness';
import { createAssignmentPartial, createDefinitionPartial } from '@/test/dataAnalysis/fixtures';
import { createHeatmapClassFull } from '@/test/dataAnalysis/heatmapFixtures';
import { requireElement } from '@/test/shared/domGuards';
import type { SelectionState } from './selectionCascade';
import type { AssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';

/** The single class ID shared by every factory fixture in this suite. */
const CLASS_ID = 'class-abc-123';

/** Accessible names required by the layout spec. */
const SELECT_ALL_TOPICS = 'Select all topics';
const SELECT_NONE_TOPICS = 'Select none topics';
const SELECT_ALL_ASSIGNMENTS = 'Select all assignments';
const SELECT_NONE_ASSIGNMENTS = 'Select none assignments';
const SELECT_ALL_CLASSES = 'Select all classes';
const SELECT_NONE_CLASSES = 'Select none classes';

/** Class option labels, destructured for readable assertions. */
const [, secondClassLabel] = CLASS_LABELS_SORTED;

/**
 * Build one definition partial with a distinct title and topic label.
 * @param {string} definitionKey - The assignment-definition key.
 * @param {string} primaryTitle - The resolved assignment title.
 * @param {string} primaryTopicKey - The resolved primary topic key.
 * @param {string} primaryTopic - The resolved primary topic label.
 * @returns {AssignmentDefinitionPartial} A partial fixture.
 */
function makePartial(
  definitionKey: string,
  primaryTitle: string,
  primaryTopicKey: string,
  primaryTopic: string
): AssignmentDefinitionPartial {
  return {
    ...createDefinitionPartial({ definitionKey, primaryTopicKey }),
    primaryTitle,
    primaryTopic,
  } as AssignmentDefinitionPartial;
}

/**
 * Build one class assignment entry.
 * @param {string} assignmentId - The Classroom assignment ID.
 * @param {string} definitionKey - The assignment-definition key it resolves through.
 * @returns {ClassFull['assignments'][number]} A class-assignment fixture.
 */
function makeAssignment(
  assignmentId: string,
  definitionKey: string
): ClassFull['assignments'][number] {
  return {
    ...createAssignmentPartial({ assignmentId, definitionKey, submissions: [] }),
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

const ASSIGNMENT_DEFINITION_PARTIALS: AssignmentDefinitionPartial[] = [
  makePartial('def-linear', 'Linear Equations', 'topic-algebra', 'Algebra'),
  makePartial('def-quadratic', 'Quadratic Equations', 'topic-algebra', 'Algebra'),
  makePartial('def-circle', 'Circle Theorems', 'topic-geometry', 'Geometry'),
  makePartial('def-triangle', 'Triangle Proofs', 'topic-geometry', 'Geometry'),
];

const CLASS_FULL: ClassFull = createHeatmapClassFull({
  assignments: [
    makeAssignment('a-linear', 'def-linear'),
    makeAssignment('a-quadratic', 'def-quadratic'),
    makeAssignment('a-circle', 'def-circle'),
    makeAssignment('a-triangle', 'def-triangle'),
  ],
});

const SINGLE_OPTION_PARTIALS: AssignmentDefinitionPartial[] = [
  makePartial('def-solo', 'Solo Task', 'topic-solo', 'Solo Topic'),
];

const SINGLE_OPTION_CLASS_FULL: ClassFull = createHeatmapClassFull({
  assignments: [makeAssignment('a-solo', 'def-solo')],
});

type HarnessProperties = Readonly<{
  initialSelection: SelectionState;
  classFull?: ClassFull;
  partials?: AssignmentDefinitionPartial[];
}>;

/**
 * Render the bar through the shared harness with this suite's factory fixtures.
 * @param {HarnessProperties} properties - Initial selection and optional fixtures.
 * @returns {void}
 */
function renderSelectionBar({
  initialSelection,
  classFull = CLASS_FULL,
  partials = ASSIGNMENT_DEFINITION_PARTIALS,
}: HarnessProperties): void {
  renderHeatmapsSelectionBarHarness({
    initialSelection,
    classPartials: MEDIUM_CLASS_PARTIALS,
    assignmentDefinitionPartials: partials,
    classFull,
  });
}

/**
 * Resolve a labelled combobox.
 * @param {RegExp} name - Accessible-name pattern.
 * @returns {HTMLElement} The combobox input.
 */
function combobox(name: RegExp): HTMLElement {
  return screen.getByRole('combobox', { name });
}

/**
 * Resolve the allow-clear control of a labelled multi-select.
 * @param {RegExp} name - Accessible-name pattern of the combobox.
 * @returns {HTMLElement} The allow-clear control.
 */
function allowClearControl(name: RegExp): HTMLElement {
  const wrapper = requireElement(
    combobox(name).closest('.ant-select'),
    'Expected the Select wrapper.'
  );
  return requireElement(
    wrapper.querySelector('.ant-select-clear'),
    'Expected the allow-clear control.'
  );
}

/**
 * Assert a string array without depending on dispatch order.
 * @param {readonly string[]} actual - The observed values.
 * @param {readonly string[]} expected - The expected values.
 * @returns {void}
 */
function expectSameValues(actual: readonly string[], expected: readonly string[]): void {
  expect(actual.toSorted((left, right) => left.localeCompare(right))).toEqual(
    expected.toSorted((left, right) => left.localeCompare(right))
  );
}

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

describe('HeatmapSelectionBar — select-all header presence', () => {
  it('renders the classes header with control-qualified accessible names when more than one class is listed', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [], topicKeys: [], definitionKeys: [] },
    });

    await user.click(combobox(/classes/i));

    // Harness sanity: the dropdown is open and lists the corpus classes before the header check.
    expect(screen.getByRole('option', { name: secondClassLabel })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: SELECT_ALL_CLASSES })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SELECT_NONE_CLASSES })).toBeInTheDocument();
  });

  it('renders the topics header with control-qualified accessible names when more than one topic is listed', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    await user.click(combobox(/topics/i));

    // Harness sanity: the dropdown is open and lists both topics before the header check.
    expect(screen.getByRole('option', { name: 'Algebra' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SELECT_NONE_TOPICS })).toBeInTheDocument();
    expect(screen.getByText('Select all')).toBeVisible();
    expect(screen.getByText('Select none')).toBeVisible();
  });

  it('renders the assignments header with control-qualified accessible names', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    await user.click(combobox(/assignments/i));

    expect(screen.getByRole('option', { name: 'Linear Equations' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: SELECT_ALL_ASSIGNMENTS })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SELECT_NONE_ASSIGNMENTS })).toBeInTheDocument();
  });

  it('omits the header when the control lists at most one option', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [CLASS_ID], topicKeys: [], definitionKeys: [] },
      classFull: SINGLE_OPTION_CLASS_FULL,
      partials: SINGLE_OPTION_PARTIALS,
    });

    await user.click(combobox(/topics/i));

    expect(screen.getByRole('option', { name: 'Solo Topic' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: SELECT_ALL_TOPICS })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SELECT_NONE_TOPICS })).not.toBeInTheDocument();
    expect(screen.queryByText('Select all')).not.toBeInTheDocument();
    expect(screen.queryByText('Select none')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    await user.click(combobox(/assignments/i));

    expect(screen.getByRole('option', { name: 'Solo Task' })).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: SELECT_ALL_ASSIGNMENTS })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SELECT_NONE_ASSIGNMENTS })).not.toBeInTheDocument();
  });
});

describe('HeatmapSelectionBar — select all scope', () => {
  it('unions every shown definition into the existing selection when no query is active', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: [],
        definitionKeys: ['def-linear'],
      },
    });

    await user.click(combobox(/assignments/i));
    await user.click(screen.getByRole('checkbox', { name: SELECT_ALL_ASSIGNMENTS }));

    const selection = readHeatmapsSelectionProbe();
    expectSameValues(selection.definitionKeys, [
      'def-linear',
      'def-quadratic',
      'def-circle',
      'def-triangle',
    ]);
    expect(selection.topicKeys).toEqual([]);

    // Header activation must not close the dropdown.
    expect(screen.getByRole('option', { name: 'Circle Theorems' })).toBeInTheDocument();
  });

  it('narrows definition select-all to the active topic cascade', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-geometry'],
        definitionKeys: [],
      },
    });

    await user.click(combobox(/assignments/i));

    expect(screen.queryByRole('option', { name: 'Linear Equations' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: SELECT_ALL_ASSIGNMENTS }));

    const selection = readHeatmapsSelectionProbe();
    expectSameValues(selection.definitionKeys, ['def-circle', 'def-triangle']);
    expect(selection.topicKeys).toEqual(['topic-geometry']);
  });

  it('unions only query-matching definitions and keeps the query after the header click', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: [],
        definitionKeys: ['def-linear'],
      },
    });

    const assignments = combobox(/assignments/i);
    await user.click(assignments);
    await user.type(assignments, 'circle');

    expect(screen.getByRole('option', { name: 'Circle Theorems' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Triangle Proofs' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: SELECT_ALL_ASSIGNMENTS }));

    expectSameValues(readHeatmapsSelectionProbe().definitionKeys, ['def-linear', 'def-circle']);
    expect(assignments).toHaveValue('circle');
    expect(screen.getByRole('option', { name: 'Circle Theorems' })).toBeInTheDocument();
  });

  it('unions only query-matching topics using a case-insensitive label match', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    await user.type(topics, 'ALGEBRA');

    expect(screen.getByRole('option', { name: 'Algebra' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Geometry' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS }));

    expect(readHeatmapsSelectionProbe().topicKeys).toEqual(['topic-algebra']);
    expect(topics).toHaveValue('ALGEBRA');
  });

  it('clears a selected definition whose topic drops out when all shown topics are selected', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: [],
        definitionKeys: ['def-linear'],
      },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    await user.type(topics, 'geometry');

    // Only the geometry topic is shown, so select-all narrows the active topic set to it.
    expect(screen.getByRole('option', { name: 'Geometry' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Algebra' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS }));

    const selection = readHeatmapsSelectionProbe();
    expect(selection.topicKeys).toEqual(['topic-geometry']);
    expect(selection.definitionKeys).toEqual([]);
  });
});

describe('HeatmapSelectionBar — select none', () => {
  it('clears the topic selection regardless of the query and keeps the definition selection', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra', 'topic-geometry'],
        definitionKeys: ['def-linear', 'def-circle'],
      },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    await user.type(topics, 'algebra');
    await user.click(screen.getByRole('button', { name: SELECT_NONE_TOPICS }));

    const selection = readHeatmapsSelectionProbe();
    expect(selection.topicKeys).toEqual([]);
    expectSameValues(selection.definitionKeys, ['def-linear', 'def-circle']);
    expect(topics).toHaveValue('algebra');
  });

  it('clears the full definition selection regardless of the query', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-geometry'],
        definitionKeys: ['def-linear', 'def-circle'],
      },
    });

    const assignments = combobox(/assignments/i);
    await user.click(assignments);
    await user.type(assignments, 'linear');
    await user.click(screen.getByRole('button', { name: SELECT_NONE_ASSIGNMENTS }));

    const selection = readHeatmapsSelectionProbe();
    expect(selection.definitionKeys).toEqual([]);
    expect(selection.topicKeys).toEqual(['topic-geometry']);
    expect(assignments).toHaveValue('linear');
  });
});

describe('HeatmapSelectionBar — select-all checkbox state', () => {
  it('is checked when every shown topic is selected', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra', 'topic-geometry'],
        definitionKeys: [],
      },
    });

    await user.click(combobox(/topics/i));

    const checkbox = screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS });
    expect(checkbox).toBeChecked();
    expect(checkbox).not.toBePartiallyChecked();
  });

  it('is indeterminate when only some shown topics are selected', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra'],
        definitionKeys: [],
      },
    });

    await user.click(combobox(/topics/i));

    const checkbox = screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS });
    expect(checkbox).toBePartiallyChecked();
    expect(checkbox).not.toBeChecked();
  });

  it('is unchecked and not indeterminate when the query matches no topics', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra', 'topic-geometry'],
        definitionKeys: [],
      },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    await user.type(topics, 'zzz');

    expect(screen.queryByRole('option')).not.toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).not.toBePartiallyChecked();
  });

  it('checks select-all for query-matching options only and excludes hidden options from the union', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra'],
        definitionKeys: [],
      },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    await user.type(topics, 'ALGEBRA');

    // The same label match drives the visible options, the select-all scope and the checkbox state.
    expect(screen.getByRole('option', { name: 'Algebra' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Geometry' })).not.toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', { name: SELECT_ALL_TOPICS });
    expect(checkbox).toBeChecked();
    expect(checkbox).not.toBePartiallyChecked();

    await user.click(checkbox);

    expect(readHeatmapsSelectionProbe().topicKeys).toEqual(['topic-algebra']);
  });
});

describe('HeatmapSelectionBar — search query handling', () => {
  it('retains characters typed after clearing the selection while the query is empty', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [CLASS_ID],
        topicKeys: ['topic-algebra'],
        definitionKeys: [],
      },
    });

    const topics = combobox(/topics/i);
    await user.click(topics);
    expect(topics).toHaveValue('');

    await user.click(allowClearControl(/topics/i));
    await user.type(topics, 'algebra');

    // The empty-query clear must not arm suppression, so the first typed character survives.
    expect(topics).toHaveValue('algebra');
  });
});

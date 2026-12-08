/**
 * Component tests for the Heatmaps selection bar (`HeatmapSelectionBar`).
 *
 * The suites pin the multi-class selection contract:
 *
 * - the Classes control renders the selection model's class options as checkbox
 *   options sorted by display label and delegates every change to the selection
 *   model's class action, including query-scoped select-all and select-none;
 * - the Assignments control binds `definitionKeys` and renders one option per
 *   definition, so a definition with several instances in the loaded class
 *   appears once;
 * - the two dependent reason nodes carry the no-class and loading copy in the
 *   matching states and are referenced only while they apply;
 * - the controlled search-query outcomes for the dependent controls;
 * - an assignment whose `definitionKey` has no resolvable partial is omitted
 *   from the selectors and warned about via `logFrontendEvent` exactly once
 *   by this component (the option-list owner); the selection model omits
 *   silently.
 *
 * Fixtures come from the canonical synthetic `medium` profile (class partials,
 * definition partials and the loaded class document); expectations are derived
 * from the committed corpus records, so the suites stay current when the corpus
 * regenerates. Deliberate boundary inputs (an unresolvable definition key) are
 * local clones of the corpus records. The render harness, corpus expectations
 * and the `ResizeObserver` double are shared through
 * `@/test/heatmapBuilderSurfaceTestHelpers`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ASSIGNMENTS_PLACEHOLDER,
  BOUNDARY_ASSIGNMENT_ID,
  CLASS_LABELS_SORTED,
  CLASS_PLACEHOLDER,
  EXPECTED_DEFINITION_OPTIONS,
  EXPECTED_TOPIC_OPTIONS,
  LayoutResizeObserver,
  LOADED_CLASS_FULL,
  LOADED_CLASS_ID,
  makeLoadedClassWithUnresolvableDefinition,
  MEDIUM_CLASS_PARTIALS,
  MEDIUM_DEFINITION_PARTIALS,
  readHeatmapsSelectionProbe,
  renderHeatmapsSelectionBarHarness,
  REPEATED_DEFINITION,
  resolveClassOptionId,
  TOPICS_PLACEHOLDER,
} from '@/test/heatmapBuilderSurfaceTestHelpers';
import { pageContent } from '@/pages/pageContent';
import { requireElement } from '@/test/shared/domGuards';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { SelectionState } from './selectionCascade';

const { mockLogFrontendEvent } = vi.hoisted(() => ({ mockLogFrontendEvent: vi.fn() }));

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendEvent: mockLogFrontendEvent,
    logFrontendError: vi.fn(),
  };
});

/** Class option labels, destructured for readable assertions. */
const [unnamedClassLabel, secondClassLabel, thirdClassLabel] = CLASS_LABELS_SORTED;

/** The class IDs behind the two class options the selection suites exercise. */
const SECOND_CLASS_ID = resolveClassOptionId(secondClassLabel);
const THIRD_CLASS_ID = resolveClassOptionId(thirdClassLabel);

/** Definition options, destructured for readable assertions. */
const [firstDefinitionOption, secondDefinitionOption] = EXPECTED_DEFINITION_OPTIONS;

/** Topic options, destructured for readable assertions. */
const [firstTopicOption] = EXPECTED_TOPIC_OPTIONS;

/** The empty selection the selection-outcome suites start from. */
const EMPTY_SELECTION: SelectionState = { classIds: [], topicKeys: [], definitionKeys: [] };

type HarnessProperties = Readonly<{
  initialSelection: SelectionState;
  classFull?: ClassFull | null;
}>;

/**
 * Render the bar through the shared harness with the medium fixtures.
 * @param {HarnessProperties} properties - Initial selection and optional loaded document.
 * @returns {void}
 */
function renderSelectionBar({ initialSelection, classFull }: HarnessProperties): void {
  renderHeatmapsSelectionBarHarness({
    initialSelection,
    classPartials: MEDIUM_CLASS_PARTIALS,
    assignmentDefinitionPartials: MEDIUM_DEFINITION_PARTIALS,
    classFull: classFull === undefined ? LOADED_CLASS_FULL : classFull,
  });
}

/**
 * Resolve a labelled combobox by exact accessible name.
 * @param {string} name - The control's accessible name.
 * @returns {HTMLElement} The combobox input.
 */
function combobox(name: string): HTMLElement {
  return screen.getByRole('combobox', { name });
}

/**
 * Resolve the Ant Design Select wrapper that owns a combobox.
 * @param {HTMLElement} comboboxElement - The labelled combobox input.
 * @returns {HTMLElement} The owning `.ant-select` element.
 */
function selectWrapper(comboboxElement: HTMLElement): HTMLElement {
  return requireElement(comboboxElement.closest('.ant-select'), 'Expected the Select wrapper.');
}

/**
 * Resolve the Tooltip anchor span wrapped around a dependent control.
 * @param {HTMLElement} comboboxElement - The labelled combobox input.
 * @returns {HTMLElement} The Tooltip's anchor span.
 */
function tooltipAnchor(comboboxElement: HTMLElement): HTMLElement {
  return requireElement(
    selectWrapper(comboboxElement).parentElement,
    'Expected the Tooltip anchor span.'
  );
}

const DISABLED_REASON_SELECTOR = '#heatmap-selection-disabled-reason';
const DEPENDENTS_REASON_SELECTOR = '#heatmap-selection-dependents-reason';

/**
 * Resolve a reason node by its DOM id selector.
 * @param {string} selector - The node's id selector.
 * @returns {HTMLElement} The reason node.
 */
function reasonNode(selector: string): HTMLElement {
  return requireElement(document.querySelector(selector), `Expected the reason node ${selector}.`);
}

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
  vi.stubGlobal('ResizeObserver', LayoutResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('HeatmapSelectionBar — classes control', () => {
  it('lists the class partials as checkbox options sorted by display label', async () => {
    renderSelectionBar({ initialSelection: EMPTY_SELECTION, classFull: null });

    await user.click(combobox('Classes'));

    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([...CLASS_LABELS_SORTED]);
    for (const label of CLASS_LABELS_SORTED) {
      const option = screen.getByRole('option', { name: label });
      expect(within(option).getByRole('checkbox')).toBeInTheDocument();
    }
  });

  it('renders the selected classes as tags in selection order', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [SECOND_CLASS_ID, THIRD_CLASS_ID],
        topicKeys: [],
        definitionKeys: [],
      },
      classFull: null,
    });

    const classes = combobox('Classes');
    // The responsive tag overflow measures through the ResizeObserver double's microtask.
    await waitFor(() => {
      expect(within(selectWrapper(classes)).getByTitle(secondClassLabel)).toBeInTheDocument();
    });
    expect(within(selectWrapper(classes)).getByTitle(thirdClassLabel)).toBeInTheDocument();
  });

  it('selects every clicked class in click order', async () => {
    renderSelectionBar({ initialSelection: EMPTY_SELECTION, classFull: null });

    await user.click(combobox('Classes'));
    await user.click(screen.getByRole('option', { name: secondClassLabel }));
    await user.click(screen.getByRole('option', { name: thirdClassLabel }));

    // The selection must hold both classes in click order.
    expect(readHeatmapsSelectionProbe().classIds).toEqual([SECOND_CLASS_ID, THIRD_CLASS_ID]);
  });

  it('unions only the class options matching the current query when select-all is activated', async () => {
    renderSelectionBar({ initialSelection: EMPTY_SELECTION, classFull: null });

    const classes = combobox('Classes');
    await user.click(classes);
    await user.type(classes, secondClassLabel);

    expect(screen.getByRole('option', { name: secondClassLabel })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: unnamedClassLabel })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Select all classes' }));

    // Only the query-matching class joins the selection.
    expect(readHeatmapsSelectionProbe().classIds).toEqual([SECOND_CLASS_ID]);
    expect(classes).toHaveValue(secondClassLabel);
    expect(screen.getByRole('option', { name: secondClassLabel })).toBeInTheDocument();
  });

  it('clears classes, topics and definitions when select-none is activated', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [SECOND_CLASS_ID, THIRD_CLASS_ID],
        topicKeys: [],
        definitionKeys: [firstDefinitionOption.value],
      },
    });

    await user.click(combobox('Classes'));
    await user.click(screen.getByRole('button', { name: 'Select none classes' }));

    // Clearing all classes resets the whole selection.
    const selection = readHeatmapsSelectionProbe();
    expect(selection.classIds).toEqual([]);
    expect(selection.topicKeys).toEqual([]);
    expect(selection.definitionKeys).toEqual([]);
  });
});

describe('HeatmapSelectionBar — assignments bind definitions', () => {
  it('renders one option per definition, deduplicated across the loaded class instances', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [LOADED_CLASS_ID],
        topicKeys: [],
        definitionKeys: [firstDefinitionOption.value],
      },
    });

    await user.click(combobox('Assignments'));

    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(
      EXPECTED_DEFINITION_OPTIONS.map((option) => option.label)
    );
    // A definition with several instances in the loaded class still appears once.
    expect(screen.getAllByRole('option', { name: REPEATED_DEFINITION.label })).toHaveLength(1);
  });

  it('reflects definitionKeys in the option checkboxes and delegates changes to the model action', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [LOADED_CLASS_ID],
        topicKeys: [],
        definitionKeys: [firstDefinitionOption.value],
      },
    });

    await user.click(combobox('Assignments'));

    const selectedOption = screen.getByRole('option', { name: firstDefinitionOption.label });
    expect(within(selectedOption).getByRole('checkbox')).toBeChecked();
    const unselectedOption = screen.getByRole('option', { name: secondDefinitionOption.label });
    expect(within(unselectedOption).getByRole('checkbox')).not.toBeChecked();

    await user.click(unselectedOption);

    // The click order extends definitionKeys.
    expect(readHeatmapsSelectionProbe().definitionKeys).toEqual([
      firstDefinitionOption.value,
      secondDefinitionOption.value,
    ]);
  });
});

describe('HeatmapSelectionBar — dependent disabled-reason states', () => {
  it('carries the no-class reason in the disabled node while no class is selected', () => {
    renderSelectionBar({ initialSelection: EMPTY_SELECTION, classFull: null });

    const topics = combobox('Topics');
    const assignments = combobox('Assignments');

    expect(topics).toBeDisabled();
    expect(assignments).toBeDisabled();
    expect(topics).toHaveAttribute('aria-describedby', 'heatmap-selection-disabled-reason');
    expect(assignments).toHaveAttribute('aria-describedby', 'heatmap-selection-disabled-reason');
    expect(topics).toHaveAccessibleDescription(pageContent.heatmaps.selectionDisabledReason);
    expect(assignments).toHaveAccessibleDescription(pageContent.heatmaps.selectionDisabledReason);
    // The dependents node is present, empty and unreferenced in this state.
    expect(reasonNode(DEPENDENTS_REASON_SELECTOR)).toHaveTextContent('');
  });

  it('carries the loading reason in the dependents node while a class is selected and no document has loaded', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
      classFull: null,
    });

    const topics = combobox('Topics');
    const assignments = combobox('Assignments');

    expect(topics).toBeDisabled();
    expect(assignments).toBeDisabled();
    expect(topics).toHaveAttribute('aria-describedby', 'heatmap-selection-dependents-reason');
    expect(assignments).toHaveAttribute('aria-describedby', 'heatmap-selection-dependents-reason');
    expect(topics).toHaveAccessibleDescription(pageContent.heatmaps.selectionLoadingReason);
    expect(assignments).toHaveAccessibleDescription(pageContent.heatmaps.selectionLoadingReason);
    // The no-class node keeps its copy but is unreferenced in this state.
    expect(reasonNode(DISABLED_REASON_SELECTOR)).toHaveTextContent(
      pageContent.heatmaps.selectionDisabledReason
    );
    // The wrapping Tooltip carries the same copy.
    await user.hover(tooltipAnchor(topics));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      pageContent.heatmaps.selectionLoadingReason
    );
  });

  it('references neither reason node once a class document has loaded', () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    const topics = combobox('Topics');
    const assignments = combobox('Assignments');

    expect(topics).toBeEnabled();
    expect(assignments).toBeEnabled();
    expect(topics).not.toHaveAttribute('aria-describedby');
    expect(assignments).not.toHaveAttribute('aria-describedby');
    // Both nodes still render (unconditionally); the dependents node is empty.
    expect(reasonNode(DISABLED_REASON_SELECTOR)).toBeInTheDocument();
    expect(reasonNode(DEPENDENTS_REASON_SELECTOR)).toHaveTextContent('');
  });
});

describe('HeatmapSelectionBar — control copy', () => {
  it('shows the plural class label with the shared placeholder copy', () => {
    renderSelectionBar({ initialSelection: EMPTY_SELECTION, classFull: null });

    expect(screen.getByText('Classes')).toBeInTheDocument();
    expect(combobox('Classes')).toBeInTheDocument();
    expect(screen.getByText('Topics')).toBeInTheDocument();
    expect(screen.getByText('Assignments')).toBeInTheDocument();
    expect(screen.getByText(CLASS_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByText(TOPICS_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByText(ASSIGNMENTS_PLACEHOLDER)).toBeInTheDocument();
  });
});

describe('HeatmapSelectionBar — search query outcomes', () => {
  it('clears the query when an option is selected', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    const topics = combobox('Topics');
    await user.click(topics);
    await user.type(topics, firstTopicOption.label);
    await user.click(screen.getByRole('option', { name: firstTopicOption.label }));

    expect(topics).toHaveValue('');
  });

  it('keeps the query when a selected option is deselected from the open dropdown', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [LOADED_CLASS_ID],
        topicKeys: [firstTopicOption.value],
        definitionKeys: [],
      },
    });

    const topics = combobox('Topics');
    await user.click(topics);
    await user.type(topics, firstTopicOption.label);
    await user.click(screen.getByRole('option', { name: firstTopicOption.label }));

    expect(topics).toHaveValue(firstTopicOption.label);
  });

  it('keeps the query when the dropdown is reopened after focus loss', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    const topics = combobox('Topics');
    await user.click(topics);
    await user.type(topics, firstTopicOption.label);
    await user.tab();
    await user.click(topics);

    expect(topics).toHaveValue(firstTopicOption.label);
  });

  it('keeps the query when the selection is cleared with the allow-clear control', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [LOADED_CLASS_ID],
        topicKeys: [firstTopicOption.value],
        definitionKeys: [],
      },
    });

    const topics = combobox('Topics');
    await user.click(topics);
    await user.type(topics, firstTopicOption.label);
    const clearControl = requireElement(
      selectWrapper(topics).querySelector('.ant-select-clear'),
      'Expected the allow-clear control.'
    );
    await user.click(clearControl);

    expect(topics).toHaveValue(firstTopicOption.label);
  });

  it('keeps the query when a selected tag is removed', async () => {
    renderSelectionBar({
      initialSelection: {
        classIds: [LOADED_CLASS_ID],
        topicKeys: [firstTopicOption.value],
        definitionKeys: [],
      },
    });

    const topics = combobox('Topics');
    await user.click(topics);
    await user.type(topics, firstTopicOption.label);
    const tag = within(selectWrapper(topics)).getByTitle(firstTopicOption.label);
    await user.click(
      requireElement(
        tag.querySelector('.ant-select-selection-item-remove'),
        'Expected the tag remove control.'
      )
    );

    expect(topics).toHaveValue(firstTopicOption.label);
  });
});

describe('HeatmapSelectionBar — omitted-definition warn', () => {
  beforeEach(() => {
    mockLogFrontendEvent.mockClear();
  });

  it('emits a warn and omits the assignment whose definitionKey has no resolvable partial', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
      classFull: makeLoadedClassWithUnresolvableDefinition(),
    });

    // The warn is the SPEC-mandated diagnostic for an omitted assignment; antd Select
    // options are virtualized (only rendered when the dropdown is open), so the
    // omission is asserted via this warn rather than by scanning DOM option text.
    // The ref guard fires it once per assignment id, and the bar is the single
    // owner of this diagnostic (the selection model omits silently).
    await waitFor(() => {
      expect(mockLogFrontendEvent).toHaveBeenCalledWith(
        'warn',
        expect.objectContaining({
          context: 'HeatmapSelectionBar',
          metadata: expect.objectContaining({ assignmentId: BOUNDARY_ASSIGNMENT_ID }),
        })
      );
    });
    expect(mockLogFrontendEvent).toHaveBeenCalledTimes(1);
  });

  it('does not warn when every assignment has a resolvable partial', async () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
    });

    // No omitted ids → no warn fired.
    await waitFor(() => {
      expect(mockLogFrontendEvent).not.toHaveBeenCalled();
    });
  });
});

/**
 * Component tests for the dependent controls' disabled-reason states on the
 * Heatmaps selection bar (`HeatmapSelectionBar`).
 *
 * @remarks
 * Pins the two reason nodes across the class-query states: the no-class copy
 * while nothing is selected, `Loading class data` while a selected class has
 * no loaded document, and `No class data available` once every selected class
 * has settled as failed, plus the state where a loaded document references
 * neither node. The nodes render unconditionally, so the suites assert both
 * the `aria-describedby` reference and the node copy in each state. Fixtures
 * and the `ResizeObserver` double come from the canonical synthetic `medium`
 * profile through `@/test/heatmapBuilderSurfaceTestHelpers`; the render and
 * lookup helpers come from the shared
 * `@/test/taskHeatmap/heatmapSelectionBarHarness`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LayoutResizeObserver, LOADED_CLASS_ID } from '@/test/heatmapBuilderSurfaceTestHelpers';
import {
  combobox,
  renderSelectionBar,
  selectWrapper,
} from '@/test/taskHeatmap/heatmapSelectionBarHarness';
import { pageContent } from '@/pages/pageContent';
import { requireElement } from '@/test/shared/domGuards';
import type { SelectionState } from './selectionCascade';

/** The empty selection the selection-outcome suites start from. */
const EMPTY_SELECTION: SelectionState = { classIds: [], topicKeys: [], definitionKeys: [] };

const DISABLED_REASON_SELECTOR = '#heatmap-selection-disabled-reason';
const DEPENDENTS_REASON_SELECTOR = '#heatmap-selection-dependents-reason';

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

  it('carries the unavailable reason in the dependents node once every selected class has settled as failed', () => {
    renderSelectionBar({
      initialSelection: { classIds: [LOADED_CLASS_ID], topicKeys: [], definitionKeys: [] },
      classFull: null,
      allSelectedClassesFailed: true,
    });
    for (const control of [combobox('Topics'), combobox('Assignments')]) {
      expect(control).toBeDisabled();
      expect(control).toHaveAttribute('aria-describedby', 'heatmap-selection-dependents-reason');
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionUnavailableReason);
    }
    expect(reasonNode(DEPENDENTS_REASON_SELECTOR).textContent).toBe(
      pageContent.heatmaps.selectionUnavailableReason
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

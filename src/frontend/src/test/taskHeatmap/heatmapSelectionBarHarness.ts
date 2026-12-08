/**
 * Shared spec harness for the `HeatmapSelectionBar` component suites.
 *
 * @remarks
 * Wraps `renderHeatmapsSelectionBarHarness` with the canonical synthetic
 * `medium` fixtures and resolves the labelled combobox and Select wrapper
 * elements the suites assert through. Suites own their `userEvent` instance
 * and the `ResizeObserver` stub; this module holds no mock state.
 */

import { screen } from '@testing-library/react';
import {
  LOADED_CLASS_FULL,
  MEDIUM_CLASS_PARTIALS,
  MEDIUM_DEFINITION_PARTIALS,
  renderHeatmapsSelectionBarHarness,
} from '@/test/heatmapBuilderSurfaceTestHelpers';
import { requireElement } from '@/test/shared/domGuards';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { SelectionState } from '@/features/taskHeatmap/selectionCascade';

/** Properties for {@link renderSelectionBar}. */
export type HarnessProperties = Readonly<{
  initialSelection: SelectionState;
  classFull?: ClassFull | null;
  allSelectedClassesFailed?: boolean;
}>;

/**
 * Render the bar through the shared harness with the medium fixtures.
 * @param {HarnessProperties} properties - Initial selection and optional inputs.
 * @returns {void}
 */
export function renderSelectionBar({
  initialSelection,
  classFull,
  allSelectedClassesFailed,
}: HarnessProperties): void {
  renderHeatmapsSelectionBarHarness({
    initialSelection,
    classPartials: MEDIUM_CLASS_PARTIALS,
    assignmentDefinitionPartials: MEDIUM_DEFINITION_PARTIALS,
    classFull: classFull === undefined ? LOADED_CLASS_FULL : classFull,
    allSelectedClassesFailed,
  });
}

/**
 * Resolve a labelled combobox by exact accessible name.
 * @param {string} name - The control's accessible name.
 * @returns {HTMLElement} The combobox input.
 */
export function combobox(name: string): HTMLElement {
  return screen.getByRole('combobox', { name });
}

/**
 * Resolve the Ant Design Select wrapper that owns a combobox.
 * @param {HTMLElement} comboboxElement - The labelled combobox input.
 * @returns {HTMLElement} The owning `.ant-select` element.
 */
export function selectWrapper(comboboxElement: HTMLElement): HTMLElement {
  return requireElement(comboboxElement.closest('.ant-select'), 'Expected the Select wrapper.');
}

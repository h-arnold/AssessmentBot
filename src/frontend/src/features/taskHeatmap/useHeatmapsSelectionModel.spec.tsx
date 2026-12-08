/**
 * Tests for the Heatmaps selection model (`useHeatmapsSelectionModel`).
 *
 * The suite pins the selection seam the facade consumes: dispatching through
 * the cascade reducer, option derivation from the warm-up datasets and the
 * loaded class documents only, the expansion of selected definition keys into
 * the loaded class's instance assignment IDs, and the single-owner warning
 * contract: an unresolvable definition is omitted from the options without any
 * diagnostic here (the selection bar, which renders the option lists, owns the
 * omission warning).
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  useHeatmapsSelectionModel,
  useHeatmapsSelectionState,
  type HeatmapsSelectionModelInputs,
} from './useHeatmapsSelectionModel';
import {
  createAssignmentDefinitionPartials,
  createClassFull,
  createClassPartials,
} from '@/test/heatmapsPageDataFixtures';
import { createAssignmentPartial } from '@/test/dataAnalysis/fixtures';

const { mockLogFrontendEvent } = vi.hoisted(() => ({ mockLogFrontendEvent: vi.fn() }));

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendEvent: mockLogFrontendEvent,
    logFrontendError: vi.fn(),
  };
});

/** A definition key no fixture partial resolves, so the definition is omitted from the options. */
const UNRESOLVABLE_DEFINITION_KEY = 'def-without-resolvable-partial';

/** Selection-model inputs derived from the shared Heatmaps hook fixtures. */
type SelectionModelFixtureInputs = Pick<
  HeatmapsSelectionModelInputs,
  'classPartials' | 'assignmentDefinitionPartials' | 'loadedClasses'
>;

/**
 * Render the selection state and model hooks together, as the facade wires
 * them: the state hook first (the class query is keyed on the selected
 * classes), then the model with the loaded documents.
 *
 * @param {Partial<SelectionModelFixtureInputs>} overrides - Dataset and
 *   loaded-class inputs; absent inputs default to their empty shapes.
 * @returns {object} The rendered hook result exposing both hooks' values.
 */
function renderSelectionModel(overrides: Partial<SelectionModelFixtureInputs> = {}) {
  return renderHook(() => {
    const state = useHeatmapsSelectionState();
    const model = useHeatmapsSelectionModel({
      selection: state.selection,
      dispatch: state.dispatch,
      classPartials: overrides.classPartials ?? null,
      assignmentDefinitionPartials: overrides.assignmentDefinitionPartials ?? null,
      loadedClasses: overrides.loadedClasses ?? [],
    });
    return { state, model };
  });
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('useHeatmapsSelectionModel', () => {
  it('derives options from the warm-up partials and loaded classes only, and dispatches class selection', () => {
    const baseClassPartials = createClassPartials();
    const classPartials = [
      ...baseClassPartials,
      { ...baseClassPartials[0], classId: 'class-alpha-456', className: 'Alpha Class 7B' },
    ];
    const { result } = renderSelectionModel({
      classPartials,
      assignmentDefinitionPartials: createAssignmentDefinitionPartials(),
      loadedClasses: [createClassFull()],
    });

    // Class options come from the warm-up class-partials dataset only, sorted
    // by display label — not from the loaded class documents.
    expect(result.current.model.classOptions).toEqual([
      { value: 'class-alpha-456', label: 'Alpha Class 7B' },
      { value: 'class-abc-123', label: 'Test Class 7A' },
    ]);
    // Topic and definition options derive from the loaded class document's
    // definitions: one unique topic across both definitions, one option per
    // definition in first-appearance (class assignment) order.
    expect(result.current.model.topicOptions).toEqual([{ value: 'algebra', label: 'Algebra' }]);
    expect(result.current.model.definitionOptions).toEqual([
      { value: 'def1', label: 'Title def1' },
      { value: 'def2', label: 'Title def2' },
    ]);

    act(() => {
      result.current.model.selectClasses(['class-abc-123', 'class-alpha-456']);
    });

    expect(result.current.model.selection.classIds).toEqual([
      'class-abc-123',
      'class-alpha-456',
    ]);
  });

  it('expands selected definitions to the loaded class instance assignment IDs in definition order', () => {
    const loadedClass = createClassFull({
      assignments: [
        createAssignmentPartial({ assignmentId: 'a1', definitionKey: 'def1', submissions: [] }),
        createAssignmentPartial({ assignmentId: 'a2', definitionKey: 'def2', submissions: [] }),
        createAssignmentPartial({ assignmentId: 'a3', definitionKey: 'def1', submissions: [] }),
      ],
    });
    const { result } = renderSelectionModel({
      classPartials: createClassPartials(),
      assignmentDefinitionPartials: createAssignmentDefinitionPartials(),
      loadedClasses: [loadedClass],
    });

    act(() => {
      result.current.model.selectClasses(['class-abc-123']);
    });
    act(() => {
      result.current.model.changeDefinitions(['def2', 'def1', 'def-missing']);
    });

    // Definition selection order first (def2's instance, then def1's), then
    // class assignment order within the class (a1 before a3); def-missing has
    // no instance in the class and contributes nothing.
    expect(result.current.model.expandedAssignmentIds).toEqual(['a2', 'a1', 'a3']);
  });

  it('omits an unresolvable definition from the options without logging; the selection bar owns the warning', () => {
    const loadedClass = createClassFull({
      assignments: [
        createAssignmentPartial({
          assignmentId: 'a-boundary',
          definitionKey: UNRESOLVABLE_DEFINITION_KEY,
          submissions: [],
        }),
      ],
    });
    const { result } = renderSelectionModel({
      classPartials: createClassPartials(),
      assignmentDefinitionPartials: createAssignmentDefinitionPartials(),
      loadedClasses: [loadedClass],
    });

    // The class's only assignment has no resolvable partial, so no topic or
    // definition option is derived from the class.
    expect(result.current.model.topicOptions).toEqual([]);
    expect(result.current.model.definitionOptions).toEqual([]);

    // The model stays silent: the selection bar, which renders the option
    // lists, owns the single omission warning.
    expect(mockLogFrontendEvent).not.toHaveBeenCalled();
  });
});

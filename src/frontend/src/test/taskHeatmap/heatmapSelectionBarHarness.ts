/**
 * Shared spec harness for the `HeatmapSelectionBar` component suites.
 *
 * @remarks
 * Holds the canonical synthetic `medium` fixtures with their structural guards,
 * the corpus-derived option expectations, the `ResizeObserver` double for the
 * responsive tag overflow, and the low-level `renderHeatmapsSelectionBarHarness`
 * render harness with its selection probe. Suites own their `userEvent`
 * instance and install the `ResizeObserver` stub; this module holds no mock
 * state.
 */

import { createElement, Fragment, useReducer } from 'react';
import type { JSX } from 'react';
import { screen } from '@testing-library/react';
import { HeatmapSelectionBar } from '@/features/taskHeatmap/HeatmapSelectionBar';
import {
  selectionCascadeReducer,
  type SelectionState,
} from '@/features/taskHeatmap/selectionCascade';
import { deriveHeatmapsSelectionOptions } from '@/features/taskHeatmap/useHeatmapsSelectionModel';
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';
import { renderWithFrontendProviders } from '@/test/renderWithFrontendProviders';
import { requireElement } from '@/test/shared/domGuards';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassPartial } from '@/services/googleClassrooms/classPartialsService';
import mediumClassPartialsRaw from '@synthetic/medium/classPartials.json?raw';
import mediumDefinitionPartialsRaw from '@synthetic/medium/assignmentDefinitionPartials.json?raw';
import mediumClassesByIdRaw from '@synthetic/medium/classesById.json?raw';

/** Minimum option count a derived option list must reach for the suites below. */
const MINIMUM_OPTION_COUNT = 2;

/** Canonical `medium` class partials (class options), with the guards the suites rely on. */
export const MEDIUM_CLASS_PARTIALS: ClassPartial[] = JSON.parse(
  mediumClassPartialsRaw
) as ClassPartial[];
if (MEDIUM_CLASS_PARTIALS.length < MINIMUM_OPTION_COUNT) {
  throw new Error('Expected the medium corpus to offer at least two class options.');
}
if (MEDIUM_CLASS_PARTIALS.every((classPartial) => classPartial.className !== null)) {
  throw new Error('Expected the medium corpus to include a class partial with a null name.');
}

/** Canonical `medium` assignment-definition partials (topic + definition labels). */
export const MEDIUM_DEFINITION_PARTIALS: AssignmentDefinitionPartialsResponse = JSON.parse(
  mediumDefinitionPartialsRaw
) as AssignmentDefinitionPartialsResponse;

/** Class option labels in the order the bar renders them (sorted by label). */
export const CLASS_LABELS_SORTED: readonly string[] = MEDIUM_CLASS_PARTIALS.map((classPartial) =>
  resolveClassDisplayName(classPartial.className)
).toSorted((left, right) => left.localeCompare(right));

/**
 * Resolve the class ID behind a rendered class option label.
 * @param {string} label - The display label shown for the class.
 * @returns {string} The class's ID.
 */
export function resolveClassOptionId(label: string): string {
  const classPartial = MEDIUM_CLASS_PARTIALS.find(
    (candidate) => resolveClassDisplayName(candidate.className) === label
  );
  if (classPartial === undefined) {
    throw new Error(`Expected a medium class partial with display label "${label}".`);
  }
  return classPartial.classId;
}

/** The loaded corpus class: named, with a definition that repeats inside it. */
const LOADED_CLASS_ENTRY = Object.entries(
  JSON.parse(mediumClassesByIdRaw) as Record<string, ClassFull>
).find(([, classFull]) => {
  const uniqueDefinitionCount = new Set(
    classFull.assignments.map((assignment) => assignment.assignmentDefinitionKey)
  ).size;
  return classFull.className !== null && uniqueDefinitionCount < classFull.assignments.length;
});
if (LOADED_CLASS_ENTRY === undefined) {
  throw new Error('Expected the medium corpus to hold a named class with a repeated definition.');
}

/** The loaded corpus class's ID, used as the suite's selected class. */
export const LOADED_CLASS_ID: string = LOADED_CLASS_ENTRY[0];

/** The loaded corpus class document. */
export const LOADED_CLASS_FULL: ClassFull = LOADED_CLASS_ENTRY[1];

/**
 * A second loaded corpus class document: named and distinct from
 * `LOADED_CLASS_FULL`, for the multi-document suites.
 */
const SECOND_LOADED_CLASS_ENTRY = Object.entries(
  JSON.parse(mediumClassesByIdRaw) as Record<string, ClassFull>
).find(([classId, classFull]) => classId !== LOADED_CLASS_ID && classFull.className !== null);
if (SECOND_LOADED_CLASS_ENTRY === undefined) {
  throw new Error('Expected the medium corpus to hold a second named class.');
}

/** The second loaded corpus class's ID. */
export const SECOND_LOADED_CLASS_ID: string = SECOND_LOADED_CLASS_ENTRY[0];

/** The second loaded corpus class document. */
export const SECOND_LOADED_CLASS_FULL: ClassFull = SECOND_LOADED_CLASS_ENTRY[1];

/**
 * Definition options for the loaded class: one per unique resolvable definition,
 * in `ClassFull.assignments` first-appearance order, derived independently from
 * the committed corpus records.
 */
export const EXPECTED_DEFINITION_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = (() => {
  const seen = new Set<string>();
  const collected: { value: string; label: string }[] = [];
  for (const assignment of LOADED_CLASS_FULL.assignments) {
    if (seen.has(assignment.assignmentDefinitionKey)) {
      continue;
    }
    seen.add(assignment.assignmentDefinitionKey);
    const partial = MEDIUM_DEFINITION_PARTIALS.find(
      (candidate) => candidate.definitionKey === assignment.assignmentDefinitionKey
    );
    if (partial !== undefined) {
      collected.push({ value: assignment.assignmentDefinitionKey, label: partial.primaryTitle });
    }
  }
  return collected;
})();
if (EXPECTED_DEFINITION_OPTIONS.length < MINIMUM_OPTION_COUNT) {
  throw new Error('Expected the loaded class to resolve at least two definition options.');
}

/** Topic options for the loaded class: unique resolved topics, sorted by label. */
export const EXPECTED_TOPIC_OPTIONS: ReadonlyArray<{ value: string; label: string }> = (() => {
  const seen = new Set<string>();
  const collected: { value: string; label: string }[] = [];
  for (const option of EXPECTED_DEFINITION_OPTIONS) {
    const partial = MEDIUM_DEFINITION_PARTIALS.find(
      (candidate) => candidate.definitionKey === option.value
    );
    if (partial === undefined || seen.has(partial.primaryTopicKey)) {
      continue;
    }
    seen.add(partial.primaryTopicKey);
    collected.push({ value: partial.primaryTopicKey, label: partial.primaryTopic });
  }
  return collected.toSorted((left, right) => left.label.localeCompare(right.label));
})();
if (EXPECTED_TOPIC_OPTIONS.length < MINIMUM_OPTION_COUNT) {
  throw new Error('Expected the loaded class to resolve at least two topic options.');
}

const repeatedDefinition = EXPECTED_DEFINITION_OPTIONS.find((option) => {
  const instanceCount = LOADED_CLASS_FULL.assignments.filter(
    (assignment) => assignment.assignmentDefinitionKey === option.value
  ).length;
  return instanceCount > 1;
});
if (repeatedDefinition === undefined) {
  throw new Error('Expected the loaded class to repeat at least one definition.');
}

/** A loaded-class definition with more than one assignment instance. */
export const REPEATED_DEFINITION: { value: string; label: string } = repeatedDefinition;

/** An assignment definition key no committed partial resolves. */
export const BOUNDARY_DEFINITION_KEY = 'def-without-resolvable-partial';

/** The assignment instance whose definition key the boundary clone re-points. */
export const BOUNDARY_ASSIGNMENT_ID: string = LOADED_CLASS_FULL.assignments[0].assignmentId;

/** The second corpus class's assignment instance the boundary clone re-points. */
export const SECOND_BOUNDARY_ASSIGNMENT_ID: string =
  SECOND_LOADED_CLASS_FULL.assignments[0].assignmentId;

/**
 * Clone a loaded class document with its first assignment re-pointed to an
 * unresolvable definition key (the corpus itself resolves every definition).
 * @param {ClassFull} classFull - The corpus class document to clone.
 * @returns {ClassFull} The boundary class fixture.
 */
export function makeClassWithUnresolvableDefinition(classFull: ClassFull): ClassFull {
  const clone = structuredClone(classFull);
  clone.assignments[0].assignmentDefinitionKey = BOUNDARY_DEFINITION_KEY;
  return clone;
}

/** Width the layout double reports for the tags container, in pixels. */
const LAYOUT_CONTAINER_WIDTH_PX = 500;

/** Width the layout double reports for each rendered tag, in pixels. */
const LAYOUT_ITEM_WIDTH_PX = 50;

/**
 * Layout-aware `ResizeObserver` double for the responsive tag overflow.
 *
 * @remarks
 * happy-dom reports every element width as `0`, so `maxTagCount="responsive"` collapses
 * the selected values into a `+ N …` rest tag and the real tag remove controls never
 * render. This double reports a 500px container and 50px tags so the tags stay visible.
 * `@rc-component/resize-observer` caches one observer instance per module, so the stub
 * must be installed before the importing spec file's first render.
 */
export class LayoutResizeObserver {
  private readonly callback: ResizeObserverCallback;

  /**
   * Create the double for one cached observer instance.
   * @param {ResizeObserverCallback} callback - The observer callback.
   */
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  /**
   * Report the measured width for an observed element on the next microtask.
   * @param {Element} element - The observed element.
   * @returns {void}
   */
  observe(element: Element): void {
    const isContainer = element.classList.contains('ant-select-selection-overflow');
    const width = isContainer ? LAYOUT_CONTAINER_WIDTH_PX : LAYOUT_ITEM_WIDTH_PX;
    Object.defineProperties(element, {
      clientWidth: { configurable: true, value: width },
      offsetWidth: { configurable: true, value: width },
    });
    queueMicrotask(() => {
      this.callback(
        [{ target: element } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver
      );
    });
  }

  /**
   * Stop observing an element (no measurement state is retained).
   * @returns {void}
   */
  unobserve(): void {
    return;
  }

  /**
   * Drop every observation (no measurement state is retained).
   * @returns {void}
   */
  disconnect(): void {
    return;
  }
}

/** Properties for {@link renderHeatmapsSelectionBarHarness}. */
export type HeatmapsSelectionBarHarnessProperties = Readonly<{
  /** The selection state the bar renders first. */
  initialSelection: SelectionState;
  /** Warm-up class partials (class options). */
  classPartials: ClassPartial[];
  /** Warm-up definition partials (label + topic resolution). */
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse;
  /** Loaded class document; null while no document has loaded. */
  classFull: ClassFull | null;
  /**
   * Loaded documents per selected class, in selected-class order, as the bar's
   * `classDocuments` prop; when omitted, the single `classFull` document (or
   * none) stands in.
   */
  classDocuments?: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  /**
   * Whether the warm-up class-partials dataset is still loading; defaults to
   * false (every selected class settled).
   */
  isClassPartialsLoading?: boolean;
  /**
   * Whether any selected class's document query is still pending; defaults to
   * false.
   */
  isAnySelectedClassPending?: boolean;
  /**
   * Whether every selected class has settled as failed with no cached document.
   * The owning surface derives this from its loaded, failed and deferred class
   * id lists; the bar uses it to switch the dependents' reason from the
   * loading copy to the unavailable copy.
   */
  allSelectedClassesFailed?: boolean;
}>;

/**
 * Render the selection bar with real cascade state behind its callbacks, plus a
 * JSON probe of the selection state. The availability map handed to the reducer
 * is derived from the supplied definition partials (known by construction in
 * every suite).
 * @param {HeatmapsSelectionBarHarnessProperties} properties - The bar inputs.
 * @returns {void}
 */
export function renderHeatmapsSelectionBarHarness(
  properties: HeatmapsSelectionBarHarnessProperties
): void {
  const availableDefinitions = new Map(
    properties.assignmentDefinitionPartials.map((partial) => [partial.definitionKey, partial.primaryTopicKey])
  );

  /**
   * Render the bar against the cascade reducer state, with a selection probe.
   * @returns {JSX.Element} The selection bar plus the selection probe.
   */
  function SelectionHarness(): JSX.Element {
    const [selection, dispatch] = useReducer(selectionCascadeReducer, properties.initialSelection);
    // Loaded documents per selected class, defaulting to the single `classFull`
    // document when the suite supplies no list.
    const classDocuments =
      properties.classDocuments ??
      (properties.classFull === null
        ? []
        : [{ classId: properties.classFull.classId, classFull: properties.classFull }]);
    // The bar consumes the production option derivation, exactly as the
    // page-data hook does; the harness keeps no option logic of its own.
    const { classOptions, topicOptions, definitionOptions } = deriveHeatmapsSelectionOptions(
      properties.classPartials,
      properties.assignmentDefinitionPartials,
      classDocuments.map((document) => document.classFull),
      selection.topicKeys
    );

    return createElement(
      Fragment,
      null,
      createElement(HeatmapSelectionBar, {
        selection,
        classOptions,
        topicOptions,
        definitionOptions,
        assignmentDefinitionPartials: properties.assignmentDefinitionPartials,
        classDocuments,
        isClassPartialsLoading: properties.isClassPartialsLoading ?? false,
        isAnySelectedClassPending: properties.isAnySelectedClassPending ?? false,
        allSelectedClassesFailed: properties.allSelectedClassesFailed ?? false,
        selectClasses: (classIds: readonly string[]) =>
          dispatch({ type: 'changeClassIds', classIds, availableDefinitions }),
        changeTopics: (topicKeys: readonly string[]) =>
          dispatch({ type: 'changeTopics', topicKeys, availableDefinitions }),
        changeDefinitions: (definitionKeys: readonly string[]) =>
          dispatch({ type: 'changeDefinitions', definitionKeys }),
      }),
      createElement('div', { 'data-testid': 'selection-state' }, JSON.stringify(selection))
    );
  }

  renderWithFrontendProviders(createElement(SelectionHarness));
}

/**
 * Read the current cascade selection from the harness probe.
 * @returns {SelectionState} The rendered selection state.
 */
export function readHeatmapsSelectionProbe(): SelectionState {
  const probe = requireElement(
    screen.getByTestId('selection-state'),
    'Expected the selection probe.'
  );
  return JSON.parse(probe.textContent ?? '') as SelectionState;
}

/** Properties for {@link renderSelectionBar}. */
export type HarnessProperties = Readonly<{
  initialSelection: SelectionState;
  classFull?: ClassFull | null;
  /** Loaded documents per selected class; when omitted, the `classFull` document stands in. */
  classDocuments?: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  /** Whether the warm-up class-partials dataset is still loading. */
  isClassPartialsLoading?: boolean;
  /** Whether any selected class's document query is still pending. */
  isAnySelectedClassPending?: boolean;
  /** Whether every selected class has settled as failed with no cached document. */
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
  classDocuments,
  isClassPartialsLoading,
  isAnySelectedClassPending,
  allSelectedClassesFailed,
}: HarnessProperties): void {
  renderHeatmapsSelectionBarHarness({
    initialSelection,
    classPartials: MEDIUM_CLASS_PARTIALS,
    assignmentDefinitionPartials: MEDIUM_DEFINITION_PARTIALS,
    classFull: classFull === undefined ? LOADED_CLASS_FULL : classFull,
    classDocuments,
    isClassPartialsLoading,
    isAnySelectedClassPending,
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

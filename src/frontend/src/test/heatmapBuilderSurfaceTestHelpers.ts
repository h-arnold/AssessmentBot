import { createElement, Fragment, useReducer } from 'react';
import type { JSX } from 'react';
import { vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithFrontendProviders } from './renderWithFrontendProviders';
import { requireElement } from './shared/domGuards';
import { pageContent } from '../pages/pageContent';
import { HeatmapBuilderSurface } from '../features/taskHeatmap/HeatmapBuilderSurface';
import { HeatmapSelectionBar } from '../features/taskHeatmap/HeatmapSelectionBar';
import { useHeatmapsPageData } from '../features/taskHeatmap/useHeatmapsPageData';
import type { HeatmapsPageData } from '../features/taskHeatmap/useHeatmapsPageData';
import type { HeatmapsSurfaceState } from '../features/taskHeatmap/heatmapsSurfaceState';
import {
  INITIAL_SELECTION_STATE,
  selectionCascadeReducer,
  type SelectionState,
} from '../features/taskHeatmap/selectionCascade';
import { resolveClassDisplayName } from '../features/shared/classDisplay';
import { deriveHeatmapsSelectionOptions } from '../features/taskHeatmap/useHeatmapsSelectionModel';
import type { MergedHeatmapResult } from '../services/dataAnalysis/heatmapAdapter.merged';
import type { AssignmentDefinitionPartialsResponse } from '../services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '../services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassPartial } from '../services/googleClassrooms/classPartialsService';
import mediumClassPartialsRaw from '@synthetic/medium/classPartials.json?raw';
import mediumDefinitionPartialsRaw from '@synthetic/medium/assignmentDefinitionPartials.json?raw';
import mediumClassesByIdRaw from '@synthetic/medium/classesById.json?raw';
import { createNotAttemptedMetricResult } from './dataAnalysis/fixtures';
import {
  createHeatmapClassFull,
  createHeatmapDefinitionPartial,
  createHeatmapMergedResult,
} from './dataAnalysis/heatmapFixtures';

export const PAGE_TITLE = pageContent.heatmaps.heading;
export const NO_CLASS_EMPTY_COPY = pageContent.heatmaps.noClassEmpty;
export const NO_ASSIGNMENTS_EMPTY_COPY = pageContent.heatmaps.noAssignmentsEmpty;
export const DISABLED_REASON = pageContent.heatmaps.selectionDisabledReason;
export const SELECTOR_CONTROL_COUNT = 3;
export const CLASS_PLACEHOLDER = 'Select classes';
export const TOPICS_PLACEHOLDER = 'Select topics';
export const ASSIGNMENTS_PLACEHOLDER = 'Select assignments';

export const NOT_ATTEMPTED_CELL = {
  completeness: createNotAttemptedMetricResult(),
  accuracy: createNotAttemptedMetricResult(),
  spag: createNotAttemptedMetricResult(),
} as const;

/**
 * Build a minimal merged heatmap fixture for surface rendering.
 *
 * @returns {MergedHeatmapResult} A small merged heatmap view-model fixture.
 */
export function buildMergedResult(): MergedHeatmapResult {
  return createHeatmapMergedResult({
    classId: 'class-1',
    className: 'Test Class 7A',
    rows: [{ studentId: 's-1', studentName: 'Student One', cells: [NOT_ATTEMPTED_CELL] }],
  });
}

/** Definition partials used to provide realistic assignment labels in selectors. */
export const ASSIGNMENT_DEFINITION_PARTIALS: AssignmentDefinitionPartialsResponse = [
  createHeatmapDefinitionPartial({
    definitionKey: 'def1',
    primaryTitle: 'Title def1',
    taskId: 'tA',
    taskTitle: 'Task A',
  }),
  createHeatmapDefinitionPartial({
    definitionKey: 'def2',
    primaryTitle: 'Title def2',
    taskId: 'tB',
    taskTitle: 'Task B',
  }),
];

/** Default class fixture used by the selected-class states. */
export const CLASS_FULL: ClassFull = createHeatmapClassFull({
  classId: 'class-1',
});

/**
 * Per-class query fixture fields mirrored from the real hook's page data,
 * where `classFull` is a derivation of the first loaded document.
 */
type HeatmapsClassQueryFields = Readonly<{
  classFull: ClassFull | null;
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  loadedClassIds: readonly string[];
  failedClassIds: readonly string[];
  deferredClassIds: readonly string[];
}>;

/**
 * Derive the fixture's `classFull` from the first loaded document, mirroring
 * the real hook: the caller's explicit document wins, then the first loaded
 * entry, else null.
 *
 * @param {Partial<HeatmapsPageData>} overrides - The caller's fixture overrides.
 * @param {HeatmapsClassQueryFields['classDocuments']} classDocuments - The loaded documents.
 * @returns {ClassFull | null} The derived class document.
 */
function deriveFixtureClassFull(
  overrides: Partial<HeatmapsPageData>,
  classDocuments: HeatmapsClassQueryFields['classDocuments']
): ClassFull | null {
  return overrides.classFull ?? classDocuments[0]?.classFull ?? null;
}

/**
 * Derive the per-class query fixture fields the way the real hook would, from
 * the caller's overrides, keeping every field overridable. `classFull` stays a
 * derivation of the first loaded document, never a second source of truth.
 *
 * @param {Partial<HeatmapsPageData>} overrides - The caller's fixture overrides.
 * @param {ClassFull | null} classFull - The caller's seed for `classDocuments`, null when none.
 * @param {readonly string[]} selectionClassIds - The selected class ids.
 * @returns {HeatmapsClassQueryFields} The per-class query fields.
 */
function makeClassQueryFields(
  overrides: Partial<HeatmapsPageData>,
  classFull: ClassFull | null,
  selectionClassIds: readonly string[]
): HeatmapsClassQueryFields {
  const classDocuments =
    overrides.classDocuments ??
    (classFull === null ? [] : [{ classId: classFull.classId, classFull }]);
  return {
    classFull: deriveFixtureClassFull(overrides, classDocuments),
    classDocuments,
    loadedClassIds: overrides.loadedClassIds ?? classDocuments.map((entry) => entry.classId),
    failedClassIds: overrides.failedClassIds ?? [],
    deferredClassIds: overrides.deferredClassIds ?? selectionClassIds,
  };
}

/**
 * Create a complete page-data fixture with the supplied field overrides.
 *
 * @remarks
 * The per-class query fields mirror the real hook: `classDocuments` holds one
 * entry per loaded class and `classFull` derives from its first document (the
 * caller's `classFull` seeds `classDocuments` unless overridden);
 * `loadedClassIds` lists the loaded document ids, `failedClassIds` starts empty
 * and `deferredClassIds` follows the selected class ids. Failure, partial-load
 * and deferral states pass those lists explicitly.
 *
 * @param {Partial<HeatmapsPageData>} [overrides] Fields to override in the fixture.
 * @returns {HeatmapsPageData} A complete page-data fixture for the surface.
 */
function makePageData(overrides: Partial<HeatmapsPageData> = {}): HeatmapsPageData {
  const base: Omit<
    HeatmapsPageData,
    'classDocuments' | 'loadedClassIds' | 'failedClassIds' | 'deferredClassIds'
  > = {
    selection: INITIAL_SELECTION_STATE,
    classOptions: [],
    topicOptions: [],
    definitionOptions: [],
    assignmentDefinitionPartials: null,
    classFull: null,
    analyserResult: null,
    mergedResult: null,
    mergedPreview: null,
    error: null,
    surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
    selectClasses: vi.fn(),
    changeTopics: vi.fn(),
    changeDefinitions: vi.fn(),
    isRefreshing: false,
    refetch: vi.fn(),
  };
  const merged = { ...base, ...overrides };
  const classQueryFields = makeClassQueryFields(
    overrides,
    merged.classFull,
    merged.selection.classIds
  );
  // Mirror the real hook: the option lists derive from the fixture's datasets
  // and selection, through the production derivation, unless the caller
  // supplied a list explicitly.
  const derived = deriveHeatmapsSelectionOptions(
    null,
    merged.assignmentDefinitionPartials,
    classQueryFields.classDocuments.map((entry) => entry.classFull),
    merged.selection.topicKeys
  );
  return {
    ...merged,
    ...classQueryFields,
    classOptions: overrides.classOptions ?? derived.classOptions,
    topicOptions: overrides.topicOptions ?? derived.topicOptions,
    definitionOptions: overrides.definitionOptions ?? derived.definitionOptions,
  };
}

const mockUseHeatmapsPageData = useHeatmapsPageData as unknown as ReturnType<typeof vi.fn>;

/**
 * Render the surface with the given mocked hook data overrides.
 *
 * @param {Partial<HeatmapsPageData>} [overrides] Mock hook values for the rendered state.
 */
export function renderSurface(overrides: Partial<HeatmapsPageData> = {}): void {
  mockUseHeatmapsPageData.mockReturnValue(makePageData(overrides));
  renderWithFrontendProviders(createElement(HeatmapBuilderSurface));
}

// ---------------------------------------------------------------------------
// Heatmaps selection-bar support (shared by the HeatmapSelectionBar suites)
// ---------------------------------------------------------------------------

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

/**
 * Clone the loaded corpus class with one assignment re-pointed to an
 * unresolvable definition key (the corpus itself resolves every definition).
 * @returns {ClassFull} The boundary class fixture.
 */
export function makeLoadedClassWithUnresolvableDefinition(): ClassFull {
  const clone = structuredClone(LOADED_CLASS_FULL);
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
    // The bar consumes the production option derivation, exactly as the
    // page-data hook does; the harness keeps no option logic of its own.
    const { classOptions, topicOptions, definitionOptions } = deriveHeatmapsSelectionOptions(
      properties.classPartials,
      properties.assignmentDefinitionPartials,
      properties.classFull === null ? [] : [properties.classFull],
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
        classFull: properties.classFull,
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

import { createElement } from 'react';
import { vi } from 'vitest';
import { renderWithFrontendProviders } from './renderWithFrontendProviders';
import { pageContent } from '../pages/pageContent';
import { HeatmapBuilderSurface } from '../features/taskHeatmap/HeatmapBuilderSurface';
import { useHeatmapsPageData } from '../features/taskHeatmap/useHeatmapsPageData';
import type { HeatmapsPageData } from '../features/taskHeatmap/useHeatmapsPageData';
import type { HeatmapsSurfaceState } from '../features/taskHeatmap/heatmapsSurfaceState';
import { INITIAL_SELECTION_STATE } from '../features/taskHeatmap/selectionCascade';
import { deriveHeatmapsSelectionOptions } from '../features/taskHeatmap/useHeatmapsSelectionModel';
import type { MergedHeatmapResult } from '../services/dataAnalysis/heatmapAdapter.merged';
import type { AssignmentDefinitionPartialsResponse } from '../services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '../services/googleClassrooms/classDetail/classDetailService.zod';
import {
  createHeatmapClassFull,
  createHeatmapDefinitionPartial,
  createHeatmapMergedResult,
  createHeatmapMergedRow,
} from './dataAnalysis/heatmapFixtures';

export const PAGE_TITLE = pageContent.heatmaps.heading;
export const NO_CLASS_EMPTY_COPY = pageContent.heatmaps.noClassEmpty;
export const NO_ASSIGNMENTS_EMPTY_COPY = pageContent.heatmaps.noAssignmentsEmpty;
export const DISABLED_REASON = pageContent.heatmaps.selectionDisabledReason;
export const SELECTOR_CONTROL_COUNT = 3;
export const CLASS_PLACEHOLDER = 'Select classes';
export const TOPICS_PLACEHOLDER = 'Select topics';
export const ASSIGNMENTS_PLACEHOLDER = 'Select assignments';

/**
 * Build a minimal merged heatmap fixture for surface rendering.
 *
 * @returns {MergedHeatmapResult} A small merged heatmap view-model fixture.
 */
export function buildMergedResult(): MergedHeatmapResult {
  const result = createHeatmapMergedResult({
    classIds: ['class-1'],
    selectedClassCount: 1,
    rows: [createHeatmapMergedRow({ rowKey: 'class-1::s-1', classId: 'class-1' })],
  });
  return {
    ...result,
    sourceAssignments: result.sourceAssignments.map((entry) => ({ ...entry, classId: 'class-1' })),
  };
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

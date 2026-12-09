/**
 * Fixtures and input builders for the per-class analysis suites.
 *
 * @remarks
 * Shared by the `useHeatmapsAnalysis` hook spec, the `runHeatmapsClassPipeline`
 * per-class spec and the `useHeatmapsPageData` multi-class delegation spec.
 * Healthy multi-class cases select schema-validated class documents from the
 * committed synthetic `medium` profile through `heatmapsPipelineFixtures`,
 * and expectations derive from those documents rather than pinning corpus
 * literals. Averaging and merged fixtures are keyed by class ID so identity
 * assertions can tell the classes' mocked results apart; the corpus commits
 * no analysis outputs, so those remain mock-keyed builders.
 */

import type { UseQueryResult } from '@tanstack/react-query';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { HeatmapsAnalysisInputs } from '@/features/taskHeatmap/useHeatmapsAnalysis';
import { createHeatmapMergedResult } from '@/test/dataAnalysis/heatmapFixtures';
import {
  createAveragingResult,
  createDatasetState,
  createMockQueryResult,
} from '@/test/heatmapsPageDataFixtures';
import { deepFreeze } from '../shared/canonicalFixturePrimitives';
import {
  MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
  MEDIUM_FIRST_CLASS,
  MEDIUM_FIRST_CLASS_ID,
  MEDIUM_SECOND_CLASS,
  MEDIUM_SECOND_CLASS_ID,
  MEDIUM_SELECTED_DEFINITION_KEY,
  MEDIUM_THIRD_CLASS,
  MEDIUM_THIRD_CLASS_ID,
} from './heatmapsPipelineFixtures';

export { mediumSelectedInstanceIds } from './heatmapsPipelineFixtures';

/** The first selected class's ID in the per-class analysis cases. */
export const FIRST_CLASS_ID = MEDIUM_FIRST_CLASS_ID;

/** The second selected class's ID in the per-class analysis cases. */
export const SECOND_CLASS_ID = MEDIUM_SECOND_CLASS_ID;

/** The third selected class's ID, used to prove selected-class entry ordering. */
export const THIRD_CLASS_ID = MEDIUM_THIRD_CLASS_ID;

/** The definition key the healthy multi-class cases select. */
export const SELECTED_DEFINITION_KEY = MEDIUM_SELECTED_DEFINITION_KEY;

/** The first selected class's canonical `medium` document (deep-frozen). */
export const FIRST_CLASS: ClassFull = MEDIUM_FIRST_CLASS;

/** The second selected class's canonical `medium` document (deep-frozen). */
export const SECOND_CLASS: ClassFull = MEDIUM_SECOND_CLASS;

/** The third selected class's canonical `medium` document (deep-frozen). */
export const THIRD_CLASS: ClassFull = MEDIUM_THIRD_CLASS;

/**
 * The zero-instance boundary class: a detached clone of the second selected
 * class with every selected-definition instance removed.
 *
 * @remarks
 * Boundary fixture (the corpus cannot express the case): every `medium` class
 * carries every full definition, so no canonical class lacks a selected
 * definition's instance; the clone removes them locally.
 */
export const ZERO_INSTANCE_CLASS: ClassFull = deepFreeze({
  ...MEDIUM_SECOND_CLASS,
  assignments: MEDIUM_SECOND_CLASS.assignments.filter(
    (assignment) => assignment.assignmentDefinitionKey !== SELECTED_DEFINITION_KEY
  ),
});

/**
 * The number of `analyse()` calls the two-class healthy cases must observe —
 * one per analysed class — named so the per-class assertion stays readable.
 */
export const TWO_CLASS_ANALYSE_CALLS = 2;

/** The number of `analyse()` calls the three-class ordering case must observe. */
export const THREE_CLASS_ANALYSE_CALLS = 3;

/**
 * Build the per-class analysis inputs for a two-class selection with both
 * classes loaded, the selected definition deferred, and defaults overridable
 * per case.
 *
 * @param {Partial<HeatmapsAnalysisInputs>} [overrides] - Field overrides.
 * @returns {HeatmapsAnalysisInputs} The inputs for one hook render.
 */
export function createAnalysisInputs(
  overrides: Partial<HeatmapsAnalysisInputs> = {}
): HeatmapsAnalysisInputs {
  return {
    classIds: [FIRST_CLASS_ID, SECOND_CLASS_ID],
    queryResults: [createLoadedClassQuery(FIRST_CLASS), createLoadedClassQuery(SECOND_CLASS)],
    deferredClassIds: [FIRST_CLASS_ID, SECOND_CLASS_ID],
    deferredDefinitionKeys: [SELECTED_DEFINITION_KEY],
    assignmentDefinitionPartials: MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
    adpDatasetState: createDatasetState(),
    ...overrides,
  };
}

/**
 * Build an averaging result keyed to one class so identity assertions can
 * tell the classes' analyser outputs apart.
 *
 * @param {string} classId - The class ID stamped on the result.
 * @returns {AveragingResult} An averaging-result fixture for that class.
 */
export function createAveragingResultFor(classId: string): AveragingResult {
  return { ...createAveragingResult(), classId };
}

/**
 * Build a merged-heatmap result keyed to one class so identity assertions can
 * tell the classes' adapter outputs apart.
 *
 * @param {string} classId - The class ID stamped on the result.
 * @returns {MergedHeatmapResult} A merged-result fixture for that class.
 */
export function createMergedResultFor(classId: string): MergedHeatmapResult {
  return createHeatmapMergedResult({ classId, className: `Class ${classId}` });
}

/**
 * Build a loaded per-class query result holding the supplied document.
 *
 * @param {ClassFull} classFull - The class document the query holds.
 * @returns {UseQueryResult<ClassFull | null, Error>} A successful query result.
 */
export function createLoadedClassQuery(
  classFull: ClassFull
): UseQueryResult<ClassFull | null, Error> {
  return createMockQueryResult<ClassFull | null>({ data: classFull });
}

/**
 * Build a rejected per-class query result that retained its cached document,
 * the refetch-rejection shape the `load` exclusion cases exercise.
 *
 * @param {ClassFull} classFull - The cached document retained by the query.
 * @param {Error} error - The read rejection error.
 * @returns {UseQueryResult<ClassFull | null, Error>} An errored query result with data.
 */
export function createRefetchRejectedClassQuery(
  classFull: ClassFull,
  error: Error
): UseQueryResult<ClassFull | null, Error> {
  return createMockQueryResult<ClassFull | null>({ data: classFull, isError: true, error });
}

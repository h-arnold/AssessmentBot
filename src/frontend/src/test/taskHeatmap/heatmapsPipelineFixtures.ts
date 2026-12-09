/**
 * Shared fixtures for the `heatmapsPipeline` suites.
 *
 * @remarks
 * Two families. The healthy multi-class cases select schema-validated
 * documents from the committed synthetic `medium` profile (see
 * `docs/developer/testing/synthetic-test-data.md`) and derive every
 * expectation from those records. The minimal hand-built builders below remain
 * for the single-class guard, throw and dedupe cases, where the boundary under
 * test is a null input or a throwing analyser or adapter; the corpus cannot
 * express those boundaries and the class internals are
 * unobserved, so each builder carries its own justification.
 */

import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type {
  AssignmentDefinitionPartial,
  AssignmentDefinitionPartialsResponse,
} from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { ClassHeatmapProjection } from '@/services/dataAnalysis/heatmapAdapter.merged';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { AssignmentDefinitionPartialsResponseSchema } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { deepFreeze } from '../shared/canonicalFixturePrimitives';
import classesByIdRaw from '@synthetic/medium/classesById.json?raw';
import assignmentDefinitionPartialsRaw from '@synthetic/medium/assignmentDefinitionPartials.json?raw';

// ---------------------------------------------------------------------------
// Canonical synthetic `medium` selections (healthy multi-class cases)
// ---------------------------------------------------------------------------

/** The first canonical `medium` class ID, in selection order. */
export const MEDIUM_FIRST_CLASS_ID = 'class-0';

/** The second canonical `medium` class ID, in selection order. */
export const MEDIUM_SECOND_CLASS_ID = 'class-1';

/** The third canonical `medium` class ID, used for stale-class and ordering cases. */
export const MEDIUM_THIRD_CLASS_ID = 'class-2';

/**
 * The definition the healthy multi-class cases select. The `medium` profile
 * repeats it inside class-0 and class-2, so per-class shaping must keep both
 * of one class's instances while dropping the class's other assignments.
 */
export const MEDIUM_SELECTED_DEFINITION_KEY = 'definition-0-slides';

const mediumClassesById = JSON.parse(classesByIdRaw) as Record<string, unknown>;

/** The canonical `medium` definition registry, validated and deep-frozen. */
export const MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS: AssignmentDefinitionPartialsResponse =
  deepFreeze(
    AssignmentDefinitionPartialsResponseSchema.parse(JSON.parse(assignmentDefinitionPartialsRaw))
  );

/**
 * Load one canonical `medium` class document through the real read schema.
 *
 * @remarks
 * Structural guard for the healthy cases: the committed profile must still
 * carry the class, and the class must still carry an instance of the selected
 * definition. Documents are deep-frozen; clone before any deliberate mutation.
 *
 * @param {string} classId - The canonical class ID to load.
 * @returns {ClassFull} The validated, frozen class document.
 */
export function mediumClassDocument(classId: string): ClassFull {
  const record = mediumClassesById[classId];
  if (record == null) {
    throw new Error(`heatmapsPipelineFixtures: the medium profile has no ${classId}.`);
  }
  const classFull = ClassFullSchema.parse(record);
  const hasSelectedInstance = classFull.assignments.some(
    (assignment) => assignment.assignmentDefinitionKey === MEDIUM_SELECTED_DEFINITION_KEY
  );
  if (!hasSelectedInstance) {
    throw new Error(
      `heatmapsPipelineFixtures: ${classId} carries no ${MEDIUM_SELECTED_DEFINITION_KEY} instance.`
    );
  }
  return deepFreeze(classFull);
}

/** The first selected `medium` class document. */
export const MEDIUM_FIRST_CLASS = mediumClassDocument(MEDIUM_FIRST_CLASS_ID);

/** The second selected `medium` class document. */
export const MEDIUM_SECOND_CLASS = mediumClassDocument(MEDIUM_SECOND_CLASS_ID);

/** The third selected `medium` class document. */
export const MEDIUM_THIRD_CLASS = mediumClassDocument(MEDIUM_THIRD_CLASS_ID);

/**
 * Derive the instance IDs a class contributes for the selected definition.
 *
 * @remarks
 * Expectation oracle over the corpus document: the healthy cases assert the
 * pipeline's shaping against this derivation rather than pinned corpus
 * literals, so regeneration changes the data without silencing the pin.
 *
 * @param {ClassFull} classFull - The canonical class document.
 * @returns {readonly string[]} The selected definition's instance IDs, in class order.
 */
export function mediumSelectedInstanceIds(classFull: ClassFull): readonly string[] {
  return classFull.assignments
    .filter((assignment) => assignment.assignmentDefinitionKey === MEDIUM_SELECTED_DEFINITION_KEY)
    .map((assignment) => assignment.assignmentId);
}

// ---------------------------------------------------------------------------
// Minimal hand-built builders (single-class boundary cases)
// ---------------------------------------------------------------------------

/**
 * Build a minimal `ClassFull` fixture with one assignment.
 *
 * @remarks
 * Boundary fixture for the single-class guard, throw and dedupe cases: the
 * boundary under test is a null input or a throwing analyser or adapter,
 * which the corpus cannot express, and the class internals
 * are unobserved there.
 *
 * @returns {ClassFull} A class-full fixture.
 */
export function makeClassFull(): ClassFull {
  return {
    classId: 'c1',
    className: 'Class 1',
    cohortKey: null,
    courseLength: 1,
    yearGroupKey: 'yg',
    classOwner: null,
    teachers: [],
    students: [{ id: 's1', name: 'S1', email: 's1@test.com' }],
    assignments: [
      {
        assignmentId: 'a1',
        assignmentDefinitionKey: 'def1',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    active: true,
  } as unknown as ClassFull;
}

/**
 * Build a minimal `ClassFull` fixture with a caller-supplied class ID.
 *
 * @remarks
 * Boundary fixture for the dedupe cases, which need distinct class IDs per
 * call; a hand-built one-assignment class keeps the call sequence compact.
 *
 * @param {string} classId - The class ID to stamp on the fixture.
 * @returns {ClassFull} A class-full fixture.
 */
export function makeClassFullWithId(classId: string): ClassFull {
  return {
    ...makeClassFull(),
    classId,
  } as unknown as ClassFull;
}

/**
 * Build a minimal `AssignmentDefinitionPartialsResponse` registry.
 *
 * @remarks
 * Boundary fixture for the single-class guard and throw cases: the registry
 * rides through mocked boundaries there, so the corpus registry adds nothing.
 *
 * @returns {AssignmentDefinitionPartialsResponse} A partials registry fixture.
 */
export function makePartials(): AssignmentDefinitionPartialsResponse {
  const partial: AssignmentDefinitionPartial = {
    definitionKey: 'def1',
    primaryTitle: 'Title def1',
    primaryTopic: 'Topic One',
    primaryTopicKey: 'topic-1',
    yearGroupKey: 'yg',
    yearGroupLabel: 'Year 7',
    alternateTitles: [],
    alternateTopics: [],
    documentType: 'doc',
    referenceDocumentId: null,
    templateDocumentId: null,
    assignmentWeighting: 1,
    tasks: [{ taskId: 'tA', taskWeighting: 1, taskTitle: 'Task A' }],
    createdAt: null,
    updatedAt: null,
  } as unknown as AssignmentDefinitionPartial;
  return [partial] as unknown as AssignmentDefinitionPartialsResponse;
}

/**
 * Build a minimal `AveragingResult` fixture.
 *
 * @remarks
 * Boundary fixture: the corpus commits no analysis outputs, so mocked
 * analyser returns stay hand-built and carry only the fields the suites read.
 *
 * @returns {AveragingResult} An averaging-result fixture.
 */
export function makeAveragingResult(): AveragingResult {
  return {
    classId: 'c1',
    className: 'Class 1',
    perStudent: [],
    perStudentTaskMetrics: [],
    perClass: {
      completeness: { state: 'computed', value: 4 } as never,
      accuracy: { state: 'computed', value: 3 } as never,
      spag: { state: 'computed', value: 2 } as never,
      overall: { state: 'computed', value: 3 } as never,
    },
    appliedCriterionWeightings: { completeness: 0.4, accuracy: 0.4, spag: 0.2 },
  } as unknown as AveragingResult;
}

/**
 * Build a minimal mocked merged-adapter return fixture.
 *
 * @remarks
 * Boundary fixture: like the averaging result, a mocked adapter return is not
 * corpus data; it carries only the fields the suites assert on. The name is
 * retained for its consumer specs; the value has the delivered per-class
 * `ClassHeatmapProjection` shape — class identity on `classId`/`className`,
 * source assignments without `classId`, rows without row identity — so the
 * multi-class merge stamps real identity instead of `undefined`.
 *
 * @returns {ClassHeatmapProjection} A per-class projection fixture.
 */
export function makeMergedResult(): ClassHeatmapProjection {
  return {
    classId: 'c1',
    className: 'Class 1',
    sourceAssignments: [
      { assignmentId: 'a1', definitionKey: 'def1', assignmentName: 'Title def1' },
    ],
    taskColumns: [
      {
        taskKey: 'def1::tA',
        taskId: 'tA',
        taskTitle: 'Task A',
        averageContribution: { effectiveWeight: 1, includedInAverage: true },
        includedInAttemptBaseline: true,
        assignmentId: 'a1',
        definitionKey: 'def1',
        assignmentName: 'Title def1',
      },
    ],
    rows: [],
  };
}

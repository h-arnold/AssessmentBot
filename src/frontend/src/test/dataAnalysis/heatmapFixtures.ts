import { QueryClient } from '@tanstack/react-query';
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import { buildTaskKey } from '@/services/dataAnalysis/taskKey';
import type { AssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import {
  createAssignmentPartial,
  createDefinitionPartial,
  createNotAttemptedMetricResult,
  createTaskPartial,
} from './fixtures';
import { createCanonicalMetadataFixture } from '@/test/abClass/abClassMetadataFixtures';

/**
 * Create an isolated QueryClient for frontend hook and page tests.
 *
 * @returns {QueryClient} A query client with retries disabled.
 */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

/**
 * Build a minimal ClassFull fixture for heatmap page and hook tests.
 *
 * @param {Partial<ClassFull>} [overrides] - Optional class-field overrides.
 * @returns {ClassFull} A class fixture with one student and two assignments.
 */
export function createHeatmapClassFull(overrides: Partial<ClassFull> = {}): ClassFull {
  return {
    classId: 'class-abc-123',
    className: 'Test Class 7A',
    cohortKey: null,
    courseLength: 1,
    yearGroupKey: 'yg-7',
    classOwner: null,
    teachers: [],
    students: [{ id: 's-1', name: 'Student One', email: 's1@test.com' }],
    assignments: [
      {
        ...createAssignmentPartial({
          assignmentId: 'a1',
          definitionKey: 'def1',
          submissions: [],
        }),
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        ...createAssignmentPartial({
          assignmentId: 'a2',
          definitionKey: 'def2',
          submissions: [],
        }),
        updatedAt: '2025-02-01T00:00:00.000Z',
      },
    ],
    active: true,
    metadata: createCanonicalMetadataFixture(),
    ...overrides,
  };
}

/**
 * Build one live definition partial for a heatmap task column.
 *
 * @param {Object} options - Partial identity and task fields.
 * @param {string} options.definitionKey - The assignment-definition key.
 * @param {string} options.primaryTitle - The assignment title.
 * @param {string} options.taskId - The task identifier.
 * @param {string | null} [options.taskTitle] - The task title.
 * @param {number | null} [options.assignmentWeighting] - The live assignment weighting.
 * @returns {AssignmentDefinitionPartial} A schema-shaped definition partial.
 */
export function createHeatmapDefinitionPartial(options: {
  definitionKey: string;
  primaryTitle: string;
  taskId: string;
  taskTitle?: string | null;
  assignmentWeighting?: number | null;
}): AssignmentDefinitionPartial {
  return {
    ...createDefinitionPartial({
      definitionKey: options.definitionKey,
      assignmentWeighting: options.assignmentWeighting,
      tasks: [createTaskPartial(options.taskId, 1, options.taskTitle ?? null)],
    }),
    primaryTitle: options.primaryTitle,
  } as AssignmentDefinitionPartial;
}

/** The class identity the merged-result fixture family represents. */
const FIXTURE_CLASS_ID = 'class-abc-123';

/**
 * Build a minimal merged heatmap result for page-data and surface tests.
 *
 * @remarks
 * Models the multi-class merged shape with a single selected class:
 * `classIds` holds that one class, `selectedClassCount` is 1, and every
 * source assignment carries the class identity.
 *
 * @param {Partial<MergedHeatmapResult>} [overrides] - Optional result-field overrides.
 * @returns {MergedHeatmapResult} A schema-shaped merged heatmap fixture.
 */
export function createHeatmapMergedResult(
  overrides: Partial<MergedHeatmapResult> = {}
): MergedHeatmapResult {
  return {
    classIds: [FIXTURE_CLASS_ID],
    sourceAssignments: [
      {
        classId: FIXTURE_CLASS_ID,
        assignmentId: 'a1',
        definitionKey: 'def1',
        assignmentName: 'Title def1',
      },
    ],
    taskColumns: [
      {
        taskKey: buildTaskKey('def1', 'tA'),
        taskId: 'tA',
        taskTitle: 'Task A',
        averageContribution: { effectiveWeight: 1, includedInAverage: true },
        includedInAttemptBaseline: true,
        assignmentId: 'a1',
        definitionKey: 'def1',
        assignmentName: 'Title def1',
      },
    ],
    selectedClassCount: 1,
    rows: [],
    ...overrides,
  };
}

/**
 * Build one merged-result row for the fixture class.
 *
 * @remarks
 * Composes with {@link createHeatmapMergedResult}: the row defaults to the
 * fixture class's identity and a single not-attempted cell; callers override
 * per scenario.
 *
 * @param {Partial<MergedHeatmapResult['rows'][number]>} [overrides] - Optional row-field overrides.
 * @returns {MergedHeatmapResult['rows'][number]} A merged-result row fixture.
 */
export function createHeatmapMergedRow(
  overrides: Partial<MergedHeatmapResult['rows'][number]> = {}
): MergedHeatmapResult['rows'][number] {
  return {
    rowKey: `${FIXTURE_CLASS_ID}::s-1`,
    classId: FIXTURE_CLASS_ID,
    className: 'Test Class 7A',
    studentId: 's-1',
    studentName: 'Student One',
    cells: [
      {
        completeness: createNotAttemptedMetricResult(),
        accuracy: createNotAttemptedMetricResult(),
        spag: createNotAttemptedMetricResult(),
      },
    ],
    ...overrides,
  };
}

/** The student identity the shared per-class projection fixture carries. */
export const PROJECTION_STUDENT_ID = 's-1';

/** The definition key the shared per-class projection fixture selects. */
const PROJECTION_DEFINITION_KEY = 'def1';

/** The assignment instance ID the shared per-class projection fixture carries. */
const PROJECTION_ASSIGNMENT_ID = 'a1';

/** The task identifier the shared per-class projection fixture carries. */
const PROJECTION_TASK_ID = 'tA';

/**
 * Build one class's mocked merged-adapter projection for hook tests.
 *
 * @remarks
 * The delivered merged adapter returns a `ClassHeatmapProjection` and the
 * corpus commits no analysis outputs, so the mocked adapter output stays
 * hand-built: one source assignment, one task column and one student row, all
 * keyed to the class so merged-result assertions can tell the classes'
 * results apart, including which class's contributions survive an exclusion.
 * The `null` class name is a deliberate boundary choice: the classes' display
 * names then resolve to `(unnamed class)`, so the merged row order is the
 * projections' selected-class order under the sort's stability.
 *
 * @param {string} classId - The analysed class's ID.
 * @returns {ClassHeatmapProjection} The mocked adapter output for that class.
 */
export function createClassProjectionFor(classId: string): ClassHeatmapProjection {
  return {
    classId,
    className: null,
    sourceAssignments: [
      {
        assignmentId: PROJECTION_ASSIGNMENT_ID,
        definitionKey: PROJECTION_DEFINITION_KEY,
        assignmentName: 'Title def1',
      },
    ],
    taskColumns: [
      {
        taskKey: buildTaskKey(PROJECTION_DEFINITION_KEY, PROJECTION_TASK_ID),
        taskId: PROJECTION_TASK_ID,
        taskTitle: 'Task A',
        averageContribution: { effectiveWeight: 1, includedInAverage: true },
        includedInAttemptBaseline: true,
        assignmentId: PROJECTION_ASSIGNMENT_ID,
        definitionKey: PROJECTION_DEFINITION_KEY,
        assignmentName: 'Title def1',
      },
    ],
    rows: [
      {
        studentId: PROJECTION_STUDENT_ID,
        studentName: 'Student One',
        cells: [
          {
            completeness: createNotAttemptedMetricResult(),
            accuracy: createNotAttemptedMetricResult(),
            spag: createNotAttemptedMetricResult(),
          },
        ],
      },
    ],
  };
}

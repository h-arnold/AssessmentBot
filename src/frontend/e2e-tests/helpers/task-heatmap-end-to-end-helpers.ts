/** Runtime scenario construction and shared navigation for the Task Heatmap suite. */

import { expect, type Page } from '@playwright/test';
import type { ResponseItem, RuntimeScenario } from '../shared/endToEndRuntimeMocks';
import { assignmentsTable } from './assignments-table-locators';
import { ABClassMetadataSchema } from '@/services/abClass/abClassMetadata.zod';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import {
  buildAssignmentDefinitionPartial,
  buildAssignmentFullDocument,
  buildDistinctSecondAssignmentDefinitionPartial,
  buildGoogleClassroomAssignment,
  HEATMAP_CLASS_ID,
  HEATMAP_CLASS_NAME,
  HEATMAP_SECOND_CLASS_ID,
  HEATMAP_SECOND_CLASS_NAME,
} from './task-heatmap-fixtures';
import {
  addSecondAssignment,
  applyDistinctDefinitionToSecondAssignment,
  buildClassFullDocument,
  buildSecondClassFullDocument,
} from './task-heatmap-class-fixtures';

export {
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_ASSIGNMENT_ID,
  HEATMAP_CLASS_ID,
  HEATMAP_CLASS_NAME,
  HEATMAP_DEFINITION_KEY,
  HEATMAP_SECOND_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_SECOND_CLASS_ID,
  HEATMAP_SECOND_CLASS_NAME,
  HEATMAP_UPDATED_CLASSROOM_TITLE,
} from './task-heatmap-fixtures';

/** Shell menu label for the Classes entry in the application sidebar. */
export const CLASSES_LABEL = 'Classes';

export interface CreateHeatmapScenarioOptions {
  /** When true, use a deferred (loading) `getABClass` queue. */
  deferredClass?: boolean;
  /** When true, build the empty-submissions fixture variant. */
  emptySubmissions?: boolean;
  /** When true, build the zero-tasks fixture variant. */
  zeroTasks?: boolean;
  /** When true, include a second assignment sharing the fixture definition. */
  multipleAssignments?: boolean;
  /**
   * When true, include a second assignment resolving its own definition
   * partial, so its dropdown option label differs from the first assignment's.
   */
  distinctSecondAssignmentTitle?: boolean;
  /** When true, selecting the fixture class returns a retryable query failure. */
  classFailure?: boolean;
  /** When true, set only the live assignment-definition weighting to zero. */
  zeroWeightAssignment?: boolean;
  /**
   * When true, serve the second fixture class: its warm-up partial joins the
   * Classes options and its document joins the `getABClass` queue after the
   * first class's. Both classes share the fixture assignment definition.
   */
  secondClass?: boolean;
  /**
   * When true (with `secondClass`), every `getABClass` read for the second
   * class fails, producing a partial-class notice while the first class
   * renders. Combine with `classFailure` to make every selected class fail.
   */
  secondClassFailure?: boolean;
}

/**
 * Release signal of the multi-class queue tail.
 *
 * No journey releases it: the tail exists to absorb StrictMode replays and
 * refetches so they can never overwrite a class's first queued response.
 */
const MULTI_CLASS_QUEUE_TAIL_SIGNAL = 'heatmap-multi-class-queue-tail';
/** Held tail entries served after the first alternating multi-class round. */
const MULTI_CLASS_QUEUE_TAIL_LENGTH = 8;
/** Repeated `getAssignment` entries for a single-class scenario. */
const SINGLE_CLASS_ASSIGNMENT_QUEUE_LENGTH = 2;
/** Repeated `getAssignment` entries for a multi-class scenario (one per expanded instance plus replays). */
const MULTI_CLASS_ASSIGNMENT_QUEUE_LENGTH = 8;

/**
 * Apply a canonical numeric metadata snapshot matching the fixture's newest assignment version.
 * @param {Record<string, unknown>} classDocument - Mutable class response fixture.
 */
function applyEqualVersionMetadataBoundary(classDocument: Record<string, unknown>): void {
  const parsedClass = ClassFullSchema.parse(classDocument);
  const sourceMetadata = ABClassMetadataSchema.parse(parsedClass.metadata);
  if (sourceMetadata === null) return;

  const assignments = parsedClass.assignments.filter(
    (assignment): assignment is typeof assignment & { assignmentId: string; updatedAt: string } =>
      Boolean(assignment.assignmentId && assignment.updatedAt)
  );
  if (assignments.length !== parsedClass.assignments.length) {
    throw new Error('Task Heatmap fixture assignments must include assignmentId and updatedAt.');
  }
  const [newestAssignment] = assignments.toSorted((left, right) => {
    return (
      right.updatedAt.localeCompare(left.updatedAt) ||
      right.assignmentId.localeCompare(left.assignmentId)
    );
  });

  if (!newestAssignment) throw new Error('Task Heatmap fixture must include an assignment.');

  const existingRecent = sourceMetadata.recentAssignments[0];
  classDocument.metadata = ABClassMetadataSchema.parse({
    classAverages: sourceMetadata.classAverages,
    recentAssignments: [
      {
        assignmentId: newestAssignment.assignmentId,
        assignmentDefinitionKey: newestAssignment.assignmentDefinitionKey,
        updatedAt: newestAssignment.updatedAt,
        averages: existingRecent?.averages ?? {
          completeness: sourceMetadata.classAverages.completeness,
          accuracy: sourceMetadata.classAverages.accuracy,
          spag: sourceMetadata.classAverages.spag,
          overall: sourceMetadata.classAverages.overall,
        },
      },
    ],
  });
}

/**
 * Create a StrictMode-safe class response queue for the requested state.
 * @param {Record<string, unknown>} classDocument - Class payload.
 * @param {Pick<CreateHeatmapScenarioOptions, 'classFailure' | 'deferredClass'>} options - Queue state.
 * @returns {ReadonlyArray<ResponseItem>} Response queue.
 */
function createClassEntries(
  classDocument: Record<string, unknown>,
  options: Pick<CreateHeatmapScenarioOptions, 'classFailure' | 'deferredClass'>
): ReadonlyArray<ResponseItem> {
  // React 19 StrictMode replays the class-loading effect. Every response
  // variant therefore has two identical entries so the queue remains faithful
  // to both the initial call and its development replay.
  if (options.classFailure) {
    return [
      { kind: 'failureEnvelope', code: 'INTERNAL_ERROR', message: 'Class load failed' },
      { kind: 'failureEnvelope', code: 'INTERNAL_ERROR', message: 'Class load failed' },
    ];
  }
  if (options.deferredClass) {
    return [
      { kind: 'deferredSuccess', data: classDocument },
      { kind: 'deferredSuccess', data: classDocument },
    ];
  }
  return [
    { kind: 'success', data: classDocument },
    { kind: 'success', data: classDocument },
  ];
}

/**
 * Create the two-class `getABClass` queue for a multi-class journey.
 *
 * @remarks
 * React Query mounts one observer per selected class in selection order, and
 * React 19 StrictMode replays them, so reads cycle first class, second class,
 * first class, second class. The queue therefore serves exactly one
 * alternating round of per-class outcomes and then entries that wait forever
 * on {@link MULTI_CLASS_QUEUE_TAIL_SIGNAL}: a replay, a post-analysis refetch
 * or a re-read after de-selecting a class can never overwrite a class's first
 * response with the other class's document. Entries past the held tail fail,
 * and a failed refetch keeps cached data.
 *
 * @param {Record<string, unknown>} firstClassDocument - Payload for the first selected class.
 * @param {Record<string, unknown>} secondClassDocument - Payload for the second selected class.
 * @param {Pick<CreateHeatmapScenarioOptions, 'classFailure' | 'secondClassFailure' | 'deferredClass'>} options - Per-class failure flags and the optional deferred hold.
 * @returns {ReadonlyArray<ResponseItem>} The per-class response queue.
 */
function createMultiClassEntries(
  firstClassDocument: Record<string, unknown>,
  secondClassDocument: Record<string, unknown>,
  options: Pick<
    CreateHeatmapScenarioOptions,
    'classFailure' | 'secondClassFailure' | 'deferredClass'
  >
): ReadonlyArray<ResponseItem> {
  /**
   * One failed class read.
   * @returns {ResponseItem} The failure entry.
   */
  function failureEntry(): ResponseItem {
    return { kind: 'failureEnvelope', code: 'INTERNAL_ERROR', message: 'Class load failed' };
  }
  /**
   * One class read for the supplied document.
   * @param {Record<string, unknown>} data - The class payload.
   * @returns {ResponseItem} The success or deferred success entry.
   */
  function successEntry(data: Record<string, unknown>): ResponseItem {
    return {
      kind: options.deferredClass ? 'deferredSuccess' : 'success',
      data,
    };
  }
  const heldTailEntry: ResponseItem = {
    kind: 'deferredSuccess',
    data: firstClassDocument,
    releaseSignal: MULTI_CLASS_QUEUE_TAIL_SIGNAL,
  };

  return [
    options.classFailure ? failureEntry() : successEntry(firstClassDocument),
    options.secondClassFailure ? failureEntry() : successEntry(secondClassDocument),
    ...Array.from({ length: MULTI_CLASS_QUEUE_TAIL_LENGTH }, () => heldTailEntry),
  ];
}

/**
 * Build the warm-up class partial rows for the served class documents.
 *
 * @param {Record<string, unknown>} classDocument - The first class payload.
 * @param {Record<string, unknown> | null} secondClassDocument - The second class payload, or null when only one class is served.
 * @returns {Array<Record<string, unknown>>} Class partial rows in selection order.
 */
function createClassPartials(
  classDocument: Record<string, unknown>,
  secondClassDocument: Record<string, unknown> | null
): Array<Record<string, unknown>> {
  const primaryClassPartial = {
    classId: HEATMAP_CLASS_ID,
    className: HEATMAP_CLASS_NAME,
    cohortKey: '00000000-0000-0000-0000-000000000001',
    courseLength: 1,
    yearGroupKey: '00000000-0000-0000-0000-000000000002',
    classOwner: {
      userId: '100000000002',
      email: 'teacher1@example.com',
      teacherName: 'Teacher A',
    },
    teachers: [],
    active: true,
    metadata: ClassFullSchema.parse(classDocument).metadata,
  };
  const classPartials: Array<Record<string, unknown>> = [primaryClassPartial];
  if (secondClassDocument !== null) {
    classPartials.push({
      ...primaryClassPartial,
      classId: HEATMAP_SECOND_CLASS_ID,
      className: HEATMAP_SECOND_CLASS_NAME,
      metadata: ClassFullSchema.parse(secondClassDocument).metadata,
    });
  }
  return classPartials;
}

/**
 * Choose the single- or multi-class `getABClass` queue for the scenario.
 *
 * @param {Record<string, unknown>} classDocument - The first class payload.
 * @param {Record<string, unknown> | null} secondClassDocument - The second class payload, or null.
 * @param {Pick<CreateHeatmapScenarioOptions, 'classFailure' | 'deferredClass' | 'secondClassFailure'>} options - Queue customisation.
 * @returns {ReadonlyArray<ResponseItem>} The class response queue.
 */
function createClassEntriesForScenario(
  classDocument: Record<string, unknown>,
  secondClassDocument: Record<string, unknown> | null,
  options: Pick<
    CreateHeatmapScenarioOptions,
    'classFailure' | 'deferredClass' | 'secondClassFailure'
  >
): ReadonlyArray<ResponseItem> {
  return secondClassDocument === null
    ? createClassEntries(classDocument, options)
    : createMultiClassEntries(classDocument, secondClassDocument, options);
}

/**
 * Build the repeated assignment-preview queue.
 *
 * @param {ResponseItem} assignmentEntry - The identical entry served per read.
 * @param {Record<string, unknown> | null} secondClassDocument - The second class payload, or null.
 * @returns {ReadonlyArray<ResponseItem>} The assignment response queue.
 */
function createAssignmentEntries(
  assignmentEntry: ResponseItem,
  secondClassDocument: Record<string, unknown> | null
): ReadonlyArray<ResponseItem> {
  const length =
    secondClassDocument === null
      ? SINGLE_CLASS_ASSIGNMENT_QUEUE_LENGTH
      : MULTI_CLASS_ASSIGNMENT_QUEUE_LENGTH;
  return Array.from({ length }, () => assignmentEntry);
}

/**
 * Apply the requested assignment variants to a class document.
 *
 * @param {Record<string, unknown>} classDocument - The class payload to mutate.
 * @param {CreateHeatmapScenarioOptions} options - Scenario customisation.
 * @returns {void}
 */
function applyAssignmentVariants(
  classDocument: Record<string, unknown>,
  options: CreateHeatmapScenarioOptions
): void {
  if (options.multipleAssignments || options.distinctSecondAssignmentTitle) {
    addSecondAssignment(classDocument);
  }
  if (options.distinctSecondAssignmentTitle) {
    applyDistinctDefinitionToSecondAssignment(classDocument);
  }
}

/**
 * Hold each served class's metadata version equal to its class document.
 *
 * @param {Record<string, unknown>} classDocument - The first class payload.
 * @param {Record<string, unknown> | null} secondClassDocument - The second class payload, or null.
 * @returns {void}
 */
function applyMetadataBoundaries(
  classDocument: Record<string, unknown>,
  secondClassDocument: Record<string, unknown> | null
): void {
  applyEqualVersionMetadataBoundary(classDocument);
  if (secondClassDocument !== null) {
    applyEqualVersionMetadataBoundary(secondClassDocument);
  }
}

/**
 * Build the class documents the scenario serves.
 *
 * @param {CreateHeatmapScenarioOptions} options - Scenario customisation.
 * @returns {object} The first class payload and the optional second one.
 */
function createServedClassDocuments(options: CreateHeatmapScenarioOptions): {
  classDocument: Record<string, unknown>;
  secondClassDocument: Record<string, unknown> | null;
} {
  const classDocument = buildClassFullDocument(options.emptySubmissions ?? false);
  const secondClassDocument = options.secondClass
    ? buildSecondClassFullDocument(options.emptySubmissions ?? false)
    : null;
  applyAssignmentVariants(classDocument, options);
  applyMetadataBoundaries(classDocument, secondClassDocument);
  return { classDocument, secondClassDocument };
}

/**
 * Build the definition partials the scenario serves.
 *
 * @param {CreateHeatmapScenarioOptions} options - Scenario customisation.
 * @returns {Array<Record<string, unknown>>} The definition partials.
 */
function createDefinitionPartials(
  options: CreateHeatmapScenarioOptions
): Array<Record<string, unknown>> {
  const partial = buildAssignmentDefinitionPartial(
    options.zeroTasks ?? false,
    options.zeroWeightAssignment ?? false
  );
  if (!options.distinctSecondAssignmentTitle) {
    return [partial];
  }
  return [partial, buildDistinctSecondAssignmentDefinitionPartial()];
}

/**
 * Build the scenario with StrictMode-safe warm-up and class queues.
 *
 * @param {CreateHeatmapScenarioOptions} options - Scenario customisation.
 * @returns {RuntimeScenario} Runtime mock scenario.
 */
export function createHeatmapScenario(options: CreateHeatmapScenarioOptions = {}): RuntimeScenario {
  const scenarioOptions = {
    deferredClass: false,
    emptySubmissions: false,
    zeroTasks: false,
    multipleAssignments: false,
    classFailure: false,
    zeroWeightAssignment: false,
    secondClass: false,
    secondClassFailure: false,
    ...options,
  };

  const { classDocument, secondClassDocument } = createServedClassDocuments(scenarioOptions);
  const assignmentEntry = { kind: 'success' as const, data: buildAssignmentFullDocument() };

  return {
    hasScriptAuthorisation: [{ kind: 'success', data: true }],
    getABClassPartials: [
      {
        kind: 'success',
        data: createClassPartials(classDocument, secondClassDocument),
      },
    ],
    getCohorts: [{ kind: 'success', data: [] }],
    getYearGroups: [
      { kind: 'success', data: [{ key: '00000000-0000-0000-0000-000000000002', name: '7' }] },
      { kind: 'success', data: [{ key: '00000000-0000-0000-0000-000000000002', name: '7' }] },
    ],
    getAssignmentTopics: [{ kind: 'success', data: [] }],
    getAssignmentDefinitionPartials: [
      { kind: 'success', data: createDefinitionPartials(scenarioOptions) },
    ],
    // React 19 StrictMode replays the assignment-loading effect, and a
    // multi-class journey expands the shared definition to one instance per
    // loaded class. Every entry is identical, so the repeated queue is order
    // independent.
    getAssignment: createAssignmentEntries(assignmentEntry, secondClassDocument),
    getABClass: createClassEntriesForScenario(classDocument, secondClassDocument, scenarioOptions),
  };
}

/**
 * Navigate from the root shell to the heatmap class overview (ready state).
 *
 * @param {Page} page - The Playwright page.
 * @returns {Promise<void>} Resolves once the Assignments table is visible.
 */
export async function openHeatmapClass(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('menuitem', { name: CLASSES_LABEL }).click();

  // The class appears under a year-group panel; click its "View" button.
  const classCard = page.getByRole('article').filter({ hasText: HEATMAP_CLASS_NAME });
  await expect(classCard).toBeVisible();
  await classCard.getByRole('button', { name: 'View' }).click();

  // Wait for the ready-state Assignments table, not the panel title: the
  // shell also has an "Assignments" menu item with the same text.
  await expect(assignmentsTable(page)).toBeVisible();
}

export interface CreateReRunHeatmapScenarioOptions {
  /** StrictMode-safe `startAssessmentRun` queue for the automatic re-run. */
  startAssessmentRun: ReadonlyArray<ResponseItem>;
}

/**
 * Build the heatmap scenario for the explicit re-run journey.
 *
 * The Classroom listing keeps the fixture assignment id while carrying a
 * retitled title and a renamed topic, so the journey proves the run reuses the
 * definition key persisted on the class snapshot rather than re-matching the
 * current Classroom metadata.
 *
 * @param {CreateReRunHeatmapScenarioOptions} options - Scenario customisation.
 * @returns {RuntimeScenario} Runtime mock scenario.
 */
export function createReRunHeatmapScenario(
  options: CreateReRunHeatmapScenarioOptions
): RuntimeScenario {
  const classroomAssignment = buildGoogleClassroomAssignment();
  return {
    ...createHeatmapScenario(),
    // React 19 StrictMode replays the modal's assignment-fetch effect, so the
    // listing carries two identical entries like every other per-open queue.
    getGoogleClassroomAssignments: [
      { kind: 'success', data: [classroomAssignment] },
      { kind: 'success', data: [classroomAssignment] },
    ],
    startAssessmentRun: options.startAssessmentRun,
  };
}

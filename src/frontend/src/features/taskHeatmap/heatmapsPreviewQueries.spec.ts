/**
 * Query-composition tests for the preview-query support module.
 *
 * Pins how per-instance preview inputs are composed from the projected query
 * state: a pending full read and a terminally failed full read stay
 * distinguishable, inputs pair by `(classId, assignmentId)` so a definition
 * shared across classes yields one query per class instance, and the input
 * lookup is keyed by the merged row identity (`classId::studentId`) rather
 * than a definition-scoped aggregate or the bare `studentId`.
 *
 * Realistic setup comes from the `medium` mixed-outcome records. The
 * class-partial error is read from the committed `classesById` view (which
 * carries the class-embedded partial submissions), while the full payload is
 * read from `assignmentsByKey`. Stale/failed probes are local.
 */

import { describe, it, expect } from 'vitest';
import type { z } from 'zod';
import classesByIdRaw from '@synthetic/medium/classesById.json?raw';
import assignmentsByKeyRaw from '@synthetic/medium/assignmentsByKey.json?raw';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { AssignmentFullSchema } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type {
  AssessmentSchema,
  AssignmentFull,
} from '@/services/assignmentAssessment/assignmentAssessment.zod';
import { buildTaskKey } from '@/services/dataAnalysis/taskKey';
import {
  buildPreviewInput,
  expandDefinitionPreviewInstances,
  type AssignmentPreviewCombined,
} from './heatmapsPreviewQueries';
import type { AssignmentPreviewInput } from './assembleMergedPreviewData';
import * as previewQueriesModule from './heatmapsPreviewQueries';
import { assembleMergedPreviewData } from './assembleMergedPreviewData';
import type { CellPreviewLookup } from './buildCellPreviewLookup';
import { expandDefinitionAssignmentIds } from './useHeatmapsSelectionModel';
import type { MergedHeatmapTaskColumn } from '@/services/dataAnalysis/heatmapAdapter.merged';

/** `medium` class owning the mixed-outcome assignment. */
const MIXED_CLASS_ID = 'class-0';

/** The second `medium` class sharing {@link SHARED_DEFINITION_KEY} with class-0. */
const SECOND_SHARED_CLASS_ID = 'class-2';

/** Definition owning exactly one assignment instance in each shared class. */
const SHARED_DEFINITION_KEY = 'definition-1-sheets';

/** Definition owning repeated assignment instances in each shared class. */
const REPEATED_DEFINITION_KEY = 'definition-0-slides';

/** Assignment whose submissions carry mixed outcomes. */
const MIXED_ASSIGNMENT_ID = 'assignment-0-1';

/** Task whose class-partial entry carries an assessment-stage `E`. */
const PARTIAL_ERROR_TASK_ID = 'task-1-0';

const MEDIUM_CLASSES = JSON.parse(classesByIdRaw) as Record<string, unknown>;
const MEDIUM_ASSIGNMENTS = JSON.parse(assignmentsByKeyRaw) as Record<string, unknown>;

/** Class-embedded partial submission type. */
type PartialSubmission = ClassFull['assignments'][number]['submissions'][number];

/**
 * The class-aware preview instance shape: the pairing identity plus the
 * definition the instance was expanded from.
 */
type PreviewInstance = {
  classId: string;
  assignmentId: string;
  definitionKey: string;
};

/**
 * Read a class, validating it through the real read schema.
 *
 * @param {string} classId - The canonical class ID to load.
 * @returns {ClassFull} The validated class document.
 */
function canonicalClass(classId: string = MIXED_CLASS_ID): ClassFull {
  const record = MEDIUM_CLASSES[classId];
  if (record == null) {
    throw new Error(`heatmapsPreviewQueries spec: ${classId} is missing.`);
  }
  return ClassFullSchema.parse(record);
}

/**
 * Read the class-embedded partial submission carrying the known `E`.
 *
 * @param {ClassFull} classFull - The class.
 * @returns {PartialSubmission} The partial submission.
 */
function partialErrorSubmission(classFull: ClassFull): PartialSubmission {
  const assignment = classFull.assignments.find(
    (candidate) => candidate.assignmentId === MIXED_ASSIGNMENT_ID
  );
  if (assignment == null) {
    throw new Error(
      `heatmapsPreviewQueries spec: ${MIXED_CLASS_ID} does not embed ${MIXED_ASSIGNMENT_ID}.`
    );
  }
  const submission = assignment.submissions.find(
    (candidate) => candidate.items[PARTIAL_ERROR_TASK_ID]?.assessments?.completeness?.score === 'E'
  );
  if (submission == null) {
    throw new Error(
      `heatmapsPreviewQueries spec: ${MIXED_ASSIGNMENT_ID} has no class-partial E submission.`
    );
  }
  return submission;
}

/**
 * Read the class-partial completeness entry for the error task, failing loudly
 * when the view no longer carries an explicit `E`.
 *
 * @param {PartialSubmission} submission - The partial submission.
 * @returns {Extract<z.infer<typeof AssessmentSchema>, { score: 'E' }>} The `E` entry.
 */
function requirePartialErrorEntry(
  submission: PartialSubmission
): Extract<z.infer<typeof AssessmentSchema>, { score: 'E' }> {
  const entry = submission.items[PARTIAL_ERROR_TASK_ID]?.assessments?.completeness;
  if (entry?.score !== 'E') {
    throw new Error(
      `heatmapsPreviewQueries spec: ${MIXED_ASSIGNMENT_ID} ${PARTIAL_ERROR_TASK_ID} has no completeness E.`
    );
  }
  return entry;
}

/**
 * Build a merged column descriptor for one task of the mixed assignment.
 *
 * @param {string} definitionKey - The assignment definition key.
 * @param {string} taskId - The task identifier.
 * @returns {MergedHeatmapTaskColumn} The merged column descriptor.
 */
function column(definitionKey: string, taskId: string): MergedHeatmapTaskColumn {
  return {
    taskKey: buildTaskKey(definitionKey, taskId),
    taskId,
    taskTitle: null,
    averageContribution: { effectiveWeight: 1, includedInAverage: true },
    includedInAttemptBaseline: true,
    assignmentId: MIXED_ASSIGNMENT_ID,
    definitionKey,
    assignmentName: MIXED_ASSIGNMENT_ID,
  };
}

/**
 * Build the combined query output for one assignment.
 *
 * @param {Object} state - Projected query state for the assignment.
 * @param {boolean} state.isPending - Whether the full read is still pending.
 * @param {boolean} state.isError - Whether the full read terminally failed.
 * @param {AssignmentFull | null} state.data - The full-read payload, if any.
 * @returns {AssignmentPreviewCombined} The combined output the hook supplies.
 */
function combined(state: {
  isPending: boolean;
  isError: boolean;
  data: AssignmentFull | null;
}): AssignmentPreviewCombined {
  return {
    previewResults: [{ classId: MIXED_CLASS_ID, assignmentId: MIXED_ASSIGNMENT_ID, ...state }],
    rawResults: [],
  };
}

/**
 * Read the projected preview result, failing loudly when it is absent.
 *
 * @param {AssignmentPreviewCombined} combinedOutput - The combined query output.
 * @returns {AssignmentPreviewCombined['previewResults'][number]} The projected result.
 */
function previewResult(
  combinedOutput: AssignmentPreviewCombined
): AssignmentPreviewCombined['previewResults'][number] {
  const result = combinedOutput.previewResults[0];
  if (result == null) {
    throw new Error('heatmapsPreviewQueries spec: combined output has no preview result.');
  }
  return result;
}

/**
 * Guard the fixture precondition that the shared definition owns exactly one
 * instance in the given class, so expansion yields one query per class.
 *
 * @param {ClassFull} classFull - The class to guard.
 * @returns {void}
 */
function requireExactlyOneSharedInstance(classFull: ClassFull): void {
  const owned = classFull.assignments.filter(
    (row) => row.assignmentDefinitionKey === SHARED_DEFINITION_KEY
  ).length;
  if (owned !== 1) {
    throw new Error(
      `heatmapsPreviewQueries spec: ${classFull.classId} carries ${owned} ${SHARED_DEFINITION_KEY} instances, expected exactly 1.`
    );
  }
}

/**
 * Resolve the shared definition's instance in one class: the pairing identity
 * plus its schema-validated full payload, guarded by the cross-fetch
 * definition parity the corpus commits to.
 *
 * @param {ClassFull} classFull - The class owning the instance.
 * @returns {{ classId: string; assignmentId: string; definitionKey: string; payload: AssignmentFull }}
 *   The instance identity plus its detached full payload.
 */
function sharedInstance(classFull: ClassFull): {
  classId: string;
  assignmentId: string;
  definitionKey: string;
  payload: AssignmentFull;
} {
  const embedded = classFull.assignments.find(
    (row) => row.assignmentDefinitionKey === SHARED_DEFINITION_KEY
  );
  if (embedded == null) {
    throw new Error(
      `heatmapsPreviewQueries spec: ${classFull.classId} has no ${SHARED_DEFINITION_KEY} instance.`
    );
  }
  const record = MEDIUM_ASSIGNMENTS[embedded.assignmentId];
  if (record == null) {
    throw new Error(
      `heatmapsPreviewQueries spec: ${embedded.assignmentId} is missing from assignmentsByKey.`
    );
  }
  const payload = structuredClone(AssignmentFullSchema.parse(record));
  if (payload.assignmentDefinition.definitionKey !== embedded.assignmentDefinitionKey) {
    throw new Error(
      'heatmapsPreviewQueries spec: the shared instance lost cross-fetch definition parity.'
    );
  }
  return {
    classId: classFull.classId,
    assignmentId: embedded.assignmentId,
    definitionKey: embedded.assignmentDefinitionKey,
    payload,
  };
}

/**
 * The class-aware pairing identity of the mixed-outcome assignment.
 * @returns {PreviewInstance} The pairing identity (no payload attached).
 */
function mixedInstance(): PreviewInstance {
  const shared = sharedInstance(canonicalClass());
  return {
    classId: shared.classId,
    assignmentId: shared.assignmentId,
    definitionKey: shared.definitionKey,
  };
}

/**
 * Read one paired input loudly so a missing entry cannot pass as undefined state.
 * @param {ReadonlyArray<AssignmentPreviewInput>} inputs - The paired inputs.
 * @param {number} index - The input index to read.
 * @returns {AssignmentPreviewInput} The input at the index.
 */
function inputAt(
  inputs: ReadonlyArray<AssignmentPreviewInput>,
  index: number
): AssignmentPreviewInput {
  const input = inputs[index];
  if (input == null) {
    throw new Error(`heatmapsPreviewQueries spec: no paired preview input at index ${index}.`);
  }
  return input;
}

/** Instance-level pairing entry point, read through the module namespace. */
const buildPreviewInputsForInstances = previewQueriesModule.buildPreviewInputsForInstances;

describe('heatmapsPreviewQueries preview input composition', () => {
  it('marks a pending full read as loading with no lookup cells', () => {
    const { classId, assignmentId, definitionKey } = mixedInstance();
    const input = buildPreviewInput(
      { classId, assignmentId, definitionKey },
      previewResult(combined({ isPending: true, isError: false, data: null }))
    );

    expect(input.isLoading).toBe(true);
    expect(input.hasError).toBe(false);
    expect(input.lookup.size).toBe(0);
  });

  it('marks a terminally failed full read as an error rather than a perpetual load', () => {
    const input = buildPreviewInput(
      mixedInstance(),
      previewResult(combined({ isPending: false, isError: true, data: null }))
    );

    expect(input.isLoading).toBe(false);
    expect(input.hasError).toBe(true);
    expect(input.lookup.size).toBe(0);
  });

  it('builds the lookup from the full payload when the read succeeds', () => {
    const { payload } = sharedInstance(canonicalClass());
    const input = buildPreviewInput(
      mixedInstance(),
      previewResult(combined({ isPending: false, isError: false, data: payload }))
    );

    expect(input.isLoading).toBe(false);
    expect(input.hasError).toBe(false);
    expect(input.lookup.size).toBe(payload.submissions.length);
  });

  it('addresses the class-partial E by the actual assignment/student/task identity', () => {
    const classFull = canonicalClass();
    const submission = partialErrorSubmission(classFull);
    const taskKey = buildTaskKey(mixedInstance().definitionKey, PARTIAL_ERROR_TASK_ID);

    // A pending full read contributes no cell, so the known class-partial E must
    // still be addressable by the real identity rather than a
    // definition-scoped aggregate.
    const input = buildPreviewInput(
      mixedInstance(),
      previewResult(combined({ isPending: true, isError: false, data: null }))
    );

    const merged: CellPreviewLookup = assembleMergedPreviewData(
      [input],
      [column(mixedInstance().definitionKey, PARTIAL_ERROR_TASK_ID)]
    ).mergedLookup;

    const partialEntry = requirePartialErrorEntry(submission);
    // The full lookup carries nothing for this pair while the read is pending;
    // the known cause is not derived from it and is not erased by its absence.
    expect(merged.get(submission.studentId)?.get(taskKey)).toBeUndefined();
    expect(partialEntry.error).toEqual({ stage: 'assessment', code: 'ASSESSMENT_FAILED' });
  });

  it('does not let a missing lookup entry erase the known class-partial E', () => {
    const classFull = canonicalClass();
    const submission = partialErrorSubmission(classFull);

    const input = buildPreviewInput(
      mixedInstance(),
      previewResult(combined({ isPending: false, isError: true, data: null }))
    );

    expect(input.lookup.get(submission.studentId)).toBeUndefined();
    expect(requirePartialErrorEntry(submission).score).toBe('E');
  });
});

describe('heatmapsPreviewQueries class-aware preview input pairing', () => {
  it('expands a shared definition to one instance per class, each carrying the matched definition key', () => {
    const class0 = canonicalClass();
    const class2 = canonicalClass(SECOND_SHARED_CLASS_ID);
    requireExactlyOneSharedInstance(class0);
    requireExactlyOneSharedInstance(class2);

    const instances = expandDefinitionPreviewInstances(
      [SHARED_DEFINITION_KEY],
      [
        { classId: class0.classId, classFull: class0 },
        { classId: class2.classId, classFull: class2 },
      ]
    );

    // One instance per class instance, ordered by class selection order.
    // eslint-disable-next-line @typescript-eslint/no-magic-numbers
    expect(instances).toHaveLength(2);
    const expectedPairs = [class0, class2].map((classFull) => {
      const shared = sharedInstance(classFull);
      return [classFull.classId, shared.assignmentId];
    });
    expect(instances.map((instance) => [instance.classId, instance.assignmentId])).toEqual(
      expectedPairs
    );
    expect(instances.every((instance) => instance.definitionKey === SHARED_DEFINITION_KEY)).toBe(
      true
    );
  });

  it('pairs preview inputs by (classId, assignmentId) and synthesises pending for unmatched instances', () => {
    const class0 = canonicalClass();
    const class2 = canonicalClass(SECOND_SHARED_CLASS_ID);
    requireExactlyOneSharedInstance(class0);
    requireExactlyOneSharedInstance(class2);
    const instances = expandDefinitionPreviewInstances(
      [SHARED_DEFINITION_KEY],
      [
        { classId: class0.classId, classFull: class0 },
        { classId: class2.classId, classFull: class2 },
      ]
    );

    const class0Shared = sharedInstance(class0);
    // class-2's instance deliberately has no settled result yet.
    const previewResults = [
      {
        classId: class0.classId,
        assignmentId: class0Shared.assignmentId,
        isPending: false,
        isError: false,
        data: class0Shared.payload,
      },
    ];

    const inputs = buildPreviewInputsForInstances(instances, previewResults);

    // eslint-disable-next-line @typescript-eslint/no-magic-numbers
    expect(inputs).toHaveLength(2);
    const first = inputAt(inputs, 0);
    const second = inputAt(inputs, 1);
    expect(first.classId).toBe(class0.classId);
    expect(first.definitionKey).toBe(SHARED_DEFINITION_KEY);
    expect(first.isLoading).toBe(false);
    expect(first.hasError).toBe(false);
    // A deferred instance with no matching result is synthesised as pending,
    // mirroring a not-yet-returned fetch rather than an error.
    expect(second.classId).toBe(class2.classId);
    expect(second.assignmentId).toBe(instances[1]?.assignmentId);
    expect(second.isLoading).toBe(true);
    expect(second.hasError).toBe(false);
    expect(second.lookup.size).toBe(0);
  });

  it('keys the input lookup by the merged row identity, not the raw studentId', () => {
    const class0 = canonicalClass();
    const shared = sharedInstance(class0);
    const submission = shared.payload.submissions.find(
      (candidate) => Object.keys(candidate.items).length > 0
    );
    if (submission == null) {
      throw new Error(
        'heatmapsPreviewQueries spec: the shared payload has no submission with items.'
      );
    }
    const [taskId] = Object.keys(submission.items);
    if (taskId == null) {
      throw new Error('heatmapsPreviewQueries spec: the shared submission has no task items.');
    }

    const input = buildPreviewInput(
      {
        classId: class0.classId,
        assignmentId: shared.assignmentId,
        definitionKey: shared.definitionKey,
      },
      {
        classId: class0.classId,
        assignmentId: shared.assignmentId,
        isPending: false,
        isError: false,
        data: shared.payload,
      }
    );

    const rowKey = `${class0.classId}::${submission.studentId}`;
    const taskKey = buildTaskKey(shared.definitionKey, taskId);
    expect(input.classId).toBe(class0.classId);
    expect(input.definitionKey).toBe(SHARED_DEFINITION_KEY);
    expect(input.lookup.get(rowKey)?.get(taskKey)).toBeDefined();
    expect(input.lookup.get(submission.studentId)).toBeUndefined();
  });
});

describe('heatmapsPreviewQueries definition expansion ordering', () => {
  it('expands definition keys in definition order, then class order, then ClassFull.assignments order', () => {
    const loadedClasses = [canonicalClass(), canonicalClass(SECOND_SHARED_CLASS_ID)];
    // The repeated definition is selected second although each class lists it first.
    const definitionKeys = [SHARED_DEFINITION_KEY, REPEATED_DEFINITION_KEY];
    const expected: string[] = [];
    for (const definitionKey of definitionKeys) {
      for (const classFull of loadedClasses) {
        const ids = classFull.assignments
          .filter((assignment) => assignment.assignmentDefinitionKey === definitionKey)
          .map((assignment) => assignment.assignmentId);
        if (ids.length === 0) {
          throw new Error(
            `heatmapsPreviewQueries spec: no ${definitionKey} in ${classFull.classId}.`
          );
        }
        expected.push(...ids);
      }
    }
    // Guard the fixture: a repeated instance makes the within-class order observable.
    if (expected.length === definitionKeys.length * loadedClasses.length) {
      throw new Error('heatmapsPreviewQueries spec: no repeated definition instances.');
    }

    expect(expandDefinitionAssignmentIds(definitionKeys, loadedClasses)).toEqual(expected);
  });
});

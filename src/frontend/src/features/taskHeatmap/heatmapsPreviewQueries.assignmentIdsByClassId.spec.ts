/**
 * Class-grouping tests for the preview-query support module.
 *
 * Pins `buildAssignmentIdsByClassId`: assignment IDs group by class, per
 * class in expansion order (so grouping never reorders the expansion walk),
 * a class with no instance for any selected definition is omitted, and an
 * empty selection or empty document list yields an empty map.
 *
 * Realistic setup comes from the committed `medium` `classesById` view,
 * validated through the real read schema.
 */

import { describe, it, expect } from 'vitest';
import classesByIdRaw from '@synthetic/medium/classesById.json?raw';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { buildAssignmentIdsByClassId } from './heatmapsPreviewQueries';

/** `medium` class owning the mixed-outcome assignment. */
const MIXED_CLASS_ID = 'class-0';

/** The second `medium` class sharing {@link SHARED_DEFINITION_KEY} with class-0. */
const SECOND_SHARED_CLASS_ID = 'class-2';

/** Definition owning exactly one assignment instance in each shared class. */
const SHARED_DEFINITION_KEY = 'definition-1-sheets';

/** Definition owning repeated assignment instances in each shared class. */
const REPEATED_DEFINITION_KEY = 'definition-0-slides';

const MEDIUM_CLASSES = JSON.parse(classesByIdRaw) as Record<string, unknown>;

/**
 * Read a class, validating it through the real read schema.
 *
 * @param {string} classId - The canonical class ID to load.
 * @returns {ClassFull} The validated class document.
 */
function canonicalClass(classId: string = MIXED_CLASS_ID): ClassFull {
  const record = MEDIUM_CLASSES[classId];
  if (record == null) {
    throw new Error(`heatmapsPreviewQueries.assignmentIdsByClassId spec: ${classId} is missing.`);
  }
  return ClassFullSchema.parse(record);
}

/**
 * Guard the fixture precondition that the shared definition owns exactly one
 * instance in the given class.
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
      `heatmapsPreviewQueries.assignmentIdsByClassId spec: ${classFull.classId} carries ${owned} ${SHARED_DEFINITION_KEY} instances, expected exactly 1.`
    );
  }
}

describe('heatmapsPreviewQueries assignment IDs grouped by class', () => {
  it('groups assignment IDs by class, per class in expansion order', () => {
    const class0 = canonicalClass();
    const class2 = canonicalClass(SECOND_SHARED_CLASS_ID);
    const classDocuments = [
      { classId: class0.classId, classFull: class0 },
      { classId: class2.classId, classFull: class2 },
    ];
    const definitionKeys = [SHARED_DEFINITION_KEY, REPEATED_DEFINITION_KEY];

    const grouped = buildAssignmentIdsByClassId(definitionKeys, classDocuments);

    // Independent oracle over the class documents: within a class, the
    // selected definitions in selection order, then ClassFull.assignments
    // order — the order expansion walks, so grouping never reorders.
    const expected = new Map<string, string[]>();
    for (const { classId } of classDocuments) {
      expected.set(classId, []);
    }
    for (const definitionKey of definitionKeys) {
      for (const { classId, classFull } of classDocuments) {
        const classAssignmentIds = expected.get(classId);
        if (classAssignmentIds == null) {
          throw new Error(
            `heatmapsPreviewQueries.assignmentIdsByClassId spec: ${classId} is missing from the expected map.`
          );
        }
        classAssignmentIds.push(
          ...classFull.assignments
            .filter((assignment) => assignment.assignmentDefinitionKey === definitionKey)
            .map((assignment) => assignment.assignmentId)
        );
      }
    }

    expect([...grouped].map(([classId]) => classId)).toEqual(
      classDocuments.map(({ classId }) => classId)
    );
    expect([...grouped]).toEqual([...expected]);
  });

  it('omits a class with no instance for any selected definition', () => {
    const class0 = canonicalClass();
    const class2 = canonicalClass(SECOND_SHARED_CLASS_ID);
    requireExactlyOneSharedInstance(class0);
    requireExactlyOneSharedInstance(class2);
    // Boundary fixture (the corpus carries every resolvable definition in
    // every class): a detached clone of class-2 with the shared definition's
    // instances removed, so the omission branch is observable.
    const class2WithoutShared: ClassFull = {
      ...class2,
      assignments: class2.assignments.filter(
        (assignment) => assignment.assignmentDefinitionKey !== SHARED_DEFINITION_KEY
      ),
    };
    if (
      class2WithoutShared.assignments.some(
        (assignment) => assignment.assignmentDefinitionKey === SHARED_DEFINITION_KEY
      )
    ) {
      throw new Error(
        'heatmapsPreviewQueries.assignmentIdsByClassId spec: the boundary clone still carries a shared definition instance.'
      );
    }

    const grouped = buildAssignmentIdsByClassId(
      [SHARED_DEFINITION_KEY],
      [
        { classId: class0.classId, classFull: class0 },
        { classId: class2WithoutShared.classId, classFull: class2WithoutShared },
      ]
    );

    expect([...grouped].map(([classId]) => classId)).toEqual([class0.classId]);
    expect([...grouped]).toEqual([
      [
        class0.classId,
        class0.assignments
          .filter((assignment) => assignment.assignmentDefinitionKey === SHARED_DEFINITION_KEY)
          .map((assignment) => assignment.assignmentId),
      ],
    ]);
  });

  it('returns an empty map when no definitions are selected or no documents are loaded', () => {
    const class0 = canonicalClass();

    expect(
      buildAssignmentIdsByClassId([], [{ classId: class0.classId, classFull: class0 }])
    ).toEqual(new Map());
    expect(buildAssignmentIdsByClassId([SHARED_DEFINITION_KEY], [])).toEqual(new Map());
  });
});

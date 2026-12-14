/**
 * Tests for the merged cell-preview lookup / status assembly
 * (`assembleMergedPreviewData`): first-wins composite-key merge, per-column
 * preview status, and class-aware row identity (`classId::studentId` keys).
 *
 * GREEN: the class-aware cases pin the delivered row-keyed contract — the merged
 * lookup keys rows by `classId::studentId` and the status cases pin the aggregated
 * error > loading > ready precedence. Corpus cases use `medium` / `definition-1-sheets`.
 */

import { describe, expect, it } from 'vitest';
import * as assembleModule from './assembleMergedPreviewData';
import type {
  AssignmentPreviewInput,
  MergedPreviewAssemblyResult,
} from './assembleMergedPreviewData';
import type { CellPreviewData, CellPreviewLookup } from './buildCellPreviewLookup';
import type { MergedHeatmapTaskColumn } from '@/services/dataAnalysis/heatmapAdapter.merged';
import { buildPreviewInput, expandDefinitionPreviewInstances } from './heatmapsPreviewQueries';
import * as previewQueriesModule from './heatmapsPreviewQueries';
import { AssignmentFullSchema } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { buildTaskKey } from '@/services/dataAnalysis/taskKey';
import {
  MEDIUM_FIRST_CLASS_ID,
  MEDIUM_THIRD_CLASS_ID,
  mediumClassDocument,
} from '@/test/taskHeatmap/heatmapsPipelineFixtures';
import assignmentsByKeyRaw from '@synthetic/medium/assignmentsByKey.json?raw';

const assembleMergedPreviewData = assembleModule.assembleMergedPreviewData;

/** Instance-level pairing entry point, read through the module namespace. */
const buildPreviewInputsForInstances = previewQueriesModule.buildPreviewInputsForInstances;

/** Definition owning exactly one assignment instance in each shared class. */
const SHARED_CLASS_DEFINITION_KEY = 'definition-1-sheets';

const MEDIUM_ASSIGNMENTS = JSON.parse(assignmentsByKeyRaw) as Record<string, unknown>;

/**
 * Read one taskKey's aggregated preview status, failing loudly when absent.
 * @param {MergedPreviewAssemblyResult} result - The assembly result.
 * @param {string} taskKey - The composite task key.
 * @returns {{ isLoading: boolean; hasError: boolean }} The aggregated status.
 */
function statusOf(
  result: MergedPreviewAssemblyResult,
  taskKey: string
): { isLoading: boolean; hasError: boolean } {
  const status = result.previewStatusByTaskKey.get(taskKey);
  if (status == null) {
    throw new Error(`assembleMergedPreviewData spec: no status entry for ${taskKey}.`);
  }
  return status;
}

/**
 * Build a minimal tagged `CellPreviewData` so first-wins assertions can tell
 * assignments and their source URLs apart.
 * @param {string} tag - Identity marker carried in `artifactContent`.
 * @param {string | null} [sourceUrl] - Derived source URL carried by the cell.
 * @returns {CellPreviewData} A minimal cell-preview payload.
 */
function makeCell(tag: string, sourceUrl: string | null = null): CellPreviewData {
  return {
    artifactType: 'base',
    artifactContent: tag,
    reasoning: { completeness: null, accuracy: null, spag: null },
    errors: { completeness: null, accuracy: null, spag: null },
    sourceUrl,
  };
}

/**
 * Build a `CellPreviewLookup` from a row-key → taskKey → CellPreviewData map.
 * @param {Record<string, Record<string, CellPreviewData>>} entries - Entries keyed by the merged row identity.
 * @returns {CellPreviewLookup} The constructed lookup.
 */
function buildLookup(entries: Record<string, Record<string, CellPreviewData>>): CellPreviewLookup {
  const outer = new Map<string, Map<string, CellPreviewData>>();
  for (const [rowKey, tasks] of Object.entries(entries)) {
    const inner = new Map<string, CellPreviewData>(Object.entries(tasks));
    outer.set(rowKey, inner);
  }
  return outer;
}

/**
 * Build a merged-column descriptor fixture.
 * @param {string} assignmentId - Contributing assignment ID.
 * @param {string} definitionKey - Definition key.
 * @param {string} taskId - Task ID.
 * @returns {MergedHeatmapTaskColumn} The merged column descriptor.
 */
function col(assignmentId: string, definitionKey: string, taskId: string): MergedHeatmapTaskColumn {
  return {
    taskKey: `${definitionKey}::${taskId}`,
    taskId,
    taskTitle: null,
    averageContribution: { effectiveWeight: 1, includedInAverage: true },
    includedInAttemptBaseline: true,
    assignmentId,
    definitionKey,
    assignmentName: assignmentId,
  };
}

/**
 * Build one class-aware assignment preview input.
 * @param {string} classId - The class identity the input belongs to.
 * @param {string} definitionKey - The definition the input belongs to.
 * @param {string} assignmentId - The contributing assignment identifier.
 * @param {CellPreviewLookup} lookup - The per-row lookup for this instance.
 * @returns {AssignmentPreviewInput} One class-aware preview input.
 */
function inputWith(
  classId: string,
  definitionKey: string,
  assignmentId: string,
  lookup: CellPreviewLookup
): AssignmentPreviewInput {
  return { classId, definitionKey, assignmentId, lookup, isLoading: false, hasError: false };
}

/**
 * Build status-case inputs with empty lookups: one class (`c1`), one definition (`def1`).
 * @param {ReadonlyArray<{ assignmentId: string; isLoading: boolean; hasError: boolean }>} states - Query states.
 * @returns {ReadonlyArray<AssignmentPreviewInput>} The preview inputs.
 */
function previewInputs(
  states: ReadonlyArray<{ assignmentId: string; isLoading: boolean; hasError: boolean }>
): ReadonlyArray<AssignmentPreviewInput> {
  return states.map(({ assignmentId, isLoading, hasError }) => {
    return {
      classId: 'c1',
      definitionKey: 'def1',
      assignmentId,
      lookup: buildLookup({}),
      isLoading,
      hasError,
    };
  });
}

/**
 * Build the two shared-task-key columns used by the status cases.
 * @returns {ReadonlyArray<MergedHeatmapTaskColumn>} The merged column descriptors.
 */
function sharedTaskColumns(): ReadonlyArray<MergedHeatmapTaskColumn> {
  return [col('a1', 'def1', 'tA'), col('a2', 'def1', 'tA')];
}

/**
 * Build the two same-taskKey preview inputs used by the first-wins cases, in column
 * order. Both instances repeat one definition inside one class, sharing one row key.
 * @param {string} taskKey - Composite task key both assignments share.
 * @param {CellPreviewData} a1Cell - Cell carried by the first assignment.
 * @param {CellPreviewData} a2Cell - Cell carried by the second assignment.
 * @returns {ReadonlyArray<AssignmentPreviewInput>} The two preview inputs.
 */
function sharedTaskKeyInputs(
  taskKey: string,
  a1Cell: CellPreviewData,
  a2Cell: CellPreviewData
): ReadonlyArray<AssignmentPreviewInput> {
  return [
    inputWith('c1', 'def1', 'a1', buildLookup({ 'c1::s1': { [taskKey]: a1Cell } })),
    inputWith('c1', 'def1', 'a2', buildLookup({ 'c1::s1': { [taskKey]: a2Cell } })),
  ];
}

/**
 * Read one `assignmentsByKey` record through the real read schema, detached.
 * @param {string} assignmentId - The canonical assignment ID to load.
 * @returns {AssignmentFull} The validated, detached full payload.
 */
function fullAssignmentPayload(assignmentId: string): AssignmentFull {
  const record = MEDIUM_ASSIGNMENTS[assignmentId];
  if (record == null) {
    throw new Error(
      `assembleMergedPreviewData spec: ${assignmentId} missing from assignmentsByKey.`
    );
  }
  return structuredClone(AssignmentFullSchema.parse(record));
}

/**
 * Resolve the shared definition's class-side instance in one class document.
 * @param {ClassFull} classFull - The class document.
 * @returns {{ classId: string; assignmentId: string; definitionKey: string }} The pairing identity.
 */
function sharedClassInstance(classFull: ClassFull): {
  classId: string;
  assignmentId: string;
  definitionKey: string;
} {
  const embedded = classFull.assignments.find(
    (row) => row.assignmentDefinitionKey === SHARED_CLASS_DEFINITION_KEY
  );
  if (embedded == null) {
    throw new Error(`assembleMergedPreviewData spec: ${classFull.classId} has no shared instance.`);
  }
  return {
    classId: classFull.classId,
    assignmentId: embedded.assignmentId,
    definitionKey: SHARED_CLASS_DEFINITION_KEY,
  };
}

/**
 * Read one submission's shared-task artifact content.
 * @param {AssignmentFull} payload - The class instance's full payload.
 * @param {string} taskId - The shared task's identifier.
 * @returns {unknown} The artifact content, or null when absent.
 */
function sharedTaskContent(payload: AssignmentFull, taskId: string): unknown {
  return payload.submissions[0]?.items[taskId]?.artifact.content ?? null;
}

/**
 * Assemble the class-aware row-identity fixture: one shared-definition instance
 * per class, class-0's payload re-keyed onto class-2's roster (the corpus has no
 * cross-class studentId), and the shared task resolved.
 * @returns {Readonly<{classId0: string; classId2: string; sharedStudentId: string; taskId: string; taskKey: string; class0Content: unknown; class2Content: unknown; inputs: ReadonlyArray<AssignmentPreviewInput>; columns: ReadonlyArray<MergedHeatmapTaskColumn>}>} The row-identity fixture.
 */
function classAwareRowFixture() {
  const class0 = mediumClassDocument(MEDIUM_FIRST_CLASS_ID);
  const class2 = mediumClassDocument(MEDIUM_THIRD_CLASS_ID);
  const instance0 = sharedClassInstance(class0);
  const instance2 = sharedClassInstance(class2);
  const class0Payload = fullAssignmentPayload(instance0.assignmentId);
  const class2Payload = fullAssignmentPayload(instance2.assignmentId);

  const sharedStudentId = class2Payload.submissions[0]?.studentId;
  if (sharedStudentId == null) {
    throw new Error('assembleMergedPreviewData spec: the class-2 payload has no submissions.');
  }
  for (const [index, submission] of class0Payload.submissions.entries()) {
    const replacement = class2Payload.submissions[index]?.studentId;
    if (replacement == null) {
      throw new Error('assembleMergedPreviewData spec: the two payloads have mismatched rosters.');
    }
    submission.studentId = replacement;
  }

  const [taskId] = Object.keys(class0Payload.assignmentDefinition.tasks);
  if (taskId == null) {
    throw new Error('assembleMergedPreviewData spec: the shared definition has no tasks.');
  }
  const taskKey = buildTaskKey(SHARED_CLASS_DEFINITION_KEY, taskId);

  const inputs = [instance0, instance2].map((instance, index) => {
    return buildPreviewInput(instance, {
      classId: instance.classId,
      assignmentId: instance.assignmentId,
      isPending: false,
      isError: false,
      data: index === 0 ? class0Payload : class2Payload,
    });
  });

  return {
    classId0: class0.classId,
    classId2: class2.classId,
    sharedStudentId,
    taskId,
    taskKey,
    inputs,
    columns: [instance0, instance2].map((instance) =>
      col(instance.assignmentId, SHARED_CLASS_DEFINITION_KEY, taskId)
    ),
    class0Content: sharedTaskContent(class0Payload, taskId),
    class2Content: sharedTaskContent(class2Payload, taskId),
  };
}

describe('assembleMergedPreviewData — merged lookup', () => {
  it('merges per-assignment lookups, first-wins in stable column order for duplicate taskKeys', () => {
    const taskKey = 'def1::tA';
    const a1Lookup = buildLookup({ 'c1::s1': { [taskKey]: makeCell('a1') } });
    const a2Lookup = buildLookup({ 'c1::s1': { [taskKey]: makeCell('a2') } });

    // Inputs arrive opposite to columnOrder: the merge must follow columnOrder.
    const inputs: ReadonlyArray<AssignmentPreviewInput> = [
      inputWith('c1', 'def1', 'a2', a2Lookup),
      inputWith('c1', 'def1', 'a1', a1Lookup),
    ];
    const columnOrder: ReadonlyArray<MergedHeatmapTaskColumn> = [
      col('a1', 'def1', 'tA'),
      col('a2', 'def1', 'tA'),
    ];

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);

    // a1 appears first in columnOrder, so its cell wins despite input order.
    expect(result.mergedLookup.get('c1::s1')?.get(taskKey)?.artifactContent).toBe('a1');
  });

  it('keeps assignments with distinct taskKeys as separate merged entries', () => {
    const a1Lookup = buildLookup({ 'c1::s1': { 'def1::tA': makeCell('a1') } });
    const a2Lookup = buildLookup({ 'c1::s1': { 'def2::tB': makeCell('a2') } });

    const inputs: ReadonlyArray<AssignmentPreviewInput> = [
      inputWith('c1', 'def1', 'a1', a1Lookup),
      inputWith('c1', 'def2', 'a2', a2Lookup),
    ];
    const columnOrder: ReadonlyArray<MergedHeatmapTaskColumn> = [
      col('a1', 'def1', 'tA'),
      col('a2', 'def2', 'tB'),
    ];

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);

    expect(result.mergedLookup.get('c1::s1')?.get('def1::tA')?.artifactContent).toBe('a1');
    expect(result.mergedLookup.get('c1::s1')?.get('def2::tB')?.artifactContent).toBe('a2');
  });
});

describe('assembleMergedPreviewData — first-wins sourceUrl', () => {
  const WINNER_SOURCE_URL =
    'https://docs.google.com/presentation/d/winner-document/edit#slide=id.1';
  const LOSER_SOURCE_URL = 'https://docs.google.com/spreadsheets/d/loser-document/edit#gid=2';

  it('pins content and sourceUrl from the same first-wins item', () => {
    const taskKey = 'def1::tA';
    const inputs = sharedTaskKeyInputs(
      taskKey,
      makeCell('a1', WINNER_SOURCE_URL),
      makeCell('a2', LOSER_SOURCE_URL)
    );
    const columnOrder = sharedTaskColumns();

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);
    const cell = result.mergedLookup.get('c1::s1')?.get(taskKey);

    // Content and URL must come from the same winning item, not cross-pair.
    expect(cell?.artifactContent).toBe('a1');
    expect(cell?.sourceUrl).toBe(WINNER_SOURCE_URL);
  });

  it('keeps a first winner with null sourceUrl over a link-bearing loser', () => {
    const taskKey = 'def1::tA';
    const inputs = sharedTaskKeyInputs(
      taskKey,
      makeCell('a1', null),
      makeCell('a2', LOSER_SOURCE_URL)
    );
    const columnOrder = sharedTaskColumns();

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);
    const cell = result.mergedLookup.get('c1::s1')?.get(taskKey);

    // A null-URL winner must not be "upgraded" by the link-bearing loser.
    expect(cell?.artifactContent).toBe('a1');
    expect(cell?.sourceUrl).toBeNull();
  });
});

describe('assembleMergedPreviewData — previewStatusByTaskKey', () => {
  it('aggregates shared-taskKey status: error beats loading, loading beats ready', () => {
    const columnOrder = sharedTaskColumns();
    // Higher-precedence state sits on the later column, so a first-wins merge would miss it.
    const errorOverLoading = previewInputs([
      { assignmentId: 'a1', isLoading: true, hasError: false },
      { assignmentId: 'a2', isLoading: false, hasError: true },
    ]);
    const loadingOverReady = previewInputs([
      { assignmentId: 'a1', isLoading: false, hasError: false },
      { assignmentId: 'a2', isLoading: true, hasError: false },
    ]);

    expect(statusOf(assembleMergedPreviewData(loadingOverReady, columnOrder), 'def1::tA')).toEqual({
      isLoading: true,
      hasError: false,
    });
    expect(statusOf(assembleMergedPreviewData(errorOverLoading, columnOrder), 'def1::tA')).toEqual({
      isLoading: false,
      hasError: true,
    });
  });

  it('populates a status entry for every distinct taskKey with its contributing instance state', () => {
    const columnOrder: ReadonlyArray<MergedHeatmapTaskColumn> = [
      col('a1', 'def1', 'tA'),
      col('a1', 'def1', 'tB'),
      col('a2', 'def2', 'tC'),
    ];
    // a2's column is def2::tC, so its input overrides the helper's def1 default.
    const [a1Input] = previewInputs([{ assignmentId: 'a1', isLoading: false, hasError: false }]);
    const [a2Input] = previewInputs([{ assignmentId: 'a2', isLoading: false, hasError: true }]);
    const inputs = [a1Input, { ...a2Input, definitionKey: 'def2' }];

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);

    expect(result.previewStatusByTaskKey.size).toBe(columnOrder.length);
    expect(statusOf(result, 'def1::tA')).toEqual({ isLoading: false, hasError: false });
    expect(statusOf(result, 'def1::tB')).toEqual({ isLoading: false, hasError: false });
    expect(statusOf(result, 'def2::tC')).toEqual({ isLoading: false, hasError: true });
  });
});

describe('assembleMergedPreviewData — class-aware merged row identity', () => {
  it('maps a row key to the correct class instance when two classes share one student ID', () => {
    const taskKey = 'def1::tA';
    const inputs: ReadonlyArray<AssignmentPreviewInput> = [
      inputWith('c1', 'def1', 'a1', buildLookup({ 'c1::s1': { [taskKey]: makeCell('c1') } })),
      inputWith('c2', 'def1', 'a2', buildLookup({ 'c2::s1': { [taskKey]: makeCell('c2') } })),
    ];
    const columnOrder: ReadonlyArray<MergedHeatmapTaskColumn> = [
      col('a1', 'def1', 'tA'),
      col('a2', 'def1', 'tA'),
    ];

    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);

    // The same student ID resolves each class's own cell; no bare studentId key.
    expect(result.mergedLookup.get('c1::s1')?.get(taskKey)?.artifactContent).toBe('c1');
    expect(result.mergedLookup.get('c2::s1')?.get(taskKey)?.artifactContent).toBe('c2');
    expect(result.mergedLookup.has('s1')).toBe(false);
  });

  it('builds exactly two preview inputs for a definition shared across two classes', () => {
    const class0 = mediumClassDocument(MEDIUM_FIRST_CLASS_ID);
    const class2 = mediumClassDocument(MEDIUM_THIRD_CLASS_ID);
    const instances = expandDefinitionPreviewInstances(
      [SHARED_CLASS_DEFINITION_KEY],
      [
        { classId: class0.classId, classFull: class0 },
        { classId: class2.classId, classFull: class2 },
      ]
    );

    const previewResults = instances.map((instance) => {
      return {
        classId: instance.classId,
        assignmentId: instance.assignmentId,
        isPending: false,
        isError: false,
        data: fullAssignmentPayload(instance.assignmentId),
      };
    });

    const inputs = buildPreviewInputsForInstances(instances, previewResults);

    // One input per class instance — not one per definition.
    // eslint-disable-next-line @typescript-eslint/no-magic-numbers
    expect(inputs).toHaveLength(2);
    expect(new Set(inputs.map((input) => input.classId))).toEqual(
      new Set([class0.classId, class2.classId])
    );
  });

  it('feeds the merged lookup the row-key translation, never the raw studentId', () => {
    const fixture = classAwareRowFixture();
    const result = assembleMergedPreviewData(fixture.inputs, fixture.columns);

    const class0RowCell = result.mergedLookup
      .get(`${fixture.classId0}::${fixture.sharedStudentId}`)
      ?.get(fixture.taskKey);
    const class2RowCell = result.mergedLookup
      .get(`${fixture.classId2}::${fixture.sharedStudentId}`)
      ?.get(fixture.taskKey);

    // Each class's row resolves its own instance's cell.
    expect(class0RowCell?.artifactContent).toBe(fixture.class0Content);
    expect(class2RowCell?.artifactContent).toBe(fixture.class2Content);
    // The bare studentId is never an outer key of the merged lookup.
    expect(result.mergedLookup.has(fixture.sharedStudentId)).toBe(false);
  });
});

describe('assembleMergedPreviewData — fail-fast on missing preview input (T-8 / E-1)', () => {
  it('throws when a column assignmentId has no matching preview input (never silently falls back to healthy)', () => {
    const columnOrder = [col('a1', 'def1', 'tA'), col('a2', 'def1', 'tB')];
    // inputs omit 'a2' — the wiring regression the fail-loud throw guards.
    const inputs = previewInputs([{ assignmentId: 'a1', isLoading: false, hasError: false }]);

    expect(() => assembleMergedPreviewData(inputs, columnOrder)).toThrow(
      /no preview input for assignmentId "a2" \(taskKey "def1::tB"\)/
    );
  });

  it('does not throw when every column assignmentId has a matching input (status map populated)', () => {
    const columnOrder = [col('a1', 'def1', 'tA'), col('a2', 'def1', 'tB')];
    const inputs = previewInputs([
      { assignmentId: 'a1', isLoading: false, hasError: false },
      { assignmentId: 'a2', isLoading: true, hasError: false },
    ]);

    expect(() => assembleMergedPreviewData(inputs, columnOrder)).not.toThrow();
    const result: MergedPreviewAssemblyResult = assembleMergedPreviewData(inputs, columnOrder);

    expect(result.previewStatusByTaskKey.size).toBe(columnOrder.length);
    // Both columns share def1, so both aggregate every def1 instance: a2's pending load flags tA too.
    expect(statusOf(result, 'def1::tA')).toEqual({ isLoading: true, hasError: false });
    expect(statusOf(result, 'def1::tB')).toEqual({ isLoading: true, hasError: false });
  });
});

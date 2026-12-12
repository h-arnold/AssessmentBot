/**
 * Test support for the multi-class merged-preview-assembly coverage of the
 * Heatmaps orchestration hook.
 *
 * @remarks
 * The merged result's task columns span every analysed class, so the facade
 * must feed `assembleMergedPreviewData` one preview input per analysed class's
 * expanded instance assignment IDs, not only the first analysed class's. The
 * merged-preview-assembly spec runs the real `assembleMergedPreviewData`, so it
 * cannot reuse `useHeatmapsPageData.mockSetup` (which replaces that seam) and
 * instead registers its own local doubles for the lower-level seams in its
 * `vi.hoisted` block. This module holds those doubles' fixture constants, the
 * per-class projection builders, the installers that configure the registered
 * doubles and the shared assertions. It registers nothing itself: the
 * importing spec passes its hoisted doubles to the installers, so this module
 * stays free of registration side effects.
 */

import { act, renderHook } from '@testing-library/react';
import { expect, type Mock } from 'vitest';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
  MergedHeatmapTaskColumn,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import type { PreviewStatus } from '@/features/taskHeatmap/assembleMergedPreviewData';
import type { HeatmapsPageData } from '@/features/taskHeatmap/useHeatmapsPageData';
import { buildTaskKey } from '@/services/dataAnalysis/taskKey';
import { useHeatmapsPageData } from '@/features/taskHeatmap/useHeatmapsPageData';
import {
  createAssignmentPartial,
  createNotAttemptedMetricResult,
} from '@/test/dataAnalysis/fixtures';
import {
  createHeatmapClassFull,
  createHeatmapDefinitionPartial,
  createTestQueryClient,
} from '@/test/dataAnalysis/heatmapFixtures';
import {
  createAveragingResult,
  createTestWrapper,
  createDatasetState,
  createMockQueryResult,
} from '@/test/heatmapsPageDataFixtures';
import {
  createReadyHeatmapsDatasetResult,
  installStabilisedUseQueriesMock,
} from '@/test/taskHeatmap/hookMockFactories';

/**
 * The hoisted doubles the merged-preview-assembly spec registers for the
 * lower-level seams, passed to this module's installers.
 */
export type MergedPreviewAssemblyMockHandles = Readonly<{
  mockUseQuery: Mock;
  mockUseQueries: Mock;
  mockUsePageDataset: Mock;
  mockGetABClassQueryOptions: Mock;
  mockGetAssignmentQueryOptions: Mock;
  mockAnalyse: Mock;
  mockAdaptMergedHeatmap: Mock;
}>;

/** The first selected class's ID: it holds an instance of the shared definition only. */
export const FIRST_CLASS_ID = 'class-multi-first';

/** The second selected class's ID: it also holds the second-only definition's instance. */
export const SECOND_CLASS_ID = 'class-multi-second';

/** The definition both selected classes hold, so both are analysed. */
export const SHARED_DEFINITION_KEY = 'def1';

/** The definition only the second selected class holds; its column first appears there. */
export const SECOND_ONLY_DEFINITION_KEY = 'def3';

/** The shared definition's instance ID in the first selected class. */
export const FIRST_CLASS_INSTANCE_ID = 'a1';

/** The shared definition's instance ID in the second selected class (a distinct instance ID). */
export const SECOND_CLASS_DEF1_INSTANCE_ID = 'b1';

/** The second-only definition's instance ID in the second selected class. */
export const SECOND_CLASS_DEF3_INSTANCE_ID = 'b3';

/** The shared definition's merged task column key. */
export const SHARED_TASK_KEY = buildTaskKey(SHARED_DEFINITION_KEY, 'tA');

/** The second-only definition's merged task column key. */
const SECOND_ONLY_TASK_KEY = buildTaskKey(SECOND_ONLY_DEFINITION_KEY, 'tC');

/** The number of classes the multi-class cases select. */
const SELECTED_CLASS_COUNT = 2;

/** The shared definition's warm-up partial, installed for both selected classes. */
const SHARED_DEFINITION_PARTIAL = createHeatmapDefinitionPartial({
  definitionKey: SHARED_DEFINITION_KEY,
  primaryTitle: 'Title def1',
  taskId: 'tA',
  taskTitle: 'Task A',
});

/** The second-only definition's warm-up partial, installed so the selection model resolves it. */
const SECOND_ONLY_DEFINITION_PARTIAL = createHeatmapDefinitionPartial({
  definitionKey: SECOND_ONLY_DEFINITION_KEY,
  primaryTitle: 'Title def3',
  taskId: 'tC',
  taskTitle: 'Task C',
});

/** Per-class document state installed on the mocked class queries. */
export type MockClassDocumentState = Readonly<{
  /** The class document, or null when the read settled without one. */
  data?: ClassFull | null;
  /** Whether the class read settled as rejected. */
  isError?: boolean;
  /** Whether the class read is still pending. */
  isPending?: boolean;
}>;

/**
 * Per-instance preview query state installed on the mocked preview queries:
 * payload, rejected flag and pending flag, mirroring {@link MockClassDocumentState}.
 */
export type MockPreviewQueryState = Readonly<{
  data?: AssignmentFull | null;
  isError?: boolean;
  isPending?: boolean;
}>;

/**
 * Build a class document carrying exactly the supplied definition instances,
 * so each class's expanded instance IDs derive from its real document.
 *
 * @param {string} classId - The class's selection identity.
 * @param {ReadonlyArray<{ assignmentId: string; definitionKey: string }>} instances -
 *   The class's assignment instances.
 * @returns {ClassFull} The class document.
 */
export function createClassDocument(
  classId: string,
  instances: ReadonlyArray<{ assignmentId: string; definitionKey: string }>
): ClassFull {
  const assignments = instances.map((instance) => {
    return createAssignmentPartial({
      assignmentId: instance.assignmentId,
      definitionKey: instance.definitionKey,
      submissions: [],
    });
  });
  return createHeatmapClassFull({
    classId,
    className: 'Test Class 7A',
    assignments,
  });
}

/**
 * Build the per-class projection the mocked adapter returns for one class.
 *
 * @remarks
 * Mirrors the delivered adapter's contract: one source-assignment entry and
 * one deduplicated-by-taskKey column per selected instance, resolving the
 * definition's task from the warm-up partials the pipeline passes through,
 * and one row per student in the class document. Building from the class's
 * actual assignments keeps the mocked columns honest: every task column's
 * `assignmentId` is an instance the class document really holds, which is
 * what the preview-input pairing under test depends on.
 *
 * @param {ClassFull} classFull - The analysed class document.
 * @param {readonly string[]} selectedAssignmentIds - The class's selected instance IDs.
 * @param {AssignmentDefinitionPartialsResponse} partials - The warm-up definition partials.
 * @returns {ClassHeatmapProjection} The class's projection.
 */
function buildClassProjection(
  classFull: ClassFull,
  selectedAssignmentIds: readonly string[],
  partials: AssignmentDefinitionPartialsResponse
): ClassHeatmapProjection {
  const selectedIds = new Set(selectedAssignmentIds);
  const sourceAssignments: Array<{
    assignmentId: string;
    definitionKey: string;
    assignmentName: string;
  }> = [];
  const taskColumns: Array<MergedHeatmapTaskColumn> = [];
  const seenTaskKeys = new Set<string>();
  for (const assignment of classFull.assignments) {
    if (!selectedIds.has(assignment.assignmentId)) {
      continue;
    }
    const partial = partials.find(
      (entry) => entry.definitionKey === assignment.assignmentDefinitionKey
    );
    if (partial === undefined) {
      throw new Error(
        `buildClassProjection: no partial for definition "${assignment.assignmentDefinitionKey}"`
      );
    }
    const task = partial.tasks.at(0);
    if (task === undefined) {
      throw new Error(`buildClassProjection: partial "${partial.definitionKey}" has no tasks`);
    }
    sourceAssignments.push({
      assignmentId: assignment.assignmentId,
      definitionKey: partial.definitionKey,
      assignmentName: partial.primaryTitle,
    });
    const taskKey = buildTaskKey(partial.definitionKey, task.taskId);
    if (seenTaskKeys.has(taskKey)) {
      continue;
    }
    seenTaskKeys.add(taskKey);
    taskColumns.push({
      taskKey,
      taskId: task.taskId,
      taskTitle: task.taskTitle,
      averageContribution: { effectiveWeight: 1, includedInAverage: true },
      includedInAttemptBaseline: true,
      assignmentId: assignment.assignmentId,
      definitionKey: partial.definitionKey,
      assignmentName: partial.primaryTitle,
    });
  }
  return {
    classId: classFull.classId,
    className: classFull.className,
    sourceAssignments,
    taskColumns,
    rows: buildClassProjectionRows(classFull, taskColumns),
  };
}

/**
 * Build the projection rows for one class document: one row per student, each
 * carrying a not-attempted cell per merged column.
 *
 * @param {ClassFull} classFull - The analysed class document.
 * @param {ReadonlyArray<MergedHeatmapTaskColumn>} taskColumns - The class's deduplicated task columns.
 * @returns {ClassHeatmapProjection['rows']} The projection's rows.
 */
function buildClassProjectionRows(
  classFull: ClassFull,
  taskColumns: ReadonlyArray<MergedHeatmapTaskColumn>
): ClassHeatmapProjection['rows'] {
  const firstStudent = classFull.students.at(0);
  if (firstStudent === undefined) {
    return [];
  }
  return [
    {
      studentId: firstStudent.id,
      studentName: firstStudent.name,
      cells: taskColumns.map(() => {
        return {
          completeness: createNotAttemptedMetricResult(),
          accuracy: createNotAttemptedMetricResult(),
          spag: createNotAttemptedMetricResult(),
        };
      }),
    },
  ];
}

/**
 * Install the warm-up selector datasets, with the second-only definition added
 * to the definition partials so the selection model can resolve it.
 *
 * @param {MergedPreviewAssemblyMockHandles} handles - The spec's hoisted doubles to configure.
 * @returns {void}
 */
export function installWarmupDatasets(handles: MergedPreviewAssemblyMockHandles): void {
  handles.mockUsePageDataset.mockImplementation((datasetKey: StartupWarmupDatasetKey) => {
    if (datasetKey === 'assignmentDefinitionPartials') {
      const partials: AssignmentDefinitionPartialsResponse = [
        SHARED_DEFINITION_PARTIAL,
        SECOND_ONLY_DEFINITION_PARTIAL,
      ];
      return {
        query: createMockQueryResult<AssignmentDefinitionPartialsResponse>({ data: partials }),
        datasetState: createDatasetState(),
      };
    }
    return createReadyHeatmapsDatasetResult(datasetKey);
  });
}

/**
 * Install the per-class and per-instance query doubles, resolved by query key.
 *
 * @remarks Class doubles settle per the supplied state; the per-instance preview
 * doubles settle with no payload (not loading, no error) unless a preview state
 * is supplied for their assignment ID, so the assembly statuses derive from
 * settled but empty reads by default.
 *
 * @param {MergedPreviewAssemblyMockHandles} handles - The spec's hoisted doubles to configure.
 * @param {ReadonlyMap<string, MockClassDocumentState>} classStates - Class document state by class ID.
 * @param {ReadonlyMap<string, MockPreviewQueryState>} [previewStates] - Per-instance preview query state by assignment ID.
 * @returns {void}
 */
export function installQueryDoubles(
  handles: MergedPreviewAssemblyMockHandles,
  classStates: ReadonlyMap<string, MockClassDocumentState>,
  previewStates: ReadonlyMap<string, MockPreviewQueryState> = new Map()
): void {
  handles.mockGetABClassQueryOptions.mockImplementation((classId: string) => {
    return {
      queryKey: ['abClass', classId],
    };
  });
  handles.mockGetAssignmentQueryOptions.mockImplementation(
    (_classId: string, assignmentId: string) => {
      return {
        queryKey: ['assignment', assignmentId],
      };
    }
  );
  handles.mockUseQuery.mockImplementation((options: { queryKey: ReadonlyArray<unknown> }) => {
    const [family, identifier] = options.queryKey;
    if (family === 'abClass') {
      const state = classStates.get(String(identifier));
      return createMockQueryResult<ClassFull | null>(state ?? { isPending: true });
    }
    const previewState = previewStates.get(String(identifier));
    return createMockQueryResult<AssignmentFull | null>(previewState ?? { data: null });
  });
  // Mirrors `QueriesObserver`'s reference behaviour (see
  // `installStabilisedUseQueriesMock`): per-query results and the `combine`
  // output keep their identities while their contents are unchanged, so the
  // hook's memo chain does not re-run on an unrelated render.
  installStabilisedUseQueriesMock(handles.mockUseQueries, handles.mockUseQuery);
}

/**
 * Install the analyser and adapter doubles the per-class pipeline runs through.
 *
 * @remarks The adapter builds each class's projection from its actual document,
 * so the merged columns carry the real instance IDs. The real
 * `mergeClassHeatmaps` and `assembleMergedPreviewData` close the chain; the
 * analyser's averaging payload is unobserved behind the mocked adapter.
 *
 * @param {MergedPreviewAssemblyMockHandles} handles - The spec's hoisted doubles to configure.
 * @returns {void}
 */
export function installAnalysisDoubles(handles: MergedPreviewAssemblyMockHandles): void {
  handles.mockAnalyse.mockReturnValue([createAveragingResult()]);
  handles.mockAdaptMergedHeatmap.mockImplementation(
    (
      _averagingResult: unknown,
      classFull: ClassFull,
      selectedAssignmentIds: readonly string[],
      partials: AssignmentDefinitionPartialsResponse
    ) => buildClassProjection(classFull, selectedAssignmentIds, partials)
  );
}

/**
 * Render the shared-definition status case: both selected classes hold one
 * instance of the shared definition, so the merged column list deduplicates the
 * definition's taskKey to one column attributed to the first class's instance
 * while both instances issue their own preview query.
 *
 * @param {MergedPreviewAssemblyMockHandles} handles - The spec's hoisted doubles to configure.
 * @param {ReadonlyMap<string, MockPreviewQueryState>} previewStates - Per-instance preview query state by assignment ID.
 * @returns {Promise<HeatmapsPageData>} The settled hook state.
 */
export async function renderSharedDefinitionStatusCase(
  handles: MergedPreviewAssemblyMockHandles,
  previewStates: ReadonlyMap<string, MockPreviewQueryState>
): Promise<HeatmapsPageData> {
  const firstClassFull = createClassDocument(FIRST_CLASS_ID, [
    { assignmentId: FIRST_CLASS_INSTANCE_ID, definitionKey: SHARED_DEFINITION_KEY },
  ]);
  const secondClassFull = createClassDocument(SECOND_CLASS_ID, [
    { assignmentId: SECOND_CLASS_DEF1_INSTANCE_ID, definitionKey: SHARED_DEFINITION_KEY },
  ]);
  installWarmupDatasets(handles);
  installQueryDoubles(
    handles,
    new Map<string, MockClassDocumentState>([
      [FIRST_CLASS_ID, { data: firstClassFull }],
      [SECOND_CLASS_ID, { data: secondClassFull }],
    ]),
    previewStates
  );
  installAnalysisDoubles(handles);
  // Scope the per-instance query-option history to this scenario, so the
  // per-instance query assertions below observe this render's calls only.
  handles.mockGetAssignmentQueryOptions.mockClear();
  const { result } = renderHook(() => useHeatmapsPageData(), {
    wrapper: createTestWrapper(createTestQueryClient()),
  });
  act(() => {
    result.current.selectClasses([FIRST_CLASS_ID, SECOND_CLASS_ID]);
    result.current.changeDefinitions([SHARED_DEFINITION_KEY]);
  });
  // The merged-preview assembly keys on the deferred pipeline inputs, so the
  // deferred render must settle before the surface state is asserted.
  await act(async () => {});

  return result.current;
}

/**
 * Assert the merged result spans both analysed classes: both contribute rows
 * and the second-only definition's column carries the second class's instance
 * ID, so the merged columns are what the first-class-only input list could not
 * cover.
 *
 * @param {MergedHeatmapResult | null} merged - The hook's merged result.
 * @returns {void}
 */
export function expectMergedResultSpansBothClasses(merged: MergedHeatmapResult | null): void {
  expect(merged?.classIds).toEqual([FIRST_CLASS_ID, SECOND_CLASS_ID]);
  expect(merged?.selectedClassCount).toBe(SELECTED_CLASS_COUNT);
  expect(merged?.sourceAssignments).toEqual([
    {
      classId: FIRST_CLASS_ID,
      assignmentId: FIRST_CLASS_INSTANCE_ID,
      definitionKey: SHARED_DEFINITION_KEY,
      assignmentName: 'Title def1',
    },
    {
      classId: SECOND_CLASS_ID,
      assignmentId: SECOND_CLASS_DEF1_INSTANCE_ID,
      definitionKey: SHARED_DEFINITION_KEY,
      assignmentName: 'Title def1',
    },
    {
      classId: SECOND_CLASS_ID,
      assignmentId: SECOND_CLASS_DEF3_INSTANCE_ID,
      definitionKey: SECOND_ONLY_DEFINITION_KEY,
      assignmentName: 'Title def3',
    },
  ]);
  expect(merged?.taskColumns.map((column) => column.assignmentId)).toEqual([
    FIRST_CLASS_INSTANCE_ID,
    SECOND_CLASS_DEF3_INSTANCE_ID,
  ]);
}

/**
 * Assert the preview status map covers both classes' task columns: the shared
 * definition's key (first occurrence wins) and the second-only definition's
 * key, each settled with no preview payload.
 *
 * @param {ReadonlyMap<string, PreviewStatus> | undefined} statusByTaskKey - The assembly's status map.
 * @returns {void}
 */
export function expectPreviewStatusCoversBothColumns(
  statusByTaskKey: ReadonlyMap<string, PreviewStatus> | undefined
): void {
  expect(statusByTaskKey?.has(SHARED_TASK_KEY)).toBe(true);
  expect(statusByTaskKey?.has(SECOND_ONLY_TASK_KEY)).toBe(true);
  expect(statusByTaskKey?.get(SHARED_TASK_KEY)).toEqual({ isLoading: false, hasError: false });
  expect(statusByTaskKey?.get(SECOND_ONLY_TASK_KEY)).toEqual({ isLoading: false, hasError: false });
}

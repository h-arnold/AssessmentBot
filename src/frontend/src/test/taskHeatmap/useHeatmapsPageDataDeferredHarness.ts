/**
 * Scenario harness for the `useHeatmapsPageData` deferred-selection suites.
 *
 * @remarks
 * Installs the ready two-class scenario, the query-option and pipeline doubles
 * and the preview-assembly probes the deferred suites share. The
 * `useDeferredValue` double and its freeze/settle helpers are deliberately
 * registered per spec file (the suites own their `vi.mock('react')`
 * registration); this module holds only scenario wiring and read accessors.
 * Import `useHeatmapsPageData.mockSetup` before this module so the doubles it
 * binds are registered.
 */

import { act, type RenderHookResult } from '@testing-library/react';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import type { ClassHeatmapProjection } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { useHeatmapsPageData } from '@/features/taskHeatmap/useHeatmapsPageData';
import type { AssignmentPreviewInput } from '@/features/taskHeatmap/assembleMergedPreviewData';
import { heatmapsPageDataMocks } from './useHeatmapsPageDataSpecMocks';
import {
  DEFAULT_CLASS_ID,
  createAveragingResult,
  createClassFull,
  createMockQueryResult,
} from '@/test/heatmapsPageDataFixtures';
import { createReadyHeatmapsDatasetResult } from './hookMockFactories';

const {
  mockUseQuery,
  mockUsePageDataset,
  mockGetABClassQueryOptions,
  mockGetAssignmentQueryOptions,
  mockAnalyse,
  mockAdaptMergedHeatmap,
  mockAssembleMergedPreviewData,
} = heatmapsPageDataMocks;

/** Second class identity used by the cached-class-switch case. */
export const OTHER_CLASS_ID = 'class-def-456';

/** Stable warm-up results so pipeline memo inputs keep their identity per render. */
export const READY_DATASETS = {
  classPartials: createReadyHeatmapsDatasetResult('classPartials'),
  assignmentDefinitionPartials: createReadyHeatmapsDatasetResult('assignmentDefinitionPartials'),
} as const;

/** Per-assignment preview state installed on the per-assignment query mock. */
export type PreviewQueryState = Readonly<{
  data?: ClassFull | null;
  isPending?: boolean;
  isError?: boolean;
}>;

/** The analyser input fields the per-test pipeline double reads. */
export type AnalyserCallInput = Readonly<{
  filter: Readonly<{ classIds: readonly string[] }>;
  classes: ReadonlyArray<ClassFull>;
}>;

/** Scenario query data for the query doubles. */
export type QueryScenario = Readonly<{
  classFulls: ReadonlyMap<string, ClassFull>;
  previews?: ReadonlyMap<string, PreviewQueryState>;
}>;

export type HeatmapsView = RenderHookResult<ReturnType<typeof useHeatmapsPageData>, void>;

/**
 * Run a selection action inside an `act` boundary.
 *
 * @param {() => void} action - The selection action to run.
 * @returns {Promise<void>} Resolves after the action commits.
 */
export async function runSelectionAction(action: () => void): Promise<void> {
  await act(() => {
    action();
  });
}

/**
 * Resolve one mocked query result from the scenario data.
 *
 * @param {ReadonlyArray<unknown>} queryKey - The query key the hook requested.
 * @param {QueryScenario} scenario - Class and preview fixtures by identifier.
 * @returns {object} The mocked query result.
 */
export function resolveMockQueryResult(
  queryKey: ReadonlyArray<unknown>,
  scenario: QueryScenario
): ReturnType<typeof createMockQueryResult<ClassFull | null>> {
  const [family, identifier] = queryKey;
  if (family === 'abClass') {
    return createMockQueryResult<ClassFull | null>({
      data: scenario.classFulls.get(String(identifier)),
    });
  }
  const preview = scenario.previews?.get(String(identifier));
  return createMockQueryResult<ClassFull | null>({
    data: preview?.data ?? null,
    isPending: preview?.isPending,
    isError: preview?.isError,
  });
}

/**
 * Install the query-options and `useQuery` doubles for a scenario.
 *
 * @param {QueryScenario} scenario - Class and preview fixtures by identifier.
 */
export function installQueryResults(scenario: QueryScenario): void {
  mockGetABClassQueryOptions.mockImplementation((classId: string) => {
    return {
      queryKey: ['abClass', classId],
    };
  });
  mockGetAssignmentQueryOptions.mockImplementation((_classId: string, assignmentId: string) => {
    return {
      queryKey: ['assignment', assignmentId],
    };
  });
  mockUseQuery.mockImplementation((queryOptions: { queryKey: ReadonlyArray<unknown> }) =>
    resolveMockQueryResult(queryOptions.queryKey, scenario)
  );
}

/**
 * Build the per-class projection the mocked merged adapter returns for one
 * class, keyed to that class and its assignment selection.
 *
 * The projection mirrors `adaptMetricsToMergedHeatmap`'s delivered
 * `ClassHeatmapProjection` shape: the class identity is stamped onto `classId`
 * and `className` (the multi-class merge reads them when it stamps merged rows
 * and source assignments), source assignments carry no `classId`, and rows
 * carry no row identity. The projection holds no rows because the deferred
 * suites assert merged source-assignment identity and rebuild timing, not
 * merged rows.
 *
 * A fresh object is returned on every call so a recomputed derived result is
 * detectable by reference.
 *
 * @param {ClassFull} classFull - The class the analysed result belongs to.
 * @param {readonly string[]} assignmentIds - The selection the adapter ran for.
 * @returns {ClassHeatmapProjection} The per-class projection fixture.
 */
export function buildProjectionForAssignments(
  classFull: ClassFull,
  assignmentIds: readonly string[]
): ClassHeatmapProjection {
  return {
    classId: classFull.classId,
    className: classFull.className ?? null,
    sourceAssignments: assignmentIds.map((assignmentId) => {
      return {
        assignmentId,
        definitionKey: `def-${assignmentId}`,
        assignmentName: `Title ${assignmentId}`,
      };
    }),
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

/**
 * Install pipeline doubles that expose the selection they derived from.
 *
 * The analyser rejects a class payload that does not match the class filter.
 */
export function installPipelineOutputs(): void {
  mockAnalyse.mockImplementation((input: AnalyserCallInput) => {
    const [classId] = input.filter.classIds;
    const isClassMatched = input.classes.length > 0 && input.classes[0].classId === classId;
    if (!isClassMatched) {
      throw new Error('analyser input class does not match the class filter');
    }
    return [{ ...createAveragingResult(), classId }];
  });
  mockAdaptMergedHeatmap.mockImplementation(
    (_analyserResult: unknown, classFull: ClassFull, assignmentIds: readonly string[]) =>
      buildProjectionForAssignments(classFull, assignmentIds)
  );
  mockAssembleMergedPreviewData.mockReturnValue({
    mergedLookup: new Map(),
    previewStatusByTaskKey: new Map(),
  });
}

/**
 * Install a ready scenario: two loaded classes, trustworthily-ready datasets,
 * pipeline doubles, and a null preview for each supplied assignment.
 *
 * @param {readonly string[]} previewAssignmentIds - Assignments with a null preview.
 */
export function installReadyScenario(previewAssignmentIds: readonly string[]): void {
  mockUsePageDataset.mockImplementation(
    (datasetKey: StartupWarmupDatasetKey) =>
      READY_DATASETS[datasetKey as keyof typeof READY_DATASETS]
  );
  installQueryResults({
    classFulls: new Map([
      [DEFAULT_CLASS_ID, createClassFull()],
      [OTHER_CLASS_ID, createClassFull({ classId: OTHER_CLASS_ID, className: 'Test Class 8B' })],
    ]),
    previews: new Map(previewAssignmentIds.map((id) => [id, { data: null }])),
  });
  installPipelineOutputs();
}

/**
 * Read the preview inputs passed to the most recent merged-preview assembly.
 *
 * @returns {ReadonlyArray<AssignmentPreviewInput>} The latest assembly inputs.
 */
export function latestPreviewInputs(): ReadonlyArray<AssignmentPreviewInput> {
  const lastCall = mockAssembleMergedPreviewData.mock.lastCall as
    ReadonlyArray<unknown> | undefined;
  if (lastCall === undefined) {
    throw new Error('assembleMergedPreviewData was never called');
  }
  return lastCall[0] as ReadonlyArray<AssignmentPreviewInput>;
}

/**
 * Read the latest preview input for one assignment.
 *
 * @param {string} assignmentId - The assignment to find.
 * @returns {AssignmentPreviewInput | undefined} The matching input, if present.
 */
export function latestPreviewInput(assignmentId: string): AssignmentPreviewInput | undefined {
  return latestPreviewInputs().find((input) => input.assignmentId === assignmentId);
}

/**
 * Drive the hook to a ready class with the supplied definition selection.
 *
 * @param {HeatmapsView} view - The rendered hook view.
 * @param {readonly string[]} definitionKeys - Assignment definitions to select.
 * @returns {Promise<void>} Resolves after the selection commits.
 */
export async function selectReadyClassWithDefinitions(
  view: HeatmapsView,
  definitionKeys: readonly string[]
): Promise<void> {
  await runSelectionAction(() => view.result.current.selectClasses([DEFAULT_CLASS_ID]));
  await runSelectionAction(() => view.result.current.changeDefinitions(definitionKeys));
}

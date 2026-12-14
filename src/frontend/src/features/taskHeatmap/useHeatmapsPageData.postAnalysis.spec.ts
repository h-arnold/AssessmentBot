/**
 * Consumer integration: `useHeatmapsPageData` binds the multi-class post-analysis lifecycle.
 *
 * @remarks
 * These specs prove only the feature binding, not the shared lifecycle. The
 * page wrapper is spied (not the real owner) so sequential processing, notice
 * identity and queued writes remain owned by the `hooks/usePostAnalysisTasks*`
 * suites. The assertions pin:
 *
 * - the wrapper receives the analysed-class entries in selected-class order,
 *   the live definition partials, the committed class IDs and the surface status;
 * - zero-instance and failed classes never reach the wrapper (the analysis
 *   entry list excludes them upstream);
 * - de-selecting a class drops it from the committed selection and its entry;
 * - a non-ready surface is forwarded as such (the wrapper owns the ready gate);
 * - the entries list keeps its identity across unrelated re-renders.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, type RenderHookResult } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { App } from 'antd';
import type { QueryClient } from '@tanstack/react-query';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AnalysedHeatmapsClass } from '@/features/taskHeatmap/useHeatmapsAnalysis';
import {
  usePagePostAnalysisTasks,
  usePagePostAnalysisTasksForClasses,
} from '@/hooks/usePagePostAnalysisTasks';
import { useHeatmapsPageData } from './useHeatmapsPageData';
import {
  DEFAULT_CLASS_ID,
  createAveragingResult,
  createClassFull,
  createMockQueryResult,
  createTestWrapper,
} from '@/test/heatmapsPageDataFixtures';
import {
  createClassProjectionFor,
  createTestQueryClient,
} from '@/test/dataAnalysis/heatmapFixtures';
import {
  createReadyHeatmapsDatasetResult,
  installStabilisedUseQueriesMock,
} from '@/test/taskHeatmap/hookMockFactories';

/** A second class fixture identity, distinct from the shared default. */
const OTHER_CLASS_ID = 'class-xyz-456';

/** The definition both class fixtures carry an instance of. */
const SELECTED_DEFINITION_KEY = 'def1';

const mockUsePagePostAnalysisTasks = vi.mocked(usePagePostAnalysisTasks);
const mockUsePagePostAnalysisTasksForClasses = vi.mocked(usePagePostAnalysisTasksForClasses);
const readyDatasetResults = {
  classPartials: createReadyHeatmapsDatasetResult('classPartials'),
  assignmentDefinitionPartials: createReadyHeatmapsDatasetResult('assignmentDefinitionPartials'),
} satisfies Pick<
  Record<StartupWarmupDatasetKey, ReturnType<typeof createReadyHeatmapsDatasetResult>>,
  'classPartials' | 'assignmentDefinitionPartials'
>;

const {
  mockUseQuery,
  mockUseQueries,
  mockUsePageDataset,
  mockGetABClassQueryOptions,
  mockGetAssignmentQueryOptions,
  mockAnalyse,
  mockAdaptMergedHeatmap,
  mockAssembleMergedPreviewData,
} = vi.hoisted(() => {
  return {
    mockUseQuery: vi.fn(),
    mockUseQueries: vi.fn(),
    mockUsePageDataset: vi.fn(),
    mockGetABClassQueryOptions: vi.fn(),
    mockGetAssignmentQueryOptions: vi.fn(),
    mockAnalyse: vi.fn(),
    mockAdaptMergedHeatmap: vi.fn(),
    mockAssembleMergedPreviewData: vi.fn(),
  };
});

vi.mock('@/hooks/usePagePostAnalysisTasks', () => {
  return {
    usePagePostAnalysisTasks: vi.fn(),
    usePagePostAnalysisTasksForClasses: vi.fn(),
  };
});

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    useQuery: mockUseQuery,
    useQueries: mockUseQueries,
  };
});

vi.mock('@/hooks/usePageDataset/usePageDataset', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, usePageDataset: mockUsePageDataset };
});

vi.mock('@/query/sharedQueries', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    getABClassQueryOptions: mockGetABClassQueryOptions,
    getAssignmentQueryOptions: mockGetAssignmentQueryOptions,
  };
});

vi.mock('@/services/dataAnalysis/dataAnalysisService', () => {
  return {
    DataAnalysisService: vi.fn().mockImplementation(function () {
      return { analyse: mockAnalyse };
    }),
  };
});

vi.mock('@/services/dataAnalysis/heatmapAdapter.merged', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, adaptMetricsToMergedHeatmap: mockAdaptMergedHeatmap };
});

vi.mock('@/features/taskHeatmap/assembleMergedPreviewData', () => {
  return {
    assembleMergedPreviewData: mockAssembleMergedPreviewData,
  };
});

/** One shared post-analysis wrapper invocation. */
type PostAnalysisWrapperCall = readonly [
  'loading' | 'blocking' | 'ready',
  readonly AnalysedHeatmapsClass[],
  AssignmentDefinitionPartialsResponse | null,
  readonly string[],
];

/** Render view type for the Heatmaps hook integration specs. */
type HeatmapsView = RenderHookResult<ReturnType<typeof useHeatmapsPageData>, void>;

/** Installs the per-test dynamic query mock, including React Query's combine callback. */
function installUseQueriesMock(): void {
  // Mirrors `QueriesObserver`'s reference behaviour (see
  // `installStabilisedUseQueriesMock`): per-query results and the `combine`
  // output keep their identities while their contents are unchanged.
  installStabilisedUseQueriesMock(mockUseQueries, mockUseQuery);
}

/** Configures both selector datasets as trustworthily ready. */
function mockWarmupDatasetsReady(): void {
  mockUsePageDataset.mockImplementation(
    (datasetKey: StartupWarmupDatasetKey) =>
      readyDatasetResults[datasetKey as keyof typeof readyDatasetResults]
  );
}

/**
 * Routes the per-class and assignment query doubles by query key.
 *
 * @param {ReadonlyMap<string, ClassFull | null>} documents - Loaded class document per class ID.
 * @param {object} [overrides] - Optional failure and pending class sets.
 * @param {readonly string[]} [overrides.failed] - Classes whose read rejects.
 * @param {readonly string[]} [overrides.pending] - Classes whose read is still pending.
 * @returns {void}
 */
function installClassQueries(
  documents: ReadonlyMap<string, ClassFull | null>,
  overrides: Readonly<{ failed?: readonly string[]; pending?: readonly string[] }> = {}
): void {
  // One error object per class: the hook content-stabilises its read states on
  // error identity, and a fresh Error per render would defeat that comparison.
  const errorsByClassId = new Map(
    (overrides.failed ?? []).map((classId) => [classId, new Error(`read failed: ${classId}`)])
  );
  const pending = new Set(overrides.pending);
  mockGetABClassQueryOptions.mockImplementation((classId: string) => {
    return {
      queryKey: ['abClass', classId],
    };
  });
  mockGetAssignmentQueryOptions.mockImplementation((classId: string, assignmentId: string) => {
    return {
      queryKey: ['assignment', classId, assignmentId],
    };
  });
  mockUseQuery.mockImplementation((query: { queryKey: ReadonlyArray<unknown> }) => {
    if (query.queryKey[0] !== 'abClass') {
      return createMockQueryResult<ClassFull | null>({ data: null });
    }
    const classId = String(query.queryKey[1]);
    const error = errorsByClassId.get(classId);
    if (error !== undefined) {
      return createMockQueryResult<ClassFull | null>({ isError: true, error });
    }
    if (pending.has(classId)) {
      return createMockQueryResult<ClassFull | null>({ isPending: true });
    }
    return createMockQueryResult<ClassFull | null>({ data: documents.get(classId) ?? null });
  });
}

/** Configures the analysis doubles to analyse one class per call and project one result. */
function installAnalysisDoubles(): void {
  mockAnalyse.mockImplementation((input: { filter: { classIds: readonly string[] } }) => {
    const [classId] = input.filter.classIds;
    return [{ ...createAveragingResult(), classId }];
  });
  mockAdaptMergedHeatmap.mockImplementation((_analyserResult: unknown, classFull: ClassFull) =>
    createClassProjectionFor(classFull.classId)
  );
  mockAssembleMergedPreviewData.mockReturnValue({
    mergedLookup: new Map(),
    previewStatusByTaskKey: new Map(),
  });
}

/**
 * Selects the given classes and one shared definition.
 * @param {HeatmapsView} view - The rendered hook view to drive.
 * @param {readonly string[]} classIds - The classes to select.
 * @returns {Promise<void>} Resolves after the selection commits.
 */
async function selectClassesAndDefinition(
  view: HeatmapsView,
  classIds: readonly string[]
): Promise<void> {
  await act(async () => {
    view.result.current.selectClasses(classIds);
  });
  await act(async () => {
    view.result.current.changeDefinitions([SELECTED_DEFINITION_KEY]);
  });
}

/**
 * Reads the wrapper invocation, failing loudly when the binding is absent.
 * @returns {PostAnalysisWrapperCall} The latest wrapper arguments.
 */
function lastPostAnalysisCall(): PostAnalysisWrapperCall {
  const call = mockUsePagePostAnalysisTasksForClasses.mock.lastCall;
  if (call === undefined) {
    throw new Error('Expected useHeatmapsPageData to bind the multi-class page wrapper.');
  }
  return call;
}

/**
 * Wraps the hook in the real App notification host the feature publishes through.
 * @param {QueryClient} client - The shared query client.
 * @returns {Function} The renderHook wrapper.
 */
function createAppHostedWrapper(client: QueryClient) {
  const QueryWrapper = createTestWrapper(client);
  return function AppHostedWrapper({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(App, null, createElement(QueryWrapper, null, children));
  };
}

let queryClient: QueryClient;
let wrapper: ReturnType<typeof createAppHostedWrapper>;

beforeEach(() => {
  queryClient = createTestQueryClient();
  wrapper = createAppHostedWrapper(queryClient);
  installUseQueriesMock();
});

afterEach(() => {
  const singleClassWrapperCalls = mockUsePagePostAnalysisTasks.mock.calls.length;
  vi.resetAllMocks();
  // The Heatmaps call site binds only the multi-class wrapper. Reading the count
  // before the reset and asserting after it keeps the mock clean even on failure,
  // and catches an implementation that drives both wrappers.
  expect(singleClassWrapperCalls).toBe(0);
});

describe('useHeatmapsPageData multi-class post-analysis binding', () => {
  it('passes the analysed class entry, live definitions and committed selection after averaging', async () => {
    const classFull = createClassFull();
    const averagingResult = createAveragingResult();
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, classFull]]));
    installAnalysisDoubles();
    mockAnalyse.mockReturnValue([averagingResult]);

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID]);

    expect(result.result.current.surfaceState).toEqual({ status: 'ready' });
    const [status, entries, partials, committedClassIds] = lastPostAnalysisCall();
    expect(status).toBe('ready');
    expect(entries).toHaveLength(1);
    // The analyser ran on the selected slice; the post-task source must be the
    // complete unsliced class, never the narrowed selection.
    expect(entries[0].classFull).toEqual(classFull);
    expect(entries[0].classFull.assignments).toHaveLength(classFull.assignments.length);
    expect(entries[0].averagingResult).toEqual(averagingResult);
    expect(partials).not.toBeNull();
    expect(committedClassIds).toEqual([DEFAULT_CLASS_ID]);
  });

  it('reuses the analysed entries when its inputs are unchanged', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, createClassFull()]]));
    installAnalysisDoubles();

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID]);
    const firstCall = lastPostAnalysisCall();

    await act(async () => {
      result.rerender();
    });

    const lastCall = lastPostAnalysisCall();
    expect(lastCall[1]).toBe(firstCall[1]);
    expect(lastCall[3]).toBe(firstCall[3]);
  });

  it('forwards the loading status while the selected class query is still pending', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(new Map(), { pending: [DEFAULT_CLASS_ID] });

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await act(async () => {
      result.result.current.selectClasses([DEFAULT_CLASS_ID]);
    });

    expect(result.result.current.surfaceState).toEqual({ status: 'loading' });
    const [status, entries] = lastPostAnalysisCall();
    expect(status).toBe('loading');
    expect(entries).toEqual([]);
  });

  it('forms no entry when the averaging analysis fails', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, createClassFull()]]));
    installAnalysisDoubles();
    mockAnalyse.mockImplementation(() => {
      throw new Error('analysis failed');
    });

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID]);

    expect(result.result.current.surfaceState.status).toBe('blocking');
    expect(result.result.current.error?.type).toBe('analyserError');
    expect(lastPostAnalysisCall()[1]).toEqual([]);
  });

  it('forms no entry when adaptation blocks the ready surface', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, createClassFull()]]));
    installAnalysisDoubles();
    mockAdaptMergedHeatmap.mockImplementation(() => {
      throw new Error('adapter failed');
    });

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID]);

    expect(result.result.current.surfaceState.status).toBe('blocking');
    expect(result.result.current.error?.type).toBe('adapterError');
    expect(lastPostAnalysisCall()[1]).toEqual([]);
  });

  it('keeps the summary analysis read-only by sourcing the entry from the averaging result', async () => {
    const averagingResult = createAveragingResult();
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, createClassFull()]]));
    installAnalysisDoubles();
    mockAnalyse.mockReturnValue([averagingResult]);

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID]);

    const entry = lastPostAnalysisCall()[1][0];
    expect(entry.averagingResult).toEqual(averagingResult);
    expect(entry.averagingResult.perClass).toBeDefined();
  });

  it('forms one entry per analysed class in selected-class order', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(
      new Map([
        [DEFAULT_CLASS_ID, createClassFull()],
        [OTHER_CLASS_ID, createClassFull({ classId: OTHER_CLASS_ID, className: 'Other Class' })],
      ])
    );
    installAnalysisDoubles();

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID, OTHER_CLASS_ID]);

    expect(result.result.current.surfaceState.status).toBe('ready');
    // Scenario guard: both classes really are loaded and analysed before the
    // wrapper assertion, so a setup break cannot masquerade as the red state.
    expect(result.result.current.classDocuments.map(({ classId }) => classId)).toEqual([
      DEFAULT_CLASS_ID,
      OTHER_CLASS_ID,
    ]);
    expect(result.result.current.mergedResult?.classIds).toEqual([
      DEFAULT_CLASS_ID,
      OTHER_CLASS_ID,
    ]);
    const [, entries, , committedClassIds] = lastPostAnalysisCall();
    expect(entries.map((entry) => entry.classFull.classId)).toEqual([
      DEFAULT_CLASS_ID,
      OTHER_CLASS_ID,
    ]);
    expect(committedClassIds).toEqual([DEFAULT_CLASS_ID, OTHER_CLASS_ID]);
  });

  it('forms no entry for a zero-instance class', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(
      new Map([
        [DEFAULT_CLASS_ID, createClassFull()],
        // Loaded, but carries no instance of the selected definition.
        [OTHER_CLASS_ID, createClassFull({ classId: OTHER_CLASS_ID, assignments: [] })],
      ])
    );
    installAnalysisDoubles();

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID, OTHER_CLASS_ID]);

    expect(result.result.current.surfaceState.status).toBe('ready');
    // Scenario guard: the zero-instance class is loaded but contributes no rows.
    expect(result.result.current.classDocuments.map(({ classId }) => classId)).toEqual([
      DEFAULT_CLASS_ID,
      OTHER_CLASS_ID,
    ]);
    expect(result.result.current.mergedResult?.classIds).toEqual([DEFAULT_CLASS_ID]);
    expect(lastPostAnalysisCall()[1].map((entry) => entry.classFull.classId)).toEqual([
      DEFAULT_CLASS_ID,
    ]);
  });

  it('forms no entry for a failed class', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(new Map([[DEFAULT_CLASS_ID, createClassFull()]]), {
      failed: [OTHER_CLASS_ID],
    });
    installAnalysisDoubles();

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID, OTHER_CLASS_ID]);

    expect(result.result.current.surfaceState.status).toBe('ready');
    // Scenario guard: only the healthy class is loaded; the other settled failed.
    expect(result.result.current.classDocuments.map(({ classId }) => classId)).toEqual([
      DEFAULT_CLASS_ID,
    ]);
    expect(result.result.current.failedClassIds).toEqual([OTHER_CLASS_ID]);
    const survivingEntries = lastPostAnalysisCall()[1];
    expect(survivingEntries.map((entry) => entry.classFull.classId)).toEqual([DEFAULT_CLASS_ID]);
    // The surviving entry carries a real averaging result, so this cannot pass
    // through the null-averaging missing-payload path.
    expect(survivingEntries[0].averagingResult.perClass).toBeDefined();
  });

  it('drops a de-selected class from the committed selection and its entry', async () => {
    mockWarmupDatasetsReady();
    installClassQueries(
      new Map([
        [DEFAULT_CLASS_ID, createClassFull()],
        [OTHER_CLASS_ID, createClassFull({ classId: OTHER_CLASS_ID, className: 'Other Class' })],
      ])
    );
    installAnalysisDoubles();

    const result = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectClassesAndDefinition(result, [DEFAULT_CLASS_ID, OTHER_CLASS_ID]);
    expect(lastPostAnalysisCall()[3]).toEqual([DEFAULT_CLASS_ID, OTHER_CLASS_ID]);

    await act(async () => {
      result.result.current.selectClasses([OTHER_CLASS_ID]);
    });

    // Scenario guard: the de-selected class's document is gone from the loaded set.
    expect(result.result.current.classDocuments.map(({ classId }) => classId)).toEqual([
      OTHER_CLASS_ID,
    ]);
    const [, entries, , committedClassIds] = lastPostAnalysisCall();
    expect(committedClassIds).toEqual([OTHER_CLASS_ID]);
    expect(entries.map((entry) => entry.classFull.classId)).toEqual([OTHER_CLASS_ID]);
  });
});

/** Tests preview-query assembly, refresh, and cascade behaviour of the Heatmaps hook. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { replaceEqualDeep, type QueryClient } from '@tanstack/react-query';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import '@/test/abClass/postAnalysisHookMockSetup';
import { useHeatmapsPageData } from './useHeatmapsPageData';
import type { ClassHeatmapProjection } from '@/services/dataAnalysis/heatmapAdapter.merged';
import {
  DEFAULT_CLASS_ID,
  createAssignmentDefinitionPartials,
  createAveragingResult,
  createClassFull,
  createClassPartials,
  createDatasetState,
  createMockQueryResult,
  createTestWrapper,
} from '@/test/heatmapsPageDataFixtures';
import {
  createHeatmapMergedResult as createMergedResult,
  createTestQueryClient,
} from '@/test/dataAnalysis/heatmapFixtures';
import { createReadyHeatmapsDatasetResult } from '@/test/taskHeatmap/hookMockFactories';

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

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, useQuery: mockUseQuery, useQueries: mockUseQueries };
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

vi.mock('./assembleMergedPreviewData', () => {
  return {
    assembleMergedPreviewData: mockAssembleMergedPreviewData,
  };
});

/**
 * Installs the dynamic query mock, including React Query's combine callback.
 *
 * @remarks
 * Mirrors production `useQueries`: one `useQuery` result per supplied query
 * option, then the hook's `combine` output — stabilised with `replaceEqualDeep`
 * against the previous output for the same query-key list, as React Query's
 * `QueriesObserver` does. Without that stabilisation the combined payload would
 * be a fresh object every render and the assembly memo (keyed on the deferred
 * preview results) would re-run on every deferred render. Because both the
 * class and the preview families run through `useQueries`, the per-key routing
 * lives in the `useQuery` double each test installs.
 */
function installUseQueriesMock(): void {
  const previousCombinedByQueryKeys = new Map<string, unknown>();
  mockUseQueries.mockImplementation(
    (options: {
      queries: ReadonlyArray<{ queryKey: unknown }>;
      combine?: (results: ReadonlyArray<unknown>) => unknown;
    }) => {
      const results = options.queries.map((query) => mockUseQuery(query));
      if (typeof options.combine !== 'function') {
        return results;
      }
      const combined = options.combine(results);
      const queryKeys = options.queries
        // An unconfigured options double returns undefined; pass it through
        // (as the previous wiring did) rather than crashing on the site key.
        .map((query) => JSON.stringify(query?.queryKey ?? null))
        .join('|');
      const stableCombined = replaceEqualDeep(previousCombinedByQueryKeys.get(queryKeys), combined);
      previousCombinedByQueryKeys.set(queryKeys, stableCombined);
      return stableCombined;
    }
  );
}

let queryClient: QueryClient;
let wrapper: ReturnType<typeof createTestWrapper>;

beforeEach(() => {
  queryClient = createTestQueryClient();
  wrapper = createTestWrapper(queryClient);
  installUseQueriesMock();
});

afterEach(() => {
  vi.resetAllMocks();
});

/** Configures both selector datasets as trustworthily ready. */
function mockWarmupDatasetsReady(): void {
  mockUsePageDataset.mockImplementation((datasetKey: StartupWarmupDatasetKey) =>
    createReadyHeatmapsDatasetResult(datasetKey)
  );
}

describe('useHeatmapsPageData — preview queries and status map', () => {
  it('reuses merged preview assembly while its ready inputs remain unchanged', async () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockGetAssignmentQueryOptions.mockReturnValue({ queryKey: ['assignment', 'a1'] });
    // Per-key query doubles: each key resolves to one stable result object, so
    // the combined preview payload stays deep-equal (and via the harness's
    // replaceEqualDeep cache referentially stable) while the reads are unchanged.
    const classResult = createMockQueryResult<ClassFull | null>({ data: createClassFull() });
    let previewResult = createMockQueryResult<ClassFull | null>({ data: null });
    mockUseQuery.mockImplementation((options: { queryKey: ReadonlyArray<unknown> }) =>
      options.queryKey[0] === 'abClass' ? classResult : previewResult
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());

    const { result, rerender } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    act(() => result.current.changeDefinitions(['def1']));
    expect(mockAssembleMergedPreviewData).toHaveBeenCalledTimes(1);

    rerender();

    expect(mockAssembleMergedPreviewData).toHaveBeenCalledTimes(1);

    // Replacing the selected assignment's read with a fresh payload changes the
    // deferred preview results' identity, so the assembly re-runs exactly once.
    // The deferred render only flushes inside an async act boundary (a bare
    // rerender settles the urgent render alone).
    previewResult = createMockQueryResult<ClassFull | null>({ data: createClassFull() });
    mockAssembleMergedPreviewData.mockClear();
    await act(async () => {
      rerender();
    });
    expect(mockAssembleMergedPreviewData).toHaveBeenCalledTimes(1);
  });

  it('creates one assignment query per selected assignment only', () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockUseQuery.mockReturnValue(
      createMockQueryResult<ClassFull | null>({ data: createClassFull() })
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    act(() => result.current.changeDefinitions(['def1', 'def2']));
    const queriedIds = mockGetAssignmentQueryOptions.mock.calls.map((call) => call[1]);
    expect(queriedIds).toContain('a1');
    expect(queriedIds).toContain('a2');
    expect(mockGetAssignmentQueryOptions).toHaveBeenCalledWith(DEFAULT_CLASS_ID, 'a1');
    expect(mockGetAssignmentQueryOptions).toHaveBeenCalledWith(DEFAULT_CLASS_ID, 'a2');
  });

  it('assembles status entries for every selected duplicate-definition task instance', () => {
    const duplicateClassFull = createClassFull({
      assignments: [
        {
          assignmentId: 'a1',
          assignmentDefinitionKey: 'def1',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
        {
          assignmentId: 'a3',
          assignmentDefinitionKey: 'def1',
          updatedAt: '2025-02-01T00:00:00.000Z',
        },
      ] as unknown as ClassFull['assignments'],
    });
    // The delivered per-class adapter deduplicates a repeated definition's
    // columns by taskKey (identity from the first instance in class order),
    // so the mocked adapter output models that shape: two source-assignment
    // entries, one column set. The corpus commits no analysis outputs, so the
    // projection stays hand-built.
    const duplicateProjection: ClassHeatmapProjection = {
      classId: DEFAULT_CLASS_ID,
      className: 'Test Class 7A',
      sourceAssignments: [
        { assignmentId: 'a1', definitionKey: 'def1', assignmentName: 'Title def1' },
        { assignmentId: 'a3', definitionKey: 'def1', assignmentName: 'Title def1' },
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
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockGetAssignmentQueryOptions.mockImplementation((classId: string, assignmentId: string) => {
      return {
        queryKey: ['assignment', classId, assignmentId],
      };
    });
    mockUseQuery.mockReturnValue(
      createMockQueryResult<ClassFull | null>({ data: duplicateClassFull })
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(duplicateProjection);
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    // One selected definition expands to every matching instance in the loaded
    // class: selecting `def1` once drives both duplicate-definition instances.
    act(() => result.current.changeDefinitions(['def1']));
    expect(result.current.mergedPreview).not.toBeNull();
    expect(mockAssembleMergedPreviewData).toHaveBeenCalledTimes(1);
    const [inputs, columnOrder] = mockAssembleMergedPreviewData.mock.calls[0] as [
      ReadonlyArray<{ assignmentId: string }>,
      ReadonlyArray<{ taskKey: string; assignmentId: string }>,
    ];
    // The assembly receives a preview input for every selected instance even
    // though the repeated definition's columns are deduplicated by taskKey —
    // its column status aggregates across the contributing instances.
    expect(inputs.map((input) => input.assignmentId)).toEqual(['a1', 'a3']);
    expect(columnOrder.map((column) => column.assignmentId)).toEqual(['a1']);
    expect(columnOrder.filter((column) => column.taskKey === 'def1::tA')).toHaveLength(
      duplicateProjection.taskColumns.length
    );
  });
});

describe('useHeatmapsPageData — refresh', () => {
  it('refetches class, dataset, and selected assignment queries without unmounting data', () => {
    const classRefetch = vi.fn();
    const adpRefetch = vi.fn();
    const assignmentRefetches = new Map([
      ['a1', vi.fn()],
      ['a2', vi.fn()],
    ]);
    mockUsePageDataset.mockImplementation((datasetKey: StartupWarmupDatasetKey) => {
      return {
        query: {
          ...createMockQueryResult<unknown>({
            data:
              datasetKey === 'classPartials'
                ? createClassPartials()
                : createAssignmentDefinitionPartials(),
          }),
          ...(datasetKey !== 'classPartials' && { refetch: adpRefetch }),
        },
        datasetState: createDatasetState(),
      };
    });
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockGetAssignmentQueryOptions.mockImplementation((_classId: string, assignmentId: string) => {
      return {
        queryKey: ['assignment', assignmentId],
      };
    });
    mockUseQuery.mockImplementation((options: { queryKey: unknown[] }) => {
      if (options.queryKey[0] === 'abClass') {
        return createMockQueryResult<ClassFull | null>({
          data: createClassFull(),
          refetch: classRefetch,
        });
      }
      const refetch = assignmentRefetches.get(String(options.queryKey[1])) ?? vi.fn();
      return createMockQueryResult<ClassFull | null>({ data: null, refetch });
    });
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    act(() => result.current.changeDefinitions(['def1', 'def2']));
    classRefetch.mockClear();
    adpRefetch.mockClear();
    assignmentRefetches.forEach((refetch) => refetch.mockClear());
    const mergedBefore = result.current.mergedResult;
    const selectionBefore = result.current.selection;
    act(() => result.current.refetch());
    expect(classRefetch).toHaveBeenCalledTimes(1);
    expect(adpRefetch).toHaveBeenCalledTimes(1);
    assignmentRefetches.forEach((refetch) => expect(refetch).toHaveBeenCalledTimes(1));
    expect(result.current.mergedResult).toBe(mergedBefore);
    expect(result.current.selection).toBe(selectionBefore);
    expect(result.current.isRefreshing).toBeDefined();
  });
});

describe('useHeatmapsPageData — class change clears cascade', () => {
  it('clearing all classes atomically clears topics and definitions via the reducer', () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockUseQuery.mockReturnValue(
      createMockQueryResult<ClassFull | null>({ data: createClassFull() })
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    act(() => result.current.changeTopics(['algebra']));
    act(() => result.current.changeDefinitions(['def1']));
    expect(result.current.selection.definitionKeys).toEqual(['def1']);
    act(() => result.current.selectClasses([]));
    expect(result.current.selection.classIds).toEqual([]);
    expect(result.current.selection.topicKeys).toEqual([]);
    expect(result.current.selection.definitionKeys).toEqual([]);
  });
});

describe('useHeatmapsPageData — isRefreshing real derivation', () => {
  it('reports refreshing while class query is fetching', () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockUseQuery.mockImplementation((options: { queryKey: unknown[] }) => {
      return createMockQueryResult<ClassFull | null>(
        options.queryKey[0] === 'abClass'
          ? { data: createClassFull(), isPending: true }
          : { data: null }
      );
    });
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    expect(result.current.isRefreshing).toBe(true);
  });

  it('reports refreshing while ADP dataset query is fetching', () => {
    mockUsePageDataset.mockImplementation((datasetKey: StartupWarmupDatasetKey) => {
      return {
        query: createMockQueryResult<unknown>({
          data:
            datasetKey === 'classPartials'
              ? createClassPartials()
              : createAssignmentDefinitionPartials(),
          isPending: datasetKey !== 'classPartials',
        }),
        datasetState: createDatasetState(),
      };
    });
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockUseQuery.mockReturnValue(
      createMockQueryResult<ClassFull | null>({ data: createClassFull() })
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    expect(result.current.isRefreshing).toBe(true);
  });

  it('reports refreshing while a selected-assignment preview query is fetching', () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockGetAssignmentQueryOptions.mockImplementation((_classId: string, assignmentId: string) => {
      return {
        queryKey: ['assignment', assignmentId],
      };
    });
    mockUseQuery.mockImplementation((options: { queryKey: unknown[] }) => {
      return createMockQueryResult<ClassFull | null>(
        options.queryKey[0] === 'abClass'
          ? { data: createClassFull() }
          : { data: null, isPending: true }
      );
    });
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    act(() => result.current.changeDefinitions(['def1']));
    expect(result.current.isRefreshing).toBe(true);
  });

  it('reports not refreshing when no owned query is fetching', () => {
    mockWarmupDatasetsReady();
    mockGetABClassQueryOptions.mockReturnValue({ queryKey: ['abClass', DEFAULT_CLASS_ID] });
    mockUseQuery.mockImplementation((options: { queryKey: unknown[] }) => {
      return createMockQueryResult<ClassFull | null>({
        data: options.queryKey[0] === 'abClass' ? createClassFull() : null,
      });
    });
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });
    act(() => result.current.selectClasses([DEFAULT_CLASS_ID]));
    expect(result.current.isRefreshing).toBe(false);
  });
});

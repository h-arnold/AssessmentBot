/**
 * Multi-class preview-input coverage for the Heatmaps orchestration hook.
 *
 * @remarks
 * The merged result's task columns span every analysed class, so the facade
 * must feed `assembleMergedPreviewData` one preview input per analysed class's
 * expanded instance assignment IDs, not only the first analysed class's. These
 * cases run the real `assembleMergedPreviewData` (the shared
 * `useHeatmapsPageData.mockSetup` replaces it, so this spec keeps its own
 * local doubles for the lower-level seams) and drive the boundary case: a task
 * column that first appears in the second analysed class, whose instance ID
 * has no counterpart in the first class's expansion.
 *
 * The doubles' fixture constants, projection builders, installers and shared
 * assertions live in `mergedPreviewAssemblyTestSupport`; this spec registers
 * the doubles and passes them to the support module's installers.
 */

import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import '@/test/abClass/postAnalysisHookMockSetup';
import {
  createClassDocument,
  expectMergedResultSpansBothClasses,
  expectPreviewStatusCoversBothColumns,
  installAnalysisDoubles,
  installQueryDoubles,
  installWarmupDatasets,
  renderSharedDefinitionStatusCase,
  FIRST_CLASS_ID,
  SECOND_CLASS_ID,
  SHARED_DEFINITION_KEY,
  SECOND_ONLY_DEFINITION_KEY,
  FIRST_CLASS_INSTANCE_ID,
  SECOND_CLASS_DEF1_INSTANCE_ID,
  SECOND_CLASS_DEF3_INSTANCE_ID,
  SHARED_TASK_KEY,
  type MergedPreviewAssemblyMockHandles,
  type MockClassDocumentState,
  type MockPreviewQueryState,
} from '@/test/taskHeatmap/mergedPreviewAssemblyTestSupport';
import { createTestQueryClient } from '@/test/dataAnalysis/heatmapFixtures';
import { createTestWrapper } from '@/test/heatmapsPageDataFixtures';
import { useHeatmapsPageData } from './useHeatmapsPageData';

const {
  mockUseQuery,
  mockUseQueries,
  mockUsePageDataset,
  mockGetABClassQueryOptions,
  mockGetAssignmentQueryOptions,
  mockAnalyse,
  mockAdaptMergedHeatmap,
} = vi.hoisted(() => {
  return {
    mockUseQuery: vi.fn(),
    mockUseQueries: vi.fn(),
    mockUsePageDataset: vi.fn(),
    mockGetABClassQueryOptions: vi.fn(),
    mockGetAssignmentQueryOptions: vi.fn(),
    mockAnalyse: vi.fn(),
    mockAdaptMergedHeatmap: vi.fn(),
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
    DataAnalysisService: vi.fn().mockImplementation(function mockDataAnalysisService() {
      return { analyse: mockAnalyse };
    }),
  };
});

vi.mock('@/services/dataAnalysis/heatmapAdapter.merged', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, adaptMetricsToMergedHeatmap: mockAdaptMergedHeatmap };
});

/** The hoisted doubles passed to the shared test-support installers. */
const doubles: MergedPreviewAssemblyMockHandles = {
  mockUseQuery,
  mockUseQueries,
  mockUsePageDataset,
  mockGetABClassQueryOptions,
  mockGetAssignmentQueryOptions,
  mockAnalyse,
  mockAdaptMergedHeatmap,
};

describe('useHeatmapsPageData multi-class merged preview assembly', () => {
  it('covers both analysed classes in the real preview assembly when a column first appears in the second class', async () => {
    const firstClassFull = createClassDocument(FIRST_CLASS_ID, [
      { assignmentId: FIRST_CLASS_INSTANCE_ID, definitionKey: SHARED_DEFINITION_KEY },
    ]);
    const secondClassFull = createClassDocument(SECOND_CLASS_ID, [
      { assignmentId: SECOND_CLASS_DEF1_INSTANCE_ID, definitionKey: SHARED_DEFINITION_KEY },
      { assignmentId: SECOND_CLASS_DEF3_INSTANCE_ID, definitionKey: SECOND_ONLY_DEFINITION_KEY },
    ]);
    const classStates = new Map<string, MockClassDocumentState>([
      [FIRST_CLASS_ID, { data: firstClassFull }],
      [SECOND_CLASS_ID, { data: secondClassFull }],
    ]);

    installWarmupDatasets(doubles);
    installQueryDoubles(doubles, classStates);
    installAnalysisDoubles(doubles);

    const wrapper = createTestWrapper(createTestQueryClient());
    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([FIRST_CLASS_ID, SECOND_CLASS_ID]);
    });
    act(() => {
      result.current.changeDefinitions([SHARED_DEFINITION_KEY, SECOND_ONLY_DEFINITION_KEY]);
    });
    // The merged-preview assembly keys on the deferred pipeline inputs, so the
    // deferred render must settle before the surface state is asserted.
    await act(async () => {});

    // Every merged column has a preview input, so the real assembly neither
    // threw nor left the surface blocking.
    expect(result.current.surfaceState.status).toBe('ready');
    expect(result.current.mergedPreview).not.toBeNull();
    expectMergedResultSpansBothClasses(result.current.mergedResult);
    expectPreviewStatusCoversBothColumns(result.current.mergedPreview?.previewStatusByTaskKey);
  });

  it.each([
    {
      label: 'errored',
      previewState: { isError: true },
      expected: { isLoading: false, hasError: true },
    },
    {
      label: 'pending',
      previewState: { isPending: true },
      expected: { isLoading: true, hasError: false },
    },
  ])(
    'aggregates the deduplicated shared-definition column status when the second class instance preview read is $label',
    async ({ previewState, expected }) => {
      const { surfaceState, mergedResult, mergedPreview } = await renderSharedDefinitionStatusCase(
        doubles,
        new Map<string, MockPreviewQueryState>([[SECOND_CLASS_DEF1_INSTANCE_ID, previewState]])
      );

      // A preview-read failure or pending load never blocks the surface; it
      // surfaces through the status map, aggregated over EVERY instance of the
      // shared definition.
      expect(surfaceState.status).toBe('ready');
      expect(mergedPreview).not.toBeNull();
      // The shared taskKey is deduplicated to one column attributed to the first
      // class's instance, while both instances issue their own preview query.
      expect(mergedResult?.taskColumns.map((column) => column.assignmentId)).toEqual([
        FIRST_CLASS_INSTANCE_ID,
      ]);
      expect(mergedResult?.sourceAssignments.map((entry) => entry.assignmentId)).toEqual([
        FIRST_CLASS_INSTANCE_ID,
        SECOND_CLASS_DEF1_INSTANCE_ID,
      ]);
      expect(mockGetAssignmentQueryOptions).toHaveBeenCalledWith(
        FIRST_CLASS_ID,
        FIRST_CLASS_INSTANCE_ID
      );
      expect(mockGetAssignmentQueryOptions).toHaveBeenCalledWith(
        SECOND_CLASS_ID,
        SECOND_CLASS_DEF1_INSTANCE_ID
      );

      expect(mergedPreview?.previewStatusByTaskKey.get(SHARED_TASK_KEY)).toEqual(expected);
    }
  );
});

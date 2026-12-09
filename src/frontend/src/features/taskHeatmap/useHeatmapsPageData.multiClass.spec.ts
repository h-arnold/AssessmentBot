/**
 * Per-class query orchestration across selected classes for the Heatmaps
 * orchestration hook.
 *
 * @remarks
 * Covers the multi-class facade fields on `HeatmapsPageData`: one `getABClass`
 * query per selected class, `classDocuments` listed in selected-class order,
 * `loadedClassIds` / `failedClassIds` keyed on whether a query currently holds a
 * document (cached data retained across a rejected refetch stays loaded), and
 * `deferredClassIds` reported separately from the loaded and failed sets. Also
 * pins the definition expansion spanning every loaded class, ordered by
 * definition click order first, and the per-class analysis delegation feeding
 * the multi-class merged result. Mock registrations come from the shared
 * `useHeatmapsPageData.mockSetup` module; each class's query settles
 * independently through per-key query doubles.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
import { useHeatmapsPageData } from './useHeatmapsPageData';
import {
  createHeatmapsPageDataHarness,
  heatmapsPageDataMocks,
  mockWarmupDatasetsReady,
} from '@/test/taskHeatmap/useHeatmapsPageDataSpecMocks';
import {
  DEFAULT_CLASS_ID,
  createAveragingResult,
  createAssignmentDefinitionPartials,
  createClassFull,
  createDatasetState,
  createMockQueryResult,
} from '@/test/heatmapsPageDataFixtures';
import { createAssignmentPartial } from '@/test/dataAnalysis/fixtures';
import {
  createClassProjectionFor,
  createHeatmapDefinitionPartial,
  createHeatmapMergedResult as createMergedResult,
  PROJECTION_STUDENT_ID,
} from '@/test/dataAnalysis/heatmapFixtures';
import { createReadyHeatmapsDatasetResult } from '@/test/taskHeatmap/hookMockFactories';
import { TWO_CLASS_ANALYSE_CALLS } from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';

const {
  mockUseQuery,
  mockGetABClassQueryOptions,
  mockGetAssignmentQueryOptions,
  mockAnalyse,
  mockAdaptMergedHeatmap,
} = heatmapsPageDataMocks;

/** A second class ID for the multi-class class-query cases. */
const SECOND_CLASS_ID = 'class-second-456';

/**
 * A third definition partial whose topic the default definitions do not have.
 *
 * @remarks The default warm-up partials (def1, def2) share one topic, so a
 * class holding only them cannot make the topic union observable; the
 * class-query cases below give def3 to the second class alone.
 */
const THIRD_DEFINITION_PARTIAL: AssignmentDefinitionPartialsResponse[number] = {
  ...createHeatmapDefinitionPartial({
    definitionKey: 'def3',
    primaryTitle: 'Title def3',
    taskId: 'tC',
    taskTitle: 'Task C',
  }),
  primaryTopicKey: 'geometry',
  primaryTopic: 'Geometry',
};

let wrapper: ReturnType<typeof createHeatmapsPageDataHarness>['wrapper'];

beforeEach(() => {
  ({ wrapper } = createHeatmapsPageDataHarness());
});

afterEach(() => {
  vi.resetAllMocks();
});

/** Per-class document state installed on the mocked class queries. */
type MockClassDocumentState = Readonly<{
  /** The class document, or null when the read settled without one. */
  data?: ClassFull | null;
  /** Whether the class read settled as rejected. */
  isError?: boolean;
  /** Whether the class read is still pending. */
  isPending?: boolean;
}>;

/**
 * Install the warm-up datasets with the third definition added to the
 * definition partials.
 *
 * @remarks Otherwise identical to `mockWarmupDatasetsReady`: the extra partial
 * lets a class holding `def3` widen both option lists, which the default
 * two-definition registry (one shared topic) cannot express.
 *
 * @returns {void}
 */
function mockWarmupDatasetsReadyWithThirdDefinition(): void {
  heatmapsPageDataMocks.mockUsePageDataset.mockImplementation(
    (datasetKey: StartupWarmupDatasetKey) => {
      if (datasetKey === 'assignmentDefinitionPartials') {
        const partialsWithThirdDefinition: AssignmentDefinitionPartialsResponse = [
          ...createAssignmentDefinitionPartials(),
          THIRD_DEFINITION_PARTIAL,
        ];
        return {
          query: createMockQueryResult({ data: partialsWithThirdDefinition }),
          datasetState: createDatasetState(),
        };
      }
      return createReadyHeatmapsDatasetResult(datasetKey);
    }
  );
}

/**
 * Install class and assignment query doubles that resolve by query key.
 *
 * @remarks Mirrors the per-key resolution of the shared deferred-selection
 * harness: each selected class's query settles independently (loaded, rejected
 * or pending) while the preview queries stay pending with no data, so the
 * multi-class cases can drive each class's settlement separately.
 *
 * @param {Map<string, MockClassDocumentState>} classStates - Class document
 *   state by class ID; a queried class without an entry stays pending.
 * @returns {void}
 */
function installMultiClassQueries(classStates: Map<string, MockClassDocumentState>): void {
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
  mockUseQuery.mockImplementation((options: { queryKey: ReadonlyArray<unknown> }) => {
    const [family, identifier] = options.queryKey;
    if (family !== 'abClass') {
      return createMockQueryResult<ClassFull | null>({ isPending: true });
    }
    const state = classStates.get(String(identifier));
    if (state === undefined) {
      return createMockQueryResult<ClassFull | null>({ isPending: true });
    }
    return createMockQueryResult<ClassFull | null>({
      data: state.data ?? null,
      isError: state.isError,
      isPending: state.isPending,
    });
  });
}

/**
 * Collect a mock's distinct calls in first-call order.
 *
 * @remarks The hook rebuilds its query options on every render, so the same
 * arguments are requested repeatedly; first-call order is the order the hook
 * first requested them in.
 *
 * @param {ReadonlyArray<ReadonlyArray<unknown>>} calls - The mock's recorded calls.
 * @returns {ReadonlyArray<readonly unknown[]>} One entry per distinct argument
 *   list, in first-call order.
 */
function distinctMockCalls(
  calls: ReadonlyArray<ReadonlyArray<unknown>>
): ReadonlyArray<readonly unknown[]> {
  const seen = new Set<string>();
  const distinct: Array<ReadonlyArray<unknown>> = [];
  for (const call of calls) {
    const callKey = JSON.stringify(call);
    if (seen.has(callKey)) {
      continue;
    }
    seen.add(callKey);
    distinct.push(call);
  }
  return distinct;
}

describe('useHeatmapsPageData — per-class queries across selected classes', () => {
  it('fetches every selected class, lists documents in selection order and unions options', () => {
    mockWarmupDatasetsReadyWithThirdDefinition();
    const firstClassFull = createClassFull();
    const secondClassFull = createClassFull({
      classId: SECOND_CLASS_ID,
      assignments: [
        createAssignmentPartial({ assignmentId: 'b1', definitionKey: 'def1', submissions: [] }),
        createAssignmentPartial({ assignmentId: 'b3', definitionKey: 'def3', submissions: [] }),
      ],
    });
    installMultiClassQueries(
      new Map<string, MockClassDocumentState>([
        [DEFAULT_CLASS_ID, { data: firstClassFull }],
        [SECOND_CLASS_ID, { data: secondClassFull }],
      ])
    );

    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    });

    expect(distinctMockCalls(mockGetABClassQueryOptions.mock.calls)).toEqual([
      [DEFAULT_CLASS_ID],
      [SECOND_CLASS_ID],
    ]);
    expect(result.current.classDocuments).toEqual([
      { classId: DEFAULT_CLASS_ID, classFull: firstClassFull },
      { classId: SECOND_CLASS_ID, classFull: secondClassFull },
    ]);
    expect(result.current.loadedClassIds).toEqual([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);

    // The option lists union across both loaded classes: the second class's
    // def3 (absent from the first class) contributes its own topic, and the
    // def1 instance the classes share is not duplicated.
    expect(result.current.topicOptions).toEqual([
      { value: 'algebra', label: 'Algebra' },
      { value: 'geometry', label: 'Geometry' },
    ]);
    expect(result.current.definitionOptions).toEqual([
      { value: 'def1', label: 'Title def1' },
      { value: 'def2', label: 'Title def2' },
      { value: 'def3', label: 'Title def3' },
    ]);
  });

  it('reports settled-failed classes without documents and keeps a cached document loaded', () => {
    mockWarmupDatasetsReady();
    const classStates = new Map<string, MockClassDocumentState>([
      [DEFAULT_CLASS_ID, { data: null, isError: true }],
      [SECOND_CLASS_ID, { data: null, isError: true }],
    ]);
    installMultiClassQueries(classStates);

    const { result, rerender } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    });

    // Both selected classes settled rejected with no document.
    expect(result.current.classDocuments).toEqual([]);
    expect(result.current.loadedClassIds).toEqual([]);
    expect(result.current.failedClassIds).toEqual([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);

    // A refetch rejection that retains its cached document keeps the class
    // loaded: only the class settled with no document is reported failed.
    classStates.set(DEFAULT_CLASS_ID, { data: createClassFull(), isError: true });
    act(() => {
      rerender();
    });

    expect(result.current.loadedClassIds).toEqual([DEFAULT_CLASS_ID]);
    expect(result.current.failedClassIds).toEqual([SECOND_CLASS_ID]);
  });

  it('expands definitions to instances in both loaded classes in click order', () => {
    mockWarmupDatasetsReady();
    const secondClassFull = createClassFull({
      classId: SECOND_CLASS_ID,
      assignments: [
        createAssignmentPartial({ assignmentId: 'b1', definitionKey: 'def1', submissions: [] }),
        createAssignmentPartial({ assignmentId: 'b2', definitionKey: 'def2', submissions: [] }),
      ],
    });
    installMultiClassQueries(
      new Map<string, MockClassDocumentState>([
        [DEFAULT_CLASS_ID, { data: createClassFull() }],
        [SECOND_CLASS_ID, { data: secondClassFull }],
      ])
    );
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockReturnValue(createMergedResult());

    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    });
    act(() => {
      result.current.changeDefinitions(['def2', 'def1']);
    });

    expect(distinctMockCalls(mockGetAssignmentQueryOptions.mock.calls)).toEqual([
      [DEFAULT_CLASS_ID, 'a2'],
      [SECOND_CLASS_ID, 'b2'],
      [DEFAULT_CLASS_ID, 'a1'],
      [SECOND_CLASS_ID, 'b1'],
    ]);
  });

  it('separates loaded documents, failed classes and the deferred class selection', () => {
    mockWarmupDatasetsReady();
    const secondClassFull = createClassFull({ classId: SECOND_CLASS_ID });
    const classStates = new Map<string, MockClassDocumentState>([
      [DEFAULT_CLASS_ID, { data: null, isError: true }],
      [SECOND_CLASS_ID, { isPending: true }],
    ]);
    installMultiClassQueries(classStates);

    const { result, rerender } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    });

    // One class settled rejected with no document while the other still loads.
    expect(result.current.classDocuments).toEqual([]);
    expect(result.current.loadedClassIds).toEqual([]);
    expect(result.current.failedClassIds).toEqual([DEFAULT_CLASS_ID]);
    expect(result.current.deferredClassIds).toEqual([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);

    classStates.set(SECOND_CLASS_ID, { data: secondClassFull });
    act(() => {
      rerender();
    });

    // The loaded document is listed in selected-class order; the failed class
    // stays only in failedClassIds and the deferred selection names both.
    expect(result.current.classDocuments).toEqual([
      { classId: SECOND_CLASS_ID, classFull: secondClassFull },
    ]);
    expect(result.current.loadedClassIds).toEqual([SECOND_CLASS_ID]);
    expect(result.current.failedClassIds).toEqual([DEFAULT_CLASS_ID]);
    expect(result.current.deferredClassIds).toEqual([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
  });
});

// ===========================================================================
// Per-class analysis delegation and multi-class merge
// ===========================================================================

describe('useHeatmapsPageData — per-class analysis delegation and multi-class merge', () => {
  it('analyses each selected class once and renders the multi-class merged result', () => {
    mockWarmupDatasetsReady();
    const firstClassFull = createClassFull();
    const secondClassFull = createClassFull({ classId: SECOND_CLASS_ID });
    installMultiClassQueries(
      new Map<string, MockClassDocumentState>([
        [DEFAULT_CLASS_ID, { data: firstClassFull }],
        [SECOND_CLASS_ID, { data: secondClassFull }],
      ])
    );
    const firstAveragingResult = createAveragingResult();
    const secondAveragingResult = createAveragingResult();
    mockAnalyse.mockImplementation((input: { filter: { classIds: readonly string[] } }) => {
      const isFirstClass = input.filter.classIds[0] === DEFAULT_CLASS_ID;
      return [isFirstClass ? firstAveragingResult : secondAveragingResult];
    });
    mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) =>
      createClassProjectionFor(classFull.classId)
    );

    const { result } = renderHook(() => useHeatmapsPageData(), { wrapper });

    act(() => {
      result.current.selectClasses([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    });
    act(() => {
      result.current.changeDefinitions(['def1']);
    });

    // Per-class delegation: one analyse call per selected class, each with a
    // one-class `classes` array and a one-class `classIds` filter.
    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    expect(mockAnalyse.mock.calls[0][0]).toMatchObject({
      filter: { classIds: [DEFAULT_CLASS_ID], analysisMode: 'absolute' },
    });
    expect(mockAnalyse.mock.calls[1][0]).toMatchObject({
      filter: { classIds: [SECOND_CLASS_ID], analysisMode: 'absolute' },
    });
    expect(mockAdaptMergedHeatmap).toHaveBeenCalledWith(
      firstAveragingResult,
      firstClassFull,
      ['a1'],
      expect.anything()
    );
    // Multi-class render path: the table consumes the merged result built from
    // BOTH analysed classes' projections, not only the first class's.
    const merged = result.current.mergedResult;
    expect(merged).not.toBeNull();
    expect(merged?.classIds).toEqual([DEFAULT_CLASS_ID, SECOND_CLASS_ID]);
    expect(merged?.selectedClassCount).toBe(TWO_CLASS_ANALYSE_CALLS);
    expect(merged?.sourceAssignments.map((entry) => entry.classId)).toEqual([
      DEFAULT_CLASS_ID,
      SECOND_CLASS_ID,
    ]);
    expect(merged?.rows.map((row) => row.rowKey)).toEqual([
      `${DEFAULT_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
      `${SECOND_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
    ]);
    // The first analysed entry still feeds the transitional `analyserResult`
    // until Section 9's multi-class post-analysis wrapper replaces it.
    expect(result.current.analyserResult).toBe(firstAveragingResult);
  });
});

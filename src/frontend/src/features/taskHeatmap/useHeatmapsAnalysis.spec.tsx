/**
 * Tests for the per-class analysis stage hook (`useHeatmapsAnalysis`).
 *
 * The cases pin the multi-class analysis contract on the hook's public seam:
 * one shaped `analyse()` call per loaded selected class in the deferred set,
 * zero-instance classes skipped without an `analyse()` call, `analysis` and
 * `projection` failures isolated to their own class, refetch rejections with
 * retained cache data excluded as `load` failures, stale loaded classes
 * outside the deferred set left unanalysed, and analysed entries listed in
 * selected-class order. The synthesised no-document `load` exclusion is pinned
 * to log exactly once from `useHeatmapsAnalysis.analyseDeferredClasses`, while
 * a rejected read emits nothing from that context (the transport owns that
 * diagnostic). Service, merged-adapter and logger doubles are
 * registered exactly as in `heatmapsPipeline.spec.ts`, and each case uses a
 * distinct error message so the module-global `logPipelineError` dedupe never
 * suppresses a later case's assertion. Loaded class documents come from the
 * canonical synthetic `medium` profile through the shared test support; only
 * the analyser-input shape is read back per call.
 *
 * The multi-class merge throw is contained here: one merge log, `mergeError` set, `mergedResult`
 * null; nothing analysed returns both nulls without logging. The merge double delegates by default.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { useHeatmapsAnalysis } from './useHeatmapsAnalysis';
import type { HeatmapsAnalysisInputs } from './useHeatmapsAnalysis';
import {
  createClassProjectionFor,
  createTestQueryClient,
  PROJECTION_STUDENT_ID,
} from '@/test/dataAnalysis/heatmapFixtures';
import {
  createDatasetState,
  createMockQueryResult,
  createTestWrapper,
} from '@/test/heatmapsPageDataFixtures';
import {
  createAnalysisInputs,
  createAveragingResultFor,
  createLoadedClassQuery,
  createRefetchRejectedClassQuery,
  FIRST_CLASS,
  FIRST_CLASS_ID,
  mediumSelectedInstanceIds,
  SECOND_CLASS,
  SECOND_CLASS_ID,
  THIRD_CLASS,
  THIRD_CLASS_ID,
  THREE_CLASS_ANALYSE_CALLS,
  TWO_CLASS_ANALYSE_CALLS,
  ZERO_INSTANCE_CLASS,
} from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';

const { mockAnalyse, mockAdaptMergedHeatmap, mockLogFrontendError } = vi.hoisted(() => {
  return {
    mockAnalyse: vi.fn(),
    mockAdaptMergedHeatmap: vi.fn(),
    mockLogFrontendError: vi.fn(),
  };
});

const { mockMergeClassHeatmaps, mergeActual } = vi.hoisted(() => {
  return {
    mockMergeClassHeatmaps: vi.fn(),
    mergeActual: { current: undefined as unknown as (...args: unknown[]) => unknown },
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
  return {
    ...actual,
    adaptMetricsToMergedHeatmap: mockAdaptMergedHeatmap,
  };
});

vi.mock('@/services/dataAnalysis/heatmapAdapter.merged.multiClass', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  mergeActual.current = actual.mergeClassHeatmaps as (...args: unknown[]) => unknown;
  return { ...actual, mergeClassHeatmaps: mockMergeClassHeatmaps };
});

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: mockLogFrontendError,
    logFrontendEvent: vi.fn(),
  };
});

let queryClient: ReturnType<typeof createTestQueryClient>;
let wrapper: ReturnType<typeof createTestWrapper>;

beforeEach(() => {
  queryClient = createTestQueryClient();
  wrapper = createTestWrapper(queryClient);
  mockMergeClassHeatmaps.mockImplementation(mergeActual.current);
});

afterEach(() => {
  vi.resetAllMocks();
});

/** Analyser-input shape read back from the mocked `analyse` calls. */
type MockAnalyserInput = {
  filter: { classIds: readonly string[]; analysisMode: string };
  classes: ReadonlyArray<{
    classId: string;
    assignments: ReadonlyArray<{ assignmentId: string }>;
  }>;
  assignmentDefinitionPartials: unknown;
};

/**
 * Read one mocked `analyse` call's input by call index.
 *
 * @param {number} callIndex - The call to read.
 * @returns {MockAnalyserInput} The analyser input for that call.
 */
function analyserInputForCall(callIndex: number): MockAnalyserInput {
  return mockAnalyse.mock.calls[callIndex][0] as MockAnalyserInput;
}

/**
 * Install a healthy analyser/adapter pair whose outputs are keyed to the
 * analysed class, so identity assertions can tell the classes' results apart.
 *
 * @returns {void}
 */
function mockHealthyAnalysis(): void {
  mockAnalyse.mockImplementation((input: MockAnalyserInput) => {
    const averagingResult = createAveragingResultFor(input.filter.classIds[0]);
    return [averagingResult];
  });
  mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) =>
    createClassProjectionFor(classFull.classId)
  );
}

/**
 * Install the healthy analyser/adapter pair with `analyse()` throwing for one
 * class only, so the healthy class keeps its result.
 *
 * @param {string} excludedClassId - The class whose analysis throws.
 * @param {Error} analysisError - The error `analyse()` throws for that class.
 * @returns {void}
 */
function mockHealthyAnalysisWithThrowFor(excludedClassId: string, analysisError: Error): void {
  mockAnalyse.mockImplementation((input: MockAnalyserInput) => {
    if (input.filter.classIds[0] === excludedClassId) {
      throw analysisError;
    }
    return [createAveragingResultFor(input.filter.classIds[0])];
  });
  mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) =>
    createClassProjectionFor(classFull.classId)
  );
}

/**
 * Render the hook with the supplied loaded class documents in selected-class
 * order; the defaults keep every document loaded and deferred unless the
 * caller overrides the corresponding inputs.
 *
 * @param {ReadonlyArray<{classId: string, classFull: ClassFull}>} classDocuments -
 *   The loaded class documents, in selected-class order.
 * @param {Partial<HeatmapsAnalysisInputs>} [overrides] - Field overrides.
 * @returns {object} The rendered hook.
 */
function renderWithLoadedClasses(
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>,
  overrides: Partial<HeatmapsAnalysisInputs> = {}
) {
  return renderHook(
    () => {
      return useHeatmapsAnalysis(
        createAnalysisInputs({
          classIds: classDocuments.map(({ classId }) => classId),
          queryResults: classDocuments.map(({ classFull }) => createLoadedClassQuery(classFull)),
          ...overrides,
        })
      );
    },
    { wrapper }
  );
}

describe('useHeatmapsAnalysis — per-class analysis and failure isolation', () => {
  it('analyses each loaded class once, shaped to its own instances and class filter', () => {
    mockHealthyAnalysis();

    const { result } = renderWithLoadedClasses([
      { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
      { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
    ]);

    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    const firstInput = analyserInputForCall(0);
    expect(firstInput.filter).toEqual({ classIds: [FIRST_CLASS_ID], analysisMode: 'absolute' });
    expect(firstInput.classes).toHaveLength(1);
    expect(firstInput.classes[0].classId).toBe(FIRST_CLASS_ID);
    expect(firstInput.classes[0].assignments.map((assignment) => assignment.assignmentId)).toEqual(
      mediumSelectedInstanceIds(FIRST_CLASS)
    );
    const secondInput = analyserInputForCall(1);
    expect(secondInput.filter).toEqual({ classIds: [SECOND_CLASS_ID], analysisMode: 'absolute' });
    expect(secondInput.classes).toHaveLength(1);
    expect(secondInput.classes[0].classId).toBe(SECOND_CLASS_ID);
    expect(secondInput.classes[0].assignments.map((assignment) => assignment.assignmentId)).toEqual(
      mediumSelectedInstanceIds(SECOND_CLASS)
    );
    expect(result.current.exclusions).toEqual([]);
    expect(
      result.current.analysedClasses.map((entry) => {
        return {
          classFullClassId: entry.classFull.classId,
          averagingResultClassId: entry.averagingResult.classId,
        };
      })
    ).toEqual([
      { classFullClassId: FIRST_CLASS_ID, averagingResultClassId: FIRST_CLASS_ID },
      { classFullClassId: SECOND_CLASS_ID, averagingResultClassId: SECOND_CLASS_ID },
    ]);
    // The first analysed entry carries the analyser's own first result
    // object; `mergedResult` is the multi-class merge built from BOTH
    // classes' projections.
    expect(result.current.analysedClasses[0]?.averagingResult).toBe(
      mockAnalyse.mock.results[0].value[0]
    );
    const merged = result.current.mergedResult;
    expect(merged).not.toBeNull();
    expect(merged?.classIds).toEqual([FIRST_CLASS_ID, SECOND_CLASS_ID]);
    expect(merged?.selectedClassCount).toBe(TWO_CLASS_ANALYSE_CALLS);
    expect(merged?.sourceAssignments.map((entry) => entry.classId)).toEqual([
      FIRST_CLASS_ID,
      SECOND_CLASS_ID,
    ]);
    expect(merged?.rows.map((row) => row.rowKey)).toEqual([
      `${FIRST_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
      `${SECOND_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
    ]);
  });

  it('isolates an analyser throw to its own class and keeps the healthy class analysed', () => {
    const analysisError = new Error('analysis-boom-first-class');
    mockHealthyAnalysisWithThrowFor(FIRST_CLASS_ID, analysisError);
    const secondClassFull = SECOND_CLASS;

    const { result } = renderWithLoadedClasses([
      { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
      { classId: SECOND_CLASS_ID, classFull: secondClassFull },
    ]);

    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    expect(result.current.analysedClasses).toHaveLength(1);
    expect(result.current.analysedClasses[0]?.classFull).toBe(secondClassFull);
    expect(result.current.exclusions).toEqual([
      { classId: FIRST_CLASS_ID, kind: 'analysis', error: analysisError },
    ]);
  });

  it('isolates an adapter throw to its own class and keeps the healthy class analysed', () => {
    const projectionError = new Error('projection-boom-second-class');
    mockHealthyAnalysis();
    mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) => {
      if (classFull.classId === SECOND_CLASS_ID) {
        throw projectionError;
      }
      return createClassProjectionFor(classFull.classId);
    });
    const firstClassFull = FIRST_CLASS;

    const { result } = renderWithLoadedClasses([
      { classId: FIRST_CLASS_ID, classFull: firstClassFull },
      { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
    ]);

    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    expect(result.current.analysedClasses).toHaveLength(1);
    expect(result.current.analysedClasses[0]?.classFull).toBe(firstClassFull);
    expect(result.current.exclusions).toEqual([
      { classId: SECOND_CLASS_ID, kind: 'projection', error: projectionError },
    ]);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
  });

  it('skips a loaded class with no instance for any selected definition', () => {
    mockHealthyAnalysis();

    const { result } = renderWithLoadedClasses([
      { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
      { classId: SECOND_CLASS_ID, classFull: ZERO_INSTANCE_CLASS },
    ]);

    expect(mockAnalyse).toHaveBeenCalledTimes(1);
    expect(analyserInputForCall(0).filter.classIds).toEqual([FIRST_CLASS_ID]);
    expect(result.current.analysedClasses).toHaveLength(1);
    expect(result.current.analysedClasses[0]?.classFull?.classId).toBe(FIRST_CLASS_ID);
    expect(result.current.exclusions).toEqual([]);
  });

  it('excludes a class whose read rejected while retaining its cached document', () => {
    const readRejection = new Error('read-rejected-first-class');
    // The retained second class is healthy, so the case isolates the
    // refetch-rejection `load` exclusion without leaning on the pipeline's
    // nullish-analyser-response guard.
    mockHealthyAnalysis();
    const firstClassFull = FIRST_CLASS;
    const secondClassFull = SECOND_CLASS;

    const { result } = renderWithLoadedClasses(
      [
        { classId: FIRST_CLASS_ID, classFull: firstClassFull },
        { classId: SECOND_CLASS_ID, classFull: secondClassFull },
      ],
      {
        queryResults: [
          createRefetchRejectedClassQuery(firstClassFull, readRejection),
          createLoadedClassQuery(secondClassFull),
        ],
      }
    );

    expect(mockAnalyse).toHaveBeenCalledTimes(1);
    expect(analyserInputForCall(0).filter.classIds).toEqual([SECOND_CLASS_ID]);
    expect(result.current.analysedClasses[0]?.classFull).toBe(secondClassFull);
    expect(result.current.exclusions).toEqual([
      { classId: FIRST_CLASS_ID, kind: 'load', error: readRejection },
    ]);
  });

  it('logs the synthesised no-document load exclusion once from the analysis stage', () => {
    // The healthy second class keeps the wave realistic: the wave's single
    // diagnostic must come from the no-document class alone.
    mockHealthyAnalysis();

    const { result } = renderWithLoadedClasses(
      [
        { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
        { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
      ],
      {
        queryResults: [
          createMockQueryResult<ClassFull | null>({ data: null }),
          createLoadedClassQuery(SECOND_CLASS),
        ],
      }
    );

    expect(mockAnalyse).toHaveBeenCalledTimes(1);
    expect(result.current.exclusions).toHaveLength(1);
    const exclusion = result.current.exclusions[0];
    expect(exclusion?.classId).toBe(FIRST_CLASS_ID);
    expect(exclusion?.kind).toBe('load');
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
    const loggedCall = mockLogFrontendError.mock.calls[0] as [string, Error, { classId: string }];
    expect(loggedCall[0]).toBe('useHeatmapsAnalysis.analyseDeferredClasses');
    expect(loggedCall[1]).toBe(exclusion?.error);
    expect(loggedCall[2]).toEqual({ classId: FIRST_CLASS_ID });
  });

  it('does not log from the analysis stage when the read itself rejected', () => {
    // A real rejection's diagnostic is owned by the transport: the analysis
    // stage must still exclude the class but stay silent about it.
    const readRejection = new Error('log-pin-read-rejected-first-class');
    mockHealthyAnalysis();

    const { result } = renderWithLoadedClasses(
      [
        { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
        { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
      ],
      {
        queryResults: [
          createRefetchRejectedClassQuery(FIRST_CLASS, readRejection),
          createLoadedClassQuery(SECOND_CLASS),
        ],
      }
    );

    expect(result.current.exclusions).toEqual([
      { classId: FIRST_CLASS_ID, kind: 'load', error: readRejection },
    ]);
    const stageLogCalls = mockLogFrontendError.mock.calls.filter(
      (call) => call[0] === 'useHeatmapsAnalysis.analyseDeferredClasses'
    );
    expect(stageLogCalls).toHaveLength(0);
  });

  it('does not analyse a loaded class outside the deferred selection', () => {
    mockHealthyAnalysis();
    const staleClassFull = THIRD_CLASS;

    const { result } = renderWithLoadedClasses([
      { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
      { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
      { classId: THIRD_CLASS_ID, classFull: staleClassFull },
    ]);

    // The stale class is loaded but absent from the deferred set (the default
    // deferred selection names the first two classes only), so it is not
    // analysed against the new selection's definitions.
    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    expect(
      mockAnalyse.mock.calls.map((call) => (call[0] as MockAnalyserInput).filter.classIds[0])
    ).toEqual([FIRST_CLASS_ID, SECOND_CLASS_ID]);
    expect(result.current.analysedClasses).toHaveLength(TWO_CLASS_ANALYSE_CALLS);
    expect(result.current.exclusions).toEqual([]);
  });

  it('lists analysed entries in selected-class order, omitting excluded classes', () => {
    const analysisError = new Error('analysis-boom-third-ordering');
    mockHealthyAnalysisWithThrowFor(THIRD_CLASS_ID, analysisError);

    // The ordering case defers all three classes explicitly: under the default
    // deferred selection (the first two classes only) a three-call contract
    // would contradict the stale-class case's two-call contract for the same
    // default, so the fully deferred selection is the three-call basis.
    const { result } = renderWithLoadedClasses(
      [
        { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
        { classId: THIRD_CLASS_ID, classFull: THIRD_CLASS },
        { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
      ],
      { deferredClassIds: [SECOND_CLASS_ID, THIRD_CLASS_ID, FIRST_CLASS_ID] }
    );

    expect(mockAnalyse).toHaveBeenCalledTimes(THREE_CLASS_ANALYSE_CALLS);
    expect(result.current.analysedClasses.map(({ classFull }) => classFull.classId)).toEqual([
      SECOND_CLASS_ID,
      FIRST_CLASS_ID,
    ]);
    expect(result.current.exclusions).toEqual([
      { classId: THIRD_CLASS_ID, kind: 'analysis', error: analysisError },
    ]);
  });

  it('analyses nothing while the definition dataset is failed', () => {
    mockHealthyAnalysis();

    const { result } = renderWithLoadedClasses(
      [
        { classId: FIRST_CLASS_ID, classFull: FIRST_CLASS },
        { classId: SECOND_CLASS_ID, classFull: SECOND_CLASS },
      ],
      {
        adpDatasetState: createDatasetState({
          isDatasetFailed: true,
          isDatasetReady: false,
          isDatasetTrustworthy: false,
          hasTrustworthyDataset: false,
        }),
      }
    );

    expect(mockAnalyse).not.toHaveBeenCalled();
    expect(result.current.analysedClasses).toEqual([]);
    expect(result.current.exclusions).toEqual([]);
  });

  it('returns a null merged result and logs once when the multi-class merge throws', () => {
    // An uncontained merge throw fails this case at the render call: renderHook re-throws it.
    const mergeError = new Error('merge-boom-two-classes');
    mockHealthyAnalysis();
    mockMergeClassHeatmaps.mockImplementation(() => {
      throw mergeError;
    });
    const { result } = renderHook(() => useHeatmapsAnalysis(createAnalysisInputs()), { wrapper });
    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    expect(result.current.exclusions).toEqual([]);
    expect(result.current.mergedResult).toBeNull();
    expect(result.current.mergeError).toBe(mergeError);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
    const loggedCall = mockLogFrontendError.mock.calls[0] as [string, unknown, unknown];
    expect(loggedCall[0]).toBe('useHeatmapsAnalysis.mergeClassHeatmaps');
    expect(loggedCall[2]).toEqual({ classIds: [FIRST_CLASS_ID, SECOND_CLASS_ID] });
  });

  it('returns null merge outputs without logging when nothing is analysed', () => {
    // A loaded, deferred zero-instance class is skipped: the merge never runs, no log.
    const { result } = renderWithLoadedClasses([
      { classId: SECOND_CLASS_ID, classFull: ZERO_INSTANCE_CLASS },
    ]);
    expect(mockAnalyse).not.toHaveBeenCalled();
    expect(mockMergeClassHeatmaps).not.toHaveBeenCalled();
    expect(result.current.mergedResult).toBeNull();
    expect(result.current.mergeError).toBeNull();
    expect(mockLogFrontendError).not.toHaveBeenCalled();
  });
});

/**
 * Multi-class per-class error scoping at the Heatmaps facade.
 *
 * @remarks
 * Pins the surface-state contract when more than one class is
 * selected: a per-class `analysis` or `projection` exclusion must not block
 * the surface while another selected class analysed successfully. The facade
 * renders the multi-class merged result of the analysed classes' projections,
 * and the excluded class is reported through the analysis stage's exclusions
 * rather than by replacing a healthy class's table with a blocking frame.
 * The remaining multi-class surface-state contract (the all-classes-failed
 * blocking state and the sticky notification) is pinned in
 * `useHeatmapsPageData.multiClassBlockingStates.spec.tsx`.
 *
 * With exactly one class selected the blocking mapping is unchanged; that
 * carve-out stays with `useHeatmapsPageData.postAnalysis.spec.ts` (analysis
 * and adapter throws) and `useHeatmapsPageData.spec.ts` (empty analyser
 * response), so it is not duplicated here. The global stages always block,
 * even with two classes selected: the preview-assembly case pins that
 * per-class scoping does not weaken that contract, and the multi-class merge
 * throw blocks through the same `heatmapAssemblyError` branch.
 *
 * Mock registrations come from the shared `useHeatmapsPageData.mockSetup`
 * module; the ready two-class scenario is wired through the shared deferred
 * harness, and each case overrides the single double whose failure it pins.
 * The `mergeClassHeatmaps` double delegates to the real merge by default, so
 * the other cases keep exercising the true multi-class merge.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
import { useHeatmapsPageData } from './useHeatmapsPageData';
import {
  createHeatmapsPageDataHarness,
  heatmapsPageDataMocks,
} from '@/test/taskHeatmap/useHeatmapsPageDataSpecMocks';
import {
  OTHER_CLASS_ID,
  installReadyScenario,
  type AnalyserCallInput,
  type HeatmapsView,
} from '@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness';
import { DEFAULT_CLASS_ID, createAveragingResult } from '@/test/heatmapsPageDataFixtures';
import {
  createClassProjectionFor,
  PROJECTION_STUDENT_ID,
} from '@/test/dataAnalysis/heatmapFixtures';
import { TWO_CLASS_ANALYSE_CALLS } from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: vi.fn(),
    logFrontendEvent: vi.fn(),
  };
});

/** The multi-class merge's signature, for the delegating double. */
type MergeClassHeatmapsFn = (
  projections: readonly ClassHeatmapProjection[],
  selectedClassCount: number
) => MergedHeatmapResult;

const { mockMergeClassHeatmaps, mergeClassHeatmapsActual } = vi.hoisted(() => {
  return {
    mockMergeClassHeatmaps: vi.fn(),
    mergeClassHeatmapsActual: { current: undefined as unknown as MergeClassHeatmapsFn },
  };
});

vi.mock('@/services/dataAnalysis/heatmapAdapter.merged.multiClass', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  mergeClassHeatmapsActual.current = actual.mergeClassHeatmaps as MergeClassHeatmapsFn;
  return {
    ...actual,
    mergeClassHeatmaps: mockMergeClassHeatmaps,
  };
});

const { mockAnalyse, mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } =
  heatmapsPageDataMocks;

let wrapper: ReturnType<typeof createHeatmapsPageDataHarness>['wrapper'];

beforeEach(() => {
  ({ wrapper } = createHeatmapsPageDataHarness());
  // The merge double delegates to the real merge by default; only the
  // merge-throw case overrides it. Re-installed here because the afterEach
  // reset clears mock implementations.
  mockMergeClassHeatmaps.mockImplementation(mergeClassHeatmapsActual.current);
});

afterEach(() => {
  vi.resetAllMocks();
});

/**
 * Render the hook with two selected, loaded classes and one definition
 * selected, returning after the selection has settled through the deferral.
 *
 * @remarks Callers first install the ready two-class scenario
 * (`installReadyScenario`) and then override the single double whose failure
 * the case pins; this helper only renders the hook and drives the selection,
 * so the overrides cannot be clobbered by later scenario wiring.
 *
 * @returns {HeatmapsView} The rendered hook view.
 */
function renderWithTwoLoadedClasses(): HeatmapsView {
  const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
  act(() => {
    view.result.current.selectClasses([DEFAULT_CLASS_ID, OTHER_CLASS_ID]);
  });
  act(() => {
    view.result.current.changeDefinitions(['def1']);
  });
  return view;
}

describe('useHeatmapsPageData — multi-class per-class error scoping', () => {
  it('keeps the surface ready when a second class fails analysis', () => {
    installReadyScenario(['a1']);
    const analysisError = new Error('second-class-analysis-boom');
    mockAnalyse.mockImplementation((input: AnalyserCallInput) => {
      if (input.filter.classIds[0] === OTHER_CLASS_ID) {
        throw analysisError;
      }
      return [createAveragingResult()];
    });
    mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) =>
      createClassProjectionFor(classFull.classId)
    );

    const view = renderWithTwoLoadedClasses();

    // Both classes reached the analyser, so the throw is the second class's
    // own analysis failure rather than a skipped or unloaded class.
    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    // With two or more classes selected, a per-class exclusion must not block
    // the surface while another class analysed successfully.
    expect(view.result.current.surfaceState.status).toBe('ready');
    expect(view.result.current.error).toBeNull();
    // Failure isolation: the merged result carries only the healthy class's
    // rows and source assignments, while the selected-class count still
    // reflects both selected classes.
    const merged = view.result.current.mergedResult;
    expect(merged).not.toBeNull();
    expect(merged?.classIds).toEqual([DEFAULT_CLASS_ID]);
    expect(merged?.selectedClassCount).toBe(TWO_CLASS_ANALYSE_CALLS);
    expect(merged?.sourceAssignments.map((entry) => entry.classId)).toEqual([DEFAULT_CLASS_ID]);
    expect(merged?.rows.map((row) => row.rowKey)).toEqual([
      `${DEFAULT_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
    ]);
  });

  it('keeps the surface ready when a second class fails projection', () => {
    installReadyScenario(['a1']);
    const projectionError = new Error('second-class-projection-boom');
    mockAnalyse.mockReturnValue([createAveragingResult()]);
    mockAdaptMergedHeatmap.mockImplementation((_averagingResult: unknown, classFull: ClassFull) => {
      if (classFull.classId === OTHER_CLASS_ID) {
        throw projectionError;
      }
      return createClassProjectionFor(classFull.classId);
    });

    const view = renderWithTwoLoadedClasses();

    // The projection exclusion is scoped to its own class: it does not replace
    // the healthy class's table with a blocking frame.
    expect(view.result.current.surfaceState.status).toBe('ready');
    expect(view.result.current.error).toBeNull();
    // Failure isolation (as above): only the healthy class contributes rows
    // and source assignments to the merged result.
    const merged = view.result.current.mergedResult;
    expect(merged).not.toBeNull();
    expect(merged?.classIds).toEqual([DEFAULT_CLASS_ID]);
    expect(merged?.selectedClassCount).toBe(TWO_CLASS_ANALYSE_CALLS);
    expect(merged?.sourceAssignments.map((entry) => entry.classId)).toEqual([DEFAULT_CLASS_ID]);
    expect(merged?.rows.map((row) => row.rowKey)).toEqual([
      `${DEFAULT_CLASS_ID}::${PROJECTION_STUDENT_ID}`,
    ]);
  });

  it('blocks with heatmapAssemblyError when the multi-class merge throws', () => {
    installReadyScenario(['a1']);
    const mergeError = new Error('two-class-merge-boom');
    mockMergeClassHeatmaps.mockImplementation(() => {
      throw mergeError;
    });

    const view = renderWithTwoLoadedClasses();

    // Both classes analysed healthily, so the merge throw is a global-stage
    // failure: it blocks through the retryable heatmapAssemblyError branch
    // rather than escaping render or scoping to a per-class exclusion.
    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error).toEqual({
      type: 'heatmapAssemblyError',
      cause: mergeError,
    });
    expect(view.result.current.mergedResult).toBeNull();
  });

  it('blocks when the merged preview assembly throws with two classes selected', () => {
    installReadyScenario(['a1']);
    const assemblyError = new Error('preview-assembly-boom');
    mockAssembleMergedPreviewData.mockImplementation(() => {
      throw assemblyError;
    });

    const view = renderWithTwoLoadedClasses();

    // The preview assembly is a global stage: its throw blocks the surface
    // even with two classes selected — per-class error scoping does not
    // weaken the global-stage blocking contract.
    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error).toEqual({
      type: 'heatmapAssemblyError',
      cause: assemblyError,
    });
  });
});

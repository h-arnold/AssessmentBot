/**
 * Interim multi-class per-class error scoping at the Heatmaps facade.
 *
 * @remarks
 * Pins the interim surface-state contract when more than one class is
 * selected: a per-class `analysis` or `projection` exclusion must not block
 * the surface while another selected class analysed successfully. The facade
 * renders the multi-class merged result of the analysed classes' projections,
 * and the excluded class is reported through the analysis stage's exclusions
 * rather than by replacing a healthy class's table with a blocking frame.
 * TRANSITIONAL: the full multi-class surface-state contract (per-class
 * exclusion handling, the all-classes-failed blocking state and the sticky
 * notification) is Section 8's; these cases only pin that the interim scoping
 * does not let one failed class discard another class's result.
 *
 * With exactly one class selected the blocking mapping is unchanged; that
 * carve-out stays with `useHeatmapsPageData.postAnalysis.spec.ts` (analysis
 * and adapter throws) and `useHeatmapsPageData.spec.ts` (empty analyser
 * response), so it is not duplicated here. The global preview-assembly stage
 * always blocks, even with two classes selected, and the final case pins that
 * per-class scoping does not weaken it.
 *
 * Mock registrations come from the shared `useHeatmapsPageData.mockSetup`
 * module; the ready two-class scenario is wired through the shared deferred
 * harness, and each case overrides the single double whose failure it pins.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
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

const { mockAnalyse, mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } =
  heatmapsPageDataMocks;

let wrapper: ReturnType<typeof createHeatmapsPageDataHarness>['wrapper'];

beforeEach(() => {
  ({ wrapper } = createHeatmapsPageDataHarness());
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

describe('useHeatmapsPageData — multi-class per-class error scoping (transitional)', () => {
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
    // TRANSITIONAL: with two or more classes selected, a per-class exclusion
    // must not block the surface while another class analysed successfully;
    // the full multi-class surface-state contract is Section 8's.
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

    // TRANSITIONAL (as above): the projection exclusion is scoped to its own
    // class and does not replace the healthy class's table with a blocking
    // frame; Section 8 owns the full multi-class surface state.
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
    expect(view.result.current.error).toEqual({ type: 'adapterError', cause: assemblyError });
  });
});

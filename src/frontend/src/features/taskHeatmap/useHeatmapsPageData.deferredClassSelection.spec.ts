/**
 * Class-selection transitions during the deferral lag for the standalone
 * Heatmaps hook.
 *
 * @remarks
 * Pins the two class-level transitions that must not analyse against a stale
 * deferred selection: a cached-class switch never pairs the loaded class with
 * the previous deferred selection, and a newly added class is not analysed
 * until the deferred classIds array catches up (its document read still starts
 * eagerly). The controllable `useDeferredValue` double and its freeze/settle
 * helpers are registered in this file, exactly as in
 * `useHeatmapsPageData.deferredSelection.spec.ts`; the scenario wiring is
 * shared through `@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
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
  runSelectionAction,
  selectReadyClassWithDefinitions,
  type AnalyserCallInput,
  type HeatmapsView,
} from '@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness';
import { TWO_CLASS_ANALYSE_CALLS } from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';
import { DEFAULT_CLASS_ID } from '@/test/heatmapsPageDataFixtures';

const { mockAnalyse, mockAdaptMergedHeatmap, mockGetABClassQueryOptions } = heatmapsPageDataMocks;

const deferredControl = vi.hoisted(() => {
  return {
    frozen: false,
    /** Last committed value per deferred slot: selection first, then preview results. */
    settledValues: [] as unknown[],
    /** Monotonic call counter; each render calls `useDeferredValue` in a fixed order. */
    nextSlot: 0,
    /** Number of `useDeferredValue` call sites in the hook under test. */
    slotCount: 2,
  };
});

vi.mock('react', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    useDeferredValue: <T>(value: T): T => {
      const slot = deferredControl.nextSlot % deferredControl.slotCount;
      deferredControl.nextSlot += 1;
      if (!deferredControl.frozen) {
        deferredControl.settledValues[slot] = value;
        return value;
      }
      return deferredControl.settledValues[slot] as T;
    },
  };
});

/** Reset the deferred double to its unfrozen, empty-snapshot state. */
function resetDeferredControl(): void {
  deferredControl.frozen = false;
  deferredControl.settledValues = [];
  deferredControl.nextSlot = 0;
}

/** Freeze both deferred values at their last committed snapshots. */
function freezeDeferredSelection(): void {
  deferredControl.frozen = true;
}

/**
 * Release the frozen deferred values and flush the render that observes them.
 *
 * @param {() => void} rerender - The hook's rerender trigger.
 * @returns {Promise<void>} Resolves after the render commits.
 */
async function settleDeferredSelection(rerender: () => void): Promise<void> {
  deferredControl.frozen = false;
  await act(async () => {
    rerender();
  });
}

let wrapper: ReturnType<typeof createHeatmapsPageDataHarness>['wrapper'];

beforeEach(() => {
  resetDeferredControl();
  ({ wrapper } = createHeatmapsPageDataHarness());
});

afterEach(() => {
  resetDeferredControl();
  vi.resetAllMocks();
});

describe('useHeatmapsPageData — cached-class switch during the deferral lag', () => {
  it('never pairs the loaded class with the previous class deferred selection', async () => {
    installReadyScenario(['a2']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1']);
    mockAnalyse.mockClear();
    mockAdaptMergedHeatmap.mockClear();

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.selectClasses([OTHER_CLASS_ID]));
    await runSelectionAction(() => view.result.current.changeDefinitions(['def2']));

    // Urgent controls already show the new class and assignment definition.
    expect(view.result.current.selection.classIds).toEqual([OTHER_CLASS_ID]);
    expect(view.result.current.selection.definitionKeys).toEqual(['def2']);
    // The pipeline must not run for the urgent pair while the deferred selection
    // still names the previous class; pairing them would surface a blocking
    // "Analysis failed" frame.
    expect(mockAnalyse).not.toHaveBeenCalled();
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.surfaceState.status).not.toBe('blocking');

    await settleDeferredSelection(view.rerender);
    expect(mockAnalyse).toHaveBeenCalledTimes(1);
    expect(mockAnalyse).toHaveBeenCalledWith(
      expect.objectContaining({ filter: expect.objectContaining({ classIds: [OTHER_CLASS_ID] }) })
    );
    expect(view.result.current.surfaceState).toEqual({ status: 'ready' });
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.mergedResult).not.toBeNull();
  });
});

describe('useHeatmapsPageData — deferred class addition', () => {
  it('does not analyse a newly added class until the deferred classIds array catches up', async () => {
    installReadyScenario(['a1']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1']);
    mockAnalyse.mockClear();

    freezeDeferredSelection();
    await runSelectionAction(() => {
      view.result.current.selectClasses([DEFAULT_CLASS_ID, OTHER_CLASS_ID]);
    });

    // The committed classIds array still names only the first class while the
    // deferral lags, so the newly added class must not be analysed yet. The
    // single-class pipeline invocation stays pinned for this section: any
    // analysis remains on the committed class.
    const analyseInputs = mockAnalyse.mock.calls.map((call) => call[0] as AnalyserCallInput);
    expect(analyseInputs.every((input) => !input.filter.classIds.includes(OTHER_CLASS_ID))).toBe(
      true
    );

    // The fetch half is not deferred: the newly added class's query options are
    // requested during the lag, so its document loads eagerly even though the
    // analysis waits for the deferred array. The class was not selected before
    // the add, so any request for it can only come from the addition above.
    expect(mockGetABClassQueryOptions.mock.calls.some((call) => call[0] === OTHER_CLASS_ID)).toBe(
      true
    );

    // The settled wave's analyse calls are asserted in isolation from the
    // during-lag history.
    mockAnalyse.mockClear();

    await settleDeferredSelection(view.rerender);

    // Once the deferral settles, the committed classIds array is exposed as
    // deferredClassIds and the per-class pipeline analyses every loaded class
    // in it: exactly one analyse call per deferred class, each shaped to its
    // own class under a one-class filter, never a class outside the deferred
    // set.
    expect(view.result.current.deferredClassIds).toEqual([DEFAULT_CLASS_ID, OTHER_CLASS_ID]);
    const settledAnalyseInputs = mockAnalyse.mock.calls.map((call) => call[0] as AnalyserCallInput);
    expect(settledAnalyseInputs).toHaveLength(TWO_CLASS_ANALYSE_CALLS);
    [DEFAULT_CLASS_ID, OTHER_CLASS_ID].forEach((classId, index) => {
      const input = settledAnalyseInputs[index];
      expect(input.filter.classIds).toEqual([classId]);
      expect(input.classes).toHaveLength(1);
      expect(input.classes[0].classId).toBe(classId);
    });
  });
});

/**
 * Deferred selection-derivation contract for the standalone Heatmaps hook.
 *
 * @remarks
 * Derived outputs stay committed until the deferred copy settles; a class switch cannot pair
 * the loaded class with the previous deferred selection; removed/reordered assignments keep
 * their deferred preview entries; pairing is by `assignmentId`; `isRefreshing` covers pipeline
 * lag only. A controllable double tracks both deferred values in independent slots and freezes
 * /settles them together; `act()` flushes the observing render. The class-switch and
 * class-addition cases live in the co-located sibling
 * `useHeatmapsPageData.deferredClassSelection.spec.ts`; the scenario wiring is shared through
 * `@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness`.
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
  latestPreviewInput,
  latestPreviewInputs,
  runSelectionAction,
  selectReadyClassWithDefinitions,
  type HeatmapsView,
} from '@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness';
import { DEFAULT_CLASS_ID } from '@/test/heatmapsPageDataFixtures';

const { mockAnalyse, mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } =
  heatmapsPageDataMocks;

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

describe('useHeatmapsPageData — deferred selection derivation', () => {
  it('keeps the analyser, merged result and merged preview on the committed selection until the deferred selection settles', async () => {
    installReadyScenario(['a1']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1']);

    const mergedBefore = view.result.current.mergedResult;
    expect(mergedBefore).not.toBeNull();
    mockAnalyse.mockClear();
    mockAdaptMergedHeatmap.mockClear();
    mockAssembleMergedPreviewData.mockClear();

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.changeDefinitions(['def1', 'def2']));

    // The selector state is urgent: the new selection is visible immediately.
    expect(view.result.current.selection.definitionKeys).toEqual(['def1', 'def2']);
    // Everything derived from the selection still reflects the committed value.
    expect(view.result.current.mergedResult).toBe(mergedBefore);
    expect(mockAnalyse).not.toHaveBeenCalled();
    // Assembly depends only on deferred inputs, so the urgent render does not rebuild it.
    expect(mockAssembleMergedPreviewData).not.toHaveBeenCalled();
    expect(view.result.current.surfaceState).toEqual({ status: 'ready' });

    await settleDeferredSelection(view.rerender);
    expect(mockAnalyse).toHaveBeenCalledTimes(1);
    expect(mockAdaptMergedHeatmap).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      ['a1', 'a2'],
      expect.anything()
    );
    expect(mockAssembleMergedPreviewData).toHaveBeenCalledTimes(1);
    expect(latestPreviewInputs().map((input) => input.assignmentId)).toEqual(['a1', 'a2']);
    expect(view.result.current.mergedResult).not.toBe(mergedBefore);
    expect(
      view.result.current.mergedResult?.sourceAssignments.map(
        (assignment) => assignment.assignmentId
      )
    ).toEqual(['a1', 'a2']);
  });
});

describe('useHeatmapsPageData — assignment removal during the deferral lag', () => {
  it('keeps the removed assignment at its deferred preview entry until the deferred selection settles', async () => {
    installReadyScenario(['a1', 'a2']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1', 'def2']);

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.changeDefinitions(['def1']));

    expect(view.result.current.selection.definitionKeys).toEqual(['def1']);
    // Assembly consumes the deferred preview results, so the removed assignment keeps its
    // real settled entry (not a synthesised pending one) with no error flash, and the visible
    // data stays on the settled snapshot until the deferred selection catches up.
    expect(latestPreviewInputs().map((input) => input.assignmentId)).toEqual(['a1', 'a2']);
    expect(latestPreviewInput('a1')).toMatchObject({ isLoading: false, hasError: false });
    expect(latestPreviewInput('a2')).toMatchObject({ isLoading: false, hasError: false });
    expect(latestPreviewInput('a2')?.lookup.size).toBe(0);
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.surfaceState.status).not.toBe('blocking');

    await settleDeferredSelection(view.rerender);

    expect(latestPreviewInputs().map((input) => input.assignmentId)).toEqual(['a1']);
    expect(view.result.current.error).toBeNull();
  });
});

describe('useHeatmapsPageData — id-keyed preview pairing', () => {
  it('pairs preview inputs by assignment id from the deferred selection when the urgent selection reorders during the lag', async () => {
    installReadyScenario(['a1', 'a2']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1', 'def2']);

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.changeDefinitions(['def2', 'def1']));

    // Assembly consumes the deferred selection and preview results, both still in the committed
    // order after the urgent reorder. Pairing by assignmentId keeps each on its own settled
    // entry rather than borrowing the other's by position.
    expect(view.result.current.selection.definitionKeys).toEqual(['def2', 'def1']);
    expect(latestPreviewInputs().map((input) => input.assignmentId)).toEqual(['a1', 'a2']);
    expect(latestPreviewInput('a1')).toMatchObject({ isLoading: false, hasError: false });
    expect(latestPreviewInput('a2')).toMatchObject({ isLoading: false, hasError: false });
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.surfaceState.status).not.toBe('blocking');

    await settleDeferredSelection(view.rerender);

    expect(latestPreviewInputs().map((input) => input.assignmentId)).toEqual(['a2', 'a1']);
    expect(view.result.current.error).toBeNull();
  });
});

describe('useHeatmapsPageData — deferral busy signal', () => {
  it('reports isRefreshing for the deferral lag on pipeline inputs only', async () => {
    installReadyScenario(['a1', 'a2']);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await selectReadyClassWithDefinitions(view, ['def1']);
    expect(view.result.current.isRefreshing).toBe(false);

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.changeDefinitions(['def1', 'def2']));

    // No fetch is in flight, yet the deferred definition selection is still behind.
    expect(view.result.current.isRefreshing).toBe(true);
    await settleDeferredSelection(view.rerender);
    expect(view.result.current.isRefreshing).toBe(false);

    freezeDeferredSelection();
    await runSelectionAction(() => {
      // Both fixture definitions resolve to the same fixture topic, so this
      // topic-only change narrows nothing and is not a pipeline input.
      view.result.current.changeTopics(['algebra']);
    });

    // Topics do not feed the pipeline, so a topic-only change is not a refresh.
    expect(view.result.current.selection.topicKeys).toEqual(['algebra']);
    expect(view.result.current.selection.definitionKeys).toEqual(['def1', 'def2']);
    expect(view.result.current.isRefreshing).toBe(false);

    await runSelectionAction(() => view.result.current.selectClasses([OTHER_CLASS_ID]));

    // A class switch is a pipeline input, so the lag raises busy.
    expect(view.result.current.isRefreshing).toBe(true);
  });
});

describe('useHeatmapsPageData — empty to selected transition', () => {
  it('holds the derived result back and raises busy until the deferred selection settles', async () => {
    installReadyScenario([]);

    const view: HeatmapsView = renderHook(() => useHeatmapsPageData(), { wrapper });
    await runSelectionAction(() => view.result.current.selectClasses([DEFAULT_CLASS_ID]));
    expect(view.result.current.mergedResult).toBeNull();

    freezeDeferredSelection();
    await runSelectionAction(() => view.result.current.changeDefinitions(['def1']));

    // The urgent selection is published, but the derived pipeline is still empty:
    // this is the intended transient where the surface shows its skeleton.
    expect(view.result.current.selection.definitionKeys).toEqual(['def1']);
    expect(view.result.current.mergedResult).toBeNull();
    expect(view.result.current.isRefreshing).toBe(true);
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.surfaceState).toEqual({ status: 'ready' });

    await settleDeferredSelection(view.rerender);
    expect(view.result.current.mergedResult).not.toBeNull();
    // The mocked analyser output reached the merged projection for the
    // selected definition's instance.
    expect(
      view.result.current.mergedResult?.sourceAssignments.map(
        (assignment) => assignment.assignmentId
      )
    ).toEqual(['a1']);
    expect(view.result.current.isRefreshing).toBe(false);
  });
});

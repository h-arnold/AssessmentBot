/**
 * Multi-class blocking and partial surface-state derivation at the Heatmaps
 * orchestration hook.
 *
 * @remarks
 * Exercises the real `useHeatmapsPageData` hook over the per-class query and
 * pipeline doubles to pin the surface-state derivation's multi-class contract:
 * every selected class failing maps to the `allClassesFailed` blocking error
 * (across failure kinds) with no notification; a global preview-assembly throw
 * maps to the retryable `heatmapAssemblyError`; a partial settlement stays
 * `ready` with the failed class named in the notification; a single selected
 * class keeps today's blocking variants (`classQueryError`, `analyserError`,
 * `adapterError`) without a notice; and a manual Refresh over already-loaded
 * classes keeps the surface `ready` because a refetch in flight is not pending.
 *
 * The user-visible `Result` presentation of the new variants is pinned
 * separately in the surface integration suites.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
import { heatmapsPageDataMocks } from '@/test/taskHeatmap/useHeatmapsPageDataSpecMocks';
import {
  installClassQueryWaves,
  installMediumPipelineDoubles,
  installMediumWarmupDatasets,
  renderHeatmapsPageDataWithNotificationHost,
  type ClassQueryWave,
} from '@/test/taskHeatmap/heatmapsMultiClassStateTestSupport';
import {
  SECOND_CLASS,
  SECOND_CLASS_ID,
  SELECTED_DEFINITION_KEY,
  THIRD_CLASS,
  THIRD_CLASS_ID,
} from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';
import { createClassProjectionFor } from '@/test/dataAnalysis/heatmapFixtures';
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: vi.fn(),
    logFrontendEvent: vi.fn(),
  };
});

const { mockAnalyse, mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } =
  heatmapsPageDataMocks;

/** The failing class's display label, derived from the canonical document. */
const FAILING_CLASS_LABEL = resolveClassDisplayName(THIRD_CLASS.className);

/** The sticky warning title the plan assigns to the partial-class notice. */
const NOTICE_TITLE = 'Some classes could not be included';

/** Type shorthand for the render helper's return. */
type BlockingHarness = ReturnType<typeof renderHeatmapsPageDataWithNotificationHost>;

afterEach(() => {
  vi.resetAllMocks();
});

/**
 * Select the given classes and the shared definition through the hook's actions.
 * @param {BlockingHarness['view']} view - The rendered hook view.
 * @param {readonly string[]} classIds - The classes to select.
 * @returns {void}
 */
function selectClassesAndDefinition(
  view: BlockingHarness['view'],
  classIds: readonly string[]
): void {
  act(() => {
    view.result.current.selectClasses(classIds);
  });
  act(() => {
    view.result.current.changeDefinitions([SELECTED_DEFINITION_KEY]);
  });
}

describe('useHeatmapsPageData — single-class failure mapping', () => {
  it('maps a rejected read for one selected class to classQueryError without a notice', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { isError: true }]]));
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error?.type).toBe('classQueryError');
    expect(warning).not.toHaveBeenCalled();
  });

  it('maps an analyser throw for one selected class to analyserError without a notice', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );
    installMediumPipelineDoubles();
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser failed');
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error?.type).toBe('analyserError');
    expect(warning).not.toHaveBeenCalled();
  });

  it('maps a projection throw for one selected class to adapterError without a notice', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );
    installMediumPipelineDoubles();
    mockAdaptMergedHeatmap.mockImplementation(() => {
      throw new Error('projection failed');
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error?.type).toBe('adapterError');
    expect(warning).not.toHaveBeenCalled();
  });
});

describe('useHeatmapsPageData — multi-class blocking and partial states', () => {
  it('maps two selected classes that all failed to the allClassesFailed blocking error with no notice', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { isError: true }],
        [THIRD_CLASS_ID, { isError: true }],
      ])
    );
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID, THIRD_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error?.type).toBe('allClassesFailed');
    // The blocking Result owns the message; no notification is raised.
    expect(warning).not.toHaveBeenCalled();
  });

  it('maps a global preview-assembly throw with two classes selected to the retryable heatmapAssemblyError', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    const assemblyError = new Error('preview assembly failed');
    mockAssembleMergedPreviewData.mockImplementation(() => {
      throw assemblyError;
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID, THIRD_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error).toEqual({
      type: 'heatmapAssemblyError',
      cause: assemblyError,
    });
    expect(warning).not.toHaveBeenCalled();
  });

  it('derives the partial state when one of two selected classes fails and names the failed class', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    // The second class's per-class projection fails; the first class succeeds.
    mockAdaptMergedHeatmap.mockImplementation((_result: unknown, classFull: ClassFull) => {
      if (classFull.classId === THIRD_CLASS_ID) {
        throw new Error('projection failed');
      }
      return createClassProjectionFor(classFull.classId);
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID, THIRD_CLASS_ID]);

    // Partial settlement: the surface stays ready for the successful class.
    expect(view.result.current.surfaceState.status).toBe('ready');
    expect(view.result.current.mergedResult?.classIds).toEqual([SECOND_CLASS_ID]);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: NOTICE_TITLE,
        description: `${FAILING_CLASS_LABEL}'s results could not be prepared.`,
      })
    );
  });

  it('derives allClassesFailed when every selected class failed across failure kinds', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        // One class failed its read; the other loaded but fails analysis.
        [SECOND_CLASS_ID, { isError: true }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser failed');
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID, THIRD_CLASS_ID]);

    expect(view.result.current.surfaceState.status).toBe('blocking');
    // Mixed load and analysis failures across all selected classes collapse
    // into the single all-classes-failed variant.
    expect(view.result.current.error?.type).toBe('allClassesFailed');
    expect(warning).not.toHaveBeenCalled();
  });

  it('keeps the single-class blocking variants unchanged for one selected class', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );
    installMediumPipelineDoubles();
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser failed');
    });
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID]);

    // The full single-class matrix (rejected read and projection throw) is
    // pinned in the single-class describe above; this pins that the multi-class
    // derivation does not displace today's analyser variant.
    expect(view.result.current.surfaceState.status).toBe('blocking');
    expect(view.result.current.error?.type).toBe('analyserError');
    expect(warning).not.toHaveBeenCalled();
  });

  it('keeps the surface ready while a refresh refetches already-loaded classes', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS, isRefetching: true }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS, isRefetching: true }],
      ])
    );
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectClassesAndDefinition(view, [SECOND_CLASS_ID, THIRD_CLASS_ID]);

    // A refetch in flight is not pending: the surface keeps its data and stays
    // ready, so the refresh's settlement re-evaluates any failed set rather
    // than tearing the table down.
    expect(view.result.current.surfaceState.status).toBe('ready');
    expect(view.result.current.mergedResult).not.toBeNull();
    expect(warning).not.toHaveBeenCalled();
  });
});

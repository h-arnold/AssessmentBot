/**
 * Partial-class notification wiring at the Heatmaps orchestration hook.
 *
 * @remarks
 * Exercises the real `useHeatmapsPageData` hook over the per-class query and
 * pipeline doubles, beneath a real App notification host, to pin the
 * partial-success notification contract: one sticky warning naming the excluded
 * class when a settlement wave leaves a failed class beside a successful one,
 * no notice while any selected class is still pending, re-evaluation on every
 * settlement wave (a refresh that fixes the failed class destroys the notice; a
 * refresh that keeps it updates it in place), and a refresh refetch rejection on
 * an already-loaded class dropping that class's rows and naming it in the
 * notice without pruning its definitions.
 *
 * The notice-owner mechanics behind these waves are pinned separately in
 * `partialClassNotice.spec.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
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
import { createHeatmapDefinitionPartial } from '@/test/dataAnalysis/heatmapFixtures';
import { createAssignmentPartial } from '@/test/dataAnalysis/fixtures';
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: vi.fn(),
    logFrontendEvent: vi.fn(),
  };
});

/** The failing class's display label, derived from the canonical document. */
const FAILING_CLASS_LABEL = resolveClassDisplayName(THIRD_CLASS.className);

/** The sticky warning title the plan assigns to the partial-class notice. */
const NOTICE_TITLE = 'Some classes could not be included';

/** The first wave's read rejection for the failing class. */
const FIRST_READ_REJECTION = new Error('class read rejected');
/** A later wave's fresh rejection, so the re-settle is observable. */
const SECOND_READ_REJECTION = new Error('refetch rejected again');
/** The refetch rejection that retains the cached document. */
const REFETCH_REJECTION = new Error('refetch rejected');

/** Warning calls after one settlement wave of an unchanged failed set. */
const SETTLED_SET_CALLS = 2;
/** Warning calls after the fix wave: the notice is destroyed, not re-opened. */
const FIXED_SET_CALLS = 2;

/**
 * Wave builder: a loaded class query holding its document.
 * @param {ClassFull} classFull - The loaded document.
 * @returns {ClassQueryWave} A loaded wave.
 */
function loaded(classFull: ClassFull): ClassQueryWave {
  return { data: classFull };
}

/**
 * Wave builder: a rejected read with no document (a load failure).
 * @param {Error} error - The read rejection error.
 * @returns {ClassQueryWave} A failed wave with no document.
 */
function rejectedWithoutDocument(error: Error): ClassQueryWave {
  return { isError: true, error };
}

/**
 * Wave builder: a pending read with no document yet.
 * @returns {ClassQueryWave} A pending wave.
 */
function pending(): ClassQueryWave {
  return { isPending: true };
}

/**
 * Wave builder: a rejected refetch that retained the cached document.
 * @param {ClassFull} classFull - The cached document the query retains.
 * @param {Error} error - The refetch rejection error.
 * @returns {ClassQueryWave} A loaded-but-rejected wave.
 */
function refetchRejectedWithCache(classFull: ClassFull, error: Error): ClassQueryWave {
  return { data: classFull, isError: true, error };
}

/**
 * Definition partial exclusive to the failing class, for the no-prune case.
 *
 * @remarks
 * Boundary fixture: the `medium` corpus gives every definition to every class,
 * so no canonical definition can observe a prune; the extra partial (added to
 * the registry and to the failing class's document only) makes a wrongly-fired
 * prune visible in the selection.
 */
const FAILING_CLASS_ONLY_PARTIAL: AssignmentDefinitionPartial = createHeatmapDefinitionPartial({
  definitionKey: 'def-only-in-failing-class',
  primaryTitle: 'Failing class definition',
  taskId: 'tF',
  taskTitle: 'Task F',
});

/** The failing class's document clone carrying the exclusive definition instance. */
const FAILING_CLASS_WITH_EXCLUSIVE_DEFINITION: ClassFull = {
  ...THIRD_CLASS,
  assignments: [
    ...THIRD_CLASS.assignments,
    {
      ...createAssignmentPartial({
        assignmentId: 'failing-class-extra-instance',
        definitionKey: 'def-only-in-failing-class',
        submissions: [],
      }),
      updatedAt: '2025-03-01T00:00:00.000Z',
    },
  ],
};

/** Harness type shorthand for the render helper's return. */
type NoticeHarness = ReturnType<typeof renderHeatmapsPageDataWithNotificationHost>;

afterEach(() => {
  vi.resetAllMocks();
});

/**
 * Select both classes and the shared definition through the hook's actions.
 * @param {NoticeHarness['view']} view - The rendered hook view.
 * @returns {void}
 */
function selectBothClassesAndDefinition(view: NoticeHarness['view']): void {
  act(() => {
    view.result.current.selectClasses([SECOND_CLASS_ID, THIRD_CLASS_ID]);
  });
  act(() => {
    view.result.current.changeDefinitions([SELECTED_DEFINITION_KEY]);
  });
}

describe('useHeatmapsPageData — partial-class notification', () => {
  it('renders the successful class rows with one sticky notice naming the failed class', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, loaded(SECOND_CLASS)],
        [THIRD_CLASS_ID, rejectedWithoutDocument(FIRST_READ_REJECTION)],
      ])
    );
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectBothClassesAndDefinition(view);

    // The successful class's rows reach the merged result for the table.
    const merged = view.result.current.mergedResult;
    expect(merged).not.toBeNull();
    expect(merged?.classIds).toEqual([SECOND_CLASS_ID]);
    expect(merged?.rows.length).toBeGreaterThan(0);
    expect(merged?.rows.every((row) => row.classId === SECOND_CLASS_ID)).toBe(true);

    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: NOTICE_TITLE,
        description: `${FAILING_CLASS_LABEL} could not be loaded.`,
        duration: 0,
        closable: true,
        role: 'status',
      })
    );
  });

  it('publishes no notice while any selected class is pending, then names the failed class once settled', () => {
    installMediumWarmupDatasets();
    const waves = new Map<string, ClassQueryWave>([
      [SECOND_CLASS_ID, loaded(SECOND_CLASS)],
      [THIRD_CLASS_ID, pending()],
    ]);
    installClassQueryWaves(waves);
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    selectBothClassesAndDefinition(view);

    // A pending class suppresses the notification: the failed set is not final.
    expect(view.result.current.surfaceState.status).toBe('loading');
    expect(warning).not.toHaveBeenCalled();

    // The pending class settles as a load failure: the notice names it. The
    // settled wave's shrink prune and deferred catch-up re-run the pipeline,
    // and each re-render re-syncs the unchanged set, so the assertions pin the
    // owner's contract — one open key, updated in place with the latest
    // content — rather than a raw warning count.
    waves.set(THIRD_CLASS_ID, rejectedWithoutDocument(FIRST_READ_REJECTION));
    act(() => {
      view.rerender();
    });

    expect(warning).toHaveBeenCalled();
    const noticeKeys = warning.mock.calls.map((call) => call[0].key as string);
    expect(new Set(noticeKeys).size).toBe(1);
    for (const call of warning.mock.calls) {
      expect(call[0]).toEqual(
        expect.objectContaining({
          title: NOTICE_TITLE,
          description: `${FAILING_CLASS_LABEL} could not be loaded.`,
        })
      );
    }
  });

  it('updates the notice in place while a refresh keeps the class failed and destroys it once a refresh fixes it', () => {
    installMediumWarmupDatasets();
    const waves = new Map<string, ClassQueryWave>([
      [SECOND_CLASS_ID, loaded(SECOND_CLASS)],
      [THIRD_CLASS_ID, rejectedWithoutDocument(new Error('first read rejected'))],
    ]);
    installClassQueryWaves(waves);
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const host = notificationHost();
    const warning = vi.spyOn(host, 'warning');
    const destroy = vi.spyOn(host, 'destroy');

    selectBothClassesAndDefinition(view);

    expect(warning).toHaveBeenCalledTimes(1);
    const noticeKey = warning.mock.calls[0][0].key as string;

    // The next settlement wave keeps the class failed: same set, same key.
    waves.set(THIRD_CLASS_ID, rejectedWithoutDocument(SECOND_READ_REJECTION));
    act(() => {
      view.rerender();
    });
    expect(warning).toHaveBeenCalledTimes(SETTLED_SET_CALLS);
    expect(warning.mock.calls[1][0].key).toBe(noticeKey);
    expect(destroy).not.toHaveBeenCalledWith(noticeKey);

    // A refresh that fixes the failed class empties the excluded set and
    // destroys the notice without opening a new one.
    waves.set(THIRD_CLASS_ID, loaded(THIRD_CLASS));
    act(() => {
      view.rerender();
    });
    expect(destroy).toHaveBeenCalledWith(noticeKey);
    expect(warning).toHaveBeenCalledTimes(FIXED_SET_CALLS);
  });

  it('drops a refetch-rejected class from the rows, names it in the notice and prunes nothing', () => {
    installMediumWarmupDatasets({
      extraDefinitionPartials: [FAILING_CLASS_ONLY_PARTIAL],
    });
    const failingClassDocument = FAILING_CLASS_WITH_EXCLUSIVE_DEFINITION;
    const waves = new Map<string, ClassQueryWave>([
      [SECOND_CLASS_ID, loaded(SECOND_CLASS)],
      [THIRD_CLASS_ID, loaded(failingClassDocument)],
    ]);
    installClassQueryWaves(waves);
    installMediumPipelineDoubles();
    const { view, notificationHost } = renderHeatmapsPageDataWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    act(() => {
      view.result.current.selectClasses([SECOND_CLASS_ID, THIRD_CLASS_ID]);
    });
    act(() => {
      view.result.current.changeDefinitions([
        SELECTED_DEFINITION_KEY,
        'def-only-in-failing-class',
      ]);
    });

    // Wave one: both classes analysed, nothing excluded, no notice.
    expect(view.result.current.mergedResult?.classIds).toEqual([SECOND_CLASS_ID, THIRD_CLASS_ID]);
    expect(warning).not.toHaveBeenCalled();

    // Wave two (manual Refresh): the refetch rejects but the cached document
    // is retained, so the class stays loaded.
    waves.set(
      THIRD_CLASS_ID,
      refetchRejectedWithCache(failingClassDocument, REFETCH_REJECTION)
    );
    act(() => {
      view.rerender();
    });

    // The wave's rows drop for the rejected class; the successful class's stay.
    expect(view.result.current.mergedResult?.classIds).toEqual([SECOND_CLASS_ID]);
    // Availability is unchanged: the cached document keeps the class loaded, so
    // the definition exclusive to it is neither pruned from the selection nor
    // from the options.
    expect(view.result.current.selection.definitionKeys).toEqual([
      SELECTED_DEFINITION_KEY,
      'def-only-in-failing-class',
    ]);
    expect(view.result.current.definitionOptions.map((option) => option.value)).toContain(
      'def-only-in-failing-class'
    );

    // The rejected wave's class joins the notice as a load failure.
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: NOTICE_TITLE,
        description: `${FAILING_CLASS_LABEL} could not be loaded.`,
      })
    );
  });
});

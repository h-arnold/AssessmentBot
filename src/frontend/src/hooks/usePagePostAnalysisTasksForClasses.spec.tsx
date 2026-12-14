/**
 * Page-level multi-class post-analysis wrapper.
 *
 * @remarks
 * The cases bind the wrapper's contract through the real multi-context
 * lifecycle: it builds one context per analysed-class entry in selected-class
 * order, only while the surface is ready, forwards the committed selection for
 * feedback lifetime, and keeps its registry and context inputs memoised across
 * an unrelated re-render. The task registry is replaced with a local probe so no
 * metadata write or transport is involved.
 */

import { useLayoutEffect } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePagePostAnalysisTasksForClasses } from './usePagePostAnalysisTasks';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import { REFRESH_AB_CLASS_METADATA_TASK_ID } from '@/services/dataAnalysis/postAnalysis/postAnalysisTasks';

const { probeRun, probeTaskId, createDescriptorsSpy } = vi.hoisted(() => {
  return {
    probeRun: vi.fn<(context: unknown) => Promise<{ status: 'succeeded' }>>(),
    probeTaskId: { current: 'page-probe' },
    createDescriptorsSpy: vi.fn(),
  };
});

vi.mock('@/services/dataAnalysis/postAnalysis/postAnalysisTasks', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    createPostAnalysisTaskDescriptors: createDescriptorsSpy,
  };
});

const OWNED_CLASS_IDS = ['class-2', 'class-0'];
const FIRST_ENTRY = 0;
const SECOND_ENTRY = 1;
const TWO_CLASSES = 2;

/** One shared query client for the wrapper's acquired query API. */
const QUERY_CLIENT = new QueryClient();

/** The real App notification host, captured by the probe sibling. */
let capturedNotification: ReturnType<typeof App.useApp>['notification'] | null = null;

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

beforeEach(() => {
  capturedNotification = null;
  probeTaskId.current = 'page-probe';
  // `resetAllMocks` drops the hoisted doubles' implementations; restore them so
  // a reordered suite still runs the task against a valid result.
  createDescriptorsSpy.mockImplementation(() => [{ id: probeTaskId.current, run: probeRun }]);
  probeRun.mockImplementation((context) => {
    // The wrapper passes each class context; reject a missing one without
    // constraining the result shape the task schema validates.
    if (context === null || context === undefined) {
      throw new Error('Expected a post-analysis context.');
    }
    return Promise.resolve({ status: 'succeeded' as const });
  });
});

/**
 * Captures the real App notification host without mocking `App.useApp`.
 * @returns {null} Renders nothing.
 */
function HostProbe(): null {
  const app = App.useApp();
  useLayoutEffect(() => {
    capturedNotification = app.notification;
  }, [app]);
  return null;
}

/**
 * Build the provider wrapper the wrapper hook needs for its acquired APIs.
 * @param {Readonly<{ children: React.ReactNode }>} properties - The wrapped hook.
 * @returns {React.JSX.Element} The query client and App host around the hook.
 */
function Wrapper(properties: Readonly<{ children: React.ReactNode }>): React.JSX.Element {
  return (
    <QueryClientProvider client={QUERY_CLIENT}>
      <App>
        <HostProbe />
        {properties.children}
      </App>
    </QueryClientProvider>
  );
}

/**
 * Reads the captured notification host, failing loudly when the probe has not run.
 * @returns {ReturnType<typeof App.useApp>['notification']} The real host API.
 */
function requireNotification(): ReturnType<typeof App.useApp>['notification'] {
  if (capturedNotification === null) {
    throw new Error('Expected the App notification host to be captured by the probe.');
  }
  return capturedNotification;
}

/**
 * Build two analysed-class entries in selected-class order.
 * @returns {ReadonlyArray<{ classFull: ReturnType<typeof createMetadataRefreshFixture>['classFull']; averagingResult: ReturnType<typeof createMetadataRefreshFixture>['averagingResult'] }>} The entries.
 */
function createAnalysedEntries(): ReadonlyArray<{
  classFull: ReturnType<typeof createMetadataRefreshFixture>['classFull'];
  averagingResult: ReturnType<typeof createMetadataRefreshFixture>['averagingResult'];
}> {
  return [createMetadataRefreshFixture('small'), createMetadataRefreshFixture('medium')].map(
    (fixture) => ({ classFull: fixture.classFull, averagingResult: fixture.averagingResult })
  );
}

describe('usePagePostAnalysisTasksForClasses context construction', () => {
  it('builds one context per analysed class in selected-class order when ready', async () => {
    const entries = createAnalysedEntries();
    const partials = createMetadataRefreshFixture('small').assignmentDefinitionPartials;
    renderHook(
      () => usePagePostAnalysisTasksForClasses('ready', entries, partials, OWNED_CLASS_IDS),
      { wrapper: Wrapper }
    );

    await waitFor(() => expect(probeRun).toHaveBeenCalledTimes(entries.length));
    const contexts = probeRun.mock.calls.map(([context]) => context as PostAnalysisContext);
    expect(contexts.map((context) => context.classFull.classId)).toEqual(
      entries.map((entry) => entry.classFull.classId)
    );
    expect(contexts[FIRST_ENTRY]).toEqual({
      classFull: entries[FIRST_ENTRY].classFull,
      assignmentDefinitionPartials: partials,
      averagingResult: entries[FIRST_ENTRY].averagingResult,
    });
    expect(contexts[SECOND_ENTRY].averagingResult).toEqual(entries[SECOND_ENTRY].averagingResult);
  });

  it('keeps its descriptor registry and context inputs stable across an unrelated re-render', async () => {
    const entries = createAnalysedEntries();
    const partials = createMetadataRefreshFixture('small').assignmentDefinitionPartials;
    const view = renderHook(
      () => usePagePostAnalysisTasksForClasses('ready', entries, partials, OWNED_CLASS_IDS),
      { wrapper: Wrapper }
    );

    await waitFor(() => expect(probeRun).toHaveBeenCalledTimes(entries.length));
    expect(createDescriptorsSpy).toHaveBeenCalledTimes(1);

    view.rerender();
    await Promise.resolve();

    // The registry is mount-scoped, and an unkeyed task's attempt key is its
    // context identity, so a re-run here would prove an unstable input.
    expect(createDescriptorsSpy).toHaveBeenCalledTimes(1);
    expect(probeRun).toHaveBeenCalledTimes(entries.length);
  });

  it('forwards the committed selection so shrinking it destroys only the departed class notice', async () => {
    probeTaskId.current = REFRESH_AB_CLASS_METADATA_TASK_ID;
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const entries = contexts.map(({ classFull, averagingResult }) => {
      return {
        classFull,
        averagingResult,
      };
    });
    const partials = contexts[FIRST_ENTRY].assignmentDefinitionPartials;
    const classIds = contexts.map((context) => context.classFull.classId);
    const gates = new Map(
      classIds.map((classId) => [classId, Promise.withResolvers<{ status: 'succeeded' }>()])
    );
    const gateFor = (classId: string) => {
      const gate = gates.get(classId);
      if (!gate) throw new Error(`Expected a gate for class: ${classId}`);
      return gate;
    };
    probeRun.mockImplementation((context) =>
      gateFor((context as PostAnalysisContext).classFull.classId).promise
    );

    const view = renderHook(
      ({ committed }: Readonly<{ committed: readonly string[] }>) =>
        usePagePostAnalysisTasksForClasses('ready', entries, partials, committed),
      { wrapper: Wrapper, initialProps: { committed: OWNED_CLASS_IDS } }
    );
    const notification = requireNotification();
    const warning = vi.spyOn(notification, 'warning');
    const destroy = vi.spyOn(notification, 'destroy');

    // Both classes start together and settle independently of each other.
    await waitFor(() => expect(probeRun).toHaveBeenCalledTimes(TWO_CLASSES));
    await act(async () => {
      gateFor(classIds[FIRST_ENTRY]).reject(new Error('first save failed'));
      gateFor(classIds[SECOND_ENTRY]).reject(new Error('second save failed'));
    });
    await waitFor(() => expect(warning).toHaveBeenCalledTimes(TWO_CLASSES));

    // Exactly one notice per class, keyed independently of the other.
    const keyForClass = (classId: string): string => {
      const matches = warning.mock.calls
        .map(([config]) => config.key as string)
        .filter((key) => key.includes(classId));
      expect(matches).toHaveLength(1);
      return matches[0];
    };
    const departedKey = keyForClass(classIds[FIRST_ENTRY]);
    const keptKey = keyForClass(classIds[SECOND_ENTRY]);

    // The contexts stay attached; only the committed selection drops the first class.
    view.rerender({ committed: [OWNED_CLASS_IDS[SECOND_ENTRY]] });

    await waitFor(() => expect(destroy).toHaveBeenCalledWith(departedKey));
    expect(destroy).not.toHaveBeenCalledWith(keptKey);
    // The reattachment must not republish either class's warning.
    expect(warning).toHaveBeenCalledTimes(TWO_CLASSES);
  });

  it.each(['loading', 'blocking'] as const)(
    'dispatches nothing while the surface is %s',
    async (status) => {
      const entries = createAnalysedEntries();
      const partials = createMetadataRefreshFixture('small').assignmentDefinitionPartials;
      renderHook(
        () => usePagePostAnalysisTasksForClasses(status, entries, partials, OWNED_CLASS_IDS),
        { wrapper: Wrapper }
      );
      await Promise.resolve();
      expect(probeRun).not.toHaveBeenCalled();
    }
  );

  it('dispatches nothing for an empty analysed-class list', async () => {
    const noEntries: ReturnType<typeof createAnalysedEntries> = [];
    const partials = createMetadataRefreshFixture('small').assignmentDefinitionPartials;
    renderHook(
      () => usePagePostAnalysisTasksForClasses('ready', noEntries, partials, OWNED_CLASS_IDS),
      { wrapper: Wrapper }
    );
    await Promise.resolve();
    expect(probeRun).not.toHaveBeenCalled();
  });

  it('dispatches nothing when ready but the definition partials are null', async () => {
    const entries = createAnalysedEntries();
    renderHook(() => usePagePostAnalysisTasksForClasses('ready', entries, null, OWNED_CLASS_IDS), {
      wrapper: Wrapper,
    });
    await Promise.resolve();
    // A context needs the definitions, so the wrapper must not build one.
    expect(probeRun).not.toHaveBeenCalled();
  });
});

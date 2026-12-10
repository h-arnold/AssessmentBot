/**
 * Multi-context post-analysis lifecycle: sequential processing and queued writes.
 *
 * @remarks
 * RED PHASE: `@/hooks/usePostAnalysisTasksForClasses` is the multi-context
 * deliverable and does not exist yet, so this suite fails at module resolution
 * until the hook is implemented. Once it exists, the cases pin that one attach
 * effect processes entries one class at a time in array order (never concurrent)
 * and that each class's metadata write still reserves the shared
 * `classesBulkMutation` queued lane.
 */

import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getQueueState, runApiQueuedTask } from '@/services/api/apiQueue';
import { CLASSES_BULK_MUTATION_JOB_NAME } from '@/services/abClass/abClassMutationService';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import {
  renderMultiContextOwner,
  toMultiContextScenario,
} from '@/test/abClass/multiContextPostAnalysisTestSupport';

/** The number of class contexts in the two-class cases. */
const TWO_CLASSES = 2;

/** One gate per class, in processing order. */
const FIRST_CLASS = 0;
const SECOND_CLASS = 1;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('usePostAnalysisTasksForClasses sequential processing', () => {
  it('starts the second class only after the first class settles', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const expectedOrder = contexts.map((context) => context.classFull.classId);
    const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const started: string[] = [];
    let activeRuns = 0;
    let maxActiveRuns = 0;

    const run = vi.fn(async (context: PostAnalysisContext) => {
      const gateIndex =
        context.classFull.classId === expectedOrder[FIRST_CLASS] ? FIRST_CLASS : SECOND_CLASS;
      started.push(context.classFull.classId);
      activeRuns += 1;
      maxActiveRuns = Math.max(maxActiveRuns, activeRuns);
      try {
        await gates[gateIndex].promise;
      } finally {
        activeRuns -= 1;
      }
      return { status: 'succeeded' } as const;
    });

    const owner = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      [{ id: 'sequential-probe', run }],
      false
    );

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(started).toEqual([expectedOrder[FIRST_CLASS]]);
    expect(maxActiveRuns).toBe(1);

    await act(async () => gates[FIRST_CLASS].resolve());
    await waitFor(() => expect(run).toHaveBeenCalledTimes(TWO_CLASSES));
    expect(started).toEqual(expectedOrder);
    expect(run.mock.calls[SECOND_CLASS][0].classFull.classId).toBe(expectedOrder[SECOND_CLASS]);
    expect(maxActiveRuns).toBe(1);

    await act(async () => gates[SECOND_CLASS].resolve());
    await waitFor(() => {
      const { outcomesByClassId } = owner.read();
      // One entry per context: a last-wins map would expose only one class.
      expect(outcomesByClassId.size).toBe(TWO_CLASSES);
      expect(outcomesByClassId.get(expectedOrder[FIRST_CLASS])?.[0].data.status).toBe('succeeded');
      expect(outcomesByClassId.get(expectedOrder[SECOND_CLASS])?.[0].data.status).toBe('succeeded');
    });
  });
});

describe('usePostAnalysisTasksForClasses metadata writes', () => {
  it('reserves the classesBulkMutation lane for every class write in turn', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const expectedOrder = contexts.map((context) => context.classFull.classId);
    const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const laneExecutions: string[] = [];

    const run = vi.fn((context: PostAnalysisContext) => {
      const gateIndex =
        context.classFull.classId === expectedOrder[FIRST_CLASS] ? FIRST_CLASS : SECOND_CLASS;
      return runApiQueuedTask(CLASSES_BULK_MUTATION_JOB_NAME, async () => {
        laneExecutions.push(context.classFull.classId);
        await gates[gateIndex].promise;
        return { status: 'succeeded' } as const;
      });
    });

    renderMultiContextOwner(toMultiContextScenario(contexts), [{ id: 'queued-probe', run }], false);

    await waitFor(() =>
      expect(getQueueState(CLASSES_BULK_MUTATION_JOB_NAME)).toEqual({ pending: 0, active: true })
    );
    expect(laneExecutions).toEqual([expectedOrder[FIRST_CLASS]]);

    await act(async () => gates[FIRST_CLASS].resolve());
    await waitFor(() => expect(laneExecutions).toEqual(expectedOrder));
    expect(getQueueState(CLASSES_BULK_MUTATION_JOB_NAME).active).toBe(true);

    await act(async () => gates[SECOND_CLASS].resolve());
    await waitFor(() =>
      expect(getQueueState(CLASSES_BULK_MUTATION_JOB_NAME)).toEqual({ pending: 0, active: false })
    );
  });
});

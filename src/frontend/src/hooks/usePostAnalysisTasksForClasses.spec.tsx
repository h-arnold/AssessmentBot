/**
 * Multi-context post-analysis lifecycle: concurrent class starts and queued writes.
 *
 * @remarks
 * The cases pin that one attach effect starts every class's tasks together, so
 * no class waits for another to settle, and that each class's metadata write
 * still reserves the shared `classesBulkMutation` queued lane.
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

/**
 * Builds one open gate per class, keyed by class ID.
 * @param {readonly string[]} classIds - The class IDs in surface order.
 * @returns {object} The gate map and its per-class lookup.
 */
function createClassGates(classIds: readonly string[]) {
  const gates = new Map(classIds.map((classId) => [classId, Promise.withResolvers<void>()]));
  const gateFor = (classId: string) => {
    const gate = gates.get(classId);
    if (!gate) throw new Error(`Expected a gate for class: ${classId}`);
    return gate;
  };
  return { gates, gateFor };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('usePostAnalysisTasksForClasses concurrent processing', () => {
  it('starts every class before either settles', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const classIds = contexts.map((context) => context.classFull.classId);
    const { gates, gateFor } = createClassGates(classIds);
    const started: string[] = [];
    let activeRuns = 0;
    let maxActiveRuns = 0;

    const run = vi.fn(async (context: PostAnalysisContext) => {
      started.push(context.classFull.classId);
      activeRuns += 1;
      maxActiveRuns = Math.max(maxActiveRuns, activeRuns);
      try {
        await gateFor(context.classFull.classId).promise;
      } finally {
        activeRuns -= 1;
      }
      return { status: 'succeeded' } as const;
    });

    const owner = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      [{ id: 'concurrent-probe', run }],
      false
    );

    await waitFor(() => expect(run).toHaveBeenCalledTimes(TWO_CLASSES));
    // Both classes start while neither has settled: no class gates another.
    expect(new Set(started)).toEqual(new Set(classIds));
    expect(maxActiveRuns).toBe(TWO_CLASSES);
    for (const classId of classIds) {
      expect(owner.read().outcomesByClassId.get(classId)?.[0].data.status).toBe('pending');
    }

    await act(async () => {
      for (const gate of gates.values()) gate.resolve();
    });
    await waitFor(() => {
      const { outcomesByClassId } = owner.read();
      // One entry per context: a last-wins map would expose only one class.
      expect(outcomesByClassId.size).toBe(TWO_CLASSES);
      for (const classId of classIds) {
        expect(outcomesByClassId.get(classId)?.[0].data.status).toBe('succeeded');
      }
    });
  });
});

describe('usePostAnalysisTasksForClasses metadata writes', () => {
  it('reserves the classesBulkMutation lane for every class write', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const classIds = contexts.map((context) => context.classFull.classId);
    const { gates, gateFor } = createClassGates(classIds);
    const laneExecutions: string[] = [];

    const run = vi.fn((context: PostAnalysisContext) => {
      return runApiQueuedTask(CLASSES_BULK_MUTATION_JOB_NAME, async () => {
        laneExecutions.push(context.classFull.classId);
        await gateFor(context.classFull.classId).promise;
        return { status: 'succeeded' } as const;
      });
    });

    renderMultiContextOwner(toMultiContextScenario(contexts), [{ id: 'queued-probe', run }], false);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(TWO_CLASSES));
    // Both writes reserve the lane before either executes: one active, one queued.
    await waitFor(() => expect(laneExecutions).toHaveLength(1));
    expect(getQueueState(CLASSES_BULK_MUTATION_JOB_NAME)).toEqual({ pending: 1, active: true });

    await act(async () => {
      for (const gate of gates.values()) gate.resolve();
    });
    // Each class's write went through the lane exactly once.
    await waitFor(() => expect(laneExecutions).toHaveLength(TWO_CLASSES));
    expect(new Set(laneExecutions)).toEqual(new Set(classIds));
    await waitFor(() =>
      expect(getQueueState(CLASSES_BULK_MUTATION_JOB_NAME)).toEqual({ pending: 0, active: false })
    );
  });
});

/**
 * Multi-context post-analysis lifecycle: schema-invalid isolation and snapshot sharing.
 *
 * @remarks
 * A schema-invalid context never throws out of the attach effect. It is logged
 * with its structured issues and recorded as one failed outcome per task, so the
 * remaining classes still run. Each per-class publish copies only the class whose
 * outcome changed; every other class keeps its previous published array.
 */

import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import {
  renderMultiContextOwner,
  toMultiContextScenario,
} from '@/test/abClass/multiContextPostAnalysisTestSupport';

const { mockLogFrontendError } = vi.hoisted(() => ({ mockLogFrontendError: vi.fn() }));

vi.mock('@/logging/frontendLogger', () => ({ logFrontendError: mockLogFrontendError, logFrontendEvent: vi.fn() }));

/** The attach-time boundary that owns schema diagnostics for a rejected context. */
const ATTACH_CONTEXT = 'usePostAnalysisTasks.attachAll';

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

/**
 * Build a type-valid context that fails the class/result identity refinement.
 *
 * @returns {PostAnalysisContext} A context whose identity check fails but whose class ID is still recoverable.
 */
function createMismatchedContext(): PostAnalysisContext {
  const fixture = createMetadataRefreshFixture('medium');
  return {
    ...fixture,
    averagingResult: { ...fixture.averagingResult, classId: 'mismatched-class-id' },
  };
}

describe('usePostAnalysisTasksForClasses schema-invalid isolation', () => {
  it('records a failed outcome for a schema-invalid class and keeps the valid class running', async () => {
    const valid = createMetadataRefreshFixture('small');
    const mismatched = createMismatchedContext();
    const run = vi.fn(async () => ({ status: 'succeeded' }) as const);

    const owner = renderMultiContextOwner(
      {
        entries: [
          { context: valid, committedClassId: valid.classFull.classId },
          { context: mismatched, committedClassId: mismatched.classFull.classId },
        ],
        committedClassIds: [valid.classFull.classId, mismatched.classFull.classId],
      },
      [{ id: 'isolation-probe', run }],
      false
    );

    await waitFor(() => {
      expect(owner.read().outcomesByClassId.get(valid.classFull.classId)).toEqual([
        { data: { taskId: 'isolation-probe', status: 'succeeded' }, error: null },
      ]);
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(valid);

    const rejected = owner.read().outcomesByClassId.get(mismatched.classFull.classId);
    expect(rejected).toHaveLength(1);
    expect(rejected?.[0].data).toEqual({ taskId: 'isolation-probe', status: 'failed' });
    expect(rejected?.[0].error).toBeInstanceOf(Error);

    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
    const [context, loggedError, metadata] = mockLogFrontendError.mock.calls[0];
    expect(context).toBe(ATTACH_CONTEXT);
    expect(loggedError).toBe(rejected?.[0].error);
    expect(metadata).toMatchObject({ classId: mismatched.classFull.classId });
    expect(metadata.zodIssues).toEqual((loggedError as { issues: unknown }).issues);
  });

  it('logs without a class ID and keys nothing when the class identity is unrecoverable', async () => {
    const valid = createMetadataRefreshFixture('small');
    const unrecoverable = {
      ...createMetadataRefreshFixture('medium'),
      classFull: undefined,
    } as unknown as PostAnalysisContext;
    const run = vi.fn(async () => ({ status: 'succeeded' }) as const);

    const owner = renderMultiContextOwner(
      {
        entries: [
          { context: valid, committedClassId: valid.classFull.classId },
          { context: unrecoverable, committedClassId: valid.classFull.classId },
        ],
        committedClassIds: [valid.classFull.classId],
      },
      [{ id: 'unkeyed-probe', run }],
      false
    );

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
    const [context, , metadata] = mockLogFrontendError.mock.calls[0];
    expect(context).toBe(ATTACH_CONTEXT);
    expect(metadata).not.toHaveProperty('classId');
    expect(metadata).toHaveProperty('zodIssues');
    expect(owner.read().outcomesByClassId.has(valid.classFull.classId)).toBe(true);
    expect(owner.read().outcomesByClassId.size).toBe(1);
  });
});

describe('usePostAnalysisTasksForClasses snapshot sharing', () => {
  it('copies only the settled class outcomes and reuses every unchanged array', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const classIds = contexts.map((context) => context.classFull.classId);
    const firstGate = Promise.withResolvers<{ status: 'succeeded' }>();
    const secondGate = Promise.withResolvers<{ status: 'succeeded' }>();
    const gates = [firstGate, secondGate];
    let call = 0;
    const run = vi.fn(async () => {
      const gate = gates[call];
      call += 1;
      return gate.promise;
    });

    const owner = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      [{ id: 'sharing-probe', run }],
      false
    );

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const afterFirstStart = owner.read().outcomesByClassId;
    const secondPending = afterFirstStart.get(classIds[1]);
    expect(secondPending).toEqual([
      { data: { taskId: 'sharing-probe', status: 'pending' }, error: null },
    ]);

    await act(async () => firstGate.resolve({ status: 'succeeded' }));
    await waitFor(() =>
      expect(owner.read().outcomesByClassId.get(classIds[0])?.[0].data.status).toBe('succeeded')
    );

    const afterFirstSettled = owner.read().outcomesByClassId;
    // The untouched class keeps its published array; only the settled class is copied.
    expect(afterFirstSettled.get(classIds[1])).toBe(secondPending);

    await act(async () => secondGate.resolve({ status: 'succeeded' }));
    await waitFor(() =>
      expect(owner.read().outcomesByClassId.get(classIds[1])?.[0].data.status).toBe('succeeded')
    );
    expect(owner.read().outcomesByClassId.get(classIds[0])).toBe(
      afterFirstSettled.get(classIds[0])
    );
  });
});

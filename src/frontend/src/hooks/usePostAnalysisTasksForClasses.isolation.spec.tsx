/**
 * Multi-context post-analysis lifecycle: schema-invalid isolation and snapshot sharing.
 *
 * @remarks
 * A schema-invalid context never throws out of the attach effect. It is logged
 * with its structured issues and recorded as one failed outcome per task, so the
 * remaining classes still run. Each per-class publish copies only the class whose
 * outcome changed; every other class keeps its previous published array. One
 * task's unexpected rejection is isolated at the completion boundary: it is
 * logged with its class ID and never stops a sibling task in the same class.
 */

import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import { REFRESH_AB_CLASS_METADATA_TASK_ID } from '@/services/dataAnalysis/postAnalysis/postAnalysisTasks';
import {
  renderMultiContextOwner,
  toMultiContextScenario,
} from '@/test/abClass/multiContextPostAnalysisTestSupport';

const { mockLogFrontendError } = vi.hoisted(() => ({ mockLogFrontendError: vi.fn() }));

vi.mock('@/logging/frontendLogger', () => ({ logFrontendError: mockLogFrontendError, logFrontendEvent: vi.fn() }));

/** The attach-time boundary that owns schema diagnostics for a rejected context. */
const ATTACH_CONTEXT = 'usePostAnalysisTasks.attachAll';

/** The completion boundary that owns unexpected task rejections. */
const COMPLETE_CONTEXT = 'usePostAnalysisTasks.complete';

/** The number of class contexts in the two-class cases. */
const TWO_CLASSES = 2;

/**
 * Builds one open gate per class, keyed by class ID.
 * @param {readonly string[]} classIds - The class IDs in surface order.
 * @returns {object} The per-class gate lookup.
 */
function createClassGates(classIds: readonly string[]) {
  const gates = new Map(
    classIds.map((classId) => [classId, Promise.withResolvers<{ status: 'succeeded' }>()])
  );
  const gateFor = (classId: string) => {
    const gate = gates.get(classId);
    if (!gate) throw new Error(`Expected a gate for class: ${classId}`);
    return gate;
  };
  return { gateFor };
}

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

describe('usePostAnalysisTasksForClasses task isolation', () => {
  it('keeps a sibling task running when one task fails', async () => {
    const context = createMetadataRefreshFixture('small');
    const classId = context.classFull.classId;
    const runRejection = new Error('metadata save failed');
    const failingGate = Promise.withResolvers<never>();
    const siblingGate = Promise.withResolvers<{ status: 'succeeded' }>();
    const failingRun = vi.fn(() => failingGate.promise);
    const siblingRun = vi.fn(() => siblingGate.promise);

    const owner = renderMultiContextOwner(
      toMultiContextScenario([context]),
      [
        { id: REFRESH_AB_CLASS_METADATA_TASK_ID, run: failingRun },
        { id: 'sibling-probe', run: siblingRun },
      ],
      false
    );
    // A host that refuses the failed metadata outcome's warning makes that
    // rejection surface at the completion boundary, per task.
    const warning = vi
      .spyOn(owner.notification(), 'warning')
      .mockImplementationOnce(() => {
        throw new Error('Host refused the warning.');
      });

    await waitFor(() => expect(siblingRun).toHaveBeenCalledTimes(1));
    expect(failingRun).toHaveBeenCalledTimes(1);

    await act(async () => failingGate.reject(runRejection));
    await act(async () => siblingGate.resolve({ status: 'succeeded' }));

    await waitFor(() => {
      const outcomes = owner.read().outcomesByClassId.get(classId);
      expect(outcomes).toEqual([
        {
          data: { taskId: REFRESH_AB_CLASS_METADATA_TASK_ID, status: 'failed' },
          error: expect.any(Error),
        },
        { data: { taskId: 'sibling-probe', status: 'succeeded' }, error: null },
      ]);
      expect(outcomes?.[0].error).toBe(runRejection);
    });

    // One completion-boundary diagnostic for the failed task, carrying its class.
    const completionLogs = mockLogFrontendError.mock.calls.filter(
      ([loggedContext]) => loggedContext === COMPLETE_CONTEXT
    );
    expect(completionLogs).toHaveLength(1);
    expect(completionLogs[0][1]).toBeInstanceOf(Error);
    expect(completionLogs[0][2]).toEqual({ classId });
    expect(warning).toHaveBeenCalledTimes(1);
  });
});

describe('usePostAnalysisTasksForClasses snapshot sharing', () => {
  it('copies only the settled class outcomes and reuses every unchanged array', async () => {
    const contexts = [
      createMetadataRefreshFixture('small'),
      createMetadataRefreshFixture('medium'),
    ];
    const classIds = contexts.map((context) => context.classFull.classId);
    const { gateFor } = createClassGates(classIds);
    const run = vi.fn((context: PostAnalysisContext) => gateFor(context.classFull.classId).promise);

    const owner = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      [{ id: 'sharing-probe', run }],
      false
    );

    await waitFor(() => expect(run).toHaveBeenCalledTimes(TWO_CLASSES));
    const afterBothStart = owner.read().outcomesByClassId;
    for (const classId of classIds) {
      expect(afterBothStart.get(classId)).toEqual([
        { data: { taskId: 'sharing-probe', status: 'pending' }, error: null },
      ]);
    }

    await act(async () => gateFor(classIds[0]).resolve({ status: 'succeeded' }));
    await waitFor(() =>
      expect(owner.read().outcomesByClassId.get(classIds[0])?.[0].data.status).toBe('succeeded')
    );

    const afterFirstSettled = owner.read().outcomesByClassId;
    // The untouched class keeps its published array; only the settled class is copied.
    expect(afterFirstSettled.get(classIds[1])).toBe(afterBothStart.get(classIds[1]));

    await act(async () => gateFor(classIds[1]).resolve({ status: 'succeeded' }));
    await waitFor(() =>
      expect(owner.read().outcomesByClassId.get(classIds[1])?.[0].data.status).toBe('succeeded')
    );
    // The already-settled class keeps its published array across the second settle.
    expect(owner.read().outcomesByClassId.get(classIds[0])).toBe(
      afterFirstSettled.get(classIds[0])
    );
  });
});

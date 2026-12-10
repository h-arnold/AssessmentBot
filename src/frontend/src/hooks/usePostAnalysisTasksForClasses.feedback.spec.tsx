/**
 * Multi-context post-analysis feedback: per-class notice identity and lifetime.
 *
 * @remarks
 * RED PHASE: `@/hooks/usePostAnalysisTasksForClasses` is the multi-context
 * deliverable and does not exist yet, so this suite fails at module resolution
 * until the hook is implemented. Once it exists, the cases pin that each class's
 * metadata warning has its own key (a failure for one class neither suppresses
 * nor destroys another's notice), that removing a class destroys only its own
 * notices, and that shrinking the committed selection destroys the departed
 * class's notices without reopening them.
 */

import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import type { PostAnalysisTaskDescriptor } from '@/services/dataAnalysis/postAnalysis/runPostAnalysisTasks';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';
import {
  METADATA_TASK_ID,
  SAVE_TITLE,
  completeNotificationLeave,
} from '@/test/abClass/postAnalysisFeedbackTestSupport';
import {
  renderMultiContextOwner,
  toMultiContextEntry,
  toMultiContextScenario,
  type MultiContextOwnerHarness,
  type PostAnalysisNotificationHost,
} from '@/test/abClass/multiContextPostAnalysisTestSupport';

/** A second class identity that shares the first class's assignment source signature. */
const SECOND_CLASS_ID = 'class-second';

/** The number of class contexts in the two-class cases. */
const TWO_CLASSES = 2;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

/**
 * Build two contexts whose attempt sources are identical.
 *
 * @remarks
 * Boundary fixture: no canonical profile repeats one class's assignment
 * signature under another class ID, and the notice key's class component is
 * only observable when every other component (owner, task, source) matches.
 *
 * @returns {readonly [PostAnalysisContext, PostAnalysisContext]} The two contexts.
 */
function createIdenticalSourceContexts(): readonly [PostAnalysisContext, PostAnalysisContext] {
  const first = createMetadataRefreshFixture('small');
  const second = structuredClone(first);
  second.classFull.classId = SECOND_CLASS_ID;
  second.averagingResult.classId = SECOND_CLASS_ID;
  return [first, second];
}

/**
 * Build a metadata registry whose runs fail one at a time under test control.
 *
 * @returns {object} The registry plus the per-run gates and the run double.
 */
function createSequentialFailingMetadata() {
  const gates = [Promise.withResolvers<never>(), Promise.withResolvers<never>()];
  let runIndex = 0;
  const run = vi.fn(() => {
    const gate = gates[runIndex];
    runIndex += 1;
    return gate.promise;
  });
  const tasks: readonly PostAnalysisTaskDescriptor[] = [{ id: METADATA_TASK_ID, run }];
  return { tasks, gates, run };
}

/**
 * Settle both class metadata runs as failures, in processing order.
 *
 * @param {ReturnType<typeof createSequentialFailingMetadata>} metadata - The gated metadata registry.
 * @param {ReturnType<typeof vi.spyOn>} warning - The host warning spy.
 * @returns {Promise<void>} Resolves once both warnings have been published.
 */
async function settleTwoMetadataFailures(
  metadata: ReturnType<typeof createSequentialFailingMetadata>,
  warning: ReturnType<typeof vi.spyOn>
): Promise<void> {
  await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(1));
  await act(async () => metadata.gates[0].reject(new Error('first save failed')));
  await waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(TWO_CLASSES));
  await act(async () => metadata.gates[1].reject(new Error('second save failed')));
  await waitFor(() => expect(warning).toHaveBeenCalledTimes(TWO_CLASSES));
}

/**
 * Resolve the notice that is currently animating out.
 *
 * @returns {Promise<HTMLElement>} The leaving notice element.
 */
async function findLeavingNotice(): Promise<HTMLElement> {
  return waitFor(() => {
    const leaving = document.querySelector('.ant-notification-fade-leave-active');
    expect(leaving).not.toBeNull();
    return leaving as HTMLElement;
  });
}

/**
 * Collect the notice keys from host warning calls.
 * @param {ReadonlyArray<Parameters<PostAnalysisNotificationHost['warning']>>} calls - The warning call arguments.
 * @returns {string[]} The keys in publication order.
 */
function warningKeys(
  calls: ReadonlyArray<Parameters<PostAnalysisNotificationHost['warning']>>
): string[] {
  return calls.map(([config]) => config.key as string);
}

describe('usePostAnalysisTasksForClasses per-class notice keys', () => {
  it.each([[0, 1] as const, [1, 0] as const])(
    'keeps the first class notice when the second class fails (%i then %i)',
    async (leadIndex, trailIndex) => {
      const contexts = createIdenticalSourceContexts();
      const ordered = [contexts[leadIndex], contexts[trailIndex]];
      const metadata = createSequentialFailingMetadata();
      const owner = renderMultiContextOwner(toMultiContextScenario(ordered), metadata.tasks, false);
      const warning = vi.spyOn(owner.notification(), 'warning');
      const destroy = vi.spyOn(owner.notification(), 'destroy');

      await settleTwoMetadataFailures(metadata, warning);

      const keys = warningKeys(warning.mock.calls);
      expect(new Set(keys).size).toBe(TWO_CLASSES);
      expect(keys[0]).toContain(ordered[0].classFull.classId);
      expect(keys[1]).toContain(ordered[1].classFull.classId);
      // Neither failure should destroy a notice. A no-argument destroy() that
      // cleared both would evade a key-specific assertion, so assert it was not
      // called at all, and that both notices are still mounted.
      expect(destroy).not.toHaveBeenCalled();
      expect(screen.getAllByRole('status')).toHaveLength(TWO_CLASSES);
    }
  );
});

describe('usePostAnalysisTasksForClasses notice lifetime', () => {
  it('destroys only the removed class notice when its context leaves the lifecycle', async () => {
    const contexts = createIdenticalSourceContexts();
    const [first, second] = contexts;
    const metadata = createSequentialFailingMetadata();
    const owner: MultiContextOwnerHarness = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      metadata.tasks,
      false
    );
    const warning = vi.spyOn(owner.notification(), 'warning');
    const destroy = vi.spyOn(owner.notification(), 'destroy');

    await settleTwoMetadataFailures(metadata, warning);
    const [firstKey, secondKey] = warningKeys(warning.mock.calls);

    owner.update({
      entries: [toMultiContextEntry(second)],
      committedClassIds: [second.classFull.classId],
    });

    await waitFor(() => expect(destroy).toHaveBeenCalledWith(firstKey));
    expect(destroy).not.toHaveBeenCalledWith(secondKey);
    await completeNotificationLeave(await findLeavingNotice());
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(SAVE_TITLE);
    expect(warningKeys(warning.mock.calls)).toEqual([firstKey, secondKey]);
    expect(firstKey).toContain(first.classFull.classId);
  });

  it('destroys the departed class notice when the committed selection shrinks without reopening it', async () => {
    const contexts = createIdenticalSourceContexts();
    const [first, second] = contexts;
    const metadata = createSequentialFailingMetadata();
    const owner = renderMultiContextOwner(toMultiContextScenario(contexts), metadata.tasks, false);
    const warning = vi.spyOn(owner.notification(), 'warning');
    const destroy = vi.spyOn(owner.notification(), 'destroy');

    await settleTwoMetadataFailures(metadata, warning);
    const [firstKey, secondKey] = warningKeys(warning.mock.calls);

    // The contexts stay attached; only the committed selection drops the first class.
    owner.update({
      entries: [toMultiContextEntry(first), toMultiContextEntry(second)],
      committedClassIds: [second.classFull.classId],
    });

    await waitFor(() => expect(destroy).toHaveBeenCalledWith(firstKey));
    expect(destroy).not.toHaveBeenCalledWith(secondKey);
    await completeNotificationLeave(await findLeavingNotice());
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(SAVE_TITLE);
    // The reattachment must not republish the departed class's warning.
    expect(warningKeys(warning.mock.calls)).toEqual([firstKey, secondKey]);
  });

  it('suppresses a pending class attempt that settles after its committed class is removed', async () => {
    const contexts = createIdenticalSourceContexts();
    const [first, second] = contexts;
    const metadata = createSequentialFailingMetadata();
    const owner = renderMultiContextOwner(toMultiContextScenario(contexts), metadata.tasks, false);
    const warning = vi.spyOn(owner.notification(), 'warning');

    await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(1));
    // The first class's metadata attempt is still pending when the teacher
    // removes it: the contexts stay attached through the deferral lag.
    owner.update({
      entries: [toMultiContextEntry(first), toMultiContextEntry(second)],
      committedClassIds: [second.classFull.classId],
    });

    await act(async () => metadata.gates[0].reject(new Error('late first save failed')));
    await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(TWO_CLASSES));
    // The departed class's late attempt must publish neither a warning nor a
    // reopened notice.
    expect(warning).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // The still-committed class's own attempt still reports its failure.
    await act(async () => metadata.gates[1].reject(new Error('second save failed')));
    await waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
    expect(warningKeys(warning.mock.calls)[0]).toContain(second.classFull.classId);
  });
});

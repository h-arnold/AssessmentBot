/**
 * Multi-context post-analysis feedback: per-class notice identity and lifetime.
 *
 * @remarks
 * The cases pin that each class's metadata warning has its own key (a failure
 * for one class neither suppresses nor destroys another's notice), that removing
 * a class destroys only its own notices, and that shrinking the committed
 * selection destroys the departed class's notices without reopening them.
 * Gates are keyed per class, so no case assumes one class settles before
 * another starts.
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
 * Build a metadata registry whose per-class runs are held open under test control.
 *
 * @param {readonly PostAnalysisContext[]} contexts - The class contexts in surface order.
 * @returns {object} The registry, per-class gate lookup, run double and reject helper.
 */
function createGatedFailingMetadata(contexts: readonly PostAnalysisContext[]) {
  const gates = new Map(
    contexts.map((context) => [context.classFull.classId, Promise.withResolvers<never>()])
  );
  const gateFor = (context: PostAnalysisContext) => {
    const gate = gates.get(context.classFull.classId);
    if (!gate) throw new Error(`Unexpected class: ${context.classFull.classId}`);
    return gate;
  };
  const run = vi.fn((context: PostAnalysisContext) => gateFor(context).promise);
  const rejectAll = (message: string): void => {
    for (const gate of gates.values()) gate.reject(new Error(message));
  };
  const tasks: readonly PostAnalysisTaskDescriptor[] = [{ id: METADATA_TASK_ID, run }];
  return { tasks, gateFor, run, rejectAll };
}

/**
 * Settle both class metadata runs as failures, then await both notices.
 *
 * @param {ReturnType<typeof createGatedFailingMetadata>} metadata - The gated metadata registry.
 * @param {ReturnType<typeof vi.spyOn>} warning - The host warning spy.
 * @returns {Promise<void>} Resolves once both warnings have been published.
 */
async function settleBothMetadataFailures(
  metadata: ReturnType<typeof createGatedFailingMetadata>,
  warning: ReturnType<typeof vi.spyOn>
): Promise<void> {
  await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(TWO_CLASSES));
  await act(async () => metadata.rejectAll('metadata save failed'));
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

/**
 * Collect the single notice key published for one class.
 * @param {ReadonlyArray<Parameters<PostAnalysisNotificationHost['warning']>>} calls - The warning call arguments.
 * @param {string} classId - The class whose key is wanted.
 * @returns {string} The one key containing the class ID.
 */
function noticeKeyFor(
  calls: ReadonlyArray<Parameters<PostAnalysisNotificationHost['warning']>>,
  classId: string
): string {
  const matches = warningKeys(calls).filter((key) => key.includes(classId));
  expect(matches).toHaveLength(1);
  return matches[0];
}

describe('usePostAnalysisTasksForClasses per-class notice keys', () => {
  it.each([[0, 1] as const, [1, 0] as const])(
    'keeps each class notice when both classes fail (contexts %i, %i)',
    async (leadIndex, trailIndex) => {
      const contexts = createIdenticalSourceContexts();
      const ordered = [contexts[leadIndex], contexts[trailIndex]];
      const metadata = createGatedFailingMetadata(ordered);
      const owner = renderMultiContextOwner(toMultiContextScenario(ordered), metadata.tasks, false);
      const warning = vi.spyOn(owner.notification(), 'warning');
      const destroy = vi.spyOn(owner.notification(), 'destroy');

      await settleBothMetadataFailures(metadata, warning);

      // Exactly one notice per class, each keyed independently of the other.
      const keys = warningKeys(warning.mock.calls);
      expect(keys).toHaveLength(TWO_CLASSES);
      for (const context of ordered) {
        expect(keys.filter((key) => key.includes(context.classFull.classId))).toHaveLength(1);
      }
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
    const metadata = createGatedFailingMetadata(contexts);
    const owner: MultiContextOwnerHarness = renderMultiContextOwner(
      toMultiContextScenario(contexts),
      metadata.tasks,
      false
    );
    const warning = vi.spyOn(owner.notification(), 'warning');
    const destroy = vi.spyOn(owner.notification(), 'destroy');

    await settleBothMetadataFailures(metadata, warning);
    const firstKey = noticeKeyFor(warning.mock.calls, contexts[0].classFull.classId);
    const secondKey = noticeKeyFor(warning.mock.calls, contexts[1].classFull.classId);

    owner.update({
      entries: [toMultiContextEntry(contexts[1])],
      committedClassIds: [contexts[1].classFull.classId],
    });

    await waitFor(() => expect(destroy).toHaveBeenCalledWith(firstKey));
    expect(destroy).not.toHaveBeenCalledWith(secondKey);
    await completeNotificationLeave(await findLeavingNotice());
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(SAVE_TITLE);
    // The reattachment must not publish a second notice for either class.
    expect(warning).toHaveBeenCalledTimes(TWO_CLASSES);
    expect(noticeKeyFor(warning.mock.calls, contexts[1].classFull.classId)).toBe(secondKey);
  });

  it('destroys the departed class notice when the committed selection shrinks without reopening it', async () => {
    const contexts = createIdenticalSourceContexts();
    const metadata = createGatedFailingMetadata(contexts);
    const owner = renderMultiContextOwner(toMultiContextScenario(contexts), metadata.tasks, false);
    const warning = vi.spyOn(owner.notification(), 'warning');
    const destroy = vi.spyOn(owner.notification(), 'destroy');

    await settleBothMetadataFailures(metadata, warning);
    const firstKey = noticeKeyFor(warning.mock.calls, contexts[0].classFull.classId);
    const secondKey = noticeKeyFor(warning.mock.calls, contexts[1].classFull.classId);

    // The contexts stay attached; only the committed selection drops the first class.
    owner.update({
      entries: [toMultiContextEntry(contexts[0]), toMultiContextEntry(contexts[1])],
      committedClassIds: [contexts[1].classFull.classId],
    });

    await waitFor(() => expect(destroy).toHaveBeenCalledWith(firstKey));
    expect(destroy).not.toHaveBeenCalledWith(secondKey);
    await completeNotificationLeave(await findLeavingNotice());
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(SAVE_TITLE);
    // The reattachment must not republish the departed class's warning.
    expect(warning).toHaveBeenCalledTimes(TWO_CLASSES);
    expect(noticeKeyFor(warning.mock.calls, contexts[0].classFull.classId)).toBe(firstKey);
  });

  it('suppresses a pending class attempt that settles after its committed class is removed', async () => {
    const contexts = createIdenticalSourceContexts();
    const metadata = createGatedFailingMetadata(contexts);
    const owner = renderMultiContextOwner(toMultiContextScenario(contexts), metadata.tasks, false);
    const warning = vi.spyOn(owner.notification(), 'warning');

    await waitFor(() => expect(metadata.run).toHaveBeenCalledTimes(TWO_CLASSES));
    // Both class attempts are still pending when the teacher removes the first
    // class: the contexts stay attached through the deferral lag.
    owner.update({
      entries: [toMultiContextEntry(contexts[0]), toMultiContextEntry(contexts[1])],
      committedClassIds: [contexts[1].classFull.classId],
    });

    await act(async () =>
      metadata.gateFor(contexts[0]).reject(new Error('late first save failed'))
    );
    // The departed class's late attempt still settles into the published state,
    // but must publish neither a warning nor a reopened notice.
    await waitFor(() => {
      expect(metadata.run).toHaveBeenCalledTimes(TWO_CLASSES);
      expect(
        owner.read().outcomesByClassId.get(contexts[0].classFull.classId)?.[0].data.status
      ).toBe('failed');
    });
    expect(warning).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // The still-committed class's own attempt still reports its failure.
    await act(async () => metadata.gateFor(contexts[1]).reject(new Error('second save failed')));
    await waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
    // The only notice belongs to the still-committed class.
    const keys = warningKeys(warning.mock.calls);
    expect(keys).toHaveLength(1);
    expect(keys.filter((key) => key.includes(contexts[0].classFull.classId))).toHaveLength(0);
    expect(keys[0]).toContain(contexts[1].classFull.classId);
  });
});

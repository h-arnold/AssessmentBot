/**
 * Unit tests for the partial-class notice owner (`PartialClassNoticeOwner`).
 *
 * @remarks
 * Pins the notice lifecycle the multi-class Heatmap plan assigns to the
 * feature-local owner: one set-keyed sticky warning per failed-class set, the
 * old key destroyed when the set changes, an unchanged set updated in place,
 * the excluded set emptying or the surface blocking destroying the notice
 * without opening a new one, dismissal memory that survives re-renders of the
 * same set but is cleared when the set changes, destruction limited to the
 * owner's own keys, and a StrictMode-replay-safe mount mirroring
 * `PostAnalysisFeedback`'s mount contract.
 *
 * Each entry carries the class's resolved display label (the caller
 * resolves it through `resolveClassDisplayName`); the owner owns only the
 * keying, dismissal memory and destruction lifecycle.
 */

import { describe, expect, it, vi, type Mock } from 'vitest';
import { PartialClassNoticeOwner, type PartialClassNoticeEntry } from './partialClassNotice';

/** A minimal notification-host double recording `warning` and `destroy` calls. */
type NotificationHostDouble = {
  warning: Mock;
  destroy: Mock;
};

/**
 * Build a notification-host double mirroring the App context's host surface.
 * @returns {NotificationHostDouble} A fresh double per test.
 */
function createNotificationHostDouble(): NotificationHostDouble {
  return { warning: vi.fn(), destroy: vi.fn() };
}

/** The failure kinds the exclusion taxonomy reports. */
type FailureKind = 'load' | 'analysis' | 'projection';

/**
 * Build one excluded-class notice entry with its resolved display label.
 * @param {string} classId - The excluded class's ID.
 * @param {string} classLabel - The class's resolved display label.
 * @param {FailureKind} kind - The failure kind reported for the class.
 * @returns {PartialClassNoticeEntry} The notice entry.
 */
function entry(classId: string, classLabel: string, kind: FailureKind): PartialClassNoticeEntry {
  return { classId, classLabel, kind };
}

/** The sticky warning title the plan assigns to the partial-class notice. */
const NOTICE_TITLE = 'Some classes could not be included';

/** Warning calls after re-evaluating an unchanged set: one update in place. */
const UNCHANGED_SET_CALLS = 2;
/** Warning calls after a set change: the old key destroyed, the new one opened. */
const CHANGED_SET_CALLS = 2;
/** Warning calls after dismissing, changing away and returning to a set. */
const RETURNED_SET_CALLS = 3;

/** Drain the microtask queue a deferred disposal waits on. */
async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('PartialClassNoticeOwner', () => {
  it('raises one sticky status warning naming each excluded class once', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load'), entry('c-1', 'Class 7A', 'analysis')]);

    expect(host.warning).toHaveBeenCalledTimes(1);
    const call = host.warning.mock.calls[0][0];
    expect(call).toEqual(
      expect.objectContaining({
        title: NOTICE_TITLE,
        duration: 0,
        closable: true,
        role: 'status',
      })
    );
    expect(call.description).toContain('Class 7A could not be analysed.');
    expect(call.description).toContain('Class 8B could not be loaded.');

    dismount();
  });

  it.each([
    { kind: 'load' as const, label: 'Class 7A', expected: 'Class 7A could not be loaded.' },
    { kind: 'analysis' as const, label: 'Class 8B', expected: 'Class 8B could not be analysed.' },
    {
      kind: 'projection' as const,
      label: 'Class 9C',
      expected: "Class 9C's results could not be prepared.",
    },
  ])('describes a $kind exclusion as "$expected"', ({ kind, label, expected }) => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-1', label, kind)]);

    expect(host.warning).toHaveBeenCalledTimes(1);
    expect(host.warning.mock.calls[0][0].description).toBe(expected);

    dismount();
  });

  it('keys the notice on the sorted failed-class set so an unchanged set updates in place', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load'), entry('c-1', 'Class 7A', 'analysis')]);
    const firstKey = host.warning.mock.calls[0][0].key;

    // The same set in a different order is the same set: the key is sorted, so
    // the re-evaluation updates the existing notice in place.
    owner.sync(host, [entry('c-1', 'Class 7A', 'analysis'), entry('c-2', 'Class 8B', 'load')]);

    expect(host.warning).toHaveBeenCalledTimes(UNCHANGED_SET_CALLS);
    expect(host.warning.mock.calls[1][0].key).toBe(firstKey);
    expect(host.destroy).not.toHaveBeenCalledWith(firstKey);

    dismount();
  });

  it('destroys the previous key when the failed set changes', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);
    const firstKey = host.warning.mock.calls[0][0].key;

    owner.sync(host, [entry('c-2', 'Class 8B', 'load'), entry('c-3', 'Class 9C', 'projection')]);

    expect(host.destroy).toHaveBeenCalledWith(firstKey);
    expect(host.warning).toHaveBeenCalledTimes(CHANGED_SET_CALLS);
    expect(host.warning.mock.calls[1][0].key).not.toBe(firstKey);

    dismount();
  });

  it('destroys the notice without opening a new one when the excluded set empties', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);
    const noticeKey = host.warning.mock.calls[0][0].key;

    owner.sync(host, []);

    expect(host.destroy).toHaveBeenCalledWith(noticeKey);
    expect(host.warning).toHaveBeenCalledTimes(1);

    dismount();
  });

  it('does not re-show a dismissed notice while the set is unchanged', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);
    const dismiss = host.warning.mock.calls[0][0].onClose as () => void;
    dismiss();

    // A later re-evaluation of the same set (an ordinary re-render) must not
    // reopen the dismissed notice.
    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);

    expect(host.warning).toHaveBeenCalledTimes(1);

    dismount();
  });

  it('clears the dismissal memory when the set changes and re-shows a previously dismissed set', () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);
    (host.warning.mock.calls[0][0].onClose as () => void)();

    // A changed set clears the dismissal memory and opens its own notice.
    owner.sync(host, [entry('c-2', 'Class 8B', 'load'), entry('c-3', 'Class 9C', 'analysis')]);
    expect(host.warning).toHaveBeenCalledTimes(CHANGED_SET_CALLS);

    // Returning to the previously dismissed set counts as a new set: re-show.
    owner.sync(host, [entry('c-2', 'Class 8B', 'load')]);
    expect(host.warning).toHaveBeenCalledTimes(RETURNED_SET_CALLS);

    dismount();
  });

  it('destroys only its own keys on unmount and never clears the whole host', async () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();
    const dismount = owner.mount();

    owner.sync(host, [entry('c-1', 'Class 7A', 'load')]);
    const ownedKey = host.warning.mock.calls[0][0].key as string;

    // A foreign notice shares the host; the owner must never touch it.
    host.warning.mockClear();
    host.warning({ key: 'foreign-notice', title: 'Another feature notice' });
    host.destroy.mockClear();

    dismount();
    await flushMicrotasks();

    const destroyCalls = host.destroy.mock.calls;
    expect(destroyCalls).toEqual([[ownedKey]]);
    // A zero-argument destroy clears every notice on the host, including the
    // foreign one — the owner must never use it.
    expect(host.destroy.mock.calls.some((call) => call.length === 0)).toBe(false);
  });

  it('survives a synchronous StrictMode mount replay without destroying owned notices', async () => {
    const owner = new PartialClassNoticeOwner('test-owner');
    const host = createNotificationHostDouble();

    const firstDismount = owner.mount();
    firstDismount();
    const secondDismount = owner.mount();

    owner.sync(host, [entry('c-1', 'Class 7A', 'load')]);
    const ownedKey = host.warning.mock.calls[0][0].key as string;

    await flushMicrotasks();
    // The replayed mount cancels the first cleanup's deferred disposal.
    expect(host.destroy).not.toHaveBeenCalled();

    secondDismount();
    await flushMicrotasks();
    expect(host.destroy).toHaveBeenCalledWith(ownedKey);
  });
});

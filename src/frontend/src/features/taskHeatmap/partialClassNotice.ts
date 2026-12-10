/**
 * Set-keyed sticky partial-class warning for the standalone Heatmaps surface.
 *
 * @remarks
 * The notice is keyed on the sorted failed-class set, not on the render: an
 * unchanged set updates the existing notification in place, and a changed set
 * destroys the previous key before a new one opens, so the old key is never
 * reused. The failed set is only final once every selected class has settled,
 * so the surface never publishes a provisional set while a class is pending —
 * and entering the blocking state or emptying the excluded set destroys the
 * outstanding notice without opening a new one. Dismissal memory survives only
 * while the set is unchanged; returning to a previously dismissed set counts
 * as a new set and re-shows. Mirrors `PostAnalysisFeedback`'s mount and
 * owned-key contract without subclassing it: the copy and the failed-set
 * identity are Heatmaps-specific, and the class is typed to notice entries
 * rather than `PostAnalysisTaskOutcome`.
 */

/**
 * The minimal notification-host surface the owner publishes through: the App
 * context's `warning` and per-key `destroy`. The full `NotificationInstance`
 * satisfies it structurally, and the shared host doubles mirror it with
 * recorded calls.
 */
type PartialClassNoticeHost = Readonly<{
  warning: (config: {
    key: string;
    title: string;
    description: string;
    duration: number;
    closable: boolean;
    role: 'status';
    onClose: () => void;
  }) => void;
  destroy: (key: string) => void;
}>;

/** The failure kinds the Heatmaps exclusion taxonomy reports. */
export type PartialClassNoticeKind = 'load' | 'analysis' | 'projection';

/** One excluded class's notice entry, with its caller-resolved display label. */
export type PartialClassNoticeEntry = Readonly<{
  classId: string;
  classLabel: string;
  kind: PartialClassNoticeKind;
}>;

/** The sticky warning title the plan assigns to the partial-class notice. */
const NOTICE_TITLE = 'Some classes could not be included';

/**
 * Plain-English sentence for one excluded class's failure kind.
 * @param {PartialClassNoticeKind} kind - The failure kind reported for the class.
 * @param {string} classLabel - The class's resolved display label.
 * @returns {string} The one-sentence description.
 */
function describeExclusion(kind: PartialClassNoticeKind, classLabel: string): string {
  switch (kind) {
    case 'load': {
      return `${classLabel} could not be loaded.`;
    }
    case 'analysis': {
      return `${classLabel} could not be analysed.`;
    }
    case 'projection': {
      return `${classLabel}'s results could not be prepared.`;
    }
  }
}

/**
 * Key the failed-class set on its sorted `(classId, kind)` pairs, so the same
 * set in a different order keeps one notice and a changed set opens a new key.
 * @param {readonly PartialClassNoticeEntry[]} entries - The excluded classes.
 * @returns {string} The set's identity key.
 */
function computeFailedSetKey(entries: readonly PartialClassNoticeEntry[]): string {
  const pairs = entries
    .map((entry) => [entry.classId, entry.kind] as const)
    .toSorted((left, right) => left[0].localeCompare(right[0]) || left[1].localeCompare(right[1]));
  return JSON.stringify(pairs);
}

/** Owns the partial-class warning's key lifecycle and mount-local dismissal memory. */
export class PartialClassNoticeOwner {
  private readonly ownerId: string;
  private readonly owned: Map<string, PartialClassNoticeHost>;
  private currentKey: string | null;
  private currentSetKey: string | null;
  private dismissedSetKey: string | null;
  private generation: number;
  private lifetime: object | null;

  /** Initialises mount-local ownership and an empty dismissal memory.
   * @param {string} ownerId - React mount identity, disambiguating shared-host owners.
   */
  constructor(ownerId: string) {
    this.ownerId = ownerId;
    this.owned = new Map();
    this.currentKey = null;
    this.currentSetKey = null;
    this.dismissedSetKey = null;
    this.generation = 0;
    this.lifetime = null;
  }

  /** Tracks actual owner departure; a synchronous StrictMode replay cancels disposal.
   * @returns {() => void} Marks departure immediately and disposes notices after replay.
   */
  mount(): () => void {
    const lifetime = {};
    this.lifetime = lifetime;
    return () => {
      this.lifetime = null;
      queueMicrotask(() => {
        if (this.lifetime === null) this.destroyOwned();
      });
    };
  }

  /** Re-evaluates the failed set on every settlement wave of the selected-class queries.
   * @param {PartialClassNoticeHost} host - Required existing App context API, never a new host.
   * @param {readonly PartialClassNoticeEntry[]} entries - The excluded classes; empty
   *   destroys the outstanding notice without opening a new one.
   * @returns {void} No notice is published while any selected class is pending; the
   *   caller gates the entries on settlement.
   */
  sync(host: PartialClassNoticeHost, entries: readonly PartialClassNoticeEntry[]): void {
    if (this.lifetime === null) {
      return;
    }
    if (entries.length === 0) {
      this.destroyOwned();
      this.currentKey = null;
      this.currentSetKey = null;
      this.dismissedSetKey = null;
      return;
    }
    const setKey = computeFailedSetKey(entries);
    if (setKey === this.currentSetKey) {
      // An unchanged set updates the existing notification in place; a dismissed
      // one stays dismissed until the set changes.
      if (this.dismissedSetKey === setKey || this.currentKey === null) {
        return;
      }
      this.publish(host, entries, this.currentKey, setKey);
      return;
    }
    this.destroyOwned();
    this.dismissedSetKey = null;
    this.generation += 1;
    const key = JSON.stringify([this.ownerId, setKey, this.generation]);
    this.currentKey = key;
    this.currentSetKey = setKey;
    this.publish(host, entries, key, setKey);
  }

  /** Publishes one sticky `role="status"` warning naming every excluded class.
   * @param {PartialClassNoticeHost} host - The App context's notification host.
   * @param {readonly PartialClassNoticeEntry[]} entries - The excluded classes.
   * @param {string} key - The notice's set-keyed identity.
   * @param {string} setKey - The failed set's identity, recorded on dismissal.
   * @returns {void} No retry affordance; retry stays on the surface's refresh control.
   */
  private publish(
    host: PartialClassNoticeHost,
    entries: readonly PartialClassNoticeEntry[],
    key: string,
    setKey: string
  ): void {
    const description = entries
      .map((entry) => describeExclusion(entry.kind, entry.classLabel))
      .join(' ');
    host.warning({
      key,
      title: NOTICE_TITLE,
      description,
      duration: 0,
      closable: true,
      role: 'status',
      onClose: () => {
        if (this.currentSetKey === setKey) {
          this.dismissedSetKey = setKey;
        }
        this.owned.delete(key);
      },
    });
    this.owned.set(key, host);
  }

  /** Disposes this owner's visible notices only; never clears the whole host. */
  private destroyOwned(): void {
    for (const [key, host] of this.owned) {
      host.destroy(key);
    }
    this.owned.clear();
  }
}

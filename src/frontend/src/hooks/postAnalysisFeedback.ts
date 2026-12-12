import type { App } from 'antd';
import type { PostAnalysisTaskOutcome } from '@/services/dataAnalysis/postAnalysis/runPostAnalysisTasks';
import { REFRESH_AB_CLASS_METADATA_TASK_ID } from '@/services/dataAnalysis/postAnalysis/postAnalysisTasks';

type NotificationHost = ReturnType<typeof App.useApp>['notification'];

/** One visible notice this owner opened, with the class that owns it. */
type OwnedNotice = Readonly<{
  host: NotificationHost;
  classId: string;
}>;

/** Owns metadata warning identity and dismissal memory, independently of effects. */
export class PostAnalysisFeedback {
  private readonly ownerId: string;
  private readonly shown: Set<string>;
  private readonly owned: Map<string, OwnedNotice>;
  private lifetime: object | null;

  /** Initialises mount-local ownership and dismissal memory.
   * @param {string} ownerId - React mount identity, disambiguating shared-host owners.
   */
  constructor(ownerId: string) {
    this.ownerId = ownerId;
    this.shown = new Set();
    this.owned = new Map();
    this.lifetime = null;
  }

  /** Tracks actual owner departure; synchronous StrictMode replay cancels disposal.
   * @returns {() => void} Marks departure immediately and disposes notices after replay.
   */
  mount(): () => void {
    const lifetime = {};
    this.lifetime = lifetime;
    return () => {
      this.lifetime = null;
      queueMicrotask(() => {
        if (this.lifetime === null) this.destroy();
      });
    };
  }

  /** Destroys only this owner's notices for classes absent from the committed selection.
   * @param {readonly string[]} committedClassIds - Classes that currently own feedback lifetime.
   * @returns {void} Leaves notices for still-selected classes untouched.
   * @remarks Dismissal memory lasts the mount, so a class that returns does not
   * reopen a notice the teacher already dismissed.
   */
  navigate(committedClassIds: readonly string[]): void {
    const committed = new Set(committedClassIds);
    for (const [key, notice] of this.owned) {
      if (committed.has(notice.classId)) continue;
      notice.host.destroy(key);
      this.owned.delete(key);
    }
  }

  /** Publishes safe metadata-only warning copy at most once per attempted source.
   * @param {NotificationHost} host - Required existing App context API, never a new host.
   * @param {string} classId - Class that owns the notice.
   * @param {string} source - Stable attempt identity.
   * @param {PostAnalysisTaskOutcome} outcome - Completed local task outcome.
   * @returns {void} No success feedback, actions or focus transfer.
   * @remarks A missing or incomplete host is a configuration error: this method
   * emits no fallback and lets the failure reach the completion boundary.
   */
  show(
    host: NotificationHost,
    classId: string,
    source: string,
    outcome: PostAnalysisTaskOutcome
  ): void {
    if (!this.isMetadataOwner(outcome) || outcome.data.status !== 'failed') return;
    const key = JSON.stringify([this.ownerId, classId, outcome.data.taskId, source]);
    if (this.shown.has(key)) return;
    const isSaved = outcome.data.confirmedPersistence === true;
    host.warning({
      key,
      title: isSaved ? 'Class summary refresh failed' : 'Class summary not saved',
      description: isSaved
        ? 'The class summary was saved, but refreshed data could not be loaded. Reload the page to refresh it.'
        : 'Analysis is ready, but the class summary could not be saved. Reload the page to try again.',
      duration: 0,
      closable: true,
      role: 'status',
      onClose: () => {
        this.owned.delete(key);
      },
    });
    this.shown.add(key);
    this.owned.set(key, { host, classId });
  }

  /** Checks whether this mounted owner handles the task's feedback.
   * @param {PostAnalysisTaskOutcome} outcome - Completed task.
   * @returns {boolean} Whether this is mounted metadata work.
   */
  private isMetadataOwner(outcome: PostAnalysisTaskOutcome): boolean {
    return this.lifetime !== null && outcome.data.taskId === REFRESH_AB_CLASS_METADATA_TASK_ID;
  }

  /** Disposes this owner's visible notices only; dismissal memory lasts the mount. */
  private destroy(): void {
    for (const [key, notice] of this.owned) notice.host.destroy(key);
    this.owned.clear();
  }
}

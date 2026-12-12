import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { App } from 'antd';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ZodError } from 'zod';
import { PostAnalysisFeedback } from './postAnalysisFeedback';
import { completePostAnalysisInvalidation } from './postAnalysisInvalidation';
import { logFrontendError } from '@/logging/frontendLogger';
import {
  PostAnalysisContextSchema,
  type PostAnalysisContext,
} from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import {
  runPostAnalysisTasks,
  validatePostAnalysisTasks,
  type PostAnalysisTaskDescriptor,
  type PostAnalysisTaskOutcome,
} from '@/services/dataAnalysis/postAnalysis/runPostAnalysisTasks';
import { sourceVersionSignature } from '@/services/dataAnalysis/postAnalysis/postAnalysisTasks';

/** Committed per-class post-analysis state, keyed by analysed class ID. */
export interface PostAnalysisByClassState {
  outcomesByClassId: ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]>;
}

interface PostAnalysisState {
  outcomes: PostAnalysisTaskOutcome[];
}

type AttemptKey = string | PostAnalysisContext;

/** One class context attached to the shared session for this effect run. */
interface AttachedClass {
  /** The caller's original context object, retained as the unkeyed attempt identity. */
  input: PostAnalysisContext;
  /** The parsed context the tasks execute against. */
  context: PostAnalysisContext;
  /** The class that owns this entry's outcomes and feedback. */
  classId: string;
  /** Committed feedback generation for this entry's class, if it is still committed. */
  generation: object | undefined;
  /** Mutable per-task outcomes, published as immutable copies. */
  outcomes: PostAnalysisTaskOutcome[];
}

/** Recovers the claimed class identifier from a schema-invalid context.
 * @param {PostAnalysisContext} input - Context that failed its schema check, so its shape is untrusted.
 * @returns {string | undefined} The claimed class identifier when a non-empty string, otherwise undefined.
 */
function recoverInvalidContextClassId(input: PostAnalysisContext): string | undefined {
  const classId: unknown = input.classFull?.classId;
  return typeof classId === 'string' && classId !== '' ? classId : undefined;
}

/** Mount-owned attempt storage and observable state, not a server-data cache. */
class PostAnalysisOwner {
  readonly feedback: PostAnalysisFeedback;
  private readonly attempts: Map<string, Map<AttemptKey, Promise<PostAnalysisTaskOutcome>>>;
  private readonly listeners: Set<() => void>;
  private readonly feedbackGenerations: Map<string, object>;
  private snapshot: PostAnalysisByClassState;

  /** Initialises mount-owned attempt storage and observable empty state.
   * @param {PostAnalysisFeedback} feedback - Independent notification lifecycle.
   */
  constructor(feedback: PostAnalysisFeedback) {
    this.feedback = feedback;
    this.attempts = new Map();
    this.listeners = new Set();
    this.feedbackGenerations = new Map();
    this.snapshot = { outcomesByClassId: new Map() };
  }

  getSnapshot = (): PostAnalysisByClassState => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Publishes the current per-class task states, sharing unchanged references.
   * @param {ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]>} working - Mutable per-class outcomes for this attach.
   * @param {ReadonlySet<string>} updatedClassIds - Classes whose outcomes changed since the last publish.
   * @returns {void} Notifies attached React subscribers.
   * @remarks Only updated classes' arrays are copied; every unchanged class reuses
   * the previous published reference, copied only when the class is new to the snapshot.
   */
  private publish(
    working: ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]>,
    updatedClassIds: ReadonlySet<string>
  ): void {
    const previous = this.snapshot.outcomesByClassId;
    const published = new Map<string, readonly PostAnalysisTaskOutcome[]>();
    for (const [classId, outcomes] of working) {
      const previousOutcomes = previous.get(classId);
      published.set(
        classId,
        updatedClassIds.has(classId) || previousOutcomes === undefined
          ? [...outcomes]
          : previousOutcomes
      );
    }
    this.snapshot = { outcomesByClassId: published };
    for (const listener of this.listeners) listener();
  }

  /** Tracks class ownership independently of analysis readiness.
   * @param {readonly string[]} committedClassIds - Classes that currently own feedback lifetime.
   * @returns {void} Invalidates late feedback from departed classes.
   * @remarks The committed set is the sole owner of feedback generations: a
   * generation exists exactly for a committed class, so an attached entry for a
   * class that has since left the set resolves no generation and cannot publish.
   */
  navigate(committedClassIds: readonly string[]): void {
    const committed = new Set(committedClassIds);
    for (const classId of this.feedbackGenerations.keys()) {
      if (!committed.has(classId)) this.feedbackGenerations.delete(classId);
    }
    for (const classId of committedClassIds) {
      if (!this.feedbackGenerations.has(classId)) this.feedbackGenerations.set(classId, {});
    }
    this.feedback.navigate(committedClassIds);
  }

  /** Attaches one committed effect to new or previously pending work.
   * @param {PostAnalysisContext | null} input - Explicit successful context or no work.
   * @param {readonly PostAnalysisTaskDescriptor[]} tasks - Ordered descriptors.
   * @param {QueryClient} queryClient - Shared server-state owner.
   * @param {ReturnType<typeof App.useApp>['notification']} notification - Existing App host API.
   * @returns {() => void} Detaches publication without aborting active network work.
   */
  attach(
    input: PostAnalysisContext | null,
    tasks: readonly PostAnalysisTaskDescriptor[],
    queryClient: QueryClient,
    notification: ReturnType<typeof App.useApp>['notification']
  ): () => void {
    return this.attachAll(input === null ? [] : [input], tasks, queryClient, notification);
  }

  /** Attaches one committed effect across every successful class context.
   * @param {readonly PostAnalysisContext[]} inputs - One context per class, in surface order.
   * @param {readonly PostAnalysisTaskDescriptor[]} tasks - Ordered descriptors.
   * @param {QueryClient} queryClient - Shared server-state owner.
   * @param {ReturnType<typeof App.useApp>['notification']} notification - Existing App host API.
   * @returns {() => void} Detaches publication without aborting active network work.
   * @remarks Entries run sequentially in array order: each class's task sequence settles
   * before the next class starts, so class writes never overlap inside one attach effect.
   * A schema-invalid context never throws out of the effect: it is logged with its
   * structured issues and recorded as one failed outcome per task, so the remaining
   * classes continue.
   */
  attachAll(
    inputs: readonly PostAnalysisContext[],
    tasks: readonly PostAnalysisTaskDescriptor[],
    queryClient: QueryClient,
    notification: ReturnType<typeof App.useApp>['notification']
  ): () => void {
    let isAttached = true;
    const detach = (): void => {
      isAttached = false;
    };
    // An empty context list is the explicit no-work request: it clears the
    // published state without validating a registry that will not run.
    if (inputs.length > 0) validatePostAnalysisTasks(tasks);
    const working = new Map<string, PostAnalysisTaskOutcome[]>();
    const entries: AttachedClass[] = [];
    for (const input of inputs) {
      const parsed = PostAnalysisContextSchema.safeParse(input);
      if (!parsed.success) {
        this.isolateInvalidContext(working, input, tasks, parsed.error);
        continue;
      }
      const classId = parsed.data.classFull.classId;
      const outcomes = tasks.map((task): PostAnalysisTaskOutcome => {
        return {
          data: { taskId: task.id, status: 'pending' },
          error: null,
        };
      });
      working.set(classId, outcomes);
      entries.push({
        input,
        context: parsed.data,
        classId,
        generation: this.feedbackGenerations.get(classId),
        outcomes,
      });
    }
    this.publish(working, new Set(working.keys()));

    const complete = async (): Promise<void> => {
      for (const entry of entries) {
        const runAt = async (index: number): Promise<void> => {
          if (index >= tasks.length) return;
          const task = tasks[index];
          // Key computation is execution too: a task-local failure must not break
          // the effect or prevent a later independent descriptor from starting.
          let key: AttemptKey;
          let descriptor = task;
          try {
            key = task.getAttemptKey ? task.getAttemptKey(entry.context) : entry.input;
          } catch (error: unknown) {
            key = entry.input;
            descriptor = {
              id: task.id,
              run: () => {
                throw error;
              },
            };
          }
          let taskAttempts = this.attempts.get(task.id);
          if (!taskAttempts) {
            taskAttempts = new Map();
            this.attempts.set(task.id, taskAttempts);
          }
          let attempt = taskAttempts.get(key);
          if (!attempt) {
            attempt = runPostAnalysisTasks(entry.context, [descriptor]).then((results) =>
              completePostAnalysisInvalidation(queryClient, entry.context, results[0])
            );
            taskAttempts.set(key, attempt);
          }
          entry.outcomes[index] = await attempt;
          if (isAttached) this.publish(working, new Set([entry.classId]));
          this.showFeedback(
            notification,
            entry.classId,
            key,
            entry.outcomes[index],
            entry.generation
          );
          await runAt(index + 1);
        };
        try {
          await runAt(0);
        } catch (error: unknown) {
          // Isolate one class's unexpected rejection so later classes still
          // start, and attribute the diagnostic to the class that raised it.
          logFrontendError('usePostAnalysisTasks.complete', error, { classId: entry.classId });
        }
      }
    };
    void complete();
    return detach;
  }

  /** Isolates a schema-invalid context instead of throwing out of the attach effect.
   * @param {Map<string, PostAnalysisTaskOutcome[]>} working - Mutable per-class outcomes for this attach.
   * @param {PostAnalysisContext} input - Context that failed its schema check, so its shape is untrusted.
   * @param {readonly PostAnalysisTaskDescriptor[]} tasks - Ordered descriptors, one failed outcome per task.
   * @param {ZodError<PostAnalysisContext>} error - Structured schema diagnostics for the rejected input.
   * @returns {void} Nothing; the class never runs.
   */
  private isolateInvalidContext(
    working: Map<string, PostAnalysisTaskOutcome[]>,
    input: PostAnalysisContext,
    tasks: readonly PostAnalysisTaskDescriptor[],
    error: ZodError<PostAnalysisContext>
  ): void {
    const classId = recoverInvalidContextClassId(input);
    logFrontendError(
      'usePostAnalysisTasks.attachAll',
      error,
      classId === undefined ? { zodIssues: error.issues } : { zodIssues: error.issues, classId }
    );
    // Without a recovered class ID this class cannot be keyed into the outcomes
    // map, so the structured log above is its only diagnostic.
    if (classId !== undefined) {
      working.set(
        classId,
        tasks.map((task) => ({ data: { taskId: task.id, status: 'failed' }, error }))
      );
    }
  }

  /** Resolves task-owned source identity for feedback.
   * @param {ReturnType<typeof App.useApp>['notification']} notification - Existing host API.
   * @param {string} classId - Class that owns the notice.
   * @param {AttemptKey} key - Task source version or original context identity.
   * @param {PostAnalysisTaskOutcome} outcome - Settled attempt result.
   * @param {object | undefined} generation - Committed class generation captured at attach time.
   * @returns {void} Offers the result to the metadata feedback owner.
   */
  private showFeedback(
    notification: ReturnType<typeof App.useApp>['notification'],
    classId: string,
    key: AttemptKey,
    outcome: PostAnalysisTaskOutcome,
    generation: object | undefined
  ): void {
    if (generation === undefined || generation !== this.feedbackGenerations.get(classId)) return;
    const source =
      typeof key === 'string' ? key : sourceVersionSignature(key.classFull.assignments);
    this.feedback.show(notification, classId, source, outcome);
  }
}

/** The mount-owned session services and committed state shared by both hooks. */
interface PostAnalysisSession {
  owner: PostAnalysisOwner;
  state: PostAnalysisByClassState;
  queryClient: QueryClient;
  notification: ReturnType<typeof App.useApp>['notification'];
}

/** Creates the mount-owned session shared by the single- and multi-context hooks.
 * @returns {PostAnalysisSession} The owner, its committed state and the acquired host APIs.
 */
export function usePostAnalysisSession(): PostAnalysisSession {
  const ownerId = useId();
  const queryClient = useQueryClient();
  const { notification } = App.useApp();
  const [owner] = useState(() => new PostAnalysisOwner(new PostAnalysisFeedback(ownerId)));
  const state = useSyncExternalStore(owner.subscribe, owner.getSnapshot);
  useEffect(() => owner.feedback.mount(), [owner]);
  return { owner, state, queryClient, notification };
}

/** Canonical shared extension point for post-analysis side effects.
 * @param {PostAnalysisContext | null} context - Successful validated analysis and unsliced class.
 * @param {readonly PostAnalysisTaskDescriptor[]} tasks - Ordered unique task descriptors.
 * @param {string | null} selectedClassId - Class ownership, independent of analysis readiness.
 * @returns {PostAnalysisState} Non-blocking per-task state and local technical Errors.
 * @remarks Register a descriptor in the production task factory to add a task. Each
 * task owns eligibility and an optional source-version key; unkeyed tasks run for
 * each new successful context object. Metadata-only refreshes do not retry keyed
 * work, including failures. Attempts last for this mount, across class navigation.
 * Effects start only after commit. StrictMode replay reattaches to cached promises;
 * cleanup suppresses stale state publication but never claims to abort queued writes.
 * Confirmed metadata attempts include both required query invalidations before
 * settling. Persistent feedback has a separate mount/class lifetime, so ordinary
 * effect detachment neither destroys nor reopens a dismissed warning, and a
 * readiness-driven null context for the same selected class does not suppress a
 * pending attempt's warning.
 */
export function usePostAnalysisTasks(
  context: PostAnalysisContext | null,
  tasks: readonly PostAnalysisTaskDescriptor[],
  selectedClassId: string | null
): PostAnalysisState {
  const { owner, state, queryClient, notification } = usePostAnalysisSession();
  useEffect(
    () => owner.navigate(selectedClassId === null ? [] : [selectedClassId]),
    [owner, selectedClassId]
  );
  useEffect(
    () => owner.attach(context, tasks, queryClient, notification),
    [owner, context, tasks, queryClient, notification, selectedClassId]
  );
  return useMemo(() => {
    const first = state.outcomesByClassId.values().next();
    const outcomes = first.done ? [] : [...first.value];
    return { outcomes };
  }, [state]);
}

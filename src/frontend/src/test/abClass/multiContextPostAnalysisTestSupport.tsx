/**
 * Harness for the multi-context post-analysis lifecycle suites.
 *
 * @remarks
 * Renders one `usePostAnalysisTasksForClasses` call over a controllable list of
 * class contexts and committed class IDs, beneath the real Ant Design `App`
 * notification host. The host is captured through a probe sibling rather than
 * mocking `App.useApp`, so a suite spies on exactly the notices the hook
 * publishes. Contexts reuse the canonical metadata-refresh fixtures.
 */

import { useLayoutEffect, useMemo, useState } from 'react';
import { App } from 'antd';
import { renderWithFrontendProviders } from '../renderWithFrontendProviders';
import { usePostAnalysisTasksForClasses } from '@/hooks/usePostAnalysisTasksForClasses';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import type { PostAnalysisTaskDescriptor } from '@/services/dataAnalysis/postAnalysis/runPostAnalysisTasks';

/** The notification host the real App context supplies. */
export type PostAnalysisNotificationHost = ReturnType<typeof App.useApp>['notification'];

/** One class entry: its successful context and its committed selection identity. */
export type MultiContextEntry = Readonly<{
  context: PostAnalysisContext;
  committedClassId: string;
}>;

/** The lifecycle's controllable inputs for one render. */
export type MultiContextScenario = Readonly<{
  entries: readonly MultiContextEntry[];
  committedClassIds: readonly string[];
}>;

/** The hook state captured from the latest commit. */
export type MultiContextHookState = ReturnType<typeof usePostAnalysisTasksForClasses>;

/** The rendered harness controls and observable state. */
export type MultiContextOwnerHarness = Readonly<{
  /** The hook state from the latest commit. */
  read: () => MultiContextHookState;
  /** Replace the lifecycle inputs. */
  update: (scenario: MultiContextScenario) => void;
  /** The real App notification host. */
  notification: () => PostAnalysisNotificationHost;
}> &
  ReturnType<typeof renderWithFrontendProviders>;

/**
 * Build one harness entry from a successful context.
 * @param {PostAnalysisContext} context - The class's successful context.
 * @returns {MultiContextEntry} The entry with its committed class identity.
 */
export function toMultiContextEntry(context: PostAnalysisContext): MultiContextEntry {
  return { context, committedClassId: context.classFull.classId };
}

/**
 * Build the lifecycle scenario for a list of contexts.
 * @param {readonly PostAnalysisContext[]} contexts - The successful contexts.
 * @returns {MultiContextScenario} Entries and committed IDs in the same order.
 */
export function toMultiContextScenario(
  contexts: readonly PostAnalysisContext[]
): MultiContextScenario {
  const entries = contexts.map((context) => toMultiContextEntry(context));
  return { entries, committedClassIds: entries.map((entry) => entry.committedClassId) };
}

/**
 * Render the multi-context hook over the supplied entries.
 * @param {MultiContextScenario} initialScenario - The initial lifecycle inputs.
 * @param {readonly PostAnalysisTaskDescriptor[]} tasks - The ordered task registry.
 * @param {boolean} isStrict - Whether to replay mount effects under StrictMode.
 * @returns {MultiContextOwnerHarness} The harness controls and observable state.
 */
export function renderMultiContextOwner(
  initialScenario: MultiContextScenario,
  tasks: readonly PostAnalysisTaskDescriptor[],
  isStrict: boolean
): MultiContextOwnerHarness {
  let observed: MultiContextHookState | null = null;
  let update: (scenario: MultiContextScenario) => void;
  let capturedNotification: PostAnalysisNotificationHost | null = null;

  /**
   * Captures the real host API during layout effects, before passive effects.
   * @returns {null} Renders nothing.
   */
  function HostProbe(): null {
    const app = App.useApp();
    useLayoutEffect(() => {
      capturedNotification = app.notification;
    }, [app]);
    return null;
  }

  /**
   * Observes one committed multi-context lifecycle.
   * @param {Readonly<{ entries: readonly MultiContextEntry[]; committedClassIds: readonly string[] }>} properties - The current inputs.
   * @returns {React.JSX.Element} A commit marker carrying the committed class count.
   */
  function Owner(
    properties: Readonly<{
      entries: readonly MultiContextEntry[];
      committedClassIds: readonly string[];
    }>
  ) {
    // Stable array identity while the scenario is unchanged, so a re-render
    // alone never looks like a selection change to the hook.
    const contexts = useMemo(
      () => properties.entries.map((entry) => entry.context),
      [properties.entries]
    );
    const state = usePostAnalysisTasksForClasses(contexts, properties.committedClassIds, tasks);
    useLayoutEffect(() => {
      observed = state;
    }, [state]);
    // A plain span: `<output>` has the implicit ARIA role `status`, which would be
    // counted by the feedback suite's notification queries.
    return <span data-testid="multi-context-owner">{properties.committedClassIds.length}</span>;
  }

  /**
   * Keeps the shared App host mounted while the lifecycle inputs change.
   * @returns {React.JSX.Element} The ordinary shared host and the lifecycle owner.
   */
  function Harness() {
    const [scenario, setScenario] = useState(initialScenario);
    useLayoutEffect(() => {
      update = setScenario;
    }, []);
    return (
      <App>
        <HostProbe />
        <Owner entries={scenario.entries} committedClassIds={scenario.committedClassIds} />
      </App>
    );
  }

  const view = renderWithFrontendProviders(<Harness />, {
    renderOptions: { reactStrictMode: isStrict },
  });
  return {
    ...view,
    read: () => {
      if (observed === null) throw new Error('Expected the multi-context hook to commit.');
      return observed;
    },
    update: (scenario: MultiContextScenario) => update(scenario),
    notification: () => {
      if (capturedNotification === null) {
        throw new Error('Expected the App notification host to be captured by the probe.');
      }
      return capturedNotification;
    },
  };
}

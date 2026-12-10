/**
 * Multi-context post-analysis lifecycle.
 *
 * @remarks
 * One hook call covers every analysed class because React's rules of hooks forbid
 * calling the lifecycle once per class. Both this hook and `usePostAnalysisTasks`
 * share one mount-owned session: the single-context form delegates to the same
 * `attachAll` with a one-entry array, so attempts, feedback identity and queued
 * metadata writes stay owned by one implementation.
 */

import { useEffect } from 'react';
import { usePostAnalysisSession, type PostAnalysisByClassState } from './usePostAnalysisTasks';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import type { PostAnalysisTaskDescriptor } from '@/services/dataAnalysis/postAnalysis/runPostAnalysisTasks';

/**
 * Runs the shared post-analysis lifecycle across one context per analysed class.
 *
 * @param {readonly PostAnalysisContext[]} contexts - Successful class contexts, in surface order.
 * @param {readonly string[]} committedClassIds - Classes that currently own feedback lifetime.
 * @param {readonly PostAnalysisTaskDescriptor[]} tasks - Ordered unique task descriptors.
 * @returns {PostAnalysisByClassState} Committed per-class task state and local technical Errors.
 * @remarks Contexts are processed sequentially inside one attach effect, in array
 * order, so a failed refresh for one class does not start or stop another's work.
 * `committedClassIds` is independent of analysis readiness: shrinking it destroys
 * only the departed classes' notices, and dismissal memory prevents a reattach
 * from reopening them. The hook acquires its query client and notification host
 * internally, exactly as the single-context hook does.
 */
export function usePostAnalysisTasksForClasses(
  contexts: readonly PostAnalysisContext[],
  committedClassIds: readonly string[],
  tasks: readonly PostAnalysisTaskDescriptor[]
): PostAnalysisByClassState {
  const { owner, state, queryClient, notification } = usePostAnalysisSession();
  useEffect(() => owner.navigate(committedClassIds), [owner, committedClassIds]);
  useEffect(
    () => owner.attachAll(contexts, tasks, queryClient, notification),
    [owner, contexts, tasks, queryClient, notification, committedClassIds]
  );
  return state;
}

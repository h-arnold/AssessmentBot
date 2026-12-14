import { useMemo, useState } from 'react';
import { usePostAnalysisTasks } from './usePostAnalysisTasks';
import { usePostAnalysisTasksForClasses } from './usePostAnalysisTasksForClasses';
import { createPostAnalysisTaskDescriptors } from '@/services/dataAnalysis/postAnalysis/postAnalysisTasks';
import type { PostAnalysisContext } from '@/services/dataAnalysis/postAnalysis/postAnalysis.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';

/** Runs shared post-analysis work only for a ready, complete analysis.
 *
 * @remarks
 * Single-class page eligibility/context wrapper, used by the class page (see
 * {@link usePagePostAnalysisTasksForClasses} for the multi-class form). It
 * memoises the context on its inputs, creates the production descriptor list once
 * per mount with a mount-scoped clock, and always forwards the committed selected
 * class ID so feedback ownership survives a readiness-driven `null` context.
 *
 * @param {'loading' | 'blocking' | 'ready'} status - Surface eligibility.
 * @param {ClassFull | null} classFull - Complete class source.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials - Live definitions.
 * @param {AveragingResult | null} averagingResult - Successful analysis.
 * @param {string | null} selectedClassId - Explicit selected-class lifetime.
 * @returns {void} Registers the shared task lifecycle.
 */
export function usePagePostAnalysisTasks(
  status: 'loading' | 'blocking' | 'ready',
  classFull: ClassFull | null,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null,
  averagingResult: AveragingResult | null,
  selectedClassId: string | null
): void {
  const [tasks] = useState(() => createPostAnalysisTaskDescriptors(() => new Date().toISOString()));
  const context = useMemo<PostAnalysisContext | null>(() => {
    if (
      status !== 'ready' ||
      classFull === null ||
      assignmentDefinitionPartials === null ||
      averagingResult === null
    )
      return null;
    return { classFull, assignmentDefinitionPartials, averagingResult };
  }, [status, classFull, assignmentDefinitionPartials, averagingResult]);
  usePostAnalysisTasks(context, tasks, selectedClassId);
}

/** Runs shared post-analysis work for every analysed class on a ready surface.
 *
 * @remarks
 * Multi-class form of {@link usePagePostAnalysisTasks}: one context per analysed
 * class, in selected-class order, gated by the same whole-surface `status`. An
 * entry with no successful analysis never reaches this wrapper, and a class with
 * no selected-definition instance forms no entry upstream. It delegates to the
 * multi-context hook, which owns sequential processing, per-class feedback
 * identity and the rules-of-hooks-safe single call for N classes. The committed
 * selection is forwarded for feedback lifetime, independent of readiness.
 *
 * @param {'loading' | 'blocking' | 'ready'} status - Surface eligibility.
 * @param {ReadonlyArray<{ classFull: ClassFull; averagingResult: AveragingResult }>} analysedClasses - Successful per-class analyses in selected-class order.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials - Live definitions.
 * @param {readonly string[]} selectedClassIds - Explicit committed class lifetime.
 * @returns {void} Registers the shared multi-class task lifecycle.
 */
export function usePagePostAnalysisTasksForClasses(
  status: 'loading' | 'blocking' | 'ready',
  analysedClasses: ReadonlyArray<{ classFull: ClassFull; averagingResult: AveragingResult }>,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null,
  selectedClassIds: readonly string[]
): void {
  const [tasks] = useState(() => createPostAnalysisTaskDescriptors(() => new Date().toISOString()));
  const contexts = useMemo<readonly PostAnalysisContext[]>(() => {
    if (status !== 'ready' || assignmentDefinitionPartials === null) return [];
    return analysedClasses.map(({ classFull, averagingResult }) => {
      return {
        classFull,
        assignmentDefinitionPartials,
        averagingResult,
      };
    });
  }, [status, analysedClasses, assignmentDefinitionPartials]);
  usePostAnalysisTasksForClasses(contexts, selectedClassIds, tasks);
}

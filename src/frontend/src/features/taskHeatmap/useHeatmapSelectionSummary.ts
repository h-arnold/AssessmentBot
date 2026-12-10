import { useEffect, useMemo } from 'react';
import { logPipelineError } from './heatmapsPipeline';
import { toError } from '@/errors/normaliseUnknownError';
import { DataAnalysisService } from '@/services/dataAnalysis/dataAnalysisService';
import {
  adaptAssignmentSummary,
  type SummaryCardsView,
} from '@/services/dataAnalysis/assignmentSummaryAdapter';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';

/**
 * Create the module-level `DataAnalysisService` instance.
 *
 * A factory function is used so that `vi.mock` patching of `DataAnalysisService`
 * as a function (not a class constructor) works correctly in tests. The cached
 * instance retains the mocked `analyse` function reference between renders.
 *
 * @returns {DataAnalysisService} A new service instance.
 */
function createAnalysisService(): DataAnalysisService {
  return new DataAnalysisService();
}

const _analysisService: DataAnalysisService = createAnalysisService();

export interface HeatmapSelectionSummaryResult {
  view: SummaryCardsView | null;
  error: Error | null;
}

/** The explanatory notice shown when more than one assignment definition is selected. */
const MULTIPLE_DEFINITIONS_NOTICE =
  'Multiple assignments are selected. Summaries are available for one assignment at a time. Select a single assignment definition to view its completeness and accuracy summaries.';

/** The explanatory notice shown when one definition covers several assignment instances. */
const REPEATED_INSTANCE_NOTICE =
  'This assignment definition covers more than one assignment in this class, so no single summary is shown.';

/**
 * Decide the no-summary explanation for the class's selected assignment instances.
 * @param {MergedHeatmapResult} heatmap - Ready heatmap with selected assignment identities.
 * @returns {SummaryCardsView | null} The explanatory view for more than one
 *   selected instance, or null when a single instance has one summary.
 */
function decideSelectionSummaryNotice(heatmap: MergedHeatmapResult): SummaryCardsView | null {
  const selectedDefinitionKeyCount = new Set(
    heatmap.sourceAssignments.map((entry) => entry.definitionKey)
  ).size;
  if (selectedDefinitionKeyCount > 1) return { message: MULTIPLE_DEFINITIONS_NOTICE };
  if (heatmap.sourceAssignments.length === 0) return null;
  if (heatmap.sourceAssignments.length > 1) return { message: REPEATED_INSTANCE_NOTICE };
  return null;
}

/**
 * Reuse single-assignment analysis, or explain why a merged selection has no summary.
 * @param {ClassFull | null} classFull - Loaded class and roster.
 * @param {AssignmentDefinitionPartialsResponse | null} partials - Loaded task definitions.
 * @param {MergedHeatmapResult | null} heatmap - Ready heatmap with selected assignment identities.
 * @returns {HeatmapSelectionSummaryResult} Adapted card data or an explicit failure.
 * @remarks
 * The decision keys on the selected assignment **definitions** (distinct
 * `definitionKey` values), never on `sourceAssignments.length`: one definition
 * may map to more than one assignment instance in a class, and only a single
 * instance of a single definition has one summary.
 */
function buildSelectionSummary(
  classFull: ClassFull | null,
  partials: AssignmentDefinitionPartialsResponse | null,
  heatmap: MergedHeatmapResult | null
): HeatmapSelectionSummaryResult {
  if (heatmap === null || classFull === null || partials === null)
    return { view: null, error: null };
  const notice = decideSelectionSummaryNotice(heatmap);
  if (notice !== null) return { view: notice, error: null };
  const assignment = heatmap.sourceAssignments[0];
  try {
    const summary = _analysisService.analyseAssignmentSummary(
      {
        filter: { classIds: [classFull.classId], analysisMode: 'absolute' },
        classes: [classFull],
        assignmentDefinitionPartials: partials,
      },
      classFull.classId,
      assignment.assignmentId
    );
    return { view: { summary: adaptAssignmentSummary(summary, heatmap.taskColumns) }, error: null };
  } catch (error: unknown) {
    return { view: null, error: toError(error) };
  }
}

/**
 * Prepare selection-scoped summaries and deduplicate failures across recomputations and remounts.
 * @param {ClassFull | null} classFull - The single selected class's loaded document;
 *   the owning surface supplies it only when exactly one class is selected.
 * @param {AssignmentDefinitionPartialsResponse | null} partials - Loaded task definitions.
 * @param {MergedHeatmapResult | null} heatmap - Ready selected heatmap.
 * @param {boolean} isReady - Whether the owning surface can display usable data.
 * @returns {HeatmapSelectionSummaryResult} Memoised presentation data and error state.
 */
export function useHeatmapSelectionSummary(
  classFull: ClassFull | null,
  partials: AssignmentDefinitionPartialsResponse | null,
  heatmap: MergedHeatmapResult | null,
  isReady: boolean
): HeatmapSelectionSummaryResult {
  const result = useMemo(
    () =>
      isReady ? buildSelectionSummary(classFull, partials, heatmap) : { view: null, error: null },
    [classFull, partials, heatmap, isReady]
  );
  const classId = classFull?.classId;
  const assignmentId = heatmap?.sourceAssignments[0]?.assignmentId;
  useEffect(() => {
    if (result.error !== null) {
      logPipelineError('useHeatmapSelectionSummary', result.error, { classId, assignmentId });
    }
  }, [result.error, classId, assignmentId]);
  return result;
}

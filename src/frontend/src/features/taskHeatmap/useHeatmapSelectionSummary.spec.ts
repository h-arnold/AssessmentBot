import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useHeatmapSelectionSummary } from './useHeatmapSelectionSummary';
import { runHeatmapsClassPipeline } from './heatmapsPipeline';
import { DataAnalysisService } from '@/services/dataAnalysis/dataAnalysisService';
import { adaptMetricsToMergedHeatmap } from '@/services/dataAnalysis/heatmapAdapter.merged';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import { mergeClassHeatmaps } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import type { AveragingAnalyserInput } from '@/services/dataAnalysis/dataAnalysis.zod';
import type {
  AssignmentPartial,
  ClassFull,
} from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import * as frontendLogger from '@/logging/frontendLogger';
import * as summaryAdapter from '@/services/dataAnalysis/assignmentSummaryAdapter';
import {
  buildInput,
  createAssignmentPartial,
  createSubmission,
  createSubmissionItem,
} from '@/test/dataAnalysis/fixtures';
import {
  MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
  MEDIUM_FIRST_CLASS,
  mediumSelectedInstanceIds,
} from '@/test/taskHeatmap/heatmapsPipelineFixtures';

const FIRST_ACCURACY = 4;
const SECOND_ACCURACY = 1;
const THIRD_ACCURACY = 2;
const TWO_ASSIGNMENTS = 2;
const SECOND_CALL = 2;
const THIRD_CALL = 3;
const ASSIGNMENT_IDS = ['a_001', 'a_002', 'a_003'];
const ACCURACY_SCORES = [FIRST_ACCURACY, SECOND_ACCURACY, THIRD_ACCURACY];
const INPUT = buildInput([
  {
    classId: 'c_001',
    studentIds: ['s_001'],
    assignments: ASSIGNMENT_IDS.map((assignmentId, index) => {
      return createAssignmentPartial({
        assignmentId,
        definitionKey: 'dk_algebra',
        submissions: [
          createSubmission('s_001', 'One', assignmentId, {
            t_001: createSubmissionItem('t_001', {
              completeness: { score: FIRST_ACCURACY },
              accuracy: { score: ACCURACY_SCORES[index] },
            }),
          }),
        ],
      });
    }),
  },
]);

/**
 * Build a real selection-scoped merged heatmap from the supplied input, filtered
 * to the supplied assignment instances.
 * @param {AveragingAnalyserInput} input - The source input whose class and partials are reused.
 * @param {string[]} assignmentIds - Selected assignment instances.
 * @returns {MergedHeatmapResult} Real merged presentation model for one selected class.
 */
function selectedHeatmapFrom(
  input: AveragingAnalyserInput,
  assignmentIds: string[]
): MergedHeatmapResult {
  const classFull = input.classes[0];
  const scopedInput = {
    ...input,
    classes: [
      {
        ...classFull,
        assignments: classFull.assignments.filter((assignment) =>
          assignmentIds.includes(assignment.assignmentId)
        ),
      },
    ],
  };
  const analysis = new DataAnalysisService().analyse(scopedInput)[0];
  const projection = adaptMetricsToMergedHeatmap(
    analysis,
    classFull,
    assignmentIds,
    input.assignmentDefinitionPartials
  );
  // The surface's summary path consumes the multi-class merged result: with
  // one selected class the class's single projection is merged with a
  // selected-class count of 1.
  return mergeClassHeatmaps([projection], 1);
}

/**
 * Build a real selection-scoped merged heatmap from the shared minimal
 * single-definition input.
 * @param {string[]} assignmentIds - Selected assignment instances.
 * @returns {MergedHeatmapResult} Real merged presentation model for one selected class.
 */
function selectedHeatmap(assignmentIds: string[]): MergedHeatmapResult {
  return selectedHeatmapFrom(INPUT, assignmentIds);
}

/** The repeated-instance notice copy the multi-class plan assigns. */
const REPEATED_INSTANCE_NOTICE =
  'This assignment definition covers more than one assignment in this class, so no single summary is shown.';

afterEach(() => vi.restoreAllMocks());

describe('Heatmaps selection summaries', () => {
  it('uses only the selected assignment and recomputes when selection changes', () => {
    const first = selectedHeatmap([ASSIGNMENT_IDS[0]]);
    const second = selectedHeatmap([ASSIGNMENT_IDS[1]]);
    const { result, rerender } = renderHook(
      ({ heatmap }) => {
        return useHeatmapSelectionSummary(
          INPUT.classes[0],
          INPUT.assignmentDefinitionPartials,
          heatmap,
          true
        );
      },
      { initialProps: { heatmap: first } }
    );
    expect(result.current.error).toBeNull();
    expect(result.current.view?.summary?.accuracy.rows[0].primaryValue).toBe('4.00/5');
    rerender({ heatmap: second });
    expect(result.current.view?.summary?.accuracy.rows[0].primaryValue).toBe('1.00/5');
  });

  it('does not run summary analysis for two or more instances sharing one task definition', () => {
    const heatmaps = [
      selectedHeatmap(ASSIGNMENT_IDS.slice(0, TWO_ASSIGNMENTS)),
      selectedHeatmap(ASSIGNMENT_IDS),
    ];
    const analyseSummary = vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary');
    for (const heatmap of heatmaps) {
      expect(heatmap.taskColumns).toHaveLength(1);
      const { result, unmount } = renderHook(() => {
        return useHeatmapSelectionSummary(
          INPUT.classes[0],
          INPUT.assignmentDefinitionPartials,
          heatmap,
          true
        );
      });
      expect(result.current.view?.message).toBe(REPEATED_INSTANCE_NOTICE);
      expect(result.current.view?.summary).toBeUndefined();
      expect(result.current.error).toBeNull();
      unmount();
    }
    expect(analyseSummary).not.toHaveBeenCalled();
  });

  it('does not expose summaries when required data or a selected heatmap is absent', () => {
    const heatmap = selectedHeatmap([ASSIGNMENT_IDS[0]]);
    const analyseSummary = vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary');
    const missingClass = renderHook(() =>
      useHeatmapSelectionSummary(null, INPUT.assignmentDefinitionPartials, heatmap, true)
    );
    const missingDefinitions = renderHook(() =>
      useHeatmapSelectionSummary(INPUT.classes[0], null, heatmap, true)
    );
    const missingHeatmap = renderHook(() =>
      useHeatmapSelectionSummary(INPUT.classes[0], INPUT.assignmentDefinitionPartials, null, true)
    );
    const loading = renderHook(() => {
      return useHeatmapSelectionSummary(
        INPUT.classes[0],
        INPUT.assignmentDefinitionPartials,
        heatmap,
        false
      );
    });
    for (const hook of [missingClass, missingDefinitions, missingHeatmap, loading]) {
      expect(hook.result.current).toEqual({ view: null, error: null });
    }
    expect(analyseSummary).not.toHaveBeenCalled();
  });

  it.each(['analysis', 'adaptor'] as const)(
    'clears stale evidence on %s failure and recovers after recomputation',
    (stage) => {
      const heatmap = selectedHeatmap([ASSIGNMENT_IDS[0]]);
      const error = new Error(`Selection summary ${stage} recovery failure`);
      const logError = vi.spyOn(frontendLogger, 'logFrontendError').mockImplementation(vi.fn());
      const { result, rerender } = renderHook(
        ({ heatmap }) => {
          return useHeatmapSelectionSummary(
            INPUT.classes[0],
            INPUT.assignmentDefinitionPartials,
            heatmap,
            true
          );
        },
        { initialProps: { heatmap } }
      );
      expect(result.current.error).toBeNull();
      expect(result.current.view?.summary?.accuracy.rows[0].primaryValue).toBe('4.00/5');

      const failure =
        stage === 'analysis'
          ? vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary')
          : vi.spyOn(summaryAdapter, 'adaptAssignmentSummary');
      failure.mockImplementation(() => {
        throw error;
      });
      rerender({ heatmap: { ...heatmap } });
      expect(result.current).toEqual({ view: null, error });
      expect(logError).toHaveBeenCalledExactlyOnceWith('useHeatmapSelectionSummary', error, {
        classId: INPUT.classes[0].classId,
        assignmentId: ASSIGNMENT_IDS[0],
      });

      failure.mockRestore();
      rerender({ heatmap: selectedHeatmap([ASSIGNMENT_IDS[1]]) });
      expect(result.current.error).toBeNull();
      expect(result.current.view?.summary?.accuracy.rows[0].primaryValue).toBe('1.00/5');
      expect(logError).toHaveBeenCalledTimes(1);
    }
  );

  it('suppresses identical diagnostics across recomputations and remounts', () => {
    const heatmap = selectedHeatmap([ASSIGNMENT_IDS[0]]);
    const message = 'Selection summary repeated diagnostic';
    const analyseSummary = vi
      .spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary')
      .mockImplementation(() => {
        throw new Error(message);
      });
    const logError = vi.spyOn(frontendLogger, 'logFrontendError').mockImplementation(vi.fn());
    const { result, rerender, unmount } = renderHook(
      ({ heatmap }) => {
        return useHeatmapSelectionSummary(
          INPUT.classes[0],
          INPUT.assignmentDefinitionPartials,
          heatmap,
          true
        );
      },
      { initialProps: { heatmap } }
    );
    expect(result.current.view).toBeNull();
    expect(result.current.error?.message).toBe(message);
    rerender({ heatmap: { ...heatmap } });
    expect(analyseSummary).toHaveBeenCalledTimes(SECOND_CALL);
    expect(logError).toHaveBeenCalledTimes(1);
    unmount();

    const remounted = renderHook(() => {
      return useHeatmapSelectionSummary(
        INPUT.classes[0],
        INPUT.assignmentDefinitionPartials,
        heatmap,
        true
      );
    });
    expect(remounted.result.current.view).toBeNull();
    expect(remounted.result.current.error?.message).toBe(message);
    expect(analyseSummary).toHaveBeenCalledTimes(THIRD_CALL);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('logs distinct failures on the same mounted selection', () => {
    const heatmap = selectedHeatmap([ASSIGNMENT_IDS[0]]);
    const firstError = new Error('Selection summary first distinct diagnostic');
    const secondError = new Error('Selection summary second distinct diagnostic');
    const analyseSummary = vi
      .spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary')
      .mockImplementation(() => {
        throw firstError;
      });
    const logError = vi.spyOn(frontendLogger, 'logFrontendError').mockImplementation(vi.fn());
    const { result, rerender } = renderHook(
      ({ heatmap }) => {
        return useHeatmapSelectionSummary(
          INPUT.classes[0],
          INPUT.assignmentDefinitionPartials,
          heatmap,
          true
        );
      },
      { initialProps: { heatmap } }
    );
    expect(result.current).toEqual({ view: null, error: firstError });
    analyseSummary.mockImplementation(() => {
      throw secondError;
    });
    rerender({ heatmap: { ...heatmap } });
    expect(result.current).toEqual({ view: null, error: secondError });
    const metadata = { classId: INPUT.classes[0].classId, assignmentId: ASSIGNMENT_IDS[0] };
    expect(logError).toHaveBeenNthCalledWith(1, 'useHeatmapSelectionSummary', firstError, metadata);
    expect(logError).toHaveBeenNthCalledWith(
      SECOND_CALL,
      'useHeatmapSelectionSummary',
      secondError,
      metadata
    );
    expect(logError).toHaveBeenCalledTimes(SECOND_CALL);
  });

  it('logs the same message separately for different assignments', () => {
    const first = selectedHeatmap([ASSIGNMENT_IDS[0]]);
    const second = selectedHeatmap([ASSIGNMENT_IDS[1]]);
    const error = new Error('Selection summary assignment-specific diagnostic');
    vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary').mockImplementation(() => {
      throw error;
    });
    const logError = vi.spyOn(frontendLogger, 'logFrontendError').mockImplementation(vi.fn());
    const { result, rerender } = renderHook(
      ({ heatmap }) => {
        return useHeatmapSelectionSummary(
          INPUT.classes[0],
          INPUT.assignmentDefinitionPartials,
          heatmap,
          true
        );
      },
      { initialProps: { heatmap: first } }
    );
    expect(result.current).toEqual({ view: null, error });
    rerender({ heatmap: second });
    expect(result.current).toEqual({ view: null, error });
    expect(logError).toHaveBeenNthCalledWith(1, 'useHeatmapSelectionSummary', error, {
      classId: INPUT.classes[0].classId,
      assignmentId: ASSIGNMENT_IDS[0],
    });
    expect(logError).toHaveBeenNthCalledWith(SECOND_CALL, 'useHeatmapSelectionSummary', error, {
      classId: INPUT.classes[0].classId,
      assignmentId: ASSIGNMENT_IDS[1],
    });
    expect(logError).toHaveBeenCalledTimes(SECOND_CALL);
  });
});

// Canonical `medium` derivation for the assignment-definition decision: the
// profile covers both summary decisions inside one class (class-0 repeats the
// shared definition; several distinct definitions exist) and each heatmap is
// built through the real per-class pipeline and merge. Submission-bearing
// instances only, because the corpus completion bands leave some instances
// empty and a definition with no analysed evidence would project the adapter's
// missing-metric diagnostic, which this suite does not pin.

/** The canonical `medium` class document the summary decisions exercise. */
const SUMMARY_CLASS: ClassFull = MEDIUM_FIRST_CLASS;

/** The canonical `medium` definition registry the summary decisions exercise. */
const SUMMARY_CLASS_PARTIALS = MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS;

/**
 * Read one assignment instance back from the class document.
 * @param {ClassFull} classFull - The class document to read.
 * @param {string} assignmentId - The instance's ID.
 * @returns {AssignmentPartial} The instance record.
 */
function instanceRecord(classFull: ClassFull, assignmentId: string): AssignmentPartial {
  const assignment = classFull.assignments.find(
    (candidate) => candidate.assignmentId === assignmentId
  );
  if (assignment === undefined) {
    throw new Error(`Summary fixture: ${classFull.classId} carries no ${assignmentId}.`);
  }
  return assignment;
}

/**
 * Derive two instances of distinct definitions that carry submission evidence,
 * in class order, with their definition keys read back for the expectation.
 * @returns {{ instanceIds: string[]; definitionKeys: string[] }} The first two
 *   distinct evidence-bearing definitions' instance IDs and keys.
 */
function twoDistinctDefinitionInstances(): {
  instanceIds: string[];
  definitionKeys: string[];
} {
  const evidenceBearing = SUMMARY_CLASS.assignments.filter(
    (assignment) => assignment.submissions.length > 0
  );
  const picked: Array<{ assignmentId: string; definitionKey: string }> = [];
  for (const assignment of evidenceBearing) {
    if (picked.every((entry) => entry.definitionKey !== assignment.assignmentDefinitionKey)) {
      picked.push({
        assignmentId: assignment.assignmentId,
        definitionKey: assignment.assignmentDefinitionKey,
      });
    }
  }
  if (picked.length < TWO_ASSIGNMENTS) {
    throw new Error(
      `Summary fixture: ${SUMMARY_CLASS.classId} must carry two submission-bearing definitions.`
    );
  }
  return {
    instanceIds: picked.slice(0, TWO_ASSIGNMENTS).map((entry) => entry.assignmentId),
    definitionKeys: picked.slice(0, TWO_ASSIGNMENTS).map((entry) => entry.definitionKey),
  };
}

/**
 * Build a real merged heatmap for the single selected corpus class, scoped to
 * the supplied assignment instances.
 * @param {readonly string[]} instanceIds - The selected assignment instances.
 * @returns {MergedHeatmapResult} The merged result the surface would hold.
 */
function corpusClassHeatmap(instanceIds: readonly string[]): MergedHeatmapResult {
  const outcome = runHeatmapsClassPipeline(SUMMARY_CLASS, SUMMARY_CLASS_PARTIALS, instanceIds);
  if (outcome.status !== 'analysed' || outcome.classProjection === null) {
    throw new Error(
      `Summary fixture: ${SUMMARY_CLASS.classId} did not project (status "${outcome.status}").`
    );
  }
  return mergeClassHeatmaps([outcome.classProjection], 1);
}

describe('Heatmaps selection summaries — assignment-definition decision', () => {
  /** The multiple-definitions notice copy the multi-class plan assigns. */
  const MULTIPLE_DEFINITIONS_NOTICE =
    'Multiple assignments are selected. Summaries are available for one assignment at a time. Select a single assignment definition to view its completeness and accuracy summaries.';

  it('uses the multiple-definitions notice when one class has more than one selected definition', () => {
    const analyseSummary = vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary');
    // Two selected instances across two DISTINCT definitions in the class.
    const distinct = twoDistinctDefinitionInstances();
    const heatmap = corpusClassHeatmap(distinct.instanceIds);
    expect(heatmap.sourceAssignments.map((entry) => entry.definitionKey)).toEqual(
      distinct.definitionKeys
    );

    const { result } = renderHook(() =>
      useHeatmapSelectionSummary(SUMMARY_CLASS, SUMMARY_CLASS_PARTIALS, heatmap, true)
    );

    expect(result.current.view?.message).toBe(MULTIPLE_DEFINITIONS_NOTICE);
    expect(result.current.view?.summary).toBeUndefined();
    expect(result.current.error).toBeNull();
    expect(analyseSummary).not.toHaveBeenCalled();
  });

  it('uses the repeated-instance notice when one definition covers more than one assignment in the class', () => {
    const analyseSummary = vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary');
    // Two selected instances of the SAME definition in the class: the corpus
    // repeats the selected definition inside the class.
    const repeatedIds = mediumSelectedInstanceIds(SUMMARY_CLASS);
    if (repeatedIds.length < TWO_ASSIGNMENTS) {
      throw new Error('Summary fixture: the selected definition must repeat within the class.');
    }
    const selectedKeys = repeatedIds.map(
      (instanceId) => instanceRecord(SUMMARY_CLASS, instanceId).assignmentDefinitionKey
    );
    if (new Set(selectedKeys).size !== 1) {
      throw new Error('Summary fixture: the derived instances must share one definition.');
    }
    const heatmap = corpusClassHeatmap(repeatedIds);
    expect(heatmap.sourceAssignments.map((entry) => entry.definitionKey)).toEqual(selectedKeys);

    const { result } = renderHook(() =>
      useHeatmapSelectionSummary(SUMMARY_CLASS, SUMMARY_CLASS_PARTIALS, heatmap, true)
    );

    expect(result.current.view?.message).toBe(REPEATED_INSTANCE_NOTICE);
    expect(result.current.view?.summary).toBeUndefined();
    expect(result.current.error).toBeNull();
    expect(analyseSummary).not.toHaveBeenCalled();
  });

  it('decides the notice by distinct definition keys, not the selected instance count', () => {
    const analyseSummary = vi.spyOn(DataAnalysisService.prototype, 'analyseAssignmentSummary');
    const repeatedInstanceIds = mediumSelectedInstanceIds(SUMMARY_CLASS);
    const distinctInstances = twoDistinctDefinitionInstances();
    const repeatedDefinition = corpusClassHeatmap(repeatedInstanceIds);
    const distinctDefinitions = corpusClassHeatmap(distinctInstances.instanceIds);

    const repeated = renderHook(() => {
      return useHeatmapSelectionSummary(
        SUMMARY_CLASS,
        SUMMARY_CLASS_PARTIALS,
        repeatedDefinition,
        true
      );
    });
    const distinct = renderHook(() => {
      return useHeatmapSelectionSummary(
        SUMMARY_CLASS,
        SUMMARY_CLASS_PARTIALS,
        distinctDefinitions,
        true
      );
    });

    // Both selections hold two instances; only the distinct-definition one is
    // "multiple assignments" in the definition-keyed decision.
    expect(repeated.result.current.view?.message).toBe(REPEATED_INSTANCE_NOTICE);
    expect(distinct.result.current.view?.message).toBe(MULTIPLE_DEFINITIONS_NOTICE);
    expect(analyseSummary).not.toHaveBeenCalled();
  });
});

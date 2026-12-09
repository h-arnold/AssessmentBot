/**
 * Tests for the `runHeatmapsClassPipeline` per-class entry point (red
 * contract): the pipeline must shape each class to its own instances, analyse
 * it once, and project it through the merged adapter.
 *
 * @remarks
 * Split from `heatmapsPipeline.spec.ts` so that file stays under the 500-line
 * warn before the green-phase assertions land; the mock registrations mirror
 * the main spec's so the entry point's collaborators resolve the same way.
 * Class documents and the definition registry come from the canonical
 * synthetic `medium` profile; only the mocked analyser and adapter outputs
 * are hand-built, because the corpus commits no analysis outputs.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as heatmapsPipelineModule from './heatmapsPipeline';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AveragingResult } from '@/services/dataAnalysis/dataAnalysis.zod';
import type { MergedHeatmapResult } from '@/services/dataAnalysis/heatmapAdapter.merged';
import {
  makeAveragingResult,
  makeMergedResult,
  MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
  MEDIUM_FIRST_CLASS,
  MEDIUM_FIRST_CLASS_ID,
  MEDIUM_SECOND_CLASS,
  MEDIUM_SECOND_CLASS_ID,
  mediumSelectedInstanceIds,
} from '@/test/taskHeatmap/heatmapsPipelineFixtures';
import { TWO_CLASS_ANALYSE_CALLS } from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';

const { mockAnalyse, mockAdaptMergedHeatmap, mockLogFrontendError } = vi.hoisted(() => {
  return {
    mockAnalyse: vi.fn(),
    mockAdaptMergedHeatmap: vi.fn(),
    mockLogFrontendError: vi.fn(),
  };
});

vi.mock('@/services/dataAnalysis/dataAnalysisService', () => {
  return {
    DataAnalysisService: vi.fn().mockImplementation(function () {
      return { analyse: mockAnalyse };
    }),
  };
});

vi.mock('@/services/dataAnalysis/heatmapAdapter.merged', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    adaptMetricsToMergedHeatmap: mockAdaptMergedHeatmap,
  };
});

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: mockLogFrontendError,
    logFrontendEvent: vi.fn(),
  };
});

afterEach(() => {
  vi.resetAllMocks();
});

/** The per-class outcome union the pipeline must expose (red contract). */
type HeatmapsClassAnalysisOutcome =
  | Readonly<{
      status: 'analysed';
      averagingResult: AveragingResult;
      mergedResult: MergedHeatmapResult;
    }>
  | Readonly<{ status: 'skipped' }>
  | Readonly<{ status: 'excluded'; kind: 'analysis' | 'projection'; error: Error }>;

/** The per-class entry-point signature the pipeline must expose. */
type RunHeatmapsClassPipeline = (
  classFull: ClassFull,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse,
  selectedAssignmentIds: readonly string[]
) => HeatmapsClassAnalysisOutcome;

type AnalysedClassOutcome = Extract<HeatmapsClassAnalysisOutcome, { status: 'analysed' }>;
type ExcludedClassOutcome = Extract<HeatmapsClassAnalysisOutcome, { status: 'excluded' }>;

/** The analyser-input fields the per-class shaping assertions read back. */
type MockAnalyserInput = {
  filter: { classIds: readonly string[]; analysisMode: string };
  classes: ReadonlyArray<{
    classId: string;
    assignments: ReadonlyArray<{ assignmentId: string }>;
  }>;
};

/**
 * Read the per-class entry point through the module namespace so the suite
 * collects while the export is still missing; the guard names the missing
 * behaviour as the red failure.
 *
 * @returns {RunHeatmapsClassPipeline} The implemented entry point.
 */
function requireRunHeatmapsClassPipeline(): RunHeatmapsClassPipeline {
  const entry = (
    heatmapsPipelineModule as unknown as {
      runHeatmapsClassPipeline?: RunHeatmapsClassPipeline;
    }
  ).runHeatmapsClassPipeline;
  if (typeof entry !== 'function') {
    throw new TypeError('runHeatmapsClassPipeline is not implemented on heatmapsPipeline');
  }
  return entry;
}

/**
 * Read one mocked `analyse` call's input by call index.
 *
 * @param {number} callIndex - The call to read.
 * @returns {MockAnalyserInput} The analyser input for that call.
 */
function analyserInputForCall(callIndex: number): MockAnalyserInput {
  return mockAnalyse.mock.calls[callIndex][0] as MockAnalyserInput;
}

describe('heatmapsPipeline — runHeatmapsClassPipeline per-class entry point', () => {
  it('analyses each class once, shaped to that class only, returning both results', () => {
    const runHeatmapsClassPipeline = requireRunHeatmapsClassPipeline();
    const [firstResult, secondResult] = [makeAveragingResult(), makeAveragingResult()];
    const [firstMerged, secondMerged] = [makeMergedResult(), makeMergedResult()];
    mockAnalyse.mockReturnValueOnce([firstResult]).mockReturnValueOnce([secondResult]);
    mockAdaptMergedHeatmap.mockReturnValueOnce(firstMerged).mockReturnValueOnce(secondMerged);

    const first = runHeatmapsClassPipeline(
      MEDIUM_FIRST_CLASS,
      MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
      mediumSelectedInstanceIds(MEDIUM_FIRST_CLASS)
    ) as AnalysedClassOutcome;
    const second = runHeatmapsClassPipeline(
      MEDIUM_SECOND_CLASS,
      MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
      mediumSelectedInstanceIds(MEDIUM_SECOND_CLASS)
    ) as AnalysedClassOutcome;

    expect(first).toEqual({
      status: 'analysed',
      averagingResult: firstResult,
      mergedResult: firstMerged,
    });
    expect(second).toEqual({
      status: 'analysed',
      averagingResult: secondResult,
      mergedResult: secondMerged,
    });

    // Per-class shaping: one analyse call per class, each carrying only that
    // class with only its own selected instance IDs, under a one-class filter.
    expect(mockAnalyse).toHaveBeenCalledTimes(TWO_CLASS_ANALYSE_CALLS);
    const firstInput = analyserInputForCall(0);
    expect(firstInput.filter).toEqual({
      classIds: [MEDIUM_FIRST_CLASS_ID],
      analysisMode: 'absolute',
    });
    expect(firstInput.classes).toHaveLength(1);
    expect(firstInput.classes[0].classId).toBe(MEDIUM_FIRST_CLASS_ID);
    expect(firstInput.classes[0].assignments.map((assignment) => assignment.assignmentId)).toEqual(
      mediumSelectedInstanceIds(MEDIUM_FIRST_CLASS)
    );
    const secondInput = analyserInputForCall(1);
    expect(secondInput.filter).toEqual({
      classIds: [MEDIUM_SECOND_CLASS_ID],
      analysisMode: 'absolute',
    });
    expect(secondInput.classes).toHaveLength(1);
    expect(secondInput.classes[0].classId).toBe(MEDIUM_SECOND_CLASS_ID);
    expect(secondInput.classes[0].assignments.map((assignment) => assignment.assignmentId)).toEqual(
      mediumSelectedInstanceIds(MEDIUM_SECOND_CLASS)
    );
  });

  it('returns skipped and never calls analyse for an empty selection', () => {
    const runHeatmapsClassPipeline = requireRunHeatmapsClassPipeline();
    expect(
      runHeatmapsClassPipeline(MEDIUM_FIRST_CLASS, MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS, [])
    ).toEqual({ status: 'skipped' });
    expect(mockAnalyse).not.toHaveBeenCalled();
  });

  it('reports an analyser throw as an analysis exclusion carrying the thrown error', () => {
    const runHeatmapsClassPipeline = requireRunHeatmapsClassPipeline();
    const analysisError = new Error('analyser-boom-perclass');
    mockAnalyse.mockImplementation(() => {
      throw analysisError;
    });
    const excluded = runHeatmapsClassPipeline(
      MEDIUM_FIRST_CLASS,
      MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
      mediumSelectedInstanceIds(MEDIUM_FIRST_CLASS)
    ) as ExcludedClassOutcome;
    expect(excluded.status).toBe('excluded');
    expect(excluded.kind).toBe('analysis');
    expect(excluded.error).toBe(analysisError);
  });

  it('reports an adapter throw as a projection exclusion carrying the thrown error', () => {
    const runHeatmapsClassPipeline = requireRunHeatmapsClassPipeline();
    const projectionError = new Error('projection-boom-perclass');
    mockAnalyse.mockReturnValue([makeAveragingResult()]);
    mockAdaptMergedHeatmap.mockImplementation(() => {
      throw projectionError;
    });
    const excluded = runHeatmapsClassPipeline(
      MEDIUM_FIRST_CLASS,
      MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
      mediumSelectedInstanceIds(MEDIUM_FIRST_CLASS)
    ) as ExcludedClassOutcome;
    expect(excluded.status).toBe('excluded');
    expect(excluded.kind).toBe('projection');
    expect(excluded.error).toBe(projectionError);
  });
});

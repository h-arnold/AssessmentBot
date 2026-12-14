/**
 * Tests for the Heatmaps analyser + merged-adapter pipeline (`heatmapsPipeline`).
 *
 * GREEN: the pipeline is fully implemented. These tests pin the review branches
 * (T-4, T-5) that were previously untested, plus the L-4 log-dedupe and
 * bounded-memory contract (T-7, T-8, T-9):
 *  - T-4: `runHeatmapsPipeline` short-circuits to `[null, null, null, null]`
 *    when classFull / classId / assignmentDefinitionPartials are null; the
 *    analyser step's catch path returns `[null, error]` and logs (asserted
 *    at-least-once — each case uses a distinct error message so the
 *    module-global dedupe Set in `heatmapsPipeline.ts` does not suppress the
 *    log across cases).
 *  - T-5: `runAdapterStep` is now non-null-signature (the guard branches were
 *    removed in Batch 2); a thrown `TaskTitlesUnavailableError` from the
 *    adapter is caught and returned as `[null, error]` with a logged error.
 *  - T-7: dedupe within the cap — an identical `(context, message, metadata)`
 *    tuple raised on repeated `runHeatmapsPipeline` calls is logged exactly once
 *    (the agreed L-4 no-double-logging behaviour).
 *  - T-8: dedupe is per-tuple, not per-context — repeated calls with *varying*
 *    metadata (different `classId`) each log, pinning that distinct tuples are
 *    not suppressed.
 *  - T-9: bounded-memory eviction — driving more than `LOGGED_ERROR_KEYS_MAX`
 *    distinct keys evicts the oldest (first-inserted) key, so a re-invoked
 *    evicted tuple can log again (FIFO eviction). Inserting 257 distinct keys
 *    pushes the first-inserted key outside the retained last-256 window
 *    regardless of keys accumulated by earlier cases, so `evict-1` is
 *    deterministically evicted without resetting the module.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { runHeatmapsPipeline } from './heatmapsPipeline';
import { TaskTitlesUnavailableError } from '@/services/dataAnalysis/heatmapAdapter';
import { DataAnalysisResponseSchema } from '@/services/dataAnalysis/dataAnalysis.zod';
import { createMalformedAnalyserOutput } from '@/test/dataAnalysis/diagnosticsFixtures';
import {
  makeAveragingResult,
  makeClassFull,
  makeClassFullWithId,
  makeMergedResult,
  makePartials,
} from '@/test/taskHeatmap/heatmapsPipelineFixtures';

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

describe('heatmapsPipeline — runHeatmapsPipeline null short-circuit (T-4)', () => {
  it('returns [null, null, null, null] when classFull is null', () => {
    const result = runHeatmapsPipeline(null, makePartials(), 'c1', ['a1']);
    expect(result).toEqual([null, null, null, null]);
    expect(mockAnalyse).not.toHaveBeenCalled();
  });

  it('returns [null, null, null, null] when classId is null', () => {
    const result = runHeatmapsPipeline(makeClassFull(), makePartials(), null, ['a1']);
    expect(result).toEqual([null, null, null, null]);
  });

  it('returns [null, null, null, null] when assignmentDefinitionPartials is null', () => {
    const result = runHeatmapsPipeline(makeClassFull(), null, 'c1', ['a1']);
    expect(result).toEqual([null, null, null, null]);
  });
});

describe('heatmapsPipeline — runAnalyserStep catch path (T-4)', () => {
  it('returns [null, error] and logs when analyse throws', () => {
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser-boom-T4-catch');
    });
    const result = runHeatmapsPipeline(makeClassFull(), makePartials(), 'c1', ['a1']);
    expect(result[0]).toBeNull();
    expect(result[1]).toBeInstanceOf(Error);
    expect(result[1]?.message).toBe('analyser-boom-T4-catch');
    expect(result[2]).toBeNull();
    expect(result[3]).toBeNull();
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
  });

  it('logs one structured zodIssues entry for the same malformed output across repeated runs', () => {
    const malformedOutput = createMalformedAnalyserOutput();
    const parseResult = DataAnalysisResponseSchema.safeParse(malformedOutput);
    expect(parseResult.success).toBe(false);
    if (parseResult.success) {
      throw new Error('Expected malformed analyser output to fail validation');
    }
    const zodError = parseResult.error;
    mockAnalyse.mockImplementation(() => {
      throw zodError;
    });
    const classFull = makeClassFull();
    const partials = makePartials();

    const first = runHeatmapsPipeline(classFull, partials, 'c1', ['a1']);
    const second = runHeatmapsPipeline(classFull, partials, 'c1', ['a1']);

    expect(first[0]).toBeNull();
    expect(first[1]).toBe(zodError);
    expect(second[1]).toBe(zodError);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
    expect(mockLogFrontendError).toHaveBeenCalledWith(
      'heatmapsPipeline.runAnalyserStep',
      zodError,
      { classId: 'c1', zodIssues: zodError.issues }
    );
  });
});

describe('heatmapsPipeline — runAdapterStep catch path (T-5)', () => {
  it('returns [null, null, null, error] with a logged TaskTitlesUnavailableError when the adapter throws', () => {
    // The pipeline discards the analyser result once the adapter step fails
    // (fail-fast parity with useClassPageData): the tuple is [null, null, null, adapterError].
    mockAnalyse.mockReturnValue([makeAveragingResult()]);
    mockAdaptMergedHeatmap.mockImplementation(() => {
      throw new TaskTitlesUnavailableError('def-missing-T5');
    });
    const result = runHeatmapsPipeline(makeClassFull(), makePartials(), 'c1', ['a1']);
    expect(result[0]).toBeNull();
    expect(result[1]).toBeNull();
    expect(result[2]).toBeNull();
    expect(result[3]).toBeInstanceOf(TaskTitlesUnavailableError);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
  });
});

describe('heatmapsPipeline — non-null adapter signature happy path (T-5)', () => {
  it('runs the analyser then adapter and returns the merged result without guarding', () => {
    const classFull = makeClassFull();
    const partials = makePartials();
    const analyserResult = makeAveragingResult();
    mockAnalyse.mockReturnValue([analyserResult]);
    mockAdaptMergedHeatmap.mockReturnValue(makeMergedResult());
    const result = runHeatmapsPipeline(classFull, partials, 'c1', ['a1']);
    expect(result[0]).not.toBeNull();
    expect(result[1]).toBeNull();
    expect(result[2]).not.toBeNull();
    expect(result[3]).toBeNull();
    expect(mockAdaptMergedHeatmap).toHaveBeenCalledWith(
      analyserResult,
      classFull,
      ['a1'],
      partials
    );
  });
});

describe('heatmapsPipeline — log dedupe within the cap (T-7, L-4)', () => {
  it('logs an identical analyser failure only once across repeated pipeline runs', () => {
    // Same (context, message, metadata) tuple every call: the module-global
    // dedupe Set must suppress the second log (L-4 no-double-logging).
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser-dedupe-same-T7');
    });
    const classFull = makeClassFull();
    const partials = makePartials();
    runHeatmapsPipeline(classFull, partials, 'c1', ['a1']);
    runHeatmapsPipeline(classFull, partials, 'c1', ['a1']);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(1);
  });
});

describe('heatmapsPipeline — dedupe is per-tuple, not per-context (T-8)', () => {
  it('logs each distinct metadata tuple even when the error message is identical', () => {
    // Varying `classId` yields a distinct metadata key, so dedupe must NOT
    // suppress the distinct calls — each distinct tuple logs once.
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser-distinct-T8');
    });
    const partials = makePartials();
    const classIds = ['c1', 'c2', 'c3'];
    for (const id of classIds) {
      runHeatmapsPipeline(makeClassFullWithId(id), partials, id, ['a1']);
    }
    expect(mockLogFrontendError).toHaveBeenCalledTimes(classIds.length);
  });
});

describe('heatmapsPipeline — bounded dedupe set evicts oldest key (T-9)', () => {
  it('re-logs an oldest-evicted tuple once the cap is exceeded (FIFO eviction)', () => {
    // Inserting 257 distinct (context, message, metadata) tuples exceeds
    // LOGGED_ERROR_KEYS_MAX (256). On the 257th add the Set exceeds the cap and
    // drops its oldest (first-inserted) key, so the `evict-1` tuple — pushed
    // outside the retained last-256 window regardless of keys accumulated by earlier cases
    // — is evicted. The 257 loop iterations each log exactly once (257 calls);
    // re-invoking `evict-1` afterwards can therefore only reach 258 calls if the
    // evicted tuple is logged again, which is the bounded-memory contract under test.
    mockAnalyse.mockImplementation(() => {
      throw new Error('analyser-evict-T9');
    });
    const partials = makePartials();
    const distinctCount = 257;
    for (let index = 1; index <= distinctCount; index++) {
      const id = `evict-${index}`;
      runHeatmapsPipeline(makeClassFullWithId(id), partials, id, ['a1']);
    }
    // The first key (evict-1) has been evicted; re-invoking it must log again.
    runHeatmapsPipeline(makeClassFullWithId('evict-1'), partials, 'evict-1', ['a1']);
    expect(mockLogFrontendError).toHaveBeenCalledTimes(distinctCount + 1);
  });
});

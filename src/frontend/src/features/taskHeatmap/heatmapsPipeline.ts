/**
 * Analyser + merged-adapter pipeline for the standalone Heatmaps hook.
 *
 * @remarks
 * Synchronous analyser/adapter helpers that run the averaging analysis over
 * input-shaped assignments and the merged-adapter projection. Extracted from
 * `useHeatmapsPageData.ts` to keep that module under the 500-LOC module-size gate, and to
 * isolate the analyser/adapter orchestration (per
 * `docs/developer/frontend/frontend-architecture.md`).
 *
 * The full input-shaping and memoisation rationale lives in `useHeatmapsPageData.ts`'s
 * module JSDoc; this helper owns the synchronous orchestration, structured
 * pipeline diagnostics, and repeat-run log deduplication.
 */

import { z } from 'zod';
import { DataAnalysisService } from '@/services/dataAnalysis/dataAnalysisService';
import {
  adaptMetricsToMergedHeatmap,
  type ClassHeatmapProjection,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import type {
  AveragingAnalyserInput,
  AveragingResult,
} from '@/services/dataAnalysis/dataAnalysis.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { logFrontendError } from '@/logging/frontendLogger';
import { toError } from '@/errors/normaliseUnknownError';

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

/**
 * Module-global set of already-logged pipeline error keys, keyed by
 * `context + '|' + normalised message + '|' + serialised metadata`.
 *
 * This set is deliberately module-global and is intentionally NOT reset per run.
 * `runHeatmapsPipeline` is recomputed by `useMemo` on every dependent render, so identical
 * `logFrontendError` calls across those recomputations must be suppressed to dedupe identical
 * calls across `useMemo` recomputations of `runHeatmapsPipeline`, honouring the agreed L-4
 * review decision (no-double-logging of identical diagnostics). The original `TaskHeatmapPage`
 * used a `useLogOnce`-style guard for the same intent, but `useLogOnce` is per-mount (useRef),
 * whereas the pipeline runs on every recomputation; a module-global Set is therefore used here
 * so the dedupe survives across recomputations rather than being reset on each mount.
 *
 * To avoid an unbounded memory leak in a long-lived SPA session (the Set would otherwise
 * grow monotonically with every distinct `(context, message, metadata)` tuple, and would
 * become effectively unbounded if the metadata varies), it is capped at
 * {@link LOGGED_ERROR_KEYS_MAX} entries. Once the cap is exceeded the oldest
 * (first-inserted) key is dropped first, exploiting the fact that Set iteration order follows
 * insertion order, so the dedupe set remains bounded while still suppressing identical keys
 * logged in hot-loop recomputations well below the cap.
 * Only the dedupe state is affected; the underlying sink still emits every distinct diagnostic
 * the first time it is seen.
 */
const LOGGED_ERROR_KEYS_MAX = 256;
const _loggedPipelineErrorKeys = new Set<string>();

/**
 * Logs a pipeline error exactly once per distinct `(context, message, metadata)` tuple.
 *
 * Identical errors raised on subsequent memo recomputations are suppressed to honour the
 * agreed L-4 review decision (no-double-logging of identical diagnostics), while the
 * underlying sink (`logFrontendError`) still emits every distinct diagnostic. The metadata
 * is part of the dedupe key, so structured `zodIssues` remain both visible in the surviving
 * entry and part of the repeat-run identity. The returned error tuple is unaffected, so
 * callers keep their behaviour regardless of dedupe.
 *
 * @param {string} context Log context for the emitting step.
 * @param {unknown} error The error to normalise and log.
 * @param {Record<string, unknown> | undefined} metadata Additional log metadata.
 * @returns {void} Nothing.
 */
export function logPipelineError(
  context: string,
  error: unknown,
  metadata?: Record<string, unknown>
): void {
  const key = `${context}|${toError(error).message}|${JSON.stringify(metadata ?? {})}`;
  if (_loggedPipelineErrorKeys.has(key)) {
    return;
  }
  _loggedPipelineErrorKeys.add(key);
  // Bound the dedupe set: once the cap is exceeded, drop the oldest (first-inserted)
  // key. This keeps memory finite in a long-lived session while preserving the L-4
  // dedupe intent for keys seen below the cap.
  if (_loggedPipelineErrorKeys.size > LOGGED_ERROR_KEYS_MAX) {
    const oldestKey = _loggedPipelineErrorKeys.values().next().value;
    if (oldestKey !== undefined) {
      _loggedPipelineErrorKeys.delete(oldestKey);
    }
  }
  logFrontendError(context, error, metadata);
}

/**
 * Run the analyser step of the pipeline.
 *
 * @param {ClassFull} classFull - The class data (non-null, guaranteed by caller).
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - Reference data (non-null).
 * @param {string} classId - The selected class ID (non-null, guaranteed by caller).
 * @param {readonly string[]} selectedAssignmentIds - The selected assignment IDs.
 * @returns {readonly [AveragingResult | null, Error | null]} The result and optional error.
 */
function runAnalyserStep(
  classFull: ClassFull,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse,
  classId: string,
  selectedAssignmentIds: readonly string[]
): readonly [AveragingResult | null, Error | null] {
  try {
    const selectedIds = new Set(selectedAssignmentIds);
    const analyserInput: AveragingAnalyserInput = {
      filter: { classIds: [classId], analysisMode: 'absolute' },
      // Input shaping: scope analysis to exactly the selected assignment instances.
      classes: [
        {
          ...classFull,
          assignments: classFull.assignments.filter((assignment) =>
            selectedIds.has(assignment.assignmentId)
          ),
        },
      ],
      assignmentDefinitionPartials,
    };

    const response = _analysisService.analyse(analyserInput);
    // An empty response is a per-class analyser failure ("no analyser result");
    // a missing (undefined) payload carries no error — the service contract
    // returns a validated array or throws, so the missing case only exists
    // where the analyser produced nothing for this class.
    if (response?.length === 0) {
      const error = new Error('Analyser returned empty result');
      logPipelineError('heatmapsPipeline.runAnalyserStep', error, { classId });
      return [null, error];
    }
    return [response?.[0] ?? null, null];
  } catch (error_: unknown) {
    // This pipeline boundary owns analyser diagnostics. The service rethrows
    // validation failures without logging, so the dedupe covers every emission.
    logPipelineError(
      'heatmapsPipeline.runAnalyserStep',
      error_,
      error_ instanceof z.ZodError ? { classId, zodIssues: error_.issues } : { classId }
    );
    return [null, toError(error_)];
  }
}

/**
 * Run the merged-adapter step of the pipeline: project one class's analysis
 * into its `ClassHeatmapProjection`.
 *
 * @param {AveragingResult} analyserResult - The analyser result (non-null, guaranteed by caller).
 * @param {ClassFull} classFull - The class data (non-null, guaranteed by caller).
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - The definition registry.
 * @param {readonly string[]} selectedAssignmentIds - The selected assignment IDs.
 * @returns {readonly [ClassHeatmapProjection | null, Error | null]} The per-class projection and optional error.
 */
function runAdapterStep(
  analyserResult: AveragingResult,
  classFull: ClassFull,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse,
  selectedAssignmentIds: readonly string[]
): readonly [ClassHeatmapProjection | null, Error | null] {
  try {
    const result = adaptMetricsToMergedHeatmap(
      analyserResult,
      classFull,
      selectedAssignmentIds,
      assignmentDefinitionPartials
    );
    return [result, null];
  } catch (error_: unknown) {
    logPipelineError('heatmapsPipeline.runAdapterStep', error_, { classId: classFull.classId });
    return [null, toError(error_)];
  }
}

/**
 * Run the analyser + merged-adapter pipeline, returning the four-tuple
 * `[analyserResult, analyserError, classProjection, adapterError]`.
 *
 * @param {ClassFull | null} classFull - The class data.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials - The definition registry.
 * @param {string | null} classId - The selected class ID.
 * @param {readonly string[]} selectedAssignmentIds - The selected assignment IDs.
 * @returns {readonly [AveragingResult | null, Error | null, ClassHeatmapProjection | null, Error | null]}
 *   The analyser result, analyser error, per-class projection, and adapter error.
 */
export function runHeatmapsPipeline(
  classFull: ClassFull | null,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null,
  classId: string | null,
  selectedAssignmentIds: readonly string[]
): readonly [AveragingResult | null, Error | null, ClassHeatmapProjection | null, Error | null] {
  // Do not run the analyser with a null class, a missing class ID or null partials:
  // the null-input guard lives in `runHeatmapsPipeline` itself (this function),
  // returning the all-null tuple when any of those inputs is unavailable.
  if (classFull === null || classId === null || assignmentDefinitionPartials === null) {
    return [null, null, null, null];
  }

  const [aResult, aError] = runAnalyserStep(
    classFull,
    assignmentDefinitionPartials,
    classId,
    selectedAssignmentIds
  );
  if (aError !== null) {
    return [null, aError, null, null];
  }
  // A missing (undefined, not merely empty) analyser payload carries no error
  // and no taxonomy kind of its own, so it rides through to the adapter step;
  // the production service contract (validated array or thrown error) never
  // produces it.
  const [adResult, adError] = runAdapterStep(
    aResult as AveragingResult,
    classFull,
    assignmentDefinitionPartials,
    selectedAssignmentIds
  );
  if (adError !== null) {
    return [null, null, null, adError];
  }

  return [aResult, null, adResult, null];
}

/**
 * The outcome of one class's pass through the analysis pipeline.
 *
 * - `analysed` — the analyser and merged adapter both produced a result; the
 *   analysed class carries its averaging result and its per-class projection.
 *   A step's missing (undefined, not merely empty) payload rides through with
 *   no error — the production service/adapter contract never produces it — so
 *   `classProjection` is nullable and the merge stage drops such a class.
 * - `skipped` — the class has no selected-definition instance; `analyse()` is
 *   never called for it. This is not a failure: the class contributes no rows,
 *   no error and no exclusion.
 * - `excluded` — the analyser step (`kind: 'analysis'`) or the adapter step
 *   (`kind: 'projection'`) threw or produced no result; `error` carries the
 *   thrown error.
 */
export type HeatmapsClassAnalysisOutcome =
  | Readonly<{
      status: 'analysed';
      averagingResult: AveragingResult;
      classProjection: ClassHeatmapProjection | null;
    }>
  | Readonly<{ status: 'skipped' }>
  | Readonly<{ status: 'excluded'; kind: 'analysis' | 'projection'; error: Error }>;

/**
 * Run the analyser + merged-adapter pipeline for ONE class, reporting the
 * outcome in the per-class failure taxonomy instead of a positional tuple.
 *
 * @remarks
 * The per-class stage of the multi-class analysis contract: each call is shaped
 * to its own class only — the analyser receives a one-class `classes` array
 * holding just this class's selected assignment instances, under a one-class
 * `classIds` filter in `'absolute'` analysis mode. An empty instance selection
 * is reported as `skipped` without an `analyse()` call. Diagnostics reuse the
 * single-class steps' contexts and `logPipelineError` dedupe semantics.
 *
 * @param {ClassFull} classFull - The class document to analyse (loaded; non-null).
 * @param {AssignmentDefinitionPartialsResponse} assignmentDefinitionPartials - The definition registry (non-null; callers gate on availability).
 * @param {readonly string[]} selectedAssignmentIds - The class's selected assignment instance IDs.
 * @returns {HeatmapsClassAnalysisOutcome} The per-class outcome.
 */
export function runHeatmapsClassPipeline(
  classFull: ClassFull,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse,
  selectedAssignmentIds: readonly string[]
): HeatmapsClassAnalysisOutcome {
  // A class with no instance for any selected definition is not analysed and
  // not a failure; the caller derives the instance IDs, so the empty check
  // lives here where the skip decision is reported.
  if (selectedAssignmentIds.length === 0) {
    return { status: 'skipped' };
  }

  const [analyserResult, analyserError, classProjection = null, adapterError] = runHeatmapsPipeline(
    classFull,
    assignmentDefinitionPartials,
    classFull.classId,
    selectedAssignmentIds
  );
  // Classification reads the two step errors first: the pipeline's
  // adapter-throw branch discards the analyser result (a null analyser result
  // rides alongside the adapter error), so a null-result guard ahead of the
  // error checks would misclassify every projection failure as `analysis`.
  if (analyserError !== null) {
    return { status: 'excluded', kind: 'analysis', error: analyserError };
  }
  if (adapterError !== null) {
    return { status: 'excluded', kind: 'projection', error: adapterError };
  }
  // A missing (undefined, not merely empty) step payload carries no step error
  // and no taxonomy kind of its own, so the outcome stays `analysed` and the
  // payload rides through as null; the production service/adapter contract
  // (validated array or thrown error) never produces it.
  return {
    status: 'analysed',
    averagingResult: analyserResult as AveragingResult,
    classProjection,
  };
}

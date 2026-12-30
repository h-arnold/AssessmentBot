# Data Analysis Architecture

The data-analysis domain preserves two independent facts about an assessed
observation:

1. its **display evidence** — the score a teacher sees; and
2. its **average contribution** — whether and how the observation changes an
   aggregate.

A zero effective weight changes only the second fact; it does not turn an
assessed numeric score into `N` or `E`. The canonical analysis shapes are in
[Frontend Data Analysis Response](../data-shapes/frontend-data-analysis-response.md).
See [Attempt-baseline mode (post-accumulation)](#attempt-baseline-mode-post-accumulation)
for the mode boundary.

## Boundaries and ownership

- [`AssignmentDefinitionPartial`](../../../src/frontend/src/services/assignmentDefinition/assignmentDefinitionPartials.zod.ts)
  supplies the authoritative live assignment and task weightings. Metric display
  state belongs to the analysis contracts, not to the definition partials.
- [`DataAnalysisService`](../../../src/frontend/src/services/dataAnalysis/dataAnalysisService.ts)
  owns synchronous validation and delegation and performs no I/O.
  [`dataAnalysis.zod.ts`](../../../src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts)
  owns the public analyser input and output contracts.
- [`MetricResultSchema`](../../../src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts) and
  [`TaskDisplayMetricSchema`](../../../src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts)
  own the public metric contracts;
  [`resolveAggregateMetric`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.metricResolution.ts)
  and [`resolveDisplayMetric`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.metricResolution.ts)
  own their resolution. See [Analyser module boundaries](#analyser-module-boundaries)
  for row and composite owners.
- Shared metric text, tone and ordering belong to
  [`metricDisplayText.ts`](../../../src/frontend/src/services/dataAnalysis/metricDisplay/metricDisplayText.ts),
  [`metricTone.ts`](../../../src/frontend/src/services/dataAnalysis/metricDisplay/metricTone.ts)
  and [`metricStateRank.ts`](../../../src/frontend/src/services/dataAnalysis/metricDisplay/metricStateRank.ts).
  Feature tables own their layout and interaction.

## Effective weighting and contribution metadata

For each task observation whose `taskId` exists in the live partial:

```text
effectiveWeight = live assignment weighting × live task weighting
includedInAverage = effectiveWeight > 0
```

The live assignment-definition partial is the sole weighting source. A `null`
`assignmentWeighting` intentionally resolves to `1` before the product is
calculated. `TaskPartial.taskWeighting` is required, so a missing task ID is not
treated as a missing-weight default: `computeEffectiveWeight` returns
`undefined`, and the analyser emits a structured warn and drops that submission
item before any display or average accumulator is updated.

[`AverageContributionSchema`](../../../src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts)
owns the contribution contract; the shape is documented in
[Frontend Data Analysis Response § AverageContribution](../data-shapes/frontend-data-analysis-response.md#averagecontribution). [`computeEffectiveWeight`](../../../src/frontend/src/services/assignmentDefinition/assignmentDefinitionUtilities.ts)
and the weighting-index helpers are shared by
[`accumulateDataPoints`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.accumulation.ts)
and [`buildTaskColumns`](../../../src/frontend/src/services/dataAnalysis/heatmapAdapter.ts).
Task-level analysis shapes and heatmap columns carry this metadata; display
evidence remains independent.

The partial wire schemas deliberately do not enforce a weighting range
(`TaskPartialSchema.taskWeighting` is `z.number()`;
`AssignmentDefinitionPartialSchema.assignmentWeighting` is
`z.number().nullable()`). The shared `computeEffectiveWeight` helper therefore
fails fast when the resolved effective product is negative or non-finite,
including overflow from two finite factors, before it can be recorded in
analyser contribution metadata or reach either heatmap task-column descriptor.
`AverageContributionSchema.effectiveWeight` independently enforces the same
finite, non-negative output invariant through `z.number().min(0)`. Both heatmap
adapters remain direct TypeScript projections rather than Zod parses, but their
shared weighting boundary prevents an invalid `effectiveWeight` from
escaping.

## Metric state resolution

Task-level metrics resolve from display evidence; parent aggregates resolve from
contribution evidence. For a parent aggregate, the analyser applies this strict
order:

1. no observed evidence at all (all errors) → `error`;
2. at least one numeric positive-weight contribution → `computed`;
3. no numeric contribution and at least one positive-weight raw `N` →
   `notAttempted`;
4. otherwise, observations exist but none contributed → `excluded`.

Raw `N` is never generated from zero weighting. Numeric zero-weight scores are
retained as numeric display evidence and do not affect numerator, denominator, or
not-attempted handling. A mixed set of errors and zero-weight observations
resolves to `excluded`, because the observed zero-weight evidence is non-error.

When an aggregate roll-up consumes task-display `MetricResult` values rather than
the internal accumulators, it preserves the same distinction using the public
fields: a `computed` value contributes only when `totalWeight > 0`; a raw
`notAttempted` value can affect the parent only when `totalWeight > 0`; and
zero-weight `computed` or `notAttempted` inputs count as observed non-error
display evidence but no contribution. An all-error result is determined from the
input states. This lets an observed all-zero-weight task set resolve to `excluded`
rather than an all-error result.

The overall composite resolves its terminal state across criteria with a positive
configured criterion weighting only. A criterion configured with zero criterion
weight is ignored by the all-error test, the positive-weight raw `N` test, and
the numeric composite, so it can never, on its own, force the overall to `error`
or `notAttempted`. Contribution metadata stays contribution-based: a computed
composite sums `totalWeight` and `applicableDataPoints` only from contributing
computed entries with positive configured weighting. `totalDataPoints` is the
exception: it sums the observed points of all three criteria on every composite
path, including non-contributing error, zero-effective-weight, and
zero-configured criteria, so the result reports every displayed observation. An
`error` or `notAttempted` composite likewise retains the summed `totalWeight` and
`totalDataPoints` across all three criteria. When a task-level composite would
resolve to `excluded`, `buildPerTaskRows` substitutes the task's display overall
so the row retains a valid narrow display state.

Assignments table row aggregates are aggregate scope. Each row's `average`, built
by the adapter's `buildRecentAssignment` / `rollupCardCriteria`, applies this same
contribution-aware roll-up over its per-task display inputs and resolves an
all-zero-weight assignment to `excluded`, not a throw or a numeric task result.

## Attempt-baseline mode (post-accumulation)

The Class page owns the selected mode and supplies it to its averaging surfaces;
see [`ClassPage.tsx`](../../../src/frontend/src/features/classPage/ClassPage.tsx),
[`useClassPageData.ts`](../../../src/frontend/src/features/classPage/useClassPageData.ts),
[`TaskHeatmapPage.tsx`](../../../src/frontend/src/features/taskHeatmap/TaskHeatmapPage.tsx)
and [`AveragesBasisControl.tsx`](../../../src/frontend/src/components/AveragesBasisControl/AveragesBasisControl.tsx).
The standalone Heatmaps pipeline supplies `absolute` mode in
[`heatmapsPipeline.ts`](../../../src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts).
[`AssignmentSummaryAnalyser`](../../../src/frontend/src/services/dataAnalysis/analysers/assignmentSummaryAnalyser.ts)
uses `absolute` for its internal averaging run.
[`ClassSummaryAnalyser`](../../../src/frontend/src/services/dataAnalysis/classSummaryAnalyser.ts)
computes its all-tasks basis in `absolute` mode and uses a separate full-class
baseline result for baseline fields (see
[Class summary analyser](#class-summary-analyser)).

1. Accumulation and per-(student, task) projection are mode-independent.
   [`AveragingAnalyser`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.ts)
   projects that evidence before baseline scoping.
2. The baseline set is derived after accumulation. See
   [`deriveAttemptBaseline`](../../../src/frontend/src/services/dataAnalysis/analysers/attemptBaselineSelection.ts)
   for candidate selection, the pool formula, tie-breaks and failure conditions.
3. Baseline rollups consume only accumulators whose task keys belong to the
   baseline set. Per-task rows and heatmap cell values retain absolute evidence;
   [`heatmapAdapter.ts`](../../../src/frontend/src/services/dataAnalysis/heatmapAdapter.ts)
   owns column membership metadata.
4. [`rollupCardCriteria`](../../../src/frontend/src/features/classPage/classPageAdapter.baselineCardRollup.ts)
   applies the same restriction to Class-page recent-assignment cards using the
   result's mode echo.
   [`resolveBaselineAvailability`](../../../src/frontend/src/features/classPage/useClassPageData.helpers.ts)
   reuses the shared attempt evidence for availability.

The observed-evidence rules are in
[Attempt-baseline analysis mode](../data-shapes/frontend-data-analysis-response.md#attempt-baseline-analysis-mode).

## Presentation flow

### Single-assignment summaries

[`DataAnalysisService.analyseAssignmentSummary`](../../../src/frontend/src/services/dataAnalysis/dataAnalysisService.ts)
and [`AssignmentSummaryAnalyser`](../../../src/frontend/src/services/dataAnalysis/analysers/assignmentSummaryAnalyser.ts)
own analysis. [`adaptAssignmentSummary`](../../../src/frontend/src/services/dataAnalysis/assignmentSummaryAdapter.ts)
and [`TaskHeatmapSummaryCards`](../../../src/frontend/src/features/taskHeatmap/TaskHeatmapSummaryCards.tsx)
own display formatting and rendering of the resulting presentation model.
[`useHeatmapSelectionSummary.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapSelectionSummary.ts)
and [`TaskHeatmapPage.tsx`](../../../src/frontend/src/features/taskHeatmap/TaskHeatmapPage.tsx)
own selection and page integration.

### Class summary analyser

[`DataAnalysisService.analyseClassSummary`](../../../src/frontend/src/services/dataAnalysis/dataAnalysisService.ts)
owns the service boundary; [`ClassSummaryAnalyser`](../../../src/frontend/src/services/dataAnalysis/classSummaryAnalyser.ts)
owns baseline averages and standings.
[`ClassSummarySchema`](../../../src/frontend/src/services/dataAnalysis/classSummary.zod.ts)
owns the in-memory summary contract. The canonical shape is in
[Class summary contract](../data-shapes/frontend-data-analysis-response.md#class-summary-contract).

### Existing heatmap projection

- [`buildTaskColumns`](../../../src/frontend/src/services/dataAnalysis/heatmapAdapter.ts)
  and [`adaptMetricsToMergedHeatmap`](../../../src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.ts)
  project analyser results and live definitions into heatmap view models;
  [`mergeClassHeatmaps`](../../../src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.multiClass.ts)
  owns the multi-class merge. Projection uses the shared weighting and task-key
  helpers rather than owning a second accumulation path. UI code must consume that
  descriptor and must not derive weighting from displayed scores or duplicate definition
  resolution.
- [`taskHeatmapColumnMarking.tsx`](../../../src/frontend/src/features/taskHeatmap/taskHeatmapColumnMarking.tsx),
  [`taskHeatmapTableColumns.tsx`](../../../src/frontend/src/features/taskHeatmap/taskHeatmapTableColumns.tsx),
  [`TaskHeatmapTable.tsx`](../../../src/frontend/src/features/taskHeatmap/TaskHeatmapTable.tsx)
  and [`index.css`](../../../src/frontend/src/index.css) own marked-column
  presentation and accessible naming.
- [`classPageAdapter.ts`](../../../src/frontend/src/features/classPage/classPageAdapter.ts)
  and [`classPageAdapter.zod.ts`](../../../src/frontend/src/features/classPage/classPageAdapter.zod.ts)
  own Class-page adaptation and display validation.
- [`buildCellPreviewLookup.ts`](../../../src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts)
  and [`TaskMetricPreviewCell.tsx`](../../../src/frontend/src/features/taskHeatmap/TaskMetricPreviewCell.tsx)
  own feature-local preview lookup and interaction.
- The merged table consumes this shape structurally. `TaskHeatmapRow` (owner
  `src/frontend/src/features/taskHeatmap/taskHeatmapTableColumns.tsx`) carries optional `rowKey`, `classId` and
  `className`, and `TaskHeatmapData` carries optional `selectedClassCount` — the Class-column
  visibility signal, read instead of `classIds.length` because it counts excluded and
  zero-instance classes too. The Class column, built by the shared
  `src/frontend/src/features/shared/class/classHeatmapColumns.tsx` → `buildClassColumn`, renders first and fixed at the
  start when `selectedClassCount` exceeds 1; an absent count (the embedded path) renders no Class
  column. Rows key on `record.rowKey ?? record.studentId`, and the table pre-sorts by student name
  only when rows carry no `classId`, so merged rows keep the merge's class → student-name →
  `studentId` order while the embedded path is unchanged.

### Excluded-state display

The `excluded` state is displayed as **Excluded** with accessible text resolved
by `resolveExcludedMetricAccessibleLabel(analysisMode?)`:

> Excluded from average: displayed work had zero weighting.

In baseline mode the Class-page consumers thread the mode, so the label names
both possible causes (see the baseline-mode excluded label below):

> Excluded from average: displayed work had zero weighting, or fell outside
> the baseline task set.

- `MetricPill` renders the literal label `Excluded` for the state, with
  `role="img"` and the shared accessible name.
- Its neutral treatment is the Ant Design `default` Tag colour with a
  theme-aware neutral cell style supplied as the `metric-tone-excluded-cell`
  stylesheet class (defined in `src/frontend/src/index.css` as
  `--ant-color-fill-quaternary` background, `--ant-color-text-secondary` text);
  it is not muted and does not reuse the not-attempted or error treatment.
- Ascending order is `computed → notAttempted → excluded → error`; descending
  order is the exact reverse.
- It is never classified numerically by range filters; it has a separate
  `includeExcluded` filter toggle, appended as the fifth `|`-separated field of
  the encoded filter key. Legacy four-field keys decode with `includeExcluded`
  set to `false`.
- Zero-effective-weight heatmap task headers show explanatory text; the
  behaviour is display-only with no data-shape impact.

### Heatmaps hook seams

The standalone Heatmaps facade in
[`useHeatmapsPageData.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts)
composes feature-local seams so each module stays below the 500-line `max-lines`
error and has an independent test boundary:

- [`useHeatmapsSelectionModel.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsSelectionModel.ts) — selection options, dispatch and definition expansion.
- [`selectionCascade.ts`](../../../src/frontend/src/features/taskHeatmap/selectionCascade.ts) — the pure selection reducer.
- [`useHeatmapsClassQueries.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsClassQueries.ts) — per-class queries and loaded/failed sets.
- [`useHeatmapsAnalysis.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsAnalysis.ts) — per-class analysis and multi-class merge.
- [`useHeatmapsPreview.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsPreview.ts) — per-instance preview queries and assembly.
- [`useHeatmapsPageData.helpers.ts`](../../../src/frontend/src/features/taskHeatmap/useHeatmapsPageData.helpers.ts) — refresh-busy and deferral derivations.
- [`heatmapsPipeline.ts`](../../../src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts) — synchronous analyser/adapter orchestration and diagnostics.

### Heatmaps surface states and blocking errors

[`heatmapsSurfaceState.ts`](../../../src/frontend/src/features/taskHeatmap/heatmapsSurfaceState.ts)
owns loading/blocking/ready derivation, error precedence and the error union.
[`HeatmapBuilderSurface.tsx`](../../../src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx)
owns blocking presentation through `HEATMAPS_BLOCKING_CONFIG`; extend that config
when adding an error-union member.
[`partialClassNotice.ts`](../../../src/frontend/src/features/taskHeatmap/partialClassNotice.ts)
owns partial-class notice publication and lifecycle.

## Analyser module boundaries

The averaging package in `src/frontend/src/services/dataAnalysis/analysers/`
keeps each responsibility in a separate module:

- [`resolveAssignmentDefinition.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/resolveAssignmentDefinition.ts)
  owns live definition resolution.
- [`averagingAnalyser.accumulation.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.accumulation.ts)
  orchestrates its use and owns weighting-index construction and accumulation.
- [`averagingAnalyser.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.ts)
  is the public averaging entry point;
  [`averagingAnalyser.filters.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.filters.ts)
  owns assignment filtering.
- [`averagingAnalyser.accumulatorRegistry.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.accumulatorRegistry.ts)
  and [`averagingAnalyser.criterionAccumulation.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.criterionAccumulation.ts)
  own the accumulator registry and criterion accumulation.
- [`averagingAnalyser.metricResolution.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.metricResolution.ts),
  [`averagingAnalyser.taskProjection.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.taskProjection.ts),
  [`averagingAnalyser.composite.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.composite.ts),
  [`averagingAnalyser.rows.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.rows.ts)
  and [`rollupMetric.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/rollupMetric.ts)
  own metric resolution, task projection, composites, rows and rollup.
  [`averagingAnalyser.types.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.types.ts)
  owns the shared accumulator and assessment-score types.
- [`attemptBaselineSelection.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/attemptBaselineSelection.ts)
  owns post-accumulation baseline derivation and the shared attempt predicate.
- [`assignmentSummaryAnalyser.ts`](../../../src/frontend/src/services/dataAnalysis/analysers/assignmentSummaryAnalyser.ts)
  owns assignment-scoped summary analysis.
- [`buildTaskKey`](../../../src/frontend/src/services/dataAnalysis/taskKey.ts)
  owns definition-scoped task-key construction; analysers, heatmap adapters and
  preview lookup consume that helper.

## Metadata refresh task and persistence

[`refreshABClassMetadata.ts`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/refreshABClassMetadata.ts)
owns the metadata refresh hand-off.
[`postAnalysisTasks.ts`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisTasks.ts)
owns the production descriptor factory and source-version identity;
[`postAnalysis.zod.ts`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysis.zod.ts)
owns the shared context and outcome shapes.

[`metadataProjection.ts`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/metadataProjection.ts)
owns freshness decisions, source ordering, score projection and rolling merge.
[`NonNullableABClassMetadataSchema`](../../../src/frontend/src/services/abClass/abClassMetadata.zod.ts)
owns the write shape. [`abClassMetadataService.ts`](../../../src/frontend/src/services/abClass/abClassMetadataService.ts)
owns the queued metadata writer.

### Refresh execution flow

`refreshABClassMetadata(context: PostAnalysisContext, now: () => string)` consumes the shared
lifecycle type directly and declares no task-local context type. It passes `classFull` to the
cheap freshness gate and forwards `assignmentDefinitionPartials` plus the class identity to the
reserved-slot writer, which re-reads and recomputes from the complete unsliced class.
`averagingResult` authorises invocation but is never reparsed or persisted as display scores.

`refreshABClassMetadata(context, now: () => string): Promise<RefreshOutcome>` performs
the cheap complete-class timestamp gate before enqueueing.
`refreshABClassMetadataInQueue(input, now: () => string): Promise<RefreshOutcome>` owns
the full `CLASSES_BULK_MUTATION_JOB_NAME` (`classesBulkMutation`) reservation: fresh validated
read → target/freshness recheck → all-assignment live-definition coverage → one
`analyseClassSummary(input, { target, recentAssignments })` call → summary-to-metadata merge →
validated whole update → real partial-response parse. The lane constant is exported once from
`src/frontend/src/services/abClass/abClassMutationService.ts` and imported by `src/frontend/src/services/abClass/abClassMetadataService.ts`, so both queued mutation
wrappers and the reserved-slot writer share one lane symbol; no import cycle exists. The queue,
transport, projection and persistence owners are imported directly, without a facade or second queue.

No-op decisions skip calculation, writes, the clock and network access; the cheap gate stays
local. Every candidate partial timestamp must use the UTC ISO format; selection is timestamp
descending then assignment ID ascending via `localeCompare`. Equal stored ID/timestamp
returns `unchanged` first; otherwise older than its matching entry or any stored recent entry
returns `staleSource`. Equal timestamps on different IDs remain eligible; score, weighting,
definition and roster-only changes do not make a source fresh. The three task-owned
reasons are compile-time pinned in `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysis.zod.ts`: `SKIPPED_REASONS` is declared with
`satisfies readonly MetadataRefreshSkipped['reason'][]`, and its single tuple feeds the skipped
result enum reused by both task-result and outcome schemas. Reason drift therefore fails
compilation instead of turning a legitimate no-op into a lifecycle parse failure.

The successful display result is never the persistence oracle. The writer adds no
calculation: it builds the unchanged `AveragingAnalyserInput` from the fresh class read with
`{ classIds: [classId], analysisMode: 'absolute' }` as filter, then supplies the freshness
decision's target and the newest three fresh-class assignments (newest-first) as options to a
single `analyseClassSummary()` call. The `ClassSummaryAnalyser` owns all calculation, including
baseline selection and isolated per-assignment scores.

### Summary-to-metadata projection

`mergeClassMetadata(previous: ABClassMetadata, summary: ClassSummary, summaryUpdatedAt: string)`
maps all five metadata fields from the summary: `classAverages` and `baselineAverages` from the
summary's class averages plus the summary clock, `allTaskStandings` (always non-null) and
`baselineStandings` (null when baseline is unavailable) from the corresponding standings, and
`recentAssignments` from the rolling history. Analyser-native `MetricResult` values are converted
through `projectAverageScores()`:

| `MetricResult.state` | Metadata `AverageScore`   | Notes                                                                                         |
| -------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `computed`           | `metric.value` (`number`) | Preserve zero and fractions without rounding; shared metadata validation requires finite 0–5. |
| `notAttempted`       | `'N'`                     | Never substitute zero.                                                                        |
| `error`              | `'E'`                     | Distinct from N and excluded.                                                                 |
| `excluded`           | `'excluded'`              | Explicit mapping from the analyser's `value: null`; metadata metric null is invalid.          |

Both the emitted `recentAssignments` and every standing's `recentAssignmentScores` are trimmed to
one common count, newest-first: the smaller of the persisted history length and the summary's own
`recentAssignments.length`. When stored history is longer, it is narrowed to the summary's score
count; when the summary has more scores, the score arrays are trimmed to the history length. This
keeps `recentAssignments.length` equal to every standing's `recentAssignmentScores.length`, as the
persisted schema requires, without fabricating score data. History is still taken from the previous
snapshot plus the summary target and is never seeded from the summary's three assignments.

The exact source timestamp, summary clock, stable immutable rolling-three merge and
`{ classId, metadata }` update are owned by
[ABClass — metadata writer](../data-shapes/abclass.md#metadata-writer-projection-and-task).
The rolling merge validates through the non-nullable `NonNullableABClassMetadataSchema` and
returns `NonNullable<ABClassMetadata>`, so the write path has no nullable-union branch;
`UpdateABClassRequestSchema` validates the whole replacement.

Failures reject rather than returning a `failed` outcome: calculation/validation/read/write
failures propagate and not-found is not an upsert. The shared runner records them as individual
failed outcomes, separately from the task's `RefreshOutcome` union; a response-parse failure can
reject after a backend write without producing the saved variant. `confirmedPersistence` records
the confirmed save, not query-refresh success.

The derived execution-contract shapes (`MetadataRefreshInput`, `MetadataRefreshSkipped`,
`MetadataRefreshDecision`, `RefreshOutcome`) are documented in
[Frontend Data Analysis Response § Metadata refresh execution contracts](../data-shapes/frontend-data-analysis-response.md#metadata-refresh-execution-contracts).

The metadata-refresh analysis boundary is documented in
[Metadata refresh analysis boundaries](../testing/synthetic-test-data.md#metadata-refresh-analysis-boundaries).

## Shared post-analysis lifecycle and extension

[`usePostAnalysisTasks.ts`](../../../src/frontend/src/hooks/usePostAnalysisTasks.ts)
is the shared extension point for both averaging surfaces. Import actual owners
directly rather than adding a facade or barrel. The module owns context
validation, attempt identity, replay, cleanup and feedback lifetime; feedback
lifetime follows the committed class identity independently of analysis
readiness.

[`usePagePostAnalysisTasks.ts`](../../../src/frontend/src/hooks/usePagePostAnalysisTasks.ts)
owns page-level eligibility and context/descriptor memoisation. Feature hooks
call its single-class and multi-class wrappers directly.
[`runPostAnalysisTasks.ts`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/runPostAnalysisTasks.ts)
owns descriptor validation, ordered execution and failure isolation.

[`postAnalysisInvalidation.ts`](../../../src/frontend/src/hooks/postAnalysisInvalidation.ts)
owns invalidation after confirmed metadata persistence; see the
[query contract](frontend-react-query-and-prefetch.md#post-analysis-metadata-invalidation).
[`postAnalysisFeedback.ts`](../../../src/frontend/src/hooks/postAnalysisFeedback.ts)
owns metadata warning identity and dismissal independently of effect
reattachment; see the
[warning and diagnostic contract](frontend-logging-and-error-handling.md#post-analysis-metadata-failures).

### Context validation and null handling

The hook parses non-null context after commit before any task starts. The runner accepts a
trusted typed context and does not independently parse it. Passing `null` to the hook
explicitly requests no work and clears published outcomes. A `null` context for the
unchanged `selectedClassId` indicates analysis readiness only, not class departure: it
clears published outcomes but leaves feedback ownership and a pending same-class attempt
intact. The hook publishes pending with a separate null Error before awaiting each ordered
result.

### Attempt identity and ownership

`src/frontend/src/hooks/usePostAnalysisTasks.ts` owns one `PostAnalysisOwner` per mount, backed by
`Map<string, Map<string | PostAnalysisContext, Promise<PostAnalysisTaskOutcome>>>`.
The hook requires three arguments: `context`, `tasks`, and `selectedClassId`
(`string | null`). The first key is task ID. Keyed tasks supply the second key; unkeyed tasks
use the **original input context object's identity**, not its freshly parsed copy. Unkeyed
tasks are therefore independent of metadata source versions.

- Metadata's key is JSON of classId plus newest target assignmentId/updatedAt, or
  `noAssignments`. It computes selection with metadata set to null, ignoring stored
  metadata, scores and live weightings. Invalid candidate timestamps instead key by
  classId and the raw assignment ID/time list in supplied order, letting the task fail
  normally without blocking independent tasks.
- Key-function failure is routed through the runner as a task failure and cached using
  input-object identity. Every settled outcome, including failure, stays cached for this
  mount; new source keys, new unkeyed context objects or a remount permit another attempt.
- Class ownership is committed by a separate `navigate(committedClassIds)` effect, not by
  `attach`; the committed set owns feedback generations, so a class leaving the set invalidates
  its late feedback while the remaining classes keep theirs. The class page passes
  `[selectedClassId]` (or `[]`), and the Heatmaps surface passes its selected `classIds`, so a
  blocking detail refetch cannot be mistaken for navigation.
- Outcomes are published incrementally as each task settles, and remain in descriptor order.
- Same-version work from distinct mounts relies on the writer's fresh in-lane recheck.
- Both averaging surfaces enter through `src/frontend/src/hooks/usePagePostAnalysisTasks.ts`: the class page calls
  the single-class `usePagePostAnalysisTasks`, and the Heatmaps surface calls the multi-class
  `usePagePostAnalysisTasksForClasses`. Both memoise their context inputs and create the
  descriptor list once per mount. The feature hooks keep no per-feature context, descriptor list
  or status alias.

### Runner, descriptor and diagnostics behaviour

The runner validates the awaited result **before** constructing outcome data with
the authoritative descriptor-owned `taskId`. Returning pending/failed is a parse
failure: the runner records failed data with a non-null local Error and continues
later independent tasks.

`runPostAnalysisTasks(context, tasks)` takes a readonly ordered descriptor list, validates
IDs, awaits each task, validates its result before adding descriptor-owned taskId and retains each
failure without blocking later independent tasks. Throws, rejections and result-parse
failures become failed outcomes. `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisDiagnostics.ts` owns the shared bounded
diagnostic: taskId/classId, optional newest source assignmentId for metadata (ordered
by the shared `compareAssignmentNewestFirst` comparator), optional `confirmedPersistence: true`
on post-save refresh failures, and available
`ApiTransportError` requestId/errorCode. Task-owned diagnostics stay bounded to those
identifiers, separate from the transport parameter/debug and response-preview diagnostics.

`src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisTasks.ts` → `createPostAnalysisTaskDescriptors(now: () => string)` returns the
stable descriptor list containing only `refreshABClassMetadata`. Creating descriptors starts no
work; the injected clock remains read only when preparing an actual changed write. The
descriptor maps writer `saved` to `{ status: 'succeeded', confirmedPersistence: true }`,
forwarding skipped results unchanged; the writer's returned `classPartial` is not included in
lifecycle outcome data. The same module exports `REFRESH_AB_CLASS_METADATA_TASK_ID` as the
single task-ID constant consumed by feedback, invalidation and diagnostics, and
`sourceVersionSignature(assignments)` as the shared raw ID/time identity, preserving
supplied values and order, used by both the metadata attempt key and the unkeyed
feedback fallback. Newest-first ordering is owned once by
`compareAssignmentNewestFirst` in `src/frontend/src/services/dataAnalysis/postAnalysis/metadataProjection.ts` and applies to metadata
target selection and diagnostics, not to source serialisation.

### Confirmed persistence and refresh settlement

Owner: `src/frontend/src/hooks/postAnalysisInvalidation.ts` → `completePostAnalysisInvalidation`.
Only `refreshABClassMetadata` with succeeded data and `confirmedPersistence: true` proceeds
to invalidation; skipped, failed and unconfirmed outcomes pass through unchanged. The two
required invalidations (`queryKeys.abClass(classId)` and `queryKeys.classPartials()`), their
settlement handling and the no-imperative-read rule are owned by the
[query contract](frontend-react-query-and-prefetch.md#post-analysis-metadata-invalidation);
the bounded refresh-failure diagnostic is owned by the
[logging contract](frontend-logging-and-error-handling.md#post-analysis-metadata-failures).

If either required refresh rejects, the attempt settles as
`{ data: { taskId, status: 'failed', confirmedPersistence: true }, error }`, retaining the
first normalised refresh Error locally. Save confirmation is not withdrawn and the successful
display analysis is not replaced by this task failure. This extension affects only lifecycle
outcome data and bounded diagnostics, not task returns, writer `RefreshOutcome`, or any wire
shape.

### Feedback ownership and safe copy

Owner: `src/frontend/src/hooks/postAnalysisFeedback.ts` → `PostAnalysisFeedback`, using the required existing
`App.useApp().notification` host. Only a mounted metadata failed outcome for a class in the
committed selection offers a warning; the two warning variants, their exact copy, host usage,
persistence, dismissal and diagnostic behaviour are owned by the
[logging contract](frontend-logging-and-error-handling.md#post-analysis-metadata-failures).

Warning identity is JSON of mount-owned React `useId`, the owning classId, taskId and source
identity. Keyed tasks use their attempt key; the unkeyed fallback uses the raw assignment ID/time
list in supplied order. Shown-key memory lasts the mount, including after dismissal or
navigation, so same-version effect replay does not reopen a notice. Closing removes only
visible-key ownership; a class departing the committed selection and actual unmount destroy only
this owner's visible keys for the departed classes. Notification hosts, callback/clock handles,
React mount IDs, Maps/Sets and technical Errors stay local and have no serialised
persistence/transport representation.

### Multi-class page lifecycle

The page-level lifecycle runs one context per analysed class. The Heatmaps surface uses the
multi-class form; the class page keeps the single-class form described above.

- `usePostAnalysisTasks` keeps its single-context signature and flat `{ outcomes }` return.
- `usePostAnalysisTasksForClasses(contexts, committedClassIds, tasks)` (owner
  `src/frontend/src/hooks/usePostAnalysisTasksForClasses.ts`) returns
  `{ outcomesByClassId: ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]> }` and acquires
  `queryClient`/`notification` internally. Both hooks share one mount-owned session
  (`usePostAnalysisSession`); the single form delegates with a one-element array, or an empty one
  for a `null` context.
- `PostAnalysisOwner.attachAll(entries, tasks, queryClient, notification)` starts every entry and
  every descriptor together, so one class never waits for another and class writes may overlap
  inside one attach effect; the `classesBulkMutation` lane still serialises the writes themselves.
  A task's unexpected rejection is isolated and logged with that class's ID, so sibling tasks and
  later classes still run. The single `attach` delegates to it with one entry.
- `PostAnalysisFeedback.navigate(committedClassIds)` destroys notices for classes absent from the
  set and leaves the rest untouched; a notice key includes the owning `classId`. The matching
  generation teardown belongs to `PostAnalysisOwner.navigate`, which calls the feedback owner
  after dropping the absent classes' generations. Dismissal memory lasts the mount, so a class
  that returns does not reopen a dismissed notice.
- `usePagePostAnalysisTasks` keeps its single-class signature. The multi-class
  `usePagePostAnalysisTasksForClasses(status, analysedClasses, assignmentDefinitionPartials, selectedClassIds)`
  takes `ReadonlyArray<{ classFull; averagingResult }>` in selected-class order, builds one context
  per entry when `status === 'ready'` and the definitions are non-null, and delegates to the multi
  hook. `useClassPageData` is unchanged.
- A loaded class with no selected-definition instance forms no context and therefore triggers no
  refresh.

### Register another task

Add a descriptor to
[`createPostAnalysisTaskDescriptors`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisTasks.ts)
in its intended order. [`PostAnalysisTaskDescriptor`](../../../src/frontend/src/services/dataAnalysis/postAnalysis/runPostAnalysisTasks.ts)
owns the descriptor shape.

- Give the task a stable, unique, non-empty ID and a typed `run(context)` owner.
  Return a supported result or throw; do not swallow failures.
- Keep eligibility and source-key semantics in the task. Omit `getAttemptKey`
  only when each new successful context object should permit work.
- Keep the descriptor list and context stable across ordinary rerenders.
  Register shared work in the factory, not in separate feature effects.
- Register independent work only. Descriptor order does not express dependencies
  or retries; reuse the existing transport, queue and schema owners.
- Add runner and hook tests for ordering, failure isolation and the task's
  key/eligibility contract. See
  [Frontend Testing](frontend-testing.md#shared-post-analysis-lifecycle-tests).

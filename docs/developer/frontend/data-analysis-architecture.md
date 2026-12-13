# Data Analysis Architecture

## Purpose

The data-analysis domain must preserve two independent facts about an assessed
observation:

1. its **display evidence** (the score a teacher should see); and
2. its **average contribution** (whether and how it changes an aggregate).

A zero effective weight changes the second fact only; it does not turn an
assessed numeric score into `N` or `E`.

The attempt-baseline behaviour is specified in
[Attempt-baseline mode (post-accumulation)](#attempt-baseline-mode-post-accumulation).
The canonical contract is
[`frontend-data-analysis-response.md`](../data-shapes/frontend-data-analysis-response.md).

## Boundaries and ownership

| Layer                                                                                                                                                                                       | Owned responsibility                                                                                                                                                       | Must not own                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Assignment-definition partials                                                                                                                                                              | Authoritative live assignment and task weightings                                                                                                                          | Analysis display state                                                                                                                      |
| `resolveAssignmentDefinition.ts`                                                                                                                                                            | Active production resolver for live assignment/task weighting inputs                                                                                                       | UI metadata or metric-state presentation                                                                                                    |
| `averagingAnalyser.accumulation.ts` (orchestration facade) plus the extracted `accumulatorRegistry`, `criterionAccumulation`, `metricResolution`, `taskProjection`, and `composite` modules | Resolve definitions via `resolveAssignmentDefinitionData`, build each `TaskWeightingIndex`, and accumulate positive-weight contributions separately                        | React, Ant Design, persistence, or transport                                                                                                |
| `averagingAnalyser.rows.ts` / `rollupMetric.ts`                                                                                                                                             | Build task, student, and class rows; apply aggregate-state precedence                                                                                                      | Re-resolving assignment-definition data                                                                                                     |
| `attemptBaselineSelection.ts`                                                                                                                                                               | Derive each class's baseline pool and task set from the accumulated per-(student, task) evidence, and expose the shared attempt predicate                                  | A second raw-data walk, or the aggregation filtering it informs                                                                             |
| `classSummaryAnalyser.ts` (`DataAnalysisService.classSummaryAnalyser`)                                                                                                                      | Own baseline averages and disjoint top/bottom standings for the metadata summary; compose `AveragingAnalyser`, pin all-tasks to absolute mode and reuse its rollup helpers | A second averaging/rollup implementation, freshness or rolling-history decisions, or a change to `analyse()` / `analyseAssignmentSummary()` |
| `dataAnalysis.zod.ts`                                                                                                                                                                       | Validate public analyser input and output                                                                                                                                  | Heatmap layout decisions                                                                                                                    |
| `heatmapAdapter*.ts`                                                                                                                                                                        | Project analyser results and live definitions into heatmap view models                                                                                                     | Duplicate accumulation or weighting resolution                                                                                              |
| `metricDisplay/`                                                                                                                                                                            | Shared metric state labels, tones, filtering, and ordering                                                                                                                 | Feature-specific table layout                                                                                                               |
| `features/taskHeatmap/`                                                                                                                                                                     | Render adapter-provided data, including zero-weight explanation and marker; select the known class-partial `E` while the full read is pending or failed                    | Infer contribution from a displayed score                                                                                                   |

## Effective weighting and dual accumulation

For each observation, the analyser resolves:

```text
effectiveWeight = live assignment weighting × live task weighting
includedInAverage = effectiveWeight > 0
```

`resolveAssignmentDefinitionData` in `resolveAssignmentDefinition.ts` is the
active production resolver. It reads the live partial, normalises a `null`
assignment weighting to `1`, and returns the live task list; task weighting is
required by `TaskPartial`, so it never supplies a task-weight default.

`createTaskWeightingIndex` pre-indexes that resolved definition into a
`TaskWeightingIndex`. Both analyser accumulation and heatmap column projection
(`buildTaskColumns`, shared by the embedded and merged adapters) then call the
shared `computeEffectiveWeight(weightingIndex, taskId)` in
`services/assignmentDefinition/assignmentDefinitionUtilities.ts`, which returns
the effective-weight product or `undefined` when the task is absent. The
analyser warns and drops a submission `taskId` that is absent from the live
partial rather than granting it a task-weight default.

Each criterion's `MetricAccumulator` (defined in `averagingAnalyser.types.ts`,
created by `averagingAnalyser.accumulatorRegistry.ts`) retains two accumulators:

- **display accumulator** (`displaySum`, `displayCount`, `displayNCount`,
  `displayTotalDataPoints`): consumes every assessed numeric score regardless of
  effective weighting. For multiple zero-weight numeric observations resolving
  to one task result, it returns their unweighted arithmetic mean.
- **contribution accumulator** (`weightedSum`, `totalWeight`,
  `applicableDataPoints`, `totalDataPoints`, `nCount`): consumes only
  observations with a positive effective weight. It supplies aggregate
  numerator, denominator, and genuine positive-weight `N` handling.

`averagingAnalyser.criterionAccumulation.ts` updates both accumulators.
`averagingAnalyser.accumulation.ts` is the thin assignment-processing facade; it
resolves each live partial through `resolveAssignmentDefinitionData`, builds its
`TaskWeightingIndex` once per definition, calls the shared
`computeEffectiveWeight` helper, and records the definition-scoped
`averageContribution` metadata via `ensureAverageContribution`. Unknown
submission task IDs are warned and dropped before contribution processing.

Raw `N` remains a property of the source assessment. It retains its existing
positive-weight aggregation semantics and is never manufactured because a
weight is zero. A numeric zero-weight observation contributes neither a
numerator nor denominator and cannot create a not-attempted penalty.

## Public result rules

`MetricResult` has four states: `computed`, `notAttempted`, `excluded`, and
`error`. The shared four-state union is `MetricResultSchema`; task-level shapes
use the narrower, exported `TaskDisplayMetricSchema` and its inferred
`TaskDisplayMetric` type (computed, notAttempted, error), both in
`dataAnalysis.zod.ts`.

- Task-level displays use their display evidence and therefore keep numeric
  zero-weight scores and genuine raw `N` values visible.
- Aggregate rows use contribution evidence only.
- An aggregate with observations but no positive-weight contribution resolves
  to `excluded` unless all observations are errors.
- Aggregate precedence is: all errors → `error`; any computed contribution →
  `computed`; any positive-weight raw `N` → `notAttempted`; otherwise →
  `excluded`.

`resolveAggregateMetric` (`averagingAnalyser.metricResolution.ts`) applies this
precedence to accumulator state. `resolveDisplayMetric` in the same module
returns the schema-derived `TaskDisplayMetric`, so task projection and heatmap
cells cannot carry aggregate-only `excluded`. Task-preview data carries that same
`TaskDisplayMetric` on its single `metric` field and so cannot carry
aggregate-only `excluded` either.

Task-level shapes (`PerStudentTaskMetric` and `PerTaskRow`) and heatmap task
column descriptors expose:

```ts
averageContribution: {
  effectiveWeight: number;
  includedInAverage: boolean;
}
```

The field is derived from live definition data. It is never inferred from a
metric value. `includedInAverage` is true exactly when `effectiveWeight > 0`.

## Attempt-baseline mode (post-accumulation)

The attempt-baseline analysis mode changes which tasks the
Class-page aggregates rest on. The Class page owns the mode state and hosts the
shared `AveragesBasisControl` in both averaging table cards (Student Averages
overview and embedded heatmap); the standalone Heatmaps surface renders no mode
control and never enters baseline mode, as does the assignment-summary analyser.
The class-summary analyser is scoped differently: it pins its all-tasks basis to
absolute mode regardless of the caller's filter and runs one full-class baseline
analysis to supply the baseline fields (see [Class summary analyser](#class-summary-analyser)).
Its pipeline placement is fixed:

1. **Accumulation is mode-independent.** Both modes accumulate every observed
   (student, task) pair identically, and `perStudentTaskMetrics` is projected
   before any baseline scoping, so the per-(student, task) evidence is
   byte-identical for the same input in either mode. Availability and heatmap
   substitution therefore see identical evidence regardless of mode.
2. **The baseline set is derived after accumulation.**
   `attemptBaselineSelection.ts` derives, per class, the roster-scoped
   candidate set (students with at least one attempted task), the pool (top
   `min(|candidates|, max(2, ceil(0.1 × rosterSize)))` by distinct attempted
   task keys, ties by `studentId` ascending) and the baseline task set (the
   intersection of the pool's attempt sets). The derivation reads the
   analyser's accumulated per-(student, task) evidence, whose per-criterion
   `displayCount` already encodes the attempt signal (any criterion
   `computed`); there is no second raw-data walk.
3. **The mode restricts only the aggregation step.** In baseline mode the
   per-student and per-class rollups consume only the accumulators whose task
   key is in the baseline set, for all four metrics (`collectClassAccumulators`
   owns the per-class collection). Task rows and heatmap task columns keep
   absolute values in every mode. Rows carry no baseline flag: consumers
   derive membership from the result's `attemptBaseline.baselineTaskKeys`
   (heatmap column marking per column; the Class-page card rollup via the
   set). Heatmap columns retain the column-level
   `HeatmapTaskColumn.includedInAttemptBaseline` flag, derived in
   `heatmapAdapter.ts`. A student whose observed tasks all fall outside the
   set resolves to the aggregate-only `excluded` state under the
   observed-evidence rules recorded in the
   [data-shape contract](../data-shapes/frontend-data-analysis-response.md#attempt-baseline-analysis-mode).
4. **Consumers recompute from the restricted evidence.** The Class-page card
   rollup (`classPageAdapter.baselineCardRollup.ts`) applies the same
   restriction to the recent-assignment aggregates, reading the result's
   `appliedAnalysisMode` echo. The assignment-summary analyser pins its
   internal delegation to `analysisMode: 'absolute'`, so task-level evidence
   never re-derives a baseline.

An empty intersection across the pool throws before any result is produced.
The derivation is the single throw site: it fails fast for any empty
intersection, naming the class, and the averaging analyser propagates that
failure. The same attempt predicate drives the Class-page availability
resolver (`useClassPageData.helpers.ts`), so availability cannot change when
the mode toggles.

## Presentation flow

### Single-assignment summaries

`DataAnalysisService.analyseAssignmentSummary` validates the existing source
input and the separate `AssignmentSummarySchema` output. Its pure
`AssignmentSummaryAnalyser` scopes the source class to the requested assignment
before reusing `AveragingAnalyser` display results. This matters because the
existing definition-scoped task keys intentionally omit assignment instances.
The global averaging and heatmap projections are unchanged.

The analyser counts roster students by completeness state, computes numeric-only
per-task accuracy means, classifies thresholds, and returns all ranking ties.
These descriptive summaries retain zero-weight display evidence, and expose
sample counts and errors rather than silently treating missing grades as zero.

`assignmentSummaryAdapter.ts` resolves task labels from heatmap columns and
formats display text. `TaskHeatmapSummaryCards` renders two Ant Design cards
above the table in `TaskHeatmapPage`. Neither layer calculates counts,
averages or rankings. Summaries use loaded class data and do not depend on the
assignment-preview query or local table filters.

Each card initially shows up to three tasks, prioritising those requiring
attention while preserving task order within each group. Show all / Show less
controls expose the remaining tasks independently for each card. Information
buttons explain the thresholds and summary groups; N values remain distinct
from assessment errors. Error counts appear in red only when non-zero.

The standalone Heatmaps builder also renders these cards above the table, but only when
exactly one class is selected: with two or more the region is not rendered at all, keyed on
the selected class count rather than how many classes contributed rows.
`useHeatmapSelectionSummary` connects the selected assignments to the analysis service and
presentation adaptor, and decides the no-summary explanation by distinct selected
`definitionKey` values: more than one selected definition shows the multiple-definitions
notice, and one selected definition that maps to more than one assignment instance in the
class shows the repeated-instance notice; only a single instance of a single definition has a
summary. SPaG summaries are not part of this summary analyser.

Summary analysis or adaptor failures preserve the valid heatmap and replace only
the summary cards with a local `Alert` titled 'The summary could not be built'.
Diagnostics use the existing `logPipelineError` helper with contexts
`TaskHeatmapPage.summary` and `useHeatmapSelectionSummary`, keyed by context,
normalised message and `classId`/`assignmentId` metadata.
Its bounded 256-key cache deduplicates identical errors across recomputations and
remounts while logging distinct errors.

### Class summary analyser

`DataAnalysisService.analyseClassSummary()` serves the metadata-refresh writer. A dedicated
`ClassSummaryAnalyser`, held in its own `classSummaryAnalyser` field alongside `summaryAnalyser`,
is the single owner of baseline-average and top/bottom-standing calculation. It composes
`AveragingAnalyser` and reuses its exported `rollupMetric`, `computeOverallComposite` and
`convertToBaselineExcluded` helpers; no averaging or rollup maths is added outside the service.

The analyser pins its all-tasks basis to absolute mode regardless of the caller's filter, derives
one full-class baseline and reuses its task keys for every isolated assignment, and restricts
standings to students holding a row in every supplied isolated assignment, so each
`recentAssignmentScores` array aligns by index. The strict, in-memory `ClassSummarySchema` enforces
disjoint top/bottom lists and score alignment; it is not a wire or persistence shape. Baseline
unavailability is signalled by a typed `AttemptBaselineUnavailableError`, thrown only for the three
documented `deriveAttemptBaseline` conditions: the analyser catches only that type, emits null
baseline fields while still producing the all-tasks fields, and lets every other error propagate.

The writer calls `analyseClassSummary()` once and maps the result through `mergeClassMetadata()`.
`analyse(input)` and `analyseAssignmentSummary()` keep their existing contracts. The
full contract is in
[Frontend Data Analysis Response § Class summary contract](../data-shapes/frontend-data-analysis-response.md#class-summary-contract).

### Existing heatmap projection

1. `heatmapAdapter.ts` and `heatmapAdapter.merged.ts` attach the authoritative
   `averageContribution` metadata to each task-column descriptor.
2. `TaskHeatmapTable` consumes this metadata without resolving definition data
   itself.
3. `features/taskHeatmap/taskHeatmapColumnMarking.tsx` selects the marked
   header presentation for zero-effective-weight and outside-the-attempt-baseline
   columns: a hover-only Tooltip on the task title (not focusable — the composed
   explanation rides on the header cell's `aria-label` and the visible caption)
   plus the group-edge classes (`.task-heatmap-excluded-group`, `-first`, `-last`),
   defined as theme-aware inset 2px box-shadows in `src/frontend/src/index.css` and applied
   by `taskHeatmapTableColumns.tsx`. One visual language covers both causes — the
   tooltip and accessible labels distinguish them, baseline-off headings carry the
   `†` suffix, and the table renders a caption when any column is outside the
   baseline. Score-band backgrounds are unchanged. The module, its exported
   constants and its DOM classes use excluded-column vocabulary, because either
   cause marks the same column.
4. Shared metric-display modules give aggregate `excluded` a distinct label,
   accessible name, neutral tone, filter option, and state sort rank.
5. Class page aggregate consumers pass `excluded` through their adapter and
   render it through the shared metric-display vocabulary; the Student Averages
   table and Assignments table are the visible aggregate surfaces. The adapter's
   `rollupCardCriteria` computes each assignment row's aggregate from
   contribution evidence and must resolve an all-zero-weight assignment to
   `excluded`, rather than throw.
6. The Class-page adapter's existing synthesised no-data `N` is a local
   presentation placeholder, not a data-analysis metric. Its narrow adapter
   validation union permits only that zero-data shape without weakening the
   shared raw-`N` contract or reclassifying it as `excluded`.

### Heatmaps hook seams

The standalone Heatmaps page hook is split along its seams so each stays below the
500-line warn and can be tested alone:

| Module                        | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useHeatmapsSelectionModel`   | Owns the `classIds` / `topicKeys` / `definitionKeys` reducer dispatch, option derivation from loaded classes, and expansion of selected definitions into instance assignment IDs.                                                                                                                                                                                                                                                                                                                              |
| `useHeatmapsClassQueries`     | Owns one `useQueries` entry per selected class, the loaded/failed sets and the deferred-selection lag.                                                                                                                                                                                                                                                                                                                                                                                                         |
| `useHeatmapsAnalysis`         | Owns per-class shaping, pipeline invocation, the multi-class merge into `mergedResult`, the settled `exclusions` that the surface state and partial-class notice consume, and the analysed-class `{ classFull, averagingResult }` entries consumed by the multi-class page post-analysis wrapper. Returns `analysedClasses`, `exclusions`, `mergedResult` and `mergeError`.                                                                                                                                    |
| `useHeatmapsPreview`          | Owns the per-instance preview stage: the expanded `(classId, assignmentId)` instances, one preview query per instance with a class-aware `combine` projection, the deferred-result derivation, and the merged-preview assembly paired from the merged result's instance-level `sourceAssignments`. Returns the raw per-instance query results plus a discriminated assembly state (`idle` \| `ready` with the merged preview \| `failed` with the error), so the facade cannot observe an invalid combination. |
| `useHeatmapsPageData.helpers` | Owns the refresh-busy derivation over the owned query families and the deferral lag.                                                                                                                                                                                                                                                                                                                                                                                                                           |

The delivered selection seam derives everything the cascade needs at dispatch time:
`deriveHeatmapsSelectionOptions` is the single derivation of the class, topic and
definition option lists — the hook memoises the derivation and reuses its returned
resolved-definition map for the availability map, and the shared test helpers call the
same derivation, so the bar receives the lists as props and no consumer re-derives them — and
`expandDefinitionAssignmentIds` expands selected definitions into instance assignment IDs
in definition click order, then selected-class order, then `ClassFull.assignments` order
within each class.
The `AvailableDefinitions` map (definitionKey → resolved primaryTopicKey) comes from the
loaded selected classes; the reducer never reads class documents.

Per-class query seam: `useHeatmapsClassQueries` runs one `getABClass` query per selected
class, keyed `queryKeys.abClass(classId)`, so removing a class stops only that class's
query. A class is loaded while its query currently holds a document — cached data
retained across a rejected refetch included — and a still-selected class settling with no
document fires the seam's loaded-set-shrink callback once, wired through the facade to
`selectionModel.pruneToAvailable`, so topic and definition selections prune against the
shrunken availability map (`isPending` — no document yet — gates the loaded set and the
surface's loading state; `isFetching` is only the refresh-busy signal). The facade
exposes `classDocuments` and `failedClassIds` in selected-class order; `loadedClassIds` and
`deferredClassIds` are no longer public, and `classDocuments` also feeds the selection bar's
omission scan. `classFull` is a derivation of the first loaded document serving the one-class
title and summary paths. Selected definitions and the per-instance
`(classId, assignmentId)` preview queries expand across every loaded class, and the
dependents' disabled reason switches to `No class data available` once every selected
class has settled failed with no cached document.

Per-class analysis seam: `useHeatmapsAnalysis` owns the analysis stage. For every loaded
selected class in the deferred selection (the multi-class form of the cached-class-switch
guard) it shapes the class to its selected definition instances, runs
`DataAnalysisService.analyse()` over a one-class `classes` array under a one-class
`classIds` filter in `'absolute'` mode, and projects the result through the merged adapter
into that class's `ClassHeatmapProjection`.
Each class's outcome is classified independently: `load` when that wave's read rejected or
settled with no document (a refetch rejection retaining its cached document included);
`analysis` when the analyser threw or returned no result; `projection` when the
merged-adapter step threw. The `exclusions` list carries each excluded class's ID and kind,
so one class's failure never discards another's result; an empty array means no class was
excluded. A still-pending class is neither
analysed nor excluded; a class with no instance for any selected definition is skipped
without an `analyse()` call and is not a failure; an unusable definition dataset leaves
every class unanalysed for the surface's dataset blocking state to own. The stage exposes
`analysedClasses`, one `{ classFull, averagingResult }` entry per analysed class in
selected-class order; that entry shape is what the page post-analysis wrapper consumes. The
per-class result types are local TypeScript in the feature modules, so the shared Zod
contracts are unchanged.

The render path is multi-class: `mergeClassHeatmaps` in
`heatmapAdapter.merged.multiClass.ts` merges every analysed class's `ClassHeatmapProjection`
into one multi-class `MergedHeatmapResult` — instance-level `sourceAssignments` stamped with
each class's ID, task columns deduplicated by `taskKey` in first-appearance order, and rows
keyed `classId::studentId` and ordered by resolved class display name then student name — and
the table renders that `mergedResult`. The shape's contract is owned by the
[data-shape contract](../data-shapes/frontend-data-analysis-response.md#multi-class-merged-view-model).
The merge is a global stage: a throw from `mergeClassHeatmaps` is caught at the analysis
boundary, logged once, and surfaced through the same retryable `heatmapAssemblyError`
blocking variant as a preview-assembly throw. The multi-class page post-analysis wrapper
consumes `analysedClasses`.

### Heatmaps surface states and blocking errors

`computeMultiClassSurfaceState` in `heatmapsSurfaceState.ts` derives the combined state from
the selected classes, the first selected class's query, the any-selected-class pending flag,
the analysis stage's settled `exclusions`, the definition dataset state and the global
merge/preview-assembly error. Error precedence runs: definition dataset failures, then the
global-stage throw, then per-class failures. `HeatmapsPageError` gains two union members for
that stage, and `HEATMAPS_BLOCKING_CONFIG` in `HeatmapBuilderSurface.tsx` maps every member
(a total record lookup with no fallback, so a new member needs its config entry in the same
edit):

- `allClassesFailed` — two or more classes selected and every one failed (`load`, `analysis`
  or `projection`). Warning, retryable; it does not enumerate per-class kinds, because there
  are no successful classes to contrast them with.
- `heatmapAssemblyError` — the global merge or preview assembly threw. Warning, retryable, so
  Retry re-runs the owned queries.

A single selected class keeps today's blocking mapping — rejected read → `classQueryError`,
a `null` resolution → `classNotFound`, analyser throw → `analyserError`, projection throw →
`adapterError` — and raises no partial-class notice. `adapterError` stays non-retryable:
on this surface it only covers a single class's projection failure, where retrying the read
cannot help.

A selected class query is pending only while it holds no data (`isPending`), so a manual
Refresh on loaded classes keeps the surface `ready` and the table rendered. The settled
exclusions surface as the partial-class notice instead of blocking: the facade publishes one
sticky, set-keyed `App.useApp()` warning through the feature-local `PartialClassNoticeOwner`
(see [shared helpers](frontend-shared-helpers-and-abstraction-standards.md#33-feature-shared-helpers-existing-local-precedents))
when at least one selected class analysed successfully and at least one was excluded, naming
each excluded class with its failure kind. No notice is published while any selected class is
pending, and entering the blocking state, an empty excluded set or a re-load after a class
add/removal destroys the outstanding notice without opening a new one.

With class documents loaded, the selector bar's option content follows
`assignmentDefinitionPartials`' presence rather than the blocking reason: a `null` dataset
leaves the enabled controls empty with their existing `notFoundContent` copy, while a non-null
one — a global-stage failure, an untrustworthy dataset, or a dataset refetch error that
retained cached data — leaves populated options. Only the content region blocks; the Classes
control stays enabled so the teacher can change the selection.

## Analyser module boundaries

The analyser package keeps each coherent responsibility in its own module:

| Module                                       | Responsibility                                                                                                                                                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `averagingAnalyser.accumulation.ts`          | Assignment-processing orchestration facade; resolves definitions via `resolveAssignmentDefinitionData`, builds each `TaskWeightingIndex`, consumes shared effective weights, warns on unknown tasks, and records contribution metadata. |
| `averagingAnalyser.filters.ts`               | Assignment selection by date range, topic keys, and definition keys, including the missing-definition-partial warning.                                                                                                                  |
| `averagingAnalyser.accumulatorRegistry.ts`   | Accumulator factories and registry accessors, including the conflicting-weight invariant in `ensureAverageContribution`.                                                                                                                |
| `averagingAnalyser.criterionAccumulation.ts` | Criterion-level display/contribution accumulation and per-item overall computation.                                                                                                                                                     |
| `averagingAnalyser.metricResolution.ts`      | `resolveAggregateMetric` (contribution precedence) and `resolveDisplayMetric` (display evidence).                                                                                                                                       |
| `averagingAnalyser.taskProjection.ts`        | `buildPerStudentTaskMetrics`, using the narrow schema-derived task-display metric type.                                                                                                                                                 |
| `averagingAnalyser.composite.ts`             | `computeOverallComposite` (40/40/20 weighting with SPaG renormalisation and overall aggregate precedence).                                                                                                                              |
| `rollupMetric.ts`                            | Single shared roll-up precedence for task-display `MetricResult` values.                                                                                                                                                                |
| `averagingAnalyser.rows.ts`                  | Per-student and per-task row builders; a per-task composite that would resolve to `excluded` falls back to the task's display overall.                                                                                                  |
| `attemptBaselineSelection.ts`                | Post-accumulation baseline derivation: shared attempt predicate, roster-scoped candidacy, pool ranking with `studentId` tie-break, and intersection; also consumed by the Class-page availability resolver.                             |
| `averagingAnalyser.types.ts`                 | Shared accumulator and assessment-score types.                                                                                                                                                                                          |
| `averagingAnalyser.ts`                       | Public analyser entry point.                                                                                                                                                                                                            |
| `resolveAssignmentDefinition.ts`             | Active production resolver for live assignment/task weighting inputs; supplies the resolved definition consumed by createTaskWeightingIndex.                                                                                            |

Definition-scoped task identities are built only by
`services/dataAnalysis/taskKey.ts`; analyser registries, heatmap projection,
and cell-preview lookup all consume `buildTaskKey(definitionKey, taskId)`.

Cell-preview data comes from two lookups with one shape. `buildCellPreviewLookup`
projects each selected assignment's full read under a required outer-key selector: the
embedded path keys rows by the submission's `studentId`, the merged path by the merged
`classId::studentId` row identity composed once by `buildMergedRowKey`. The embedded
heatmap additionally builds `buildClassPartialPreviewLookup` from the class snapshot's
partial items and consults it only while the full read is pending or failed, so a
settled full read always wins. The merged surface uses full reads only: the merged
result's instance-level `sourceAssignments` pair with the per-instance query results
by `(classId, assignmentId)`, and `previewStatusByTaskKey` aggregates each column's
status over every preview instance of the column's definition with precedence
error > loading > ready. Neither lookup feeds analysis: preview selection
never changes class scores, summaries or metadata.

The task-heatmap presentation stays feature-local. Zero-weight and
outside-the-baseline header rendering and group-edge class construction live in
`features/taskHeatmap/taskHeatmapColumnMarking.tsx`
(`buildTaskHeaderPresentation`, `getExcludedMetricEdgeClass`), consumed by
`taskHeatmapTableColumns.tsx`, which remains the column-construction
composition facade. The edge classes are defined in `src/frontend/src/index.css`.

## Metadata refresh task and persistence

The synchronous `DataAnalysisService` and pure analysers remain free of I/O.
`postAnalysis/refreshABClassMetadata.ts` accepts the shared `PostAnalysisContext`
from `postAnalysis.zod.ts` — successful averaging context plus unsliced class data —
and never persists display results or display weightings. It declares no narrowed
task-local context type, so task input and lifecycle validation share one contract.
It is the only descriptor built by `createPostAnalysisTaskDescriptors` in
`postAnalysis/postAnalysisTasks.ts`. The generic context/outcome schemas, ordered runner and shared
`hooks/usePostAnalysisTasks.ts` own that lifecycle.
Both averaging surfaces enter through `hooks/usePagePostAnalysisTasks.ts`. The class page's
`usePagePostAnalysisTasks` passes the complete unsliced class, live definition partials and the
successful averaging result, or `null` when the surface is not ready, and forwards the committed
class ID. The Heatmaps surface's `usePagePostAnalysisTasksForClasses` builds one context per
analysed class from `useHeatmapsAnalysis`'s entries and forwards the committed `classIds`. On the
standalone Heatmaps surface the selected assignments drive display only; metadata calculation
always uses every class assignment. The task never writes descriptive summary results; test coverage is
documented in [Frontend Testing](frontend-testing.md#post-analysis-metadata-browser-and-node-integration-coverage).

`postAnalysis/metadataProjection.ts` owns pure freshness, score projection and
rolling merge. Every candidate source timestamp must be canonical UTC; newest
selection breaks equal-time ties by assignment ID ascending. Empty classes,
equal stored target ID/time and sources older than stored recent history skip;
skip reasons are compile-time pinned to `MetadataRefreshSkipped`, so the outcome
schema cannot silently omit a reason. This is an **assignment-version cache**, not
an assessment-completion signal:
scores, live weighting, definitions or roster changes alone do not refresh an
unchanged timestamp. No polling or backfill exists.

For changed candidates, `services/abClass/abClassMetadataService.ts` reserves the
existing `classesBulkMutation` lane (`CLASSES_BULK_MUTATION_JOB_NAME`, exported by
`abClassMutationService.ts`) before a fresh validated `getABClass` read.
It bypasses query cache, reselects the target and repeats the gate. Missing
classes fail rather than being recreated. All fresh assignments must resolve
against the supplied live definition partials before calculation.

The writer makes one `analyseClassSummary()` call with the unchanged analysis input
and the target plus newest assignments supplied as options. The single-owner
`ClassSummaryAnalyser` internally composes `AveragingAnalyser`, pins the all-tasks
basis to absolute, derives one whole-class baseline and reuses its task keys for each
isolated recent assignment, so instance-level evidence stays separated without a
second writer call.
It projects weighted overall directly without rounding, preserving numbers,
`N`, `E` and `excluded`. Initial null metadata gets complete class averages and
one recent entry; subsequent writes replace the same instance or append one,
stably sort newest first and cap at three, with the final count narrowed to the summary's own recent-assignment count when that is smaller. Equal-time entries retain their positions.
The merged replacement validates through `NonNullableABClassMetadataSchema`, so the
write path has no nullable-union branch. Source time is copied exactly; the supplied
summary clock is read only after successful calculations when preparing a changed write.

The update contains only `classId` and complete metadata, reuses the mutation
schema and parses the actual class-partial response. In-slot network execution
uses `callApi`, never a nested queued wrapper. The reservation covers the whole
read/recheck/calculate/merge/write: concurrent owners in this session see prior
writes on their next fresh read, preserving rolling history and skipping duplicate
versions. It is **not a cross-session lock**. Failures propagate and release the
lane; no task retry, rollback or production data repair is added.

The metadata-refresh analysis boundary is documented in
[Synthetic Test Data](../testing/synthetic-test-data.md#metadata-refresh-analysis-boundaries).

## Shared post-analysis lifecycle and extension

`hooks/usePostAnalysisTasks.ts` is the canonical shared extension point for both
averaging surfaces, not a metadata-specific effect. Import actual owners directly;
do not introduce a frontend facade or barrel. The hook validates the successful
context after commit: complete unsliced class, live definition partials and a
matching-class averaging result. Pass null when there is no successful context;
descriptive summaries remain read-only. The required third argument is the class ID
that owns feedback lifetime, independently of that readiness.

`hooks/usePagePostAnalysisTasks.ts` owns the page-level eligibility gates. The
single-class `usePagePostAnalysisTasks` forms and memoises one context only when the
surface is `ready` and the complete class, live definitions and successful averaging
result are all non-null; otherwise it passes `null`. It creates the descriptor list
once per mount with a mount-scoped clock and forwards the supplied class ID unchanged.
The multi-class `usePagePostAnalysisTasksForClasses` builds one context per
analysed-class entry, in selected-class order, only when the surface is `ready` and
the definitions are non-null; it forwards the committed class-ID set and creates its
own descriptor list once per mount from the same factory. Feature hooks call these
wrappers directly and do not build their own context, descriptor list or status alias.

The class page's `useClassPageData` calls the single-class wrapper with its selected
class ID. `useHeatmapsPageData` calls the multi-class wrapper with the analysed
entries from `useHeatmapsAnalysis` and its committed `selection.classIds`; the entries
exclude failed and zero-instance classes upstream, and the committed set is
independent of readiness so feedback lifetime follows the teacher's selection. Both
wrappers own their context memos and once-per-mount descriptor lists,
so ordinary rerenders keep the same context and task-list references. Never rebuild
the context object per render: an unstable object re-attaches the effect each render
and was observed in a browser run to produce an attach/publish loop once cache
updates landed. The memo is the loop guard; metadata freshness is not a global
eligibility gate for other tasks.

`runPostAnalysisTasks.ts` accepts a readonly ordered descriptor list, rejects empty
or duplicate IDs before execution (an empty list is valid), and awaits each task
in order. Each task owns eligibility. A thrown/rejected task or invalid outcome
becomes an individually failed outcome; later independent tasks still run. Errors
are normalised/logged through existing helpers, with transport correlation when
available. Serialisable outcome data stays separate from local `Error` and
callback handles; none of these execution handles is sent to GAS.

The hook remembers attempt promises by task ID and optional `getAttemptKey(context)`
for the entire mount, including class navigation and failures. Without that key,
the original successful context object's identity is the attempt key. StrictMode
replay reattaches to pending promises rather than dropping completion or starting
duplicate work. Cleanup suppresses stale state publication; it does not abort
active work, cancel queued writes or prevent later descriptors in that work from
finishing.

Metadata source identity is shared rather than reimplemented per consumer.
`compareAssignmentNewestFirst` in `metadataProjection.ts` orders canonical
assignments newest first with ascending assignment ID as the equal-time
tie-break; canonical target selection and metadata diagnostics use it.
`sourceVersionSignature` in `postAnalysisTasks.ts` performs no sorting. It
serialises the supplied assignment ID/time pairs, retaining raw values and input
order, and `REFRESH_AB_CLASS_METADATA_TASK_ID` is the single task-ID constant used by
the descriptor, feedback, invalidation and diagnostics. The metadata descriptor keys
class plus the newest canonical assignment's source signature. When source timestamps
are not canonical, the task-owned signature keeps the raw assignment ID/time identity
so validation fails inside that task without blocking independent work. Diagnostics
reuse the comparator only for canonical candidates after their own non-throwing
validity filter. The same version is attempted once per mount even
after failure; a new source key or remount permits another attempt. This is not a
global freshness gate for future tasks. The descriptor factory receives the clock
and builds descriptors without reading it; only preparing a changed metadata write
reads that clock. Confirmed saves become
`succeeded` with `confirmedPersistence: true` before the hook completes required
invalidation. The cached attempt includes both refresh settlements, so replay and
metadata-only cache changes repeat neither the write nor invalidation.

`hooks/postAnalysisInvalidation.ts` invalidates detail and list after confirmed
metadata persistence only. A refresh failure becomes a failed outcome retaining
`confirmedPersistence: true` and a separate local Error; later independent tasks
still run. See the [query contract](frontend-react-query-and-prefetch.md#post-analysis-metadata-invalidation).

`hooks/postAnalysisFeedback.ts` owns metadata warnings independently of effect
reattachment and analysis readiness. Its `navigate(committedClassIds)` is set-aware: a class
leaving the committed selection destroys only that class's notices, and the remaining classes
keep theirs. Notification identity, dismissal memory, committed-class ownership and the required
host are owned by the
[warning and diagnostic contract](frontend-logging-and-error-handling.md#post-analysis-metadata-failures).
Two lifecycle rules stay here: effect cleanup suppresses stale state publication only,
so detached work can still finish and invalidate queries, and unmount disposal tolerates
synchronous StrictMode replay.

### Register another task

Add a descriptor to `createPostAnalysisTaskDescriptors` in its intended order. For
example, after implementing a real task owner, registration has this shape
(illustrative only; no second production task is shipped):

```typescript
const descriptor: PostAnalysisTaskDescriptor = {
  id: 'newIndependentTask',
  run: runNewIndependentTask,
  getAttemptKey: getNewIndependentTaskSourceKey,
};
```

- Give the task a stable unique non-empty ID and a typed `run(context)` owner.
  Return a supported success/skip result or throw; do not swallow failures.
- Keep eligibility and source-key semantics in that task. Omit `getAttemptKey`
  only when each new successful context object should permit work. Do not reuse
  metadata freshness as another task's eligibility rule.
- Keep the descriptor list and context stable across ordinary rerenders. Add the
  descriptor to the shared factory, not separate feature effects or per-consumer lists.
- Register only independent work: ordering is not a dependency graph or retry
  policy. Reuse existing transport/queue and schema owners for persistence.
- Add runner and hook tests for ordering, failure isolation and the new task's
  key/eligibility contract. See [Frontend Testing](frontend-testing.md#shared-post-analysis-lifecycle-tests).

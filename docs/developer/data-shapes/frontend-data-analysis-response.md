# Contract: Frontend Data Analysis Response

Contract for the frontend-only, in-memory data-analysis response; its values stay in memory
(see [Persistence](#persistence)). This document covers the ABClass metadata lifecycle, the shared
post-analysis contracts, both consumer surfaces, the error-aware task-preview view models and the
attempt-baseline analysis mode (see
[Attempt-baseline analysis mode](#attempt-baseline-analysis-mode)).

Sibling contracts:

- [Contract: AssignmentDefinition](assignment-definition.md) — owns the live
  assignment and task weighting inputs used by this derived response.
- [Contract: ABClass](abclass.md) — supplies the analysed class (including the
  required nullable `metadata` field on the read schema) and assignments.

Related frontend documents:

- [`data-analysis-architecture.md`](../frontend/data-analysis-architecture.md)

---

## Persistence

None. There is no collection, no `toJSON()`/`toPartialJSON()` serialisation, and no stored
document. Analysis results and the local execution companions below are in-memory values. Only
explicitly projected ABClass metadata crosses persistence, through the existing
[ABClass contract](abclass.md#metadata-writer-projection-and-task).

There is likewise no transport boundary: no `z_Api` handler, controller, response mapper, API
endpoint, or `ALLOWLISTED_METHOD_HANDLERS` entry for this contract. `DataAnalysisService.analyse()`
validates its input with `AveragingAnalyserInputSchema` and its derived `DataAnalysisResponse`
output with `DataAnalysisResponseSchema`. The shared API envelope documented in
[transport-envelope.md](transport-envelope.md) does not apply to this contract.

### Effective weighting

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
item before any display or average accumulator is updated. The shared helper is
used by both analyser accumulation and heatmap column projection.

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

### Response shapes

The response's shape is documented in two parts: the assignment task summaries
below, then the `DataAnalysisResponse` tree with its component shapes and the
analyser's input shapes.

### Assignment task summaries

`DataAnalysisService.analyseAssignmentSummary(input, classId, assignmentId)`
validates the existing `AveragingAnalyserInput` and returns a separate
`AssignmentSummarySchema` result from `assignmentSummary.zod.ts`.

The result carries `classId`, `assignmentId`, `totalStudents`, explicit
`thresholds` (`completeness`, `accuracy`, `incompleteProportion`), `tasks`, and
all tied `mostAccurateTaskKeys` / `leastAccurateTaskKeys`.

Each task carries its definition-scoped `taskKey`, completeness counts
(`completedCount`, `belowThresholdCount`, `notAttemptedCount`,
`completenessErrorCount`), `incompleteAcrossMostStudents`, nullable
`accuracyAverage`, accuracy counts (`accuracyAssessedCount`,
`accuracyNotAttemptedCount`, `accuracyErrorCount`), and
`belowAccuracyThreshold`. Counts describe the class roster, not raw observation
counts. Each criterion partitions the roster; missing cells follow the existing
heatmap N rule. Errors remain separate from N and numeric zero.

This call deliberately summarises the complete requested assignment and roster,
independently of the input's global averaging filters. It isolates that
assignment before reusing `AveragingAnalyser`, preventing shared-definition
assignments from being mixed in the summary. It averages numeric per-student
display scores equally, including zero-weight evidence, rather than returning a
weighted assignment grade. No numeric evidence yields `accuracyAverage: null`.
Ranking and threshold checks use unrounded values; the adaptor formats averages
to two decimal places. The constructor's thresholds are completeness
at least 4 points out of 5, accuracy strictly below 3 points out of 5, and
incompleteness strictly above 50%. `completedCount` counts students meeting the
completeness threshold; it does not imply that their tasks are fully completed.

Presentation lives in `assignmentSummaryAdapter.ts` and
`features/taskHeatmap/TaskHeatmapSummaryCards.tsx`; see
the [single-assignment presentation flow](../frontend/data-analysis-architecture.md#single-assignment-summaries).

### `DataAnalysisResponse`

`DataAnalysisResponseSchema = z.array(AveragingResultSchema)`.

### `AveragingResult`

| #   | Field                        | Type                                                                    | Persistence | Transport | Frontend Zod                                     | Notes                                                                                                                                                |
| --- | ---------------------------- | ----------------------------------------------------------------------- | ----------- | --------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `classId`                    | `string`                                                                | —           | —         | `z.string()`                                     |                                                                                                                                                      |
| 2   | `className`                  | `string\|null`                                                          | —           | —         | `z.string().nullable()`                          |                                                                                                                                                      |
| 3   | `perStudent`                 | `PerStudentRow[]`                                                       | —           | —         | `z.array(PerStudentRowSchema)`                   | Aggregate scope; may contain `excluded`.                                                                                                             |
| 4   | `perTask`                    | `PerTaskRow[]`                                                          | —           | —         | `z.array(PerTaskRowSchema)`                      | Task display scope; never `excluded`.                                                                                                                |
| 5   | `perClass`                   | `PerClassResult`                                                        | —           | —         | `PerClassResultSchema`                           | Aggregate scope.                                                                                                                                     |
| 6   | `appliedCriterionWeightings` | `{ completeness, accuracy, spag: number }`                              | —           | —         | `AppliedCriterionWeightingsSchema`               | Echoes the weightings actually applied.                                                                                                              |
| 7   | `appliedAnalysisMode`        | `'absolute' \| 'topDecileBaseline'`                                     | —           | —         | `AnalysisModeSchema`                             | Required echo of the mode actually applied to this result.                                                                                           |
| 8   | `attemptBaseline`            | `{ poolStudentIds: string[]; baselineTaskKeys: string[] } \| undefined` | —           | —         | `AttemptBaselineSchema.optional()`               | Present only when `appliedAnalysisMode` is `'topDecileBaseline'`; see [Attempt-baseline analysis mode](#attempt-baseline-analysis-mode).             |
| 9   | `perStudentTaskMetrics`      | `PerStudentTaskMetric[] \| undefined`                                   | —           | —         | `z.array(PerStudentTaskMetricSchema).optional()` | Heatmap-facing. The analyser always emits it (an empty array when no per-(student, task) accumulators exist); `.optional()` only tolerates omission. |

### `PerStudentRow`

Aggregate scope. Uses the shared four-state `MetricResultSchema`; it does **not**
carry `averageContribution`.

| #   | Field          | Type           | Frontend Zod            | Notes                                                                                                      |
| --- | -------------- | -------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | `studentId`    | `string`       | `z.string()`            |                                                                                                            |
| 2   | `studentName`  | `string\|null` | `z.string().nullable()` | A `null` name is a data-source bug; the row builder throws immediately and names the offending student ID. |
| 3   | `completeness` | `MetricResult` | `MetricResultSchema`    | Contribution roll-up over the student's per-task accumulators.                                             |
| 4   | `accuracy`     | `MetricResult` | `MetricResultSchema`    | Contribution roll-up.                                                                                      |
| 5   | `spag`         | `MetricResult` | `MetricResultSchema`    | Contribution roll-up.                                                                                      |
| 6   | `overall`      | `MetricResult` | `MetricResultSchema`    | Composite of the three criterion roll-ups.                                                                 |

### `PerTaskRow`

Task display scope. Uses the narrow three-state `TaskDisplayMetricSchema` and
carries `averageContribution`.

| #   | Field                 | Type                  | Frontend Zod                | Notes                                                                                                  |
| --- | --------------------- | --------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | `definitionKey`       | `string`              | `z.string()`                |                                                                                                        |
| 2   | `taskId`              | `string`              | `z.string()`                |                                                                                                        |
| 3   | `taskTitle`           | `string\|null`        | `z.string().nullable()`     | Always `null`; reserved for cross-reference resolution.                                                |
| 4   | `averageContribution` | `AverageContribution` | `AverageContributionSchema` | Derived from live definition weights.                                                                  |
| 5   | `completeness`        | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                                                  |
| 6   | `accuracy`            | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                                                  |
| 7   | `spag`                | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                                                  |
| 8   | `overall`             | task display metric   | `TaskDisplayMetricSchema`   | Composite; falls back to the display overall when the composite would otherwise resolve to `excluded`. |

### `PerClassResult`

Aggregate scope. Uses the shared four-state `MetricResultSchema`.

| #   | Field          | Type           | Frontend Zod         | Notes                                      |
| --- | -------------- | -------------- | -------------------- | ------------------------------------------ |
| 1   | `completeness` | `MetricResult` | `MetricResultSchema` | Contribution roll-up for the class.        |
| 2   | `accuracy`     | `MetricResult` | `MetricResultSchema` | Contribution roll-up for the class.        |
| 3   | `spag`         | `MetricResult` | `MetricResultSchema` | Contribution roll-up for the class.        |
| 4   | `overall`      | `MetricResult` | `MetricResultSchema` | Composite of the three criterion roll-ups. |

### `AppliedCriterionWeightings`

| #   | Field          | Type     | Frontend Zod | Notes                                           |
| --- | -------------- | -------- | ------------ | ----------------------------------------------- |
| 1   | `completeness` | `number` | `z.number()` | Defaults to `0.4`; may be overridden by filter. |
| 2   | `accuracy`     | `number` | `z.number()` | Defaults to `0.4`.                              |
| 3   | `spag`         | `number` | `z.number()` | Defaults to `0.2`.                              |

### `PerStudentTaskMetric`

Task display scope. Uses the narrow three-state `TaskDisplayMetricSchema` and
carries `averageContribution`.

| #   | Field                 | Type                  | Frontend Zod                | Notes                                                                               |
| --- | --------------------- | --------------------- | --------------------------- | ----------------------------------------------------------------------------------- |
| 1   | `classId`             | `string`              | `z.string()`                | Echoed from the input class.                                                        |
| 2   | `studentId`           | `string`              | `z.string()`                |                                                                                     |
| 3   | `taskKey`             | `string`              | `z.string()`                | Built by `buildTaskKey(definitionKey, taskId)` from the definition key and task ID. |
| 4   | `averageContribution` | `AverageContribution` | `AverageContributionSchema` | Derived from live definition weights.                                               |
| 5   | `completeness`        | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                               |
| 6   | `accuracy`            | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                               |
| 7   | `spag`                | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                               |
| 8   | `overall`             | task display metric   | `TaskDisplayMetricSchema`   | Display accumulation.                                                               |

### Input shapes

`AveragingAnalyserInputSchema` is a strict object of `filter`, `classes`, and
`assignmentDefinitionPartials`. `AnalysisFilterSchema` requires `analysisMode`
(`AnalysisModeSchema`, no default) and a non-empty `classIds` array, and
permits optional `dateRange`, `topicKeys`, `assignmentDefinitionKeys`, and
`criterionWeightings` (which must sum to `1` within a `1e-9` float-drift
tolerance).

`classes` is `z.array(ClassFullSchema)`, so each analysed class requires the
shared nullable `ABClassMetadataSchema` owned by
[Contract: ABClass](abclass.md). The analyser does not read metadata when
producing scores or derived outputs. Legacy backend absence arrives as explicit
`null`; a missing or malformed metadata field fails input validation rather than
being stripped. Unrelated unknown fields are stripped, and the separate
not-found response wrapper is nullable, as defined by the owning class schemas.

### ABClass mutation boundary

Frontend strict request schemas and queued `upsertABClass` / `updateABClass`
services under `services/abClass/`; their fields and omission/null/whole-replacement semantics
are owned by [Contract: ABClass — mutation schemas and queued services](abclass.md#mutation-schemas-and-queued-services).
The wrappers validate before the shared `CLASSES_BULK_MUTATION_JOB_NAME`
(`classesBulkMutation`) enqueue and parse real
`ClassPartialSchema` responses.

`cohortKey` and `yearGroupKey` are required non-null strings in the frontend request schema,
matching the unchanged backend required-parameter guard. Null rejects before enqueue;
read/response keys and optional update keys remain nullable. Optional whole `metadata`
replacement remains nullable on both mutations.

`DataAnalysisService` is synchronous and I/O-free.
`runApiQueuedTask` in the queue owner `services/api/apiQueue.ts` accepts a local callback held in
memory; transport stays in `services/apiService.ts`, with direct-owner imports.

### Metadata refresh execution contracts

These are local TypeScript execution contracts, **not** API requests/responses or additions
to `DataAnalysisResponseSchema`. The shared lifecycle validates its context and serialisable
outcome data through `postAnalysis.zod.ts`
(see [Shared post-analysis lifecycle](#shared-post-analysis-lifecycle)).
Existing class, definition, analysis and metadata schemas retain their own validation boundaries.
Callbacks and Errors never become wire data.

| Type / actual owner                                                                                                             | Field                          | Type                                          | Notes                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PostAnalysisContext` — `services/dataAnalysis/postAnalysis/postAnalysis.zod.ts`; consumed directly by `refreshABClassMetadata` | `classFull`                    | `ClassFull`                                   | Complete validated class, never a Heatmaps selection or display slice.                                                                             |
| Same                                                                                                                            | `assignmentDefinitionPartials` | `AssignmentDefinitionPartial[]`               | Live registry used for recalculation.                                                                                                              |
| Same                                                                                                                            | `averagingResult`              | `AveragingResult`                             | Successful validated analysis authorising invocation; the task trusts the caller-supplied context without reparsing it or persisting it as scores. |
| `MetadataRefreshInput` — `services/abClass/abClassMetadataService.ts`                                                           | `classId`                      | `string`                                      | Identity for authoritative fresh read.                                                                                                             |
| Same                                                                                                                            | `assignmentDefinitionPartials` | `AssignmentDefinitionPartial[]`               | Every fresh class assignment must resolve before calculation.                                                                                      |
| `MetadataRefreshSkipped` — `services/dataAnalysis/postAnalysis/metadataProjection.ts`                                           | `status`                       | `'skipped'`                                   | Shared no-op variant.                                                                                                                              |
| Same                                                                                                                            | `reason`                       | `'noAssignments'\|'unchanged'\|'staleSource'` | Empty assignments, matching source version, or source older than stored history; compile-time pinned to `MetadataRefreshSkipped['reason']`.        |
| `MetadataRefreshDecision` — same projection owner, changed variant                                                              | `status`                       | `'changed'`                                   | Union alternative to `MetadataRefreshSkipped`.                                                                                                     |
| Same                                                                                                                            | `target`                       | `AssignmentPartial`                           | Newest assignment instance after all candidate timestamps validate, selected from the class read.                                                  |
| `RefreshOutcome` — `services/abClass/abClassMetadataService.ts`, saved variant                                                  | `status`                       | `'saved'`                                     | Union alternative to `MetadataRefreshSkipped`.                                                                                                     |
| Same                                                                                                                            | `confirmedPersistence`         | `true`                                        | Returned after a successful update and real partial-response parse.                                                                                |
| Same                                                                                                                            | `classPartial`                 | `ClassPartial`                                | `parseApiResponse(ClassPartialSchema, 'updateABClass', data)` output, including required nullable metadata.                                        |

`refreshABClassMetadata(context: PostAnalysisContext, now: () => string)` consumes the shared
lifecycle type directly and declares no task-local context type. It passes `classFull` to the
cheap freshness gate and forwards `assignmentDefinitionPartials` plus the class identity to the
reserved-slot writer, which re-reads and recomputes from the complete unsliced class.
`averagingResult` authorises invocation but is never reparsed or persisted as display scores.

Exact unions:

```ts
type MetadataRefreshDecision =
  MetadataRefreshSkipped | { status: 'changed'; target: AssignmentPartial };

type RefreshOutcome =
  | MetadataRefreshSkipped
  | { status: 'saved'; confirmedPersistence: true; classPartial: ClassPartial };
```

`refreshABClassMetadata(context, now: () => string): Promise<RefreshOutcome>` performs
the cheap complete-class timestamp gate before enqueueing.
`refreshABClassMetadataInQueue(input, now: () => string): Promise<RefreshOutcome>` owns
the full `CLASSES_BULK_MUTATION_JOB_NAME` (`classesBulkMutation`) reservation: fresh validated
read → target/freshness recheck → all-assignment live-definition coverage → one
`analyseClassSummary(input, { target, recentAssignments })` call → summary-to-metadata merge →
validated whole update → real partial-response parse. The lane constant is exported once from
`abClassMutationService.ts` and imported by `abClassMetadataService.ts`, so both queued mutation
wrappers and the reserved-slot writer share one lane symbol; no import cycle exists. The queue,
transport, projection and persistence owners are imported directly, without a facade or second queue.

No-op decisions skip calculation, writes, the clock and network access; the cheap gate stays
local. Every candidate partial timestamp must be canonical UTC; selection is timestamp
descending then assignment ID ascending via `localeCompare`. Equal stored ID/timestamp
returns `unchanged` first; otherwise older than its matching entry or any stored recent entry
returns `staleSource`. Equal timestamps on different IDs remain eligible; score, weighting,
definition and roster-only changes do not make a source fresh. The three task-owned
reasons are compile-time pinned in `postAnalysis.zod.ts`: `SKIPPED_REASONS` is declared with
`satisfies readonly MetadataRefreshSkipped['reason'][]`, and its single tuple feeds the skipped
result enum reused by both task-result and outcome schemas. Reason drift therefore fails
compilation instead of turning a legitimate no-op into a lifecycle parse failure.

The successful display result is never the persistence oracle. The writer adds no
calculation: it builds the unchanged `AveragingAnalyserInput` from the fresh class read with
`{ classIds: [classId], analysisMode: 'absolute' }` as filter, then supplies the freshness
decision's target and the newest three fresh-class assignments (newest-first) as options to a
single `analyseClassSummary()` call. The `ClassSummaryAnalyser` owns all calculation, including
baseline selection and isolated per-assignment scores.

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
[ABClass — metadata writer](abclass.md#metadata-writer-projection-and-task).
The rolling merge validates through the non-nullable `NonNullableABClassMetadataSchema` and
returns `NonNullable<ABClassMetadata>`, so the write path has no nullable-union branch;
`UpdateABClassRequestSchema` validates the whole replacement.

Failures reject rather than returning a `failed` outcome: calculation/validation/read/write
failures propagate and not-found is not an upsert. The shared runner records them as individual
failed outcomes, separately from the task's `RefreshOutcome` union; a response-parse failure can
reject after a backend write without producing the saved variant. `confirmedPersistence` records
the confirmed save, not query-refresh success.

Helper discovery/status is owned by
[Frontend shared helpers](../frontend/frontend-shared-helpers-and-abstraction-standards.md#928-frontend-abclass-metadata-and-post-analysis).

#### Multi-class page lifecycle

The page-level lifecycle runs one context per analysed class. The Heatmaps surface uses the
multi-class form; the class page keeps the single-class form described above.

- `usePostAnalysisTasks` keeps its single-context signature and flat `{ outcomes }` return.
- `usePostAnalysisTasksForClasses(contexts, committedClassIds, tasks)` (owner
  `hooks/usePostAnalysisTasksForClasses.ts`) returns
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

### Shared post-analysis lifecycle

#### Validated context

Owner: `services/dataAnalysis/postAnalysis/postAnalysis.zod.ts` →
`PostAnalysisContextSchema`; `PostAnalysisContext` derives with `z.infer`.

| Field                          | Type                            | Frontend Zod                                 | Notes                                                                                                                                          |
| ------------------------------ | ------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `classFull`                    | `ClassFull`                     | `ClassFullSchema`                            | Required complete unsliced source class, including required nullable metadata. Completeness is caller-owned, not provable from array contents. |
| `assignmentDefinitionPartials` | `AssignmentDefinitionPartial[]` | `AssignmentDefinitionPartialsResponseSchema` | Required live definitions; the metadata writer separately checks all-assignment coverage.                                                      |
| `averagingResult`              | `AveragingResult`               | `AveragingResultSchema`                      | Required successful validated display result; may be selected/filtered and is never the persistence oracle.                                    |

The outer `z.strictObject` rejects extra keys and refines equality of
`classFull.classId` and `averagingResult.classId`. Missing/null inputs reject; parsing
copies schema-owned nested data. Nested owners apply their own strict/strip rules. The hook parses non-null context
after commit before any task starts. The runner accepts a trusted typed context and does
not independently parse it. Invalid context or descriptor-list validation rejects the lifecycle
boundary, not an individual task. Passing `null` to the hook explicitly requests no work and clears
published outcomes; it is not a nullable member of `PostAnalysisContextSchema`. A `null`
context for the unchanged `selectedClassId` indicates analysis readiness only, not class
departure: it clears published outcomes but leaves feedback ownership and a pending
same-class attempt intact. The metadata refresh task consumes this shared type directly and
declares no narrowed context (see
[Metadata refresh execution contracts](#metadata-refresh-execution-contracts)).

#### Serialisable outcome data

Same schema owner → `PostAnalysisTaskOutcomeDataSchema`, a
`z.discriminatedUnion('status', ...)` of strict objects; inferred type
`PostAnalysisTaskOutcomeData`. **Serialisable does not mean wire data:** none is sent to GAS.

| Field                  | Type                                          | Frontend Zod                 | Notes                                                                                                                                                                   |
| ---------------------- | --------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taskId`               | `string`                                      | `z.string().min(1)`          | Required in every variant; no trimming or identifier-safety refinement.                                                                                                 |
| `status`               | `'pending'\|'succeeded'\|'skipped'\|'failed'` | Respective `z.literal(...)`  | Required discriminator; `saved` remains a writer-only status.                                                                                                           |
| `confirmedPersistence` | `true\|undefined`                             | `z.literal(true).optional()` | Succeeded and failed variants only; absence is valid, false/null reject. Failed may retain a confirmed save after refresh failure. No query-refresh success is implied. |
| `reason`               | `'noAssignments'\|'unchanged'\|'staleSource'` | `z.enum(SKIPPED_REASONS)`    | Required only for skipped; other variants reject it. `SKIPPED_REASONS` is the pinned tuple.                                                                             |

Pending contains exactly taskId/status; failed additionally permits optional
`confirmedPersistence: true`. No technical Error, callback, user-copy or class partial
field is accepted. The hook publishes pending with a separate null Error before awaiting
each ordered result. Task results remain strictly succeeded/skipped: the failed-data
extension does not permit a descriptor to return pending/failed.

#### Validated task results

Same schema owner → `PostAnalysisTaskResultSchema`, a strict
`z.discriminatedUnion('status', [SucceededResultSchema, SkippedResultSchema])`;
`PostAnalysisTaskResult` derives with `z.infer` and is re-exported as a type by the
runner. The outcome-data schema reuses these variants with required `taskId` added.

| Field                  | Type                                          | Frontend Zod                 | Notes                                                        |
| ---------------------- | --------------------------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `status`               | `'succeeded'\|'skipped'`                      | Respective `z.literal(...)`  | Pending/failed belong to the lifecycle, never a task return. |
| `confirmedPersistence` | `true\|undefined`                             | `z.literal(true).optional()` | Succeeded only; false/null reject.                           |
| `reason`               | `'noAssignments'\|'unchanged'\|'staleSource'` | `z.enum(SKIPPED_REASONS)`    | Required for skipped only.                                   |

Results reject extra keys, including task-supplied `taskId` and technical Errors.
The runner validates the awaited result **before** constructing outcome data with
the authoritative descriptor-owned `taskId`. Returning pending/failed is a parse
failure: the runner records failed data with a non-null local Error and continues
later independent tasks. The wider outcome schema does not admit extra task-return states.

#### Local typed execution handles

Owner: `services/dataAnalysis/postAnalysis/runPostAnalysisTasks.ts`. Descriptor/function/Error
handles have **no Zod/wire representation**; the schema-derived task result above is
serialisable local data, not a function handle or wire payload.

| Contract                     | Field             | Type                                                                                        | Notes                                                                                                                                                                                |
| ---------------------------- | ----------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PostAnalysisTaskDescriptor` | `id`              | `string` (readonly)                                                                         | Task-list validation rejects empty or duplicate IDs before any task starts.                                                                                                          |
| Same                         | `run`             | `(context: PostAnalysisContext) => PostAnalysisTaskResult\|Promise<PostAnalysisTaskResult>` | Required local operation; no function enters a payload.                                                                                                                              |
| Same                         | `getAttemptKey`   | `((context: PostAnalysisContext) => string)\|undefined`                                     | Optional task-owned mount-local identity; not a global metadata freshness gate.                                                                                                      |
| `PostAnalysisTaskResult`     | `status`          | `'succeeded'\|'skipped'`                                                                    | Succeeded permits optional `confirmedPersistence?: true`; skipped requires the same three-value reason union above. Failure is thrown/rejected, not returned by this typed contract. |
| `PostAnalysisTaskOutcome`    | `data`            | `PostAnalysisTaskOutcomeData`                                                               | Parsed result plus descriptor-owned `taskId`, or runner-created failed data.                                                                                                         |
| Same                         | `error`           | `Error\|null`                                                                               | `toError` normalises failures; successful/skipped/pending outcomes have null. Technical Error stays local, not user-safe copy.                                                       |
| Hook `PostAnalysisState`     | `outcomes`        | `PostAnalysisTaskOutcome[]`                                                                 | Ordered state; constructor initialises an empty list.                                                                                                                                |
| Hook `usePostAnalysisTasks`  | `selectedClassId` | `string\|null`                                                                              | Required third argument; committed class ownership, independent of analysis readiness.                                                                                               |

`runPostAnalysisTasks(context, tasks)` takes a readonly ordered descriptor list, validates
IDs, awaits each task, validates its result before adding descriptor-owned taskId and retains each
failure without blocking later independent tasks. Throws, rejections and result-parse
failures become failed outcomes. `postAnalysisDiagnostics.ts` owns the shared bounded
diagnostic: taskId/classId, optional newest canonical source assignmentId for metadata (ordered
by the shared `compareAssignmentNewestFirst` comparator), optional `confirmedPersistence: true`
on post-save refresh failures, and available
`ApiTransportError` requestId/errorCode. Task-owned diagnostics stay bounded to those
identifiers, separate from the transport parameter/debug and response-preview diagnostics.

`postAnalysisTasks.ts` → `createPostAnalysisTaskDescriptors(now: () => string)` returns the
stable descriptor list containing only `refreshABClassMetadata`. Creating descriptors starts no
work; the injected clock remains read only when preparing an actual changed write. The
descriptor maps writer `saved` to `{ status: 'succeeded', confirmedPersistence: true }`,
forwarding skipped results unchanged; the writer's returned `classPartial` is not included in
lifecycle outcome data. The same module exports `REFRESH_AB_CLASS_METADATA_TASK_ID` as the
single task-ID constant consumed by feedback, invalidation and diagnostics, and
`sourceVersionSignature(assignments)` as the shared raw ID/time identity, preserving
supplied values and order, used by both the metadata attempt key and the unkeyed
feedback fallback. Newest-first ordering is owned once by
`compareAssignmentNewestFirst` in `metadataProjection.ts` and applies to canonical
target selection and diagnostics, not to source serialisation.

#### Attempt identity and ownership

`hooks/usePostAnalysisTasks.ts` owns one `PostAnalysisOwner` per mount, backed by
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
  Post-commit mount lifecycle, StrictMode reattachment and cleanup rules are owned by
  [Data Analysis Architecture § Shared post-analysis lifecycle and extension](../frontend/data-analysis-architecture.md#shared-post-analysis-lifecycle-and-extension).
- Same-version work from distinct mounts relies on the writer's fresh in-lane recheck.
- Both averaging surfaces enter through `hooks/usePagePostAnalysisTasks.ts`: the class page calls
  the single-class `usePagePostAnalysisTasks`, and the Heatmaps surface calls the multi-class
  `usePagePostAnalysisTasksForClasses`. Both memoise their context inputs and create the
  descriptor list once per mount. The feature hooks keep no per-feature context, descriptor list
  or status alias. Eligibility, memoisation and loop-guard semantics are owned by the same
  architecture section.

#### Confirmed persistence and refresh settlement

Owner: `hooks/postAnalysisInvalidation.ts` → `completePostAnalysisInvalidation`.
Only `refreshABClassMetadata` with succeeded data and `confirmedPersistence: true` proceeds
to invalidation; skipped, failed and unconfirmed outcomes pass through unchanged. The two
required invalidations (`queryKeys.abClass(classId)` and `queryKeys.classPartials()`), their
settlement handling and the no-imperative-read rule are owned by the
[query contract](../frontend/frontend-react-query-and-prefetch.md#post-analysis-metadata-invalidation);
the bounded refresh-failure diagnostic is owned by the
[logging contract](../frontend/frontend-logging-and-error-handling.md#post-analysis-metadata-failures).

If either required refresh rejects, the attempt settles as
`{ data: { taskId, status: 'failed', confirmedPersistence: true }, error }`, retaining the
first normalised refresh Error locally. Save confirmation is not withdrawn and the successful
display analysis is not replaced by this task failure. This extension affects only lifecycle
outcome data and bounded diagnostics, not task returns, writer `RefreshOutcome`, or any wire
shape.

#### Feedback ownership and safe copy

Owner: `hooks/postAnalysisFeedback.ts` → `PostAnalysisFeedback`, using the required existing
`App.useApp().notification` host. Only a mounted metadata failed outcome for a class in the
committed selection offers a warning; the two warning variants, their exact copy, host usage,
persistence, dismissal and diagnostic behaviour are owned by the
[logging contract](../frontend/frontend-logging-and-error-handling.md#post-analysis-metadata-failures).

Warning identity is JSON of mount-owned React `useId`, the owning classId, taskId and source
identity. Keyed tasks use their attempt key; the unkeyed fallback uses the raw assignment ID/time
list in supplied order. Shown-key memory lasts the mount, including after dismissal or
navigation, so same-version effect replay does not reopen a notice. Closing removes only
visible-key ownership; a class departing the committed selection and actual unmount destroy only
this owner's visible keys for the departed classes. Notification hosts, callback/clock handles,
React mount IDs, Maps/Sets and technical Errors stay local and have no serialised
persistence/transport representation.

#### Frontend test-only acceptance boundary

These suites exercise the metadata-refresh contract through the real browser and dispatcher
without adding production shapes. Test paths are listed in the [File Index](#file-index).

- The scenario helper builds the canonical `small` class `class-2` historical-source boundary
  (`metadata: null`, final null-name assignment omitted) and derives replacement values from
  standard full-class and isolated-target analyses with explicit metric-state mapping.
- Persistence acceptance covers changed writes on both averaging surfaces, a full fresh read
  with no repeat write, and a later source version producing a further write.
- Feedback acceptance covers save-failure and confirmed-save refresh-failure warnings, keyboard
  dismissal, viewport/theme containment and readiness-null contexts.
- Node real-dispatcher coverage exercises frontend consumer compatibility and envelope/error
  propagation with prepared controller/mutation data; controller, persistence and stored-integrity
  validation are owned by
  [Contract: ABClass — frontend test-only contracts](abclass.md#test-only-synthetic-capability).

## Sub-entities

### `AverageContribution`

Backend model: none (frontend schema only).
Frontend Zod: `AverageContributionSchema` in
`src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts`.

```ts
type AverageContribution = {
  effectiveWeight: number;
  includedInAverage: boolean;
};
```

The schema is a strict object with a refinement. The required relationship is a
truth table, not a free pairing:

| `effectiveWeight`   | `includedInAverage` | Result                          |
| ------------------- | ------------------- | ------------------------------- |
| `> 0`               | `true`              | Accepted                        |
| `> 0`               | `false`             | Rejected — contradictory        |
| `0`                 | `false`             | Accepted                        |
| `0`                 | `true`              | Rejected — contradictory        |
| `< 0`               | any                 | Rejected by `z.number().min(0)` |
| `NaN` / `±Infinity` | any                 | Rejected as non-finite          |

The refinement message is
`includedInAverage must be true exactly when effectiveWeight > 0`.

The following public shapes require `averageContribution`:

| Shape                     | Owner schema                 | Purpose                              |
| ------------------------- | ---------------------------- | ------------------------------------ |
| `PerStudentTaskMetric`    | `PerStudentTaskMetricSchema` | Per-student heatmap cell evidence    |
| `PerTaskRow`              | `PerTaskRowSchema`           | Per-task analysis display evidence   |
| `HeatmapTaskColumn`       | `heatmapAdapter.ts` (TS)     | Embedded heatmap task-group metadata |
| `MergedHeatmapTaskColumn` | `heatmapAdapter.merged.ts`   | Merged heatmap task-group metadata   |

Task-level contribution metadata is carried by the four shapes listed above.

### `MetricResult`

Backend model: none (frontend schema only).
Frontend Zod: `MetricResultSchema` (exported, four states) and
`TaskDisplayMetricSchema` (exported, three states) in
`src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts`.

```ts
type MetricResult =
  | {
      state: 'computed';
      value: number;
      totalWeight: number; // non-negative in domain terms; no .min(0) on the schema
      applicableDataPoints: number; // integer >= 1
      totalDataPoints: number; // integer >= 0
    }
  | {
      state: 'notAttempted';
      value: 'N';
      totalWeight: number;
      applicableDataPoints: 0;
      totalDataPoints: number; // integer >= 1
    }
  | {
      state: 'excluded';
      value: null;
      totalWeight: 0;
      applicableDataPoints: 0;
      totalDataPoints: number; // integer >= 1
    }
  | {
      state: 'error';
      value: 'E';
      totalWeight: number; // >= 0
      applicableDataPoints: 0;
      totalDataPoints: number; // integer >= 0
    };
```

`totalWeight` remains the sum of contribution weights, not display weights. A
numeric zero-weight task display can therefore have `totalWeight: 0`.

At aggregate scopes, `totalDataPoints` retains every observed numeric and raw `N`
input, including zero-weight display observations that contribute nothing to the
average. Computed and not-attempted aggregate results therefore report their
contributing observations plus any additional non-contributing observed inputs,
so `totalDataPoints` can exceed `applicableDataPoints`. The retained
observations never change the result value, `totalWeight`, `applicableDataPoints`,
or the resolved state; the overall composite is the widest case, summing
`totalDataPoints` across all three criteria even when a criterion is an error or
has zero configured weighting.

#### Aggregate-only `excluded` validation

`excluded` is the only aggregate-only state. `ExcludedMetricSchema` enforces:

- `value` is exactly `null`;
- `totalWeight` is exactly `0`;
- `applicableDataPoints` is exactly `0`;
- `totalDataPoints` is an integer of at least `1`, so an `excluded` result always
  represents at least one observed but non-contributing data point;
- placement: `excluded` is a member of the shared `MetricResultSchema` only.
  `PerTaskRow` and `PerStudentTaskMetric` use the narrow task display union,
  which omits it.

The schema does **not** encode the domain conditions "no input contributed for
any reason" or "not composed entirely of errors". Those are resolved by the
analyser's aggregate state precedence before the result is produced. A
`notAttempted` shape with `totalDataPoints: 0` (the Class-page no-data
placeholder) fails `MetricResultSchema` and is accepted only through the
adapter-local union described below.

#### Narrow task display union

`TaskDisplayMetricSchema` is an exported discriminated union of `computed`,
`notAttempted`, and `error`. Its inferred `TaskDisplayMetric` type is propagated
through analyser task projection, both heatmap adapters, heatmap table cells,
and task-preview assembly. It deliberately omits `excluded` so task displays
keep numeric zero-weight scores and genuine raw `N` values visible.

| Shape                  | Metric field schema       |
| ---------------------- | ------------------------- |
| `PerTaskRow`           | `TaskDisplayMetricSchema` |
| `PerStudentTaskMetric` | `TaskDisplayMetricSchema` |
| `PerStudentRow`        | `MetricResultSchema`      |
| `PerClassResult`       | `MetricResultSchema`      |

The analyser's `resolveDisplayMetric` return type is the schema-derived
`TaskDisplayMetric`, so task projection cannot emit `excluded`; the output
schemas reject it at runtime as a second boundary. Task-preview data carries
that same `TaskDisplayMetric` on its single discriminated `metric` field, so
`computed` with `null` is not representable. The no-submission override is a
separate mechanism: when `cellData` is `null`, `assembleTaskPreviewData`
substitutes the frozen `NOT_ATTEMPTED_METRIC` even when the analyser reported
`computed`, so a `computed` metric is never shown against a cell with no
submission.

### `ClassPageAdapterResult`

Frontend Zod: `ClassPageAdapterResultSchema` in
`src/frontend/src/features/classPage/classPageAdapter.zod.ts`.
Adapter: `adaptClassPageToViewModel()` in `src/frontend/src/features/classPage/classPageAdapter.ts`.

`recentAssignments` carries the complete supplied class assignment history, not a
truncated top-three selection. Trust validation covers the whole list before it is
ordered: duplicate `assignmentId` values throw, and `validateUpdatedAt` rejects a
null or unparseable `updatedAt` on any assignment. Every validated assignment then
builds a `RecentAssignmentCardModel` through `buildRecentAssignment`, rolling up its
available per-task evidence through `rollupCardCriteria` (or the no-data placeholder
when no rows exist) and computing `average` via `computeOverallComposite`. No entry
is omitted for recency.

Ordering is `updatedAt` descending with `assignmentId` ascending as the
equal-timestamp tie-break, applied by the shared `compareAssignmentUpdatedAtDesc`
comparator so the adapter result and the Class-page prefetch use identical
newest-first ordering. `ClassPageAdapterResultSchema` validates the array shape only
and imposes no length cap. The initial three-entry display limit is temporary and
owned by the presentation layer: `RecentAssignmentsSection` filters and sorts the
supplied list, then slices the matching rows with `INITIAL_VISIBLE_ASSIGNMENTS = 3`
for display only. It is not a property of the adapter result or its schema.

### `ClassPageDisplayMetric` (adapter-local exception)

Frontend Zod: `ClassPageDisplayMetricSchema` in
`src/frontend/src/features/classPage/classPageAdapter.zod.ts`.

`ClassPageNoDataMetricSchema` is an exact, adapter-local presentation shape:

```ts
{
  state: 'notAttempted';
  value: 'N';
  totalWeight: 0;
  applicableDataPoints: 0;
  totalDataPoints: 0;
}
```

`ClassPageDisplayMetricSchema` is
`z.union([MetricResultSchema, ClassPageNoDataMetricSchema])`. It is deliberately a
plain `z.union` rather than a discriminated union because the placeholder shares
the `notAttempted` state literal with the shared union.

This zero-data shape is **not** an analyser `MetricResult`, is **not** a raw `N`,
and must not become `excluded`. It fails the shared `MetricResultSchema`
(`totalDataPoints` must be at least `1` there), so the shared raw-`N` invariant is
not weakened. The placeholder is local to the Class-page adapter model and never
crosses the analyser, persistence, or transport boundary. `classMetrics` on
`ClassPageAdapterResultSchema` uses the strict four-state `MetricResultSchema`, so
it accepts `excluded` but rejects the no-data placeholder; only
`recentAssignments` and `studentAverages` use the display union.

#### Heatmap missing-cell `N` placeholder (intentionally different)

A second presentation-only `N` shape exists on the heatmap path. The frozen,
exported `NOT_ATTEMPTED_METRIC` in `heatmapAdapter.ts` uses
`totalDataPoints: 1`. It has two consumers and is deliberately different from
the Class-page zero-data placeholder:

- `buildCellsForStudent` uses it as the fallback for a missing
  `(studentId, taskKey)` metric on a task column that is otherwise in scope, and
  reuses it directly as a `TaskDisplayMetric` across all three criteria.
- `assembleTaskPreviewData` uses it in the task-preview no-submission branch when
  `cellData` is `null`, standing in for the absent `(student, task)` submission on
  the `metric` field even when the analyser reported `computed`.
- Both consumers stand in for an absent submission or metric at task display
  scope, so the value must satisfy the task-level `notAttempted` invariant
  (`totalDataPoints >= 1`); `totalDataPoints: 1` is the schema-valid choice.
- The Class-page placeholder represents a genuinely empty aggregate surface and
  uses `totalDataPoints: 0`, accepted only through
  `ClassPageDisplayMetricSchema`.

Neither shape is a raw analyser `N`, and neither can become `excluded`. The
`totalDataPoints` difference is intentional and must not be normalised away.

### State resolution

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

### Heatmap projection contract

Heatmap adapters resolve `AverageContribution` from the live
assignment-definition partial and emit it on task-column descriptors. UI code
must consume that descriptor and must not derive weighting from displayed scores
or duplicate definition resolution.

| Field                       | `HeatmapTaskColumn`   | `MergedHeatmapTaskColumn` |
| --------------------------- | --------------------- | ------------------------- |
| `taskKey`                   | `string`              | `string`                  |
| `taskId`                    | `string`              | `string`                  |
| `taskTitle`                 | `string\|null`        | `string\|null`            |
| `averageContribution`       | `AverageContribution` | `AverageContribution`     |
| `includedInAttemptBaseline` | `boolean`             | `boolean`                 |
| `assignmentId`              | —                     | `string`                  |
| `definitionKey`             | —                     | `string`                  |
| `assignmentName`            | —                     | `string`                  |

`MergedHeatmapTaskColumn` is produced by spreading the shared `buildTaskColumns`
projection and adding the full assignment identity, so the contribution metadata
is inherited unchanged. `includedInAttemptBaseline` is set by the same shared
projection from the caller's baseline set: `adaptMetricsToHeatmap` derives the
set from its own result's mode echo under the Baseline narrowing rule's
fail-fast, while the merged chain passes `null` (absolute mode), so every merged
column is included. In merged heatmaps, a definition-scoped duplicate
`taskKey` has one unambiguous contribution value: duplicate columns are collapsed
by `taskKey`, every collapsed instance shares the same definition-scoped
effective weighting, and the surviving column keeps the first occurrence's
assignment identity.

#### Multi-class merged view model

`MergedHeatmapResult` (owner `services/dataAnalysis/heatmapAdapter.merged.ts`) is the
multi-class merged heatmap. The per-class stage projects each analysed class through
`adaptMetricsToMergedHeatmap` into a `ClassHeatmapProjection` (same owner), and
`mergeClassHeatmaps` in `services/dataAnalysis/heatmapAdapter.merged.multiClass.ts` merges
those projections, in selected-class order, into:

```ts
interface MergedHeatmapResult {
  classIds: readonly string[];
  sourceAssignments: ReadonlyArray<{
    classId: string;
    assignmentId: string;
    definitionKey: string;
    assignmentName: string;
  }>;
  taskColumns: ReadonlyArray<MergedHeatmapTaskColumn>;
  selectedClassCount: number;
  rows: ReadonlyArray<{
    rowKey: string; // `${classId}::${studentId}`
    classId: string;
    className: string;
    studentId: string;
    studentName: string;
    cells: ReadonlyArray<{
      completeness: TaskDisplayMetric;
      accuracy: TaskDisplayMetric;
      spag: TaskDisplayMetric;
    }>;
  }>;
}
```

`ClassHeatmapProjection` (same owner) is the per-class stage's output. The merge stamps its
identity onto the merged rows and source assignments:

| Field               | Type                        | Notes                                                                                     |
| ------------------- | --------------------------- | ----------------------------------------------------------------------------------------- |
| `classId`           | `string`                    | Stamped onto the merged rows and source assignments.                                      |
| `className`         | `string\|null`              | Raw stored name; display resolution belongs to the merge.                                 |
| `sourceAssignments` | instance entries            | The class's selected assignment instances in selection order, without `classId`.          |
| `taskColumns`       | `MergedHeatmapTaskColumn[]` | The class's union, deduplicated by `taskKey` in `ClassFull.assignments` order.            |
| `rows`              | per-student rows            | One row per class student, without row identity; the merge adds it and expands the cells. |

Rules:

- There are no top-level `classId` / `className` fields; class identity is carried per row and
  per source-assignment entry.
- `sourceAssignments` is instance level, one entry per contributing class assignment instance,
  and is not deduplicated by definition. Ordering is selected-class order, then the definition's
  position in the Assignments selection, then `ClassFull.assignments` order. This keeps
  `buildAdaptiveTierGroups`' instance counts and first-appearance group order intact.
- `rowKey` is the row identity; `studentId` remains present for accessible labels and
  embedded-path compatibility.
- `className` is the resolved display name: the stored name when non-null, otherwise
  `(unnamed class)` through the shared `features/shared/class/classDisplay.ts` helper; it deliberately
  does not reuse `heatmapAdapter.ts`'s `DEFAULT_CLASS_NAME_LABEL`.
- `taskColumns` is deduplicated by `taskKey` across classes and ordered by first appearance in
  selected-class order; the surviving column keeps the first occurrence's identity. Each row's
  `cells` array is index-aligned with that list, with the shared not-attempted metric for columns
  the row's class does not contribute.
- Rows are ordered by resolved class display name ascending, then the shared
  `compareStudentNames` ordering.
- `classIds` lists the classes that contributed rows, in selection order.
- `selectedClassCount` is counted separately from `classIds`: it is the number of classes selected
  when the result was built, including excluded and zero-instance classes, so it can exceed
  `classIds.length`.

The per-class stage also reports a settled `exclusions` array that the surface-state derivation and
the partial-class notice consume. An empty array means no class was excluded. Every entry names
exactly one failed class with its `classId`, the `Error`, and a `kind` of `load` (the read rejected
or settled with no document), `analysis` (the analyser threw or returned no result) or `projection`
(the merged-adapter step threw). The array is settled per analysis wave: a pending class is neither
analysed nor excluded.

The merged table consumes this shape structurally. `TaskHeatmapRow` (owner
`features/taskHeatmap/taskHeatmapTableColumns.tsx`) carries optional `rowKey`, `classId` and
`className`, and `TaskHeatmapData` carries optional `selectedClassCount` — the Class-column
visibility signal, read instead of `classIds.length` because it counts excluded and
zero-instance classes too. The Class column, built by the shared
`features/shared/class/classHeatmapColumns.tsx` → `buildClassColumn`, renders first and fixed at the
start when `selectedClassCount` exceeds 1; an absent count (the embedded path) renders no Class
column. Rows key on `record.rowKey ?? record.studentId`, and the table pre-sorts by student name
only when rows carry no `classId`, so merged rows keep the merge's class → student-name →
`studentId` order while the embedded path is unchanged.

### Task preview derived shapes

> Both types below carry one required
> `readonly sourceUrl: string | null` field. It is resolved once in the lookup and
> carried unchanged through assembly and merge. `CellPreviewData` also carries the
> per-criterion `errors` map, and `TaskPreviewData` the selected criterion's
> `error` plus `sourceState`. None of these fields is persisted or added to any
> API request or response, so the standard
> [transport envelope](transport-envelope.md) still does not apply.

These are frontend-only derived types in the task-preview pipeline. They are
in-memory companions to the derived `DataAnalysisResponse`, not analyser output,
and are not validated by a Zod schema.

### `CellPreviewData`

Owner: `src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts` →
`CellPreviewData`.

Derived from an `AssignmentFull` submission item's artifact and assessments:
`buildCellPreviewLookup(assignment, selectOuterKey)` transforms the payload into a
`rowKey → taskKey → CellPreviewData` lookup whose outer key is the required selector's
value — the embedded path passes the submission's `studentId`, the merged path the merged
row identity. A discriminated union keyed on
`artifactType`, so `artifactContent` narrows with the discriminator.

```ts
type CellPreviewData = {
  [K in ArtifactType]: {
    readonly artifactType: K;
    readonly artifactContent: ArtifactContentByType<K>;
    readonly reasoning: Record<HeatmapMetricKey, string | null>;
    readonly errors: Record<HeatmapMetricKey, AssessmentError | null>;
    readonly sourceUrl: string | null;
  };
}[ArtifactType];
```

`AssessmentError` is `Extract<Assessment, { score: 'E' }>['error']`, derived from the
shared `AssessmentSchema` union so the preview cause cannot drift from the read
contract.

| #   | Field             | Type                                              | Notes                                                                                                                                                                        |
| --- | ----------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `artifactType`    | `ArtifactType`                                    | Discriminator derived from `BaseTaskArtifactSchema['type']`, so the two cannot drift.                                                                                        |
| 2   | `artifactContent` | `ArtifactContentByType<K>`                        | `TEXT`/`TABLE`/`IMAGE` → `string \| null`; `SPREADSHEET` → 2D array or `null`; `base` → `unknown`.                                                                           |
| 3   | `reasoning`       | `Record<HeatmapMetricKey, string\|null>`          | Per-metric reasoning strings; `null` when the assessment is absent for that metric.                                                                                          |
| 4   | `errors`          | `Record<HeatmapMetricKey, AssessmentError\|null>` | Per-metric cause. Every canonical criterion has an entry; an explicit `E` contributes its own `{ stage, code }`, and a numeric, `N` or absent assessment contributes `null`. |
| 5   | `sourceUrl`       | `string\|null`                                    | Editor link derived in the lookup, or `null` when the source is unavailable. Never persisted and never added to an API response.                                             |

Each criterion's cause is derived from that criterion's own validated assessment, not
from the artefact type. An assessment-only error therefore keeps its surviving source
content beside the error.

#### Row-keyed preview lookup

- `CellPreviewLookup` keeps its two-level map shape; the outer key is the caller's row identity.
  `buildCellPreviewLookup(assignment, selectOuterKey)` takes a required key selector with no
  default, so the caller owns the row identity: the embedded path passes the submission's
  `studentId`, the merged path the merged row identity `` `${classId}::${studentId}` ``.
- The row-key composition is owned once by
  `heatmapAdapter.merged.multiClass.ts` → `buildMergedRowKey`, which the preview query builder
  (`heatmapsPreviewQueries.ts` → `buildPreviewInput`) consumes; no other preview-pipeline module
  constructs or parses a row key inline.
- `AssignmentPreviewInput` (owner `features/taskHeatmap/assembleMergedPreviewData.ts`) carries
  `classId` and `definitionKey` beside `assignmentId`, so a preview result pairs with the correct
  class row and visible definition.
- `buildPreviewInputsForInstances` (`heatmapsPreviewQueries.ts`) pairs the merged result's
  instance-level `sourceAssignments` with the deferred preview results by
  `(classId, assignmentId)`; an instance with no matching result yet is synthesised as a pending
  input, mirroring a not-yet-returned fetch, so the assembly's missing-input throw stays the
  fail-loud wiring-regression invariant.
- Column preview status aggregates over every instance input of the column's definition (the merged
  column list is deduplicated by `taskKey`, so every sibling instance of a shared definition folds
  in) with precedence `error` > `loading` > ready. An error clears `isLoading` because the
  consumer checks loading first, so a settled failure must not keep rendering the loading state.
  This changes the repeated-definition single-class case: a ready-first, loading-second column now
  reports loading.
- The table resolves a row's preview through its lookup key `record.rowKey ?? record.studentId`:
  `buildTaskMetricSubColumns` passes that key to both the full and class-snapshot lookups, so the
  embedded path is unchanged and a student in two classes resolves their own class's evidence.

### `TaskPreviewData`

Owner: `src/frontend/src/features/taskHeatmap/TaskPreviewCard.tsx` →
`TaskPreviewData`.

Assembled by `assembleTaskPreviewData.ts` from a `CellPreviewData` (or `null`) plus
the analyser's [`TaskDisplayMetric`](#metricresult) and metric key, then consumed by
`TaskPreviewCard`. In merged heatmaps, `assembleMergedPreviewData.ts` merges the row-keyed
per-instance lookups first-wins in merged column order; `sourceUrl`, `reasoning` and
`errors` travel with their cell and are never re-derived during merge.

```ts
interface TaskPreviewData {
  readonly taskId: string;
  readonly artifactType: 'IMAGE' | 'TEXT' | 'TABLE';
  readonly artifactContent: string;
  readonly metricKey: 'completeness' | 'accuracy' | 'spag';
  readonly reasoning: string;
  readonly metric: TaskDisplayMetric;
  readonly error: AssessmentError | null;
  readonly sourceState: TaskPreviewSourceState;
  readonly sourceUrl: string | null;
}
```

`TaskPreviewSourceState` is `'loading' | 'available' | 'unavailable'`.

| #   | Field             | Type                                     | Notes                                                                                                              |
| --- | ----------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | `taskId`          | `string`                                 | The heatmap column's task ID, forwarded unchanged.                                                                 |
| 2   | `artifactType`    | `'IMAGE' \| 'TEXT' \| 'TABLE'`           | Narrowed from `CellPreviewData['artifactType']`: `SPREADSHEET` → `TABLE`, `base` → `TEXT`.                         |
| 3   | `artifactContent` | `string`                                 | Rendered form; `SPREADSHEET` is converted to a Markdown table, `base` becomes `''`.                                |
| 4   | `metricKey`       | `'completeness' \| 'accuracy' \| 'spag'` | Which metric column the preview is for.                                                                            |
| 5   | `reasoning`       | `string`                                 | `cellData.reasoning[metricKey] ?? ''`; empty string when no reasoning exists.                                      |
| 6   | `metric`          | `TaskDisplayMetric`                      | The analyser's task-display metric, except the no-submission branch substitutes the frozen `NOT_ATTEMPTED_METRIC`. |
| 7   | `error`           | `AssessmentError\|null`                  | The selected criterion's cause: `cellData.errors[metricKey]`, or `null` when that criterion is not an error.       |
| 8   | `sourceState`     | `TaskPreviewSourceState`                 | Readiness of the source region, derived from the selected cause (see below).                                       |
| 9   | `sourceUrl`       | `string\|null`                           | Carried unchanged from the source `CellPreviewData`; `null` when `cellData` is `null` or no usable source exists.  |

> **`sourceState` derivation.** Assembly yields only `available` or `unavailable`;
> the query/preview composition supplies `loading`. A cause whose `stage` is not
> `assessment` (acquisition, extraction or validation) means no renderable source
> remains, so assembly resolves `unavailable`; an assessment-stage cause, or no
> cause, resolves `available`. `available` does not claim a document exists: a
> confirmed no-submission is the ready `N` placeholder with
> `artifactContent: ''`, `error: null`, `sourceUrl: null` and `sourceState: 'available'`.
> `loading` is set only by `TaskMetricPreviewContent` while a known class-partial
> `E`'s full fetch is pending, and is never terminal: any `hasError` on the owning
> column resolves that fallback to `unavailable`, whether the read failed or
> returned `null`, so the known reasoning stays visible beside the inline Alert.
>
> **Known `E` with null content.** A known `E` whose full `IMAGE`/`SPREADSHEET`
> content is `null` assembles as `artifactContent: ''` with
> `sourceState: 'unavailable'` rather than invoking the throwing coercion. This is
> not a successful blank extraction. Unexpected non-`E` null content that bypasses
> read validation still throws.

> **`sourceUrl` semantics.** `sourceUrl` is an editor
> link to the displayed submission artifact's source document. It is **distinct
> from image-export `artifact.metadata.sourceUrl`** — the PNG export URL consumed
> by `src/backend/RequestHandlers/ImageManager.js` to hydrate image content — and
> is never copied from that metadata field. Resolution prefers a non-blank
> artifact `documentId`, otherwise the parent submission's non-blank
> `documentId`; a usable `pageId` supplies the fragment anchor. The format comes
> from the root full assignment's `documentType` (`SLIDES` → presentation
> `/edit#slide=id.<pageId>`; `SHEETS` → spreadsheet `/edit#gid=<pageId>`), with a
> bare `/edit` root fallback when no usable page ID exists. An unknown document,
> or a `null`/unsupported format, yields `sourceUrl: null`; so does missing cell
> data. It depends on the nullable artefact `pageId`/`documentId`
> alignment recorded in
> [Component Shape: BaseTaskArtifact](base-task-artifact.md).

### Display contract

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
  stylesheet class (defined in `index.css` as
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

## Validation

**Frontend Zod:**

- `src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts` →
  `AverageContributionSchema`, `MetricResultSchema` (four states),
  `TaskDisplayMetricSchema` (exported, three states), `PerStudentRowSchema`,
  `PerTaskRowSchema`, `PerClassResultSchema`, `PerStudentTaskMetricSchema`,
  `AveragingResultSchema`, `DataAnalysisResponseSchema`,
  `AveragingAnalyserInputSchema`, `AnalysisFilterSchema`, `AnalysisModeSchema`,
  `AppliedCriterionWeightingsSchema`.
- `src/frontend/src/features/classPage/classPageAdapter.zod.ts` →
  `ClassPageNoDataMetricSchema`, `ClassPageDisplayMetricSchema`,
  `RecentAssignmentCardModelSchema`, `StudentAverageRowModelSchema`,
  `ClassPageAdapterResultSchema`.
- `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysis.zod.ts` →
  `PostAnalysisContextSchema`, `PostAnalysisTaskResultSchema`,
  `PostAnalysisTaskOutcomeDataSchema` — cover the local context, strict succeeded/skipped
  task returns and serialisable lifecycle state, including the optional failed-outcome save
  confirmation. Function/Error handles remain separate typed execution values, never
  transport fields.

**Key domain validation rules** (enforced by the analyser or adapters, not visible
from the schemas alone):

- `includedInAverage` must equal `effectiveWeight > 0`.
- A resolved negative or non-finite effective weight is rejected by the shared
  `computeEffectiveWeight` boundary before it can reach analyser contribution
  metadata or a heatmap task-column descriptor.
- A submission task ID absent from the live partial is warned and dropped; it
  never receives a default task weight or contributes to any accumulator.
- `excluded` is valid for aggregate scopes only; task display shapes use the
  exported narrow union, and task-preview data carries that union on its single
  `metric` field except in the no-submission branch, which substitutes the frozen
  `NOT_ATTEMPTED_METRIC`.
- A zero-weight raw `N` remains `notAttempted`, not `excluded`, at task level.
- A zero-weight numeric result remains numeric at task level, with
  `totalWeight: 0` and `includedInAverage: false`.
- Multiple numeric zero-weight observations resolving to one task display value
  use their unweighted arithmetic mean.
- The overall composite resolves its terminal state over criteria with positive
  configured criterion weighting only; a zero-configuration criterion affects
  summed `totalDataPoints` but not state selection or contribution metadata.
- Computed and not-attempted aggregate results retain non-contributing observed
  inputs in `totalDataPoints`, without changing the result value, `totalWeight`,
  `applicableDataPoints`, or state. The computed overall composite is the widest
  case: its `totalDataPoints` sums all three criteria, including error and
  zero-effective-weight criteria, while `totalWeight` and `applicableDataPoints`
  stay contribution-based.
- The Class-page no-data placeholder is the only accepted `notAttempted` shape
  with `totalDataPoints: 0`, and only through `ClassPageDisplayMetricSchema`.

**Explicit `E` analyser input:**

The analyser input accepts `'E'` explicitly instead of inferring failure from absent
assessments or missing numeric contributions:

| Contract                 | Position                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `AssessmentScore`        | `number \| 'N' \| 'E' \| undefined` (`averagingAnalyser.types.ts`). `'E'` is explicit known-error evidence from the Assessment union.           |
| `processItemAssessments` | Reads `assessments[criterion]?.score`; a provided `'E'` is recognised as error evidence, absent criteria stay `undefined`.                      |
| `accumulateCriterion`    | `'E'` is error evidence only: it contributes no numeric sum, `N` evidence, denominator weight, `totalDataPoints` or weight-counter increment.   |
| `MetricAccumulator`      | `nCount` separates `notAttempted` from `error`; counter names are implementation-local, not part of this contract.                              |
| Metric resolution        | A wholly errored task resolves display metrics to `E` from explicit evidence; a lone `E` has zero applicable/total data points and zero weight. |

Aggregate rules:

- Explicit `E` is error evidence only: numeric/`N` evidence, `totalDataPoints` and the weight
  counter are unaffected, matching missing-assessment error accounting.
- `E` contributes neither a numeric zero nor denominator weight to averages. Erroneous evidence
  is excluded from averages while healthy sibling data is retained.
- Errors are represented in the public `MetricResult` and `TaskDisplayMetric` shapes only by the
  `error` state with value `'E'`; reasoning and cause stay in the preview shapes.
- A genuine no-submission contributes no observed item to the analyser and keeps the existing
  no-data `N` display placeholder. Do not insert raw `N` observations that would change existing
  average denominators.
- A version-1 canonical completed fixture never contains an empty assessment map.
  Missing-criterion and empty-map cases remain local corruption probes, not realistic success
  data. See
  [Synthetic Test Data § Generated content: artefacts, contract marker and outcomes](../testing/synthetic-test-data.md#generated-content-artefacts-contract-marker-and-outcomes).
- A version-1 item whose criterion map is incomplete or contains an extra key is an isolated
  all-three validation `CORRUPT_RECORD` `E` on both full and partial reads; see
  [Component Shape: Assessment § Persistence](assessment.md#persistence). This is read-time
  isolation before analysis, not an analyser input rule or a new baseline feature.
- A missing lookup entry must never be reinterpreted as `N` when an explicit `E` is available
  from class-summary data. A failed/unavailable full query cannot hide known `E` reasoning.
- A preview's `sourceState` is derived from the selected criterion's cause, not from
  whether content happens to be present. An assessment-stage cause keeps the response
  renderer; any other cause suppresses it. `loading` is supplied only by the
  query/preview composition and never by a full-read builder.

**Contract notes:**

- The schemas enforce field-level invariants and shape placement only. The
  aggregate-only `excluded` domain conditions ("no input contributed" and "not
  all errors") and cross-field relationships such as
  `totalDataPoints >= applicableDataPoints` are produced and enforced by the
  analyser's accumulation, roll-up, and composite logic, not by a Zod refinement.
- `ClassPageNoDataMetricSchema` deliberately fails `MetricResultSchema`
  (`totalDataPoints: 0`) and is accepted only through
  `ClassPageDisplayMetricSchema`; `ClassPageAdapterResultSchema.classMetrics`
  uses the strict shared union and rejects it.
- `PerTaskRow.taskTitle` is always `null` because `buildPerTaskRows` does
  not project titles into the analyser's `perTask` display rows. The live
  `TaskPartial` does carry `taskTitle`, and the heatmap adapters read it
  separately from the live partial (`buildTaskColumns`); the analyser field is
  reserved for cross-reference resolution.
- `MergedHeatmapTaskColumn.averageContribution` is inherited from the shared
  base projection; merged dedupe-by-`taskKey` guarantees one definition-scoped
  value per collapsed column.

**Known discrepancies:**

1. **Effective-weight validity is enforced after the wire schema.** A negative or non-finite
   resolved effective weight is rejected by the shared `computeEffectiveWeight` helper before
   analyser contribution metadata or a heatmap task-column descriptor is produced. The partial
   wire schemas still accept negative finite weighting values, and multiplication of finite
   factors can overflow, so the helper is the single product-validity boundary and
   `AverageContributionSchema.effectiveWeight` is a second analyser boundary.
   Classification: **Deliberate boundary** — the helper is the product-validity gate for both
   analyser accumulation and heatmap column projection.

2. **Metadata output is stricter than the read and analyser shapes.** The metadata projection
   maps the analyser's four-state union into the distinct ABClass score union explicitly,
   mapping excluded/null to literal `excluded`. The metadata schema enforces finite 0–5
   computed values, while `MetricResultSchema.value` remains `z.number()` without those
   bounds; out-of-range projection fails metadata validation, never clamps or rounds.
   Assignment refresh timestamps are intentionally stricter than the nullable-string read
   shape; see [ABClass — metadata refresh timestamp strictness](abclass.md#known-discrepancies).
   Classification: **Deliberate boundary** — stricter parsing is confined to the metadata task
   boundary so timestamp-only freshness comparisons are trustworthy.

### Legacy assignment display

Valid legacy scores are included in analysis through the heatmap/averaging and `E` rules. The
`Reassessment required` tag is shown from the `'legacy'` marker on task heatmaps.

### Attempt-baseline analysis mode

The top-decile attempt-baseline analysis mode uses a required filter field, a result echo and an
optional baseline block, together with the analyser's baseline-mode behaviour: post-accumulation
baseline selection, baseline-restricted aggregation, the baseline-mode per-student `excluded`
conversion and the `attemptBaseline` echo. The heatmap column projection, the summary reconciliation,
the shared `AveragesBasisControl` in the Class-page table cards and its availability resolver,
the mode threading to Class-page display labels, and the embedded heatmap's baseline marking and
caption follow.

1. **`AnalysisFilterSchema.analysisMode`** — required enum field
   `z.enum(['absolute', 'topDecileBaseline'])` on the strict filter object. The field has no
   default; every caller states `'absolute'` or `'topDecileBaseline'` explicitly.

2. **`AveragingResultSchema.appliedAnalysisMode`** — required echo enum
   (same two values) recording the mode applied to the per-class result. The analyser echoes its
   input mode: `'absolute'`, or `'topDecileBaseline'` together with the baseline block.

3. **`AveragingResultSchema.attemptBaseline`** — optional strict object present
   only when `appliedAnalysisMode` is `'topDecileBaseline'`:

   ```ts
   attemptBaseline: z.strictObject({
     poolStudentIds: z.array(z.string()).min(2),
     baselineTaskKeys: z.array(z.string().min(1)).min(1),
   }).optional(),
   ```

   Domain rules (produced by a post-accumulation baseline-selection derivation; not
   Zod refinements):
   - Candidates = roster students with at least one attempted task within the
     analysis input's in-scope assignments; pool = top
     `min(|candidates|, max(2, ceil(0.1 × rosterSize)))` candidates by count of
     **distinct** attempted task keys (same `buildTaskKey` unit as
     `baselineTaskKeys`); ranking ties break by `studentId` ascending. The mode
     is unavailable when fewer than 2 candidates exist or the roster is below
     3 students.
   - Attempted = the submission item yields at least one numeric criterion
     score; all-`N` items, missing assessment criteria (the historical
     `E` condition), and absent items are not attempts. An explicit `E` result
     also yields no numeric criterion score and is therefore not an attempt.
     Criterion weighting plays no part.
   - Baseline task keys = intersection of the attempt sets across the whole
     pool. An empty intersection throws (descriptive error naming the class)
     before any result is produced, so the schema `min(1)` is protected. The
     failure has a single site: the derivation fails fast for any empty pool
     intersection, naming the class, and the averaging analyser propagates that
     failure.
   - The derivation is a **post-accumulation** projection over the emitted
     `PerStudentTaskMetric[]` (a metric is an attempt when any criterion's display
     state is `computed`); it is not a separate raw-data pre-pass.
   - Applies to all four metric aggregates (per-student, per-class) built from
     per-(student, task) accumulators restricted to the baseline task set.
   - Students whose observed tasks fall entirely outside the baseline resolve
     each aggregate metric to the existing aggregate-only `excluded` state
     using **observed** evidence semantics — roll up the unfiltered
     per-(student, task) accumulators per criterion with the existing
     `rollupMetric` path (which resolves `totalDataPoints` itself: from
     `allTotalDataPoints` on the `error`/`notAttempted`/`excluded` terminal
     states, and `Math.max(finalTotalDataPoints, observedDataPoints)` on the
     `computed` path) and convert **only `computed` and `notAttempted`**
     results to `excluded`, **preserving the resolved `totalDataPoints`**
     (never the weight-gated counter, which would violate
     `totalDataPoints >= 1` for zero-weight-only work, and never a hand-rolled
     display-count sum). An already-`excluded` zero-weight rollup is left
     untouched (its cause survives; the baseline-mode accessible label names
     both causes). The row's `overall` composite is never converted directly:
     it is derived from the converted criteria through the existing
     `computeOverallComposite`, so its resolved `totalDataPoints` is the sum
     of the converted criteria's resolved counts (>= 1 whenever any criterion
     converted); all-`error` rows stay `error` and any mixture with a
     converted criterion converges on `excluded`. A criterion with no
     observed evidence keeps `error`; a student with no per-(student, task)
     accumulators at all follows the absolute-mode path (`error` metrics)
     and is never converted.

4. **Task rows and per-student metrics.** Attempt-baseline membership lives only in the result's
   `attemptBaseline.baselineTaskKeys`, which consumers read to mark heatmap columns; per-task
   values stay absolute in both modes. Columns are the only marked heatmap unit (see
   "Heatmap column baseline marking" below). Baseline filtering restricts only the aggregation
   step, so `perStudentTaskMetrics` carries every observed (student, task) pair in both modes —
   availability and heatmap substitution paths therefore see identical evidence regardless of mode.

   **Baseline narrowing rule.** `attemptBaseline` is optional on the result
   because absolute mode omits it; the analyser always emits it in baseline
   mode. Consumers narrow by mode and treat a baseline-mode result without
   `attemptBaseline` as an invariant violation — fail fast with a throw; an
   `attemptBaseline?.baselineTaskKeys ?? []` fallback is forbidden (it would
   silently mark every column excluded).

5. **Assignment summary contract unchanged.** `AssignmentSummarySchema` and the
   summary analyser remain mode-independent: task summaries are absolute
   per-task evidence in both modes. The summary analyser's internal averaging
   delegation states `analysisMode: 'absolute'` explicitly (task-level
   evidence must never invoke baseline selection), while the public summary
   input continues to validate the caller's supplied `analysisMode`.

6. **Downstream aggregate consumers.** Per-assignment aggregates on the Class
   page (Assignments table rows) are recomputed in baseline mode from
   baseline-restricted per-task evidence: the adapter reads
   `analyserResult.appliedAnalysisMode` and rolls up the filtered rows; when
   the filtered set is empty it rolls up the unfiltered rows per criterion and
   applies the same baseline `excluded` conversion as the per-student rule above
   (only `computed` and `notAttempted` convert, preserving observed
   `totalDataPoints`, with `ExcludedMetricSchema` literals). Criteria with no
   observed evidence stay `error`, and the converted per-criterion results flow
   through `computeOverallComposite`.

   The rule lives in the co-located module
   `src/frontend/src/features/classPage/classPageAdapter.baselineCardRollup.ts`
   (`rollupCardCriteria`; `deriveBaselineTaskKeySet` —
   `src/frontend/src/services/dataAnalysis/analysers/attemptBaselineSelection.ts`;
   `convertToBaselineExcluded` —
   `src/frontend/src/services/dataAnalysis/analysers/averagingAnalyser.rows.ts`),
   whose sole consumer is
   `classPageAdapter.ts`. The adapter derives the baseline set once per run
   from the result's own mode echo and passes it to every card rollup;
   `deriveBaselineTaskKeySet` fails fast — its throws (prefixed
   `adaptClassPageToViewModel:`) name the class for a missing or unrecognised
   `appliedAnalysisMode` echo and for a baseline-mode result without its
   required `attemptBaseline` block, under the baseline narrowing rule.
   `baselineAvailability` is a Class-page hook value derived during render
   (`useClassPageData.helpers.ts`), outside the analysis response shape.

7. **Mode-aware excluded label:** the `excluded` aggregate
   state has two causes (zero weighting vs baseline exclusion); the
   accessible label is mode-aware at the `metricDisplay` layer
   (`metricTone`/`MetricPill`/`studentAveragesTableColumns`) without widening
   any shape — in baseline mode the label names **both** possible causes in one
   truthful wording, so no cause field exists. The Heatmaps-page pipeline
   (`heatmapsPipeline.ts`) never enters baseline mode (its input states
   `analysisMode: 'absolute'`), so its `includedInAttemptBaseline` flags are
   always `true` there. The Class page's embedded single-assignment heatmap
   inherits the Class page's analysis result and may therefore render `false`
   markers in baseline mode while keeping absolute cell values.

   `metricTone.ts` exports the
   two-cause baseline wording (`BASELINE_EXCLUDED_METRIC_ACCESSIBLE_LABEL` —
   "Excluded from average: displayed work had zero weighting, or fell outside
   the baseline task set.") beside the weighting-only constant, with
   the resolver `resolveExcludedMetricAccessibleLabel(analysisMode?)`;
   `MetricPill` accepts the optional `analysisMode` prop for the excluded
   accessible name only.
   Class-page
   consumers pass the mode explicitly — `ClassPage` → `ClassPageContent`
   (optional prop) → `renderReadyContent` (options object) → `ClassPageReady` →
   `RecentAssignmentsSection` → `MetricPill`, and
   `ClassPageReady` → `StudentAveragesTableCard` →
   `buildStudentAveragesTableColumns(filters, analysisMode)` → the resolver for
   the students-table `aria-label` — so excluded pills and table cells announce
   both causes under baseline mode; the embedded heatmap view receives the mode
   props only to host `AveragesBasisControl` in its card head, not for
   excluded-label wording.

8. **Heatmap column baseline marking:** `HeatmapTaskColumn` carries `includedInAttemptBaseline: boolean`, set in
   `heatmapAdapter.ts` from a required second `buildTaskColumns` parameter
   typed `ReadonlySet<string> | null` (`null` = absolute mode: every column
   included). **The supplier is `adaptMetricsToHeatmap`** — the only caller
   that receives a mode-bearing `analyserResult`: baseline mode →
   `new Set(analyserResult.attemptBaseline.baselineTaskKeys)` under the
   Baseline narrowing rule's fail-fast; absolute mode → `null`. The merged chain
   (`adaptMetricsToMergedHeatmap` → `buildMergedTaskColumnsInClassOrder` →
   `buildMergedTaskColumns` → `buildTaskColumns`) passes `null` explicitly at
   each hop. `MergedHeatmapTaskColumn` inherits the field via its existing spread
   of the base projection. `HeatmapCell` marking is
   **column-level only**, and cell values stay absolute in both modes.
   Both column descriptors require the field and
   the adapter derives the set from its own analyser result; the fail-fast
   throws name `appliedAnalysisMode` (missing or unrecognised echo) and
   `attemptBaseline` (baseline-mode result without the block), as the Baseline
   narrowing rule requires.

9. **Preview error fields.** The derived preview shapes distinguish an
   assessment-only error whose source is available, an unavailable/corrupt source, and a
   `null` `artifactContent` caused by deliberate partial redaction. These fields are
   in-memory only; `CellPreviewData` and `TaskPreviewData` are TypeScript-only, non-Zod
   preview shapes. See
   [Task preview derived shapes](#task-preview-derived-shapes) for the field tables.

   - `CellPreviewData.errors` — required
     `Record<HeatmapMetricKey, AssessmentError | null>`; every canonical criterion has an
     entry and non-`E` entries are `null`.
   - `TaskPreviewData.error` — required `AssessmentError | null` carrying the selected
     criterion's cause.
   - `TaskPreviewData.sourceState` — required `'loading' | 'available' | 'unavailable'`:
     `available` = normal source region ready (usable content, or a confirmed no-submission
     with no known `E` showing the legitimate `N` placeholder); `unavailable` = an error
     source only (unavailable/corrupt/known-invalid source, a terminally failed or
     `null`/not-found fallback fetch, or a known `E` with null `IMAGE`/`SPREADSHEET` content —
     suppress the response renderer and show an inline error explanation); `loading` = pending
     only, while a known partial `E` fallback's full fetch is in flight, never terminal.

   Derivation: `buildCellPreviewLookup` derives each criterion's cause from
   that criterion's own validated assessment. `assembleTaskPreviewData` yields only
   `available`/`unavailable`; `TaskMetricPreviewContent` supplies `loading` only while the
   fallback full fetch is pending, and resolves it to `unavailable` on a terminal failure or
   `null` result. A known `E` with null `IMAGE`/`SPREADSHEET` full content assembles as
   `artifactContent: ''` with `sourceState: 'unavailable'`; non-`E` unexpected null content
   still throws. Precedence in an opened preview:
   1. explicit full-record validation error;
   2. the class-partial `E` for that criterion;
   3. the selected full item's `E`;
   4. the existing analyser metric. A full-read-only
      corruption overrides the affected preview's score/reasoning with `E` even when the
      class-derived heatmap cell still shows a historic numeric value, stating
      `Source preview unavailable. Displayed scores are unchanged; reassess the assignment to refresh them.`
      This override stays preview-local: class-query data, analysed scores/averages and the public
      `MetricResult` output are unaffected, and no repair is persisted.

### Class summary contract

The in-memory class-summary contract below is defined by `ClassSummarySchema` in
`classSummary.zod.ts` and `ClassSummaryAnalyser` in `classSummaryAnalyser.ts`. The rules cover the
typed error, analyser, baseline-key reuse, strict schema and writer consumption. See also
[abclass.md § Baseline averages and student standings](abclass.md#baseline-averages-and-student-standings).

- **Typed `AttemptBaselineUnavailableError`**: `deriveAttemptBaseline` throws `AttemptBaselineUnavailableError` extending `Error` for exactly the three documented failure conditions (roster below three students, fewer than two attempt candidates, empty pool intersection), keeping the existing messages; plain invariant errors remain plain `Error`. `ClassSummaryAnalyser` catches only this type around the full-class baseline analysis and emits `available: false` with null baseline averages and standings; every other error propagates without message matching.
- **`ClassSummaryAnalyser` single-owner guarantee**: a dedicated analyser registered in `DataAnalysisService` in its own `classSummaryAnalyser` field owns all new calculation. It composes `AveragingAnalyser` and reuses its exported `rollupMetric`, `computeOverallComposite` and `convertToBaselineExcluded` helpers; all new calculation stays in the service. `analyse(input)` and `analyseAssignmentSummary()` keep their existing contracts.
- **Whole-class baseline keys for isolated scores**: baseline selection is derived once from the full-class baseline analysis. Isolated per-assignment analyses filter task metrics against those whole-class baseline keys through `rollupMetric` and `computeOverallComposite`, and students with no baseline metrics follow the `convertToBaselineExcluded` path.
- **`ClassSummarySchema` strict validation**: a strict in-memory schema owned by `classSummary.zod.ts` validates the analyser-native `MetricResult` values, `target`, `recentAssignments`, aligned score arrays and the `available` flag, with a refinement asserting that a `studentId` appears in at most one of `top` and `bottom` per basis. It is not a wire or persistence shape.
- **Writer consumption**: the writer calls `analyseClassSummary(input, { target, recentAssignments })` once from the fresh class read and `mergeClassMetadata(previous: ABClassMetadata, summary: ClassSummary, summaryUpdatedAt: string)` maps all five fields from the summary through `projectAverageScores()` (see [Metadata refresh execution contracts](#metadata-refresh-execution-contracts)). Target replacement, newest-first ordering and the freshness gate are unchanged; the emitted `recentAssignments` and every standing's `recentAssignmentScores` share one common newest-first count, `min(stored history length, summary.recentAssignments.length, MAX_LIST_ENTRIES)`: stored history longer than the summary's scores is narrowed (no fabricated score data), and a summary with more scores has its score arrays trimmed down, without seeding history from the summary's assignments.

`ClassSummary` carries `updatedAt: string | null` on its `target` and `recentAssignments`
identities: the analyser copies these verbatim from `AssignmentPartial.updatedAt`, which is
nullable on the read shape. `ClassSummarySchema` encodes each identity's `updatedAt` as
`string | null` rather than a plain `string`, and does not validate canonical timestamps; that
validation stays with `CanonicalMetadataTimestampSchema` in the ABClass metadata schema and is
applied when the summary is projected into persisted metadata.

## File Index

Persistence model: none (frontend-only contract).

Frontend schema: `src/frontend/src/services/dataAnalysis/dataAnalysis.zod.ts`
Frontend service: `src/frontend/src/services/dataAnalysis/dataAnalysisService.ts`
Effective-weight helper: `src/frontend/src/services/assignmentDefinition/assignmentDefinitionUtilities.ts`
Task-key helper: `src/frontend/src/services/dataAnalysis/taskKey.ts`
Analyser: `src/frontend/src/services/dataAnalysis/analysers/`
├── `attemptBaselineSelection.ts`
├── `averagingAnalyser.ts`
├── `averagingAnalyser.accumulation.ts`
├── `averagingAnalyser.accumulatorRegistry.ts`
├── `averagingAnalyser.composite.ts`
├── `averagingAnalyser.criterionAccumulation.ts`
├── `averagingAnalyser.filters.ts`
├── `averagingAnalyser.metricResolution.ts`
├── `averagingAnalyser.rows.ts`
├── `averagingAnalyser.taskProjection.ts`
├── `averagingAnalyser.types.ts`
├── `resolveAssignmentDefinition.ts`
└── `rollupMetric.ts`

Class summary analyser: `src/frontend/src/services/dataAnalysis/classSummaryAnalyser.ts` (single-owner `ClassSummaryAnalyser`), `src/frontend/src/services/dataAnalysis/classSummary.zod.ts` (strict in-memory `ClassSummarySchema`)

Heatmap adapters: `src/frontend/src/services/dataAnalysis/heatmapAdapter.ts`, `src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.ts` (per-class `ClassHeatmapProjection`), `src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.multiClass.ts` (`mergeClassHeatmaps`, `buildMergedRowKey`)
Heatmap table contract: `src/frontend/src/features/taskHeatmap/taskHeatmapTableColumns.tsx` → `TaskHeatmapRow`, `TaskHeatmapData`; Class column builder `src/frontend/src/features/shared/class/classHeatmapColumns.tsx` → `buildClassColumn`
Class display-name helper: `src/frontend/src/features/shared/class/classDisplay.ts` → `UNNAMED_CLASS_LABEL`, `resolveClassDisplayName`
Metric display: `src/frontend/src/services/dataAnalysis/metricDisplay/`
Class-page adapter schema: `src/frontend/src/features/classPage/classPageAdapter.zod.ts`
Class-page adapter: `src/frontend/src/features/classPage/classPageAdapter.ts` → `adaptClassPageToViewModel()` (full-history `recentAssignments`); `classPageModel.ts` → `compareAssignmentUpdatedAtDesc` (shared recency comparator, also used by the three-assignment prefetch)
Class-page presentation limit: `src/frontend/src/features/classPage/RecentAssignmentsSection.tsx` → `INITIAL_VISIBLE_ASSIGNMENTS` (display-only three-row preview slice applied after filtering and sorting the full history)
Class-page adapter card-rollup rule: `src/frontend/src/features/classPage/classPageAdapter.baselineCardRollup.ts` → `rollupCardCriteria` (baseline-mode card aggregates); `deriveBaselineTaskKeySet` (`src/frontend/src/services/dataAnalysis/analysers/attemptBaselineSelection.ts`)

Metadata refresh execution companions:
├── `src/frontend/src/services/dataAnalysis/postAnalysis/metadataProjection.ts` → pure decision, shared newest-first comparator, metric mapping, non-nullable rolling merge; `MetadataRefreshSkipped`, `MetadataRefreshDecision`
├── `src/frontend/src/services/dataAnalysis/postAnalysis/refreshABClassMetadata.ts` → task entrypoint consuming the shared `PostAnalysisContext`; no task-local context type
└── `src/frontend/src/services/abClass/abClassMetadataService.ts` → reserved-slot writer; `MetadataRefreshInput`, `RefreshOutcome`, shared lane constant reservation

Shared lifecycle companions:
├── `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysis.zod.ts` → `PostAnalysisContextSchema`, `PostAnalysisTaskResultSchema`, `PostAnalysisTaskOutcomeDataSchema`, inferred data types
├── `src/frontend/src/services/dataAnalysis/postAnalysis/runPostAnalysisTasks.ts` → ordered runner, ID validation, local descriptor/result/outcome types
├── `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisTasks.ts` → canonical metadata task ID, clock-injected metadata-only descriptor factory, shared source-version signature and attempt key
├── `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisDiagnostics.ts` → `logPostAnalysisFailure`; bounded task/refresh failure identifiers, shared comparator, available correlation and optional `confirmedPersistence: true`
├── `src/frontend/src/hooks/usePostAnalysisTasks.ts` → post-commit mount-owned attempt/state lifecycle with required committed-class ownership, including post-save settlement; owns the session shared with the multi-context hook
├── `src/frontend/src/hooks/usePostAnalysisTasksForClasses.ts` → multi-context entry point: one attach effect over per-class contexts, returning `outcomesByClassId`
├── `src/frontend/src/hooks/usePagePostAnalysisTasks.ts` → ready-only page eligibility/context wrappers: the single-class form for the class page and the multi-class form for Heatmaps; memoised contexts and once-per-mount descriptor lists
├── `src/frontend/src/hooks/postAnalysisInvalidation.ts` → both required query invalidations; refresh failures log bounded `confirmedPersistence: true` and return a confirmed-persistence failed outcome
└── `src/frontend/src/hooks/postAnalysisFeedback.ts` → mount/committed-class-set/task/source-owned persistent warnings with required App host, dismissal memory and cleanup

Frontend test-only acceptance:
├── `src/frontend/e2e-tests/helpers/post-analysis-metadata-scenarios.ts` → canonical small class-2 historical-boundary and later-version browser queues
├── `src/frontend/e2e-tests/post-analysis-metadata.persistence.spec.ts` → changed-write and fresh-read persistence
└── `src/frontend/e2e-tests/post-analysis-metadata.feedback.spec.ts` → save/refresh feedback and viewport/theme containment

Task preview derived shapes:
├── `src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts` → `CellPreviewData`, `AssessmentError` (owners)
├── `src/frontend/src/features/taskHeatmap/assembleTaskPreviewData.ts` → `TaskPreviewData` assembly and `sourceState` derivation
├── `src/frontend/src/features/taskHeatmap/heatmapsPreviewQueries.ts` → `AssignmentPreviewInstance`, `AssignmentPreviewResult`, `AssignmentPreviewCombined`, instance pairing
├── `src/frontend/src/features/taskHeatmap/assembleMergedPreviewData.ts` → merged lookup/status
├── `src/frontend/src/features/taskHeatmap/TaskMetricPreviewContent.tsx` → pending/failed/ready popover body; supplies `loading`
└── `src/frontend/src/features/taskHeatmap/TaskPreviewCard.tsx` → `TaskPreviewData` and `TaskPreviewSourceState` (owners)

# Multi-Class Task Heatmap Specification

## Status

- Draft v1.14 (layout round 12 alignment: dependent reason node renamed and always rendered; page-wrapper return pinned).
- Covers the standalone Heatmaps page only. The embedded class-page task heatmap keeps its current single-class, single-assignment behaviour.
- Companion artefact: `MULTI_CLASS_HEATMAP_LAYOUT.md` (required, produced before `ACTION_PLAN.md`).

## Purpose

This document defines the intended behaviour for selecting and analysing more than one class on the standalone Heatmaps page.

The feature will be used to:

- let a teacher select several classes in one Heatmaps session;
- show every selected class's students and task scores in one merged heatmap;
- reuse the existing topic and assignment checkbox/select-all interaction for the class control;
- keep analysis, previews, summaries and metadata refresh coherent across the selected classes.

This feature is **not** intended to:

- change the analysis maths, criterion weightings, metric states or attempt-baseline rules;
- add a backend endpoint, persistence shape or transport envelope change;
- change the embedded class-page task heatmap or the single-assignment heatmap presentation;
- add row-level selection, editing or bulk actions to the heatmap table;
- support cross-class aggregation of a student's scores into one combined row.

## Agreed product decisions

1. **Service boundary.** `DataAnalysisService.analyse()` already accepts an arbitrary `classes` array and `classIds` filter. Its public contract, input schema and output schema stay unchanged. The multi-class capability is delivered by the Heatmaps pipeline, hook and merged adapter, not by a new service method.
2. **Class selection.** The Class control becomes a searchable checkbox multi-select with the same select-all and select-none header used by Topics and Assignments. The control is always enabled once class partials are available.
3. **Row ownership.** One row represents one `(classId, studentId)` pair. A visible Class column appears when two or more classes are **selected**. A student who belongs to two selected classes appears twice, once under each class.
4. **Row order.** The default order is class display name ascending, then student full name ascending, then `studentId` ascending. The merged adapter emits rows in that final order; the table does not re-sort merged rows by student name. Class and student-name column sorters remain available, including a new Class column sorter.
5. **Assignment selection by definition.** The Assignments control selects assignment **definitions**, not class-specific assignment instances. One option is shown per resolvable definition, labelled with the definition's `primaryTitle`. Selecting a definition expands to every matching assignment instance in every selected class that has one.
6. **Cascade on class availability.** De-selecting a class prunes topic and definition selections that are no longer present in any _currently loaded_ remaining selected class. The same prune runs when a selected class's document fails to load and its definitions leave the loaded set; classes that load but then fail analysis or projection stay loaded and do not trigger a prune. The prune is non-restoring: a topic or definition removed by the prune stays removed even if another still-loading class later contains it. Adding a class only widens the available options and never restores a pruned selection. Clearing all classes resets topics and definitions.
7. **Class failure.** If at least one selected class loads and analyses successfully, the surface renders those classes and raises a sticky notification naming the classes that could not be included. If every selected class fails, the surface is blocking. A partial result never silently omits a class.
8. **Summary cards.** The completeness/accuracy summary region is hidden entirely when more than one class is selected. Both this region and the Class column key on the **selected** class count, so a multi-class session never masquerades as a single-class one when only one class contributes rows. With exactly one class selected, existing behaviour applies: one selected assignment _instance_ shows its cards; multiple selected instances show the explanatory notice, with a distinct message when the single selected definition maps to more than one instance in that class.
9. **Metadata refresh.** Every successfully analysed selected class is refreshed through the existing metadata writer. Each refresh reserves the existing `classesBulkMutation` queued lane, so writes are serialised and cannot race on the ABClass partial.
10. **Scope surface.** Only the standalone Heatmaps page is changed. No class selector is added to the class page, and the embedded assignment heatmap remains single-class and single-assignment.

## Existing system constraints

### Backend or API constraints already in place

- There is no data-analysis API endpoint. `DataAnalysisService` and its analysers are synchronous, in-memory frontend code.
- Class documents are read one at a time through `getABClass({ classId })`. There is no bulk class-read endpoint, and none is added.
- ABClass metadata writes already serialise through `runApiQueuedTask(CLASSES_BULK_MUTATION_JOB_NAME, …)` in `abClassMetadataService.ts`.
- The shared post-analysis lifecycle owns metadata feedback, invalidation and attempt deduplication; feature code must not build a parallel refresh path.

### Current data-shape constraints

- `AveragingAnalyserInputSchema` already permits `classes: ClassFull[]` and a non-empty `classIds` array.
- `DataAnalysisResponseSchema` is an array of per-class `AveragingResult` objects. It does not merge classes into one analysis result.
- `PerStudentTaskMetric` carries `classId`, but `taskKey` is definition-scoped (`definitionKey::taskId`) and deliberately omits `assignmentId`.
- `MergedHeatmapResult` currently represents one class and its selected assignment instances. Its rows do not carry a class identity, and its task columns carry one assignment identity.
- `CellPreviewLookup` is keyed by `studentId` then `taskKey`. A multi-class table needs a class-aware lookup key to prevent preview collisions when the same student ID appears in more than one selected class.
- `useHeatmapSelectionSummary` currently decides "one assignment" from `sourceAssignments.length` and reads `sourceAssignments[0].assignmentId`. A definition may map to more than one instance in one class (in the synthetic `medium` profile, `definition-0-slides` repeats in class-0 and class-2, and `definition-2-slides` repeats in class-1 and class-3), so that decision must move to instance level.

### Frontend or consumer architecture constraints

- `features/taskHeatmap/**` must not import `features/classPage/**`.
- `useHeatmapsPageData.ts` is 484 lines before this work. It must stay below the 550-line hard decomposition trigger (500 is the ESLint warn), so orchestration must be split before or during the change.
- `taskHeatmapTableColumns.tsx` is 464 lines before this work. New Class column construction must live outside that module to keep it under the gate.
- `heatmapAdapter.ts` is 446 lines. Multi-class projection belongs in `heatmapAdapter.merged.ts` or a new sibling module, not in the single-assignment adapter.
- The selection bar is fully controlled by `useHeatmapsPageData`; `HeatmapSelectionBar` owns no selection state.
- `usePagePostAnalysisTasks` currently accepts one class, one result and one committed class ID. Both averaging surfaces call it directly (`useHeatmapsPageData`, `useClassPageData`).
- `TaskHeatmapTable` unconditionally pre-sorts its `dataSource` with `rows.toSorted(compareStudentNames)`.

## Domain and contract recommendations

### Selection contract

```ts
type SelectionState = Readonly<{
  classIds: readonly string[];
  topicKeys: readonly string[];
  definitionKeys: readonly string[];
}>;

/** definitionKey → resolved primaryTopicKey, for every definition present in a loaded selected class. */
type AvailableDefinitions = ReadonlyMap<string, string>;
```

Naming rules:

- Prefer `classIds` over `classId` for the multi-select state.
- Prefer `definitionKeys` over `assignmentIds` for the Assignments control, because the control selects definitions.
- Keep the visible control label pluralised as `Classes`, `Topics` and `Assignments` (see "Copy changes" — the class label changes from the current singular `Class`).

### Selection reducer contract

The reducer stays pure. All cross-reference data arrives as action parameters, never by reaching into class documents.

```ts
type SelectionCascadeAction =
  | {
      readonly type: 'changeClassIds';
      readonly classIds: readonly string[];
      /** Definitions present in at least one currently loaded remaining selected class. */
      readonly availableDefinitions: AvailableDefinitions;
    }
  | {
      readonly type: 'changeTopics';
      readonly topicKeys: readonly string[];
      readonly availableDefinitions: AvailableDefinitions;
    }
  | {
      readonly type: 'pruneToAvailable';
      readonly availableDefinitions: AvailableDefinitions;
    }
  | { readonly type: 'changeDefinitions'; readonly definitionKeys: readonly string[] };
```

Rules:

- `changeClassIds` with an empty `classIds` returns the frozen initial state: no classes, no topics, no definitions.
- `changeClassIds` with a non-empty `classIds` keeps `classIds` and prunes `topicKeys` and `definitionKeys` against `availableDefinitions`: `topicKeys` keeps only values that appear as a topic in that map; `definitionKeys` keeps only keys present in that map.
- `pruneToAvailable` runs the same prune without changing `classIds`. The hook dispatches it only when the **loaded set itself shrinks**: a selected class query rejects or resolves `null` **with no cached data** (a `load`-kind failure on first load or a re-load). A class that loads but then fails `analysis` or `projection` stays in the loaded set, so its definitions remain available and the teacher's selections are not pruned. A refetch rejection on a class that already has data is **not** an availability shrink: the cache still holds the document, so `pruneToAvailable` does not fire even though that wave excludes the class as a `load` failure (see "Refetch rejection").
- `availableDefinitions` is computed by the hook at dispatch time from the currently loaded selected classes _after_ the de-selection. Unloaded remaining classes contribute nothing, which is the accepted consequence of decision 6.
- The prune never restores: a later class load does not re-add a pruned topic or definition, and only the teacher can re-select it.
- `changeTopics` prunes definitions whose `primaryTopicKey` is not in the active topic set. A zero-topic set means "no constraint" and prunes nothing. Widening the topic set never restores a pruned definition.
- `changeDefinitions` replaces the definition selection only.
- Adding a class dispatches `changeClassIds` with the widened `classIds` and the widened `availableDefinitions`; because pruning only removes entries absent from the map, existing valid selections survive.

### Expanded assignment instances

For each selected `definitionKey`, the hook derives the matching assignment instances from each successfully loaded selected class:

```ts
type SelectedDefinitionInstances = Readonly<{
  definitionKey: string;
  assignmentName: string;
  instances: ReadonlyArray<{
    classId: string;
    assignmentId: string;
  }>;
}>;
```

- A selected definition may have no instance in a successfully loaded class. That is valid and produces no column data for that class's rows.
- A definition with no instance in any loaded selected class is not selectable, because options are derived from loaded class assignments.
- A definition may map to more than one instance inside one class. All matching instances are analysed; the visible Assignments option still appears once.
- The analysis input for each class contains only that class's instances whose `definitionKey` is selected.

### Merged result contract

`MergedHeatmapResult` replaces its current shape as follows. The top-level `classId` / `className` fields are removed; no production consumer reads them.

```ts
type MergedHeatmapResult = Readonly<{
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
}>;
```

Rules:

- `sourceAssignments` stays **instance-level**: one entry per contributing class assignment instance, exactly as today, now also carrying `classId`. It is not deduplicated by definition. Ordering is selected-class order, then the selected definition's position in `definitionKeys` (the Assignments control's click order), then `ClassFull.assignments` order within that class. This preserves the existing adaptive-tier derivation: `TaskHeatmapTable` gates grouping on `sourceAssignments.length > 1`, and `buildAdaptiveTierGroups` counts instances per `definitionKey` to decide the `(shared definition)` suffix and preserves first-appearance group order. Definition click order therefore reproduces today's tier-header order, and a definition-deduplicated list is explicitly rejected because it would make `count` permanently 1 and silently remove the shared-definition header.
- `sourceAssignments` is the single instance list: preview queries and the single-instance summary decision read it directly. There is no separate `previewAssignments` field.
- `rowKey` is the merged row identity. `studentId` remains present for accessible labels and embedded-path compatibility.
- The table's `rowKey` prop becomes record-driven: `record.rowKey ?? record.studentId`. The embedded path's rows carry no `rowKey`, so it keeps today's behaviour.
- `TaskHeatmapRow` gains optional `rowKey` and `classId`, and `TaskHeatmapData` gains optional `selectedClassCount`. The merged result supplies them; the embedded path supplies neither, so its typing and rendering are unchanged. `selectedClassCount > 1` is the Class-column visibility signal; the conditional student-name pre-sort keys on whether rows carry `classId`.
- `className` uses the class's `className` when non-null, otherwise `(unnamed class)`. The `(unnamed class)` label is exported once from `src/frontend/src/features/shared/class/classDisplay.ts` as `UNNAMED_CLASS_LABEL` with a `resolveClassDisplayName` helper, consumed by the selection bar, the merged rows and the Class sorter. It deliberately does not reuse `heatmapAdapter.ts`'s `DEFAULT_CLASS_NAME_LABEL` (`Class Overview`), which is a class-page title fallback with a different meaning.
- `taskColumns` is the union of the per-class columns, deduplicated by `taskKey` (which already encodes `definitionKey` and `taskId`), ordered by first appearance in selected-class order. Each row's `cells` array is expanded to the merged column list during the merge step, filling the shared not-attempted metric for columns the row's class does not contribute.
- `classIds` is the ordered list of classes that contributed rows, in selection order.
- `selectedClassCount` is the number of classes selected when the result was built, including excluded and zero-instance classes. The Class column is rendered when it exceeds 1.
- The embedded `HeatmapResult` produced by `heatmapAdapter.ts` is unchanged.

With one class, `sourceAssignments` is identical to today's instance list, so tier grouping behaves exactly as it does now, including the repeated-instance `(shared definition)` case inside one class. With several classes, a definition shared across classes produces one entry per class instance and therefore groups under one `(shared definition)` parent while its task columns remain deduplicated by `taskKey`.

### Single-class structural drift

With exactly one class selected the row set is still built through the multi-class shape, so rows carry `rowKey`, `classId` and `className`. The rendered table must be identical to today's single-class table: the Class column is omitted, `compareStudentNames` ordering is reproduced, tier grouping and tier-header order are unchanged, and preview lookups resolve through `rowKey ?? studentId`. Two documented exceptions are allowed: the row objects gain identity fields and lose top-level `classId` / `className`, and a repeated-definition column's preview status now aggregates across instances (error > loading > ready) instead of taking the first instance's status. Tests must compare rendered output, not the pre-change object literal.

### Preview contract

- `CellPreviewLookup` stays a two-level map, but its outer key becomes an opaque row key. The lookup builder gains a key selector; callers pass `studentId` for the embedded path and `rowKey` for the merged path.
- Row records passed to `buildTaskMetricSubColumns` gain an optional `rowKey`. Lookup resolution reads `record.rowKey ?? record.studentId`, so the embedded path is untouched and the merged path is collision-free.
- `AssignmentPreviewInput` gains `classId` and `definitionKey` so preview results can be paired to the correct class row and visible definition.
- The merged preview assembly owns the translation from `rowKey` back to `(classId, studentId)`; the table and column builders never parse a `rowKey`.
- `previewStatusByTaskKey` remains column-scoped, with an explicit precedence over all contributing instances: `error` if any instance failed, else `loading` if any instance is still loading, else ready. Cell preview data uses the specific row's class instance.
- This aggregate precedence is a deliberate status-semantics change for a definition with several instances in one class: today the first instance's status wins, so a ready-first, loading-second column now shows loading. The drift section records it.
- A class or assignment instance that failed to load contributes no preview data; the class is excluded from the partial result and named in the notification.

### Analysis and failure contract

The pipeline splits into a per-class stage and a global stage:

| Stage     | Runs per                   | Steps                                                                                                                                                                                |
| --------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Per-class | each loaded selected class | shape to selected definition instances → `DataAnalysisService.analyse()` with a one-class `classes` array and one-class `classIds` filter → merged adapter projection for that class |
| Global    | once per settled selection | merge per-class projections into the multi-class `MergedHeatmapResult` → preview query and assembly                                                                                  |

Failure taxonomy:

| Kind         | Trigger                                                                                                                                                                                | Outcome                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `load`       | `getABClass` read rejected or resolved `null`                                                                                                                                          | class excluded, notification entry |
| `analysis`   | `analyse()` threw (including input-validation `ZodError`) or the per-class pipeline found no analyser result                                                                           | class excluded, notification entry |
| `projection` | per-class adapter/shaping threw, including `TaskTitlesUnavailableError` from `resolveAssignmentPartial`                                                                                | class excluded, notification entry |
| blocking     | two or more selected classes and every one failed (`load`, `analysis` or `projection`); warm-up definition dataset failed or untrustworthy; global merge threw; preview assembly threw | whole surface blocking, no table   |

- Exclusion is never silent.
- **Single selected class.** The per-class exclusion and notification outcome applies only when two or more classes are selected. With exactly one class selected, a failure keeps today's blocking mapping: a rejected read → `classQueryError`, `analyse()` failure → `analyserError`, projection failure → `adapterError`, and a `null` resolution → `classNotFound`. No notification is raised for one class.
- **Refetch rejection.** On a manual Refresh, a selected class whose `getABClass` refetch rejects keeps its cached document (React Query retains data on a failed refetch), but that wave's per-class stage still fails with kind `load`. Its rows are excluded from the merged result and it joins the notification; the table only ever shows rows from the current settled wave's successful projections. Availability is unaffected, so its definitions are not pruned (see the `pruneToAvailable` rule). A retry that succeeds restores it.
- The per-class pipeline runs only for a loaded class that belongs to the **deferred** `classIds`. This is the multi-class form of today's cached-class-switch guard (`classFull.classId !== deferredClassId`): a loaded class from a previous selection must not be analysed against the new selection's definitions.
- A loaded class with no instance for any selected definition is **not analysed**: it contributes no rows, no post-analysis context and no notification. It is not a failure, and `analyse()` is never called for it with an empty assignment list.
- The analysis mode stays `'absolute'`. The standalone Heatmaps page has no analysis-mode control and does not enter attempt-baseline mode.

### Warning surface contract

The partial-class warning reuses the existing post-analysis persistence-warning pattern, not an inline `Alert`.

- Rendered through `App.useApp()`'s `notification` host: `notification.warning({ duration: 0, closable: true, role: 'status', title, description })`.
- One notification per failed-class set, re-evaluated on every settlement wave of the selected-class queries: the initial settle, a manual Refresh, and any re-load after a class add or removal. Its key includes the sorted set of `(classId, failureKind)` pairs, so an unchanged set updates in place and a changed set opens a new key after the old one is destroyed.
- No notification is published while any selected class is still pending.
- The title states the analysis is partial: `Some classes could not be included`.
- The description names every excluded class once, with its failure kind in plain English. Templates: `"Class 7A could not be loaded."` (load), `"Class 8B could not be analysed."` (analysis), `"Class 9C's results could not be prepared."` (projection).
- Dismissal memory is discarded whenever the failed-class set changes, so it survives only while the set is unchanged and a later return to a previously dismissed set re-shows the notification.
- The outstanding notification is destroyed without re-opening when the surface enters the blocking state or when the excluded set becomes empty, including after a successful Refresh retry.
- Re-entering `loading` after a class add or removal destroys the outstanding notification immediately; the failed set is re-evaluated once every selected class has settled again.

### Partial-class notice owner

- The notice lifecycle (mount-local dismissal memory, owned-key tracking, StrictMode-replay-safe mount) is owned by a new feature-local class `PartialClassNoticeOwner` in `src/frontend/src/features/taskHeatmap/partialClassNotice.ts`.
- It mirrors `PostAnalysisFeedback`'s mount/`owned`-key contract, but is not a subclass of it: `PostAnalysisFeedback` is typed to `PostAnalysisTaskOutcome` and owns per-class metadata-feedback generations. Do not widen that class for this notice.
- It is feature-local because the copy and the failed-set identity are Heatmaps-specific; no other surface renders this notice.
- Planned helper entry: `frontend-shared-helpers-and-abstraction-standards.md`, marked `Not implemented`.
- The notification is not auto-dismissed and does not take focus.
- The notice is not a retry affordance. Retry stays on the surface's existing controls (see "Error, loading and empty-state rules").

### Metadata refresh contract

- The Heatmaps surface builds one post-analysis context per successfully analysed class, in selected-class order. A loaded class with no selected-definition instance is not analysed and forms no context.
- Processing is sequential inside one attach effect, not one hook call per class: React's rules of hooks forbid calling the hook once per class.
- Feedback identity is per `classId`. Removing a class invalidates only that class's notices; adding or settling another class does not reset feedback for classes that remain selected.
- A failed refresh for one class does not block other classes' refreshes and does not replace the heatmap.
- Feedback, invalidation and attempt keys remain owned by the shared lifecycle. Feature code must not call the metadata writer directly. The metadata attempt key already includes `classId`, so per-class contexts cannot dedupe against each other.

### Shared hook extension shape

- `usePostAnalysisTasks` keeps its current public signature `(context | null, tasks, selectedClassId)` and flat `{ outcomes }` return. Existing callers and tests stay unchanged, including the seven suites that pass three arguments and read a flat outcome array.
- New exported hook `usePostAnalysisTasksForClasses(contexts: readonly PostAnalysisContext[], committedClassIds: readonly string[], tasks)` returns `{ outcomesByClassId: ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]> }`. It acquires `queryClient` and `notification` internally, exactly as the single hook does.
- Both public hooks share one internal session implementation. The single form delegates as a one-entry array with `[selectedClassId]` or `[]`; the multi form passes the arrays through.
- The owner gains `attachAll(entries, tasks, queryClient, notification)`, which processes entries sequentially and publishes per-class outcomes. The existing single `attach` delegates to it with one entry.
- `PostAnalysisFeedback.navigate(committedClassIds: readonly string[])` destroys notices and generations for classes absent from the set and leaves the others untouched. The single form passes `[]` or `[selectedClassId]`. A notice key includes `classId`.
- `usePagePostAnalysisTasks` keeps its current single-class signature and behaviour, and the class page keeps using it. A new `usePagePostAnalysisTasksForClasses(status, analysedClasses, assignmentDefinitionPartials, selectedClassIds)` where `analysedClasses` is `ReadonlyArray<{ classFull: ClassFull; averagingResult: AveragingResult }>` in selected-class order. It builds one `PostAnalysisContext` per entry and delegates to the multi hook. `status` keeps today's whole-surface gate: contexts form only when `status === 'ready'`; an entry with no successful analysis never reaches this wrapper. `selectedClassIds` carries the committed selection for feedback lifetime, independent of readiness. The Heatmaps surface uses the new wrapper; the class page keeps the existing one. It returns `void`, matching the single wrapper whose return the surface ignores.
- `useClassPageData` requires no change.

## Feature architecture

### Placement

- Owning page: the standalone Heatmaps page via `HeatmapBuilderSurface`.
- Owning hook: `useHeatmapsPageData`.
- Owning analysis pipeline: `heatmapsPipeline` plus a per-class result type and merge module as needed to stay below the 550-line hard decomposition trigger.
- Owning merged projection: `heatmapAdapter.merged.ts` plus a class-aware merge module if needed.
- Forbidden parallel entry points: do not add a class selector to the class page; do not add a second analysis or preview pipeline outside `useHeatmapsPageData`.

### Proposed high-level tree

```text
Standalone Heatmaps page/HeatmapBuilderSurface.tsx
├── useHeatmapsPageData (orchestration split into owned sub-hooks)
│   ├── selectionCascade (classIds / topicKeys / definitionKeys)
│   ├── class queries (one per selected class)
│   ├── selection options (class, topic, definition)
│   ├── per-class analysis pipeline
│   ├── multi-class merge
│   ├── preview queries + assembly
│   └── shared page post-analysis hook (one context per class)
├── HeatmapSelectionBar (Class multi-select, Topics, Assignments)
└── TaskHeatmapTable (+ `features/shared/class/classHeatmapColumns.tsx`)
```

### Out of scope for this surface

- Class-page embedded heatmap changes.
- Analysis-mode controls on the standalone Heatmaps page.
- Combined student rows across classes.
- Cross-class summary cards.
- Bulk class reads or backend API changes.
- Persisted or URL-backed class selection.

## Data loading and orchestration

### Required datasets or dependencies

- `classPartials` warm-up dataset (class options).
- `assignmentDefinitionPartials` warm-up dataset (topic and definition labels, task columns, weightings).
- One `getABClass` (`ClassFull`) query per selected class.
- One `getAssignment` (`AssignmentFull`) query per selected class assignment instance used by previews.

### Prefetch or initialisation policy

#### Startup

- Both warm-up datasets load through `usePageDataset` as today.
- No class document is fetched until at least one class is selected.

#### Feature entry

- Selecting a class starts only that class's `getABClass` query; removing one stops only that class's query.
- Definition preview queries start as soon as their definition is selected and their class instance is known.

#### Manual refresh

- Refresh re-runs every selected class's query, the ADP dataset and every enabled preview query.
- Refresh is busy while any owned query fetches or while the deferred selection lags the urgent selection.

### Query or transport additions

- Replace the single `getABClass` `useQuery` with a `useQueries` call over `selection.classIds`.
- Replace the single assignment-preview `useQueries` over `assignmentIds` with one over expanded `(classId, assignmentId)` instances.
- Keep shared query keys from `queryKeys.abClass(classId)` and the existing assignment query key factory.
- No query invalidation rule changes beyond the existing post-analysis invalidation of each refreshed class.

## Core view model or behavioural model

### Class and option derivation

- Class options come from `classPartials`, sorted by display label, with `(unnamed class)` for null names.
- Loaded class documents are keyed by `classId`. The loaded set is the subset of selected classes whose query currently holds a document, including cached data retained across a rejected refetch. It shrinks only when a class's data is gone (first-load rejection or a `null` resolution), which is what makes `pruneToAvailable` fire.
- Topic options are the unique `primaryTopicKey`/`primaryTopic` pairs across resolvable definitions assigned in any loaded selected class.
- Definition options are the unique resolvable definitions across loaded selected class assignments. One option per `definitionKey`, labelled `primaryTitle`.
- A definition whose partial cannot be resolved is omitted and logged, as today (not "disabled").
- `availableDefinitions` is rebuilt from the loaded selected classes on every class-selection change and on every class-query settlement that changes the loaded set.

### Derivation or merge rules

#### Loading

- **Pending** means a selected class query with no data yet: its initial load, or a re-load after a class add or removal. A refetch in flight on a query that already has data — manual Refresh or Retry — is not pending; the gate is React Query `isPending`, not `isFetching`.
- Surface is `loading` while any selected class query is pending, or while the deferred selection lags the urgent selection.
- No partial table is rendered while a selected class is still pending.
- The selector bar stays interactive during a partial load: Classes keeps its indicator while any query is pending, and Topics/Assignments enable as soon as one class document has loaded, showing options from the loaded subset only. Their disabled-reason copy applies only while no class document has loaded.

#### Partial

- Surface is `ready` with a sticky warning notification when at least one selected class loaded and analysed successfully and at least one selected class was excluded.
- Notification entries name the class display name and the failure kind.

#### Blocking

- Surface is `blocking` when every selected class failed, or when the warm-up definition dataset is failed or untrustworthy, or when the global merge or preview assembly threw.

#### No selection

- No class selected: selector-only ready state and the existing no-class empty state.
- Classes selected but no definitions selected: the existing no-assignments empty state.
- Definitions selected but no matching instance exists in any loaded class: the no-assignments empty state, because the selected definitions cannot produce columns.

#### Selected class with no matching instance

- A loaded selected class with no instance for any selected definition contributes no rows and raises no notification.
- When another selected class contributes rows, the table renders normally with the Class column visible (two or more classes selected) and no row for the zero-instance class. The Classes control's tags are the identity cue; nothing is reported as a failure.

### Sort order or priority rules

1. The merge step emits rows ordered by class display name ascending.
2. Within a class, rows follow `compareStudentNames` (full name ascending, `studentId` tie-break).
3. Class ordering uses the class display name, with `(unnamed class)` used for null names.
4. Task columns sort by first appearance of their definition in selected-class order, then `ClassFull.assignments` order, then task order within the partial.
5. `TaskHeatmapTable` pre-sorts with `compareStudentNames` only when rows do not carry `classId`. For merged rows it uses the adapter order and applies no student-name pre-sort.
6. The Class column is sortable on `className` with no `defaultSortOrder`, so the merge step's class → student-name order stands on first render; the comparator ties on `classId` then `studentId`, mirroring `compareStudentNames`' tie-break discipline. Student-name sorters keep today's behaviour.

## Main user-facing surface specification

`MULTI_CLASS_HEATMAP_LAYOUT.md` owns the detailed layout contract. The spec-level placements are fixed here:

- Class control: checkbox multi-select in the existing Class slot, with the shared select-all/select-none dropdown header.
- Partial-class warning: sticky `App.useApp()` notification, not an inline alert and not part of the builder card.
- Class column: first fixed column, before Forename, shown when more than one class is selected.
- Summary region: absent when more than one class is selected.

### Recommended components or primitives

- `SelectAllDropdownHeader` for Classes, Topics and Assignments.
- Ant Design `Select` with `mode="multiple"` for the Class control.
- Ant Design `Table` with a conditional fixed Class column.
- `App.useApp()`'s `notification` for the partial warning.
- Existing `Empty`, `Skeleton`, `Result` and `Card` primitives for the other states.

### Fields, columns, or visible sections

1. Classes control (multiple, searchable, checkbox options, select all/none).
2. Topics control (unchanged interaction; options union across selected classes).
3. Assignments control (one option per definition; unchanged interaction).
4. Partial-class notification (only when a class is excluded).
5. Summary region (hidden for multi-class; existing behaviour for one class).
6. Heatmap table with Class, Forename and Surname columns plus task metric columns.

### Rendering rules

#### Single class selected

- The Class column is not rendered.
- Rows and columns match today's single-class merged heatmap for the selected definitions, including `compareStudentNames` ordering.
- Summary cards follow today's single-class rules, evaluated per selected assignment instance.

#### Two or more classes selected

- The Class column is rendered as the first fixed column, before Forename.
- Rows from different classes never merge, even when `studentId` matches.
- The summary region is absent.
- Assignment options are deduplicated by definition, so a shared definition appears once.

#### Shared definition across classes

- One task-column set is shown for the definition.
- Each class's rows use that definition's tasks and their own class instance's evidence.
- A class without an instance for the definition shows not-attempted cells for those columns.

## Workflow specification

### Select classes

Eligible inputs or preconditions:

- Class partials have loaded.
- The Class control is enabled.

Behaviour:

- Selecting a class adds it to `classIds` and widens topic/definition options; valid existing selections survive.
- De-selecting a class removes it from `classIds`, then prunes topics and definitions against the currently loaded remaining classes (decision 6).
- Clearing all classes resets topics and definitions.
- Selecting the same class twice is idempotent; class order follows the order options are added.
- Select all adds every option matching the current search query. Select none clears all classes, which also resets topics and definitions.

### Change topics

Behaviour:

- A zero-topic selection means no constraint.
- A non-zero topic selection narrows definition selections to definitions whose `primaryTopicKey` is in the selected set.
- Widening the topic set never restores a definition the teacher previously removed.

### Change assignments (definitions)

Behaviour:

- Selecting or removing a definition updates `definitionKeys` only.
- The effective assignment instances are recomputed from the selected classes and `definitionKeys`.
- Select all adds every shown definition; select none clears all definitions.

### Analyse and render

Behaviour:

- Each loaded selected class is shaped to its selected-definition instances and analysed independently.
- Successful per-class projections are merged into one table.
- Failed classes are excluded and named in the notification.
- Preview queries run for each selected class instance; preview data is class-row aware.
- Metadata refresh runs for each successfully analysed class through the shared lifecycle.

## Error, loading and empty-state rules

### Blocking failure

- All selected classes failed to load, shape, analyse or project.
- The warm-up assignment-definition dataset failed or is untrustworthy.
- The global merge or preview assembly threw.
- The existing blocking `Result` remains the presentation. `HeatmapsPageError` gains `allClassesFailed`, which applies only when two or more classes are selected and every one failed. It maps in `HEATMAPS_BLOCKING_CONFIG` to `{ status: 'warning', title: 'We could not analyse the selected classes', retryable: true }` and does not enumerate per-class failure kinds, because there are no successful classes to contrast with.
- Global-stage failures get their own variant, `heatmapAssemblyError`: a throw from the multi-class merge or the preview assembly. It maps to `{ status: 'warning', title: 'The heatmap could not be built', retryable: true }`, so Retry re-runs the owned queries. Do not reuse `adapterError` for it: that variant keeps its current `retryable: false` mapping because on this surface it only covers a single selected class's projection failure, where retrying the read cannot help. Every new `HeatmapsPageError` member needs a `HEATMAPS_BLOCKING_CONFIG` entry, since `resolveBlockingResultConfig` is a total record lookup with no fallback.
- A single selected class resolving `null` keeps `classNotFound` (`retryable: false`, `Class not found`). `allClassesFailed` is defined only for two or more selected classes, so no precedence clause is needed for one.
- The Classes control stays enabled so the teacher can change the selection; it is never cleared. Topics and Assignments are disabled while zero class documents are loaded, referencing `Loading class data` while queries settle and `No class data available` once every selected class has settled as failed **with no cached document**.
- Topics/Assignments option content follows `assignmentDefinitionPartials`' presence, not the blocking reason, and only once at least one class document is loaded. When it is `null` — the dataset never produced data, e.g. a first-load failure — the enabled controls have empty option sets and their existing `notFoundContent` copy. While zero class documents are loaded the loaded-set rule above still governs: the controls are disabled.
- When it is non-null — a global merge/preview failure, an **untrustworthy** dataset, or a dataset refetch error that retained cached data — the bar still holds real partials: Topics and Assignments stay enabled with populated option sets. Only the content region shows the blocking `Result`.
- A warm-up class-dataset (`classPartials`) failure does not block and leaves the Classes control enabled with no options. That is pre-existing behaviour on the warm-up dataset path and is out of scope here; this change preserves it rather than fixing or hiding it.

### Partial-load or partial-success failure

- At least one class succeeded and at least one failed.
- Render the successful classes and the table.
- Raise the sticky notification described in "Warning surface contract".
- Retry is the existing surface refresh control; it re-runs every owned query, including failed classes.
- Do not show a partial table while any selected class is still loading.

### Empty states

#### No class selected

- Use the existing no-class `Empty` copy, updated to plural.

#### No assignments selected

- Use the existing no-assignments `Empty` copy.

#### Selected definitions have no instances

- Use the no-assignments `Empty` copy, because there are no columns to render.

## Copy changes

The class control moves from singular to plural; these are changes, not preserved strings.

| Location                                                                    | Current                                                                                                                                                                | New                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selection bar class label                                                   | `Class`                                                                                                                                                                | `Classes`                                                                                                                                                                                                                                                                                                                                                 |
| Selection bar class placeholder (`CLASS_PLACEHOLDER`)                       | `Select a class`                                                                                                                                                       | `Select classes`                                                                                                                                                                                                                                                                                                                                          |
| Test mirror of `CLASS_PLACEHOLDER` in `heatmapBuilderSurfaceTestHelpers.ts` | `Select a class`                                                                                                                                                       | `Select classes`                                                                                                                                                                                                                                                                                                                                          |
| `pageContent.heatmaps.summary`                                              | `Build task heatmaps by selecting a class, topics, and assignments.`                                                                                                   | `Build task heatmaps by selecting classes, topics, and assignments.` (copy-only: this string is currently rendered by no component; do not add it to the page header)                                                                                                                                                                                     |
| `pageContent.heatmaps.noClassEmpty`                                         | `Select a class to build a heatmap.`                                                                                                                                   | `Select one or more classes to build a heatmap.`                                                                                                                                                                                                                                                                                                          |
| `pageContent.heatmaps.selectionDisabledReason`                              | `Select a class first`                                                                                                                                                 | `Select at least one class first`                                                                                                                                                                                                                                                                                                                         |
| New loading reason (`pageContent.heatmaps.selectionLoadingReason`)          | —                                                                                                                                                                      | `Loading class data` (used while classes are selected but no class document has loaded)                                                                                                                                                                                                                                                                   |
| New unavailable reason (`pageContent.heatmaps.selectionUnavailableReason`)  | —                                                                                                                                                                      | `No class data available` (used when every selected class has settled as failed with no cached document)                                                                                                                                                                                                                                                  |
| Partial-class notification                                                  | —                                                                                                                                                                      | new: `Some classes could not be included` / per-class description                                                                                                                                                                                                                                                                                         |
| `useHeatmapSelectionSummary` multi-instance notice                          | `Multiple assignments are selected. Summaries are available for one assignment at a time. Select a single assignment to view its completeness and accuracy summaries.` | `Multiple assignments are selected. Summaries are available for one assignment at a time. Select a single assignment definition to view its completeness and accuracy summaries.` (multiple definitions) / `This assignment definition covers more than one assignment in this class, so no single summary is shown.` (one definition, repeated instance) |

Select-all and select-none labels must include `classes` for the class control, matching the existing topic/assignment wording.

### Single-class summary input seam

- `useHeatmapSelectionSummary` keeps its current signature and internals: `(classFull, partials, heatmap, isReady)`, with `filter.classIds: [classFull.classId]`. `isReady` is retained and keeps gating `buildSelectionSummary`.
- The surface calls it only when exactly one class is selected, passing that class's loaded document. For two or more selected classes the hook is not called and the region is hidden. The merged result no longer carries a top-level `classId`, so the class identity comes from the document argument, not from the result.

## Accessibility and usability notes

- The Class control exposes the accessible name `Classes`.
- The Class column header is `Class`; the class value is visible text, not tooltip-only.
- The partial-class notification is a `role="status"` warning with a keyboard-reachable close button and no focus transfer.
- Row identity remains stable across filtering and sorting: the table keys rows on `record.rowKey ?? record.studentId`, so merged rows stay distinct and the embedded path is unchanged.
- The disabled Topics/Assignments controls keep their existing `aria-describedby` reason node.
- No new keyboard shortcuts or focus traps.

## Backend changes required to support agreed behaviour

None.

1. No `z_Api` allowlist entry, controller, request schema, response schema or persistence change.
2. No bulk class-read endpoint.
3. The existing ABClass metadata update path continues to use the queued `classesBulkMutation` lane.

## Planning handoff notes

- Split `useHeatmapsPageData.ts` before adding multi-class orchestration. Target below the 500-line ESLint warn so the file never approaches the 550-line hard decomposition trigger.
- Keep Class column construction out of `taskHeatmapTableColumns.tsx`, which is already at 464 lines. Planned home: `src/frontend/src/features/shared/class/classHeatmapColumns.tsx`, as already recorded in the shared-helpers and data-shape planned entries.
- Extend the shared post-analysis lifecycle rather than adding a feature-local metadata refresh loop.
- Reuse `SelectAllDropdownHeader`; add only the minimum prop needed for class-option loading.
- Reuse `buildTaskColumns`, `buildCellsForStudent`, `resolveAssignmentPartial`, `warnForMissingTaskMetrics` and `buildAdaptiveTierGroups`; do not duplicate their contracts.
- Keep the embedded `TaskHeatmapTable` path behaviour unchanged when rows carry no `classId` (and therefore no `rowKey`).
- Record planned data-shape changes in `docs/developer/data-shapes/frontend-data-analysis-response.md` with `Not implemented` **before the first code section of the action plan**, and check `docs/developer/data-shapes/INDEX.md` for any listing touch.
- Record planned shared-helper entries in `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md` with `Not implemented` before implementation.

## Testing expectations

### Fixtures

- Use the canonical synthetic `medium` profile for unit and component tests: every resolvable definition appears in all four classes, `definition-0-slides` repeats in class-0 and class-2, `definition-2-slides` repeats in class-1 and class-3, and class-0 has a null `className`.
- Use the canonical synthetic `small` profile for browser end-to-end tests.
- The canonical profiles contain no `studentId` shared across classes, so the `rowKey` collision case uses a local boundary fixture constructed from canonical class shapes. Do not extend the generator for it.
- No generator stage addition and no profile rescale is planned. If implementation finds the profiles insufficient, stop and re-plan rather than relaxing a realism gate.
- Existing tests touched by the change migrate to canonical fixtures only opportunistically; do not rewrite unrelated suites.

### Backend

- No new backend tests; run the existing analysis-related suites to prove no backend coupling was introduced.

### Frontend unit

- Selection cascade: add, de-select, clear, prune-against-loaded-only, non-restoring, settlement-driven prune (`pruneToAvailable`), topic narrowing, definition narrowing.
- Class multi-select and select-all header behaviour.
- Per-class analysis shaping and per-class failure isolation for `load`, `analysis` and `projection`, including the zero-instance class not being analysed.
- Merge: row identity, class ordering, class column flag, instance-level `sourceAssignments`, adaptive tier grouping preserved, column union, cell expansion, preview instance mapping.
- Class-aware preview assembly and `rowKey ?? studentId` lookup resolution.
- Table: Class column visibility, default order, conditional row key, Class sorter.
- Shared post-analysis hook with multiple contexts, per-class feedback identity and serialised metadata attempts.

### Frontend integration

- `DataAnalysisService.analyse()` with multiple classes still returns one result per class.

### Browser end-to-end

- Select two classes, see both class row sets and the Class column.
- De-select one class and see its rows disappear.
- Shared definition appears once in the Assignments control.
- Partial class failure raises the sticky notification and keeps the successful class.
- All classes failing shows the blocking result.
- Summary region absent for multi-class and unchanged for one class.

Queued-lane serialisation is asserted in hook unit tests, not in the browser.

### Contract and regression

- Embedded class-page heatmap tests stay unchanged.
- Existing single-class Heatmaps journeys keep their rendered layout.

## Documentation and rollout notes

- Update `docs/developer/frontend/data-analysis-architecture.md` for the multi-class pipeline, failure kinds and per-class metadata refresh.
- Update `docs/developer/data-shapes/frontend-data-analysis-response.md` for the replaced merged view model, row-key lookup seam, `AssignmentPreviewInput` extension and multi-context post-analysis contract.
- Update `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md` for the extended select-all control, `UNNAMED_CLASS_LABEL` / `resolveClassDisplayName`, `PartialClassNoticeOwner`, the class-aware projection helpers and the array-accepting page hook.
- Update the teacher how-to `docs/howTos/view-results/index.md` to say the Heatmaps page accepts multiple classes and that shared definitions appear once.
- No migration, persistence reset or rollout flag is required.

## Scope

### In scope

- Multi-select Classes control with checkbox options, search, select all and select none.
- Multi-class class queries and per-class analysis.
- Definition-keyed Assignments control with option deduplication by definition.
- Additive/narrowing cascade across classes, topics and definitions, including the prune-against-loaded-only rule.
- Multi-class merged result with per-class rows and a conditional Class column.
- Class-aware preview lookups and assignment preview inputs.
- Sticky partial-class notification.
- Hidden summary cards for multi-class; unchanged single-class summaries.
- Metadata refresh for every successfully analysed class through the queued lane.
- Unit, integration and browser coverage for the above.

### Deferred

- Combined student rows across classes.
- Cross-class summary cards.
- Persisted class selection or URL state.
- A bulk class-read backend endpoint.
- Student search or additional class filters on the heatmap table.

No open questions and no unauthorised deferrals remain. The layout contract is a required companion document produced before the action plan, not a deferral of a product decision.

## Revision history

### v1.14

- Renamed the dependent reason node to `DEPENDENTS_REASON_ID` and pinned that it renders unconditionally, like `DISABLED_REASON_ID`.
- Stated that `usePagePostAnalysisTasksForClasses` returns `void`, matching the single wrapper.

### v1.13

- Qualified the blocking-bar option rule: the loaded-set rule governs enabled/disabled, and `assignmentDefinitionPartials` presence governs option content only once at least one class document is loaded.
- Marked `DEPENDENTS_REASON_ID` as a new constant alongside the existing `DISABLED_REASON_ID`; the node is rendered unconditionally.

### v1.12

- Added `heatmapAssemblyError` for global merge/preview-assembly throws, retryable; `adapterError` keeps `retryable: false` and on this surface only covers a single class's projection failure. Noted that every new union member needs a `HEATMAPS_BLOCKING_CONFIG` entry.
- Corrected the pinned `useHeatmapSelectionSummary` signature to include `isReady`, which is retained.
- Scoped the layout's blocking state to one or more selected classes and pinned the dependent reason node as one node whose text switches between the loading and unavailable copy.

### v1.11

- Keyed the blocking-bar empty-option rule on `assignmentDefinitionPartials` presence rather than the blocking reason, and added the dataset refetch error with cached data to the populated-options case.
- Redefined the loaded set as classes whose query currently holds a document (cache included), so a refetch rejection neither shrinks availability nor prunes.
- Qualified the `No class data available` reason with "with no cached document".

### v1.10

- Added the single-selected-class carve-out: per-class failures keep today's blocking mapping and raise no notice; `allClassesFailed` is defined only for two or more classes, so the precedence clause is gone.
- Pinned `useHeatmapSelectionSummary`'s input seam: the single-class path keeps its document argument and is not called for multi-class.
- Named the Class column module (`features/shared/class/classHeatmapColumns.tsx`) in the handoff note and architecture tree.

### v1.9

- Split the blocking-with-loaded-documents rule: a **failed** definition dataset leaves Topics/Assignments enabled and empty (`notFoundContent`), while a global merge/preview failure or an **untrustworthy** dataset leaves them enabled with populated options.
- Pinned refetch rejection of an already-loaded class: it is a `load` exclusion for that wave with rows dropped, but availability is unchanged so `pruneToAvailable` does not fire and a successful retry restores it.
- Added `classDisplay.ts` to the shared-helpers documentation enumeration.

### v1.8

- An enabled Topics/Assignments control references no reason node; the `Loading class data` wiring is dropped once the first class document loads rather than reverted.
- Pinned blocking-with-loaded-documents: Topics/Assignments stay enabled with empty options and their existing `notFoundContent` copy.
- Recorded the warm-up `classPartials` failure as pre-existing, non-blocking behaviour that this change preserves.
- Defined "pending" as a class query with no data (`isPending`), excluding refetch-in-flight, so a manual Refresh stays `ready`.

### v1.7

- Pinned the multi-class page wrapper's real inputs: `usePagePostAnalysisTasksForClasses(status, analysedClasses, assignmentDefinitionPartials, selectedClassIds)` with `{ classFull, averagingResult }` entries, and defined the `status` gate.
- Added `selectedClassCount` to the `MergedHeatmapResult` type literal.
- Listed all three notice description templates and clarified that dismissal memory survives only while the failed set is unchanged.

### v1.6

- Notification failed-set re-evaluation now runs on every settlement wave, including a manual Refresh that leaves the surface `ready`, so a successful retry clears the notice.
- Named `PartialClassNoticeOwner` as the feature-local owner of the notice's dismissal memory and key lifecycle, with a planned helper entry.

### v1.5

- Aligned the post-analysis seam with the existing code: `usePostAnalysisTasks` keeps its 3-argument signature and flat return; new `usePostAnalysisTasksForClasses` and `usePagePostAnalysisTasksForClasses` carry the multi-context path over one shared session; per-class return shape defined (Critical 1).
- Pinned `classNotFound` precedence over `allClassesFailed` when exactly one class is selected (Improvement 2).
- Split the multi-instance summary notice into a multiple-definition variant and a repeated-instance variant, so the copy no longer asks for an impossible action (Improvement 3).
- Corrected the `medium` fixture description and listed the `CLASS_PLACEHOLDER` test mirror (nitpicks 4–5).
- Keyed the Class column on the selected class count, matching the summary and the original requirement, and added `selectedClassCount` to the merged result.
- Added notification lifecycle transitions for blocking, empty excluded set and re-loading.

### v1.4

- Pinned the partial-load selector behaviour: controls enable on the first loaded class, options come from the loaded subset, and the loading reason applies only while no class document has loaded.
- Pinned the all-classes-failed selector state and added `No class data available` alongside the loading reason.
- Made the partial-class notification settle-gated and set-keyed with explicit old-key destruction, and defined dismissal memory across set oscillation.

### v1.3

- Fixed `sourceAssignments` ordering: selected-class order → `definitionKeys` click order → `ClassFull.assignments` order, so single-class tier-header order is preserved (Improvement 1).
- Scoped `pruneToAvailable` to `load`-kind failures only; analysis/projection failures leave the class loaded and its definitions available (Improvement 2).
- Pinned the multi-context post-analysis mechanism: base-hook array form with single-context delegation, per-class owner state, sequential attach effect, and set-aware `navigate` (Improvement 3).
- Reconciled the 500/550 LOC wording, named the shared `(unnamed class)` constant home, listed the `TaskHeatmapRow`/`TaskHeatmapData` field additions, made the preview-status aggregate explicit with its drift exception, and pinned the all-classes-failed blocking mapping and retryable flag (A–E).
- Recorded the deferred-selection pairing guard for the per-class gate.

### v1.2

- Reverted `sourceAssignments` to instance level (one entry per contributing instance, now carrying `classId`) and dropped the definition dedupe, because dedupe would disable `buildAdaptiveTierGroups` and silently break the single-class `(shared definition)` header (C-1).
- Removed the redundant `previewAssignments` field; the instance list drives previews and the summary decision.
- Defined the zero-instance class lifecycle: not analysed, no rows, no post-analysis context, no notification; reworded the unreachable "zero results" taxonomy trigger (I-1).
- Stated the conditional table `rowKey` (`record.rowKey ?? record.studentId`) (I-2).
- Recorded that the summary keys on selected classes while the Class column keys on contributing classes, with the rationale (I-3). **Superseded in v1.5:** both now key on the selected class count.
- Added `pruneToAvailable` so availability lost through a failed class settlement also prunes stale tags (I-4).
- Dropped `previewKey` (N-1), added the Class sorter tie-break (N-2), aligned the 500 warn / 550 hard LOC wording (N-3), corrected the repeated-definition fixture claim (N-4), and replaced "extended" with "replaces the shape" (N-5).

### v1.1

- Resolved the dangling layout reference by fixing the layout spec as a required prior artefact (C1).
- Fixed the class de-selection cascade: prune against currently loaded remaining classes, non-restoring, with explicit reducer action payloads (C2).
- Split the pipeline into per-class and global stages and added the `load`/`analysis`/`projection` failure taxonomy (C3).
- Added per-class feedback identity and the additive shared-hook extension shape (I1).
- Fixed default sort ownership and added the Class column sorter (I2).
- Specified the `previewKey` lookup seam so the embedded path stays untouched (I3).
- Added the canonical-fixture plan (I4) and data-shape ordering (I5).
- Corrected copy, "omitted vs disabled" wording, E2E observability and single-class shape drift (N1–N4).

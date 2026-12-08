# Multi-Class Task Heatmap Delivery Plan (TDD-First)

## Read-First Context

Before writing or executing this plan:

1. Read `@SPEC.md` (v1.14).
2. Read `@MULTI_CLASS_HEATMAP_LAYOUT.md`.
3. Treat those documents as the source of truth for product behaviour, contracts and layout. This plan sequences delivery and testing; it does not redefine them.

## Scope and assumptions

### Scope

- Standalone Heatmaps page only: multi-select Classes control, per-class queries, per-class analysis, multi-class merge, class-aware previews, conditional Class column, partial-class warning, hidden multi-class summary and per-class metadata refresh.
- Frontend TypeScript/React under `src/frontend`, plus frontend docs and the teacher how-to.
- Frontend unit/component tests (Vitest) and browser E2E (Playwright) for the standalone surface.

### Out of scope

- Any backend, `z_Api`, schema, persistence or transport change.
- The embedded class-page heatmap and its single-class selector.
- Combined student rows across classes, cross-class summary cards, persisted selection and bulk class reads.

### Assumptions

1. `DataAnalysisService.analyse()` keeps its current contract; multi-class behaviour is composed in the Heatmaps pipeline and adapters.
2. The canonical synthetic `medium` profile covers multi-class shared definitions; the `studentId` collision case uses a local boundary fixture because no canonical profile shares student IDs across classes.
3. `pageContent.heatmaps.summary` stays unrendered; only its string is corrected.
4. The 500-line ESLint warn is the split target; 550 is the hard decomposition trigger.

---

## Global constraints and quality gates

### Engineering constraints

- Follow `@AGENTS.md`, `@src/frontend/AGENTS.md` and the canonical frontend docs before touching code.
- No new backend calls, no parallel metadata writer, no feature import of `features/classPage/**`.
- Reuse the existing `SelectAllDropdownHeader`, `compareStudentNames`, `buildStudentNameColumns`, `buildTaskColumns`, `buildCellsForStudent`, `resolveAssignmentPartial` and `buildAdaptiveTierGroups`; do not fork their contracts.
- British English in code comments, docs and copy.
- Fail loudly: no catch-and-ignore around class, analysis or preview failures.

### TDD workflow (mandatory per section)

1. **Red**: write failing tests for the section's acceptance criteria.
2. **Green**: implement the smallest change that passes.
3. **Refactor**: tidy with tests green.
4. Run section-level verification.
5. **Docs sync**: reconcile planned `Not implemented` entries and canonical docs touched by the section; record outcome.
6. **Plan compaction**: summarise the completed section, retaining contracts and follow-ups.

### Delegation mandatory reads

Each section lists `@`-prefixed mandatory files. The at-mention plugin injects them; never paste file contents into prompts.

### Shared-helper planning gate

Planned-only entries already exist in:

- `@docs/developer/data-shapes/frontend-data-analysis-response.md`
- `@docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`

Reconcile them in the section that delivers each helper.

### Copy ownership map

Each SPEC copy row has exactly one owning section; no section applies another section's strings.

| Copy row                                                                                                                                                     | Owning section |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| Classes placeholder (including the `heatmapBuilderSurfaceTestHelpers.ts` mirror), plural control labels, `selectionDisabledReason`, `selectionLoadingReason` | Section 2      |
| `selectionUnavailableReason` (settled-failed dependent reason)                                                                                               | Section 3      |
| Partial-class notification title/description, blocking titles for `allClassesFailed` / `heatmapAssemblyError`                                                | Section 8      |
| Summary notice variants (multiple definitions / one definition with repeated instances)                                                                      | Section 8      |
| `pageContent.heatmaps.summary` correction (unrendered string; no behaviour)                                                                                  | Section 8      |
| `pageContent.heatmaps.noClassEmpty`                                                                                                                          | Section 8      |

### Validation commands hierarchy

- Frontend lint: `npm run lint:frontend` / verify with `npm run lint:frontend:check`
- Frontend type gate: `npm run typecheck:all`
- Frontend unit tests: `npm run test:frontend -- <target>`
- Frontend E2E: `npm run test:frontend:e2e -- <target>`
- Full local gate: `npm run run-all-checks`

### File-size plan (current → projected)

| File                                                        | Current | Projected | Action                                                                                                                                                    |
| ----------------------------------------------------------- | ------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/taskHeatmap/useHeatmapsPageData.ts`               | 484     | ~160      | Split across Sections 2–4 into `useHeatmapsSelectionModel.ts`, `useHeatmapsClassQueries.ts`, `useHeatmapsAnalysis.ts`; facade keeps the public hook shape |
| `features/taskHeatmap/taskHeatmapTableColumns.tsx`          | 464     | ~474      | Add only the row `rowKey` lookup seam; Class column lives elsewhere                                                                                       |
| `features/shared/classHeatmapColumns.tsx`                   | —       | ~90       | New Class column module                                                                                                                                   |
| `features/shared/classDisplay.ts`                           | —       | ~30       | New shared class-name helper                                                                                                                              |
| `features/taskHeatmap/selectionCascade.ts`                  | 114     | ~170      | In place                                                                                                                                                  |
| `features/taskHeatmap/HeatmapSelectionBar.tsx`              | 289     | ~324      | In place                                                                                                                                                  |
| `features/taskHeatmap/heatmapsPipeline.ts`                  | 274     | ~344      | Add per-class runner                                                                                                                                      |
| `services/dataAnalysis/heatmapAdapter.merged.multiClass.ts` | —       | ~180      | New merge module                                                                                                                                          |
| `services/dataAnalysis/heatmapAdapter.merged.ts`            | 292     | ~322      | In place                                                                                                                                                  |
| `features/taskHeatmap/assembleMergedPreviewData.ts`         | 195     | ~255      | In place                                                                                                                                                  |
| `features/taskHeatmap/buildCellPreviewLookup.ts`            | 282     | ~297      | In place                                                                                                                                                  |
| `features/taskHeatmap/heatmapsPreviewQueries.ts`            | 131     | ~171      | In place                                                                                                                                                  |
| `features/taskHeatmap/useHeatmapSelectionSummary.ts`        | 101     | ~125      | In place                                                                                                                                                  |
| `features/taskHeatmap/heatmapsSurfaceState.ts`              | 188     | ~238      | In place                                                                                                                                                  |
| `features/taskHeatmap/partialClassNotice.ts`                | —       | ~80       | New notice owner (`PartialClassNoticeOwner`)                                                                                                              |
| `features/taskHeatmap/HeatmapBuilderSurface.tsx`            | 268     | ~318      | In place                                                                                                                                                  |
| `features/taskHeatmap/TaskHeatmapTable.tsx`                 | 237     | ~282      | In place                                                                                                                                                  |
| `hooks/usePostAnalysisTasks.ts`                             | 205     | ~250      | In place (owner gains `attachAll`)                                                                                                                        |
| `hooks/usePostAnalysisTasksForClasses.ts`                   | —       | ~90       | New multi-context hook                                                                                                                                    |
| `hooks/postAnalysisFeedback.ts`                             | 92      | ~122      | In place                                                                                                                                                  |
| `hooks/usePagePostAnalysisTasks.ts`                         | 43      | ~95       | In place; gains the multi-class wrapper                                                                                                                   |

No projected file exceeds the 500-line warn; the largest is `taskHeatmapTableColumns.tsx` at roughly 474 after a one-seam addition, with no further growth planned and the Class column deliberately elsewhere. The 550-line hard trigger is never approached.

---

## Section 1 — Shared class display helper

**Status: complete.** Section checks passed: focused Vitest spec 3/3 passing, `lint:frontend:check` clean, `typecheck:all` clean; red-phase and green-phase Code Reviewer passes returned PASS with no findings.

**Outcome (compacted):** Delivered the pure shared helper `src/frontend/src/features/shared/classDisplay.ts` (`UNNAMED_CLASS_LABEL` and `resolveClassDisplayName`) with `classDisplay.spec.ts` covering all three planned cases. No consumer wiring in this section. The section's planned `Not implemented` entry in `frontend-shared-helpers-and-abstraction-standards.md` is delivered; the doc-marker removal is owned by the separate docs sync.

**Retained for later sections:**

- `resolveClassDisplayName(name: string | null): string` returns `(unnamed class)` for a null name and any non-null name unchanged; `UNNAMED_CLASS_LABEL` is exported once from `src/frontend/src/features/shared/classDisplay.ts`.
- Do not reuse `DEFAULT_CLASS_NAME_LABEL` (`Class Overview`, the class-page title fallback in `services/dataAnalysis/heatmapAdapter.ts`); the two literals are deliberately separate, pinned in the helper's `@remarks` (the section's `@remarks` follow-through is done).
- Consumers to wire later: selection bar class options (Section 2), merged rows and the Class sorter (Sections 5 and 7). `features/taskHeatmap` may not import `features/classPage`; this helper is the shared seam.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated two existing documents, no new pages: `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md` (the planned entry is now the delivered class display-name rule) and `docs/developer/data-shapes/frontend-data-analysis-response.md` (stale "planned" references reconciled; the shape's own `Not implemented` marker stays because Section 5 delivers it). Section regression gate: the first run reported one E2E failure (`classes-crud-bulk-progress.spec.ts` → "set cohort shows progress modal with correct verb and count updates"); the spec passed in isolation on re-run (3.6s, no code change), so it was a flaky outcome under parallel load, not a section regression. The superseding full re-run is GREEN: 8/8 checks passing, 0 regressions, 0 new failures (`.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-08T08-39-12.760Z/comparison.txt`). Commit record: `afdad60a` "feat(heatmaps): add shared class display helper (Section 1)" on `feat/multi-class-analysis`; pushed to origin successfully (`737d1b80..afdad60a`).
- **Deviations from plan:** Sub-agent delegations ran on `vibe-agent/zai-glm-5-3-flash` because the default sub-agent model was unavailable, and handoffs were trimmed of `@` file mentions because the provider caps mentions at 8 per prompt. Neither changed the delivered work.
- **Follow-up implications for later sections:** When Section 5 wires the merged adapter, revisit the module docblock's placement rationale: it cites the `taskHeatmap` → `classPage` rule, while the services-side consumer is the stronger reason `features/shared` is the seam.

---

## Section 2 — Multi-class selection model and Classes control

### Objective

Replace the single-class selection state with `classIds` / `topicKeys` / `definitionKeys`, implement the additive, narrowing, non-restoring cascade including `pruneToAvailable`, extract `useHeatmapsSelectionModel`, and convert the Classes control to the shared multi-select with its disabled-reason states and copy.

### Constraints

- Reducer stays pure; availability arrives as an `AvailableDefinitions` map.
- Prune runs only on class de-selection/clear and on `load`-kind availability shrink. Analysis/projection failures leave definitions available.
- Zero-topic selection means no constraint.
- **Transitional rule (pinned).** The class query remains single until Section 3. `useHeatmapsPageData` therefore loads the document for `classIds[0]` only and derives `classFull` from it; every other selected class is preserved in state but not fetched. Section 3 replaces this rule with one query per class and deletes its test.
- Extract `useHeatmapsSelectionModel.ts` from `useHeatmapsPageData.ts` in the same change, so the facade shrinks from its current 484 lines rather than growing.
- The control is controlled by the hook (`classIds` + `selectClasses`); no local selection state.
- Reuse `SelectAllDropdownHeader` with `controlName="classes"`; no new tag-overflow props.
- Reason nodes keep the layout's two-node structure. The existing `DISABLED_REASON_ID` carries `Select at least one class first` while no class is selected. A new, unconditionally rendered `DEPENDENTS_REASON_ID` is present but empty and unreferenced in that state; once a class is selected and no document has loaded it carries `Loading class data`, and Section 3 switches that copy to `No class data available` when every selected class has settled as failed. An enabled control references no dependent reason node.
- **Transitional pipeline-input rule (pinned).** `definitionKeys` must be expanded to instance assignment IDs before the existing single-class pipeline, preview queries and refresh comparison run. Owner: `useHeatmapsSelectionModel`, which derives the fetched class's instances in `definitionKeys` order and then `ClassFull.assignments` order (SPEC "Expanded assignment instances"), restricted to the one loaded class.
- **Transitional render rule (pinned).** Until Section 5, `mergedResult` still holds the existing single-class merge built from the fetched class only.
- Surface wiring in this section: `HeatmapBuilderSurface` passes the selected IDs, class options and `selectClasses` to the bar and stops reading `selection.classId` / `selection.assignmentIds`. It derives the page title as the loaded class's name only when exactly one class is selected, its document is loaded and its `className` is non-null; otherwise `Heatmaps`.
- Copy ownership is limited to this section's rows in the copy-ownership map, including the mirrored `CLASS_PLACEHOLDER` value in `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts`.
- Update the existing Heatmaps E2E specs here — `heatmaps.spec.ts` and `heatmaps-layout.spec.ts` — for the new control interaction, the plural placeholder and the renamed disabled string; they must be green at the end of the section. Journeys that picked the second same-titled assignment by occurrence must instead select the definition once, since one option now expands to all its instances. Section 10 only adds multi-class journeys.

### Data-shape planning

- Owner: `features/taskHeatmap/selectionCascade.ts`. No persisted or transport shape. Record the action contract in the module JSDoc; the helper-doc entry already exists as `Not implemented`.

### Canonical fixtures

- Reducer tests use inline selection states and small `AvailableDefinitions` maps.
- `HeatmapSelectionBar` tests use the canonical `medium` class partials for option labels; no generator work.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/selectionCascade.ts
- @src/frontend/src/features/taskHeatmap/HeatmapSelectionBar.tsx
- @src/frontend/src/features/taskHeatmap/SelectAllDropdownHeader.tsx
- @src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts
- @src/frontend/e2e-tests/heatmaps.spec.ts
- @src/frontend/e2e-tests/heatmaps-layout.spec.ts
- @docs/developer/frontend/frontend-testing.md

Implementation mandatory docs:

- @SPEC.md
- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md
- @src/frontend/src/features/taskHeatmap/selectionCascade.ts
- @src/frontend/src/features/taskHeatmap/HeatmapSelectionBar.tsx
- @src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/selectionCascade.ts
- @src/frontend/src/features/taskHeatmap/HeatmapSelectionBar.tsx

### Shared helper plan

1. Helper: `selectionCascadeReducer`
   - Decision: `extend`
   - Owning path: `src/frontend/src/features/taskHeatmap/selectionCascade.ts`
   - Call-site rationale: the only selection state machine; extending it keeps cascade rules in one pure function.
   - Canonical doc target: `frontend-shared-helpers-and-abstraction-standards.md`
   - Planned doc status: `Not implemented`
2. Helper: `useHeatmapsSelectionModel`
   - Decision: `new` (extraction from `useHeatmapsPageData`)
   - Owning path: `src/frontend/src/features/taskHeatmap/useHeatmapsSelectionModel.ts`
   - Call-site rationale: keeps the facade below the warn and gives the selection seam its own spec.
   - Canonical doc target: `docs/developer/frontend/data-analysis-architecture.md`
   - Planned doc status: `Not implemented`
3. Helper: `SelectAllDropdownHeader`
   - Decision: `reuse`
   - Owning path: `src/frontend/src/features/taskHeatmap/SelectAllDropdownHeader.tsx`
   - Call-site rationale: Classes becomes the third consumer; checkbox options, search and select-all already exist.
   - Canonical doc target: `frontend-shared-helpers-and-abstraction-standards.md`
   - Planned doc status: `Not implemented`

### Acceptance criteria

- `changeClassIds` adds/removes classes, resets everything when empty, and prunes topics/definitions against the supplied availability map.
- `pruneToAvailable` prunes without changing `classIds`.
- `changeTopics` narrows definitions by topic; widening never restores.
- `changeDefinitions` replaces only definitions.
- Repeated values are idempotent and ordering follows input order.
- `useHeatmapsSelectionModel` owns dispatch, option derivation from loaded classes, and expansion of `definitionKeys` into the fetched class's instance assignment IDs.
- Classes renders checkbox options, search, select all and select none, with plural accessible labels.
- The Assignments control binds `definitionKeys`, so a shared definition appears once across classes.
- Only the first selected class is fetched (transitional rule), and its selected definitions drive the existing preview, pipeline and refresh inputs.
- The page title is the loaded class's name when exactly one class is selected and the name is non-null; otherwise `Heatmaps`.
- The updated `heatmaps.spec.ts` and `heatmaps-layout.spec.ts` journeys are green.

### Required test cases (Red first)

Frontend tests:

`selectionCascade.spec.ts`:

1. Add a second class keeps valid topics/definitions and widens options.
2. De-select a class prunes only selections absent from the loaded remaining classes.
3. De-select while another class is unloaded prunes against loaded classes only, and a later load does not restore.
4. Clearing all classes returns the frozen initial state.
5. `pruneToAvailable` removes vanished definitions/topics without touching `classIds`.
6. Topic narrowing removes non-matching definitions; zero topics prunes nothing; widening does not restore.
7. `changeDefinitions` replaces definitions and leaves `classIds` and `topicKeys` untouched.
8. Duplicate values and duplicate class IDs are idempotent.

`HeatmapSelectionBar.spec.tsx`:

9. Class control: multiple selection, checkbox rows, select-all matches the query only, select-none clears; the Assignments control binds `definitionKeys` and renders one option per definition. `HeatmapSelectionBar.selectAllHeader.spec.tsx` gains the `controlName="classes"` accessibility labels.
10. Disabled states: two nodes — `DISABLED_REASON_ID` carries `Select at least one class first` only while no class is selected, while `DEPENDENTS_REASON_ID` is present but empty and unreferenced; once a class is selected with no document loaded, the dependent node carries the loading copy and the dependent controls reference it; an enabled control references neither.
11. Placeholder and label copy match `pageContent`/constants, including the test-helper mirror of `CLASS_PLACEHOLDER`.

`useHeatmapsSelectionModel.spec.tsx`:

12. Dispatch updates `classIds`, and options derive from loaded classes only.
13. Expansion: selected definitions map to the fetched class's instance assignment IDs in `definitionKeys` order then class assignment order; a definition with no instance in that class yields none.

`useHeatmapsPageData.spec.ts`:

14. Two selected classes fetch only `classIds[0]` (transitional rule; deleted in Section 3).
15. The existing preview queries and refresh comparison receive expanded instance IDs, not definition keys.

`HeatmapBuilderSurface.spec.tsx`:

16. Title is the loaded class's name for one selected class with a non-null `className`; `Heatmaps` for two selected classes, for a null name, and while no document is loaded.

Browser tests (`heatmaps.spec.ts`, `heatmaps-layout.spec.ts`):

17. The existing journeys select and clear a class through the new control, pick a definition once instead of by occurrence, and see the renamed disabled-reason copy.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/selectionCascade.spec.ts src/frontend/src/features/taskHeatmap/HeatmapSelectionBar.spec.tsx src/frontend/src/features/taskHeatmap/HeatmapSelectionBar.selectAllHeader.spec.tsx src/frontend/src/features/taskHeatmap/useHeatmapsSelectionModel.spec.tsx src/frontend/src/features/taskHeatmap/useHeatmapsPageData.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.preview.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.knownErrorPreview.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.deferredSelection.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.postAnalysis.spec.ts src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.spec.tsx`
- `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps.spec.ts`
- `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps-layout.spec.ts`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- LOC check: facade and `useHeatmapsSelectionModel.ts` each below 500.
- Planned helper entries reconciled.

### Existing-suite migration (red phase)

Removing `selectClass` and the `classId`/`assignmentIds` selection fields breaks these suites; migrate them in this section's red phase so `typecheck:all` passes:

- `useHeatmapsPageData.spec.ts`
- `useHeatmapsPageData.preview.spec.ts`
- `useHeatmapsPageData.knownErrorPreview.spec.ts`
- `useHeatmapsPageData.deferredSelection.spec.ts`
- `useHeatmapsPageData.postAnalysis.spec.ts`
- `HeatmapSelectionBar.selectAllHeader.spec.tsx`
- `selectionCascade.spec.ts`
- `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` (selection-shaped fixtures)

### Optional `@remarks` JSDoc follow-through

- Explain the non-restoring rule, why `pruneToAvailable` exists separately from `changeClassIds`, and why the selection seam was extracted.
- Mark the transitional first-class-only fetch, expansion and render rules as temporary, with their removal points.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 3 — Per-class query orchestration

### Objective

Replace the single class query with one `useQueries` entry per selected class, union topics/definitions across loaded classes, and implement the deferred-selection and loaded-set rules, removing Section 2's transitional first-class-only rule.

### Constraints

- Split `useHeatmapsClassQueries.ts` out of `useHeatmapsPageData.ts` so the facade stays below the warn.
- Query keys stay `queryKeys.abClass(classId)`; one query per selected class; removing a class stops only that query.
- Deferred selection carries the whole `classIds` array; per-class pipeline gating requires membership in the deferred set.
- Pipeline invocation remains single-class until Section 4: this section loads every selected class's document but analyses only the first deferred class. Section 4 makes invocation per class.
- No partial table while any selected class is pending.
- Loaded set = classes whose query currently holds a document, including cached data retained across a rejected refetch. A refetch rejection is not pending and does not shrink availability; only a data-less rejection or `null` resolution does, and the hook must not dispatch `pruneToAvailable` for a cached-refetch rejection.
- Delete Section 2's transitional rule and its test; every selected class is now fetched.
- Keep the public `HeatmapsPageData` surface stable for `HeatmapBuilderSurface` apart from these pinned multi-class fields: `classDocuments` (`ReadonlyArray<{ classId: string; classFull: ClassFull }>` in selected-class order, loaded only), `loadedClassIds`, `failedClassIds` and `deferredClassIds`. `classFull` stays as a derivation of the first loaded document and serves the one-class title and summary paths; it is not a second source of truth.
- Remove `classFullQuery` from `HeatmapsPageData`: with one `useQueries` entry per class it has no single-query form. Update the `makePageData` overrides in `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` and the `HeatmapBuilderSurface.spec.tsx` call-sites in the same edit.
- `computeHeatmapsSurfaceState` keeps its current single-class inputs in this section, fed the first selected class and that class's query state; its multi-class derivation lands in Section 8. `useHeatmapSelectionSummary` likewise keeps its current single-document call until Section 8 adds the single-selected-class gate.
- **Interim failure omission (pinned).** From this section until Section 8, a failed selected class is excluded from the merged rows with no notification and no blocking taxonomy. The branch is not releasable until Section 8 restores the "exclusion is never silent" rule.

### Data-shape planning

- No schema change. `AvailableDefinitions` is derived state, recorded in the reducer section.

### Canonical fixtures

- Hook tests use canonical `medium` class documents from `tests/__mocks__/data/synthetic-analysis/medium`; no generator work.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts
- @docs/developer/frontend/frontend-react-query-and-prefetch.md
- @docs/developer/frontend/frontend-testing.md

Implementation mandatory docs:

- @SPEC.md
- @docs/developer/frontend/frontend-architecture.md
- @docs/developer/frontend/frontend-react-query-and-prefetch.md
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @docs/developer/frontend/frontend-architecture.md

### Shared helper plan

1. Helper: `useHeatmapsClassQueries`
   - Decision: `new` (extraction from `useHeatmapsPageData`)
   - Owning path: `src/frontend/src/features/taskHeatmap/useHeatmapsClassQueries.ts`
   - Call-site rationale: keeps the facade below the warn and gives the query seam its own spec.
   - Canonical doc target: `docs/developer/frontend/data-analysis-architecture.md`
   - Planned doc status: `Not implemented`

### Acceptance criteria

- `useHeatmapsClassQueries` owns one `useQueries` entry per selected class and exposes loaded/failed sets.
- Options union across loaded selected classes; removing a class removes its options.
- Deferred `classIds` lags: a newly added class's document loads but is not analysed until the deferred array catches up (single-class invocation until Section 4).
- Options exclude a class that is still loading.
- A cached-data refetch rejection keeps the class loaded and prunes nothing.
- The dependent reason switches to `No class data available` once every selected class has settled as failed with no cached document; the reason text remains `Loading class data` while any selected class is unsettled.
- Selection expansion now covers every loaded selected class, replacing Section 2's single-class restriction.
- The facade exposes `classDocuments`, `loadedClassIds`, `failedClassIds` and `deferredClassIds` in selected-class order.

### Required test cases (Red first)

Frontend tests:

`useHeatmapsClassQueries.spec.tsx`:

1. Two selected classes issue two `getABClass` queries and one removal cancels only that query.
2. Topic/definition options union across class-1 and class-2 of the `medium` profile.
3. Options exclude a class that is still loading.
4. Refresh rejection with retained data leaves the class in the loaded set and dispatches no prune; a data-less rejection removes it.

`useHeatmapsPageData.spec.ts`:

5. Both selected classes' documents are loaded (Section 2's transitional test deleted).
6. All selected classes settled failed with no document → reason reads `No class data available`; one cached document keeps the controls enabled with no unavailable reason.
7. Selected definitions expand to instances in both loaded classes, ordered by definition then class assignment order.
8. The facade lists loaded documents in selected-class order, puts a failed class only in `failedClassIds`, and reports the deferred set separately.
9. Existing single-class hook behaviours still pass after the split.

`useHeatmapsPageData.deferredSelection.spec.ts`:

10. Deferred selection: a newly added class is not analysed until the deferred array catches up.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/useHeatmapsClassQueries.spec.tsx src/frontend/src/features/taskHeatmap/useHeatmapsPageData.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.deferredSelection.spec.ts src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.spec.tsx`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- LOC check: facade and sub-hooks each below 500.

### Existing-suite migration (red phase)

Removing `classFullQuery` and adding the facade fields breaks the surface fixtures, so they move in this section:

- `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` (`makePageData` overrides, including the `classFullQuery` fixture);
- `HeatmapBuilderSurface.spec.tsx` call-sites that pass `classFullQuery`.

### Optional `@remarks` JSDoc follow-through

- Record why the query seam is split out and how `isPending` differs from `isFetching` for the loaded set.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 4 — Per-class analysis pipeline and failure taxonomy

### Objective

Run shape → `analyse()` → adapter per loaded selected class, skip zero-instance classes, and classify `load` / `analysis` / `projection` exclusions.

### Constraints

- One-class `classes` array and one-class `classIds` filter per call.
- Zero-instance classes are not analysed and form no post-analysis context.
- Failures are structured per class; never throw away successful classes.
- Keep `logPipelineError` dedupe semantics.
- Split `useHeatmapsAnalysis.ts` out of `useHeatmapsPageData.ts` here, where per-class invocation lands; it exposes the analysed-class entries (`{ classFull, averagingResult }` per class, in selected-class order, excluding zero-instance and failed classes) that Section 9's page wrapper consumes.
- **Transitional render rule (pinned).** With per-class analysis landing before the multi-class merge, the facade renders only the first analysed class's projections through the existing single-class merge. Section 5 removes this clamp; record it as temporary so no section depends on it.

### Data-shape planning

- Per-class result type is local TypeScript; document it in `data-analysis-architecture.md` during docs sync. No Zod change.
- The analysed-class entry list is the seam between this pipeline and the page post-analysis wrapper; record it in `data-analysis-architecture.md` in the same sync.

### Canonical fixtures

- `medium` classes; a boundary fixture for an analyser throw and a projection throw.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts
- @src/frontend/src/services/dataAnalysis/dataAnalysisService.ts

Implementation mandatory docs:

- @SPEC.md
- @docs/developer/frontend/data-analysis-architecture.md
- @src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @docs/developer/frontend/data-analysis-architecture.md

### Shared helper plan

1. Helper: `useHeatmapsAnalysis`
   - Decision: `new` (extraction from `useHeatmapsPageData`)
   - Owning path: `src/frontend/src/features/taskHeatmap/useHeatmapsAnalysis.ts`
   - Call-site rationale: keeps the facade below the warn and gives the analysis seam its own spec at the point per-class invocation lands.
   - Canonical doc target: `docs/developer/frontend/data-analysis-architecture.md`
   - Planned doc status: `Not implemented`
2. Helper: `logPipelineError` and the existing analyser/adapter helpers
   - Decision: `reuse`
   - Owning path: existing modules, unchanged
   - Call-site rationale: per-class calls reuse the same adapters and dedupe semantics.
   - Canonical doc target: none
   - Planned doc status: not applicable

### Acceptance criteria

- A loaded class with selected instances produces one per-class result.
- A zero-instance class produces no result, no error and no context.
- `analyse()` throw and adapter throw are reported as `analysis` and `projection` respectively.
- A healthy class survives another class's failure.
- A class whose read rejects is a `load` exclusion even if the query cache still holds its document from an earlier wave; only that wave's successful projections reach the merge.
- `useHeatmapsAnalysis` exposes one `{ classFull, averagingResult }` entry per analysed class in selected-class order.

### Required test cases (Red first)

Frontend tests:

1. Two classes each shaped to their own instances and analysed once each.
2. Zero-instance class skipped entirely (no `analyse()` call).
3. Analyser throw → `analysis` exclusion; other class still returns a result.
4. Adapter throw → `projection` exclusion.
5. Stale loaded class outside the deferred set is not analysed.
6. Read rejection with retained cache data → `load` exclusion and no result for that class.
7. Analysed-class entries are in selected-class order and omit excluded classes.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/heatmapsPipeline.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsAnalysis.spec.tsx src/frontend/src/features/taskHeatmap/useHeatmapsPageData.spec.ts`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- LOC check: facade and `useHeatmapsAnalysis.ts` each below 500.

### Optional `@remarks` JSDoc follow-through

- Explain the per-class/global split and why zero-instance classes are skipped.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 5 — Multi-class merge and merged result contract

### Objective

Merge per-class projections into the multi-class `MergedHeatmapResult` with instance-level `sourceAssignments`, deduplicated task columns, expanded row cells and class ordering.

### Constraints

- Replace the merged shape (remove top-level `classId`/`className`); no production consumer reads them.
- `sourceAssignments` stays instance-level with `classId`; ordering is class → definition selection order → class assignment order.
- Deduplicate `taskColumns` by `taskKey`; expand every row's cells to the merged column list.
- Rows ordered class name → `compareStudentNames` → `studentId`; `className` via `resolveClassDisplayName`.
- `selectedClassCount` records the number of classes selected when the result was built, including excluded and zero-instance classes.
- Delete Section 4's temporary single-class render clamp once the multi-class merge is in place.

### Data-shape planning

- Update `@docs/developer/data-shapes/frontend-data-analysis-response.md` multi-class merged view model: remove `Not implemented` when delivered, keep the shape accurate, and record `selectedClassCount` separately from `classIds`.

### Canonical fixtures

- `medium` profile: four classes, shared definitions, repeated definitions in class-0/class-2 and class-1/class-3, one null class name.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.ts
- @src/frontend/src/features/taskHeatmap/taskHeatmapTableColumns.tsx

Implementation mandatory docs:

- @SPEC.md
- @docs/developer/data-shapes/frontend-data-analysis-response.md
- @src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @docs/developer/data-shapes/frontend-data-analysis-response.md

### Shared helper plan

1. Helper: multi-class merge (`mergeClassHeatmaps` or equivalent)
   - Decision: `new`
   - Owning path: `src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.multiClass.ts`
   - Call-site rationale: keeps `heatmapAdapter.merged.ts` below the split target and isolates merge rules.
   - Canonical doc target: `frontend-data-analysis-response.md`
   - Planned doc status: `Not implemented`

### Acceptance criteria

- One row per `(classId, studentId)` with `rowKey = classId::studentId`.
- Repeated `studentId` across classes yields two rows.
- Shared definition yields one column set and two source-assignment entries.
- `classIds` lists contributing classes in selection order.
- `selectedClassCount` equals the number of classes selected when the result was built, including zero-instance and excluded classes; it is distinct from `classIds.length`.
- Single-class output renders identically, including `buildAdaptiveTierGroups` behaviour.

### Required test cases (Red first)

Frontend tests:

1. Two classes merge to ordered rows and `classIds` with both IDs.
2. Same student ID in both classes produces distinct row keys and cells.
3. Shared definition dedupes columns by `taskKey` and keeps two source entries.
4. Column union expands a class's short cells with not-attempted metrics.
5. Null class name resolves to `(unnamed class)` and sorts accordingly.
6. Single-class merge reproduces today's tier grouping and order.
7. Two selected classes with one zero-instance class: `selectedClassCount` is 2 while `classIds` holds the one contributing class.

### Section checks

- `npm run test:frontend -- src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.spec.ts src/frontend/src/services/dataAnalysis/heatmapAdapter.merged.contribution.spec.ts`
- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/TaskHeatmapTable.merged.spec.tsx src/frontend/src/features/taskHeatmap/TaskHeatmapTable.baseline.spec.tsx src/frontend/src/features/taskHeatmap/TaskHeatmapTable.zeroWeight.spec.tsx`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- Data-shape entry updated.

### Existing-suite migration (red phase)

Removing the top-level `classId`/`className` breaks typed result fixtures, so they move in this section:

- `src/frontend/src/test/dataAnalysis/heatmapFixtures.ts` (`createHeatmapMergedResult`);
- `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` (`buildMergedResult`);
- the local result builders in `TaskHeatmapTable.merged.spec.tsx`, `TaskHeatmapTable.baseline.spec.tsx` and `TaskHeatmapTable.zeroWeight.spec.tsx`.

### Optional `@remarks` JSDoc follow-through

- Explain instance-level `sourceAssignments` and why dedupe would break adaptive tiers.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 6 — Class-aware preview pipeline

### Objective

Make preview inputs, lookups and status class-aware: `AssignmentPreviewInput` gains `classId`/`definitionKey`, lookups key on row identity, status aggregates with `error > loading > ready`.

### Constraints

- Embedded path keeps `studentId` lookups via `record.rowKey ?? record.studentId`.
- One preview query per `(classId, assignmentId)` instance.
- Column status precedence: error, then loading, then ready.
- Merged assembly owns `rowKey` → `(classId, studentId)` translation.

### Data-shape planning

- Update the row-keyed preview lookup planned entry in `frontend-data-analysis-response.md`.

### Canonical fixtures

- `medium` assignment payloads; a failure fixture for one class instance.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts
- @src/frontend/src/features/taskHeatmap/assembleMergedPreviewData.ts
- @src/frontend/src/features/taskHeatmap/heatmapsPreviewQueries.ts

Implementation mandatory docs:

- @SPEC.md
- @docs/developer/data-shapes/frontend-data-analysis-response.md
- @src/frontend/src/features/taskHeatmap/assembleMergedPreviewData.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts

### Shared helper plan

- None new. Extend the existing preview builders in place.

### Acceptance criteria

- Lookup builder accepts a key selector; merged lookups use `rowKey`.
- Same student ID in two classes resolves each class's own preview.
- Column status shows error if any instance failed, otherwise loading if any is pending.
- Preview queries issue once per class instance, not once per definition.

### Required test cases (Red first)

Frontend tests:

`buildCellPreviewLookup.spec.ts` and its content/errors/indexing/parity/sourceLink siblings:

1. `buildCellPreviewLookup` keyed by custom key produces two independent rows for one student ID.
2. Merged assembly maps `rowKey` to the correct class instance.
3. Status precedence: error beats loading; loading beats ready.
4. Embedded `studentId` lookup behaviour unchanged.

`heatmapsPreviewQueries.spec.ts`:

5. Preview inputs pair by `(classId, assignmentId)`; a shared definition across two classes yields two queries and a class-aware lookup.

`assembleMergedPreviewData.spec.ts`:

6. Preview query count for a shared definition across two classes is two.
7. Row-key translation feeds the merged lookup, not the raw `studentId`.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.spec.ts src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.content.spec.ts src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.errors.spec.ts src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.indexing.spec.ts src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.parity.spec.ts src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.sourceLink.spec.ts src/frontend/src/features/taskHeatmap/heatmapsPreviewQueries.spec.ts src/frontend/src/features/taskHeatmap/assembleMergedPreviewData.spec.ts src/frontend/src/features/taskHeatmap/assembleMergedPreviewData.errors.spec.ts`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- Data-shape entry updated.

### Existing-suite migration (red phase)

The key selector is a required parameter, so every caller moves in this section:

- the six `buildCellPreviewLookup.*.spec.ts` suites above;
- `src/frontend/src/test/taskHeatmap/previewFixtures.ts`;
- the production callers `TaskHeatmapPage.tsx` and `heatmapsPreviewQueries.ts`.

### Optional `@remarks` JSDoc follow-through

- Explain the row-key seam and why the builder takes a key selector.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 7 — Table: Class column, row identity and ordering

### Objective

Render the conditional fixed Class column, switch `rowKey` to `record.rowKey ?? record.studentId`, apply class-aware ordering, and keep pagination and filters intact.

### Constraints

- Class column built in `features/shared/classHeatmapColumns.tsx`, not `taskHeatmapTableColumns.tsx`.
- Class column visible only when `selectedClassCount > 1`; first fixed column before Forename. It stays visible when only one selected class contributes rows.
- No `defaultSortOrder`; sorter ties on `classId` then `studentId`.
- Pre-sort with `compareStudentNames` only when rows carry no `classId`.
- Add `APP_COL_WIDTH_CLASS = 160` beside existing column-width tokens.

### Data-shape planning

- `TaskHeatmapRow` gains optional `rowKey`/`classId`; `TaskHeatmapData` gains optional `selectedClassCount`. The table reads `selectedClassCount`, never `classIds.length`. Update the data-shape doc entry.

### Canonical fixtures

- `medium` merged results; a local boundary fixture for the shared-`studentId` collision.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/TaskHeatmapTable.tsx
- @src/frontend/src/features/shared/studentNameTableColumns.tsx
- @src/frontend/src/features/taskHeatmap/taskHeatmapTableColumns.tsx

Implementation mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md
- @src/frontend/src/features/taskHeatmap/TaskHeatmapTable.tsx

Code Reviewer mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/TaskHeatmapTable.tsx

### Shared helper plan

1. Helper: Class column builder
   - Decision: `new`
   - Owning path: `src/frontend/src/features/shared/classHeatmapColumns.tsx`
   - Call-site rationale: `taskHeatmapTableColumns.tsx` is already at 464 lines and the column is only needed by this table.
   - Canonical doc target: `frontend-shared-helpers-and-abstraction-standards.md`
   - Planned doc status: `Not implemented`
2. Helper: `APP_COL_WIDTH_CLASS`
   - Decision: `new`
   - Owning path: `src/frontend/src/theme/spacing.ts`
   - Call-site rationale: column widths are tokenised; no Class token exists.
   - Canonical doc target: `frontend-spacing-and-padding-standards.md`
   - Planned doc status: `Not implemented`

### Acceptance criteria

- Two contributing classes show the Class column first and fixed; one class does not render it; two selected classes still show it when only one contributes rows.
- Duplicate student IDs render as separate rows with independent previews.
- Ordering is class → student name → `studentId`; header click sorts by class name with ties.
- Pagination and score-range filters behave as today.

### Required test cases (Red first)

Frontend tests:

1. Class column absent for one class, present and first for two.
2. Two selected classes with one zero-instance class still show the Class column and only the contributing class's rows.
3. `rowKey` is `classId::studentId`; duplicate student IDs yield two rows.
4. Row order groups classes and orders students by name.
5. Class sorter ties resolve by `classId` then `studentId`.
6. Filters and pagination unchanged.
7. Embedded table path renders as before.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/TaskHeatmapTable.spec.tsx src/frontend/src/features/taskHeatmap/TaskHeatmapTable.merged.spec.tsx`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- LOC check: `taskHeatmapTableColumns.tsx` ends around 474, below the 500 warn; `classHeatmapColumns.tsx` stays below 100.

### Optional `@remarks` JSDoc follow-through

- Explain the conditional row key and why the Class column is not in the shared column module.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 8 — Surface states, notification and summary gating

### Objective

Deliver the partial-class notification, the all-classes-failed blocking mapping, the multi-class summary gate and selector state rules.

### Constraints

- Sticky `notification.warning` via `App.useApp()`: `duration: 0`, `closable`, `role: 'status'`, set-keyed; destroy the old key on set change.
- Re-evaluate the failed set on every settlement wave, including a manual Refresh that leaves the surface `ready`; never publish while any class is pending.
- **Pending** = a selected class query with no data (`isPending`), not refetch-in-flight (`isFetching`). That distinction is what keeps a manual Refresh out of `loading`.
- Blocking with class documents loaded: option content follows `assignmentDefinitionPartials`' presence, not the blocking reason, and only once at least one class document is loaded (the loaded-set rule still governs disabled/enabled while zero are loaded). `null` → empty options with existing `notFoundContent`; non-null (merge/preview failure, untrustworthy dataset, dataset refetch error with cached data) → populated options. Only the content region blocks. A warm-up `classPartials` failure does not block; Classes stays enabled with no options (pre-existing, preserved).
- `No class data available` applies only when every selected class has settled as failed **with no cached document**.
- `pruneToAvailable` keys on data presence: a class with a cached document is still in the loaded set even if its refetch rejected.
- Refetch rejection on an already-loaded class: rows drop for that wave and it joins the notice as a `load` failure, but availability is unchanged so nothing is pruned.
- Summary and Class column both key on the **selected** class count; the table reads `selectedClassCount`, never `classIds.length`.
- `useHeatmapSelectionSummary` keeps its `(classFull, partials, heatmap, isReady)` signature but its single-assignment decision moves to instance level (`definitionKey`) and the summary notice splits into two variants: one when the class has more than one definition, one when a single definition repeats across assignments. Called only for one selected class.
- New `HeatmapsPageError` variant `allClassesFailed` → warning, retryable; new `heatmapAssemblyError` for a global merge/preview-assembly throw → warning, retryable. Both need `HEATMAPS_BLOCKING_CONFIG` entries in the same edit (total record lookup, no fallback), so the union extension and the config record change together. `adapterError` keeps `retryable: false`; on this surface it now only covers a single class's projection failure.
- Remove Section 3's interim single-class surface-state and summary calls: the surface-state derivation takes the multi-class inputs and the summary hook is called only when exactly one class is selected, using `classDocuments[0].classFull`.
- Copy ownership is limited to this section's rows in the copy-ownership map, which includes correcting the unrendered `pageContent.heatmaps.summary` string and the `noClassEmpty` copy (no behaviour change; confirm nothing renders the summary string).

### Data-shape planning

- No schema change. `HeatmapsPageError` union extension is documented in `data-analysis-architecture.md`.

### Canonical fixtures

- `medium` classes with one forced load failure; a local fixture for all-failed.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx
- @src/frontend/src/features/taskHeatmap/heatmapsSurfaceState.ts
- @src/frontend/src/features/taskHeatmap/useHeatmapSelectionSummary.ts
- @src/frontend/src/hooks/postAnalysisFeedback.ts
- @src/frontend/src/pages/pageContent.ts

Implementation mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @docs/developer/frontend/frontend-logging-and-error-handling.md
- @docs/developer/frontend/frontend-loading-and-width-standards.md
- @src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx
- @src/frontend/src/features/taskHeatmap/useHeatmapSelectionSummary.ts

Code Reviewer mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @src/frontend/src/features/taskHeatmap/heatmapsSurfaceState.ts

### Shared helper plan

1. Helper: `PartialClassNoticeOwner`
   - Decision: `new`
   - Owning path: `src/frontend/src/features/taskHeatmap/partialClassNotice.ts`
   - Call-site rationale: Heatmaps-only notice copy and failed-set identity; mirrors `PostAnalysisFeedback`'s mount/dismissal contract without widening a class typed to `PostAnalysisTaskOutcome`.
   - Canonical doc target: `frontend-shared-helpers-and-abstraction-standards.md`
   - Planned doc status: `Not implemented`

`SelectAllDropdownHeader` and the notification host are reused; no other new helper.

### Acceptance criteria

- One class failing yields a table from the successful classes plus a sticky notice naming the failed class.
- All failing yields the blocking `Result` with retry, no notice.
- Notice re-issues on set change only; dismissal memory clears on change.
- Entering blocking or an empty excluded set destroys the outstanding notice without opening a new one; re-loading after a class add/remove destroys it immediately.
- Summary absent for two selected classes even when only one contributed.
- With no class selected the empty state shows the plural `noClassEmpty` copy.
- Copy rows owned by this section (see the copy-ownership map) match the spec exactly, and reason nodes follow the layout spec.

### Required test cases (Red first)

Frontend tests:

1. Partial success renders rows plus one notification naming the failed class.
2. All failed renders blocking `Result` with `allClassesFailed` and retry.
3. Notification key changes with the failed set and the old notice is destroyed.
4. Notification not raised while any class is pending.
5. Manual Refresh that fixes the failed class destroys the notice; a refresh that keeps it updates in place.
6. Summary gating: 2 selected → absent; 1 selected → present; 2 selected with 1 failed → absent.
7. Selector states across none/loading/settled-failed; an enabled control has no `aria-describedby` reason node.
8. Notice owner: dismissal survives re-render, is cleared on set change, and destroys only owned keys.
9. Manual Refresh on already-loaded classes keeps the surface `ready` (no skeleton) and the table rendered.
10. Blocking with loaded class documents: definition partials `null` leaves Topics/Assignments empty; non-null (merge/preview failure, untrustworthy dataset, dataset refetch error with cached data) leaves them populated.
11. Refresh refetch rejection on an already-loaded class drops its rows, names it in the notice and prunes nothing.
12. Single selected class: rejected read → `classQueryError`, analyser throw → `analyserError`, adapter throw → `adapterError`, no notice.
13. Global merge or preview-assembly throw → `heatmapAssemblyError`, retryable Result; `adapterError` stays non-retryable.
14. Summary notice, one class with more than one definition → the multiple-definitions copy variant.
15. Summary notice, one class with a single definition repeated across instances → the repeated-instance copy variant.
16. The `useHeatmapSelectionSummary` decision keys on distinct `definitionKey` values, not `sourceAssignments.length`.
17. `heatmapsSurfaceState`: two selected classes with one failed yields the partial state naming it; all failed yields `allClassesFailed`; a global merge/preview throw yields `heatmapAssemblyError`; a single-class failure keeps today's variants.

### Section checks

- `npm run test:frontend -- src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.spec.tsx src/frontend/src/features/taskHeatmap/heatmapsSurfaceState.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapSelectionSummary.spec.ts`
- `npm run lint:frontend:check`
- `npm run typecheck:all`

### Optional `@remarks` JSDoc follow-through

- Explain why the notice is set-keyed and only raised after settle.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 9 — Multi-context post-analysis lifecycle

### Objective

Extend the shared post-analysis lifecycle to process one context per analysed class while keeping the class-page caller behaviour identical.

### Constraints

- `usePostAnalysisTasks` keeps its current 3-argument signature and flat `{ outcomes }` return; existing tests stay unedited.
- New `usePostAnalysisTasksForClasses(contexts, committedClassIds, tasks)` returns `{ outcomesByClassId }` and acquires `queryClient`/`notification` internally.
- Both hooks share one session; the owner gains `attachAll` processing entries sequentially.
- `PostAnalysisFeedback.navigate` set-aware; notice key includes `classId`.
- `usePagePostAnalysisTasks` unchanged; new `usePagePostAnalysisTasksForClasses(status, analysedClasses, assignmentDefinitionPartials, selectedClassIds)` takes `ReadonlyArray<{ classFull, averagingResult }>` in selected-class order, builds one context per entry when `status === 'ready'`, and returns `void` like the single wrapper.
- The Heatmaps call site switches to the new wrapper in this section: `useHeatmapsPageData` passes the analysed-class entries exposed by `useHeatmapsAnalysis` (Section 4) and the committed `classIds`, and no longer calls the single-class wrapper. Zero-instance and failed classes are excluded upstream by that entry list.
- Class-page behaviour and tests unchanged.
- Metadata writes keep the queued `classesBulkMutation` lane.

### Data-shape planning

- Update the multi-class page lifecycle planned entry in `frontend-data-analysis-response.md`.

### Canonical fixtures

- Canonical `small`/`medium` classes for context construction; existing post-analysis test helpers.

### Delegation mandatory reads

Testing Specialist mandatory docs:

- @SPEC.md
- @src/frontend/src/hooks/usePostAnalysisTasks.ts
- @src/frontend/src/hooks/postAnalysisFeedback.ts
- @src/frontend/src/hooks/usePagePostAnalysisTasks.ts
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts
- @src/frontend/src/features/taskHeatmap/HeatmapBuilderSurface.tsx

Implementation mandatory docs:

- @SPEC.md
- @docs/developer/data-shapes/frontend-data-analysis-response.md
- @docs/developer/frontend/data-analysis-architecture.md
- @src/frontend/src/hooks/usePostAnalysisTasks.ts
- @src/frontend/src/features/taskHeatmap/useHeatmapsPageData.ts

Code Reviewer mandatory docs:

- @SPEC.md
- @docs/developer/data-shapes/frontend-data-analysis-response.md
- @src/frontend/src/hooks/usePostAnalysisTasks.ts

### Shared helper plan

1. Helper: `usePostAnalysisTasksForClasses`
   - Decision: `new`
   - Owning path: `src/frontend/src/hooks/usePostAnalysisTasksForClasses.ts`
   - Call-site rationale: one hook call for N contexts without changing the single-context public API; rules of hooks forbid per-class calls.
   - Canonical doc target: `frontend-shared-helpers-and-abstraction-standards.md`
   - Planned doc status: `Not implemented`
2. Helper: `PostAnalysisFeedback` set-aware navigate
   - Decision: `extend`
   - Owning path: `src/frontend/src/hooks/postAnalysisFeedback.ts`
   - Call-site rationale: per-class notice lifetime shared by both surfaces.
   - Canonical doc target: `frontend-data-analysis-response.md`
   - Planned doc status: `Not implemented`

### Acceptance criteria

- N contexts produce N sequential task sequences in array order.
- Removing class A clears only A's notices.
- A failed refresh for one class does not stop the others.
- Class page renders and behaves exactly as before.
- Zero-instance class forms no context.
- The Heatmaps surface passes one context per analysed class in selected-class order, gated on `status === 'ready'`.

### Required test cases (Red first)

Frontend tests:

1. Two contexts run sequentially; second starts after the first settles (`concurrent` bounded to one).
2. Per-class notice keys: A's warning survives B's failure and vice versa.
3. Removing A destroys A's notices only.
4. Zero-instance class produces no context.
5. Single-context `usePostAnalysisTasks` tests pass unedited; class-page suite unaffected.
6. Metadata writes still reserve `classesBulkMutation`.
7. Heatmaps call site: two analysed classes produce two contexts in selected-class order; a zero-instance and a failed class produce none; nothing is dispatched while `status !== 'ready'`.
8. De-selecting a class destroys only that class's post-analysis notices.

### Section checks

- `npm run test:frontend -- src/frontend/src/hooks/usePostAnalysisTasks.activeQueries.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.extensions.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.feedback.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.feedbackCleanup.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.invalidation.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.lifecycle.spec.tsx src/frontend/src/hooks/usePostAnalysisTasks.state.spec.tsx src/frontend/src/hooks/usePagePostAnalysisTasks.spec.tsx src/frontend/src/features/taskHeatmap/useHeatmapsPageData.spec.ts src/frontend/src/features/taskHeatmap/useHeatmapsPageData.postAnalysis.spec.ts`
- `npm run test:frontend -- src/frontend/src/features/classPage`
- `npm run lint:frontend:check`
- `npm run typecheck:all`
- Data-shape entry updated.

### Optional `@remarks` JSDoc follow-through

- Explain the delegation shape and hooks-rule constraint.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Section 10 — Browser end-to-end coverage

### Objective

Add the multi-class browser journeys. Section 2 already updated the existing Heatmaps specs for the new control and renamed copy; this section adds coverage only.

### Constraints

- Delegate to `Playwright`.
- Heatmap journeys use hand-built payloads in `src/frontend/e2e-tests/helpers/task-heatmap-fixtures.ts`, which read canonical artifact bodies from the `small` corpus; no synthetic corpus generation is needed.
- Extend `createHeatmapScenario` in `src/frontend/e2e-tests/helpers/task-heatmap-end-to-end-helpers.ts` (and the second class document builder in `src/frontend/e2e-tests/helpers/task-heatmap-class-fixtures.ts`) first: today it returns one class partial and one global failure flag, and serves `getABClass` from a single sequential queue. It must support a second class partial, per-class `getABClass` responses/failure, and StrictMode-safe interleaving before any multi-class journey can be written.
- No assertion on queued-lane serialisation in the browser; assert the user-visible proxy only.
- Keep the single-class journey layout assertions updated in Section 2.
- Do not re-edit the copy assertions Section 2 owns.

### Canonical fixtures

- Hand-built `task-heatmap-fixtures.ts` payloads (canonical bodies sourced from the `small` corpus) for two classes sharing a definition and for one failing class; the `small` profile also serves the post-analysis metadata journey. Extend the fixtures as part of this section; no synthetic corpus generation.

### Delegation mandatory reads

Playwright mandatory docs:

- @SPEC.md
- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @docs/developer/frontend/frontend-playwright-e2e.md
- @src/frontend/e2e-tests/heatmaps.spec.ts
- @src/frontend/e2e-tests/helpers/task-heatmap-end-to-end-helpers.ts
- @src/frontend/e2e-tests/helpers/task-heatmap-class-fixtures.ts
- @src/frontend/e2e-tests/helpers/task-heatmap-fixtures.ts

Code Reviewer mandatory docs:

- @MULTI_CLASS_HEATMAP_LAYOUT.md
- @docs/developer/frontend/frontend-playwright-e2e.md
- @src/frontend/e2e-tests/heatmaps.spec.ts
- @src/frontend/e2e-tests/heatmaps-layout.spec.ts

### Acceptance criteria

- Two classes selected shows both row sets and the Class column.
- De-selecting one class removes its rows.
- Shared definition appears once in Assignments.
- Partial failure shows the sticky notice and keeps the successful class.
- All failing shows the blocking result.
- Summary absent for multi-class, unchanged for one class.

### Required test cases (Red first)

Browser tests:

1. Harness: the extended `createHeatmapScenario` returns two class partials, per-class `getABClass` outcomes and one forced failure without interleaving flakiness.
2. Select two classes → Class column, both class groups.
3. De-select one → its rows disappear, column hides.
4. Shared definition single option.
5. Partial failure → notice plus successful rows.
6. All failed → blocking result.
7. Summary gating across single/multi.

### Section checks

- `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps.spec.ts`
- `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps-layout.spec.ts`

### Optional `@remarks` JSDoc follow-through

- None.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**
- **Follow-up implications for later sections:**

---

## Regression and contract hardening

### Objective

Prove the embedded class-page heatmap and existing single-class journeys are unchanged, and that no backend coupling was introduced.

### Constraints

- Prefer focused runs before the full gate.
- Treat a change in the embedded class-page rendered output as a regression.

### Acceptance criteria

- Full frontend unit suite passes.
- Embedded class-page heatmap specs unchanged and green.
- Frontend lint and typecheck pass.
- No backend suite changes required; analysis-related backend suites still green if touched indirectly.

### Required test cases/checks

1. `npm run test:frontend`
2. `npm run test:backend -- src/backend/Services/AssessmentService` (sanity, if the backend suite includes analysis paths)
3. `npm run lint:frontend:check`
4. `npm run typecheck:all`
5. `npm run run-all-checks`

### Section checks

- All commands above green.
- No production file exceeds the 550-line hard trigger.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**

---

## Documentation and rollout notes

### Objective

Align canonical docs, the teacher how-to and the data-shape contract with the delivered behaviour.

### Constraints

- Only touch documents affected by this feature.
- Remove every `Not implemented` marker that has been delivered; keep any that remain pending with a reason.

### Required checks

1. `docs/developer/data-shapes/frontend-data-analysis-response.md`: merged view model, row-key preview lookup, multi-class lifecycle markers removed or accurate.
2. `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`: class display helper, Class column module, selection cascade, multi-context hook entries reconciled.
3. `docs/developer/frontend/data-analysis-architecture.md`: per-class pipeline, failure taxonomy, per-class refresh.
4. `docs/developer/frontend/frontend-spacing-and-padding-standards.md`: `APP_COL_WIDTH_CLASS` token.
5. `docs/howTos/view-results/index.md`: owned by the teacher-tutorials section below, because the screenshot must be re-captured; do not edit it twice.
6. `docs/developer/data-shapes/INDEX.md`: unchanged because no new contract document is added.

### Optional `@remarks` JSDoc review

- Confirm the non-restoring cascade, instance-level `sourceAssignments`, zero-instance skip and per-class feedback identity are documented in code where non-obvious.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**

---

## Optional — Teacher tutorials and explainers

### Objective

- Update the existing view-results how-to (`docs/howTos/view-results/index.md`) for multi-class selection once the UI has settled.

### Constraints

- Final work in the round, after regression and documentation.
- Extend the existing how-to; do not create a rival document.
- Follow `docs/developer/teacher-documentation-workflow.md` for the trigger, doc action, screenshot briefing, image placement and link rules.

### Delegation mandatory reads

Docs agent mandatory docs:

- @docs/developer/teacher-documentation-workflow.md
- @docs/developer/documentation-style-guide.md
- @docs/howTos/index.md
- @docs/howTos/view-results/index.md

Playwright agent mandatory docs:

- @docs/developer/teacher-documentation-workflow.md
- @docs/developer/frontend/frontend-playwright-e2e.md

### Acceptance criteria

- The Heatmaps paragraph describes selecting one or more classes, and that a shared assignment definition appears once.
- A short addition covers the Class column when more than one class is selected.
- The screenshot shows the final Classes control with the plural placeholder.
- The how-to index, `docs/README.md`, `mkdocs.yml` and any UI link resolve.

### Required checks

1. Re-capture `docs/howTos/view-results/images/view-results-heatmap-builder.png` after the copy and control changes land, with the Classes control visible and no class selected.
2. Replace "Choose a class to begin." with wording that covers one or more classes.
3. Update the screenshot alt text to match.
4. Confirm image placement beside the revised paragraph and that no other tutorial references the singular placeholder.

### Implementation notes / deviations / follow-up

- **Implementation notes:**
- **Deviations from plan:**

---

## Suggested implementation order

1. Section 1 — shared class display helper (pure, no consumers).
2. Section 2 — selection model, reducer and Classes control, with the pinned transitional first-class-only query rule.
3. Section 3 — per-class query orchestration, removing the transitional rule.
4. Section 4 — per-class pipeline, failure taxonomy and analysed-class entries.
5. Section 5 — merge.
6. Section 6 — previews.
7. Section 7 — table.
8. Section 8 — surface states, notification, summary gating and summary notice variants.
9. Section 9 — post-analysis lifecycle and Heatmaps call-site swap.
10. Section 10 — E2E multi-class journeys.
11. Regression and contract hardening.
12. Documentation and rollout.
13. Optional — teacher tutorials and explainers (re-capture the builder screenshot after the code settles).

---

## Deferred and Out-of-Scope Findings

| Finding  | Severity | Scope rationale | Evidence | Disposition | User decision |
| -------- | -------- | --------------- | -------- | ----------- | ------------- |
| None yet | —        | —               | —        | —           | —             |

Nitpicks log: `.opencode/scratchpad/<branch-slug>-deferred-findings.md` (created by the implementer when the first nitpick is deferred).

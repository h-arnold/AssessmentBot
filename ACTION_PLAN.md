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

**Status: complete.** Section checks passed: ten focused Vitest suites (112/112), `lint:frontend:check` clean, `typecheck:all` passing, LOC below the 500 warn; the final regression-gate re-run after the E2E rework had all 8 checks command-clean, with two E2E flakes accepted as tech debt (recorded in the deferred ledger).

**Outcome (compacted):** Delivered the three-key selection state (`classIds` / `topicKeys` / `definitionKeys`) with the non-restoring cascade and `pruneToAvailable` in `selectionCascade.ts`; the extracted `useHeatmapsSelectionModel.ts` (reducer wiring, option derivation, definition-to-instance expansion); the Classes multi-select in `HeatmapSelectionBar.tsx` (`controlName="classes"`, two-node reason structure); the `useHeatmapsPageData` and `HeatmapBuilderSurface.tsx` rewiring onto the new selection shape, including the one-selected-class title rule; and this section's copy rows plus the mirrored `CLASS_PLACEHOLDER` in `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts`, with suites bound to the removed `selectClass` / `classId` / `assignmentIds` selection shape migrated. The regression gate required two rounds of E2E repairs: the feedback, persistence and summary specs moved onto the Classes multi-select and the definition-based Assignments control, and `readSettledClosedOverflowWidth` was added as an export in `src/frontend/e2e-tests/helpers/task-preview-source-link-geometry.ts`. No persisted or transport shape changed.

**Retained for later sections:**

- Selection contract (the `selectionCascade.ts` module JSDoc is authoritative): a pure reducer over `SelectionState` with `AvailableDefinitions` supplied per action. `changeClassIds` returns the frozen `INITIAL_SELECTION_STATE` when emptied, otherwise prunes topics and definitions against the map; `changeTopics` treats zero topics as no constraint and never restores on widening; `changeDefinitions` replaces definitions only; `pruneToAvailable` runs the same prune without touching `classIds` and is dispatched only when the loaded set shrinks on a `load`-kind failure. Every prune is non-restoring; analysis and projection failures never shrink availability.
- `deriveHeatmapsSelectionOptions` (exported from `useHeatmapsSelectionModel.ts`) is the single option derivation for all three controls; the hook memoises its result and `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` calls it directly, so `HeatmapSelectionBar` only receives option lists as props. `expandDefinitionAssignmentIds` in the same module expands `definitionKeys` to instance assignment IDs in definition-selection order then `ClassFull.assignments` order, and already accepts every loaded class, so Section 3 can feed it all loaded classes without reshaping.
- Transitional rules, with removal points: (1) first-class-only fetch — `useHeatmapsPageData` fetches only `classIds[0]` (via `getFirstSelectedClassId`, for both the urgent and deferred selections) and derives `classFull` from it; removed by Section 3, which also deletes its test; (2) expansion restricted to the fetched class — removed by Section 3; (3) single-class render — `mergedResult` is still the existing single-class merge built from the fetched class, replaced by Section 5, which also removes Section 4's interim render clamp. The in-code `TRANSITIONAL` marker covers only (1) and does not name its removal point; (3) carries no in-code marker yet.
- Reason nodes keep the two-node structure in `HeatmapSelectionBar.tsx`: `DISABLED_REASON_ID` carries `selectionDisabledReason` (`Select at least one class first`) while no class is selected; `DEPENDENTS_REASON_ID` renders unconditionally, is empty and unreferenced in that state, and carries `selectionLoadingReason` (`Loading class data`) once a class is selected without its document. Section 3 switches that node to `selectionUnavailableReason` (`No class data available`) when every selected class has settled as failed with no cached document; that key does not exist in `pageContent.ts` yet. An enabled control references no reason node.
- Title rule in `HeatmapBuilderSurface.tsx`: the loaded class's name only when exactly one class is selected and its loaded document has a non-null `className`, otherwise `pageContent.heatmaps.heading`; Section 3's facade changes must keep this seam intact.
- Docs sync complete: `frontend-shared-helpers-and-abstraction-standards.md` now carries the delivered selection-reducer entry and the `SelectAllDropdownHeader` three-consumer entry, and `data-analysis-architecture.md` records the delivered selection seam while leaving only the later hook seams marked `Not implemented`.
- Deferred finding: the Classes control has no loading indicator and is never disabled during warm-up loading — see `## Deferred and Out-of-Scope Findings` below; changing `SelectAllDropdownHeader` for it needs a user decision.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated two existing documents with no new pages: `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md` (selection-reducer entry delivered; `SelectAllDropdownHeader` recorded as three-consumer) and `docs/developer/frontend/data-analysis-architecture.md` (selection seam delivered; `Not implemented` narrowed to the later hook seams). It also made comment-only JSDoc corrections in `selectionCascade.ts`, `useHeatmapsPageData.ts`, `HeatmapSelectionBar.tsx`, `SelectAllDropdownHeader.tsx` and four spec docblocks (stale red-phase narrative, dangling section references). Scoped lint and typecheck stayed clean and the ten focused suites remained 112/112 afterwards. Re-compacted after the post-E2E-rework regression gate: the status and outcome now record the final command-clean gate run and the two E2E repair rounds, review and LOC history was trimmed, and the deferred ledger (three rows) and every other section are unchanged. Final Section 2 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-08T16-13-30.826Z/` — all 8 checks command-clean (`frontend-e2e-check` exit 0: 355 expected, 0 unexpected, 1 flaky); the checker still counts the flaky attempt as one regression, which the user accepted as tech debt (see the ledger).
- **Deviations from plan:** Sub-agent delegations ran on `vibe-agent/zai-glm-5-3-flash` where the configured default model was unavailable (the Playwright model was approved by the user); handoffs used plain file paths instead of `@` mentions because the provider caps file mentions at 8 per prompt. Neither changed the delivered work. The docs sync also corrected the JSDoc of `SelectAllDropdownHeader.tsx`, a file outside the section's listed surface, because this section's third consumer made it stale; the change is comment-only and in scope as drift caused by the section.
- **Follow-up implications for later sections:** The in-code `TRANSITIONAL` marker covers only the first-class-only fetch and names no removal point; Section 3 should name it when removing the rule, and Section 5 should resolve the unmarked single-class render clamp. Section 3 owns switching `DEPENDENTS_REASON_ID` to `selectionUnavailableReason`. The deferred Classes loading-indicator finding awaits a user decision (see the ledger). The pre-commit hook warns that `useHeatmapsPageData.ts` is 505 lines (over the 500 warn); Section 3's planned `useHeatmapsClassQueries` split owns bringing it back under.
- **Commit record:** Section 2 committed and pushed on `feat/multi-class-analysis` as `11c59f78` — "feat(heatmaps): multi-class selection model and Classes control (Section 2)" (29 files, +2497/−1309); `git push` confirmed `65c03a29..11c59f78`. This plan-record update follows in a separate commit.

---

## Section 3 — Per-class query orchestration

**Status: complete.** Section checks passed: `src/features/taskHeatmap` 451/451 tests (52 files), `lint:frontend:check` 0 errors and 0 warnings, `typecheck:all` clean.

**Outcome (compacted):** Replaced the single class query with `useHeatmapsClassQueries` — one `useQueries` entry per selected class, keyed `queryKeys.abClass(classId)`, returning `queryResults` / `classDocuments` / `loadedClassIds` / `failedClassIds` / `isFetching` / `refetch` — extracted `useHeatmapsPageData.helpers.ts` when the 500-line gate forced the split, and added `selectionUnavailableReason` (`No class data available`) to `pageContent`.

**Retained for later sections:**

- Query-seam contract: `useHeatmapsClassQueries(classIds, onLoadedSetShrink)` returns `queryResults` / `classDocuments` / `loadedClassIds` / `failedClassIds` / `isFetching` / `refetch`. The loaded set includes cached data retained across a rejected refetch; `isPending` (no document) gates the loaded set and surface loading while `isFetching` is only the busy signal; `onLoadedSetShrink` fires once when a still-selected class settles with no document (first load or re-load, including a `null` resolution), never on a cached-refetch rejection or a de-selection.
- Facade contract: `classFullQuery` removed; pinned fields `classDocuments` (selected-class order, loaded only), `loadedClassIds`, `failedClassIds`, `deferredClassIds`; `classFull` is the first loaded document, a derivation never a second source of truth; all loaded classes feed the selection model and expansion.
- Pipeline gating: single-class invocation for the first deferred class until Section 4; the deferred class document is resolved by ID from the loaded documents (cached-class-switch pairing guard).
- Surface state: single-class inputs from the first selected class's query, with the pending input widened to any selected class ("no partial table while a class is pending"); `useHeatmapSelectionSummary` keeps its single-document call until Section 8.
- Reason node: `selectionUnavailableReason` (`No class data available`) added to `pageContent`; `HeatmapSelectionBar`'s `allSelectedClassesFailed` is a required boolean prop; the surface derives it as any class selected, none loaded, every selected class failed (the `loadedClassIds.length === 0` conjunct was dropped as implied by disjoint sets; the facade still exposes `loadedClassIds`).
- The prune wiring: facade passes a ref flag as `onLoadedSetShrink` (the selection model does not exist yet when the query seam is called), consumed by a no-dependency effect after the model, so the prune sees the shrunken availability map.
- Interim failure omission pinned: a failed selected class is excluded from merged rows with no notification and no blocking taxonomy until Section 8 restores "exclusion is never silent".
- Helper changes: `expandDefinitionPreviewInstances` added to `heatmapsPreviewQueries.ts`; `buildDisabledQueryOptions` deleted as production-dead (its docs reconciliation is the docs sync's job).
- Deferred: none for spec size. The three specs that the first gate flagged (deferred spec 541, surface spec 533, bar spec 506) were structurally decomposed: `HeatmapBuilderSurface.spec.tsx` 432 with `HeatmapBuilderSurface.dependentsReason.spec.tsx` (74) and `HeatmapBuilderSurface.liveStatus.spec.tsx` (85); `HeatmapSelectionBar.spec.tsx` 361 with `HeatmapSelectionBar.dependentsReason.spec.tsx` (145) and the shared `src/frontend/src/test/taskHeatmap/heatmapSelectionBarHarness.ts` (64); `useHeatmapsPageData.deferredSelection.spec.ts` 265 with `useHeatmapsPageData.deferredClassSelection.spec.ts` (179) and the shared `src/frontend/src/test/taskHeatmap/useHeatmapsPageDataDeferredHarness.ts` (230). Every moved test kept its full name; the total stayed 451.
- New/unplanned module `useHeatmapsPageData.helpers.ts` (decomposition forced by the 500-line gate, mirrors `useClassPageData.helpers.ts`; the green reviewer judged it justified).
- LOC: facade 489, class-query seam 143, helpers 105, preview queries 147, selection bar 288.
- Checks: 451/451 tests (52 files), lint:frontend:check 0 errors and 0 warnings, typecheck:all clean.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated three existing documents with no new pages: `data-analysis-architecture.md` (per-class query seam delivered, `Not implemented` narrowed to `useHeatmapsAnalysis`, helpers row added, expansion ordering corrected), `frontend-react-query-and-prefetch.md` (removed the stale `buildDisabledQueryOptions` mandate) and `frontend-shared-helpers-and-abstraction-standards.md` (register reconciled to `expandDefinitionPreviewInstances`; module attribution corrected). Plan compaction reduced the Section 3 body by about 94 lines while retaining the query, facade, gating, reason and deferral contracts; no other section changed. Final Section 3 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-08T22-05-37.209Z/` — GREEN, 8/8 checks passing, 0 regressions, 0 new failures.
- **Deviations from plan:** The plan's section-check command uses repo-root-relative Vitest filters (`src/frontend/src/...`), which match no files; package-relative filters were used, and the new sibling `useHeatmapsPageData.multiClass.spec.ts` (split from `useHeatmapsPageData.spec.ts` at the 550-line trigger) was added to the run. `useHeatmapsPageData.helpers.ts` is an unplanned decomposition module forced by the 500-line gate (mirrors `useClassPageData.helpers.ts`; the green reviewer judged it justified). Sub-agent delegations ran on `vibe-agent/zai-glm-5-3-flash` and handoffs used plain file paths instead of `@` mentions because the provider caps mentions per prompt. The first regression-gate run counted three max-lines lint regressions from this section's spec growth; they were resolved by structural spec decomposition (see the deferred entry above), not accepted as debt.
- **Follow-up implications for later sections:** Section 4 delivers the remaining `useHeatmapsAnalysis` entry. Section 8 restores the failure notification and the multi-class surface-state derivation; the docs' interim failure-omission sentence and the `Not implemented` blockquote must be revisited then. `pageContent.heatmaps.summary` and `noClassEmpty` remain singular copy owned by Section 8.
- **Commit record:** Section 3 committed and pushed on `feat/multi-class-analysis` as `571bbd2c` — "feat(heatmaps): per-class query orchestration (Section 3)" (30 files, +2284/−918); `git push` confirmed `4622a145..571bbd2c`. This plan-record update follows in a separate commit.

---

## Section 4 — Per-class analysis pipeline and failure taxonomy

**Status: complete.** Section checks passed: `src/features/taskHeatmap` 462/462 tests (59 files), `lint:frontend:check` 0 errors and 0 warnings, `typecheck:all` clean; red-phase and green-phase reviews returned PASS.

**Outcome (compacted):** Delivered the per-class analysis stage: `runHeatmapsClassPipeline` in `heatmapsPipeline.ts` (one shape → `analyse()` → merged-adapter pass per class, returning a per-class outcome instead of a positional tuple) and the extracted `useHeatmapsAnalysis.ts` (per-class staging over the deferred selection, classified `load` / `analysis` / `projection` exclusions, and the `analysedClasses` seam). The facade consumes the hook and keeps the transitional single-class render clamp, the interim single-class error scoping and the single-class post-analysis call. Per-class types are local TypeScript; no Zod or transport change. The planned `Not implemented` entry for `useHeatmapsAnalysis` in `data-analysis-architecture.md` is delivered; the doc-marker removal and the per-class-type/seam entries are owned by the docs sync. The section's `@remarks` follow-through (per-class/global split, zero-instance skip) is done in both modules' JSDoc.

**Retained for later sections:**

- Pipeline contract: `runHeatmapsClassPipeline(classFull, assignmentDefinitionPartials, selectedAssignmentIds)` in `src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts` returns `HeatmapsClassAnalysisOutcome`: `{ status: 'analysed', averagingResult, mergedResult }` | `{ status: 'skipped' }` | `{ status: 'excluded', kind: 'analysis' | 'projection', error }`. Each call shapes to its own class only — a one-class `classes` array under a one-class `classIds` filter in `'absolute'` mode; an empty analyser response is an `analysis` failure; classification reads the step errors before any null-result check (the adapter-throw branch discards the analyser result, so a null-first guard would misclassify every projection failure as `analysis`); diagnostics reuse the single-class steps' contexts and `logPipelineError`'s dedupe semantics (module-global Set capped at `LOGGED_ERROR_KEYS_MAX` 256, FIFO eviction).
- Hook contract: `useHeatmapsAnalysis` in `src/frontend/src/features/taskHeatmap/useHeatmapsAnalysis.ts` takes `HeatmapsAnalysisInputs` (`classIds`, index-aligned `queryResults`, `deferredClassIds`, `deferredDefinitionKeys`, `assignmentDefinitionPartials`, `adpDatasetState`) and returns `HeatmapsAnalysisResult`: `analysedClasses` (one `{ classFull, averagingResult }` entry per analysed class, in selected-class order — the seam Section 9's page wrapper consumes), `exclusions` (one `{ classId, kind, error }` per excluded class, kinds `load` / `analysis` / `projection`), the transitional single-class clamp scalars (`analyserResult`, `mergedResult`, `analyserError`, `adapterError`) and `firstAnalysedAssignmentIds` (the first analysed class's expanded instance IDs, feeding the merged-preview assembly). Inputs are content-stabilised (read states via guarded set-state-during-render, deferred arrays via `useStableArray`, the registry via `replaceEqualDeep`, the dataset gate on primitive `PageDatasetState` fields: not failed and not untrustworthy) so `analyse()` is not re-invoked while inputs are unchanged; with no usable dataset no class is analysed and none is excluded.
- Zero-instance skip: a loaded class with no instance for any selected definition returns `skipped` without an `analyse()` call — no rows, no error, no exclusion and no post-analysis context.
- Deferred-set membership: the per-class stage runs only for a loaded class whose `classId` is in `deferredClassIds`; a loaded class outside the deferred selection (the cached-class-switch guard's stale leftover) is neither analysed nor excluded.
- Load-with-retained-cache: a query that rejected — including a refetch rejection retaining its cached document — or settled without a document is a `load` exclusion for that wave; a still-pending query is neither analysed nor excluded (the loading state owns that window). Only that wave's successful projections reach the merge.
- Transitional single-class render clamp (Section 5 removes it): the facade renders only the first analysed class's projections through the existing single-class merge; `analyserResult`/`mergedResult` carry the first analysed class's results and `analyserError`/`adapterError` the first exclusion of each kind. Marked `TRANSITIONAL (Section 4)` in `useHeatmapsAnalysis.ts` and `useHeatmapsPageData.ts`, with `computeFirstAnalysedEntryFields` added to `useHeatmapsPageData.helpers.ts` for it; no later section may depend on it.
- Interim single-class error scoping (Section 8 owns the full derivation): with two or more classes selected, per-class `analysis`/`projection` exclusions stay structured in `exclusions`, unrendered (`TRANSITIONAL (Section 8)` marker); the surface state receives `isSingleClassSelection ? analyserError : null` and `assemblyError ?? (isSingleClassSelection ? adapterError : null)`, so single-class failures keep today's blocking variants, multi-class failures stay silent, and the global preview-assembly error still blocks either way.
- Post-analysis single-class call: the facade still calls `usePagePostAnalysisTasks(surfaceState.status, firstAnalysed.classFull, assignmentDefinitionPartials, firstAnalysed.averagingResult, firstAnalysedClassId)` for the first analysed entry; Section 9's multi-class wrapper replaces it, fed by `analysedClasses`.
- LOC: facade 499, `useHeatmapsAnalysis.ts` 497, `heatmapsPipeline.ts` 316, `useHeatmapsPageData.helpers.ts` 159 — all below the 500-line warn.
- Tests: the deferred-class-addition pin in `useHeatmapsPageData.deferredClassSelection.spec.ts` was migrated to assert exactly one `analyse()` call per deferred class, each shaped to its own class under a one-class filter and never a class outside the deferred set (shared `TWO_CLASS_ANALYSE_CALLS` in `src/frontend/src/test/taskHeatmap/useHeatmapsAnalysisTestSupport.ts`); new specs `heatmapsPipeline.perClass.spec.ts`, `useHeatmapsAnalysis.spec.tsx` and the error-scoping sibling `useHeatmapsPageData.multiClassErrorScoping.spec.ts` (surface stays `ready` when a second class fails analysis or projection; blocks when the merged preview assembly throws with two classes selected); `heatmapsPipeline.spec.ts` dropped the removed `shouldRunHeatmapsPipeline` guard-branch block and keeps the null-guard, log-dedupe and bounded-eviction pins; shared fixtures in `src/frontend/src/test/taskHeatmap/heatmapsPipelineFixtures.ts`.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated one existing document and created no pages: `data-analysis-architecture.md` now removes the `useHeatmapsAnalysis` `Not implemented` blockquote, records the seam as delivered, replaces the interim failure-omission sentence with the delivered per-class analysis seam (classification, zero-instance skip, pending/dataset rules, `analysedClasses`/`exclusions`) and documents the two temporary clamps. `frontend-shared-helpers-and-abstraction-standards.md` needed no change (it had no analysis-stage entry), and no documentation references the deleted `shouldRunHeatmapsPipeline`. Plan compaction reduced the Section 4 body from 96 to 23 lines while retaining every future-relevant contract; no other section changed. Section 4 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-09T04-16-47.534Z/` — GREEN, 8/8 checks passing, 0 regressions, 0 new failures.
- **Deviations from plan:** The plan's section-check filters are repo-root-relative (`src/frontend/src/...`) and match no files in Vitest; package-relative filters were used. Sub-agent delegations ran on `vibe-agent/zai-glm-5-3-flash`, and handoffs used plain repository paths instead of `@` mentions because the provider caps mentions per prompt. The per-class invocation made the interim post-settle pin in `useHeatmapsPageData.deferredClassSelection.spec.ts` expire (its own comment deferred the migration to this work), so it was migrated to the per-class contract. The green review surfaced a Critical: a non-first class's failure blocked the surface and discarded a healthy class's table; the interim error feed is now scoped to a single-class selection per SPEC's carve-out, with three sibling tests. `shouldRunHeatmapsPipeline` became production-dead and was deleted with its T-6 spec cases. `classDocuments` was removed from `HeatmapsAnalysisInputs`. Two sibling specs (`heatmapsPipeline.perClass.spec.ts`, `useHeatmapsPageData.multiClassErrorScoping.spec.ts`) and two shared test-support modules were added to stay under the 500-line warn. A filtered coverage run cannot meet the global 85% thresholds by design; the full frontend coverage check runs in the section regression gate.
- **Follow-up implications for later sections:** Section 5 removes the transitional single-class render clamp and the first-analysed-only consumption of `analysedClasses`. Section 8 owns the full multi-class surface-state derivation and the partial-class notification; the `TRANSITIONAL (Section 8)` error-scoping clamp and the `allClassesFailed` blocking variant must be revisited there. Section 9 replaces the single-class `usePagePostAnalysisTasks` call with the multi-class page wrapper fed by `analysedClasses`. `src/frontend/.vitest/json/output.json` is a tracked Vitest artefact that every test run dirties; it is restored before each commit and gitignoring it is a deferred nitpick outside this section's change surface.
- **Commit record:** Section 4 committed and pushed on `feat/multi-class-analysis` as `81f8e98b` — "feat(heatmaps): per-class analysis pipeline and failure taxonomy (Section 4)" (14 files, +2041/−453); `git push` confirmed `cbaf7400..81f8e98b`. This plan-record update follows in a separate commit.

---

## Section 5 — Multi-class merge and merged result contract

**Status: complete.** Section checks passed: the three merged-adapter section-check specs 24/24 (`heatmapAdapter.merged.multiClass.spec.ts` 7, `heatmapAdapter.merged.spec.ts` 7, `heatmapAdapter.merged.contribution.spec.ts` 10), `src/frontend/src/features/taskHeatmap` 463 tests (60 files), `lint:frontend:check` clean, `typecheck:all` clean; the red-phase and green-phase reviews returned PASS, the green pass after repairing one Critical (preview-input mismatch) and two Improvements and nitpicks.

**Outcome (compacted):** Delivered the multi-class merge: `adaptMetricsToMergedHeatmap` now returns the per-class `ClassHeatmapProjection`, and the new `heatmapAdapter.merged.multiClass.ts` merges every analysed projection into the multi-class `MergedHeatmapResult`; the analysed pipeline outcome's `mergedResult` field is renamed `classProjection`. `useHeatmapsAnalysis` returns the multi-class `mergedResult` over the whole deferred selection and the facade renders it; Section 4's transitional single-class render clamp is deleted. The section's `@remarks` follow-through (instance-level `sourceAssignments` and the adaptive-tier dedupe rationale) is done in both adapter modules' JSDoc. The merge's `Not implemented` entry in `frontend-data-analysis-response.md` is delivered in code; the doc-marker removal is owned by the separate docs sync.

**Retained for later sections:**

- Result shapes (in `heatmapAdapter.merged.ts`): `ClassHeatmapProjection` is one analysed class's projection — `classId`, raw `className` (`string | null`; display resolution stays with the merge), `sourceAssignments` without `classId` (the merge stamps it), the class's `taskColumns` and rows — produced by `adaptMetricsToMergedHeatmap(analyserResult, classFull, selectedAssignmentIds, assignmentDefinitionPartials)`. `MergedHeatmapResult` is the multi-class result: `classIds`, instance-level `sourceAssignments` (`{ classId, assignmentId, definitionKey, assignmentName }`), `taskColumns`, `selectedClassCount` and rows with `rowKey = classId::studentId`. The embedded `HeatmapResult` is unchanged.
- Merge contract: `mergeClassHeatmaps(projections, selectedClassCount)` in `heatmapAdapter.merged.multiClass.ts` — `classIds` lists contributing classes only, in selection order; `sourceAssignments` is concatenated in projection (selected-class) order with each entry stamped with its projection's `classId`, deliberately never deduplicated by definition (`buildAdaptiveTierGroups` counts instances per `definitionKey` for the `(shared definition)` header, so a deduplicated list would make the count permanently 1); `taskColumns` deduplicate by `taskKey` in first-appearance order; cells are matched by `taskKey` (not column position) and expanded to the merged column list, filling the shared not-attempted cell for columns the row's class does not contribute; rows are ordered resolved class name ascending, then `compareStudentNames` (tie-break `studentId`), with sort stability keeping projection order for equal rows; `(unnamed class)` comes from the shared `resolveClassDisplayName`.
- `selectedClassCount` is sourced in `useHeatmapsAnalysis` from the deferred selection's length (`stableDeferredClassIds.length`), so it counts excluded and zero-instance classes and is distinct from `classIds.length`; Sections 7 (Class column) and 8 (summary gate) read it, never `classIds.length`.
- Hook/facade seam: `useHeatmapsAnalysis` returns the multi-class `mergedResult` (null when nothing is analysed) over every analysed projection, and the facade renders and exposes it. Retained scalars: the first-analysed `analyserResult` (transitional until Section 9's multi-class post-analysis wrapper) and the first-of-kind `analyserError`/`adapterError` (Section 8's surface state removes them); the `TRANSITIONAL (Section 8)` error-scoping clamp is still in place. The deleted render clamp's `computeFirstAnalysedEntryFields` remains only for the single-class post-analysis binding until Section 9.
- `analysedAssignmentIds` (renamed from `firstAnalysedAssignmentIds`): every analysed class's expanded instance assignment IDs in analysed order, feeding `buildPreviewInputsByAssignmentId` — a first-class-only list would throw for a column first appearing in a later analysed class (the repaired green-review Critical). Section 6's class-aware preview pipeline replaces this input seam.
- Missing-payload ride-through: an analysed entry whose `classProjection` is `null` (a step's missing payload) contributes no projection and no rows — the merge requires defined projections — but stays `analysed`: no exclusion, and a post-analysis context in Section 9.
- Shared fixture `createClassProjectionFor` in `src/frontend/src/test/dataAnalysis/heatmapFixtures.ts` builds a one-definition `ClassHeatmapProjection` for any class ID; the migrated result builders (`createHeatmapMergedResult`, `buildMergedResult` and the three `TaskHeatmapTable.*.spec.tsx` local builders) now produce the multi-class shape for later sections to reuse.
- Synthetic `medium` profile suitability proven: four classes, `definition-0-slides` repeated in class-0/class-2, `definition-2-slides` in class-1/class-3, one null class name; no generator change.
- LOC: `useHeatmapsPageData.ts` sits at the 500-line boundary (Section 6 splits it); `heatmapAdapter.merged.ts` 338, `heatmapAdapter.merged.multiClass.ts` 216.

### Implementation notes / deviations / follow-up

- **Implementation notes:** The green review surfaced one Critical (the merged-preview assembly received multi-class columns while its inputs stayed first-analysed-class-only, so `assembleMergedPreviewData` threw and blocked the surface), two Improvements and three nitpicks; all were repaired and the final re-review passed. Final state: `src/features/taskHeatmap` 60 files / 463 tests, `lint:frontend:check` clean, `typecheck:all` clean. Docs sync updated three existing documents and created no pages: `frontend-data-analysis-response.md` (multi-class merged view model delivered: marker removed, `ClassHeatmapProjection` contract and merge rules added, `selectedClassCount` recorded separately from `classIds`; the table-consumption entries stay `Not implemented` for Section 7), `data-analysis-architecture.md` (hook-seams row and the temporary-clamp paragraph reconciled to the delivered multi-class render path), and `frontend-shared-helpers-and-abstraction-standards.md` (heatmap-projection register entry now names `mergeClassHeatmaps`). Plan compaction reduced the Section 5 body from 100 to 26 lines while retaining every future-relevant contract; no other section changed. Section 5 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-09T10-37-45.768Z/` — GREEN, 8/8 checks passing, 0 regressions, 0 new failures.
- **Commit record:** Section 5 committed and pushed on `feat/multi-class-analysis` as `a42beb70` — "feat(heatmaps): multi-class merge and merged result contract (Section 5)" (29 files, +1881/−530); `git push` confirmed `2dca68b1..a42beb70`. This plan-record update follows in a separate commit.
- **Deviations from plan:** The plan's section-check filters are repo-root-relative (`src/frontend/src/...`) and match no files in Vitest; package-relative filters were used. Sub-agent delegations ran on `vibe-agent/zai-glm-5-3-flash`, and handoffs used plain repository paths instead of `@` mentions because the provider caps mentions per prompt. The green review's Critical was repaired by exposing every analysed class's expanded instance IDs (`analysedAssignmentIds`, renamed from `firstAnalysedAssignmentIds`) and adding a facade spec that runs the real assembly and fails without the fix. The per-class pipeline outcome field was renamed `mergedResult` → `classProjection` so "merged" means the multi-class result. `classDisplay.ts`'s module docblock was revised per Section 1's follow-up. One repair round renamed a shared fixture and mechanically updated two consumer specs outside the authorised surface; the orchestrator reverted those consumer edits and restored the fixture's export name while keeping its shape fix. The canonical `medium` profile already matched the section's fixture note (four classes, repeated definitions, one null class name), so no generator change was needed. `useHeatmapsPageData.ts` sits exactly on the 500-line boundary; Section 6 splits it.
- **Follow-up implications for later sections:** Section 6 replaces the interim all-analysed preview input IDs and owns the class-aware preview pipeline (row-keyed lookups, aggregated column status, `rowKey` → `(classId, studentId)` translation). Section 7 renders the Class column, switches the table row key to `record.rowKey ?? record.studentId`, applies class-aware ordering and reads `selectedClassCount`, never `classIds.length`. Section 8 replaces the `TRANSITIONAL (Section 8)` error-scoping clamp, owns the partial-class notification and removes the first-of-kind `analyserError`/`adapterError` scalars. Section 9 replaces the single-class post-analysis binding fed by `analyserResult` and `computeFirstAnalysedEntryFields`. Section 4's compacted record keeps its as-delivered field names (`mergedResult`, `firstAnalysedAssignmentIds`); this record documents the renames.

---

## Section 6 — Class-aware preview pipeline

**Status: complete.** Section checks passed: `src/features/taskHeatmap` 60 files / 471 tests, `lint:frontend:check` 0 errors (only the pre-existing max-lines warning in the unmodified `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts`), `typecheck:all` clean, and the full frontend coverage run green (375 files / 3345 tests); the red-phase and green-phase Code Reviewer passes returned PASS — the green pass after repairing one Critical (per-column status aggregation is unreachable because the merged column list is deduplicated by `taskKey`) and the final re-review passed with no findings after one unused export was removed. The Section 6 regression gate then flagged 18 merged-preview E2E regressions (merged preview lookups are `rowKey`-keyed while the table still resolves cells by `studentId`); the user accepted them as debt on 2026-12-09 and directed that Section 7 fix them (see the ledger).

**Outcome (compacted):** Delivered the class-aware preview pipeline: `buildCellPreviewLookup` takes a required row-key selector; `AssignmentPreviewInput` gains `classId`/`definitionKey`; the merged assembly owns the `rowKey` → `(classId, studentId)` translation; preview queries issue once per expanded `(classId, assignmentId)` instance; and the preview stage moved out of the facade into the new `useHeatmapsPreview.ts`, bringing `useHeatmapsPageData.ts` back under the 500-line warn. The section's `@remarks` follow-through (row-key seam, required selector) is done in `buildCellPreviewLookup.ts`'s JSDoc; no shared-helper entries existed for this section and none were added; the row-keyed preview-lookup entry in `frontend-data-analysis-response.md` is delivered in code, with the doc-marker reconciliation owned by the separate docs sync.

**Retained for later sections:**

- Lookup seam: `buildCellPreviewLookup(assignment, selectOuterKey)` in `src/frontend/src/features/taskHeatmap/buildCellPreviewLookup.ts` — the selector is required (no default; the caller owns row identity). The embedded path passes `submission.studentId` (`TaskHeatmapPage.tsx`); the merged path passes `buildMergedRowKey(classId, studentId)`.
- Preview input contract: `AssignmentPreviewInput { classId, assignmentId, definitionKey, lookup, isLoading, hasError }`; `AssignmentPreviewInstance` carries `definitionKey`; `AssignmentPreviewResult` carries `classId`; `buildPreviewInputsForInstances` pairs by `(classId, assignmentId)` and synthesises a pending input for an unmatched instance. The fail-loud missing-input throw in `assembleMergedPreviewData` remains the wiring-regression invariant.
- Row identity `${classId}::${studentId}` is composed only by `buildMergedRowKey` in `assembleMergedPreviewData.ts`; the table and column builders never parse it. Merged cells merge first-wins per `(rowKey, taskKey)` in column order, with a defensive secondary pass for inputs absent from `columnOrder`.
- Status aggregation (user-approved decision): a column's status aggregates over every instance of its definition (`taskKey = definitionKey::taskId`), precedence error > loading > ready, with `isLoading` cleared on error because `TaskMetricPreviewContent` checks loading first. The merged column list is deduplicated by `taskKey`, so column-level aggregation must not rely on duplicate columns; the two red tests that expected per-column attribution were amended accordingly.
- Preview stage hook: `useHeatmapsPreview({ selection, classDocuments, mergedResult })` in `src/frontend/src/features/taskHeatmap/useHeatmapsPreview.ts` (185 LOC) owns the expanded instances, the `useQueries` + `combine` projection (one query per instance, urgent-selection-driven), the deferred-result stabilisation and the assembly memo; an assembly throw is logged and returned as `assemblyError`, and `previewQueryResults` feeds the facade's refresh-busy derivation. LOC: `useHeatmapsPageData.ts` 385 (was 495); `useHeatmapsAnalysis.ts` no longer exposes `analysedAssignmentIds`.
- Test harness: `src/frontend/src/test/taskHeatmap/mergedPreviewAssemblyTestSupport.ts` is the shared harness for the facade's merged-preview-assembly spec — it runs the real `assembleMergedPreviewData`, so it registers its own local doubles instead of reusing `useHeatmapsPageData.mockSetup`.
- Section 7 still owns the table's `record.rowKey ?? record.studentId` row-key consumption, the Class column, ordering, and `selectedClassCount` reads; the table still keys rows on the static `rowKey="studentId"` until then.

### Implementation notes / deviations / follow-up

- **Implementation notes:** The green review surfaced one Critical (aggregate status was unreachable in production because the merged column list is deduplicated by `taskKey`) and one Nitpick (an unused export), both repaired, with a production-reachable regression test in `mergedPreviewAssembly.spec.ts` proven to fail under the old rule. Final state: `src/features/taskHeatmap` 60 files / 471 tests, `lint:frontend:check` 0 errors (only the pre-existing max-lines warning in the unmodified `heatmapBuilderSurfaceTestHelpers.ts`), `typecheck:all` clean, full frontend coverage 375 files / 3345 tests green. Docs sync updated three existing documents and created no pages: `frontend-data-analysis-response.md` (row-keyed preview lookup delivered, table consumption still marked for Section 7), `data-analysis-architecture.md` (cell-preview paragraph, removed transitional sentence, `useHeatmapsPreview` hook-seam row), `frontend-testing.md` (registered `mergedPreviewAssemblyTestSupport.ts`), plus the existing shared-helpers preview entry; two spec docblocks' stale red-phase narrative was rewritten as comments only. Plan compaction reduced the Section 6 body from 101 to 24 lines; no other section or the deferred ledger changed. Section 6 regression gate: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-09T20-27-18.524Z/` — FAILING, 6/8 checks (only `frontend-e2e-check` failing on this section's tree; the earlier `2026-12-09T19-54-56.975Z` run also had a transient lint SIGTERM and a dead preview server), 19 regressions, 18 new E2E failures, all merged-preview resolution cases in `assessment-error-merged-previews.spec.ts` and `task-preview-source-link*.spec.ts` (the 19th regression is the previously accepted flake). Root cause: merged lookups are `classId::studentId`-keyed but `taskHeatmapTableColumns.tsx` still reads `lookup?.get(studentId)?.get(taskKey)`. The user accepted these as debt on 2026-12-09 and directed that Section 7 resolve preview lookup via `record.rowKey ?? record.studentId` and pass the full gate.
- **Deviations from plan:** The plan's section-check filters are repo-root-relative and match no files in Vitest; package-relative filters were used. Sub-agent handoffs used plain repository paths rather than `@` mentions. One user-approved contract amendment: a column's status aggregates over every instance of its definition, and the two red tests written with per-column attribution expectations were corrected (in one of them the `a2` input also changed from loading to error; loading coverage remains in the fail-fast test and the regression test). The row-key ownership phrase "assembly owns rowKey → (classId, studentId) translation" is implemented as `buildMergedRowKey` being the single preview-pipeline composition owned by `assembleMergedPreviewData.ts`, with merged-path lookups keyed by `rowKey`; the table never parses a row key. `useHeatmapsPageData.knownErrorPreview.spec.ts` was migrated because its adapter double was merged-result-shaped rather than a per-class projection. The 570-line harness spec was decomposed into `mergedPreviewAssemblyTestSupport.ts` per the frontend 550-line rule.
- **Follow-up implications for later sections:** Section 7 owns the table's `record.rowKey ?? record.studentId` consumption, the Class column, ordering and `selectedClassCount` reads, and should update `taskHeatmapTableColumns.tsx`'s JSDoc that still says the preview lookup is "keyed by studentId × taskKey". Section 8 still owns the `TRANSITIONAL (Section 8)` error-scoping clamp and the partial-class notification. Section 9 still replaces the first-analysed post-analysis binding. Pre-existing drift noticed and not fixed: `spreadsheetToMarkdownTable.spec.ts` still carries a stale TDD red-phase narrative, and the shared-helpers §3.3 module list omits `useHeatmapsAnalysis` (ambiguous rather than false).
- **Commit record:** Section 6 committed and pushed on `feat/multi-class-analysis` as `3b288ad6` — "feat(heatmaps): class-aware preview pipeline (Section 6)" (25 files, +1770/−957); `git push` confirmed `cb537ba7..3b288ad6`. This plan-record update follows in a separate commit.

---

## Section 7 — Table: Class column, row identity and ordering

**Status: complete.** Section checks passed: the five section-check specs green (36 tests: `TaskHeatmapTable.spec.tsx`, `TaskHeatmapTable.merged.spec.tsx`, `TaskHeatmapTable.merged.multiClass.spec.tsx`, `TaskHeatmapTable.merged.multiClassControls.spec.tsx`, `TaskHeatmapTable.embeddedPath.spec.tsx`), `lint:frontend:check` 0 errors, `typecheck:all` clean, and the full frontend coverage run green (378 files / 3358 tests); the red-phase and green-phase reviews passed. The final section regression gate is GREEN (8/8 checks, 0 regressions, 0 new failures); the commit is recorded below.

**Outcome (compacted):** Delivered the table-side consumption of the multi-class merged result: the conditional fixed Class column built by the new shared `buildClassColumn` helper in `src/frontend/src/features/shared/classHeatmapColumns.tsx`, the `APP_COL_WIDTH_CLASS = 160` token in `src/frontend/src/theme/spacing.ts`, record-driven row identity with class-aware preview resolution in `TaskHeatmapTable.tsx` and `taskHeatmapTableColumns.tsx`, and the conditional student-name pre-sort. This is the row-keyed lookup resolution the ledger's accepted Section 6 E2E-debt entry directed; the pending regression gate confirms the merged-preview E2E specs pass with it. Both planned shared-helper entries are delivered in code; the `Not implemented` marker reconciliation in the shared-helpers, spacing and data-shape docs is owned by the separate docs sync.

**Retained for later sections:**

- Class column contract: `buildClassColumn<Row extends { classId?; className?; studentId }>(): TableColumnType<Row>` in `src/frontend/src/features/shared/classHeatmapColumns.tsx` — `key: 'class'`, title `Class`, `fixed: 'start'`, `width: APP_COL_WIDTH_CLASS`, a visible `Typography.Text` class display name resolved by `resolveClassDisplayName` (never tooltip-only) and no `defaultSortOrder`; the sorter compares class display names case-insensitively and ties on `classId` then `studentId`.
- `APP_COL_WIDTH_CLASS = 160` in `src/frontend/src/theme/spacing.ts`, beside the existing column-width tokens.
- Table contract (`TaskHeatmapTable.tsx`): rows key on `record.rowKey ?? record.studentId`; the `compareStudentNames` pre-sort runs only when no row carries `classId`, so merged rows keep the adapter's class → student-name → `studentId` order; the Class column renders first, fixed before Forename, only when `selectedClassCount > 1` (an absent count — the embedded path — means no Class column) and stays visible when only one selected class contributes rows; pagination (`pageSize: 50`, size changer) and score-range filters unchanged.
- Shape contract (`taskHeatmapTableColumns.tsx`): `TaskHeatmapRow` gains optional `rowKey`/`classId`/`className`; `TaskHeatmapData` gains optional `selectedClassCount`; preview cells resolve through `record.rowKey ?? record.studentId` for both the full and class-snapshot lookups, and the module JSDoc no longer claims a `studentId × taskKey` lookup key. Sections 8 (summary gate) and 10 (E2E) must keep reading `selectedClassCount`, never `classIds.length`.
- The section's `@remarks` follow-through is done: `TaskHeatmapTable.tsx` explains the conditional row key and Class-column visibility, and `classHeatmapColumns.tsx`'s module docblock explains why the column lives outside `taskHeatmapTableColumns.tsx`.
- Test support: `src/frontend/src/test/taskHeatmap/mergedClassAwareTableTestSupport.ts` (shared `renderTable`/`remountLastRenderedTable` session and medium-backed `buildMediumMergedResult(selectedClassCount, contributingClassCount)` built through the real pipeline and merge), the three new specs above, and the zero-weight spec's stale merged row-key selector replaced (it passes 6/6). LOC: `taskHeatmapTableColumns.tsx` 479, `classHeatmapColumns.tsx` 67, `TaskHeatmapTable.tsx` 277 — all below the 500 warn.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated four existing documents with no new pages: `docs/developer/data-shapes/frontend-data-analysis-response.md` (the merged table consumption is now a delivered contract, including the additionally delivered `className` row field, `selectedClassCount`, `buildClassColumn` placement and the `record.rowKey ?? record.studentId` lookup; the planned File Index block was removed), `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md` (§3.3 Class column builder delivered; §3.6 default-ordering rule qualified for merged rows), `docs/developer/frontend/frontend-spacing-and-padding-standards.md` (§4.8 `APP_COL_WIDTH_CLASS` delivered) and `docs/developer/frontend/frontend-testing.md` (the new test-support module registered). `data-analysis-architecture.md` was read and needed no change. The sync also made one comment-only JSDoc correction in `TaskHeatmapTable.tsx`: the structural-subset remark now lists `selectedClassCount` alongside `sourceAssignments`. Plan compaction reduced the Section 7 body from 92 to 20 lines (backup: `.opencode/scratchpad/feat-multi-class-analysis-section-7-pre-compaction.md`); no other section and not the deferred ledger changed. After the first regression gate, the user authorised clearing the pre-existing `max-lines` lint regression: `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` was decomposed along its domain seam (502 → 193 lines) by consolidating the Heatmaps selection-bar half into the existing `src/frontend/src/test/taskHeatmap/heatmapSelectionBarHarness.ts` (64 → 366 lines), with three spec importers updated and the harness registered in `frontend-testing.md`. The move was verified byte-identical against HEAD and the decomposition diff passed Code Reviewer with no findings; `src/features/taskHeatmap` runs 63 files / 484 tests green, lint is clean of warnings and `typecheck:all` is clean. Final Section 7 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T06-21-16.733Z/` — Overall Status GREEN, 8/8 checks passing, 0 regressions, 0 new failures (the earlier `2026-12-10T00-56-15.787Z` run was FAILING on the now-cleared lint warning and two E2E flakes that both passed 3/3 standalone with retries disabled).
- **Deviations from plan:** `TaskHeatmapRow` also gains optional `className` beyond the plan summary's `rowKey`/`classId`, because the Class column renders and sorts on the class display name (SPEC requires sorting on `className`). The max-lines decomposition split the merged suites into two specs plus `src/frontend/src/test/taskHeatmap/mergedClassAwareTableTestSupport.ts`, and the embedded-path describe into `TaskHeatmapTable.embeddedPath.spec.tsx`; every file stays under the 500 warn. `taskHeatmapTableColumns.tsx` ends at 479 lines against the plan's ~474 projection (the identity-field JSDoc), still below 500.
- **Follow-up implications for later sections:** Sections 8 and 10 must keep reading `selectedClassCount`, never `classIds.length`. The 18 merged-preview E2E failures accepted as Section 6 debt are resolved by the row-keyed lookup (the final gate is GREEN). Pre-existing documentation drift remains and is recorded as disregarded nitpicks: the shared-helpers §3.3 module list omits `useHeatmapsAnalysis`, and `spreadsheetToMarkdownTable.spec.ts` carries a stale red-phase narrative.
- **Commit record:** Section 7 committed and pushed on `feat/multi-class-analysis` as `2e7a3f69` — "feat(heatmaps): class column, row identity and ordering (Section 7)" (19 files, +1603/−478); `git push` confirmed `3f1c4f40..2e7a3f69`. This plan-record update follows in a separate commit.

---

## Section 8 — Surface states, notification and summary gating

**Status: complete.** Section checks passed: targeted section suites 87/87, the `src/features/taskHeatmap` feature suite 531/531, `lint:frontend:check` clean, `typecheck:all` exit 0; the red-phase and green-phase reviews returned PASS — the green pass after repairing its three in-scope findings, and the re-review passed with none.

**Outcome (compacted):** Delivered the multi-class surface state, the partial-class notification and the summary gate: `computeMultiClassSurfaceState` in `heatmapsSurfaceState.ts` (a single selected class keeps today's blocking mapping; two or more: dataset → `heatmapAssemblyError` → `allClassesFailed`), the `allClassesFailed` / `heatmapAssemblyError` union members with their `HEATMAPS_BLOCKING_CONFIG` entries in `HeatmapBuilderSurface.tsx`, the set-keyed sticky notice owned by `PartialClassNoticeOwner` in `partialClassNotice.ts`, the definition-keyed summary decision with its two notice variants in `useHeatmapSelectionSummary.ts`, and the section's copy rows in `pageContent.ts`. No schema change. The section's planned `Not implemented` helper entry (`PartialClassNoticeOwner`) is delivered in code, with the doc-marker removal owned by the separate docs sync; the section's `@remarks` follow-through (set-keying, settle gating) is done in both modules' JSDoc.

**Retained for later sections:**

- Surface-state contract (`heatmapsSurfaceState.ts`): `computeMultiClassSurfaceState({ classIds, firstSelectedClassQuery, isAnySelectedClassPending, exclusions, adpDatasetState, assemblyError })` — with two or more classes selected, precedence is dataset → assembly → all-classes-failed: per-class failures never block and only every selected class failing collapses into `allClassesFailed`; a global merge/preview-assembly throw is `heatmapAssemblyError`. A single selected class keeps today's blocking mapping (`classQueryError` / `classNotFound` / `analyserError` / `adapterError`, query → dataset → assembly → service precedence) and raises no notice. Both new union members gained their `HEATMAPS_BLOCKING_CONFIG` entries in the same edit; `adapterError` stays `retryable: false` and now covers only a single class's projection failure.
- Notice owner (`partialClassNotice.ts`): `PartialClassNoticeOwner(ownerId)` — `mount()` is StrictMode-replay-safe (a synchronous replay cancels disposal) and `sync(host, entries)` publishes through the caller's existing App host as a sticky `role: 'status'` warning (`duration: 0`, closable). Entries are `{ classId, classLabel, kind }` keyed on the sorted `(classId, kind)` pairs, so an unchanged set updates the notice in place (a dismissed one stays dismissed), a changed set destroys the owned key and clears dismissal memory, and an empty set or the blocking state destroys without re-opening. Callers gate entries on a settled wave with at least one analysed class (nothing is published while a class is pending) and resolve labels through `resolveClassDisplayName` (loaded document, else the warm-up class partials).
- Summary gate (`useHeatmapSelectionSummary.ts`): the `(classFull, partials, heatmap, isReady)` signature is kept and the hook is called only when exactly one class is selected, with that class's loaded document (the merged result carries no top-level `classId`); the decision keys on distinct `definitionKey` values with two notice variants (multiple definitions; one repeated instance). Sections 9–10 must not re-derive it.
- Removed interim seams: the `TRANSITIONAL (Section 8)` error-scoping clamp, Section 3's interim single-class surface-state call, `computeFirstSelectedClassSurfaceState` (`useHeatmapsPageData.helpers.ts`) and `getFirstSelectedClassId` (`useHeatmapsSelectionModel.ts`) are deleted as production-dead.
- Facade seam for Section 9: the single-class `usePagePostAnalysisTasks(...)` call for the first analysed entry stays until Section 9's multi-class wrapper (fed by `analysedClasses`) replaces it; `useHeatmapsAnalysis` still returns the now-unconsumed `analyserError` / `adapterError` scalars, which Section 9 or the hardening round may drop.
- Copy (`pageContent.ts`): `pageContent.heatmaps.summary` and `noClassEmpty` are plural; `summary` stays unrendered and the single-class reason strings are unchanged. Section 10 asserts against the delivered copy.
- Test support: `heatmapsSurfaceState.spec.ts` and `useHeatmapSelectionSummary.spec.ts` were extended; the section's new suites are `HeatmapBuilderSurface.multiClassSelectors.spec.tsx`, `HeatmapBuilderSurface.multiClassStates.spec.tsx`, `partialClassNotice.spec.ts`, `useHeatmapsPageData.multiClassBlockingStates.spec.tsx` and `useHeatmapsPageData.partialClassNotice.spec.tsx`, sharing `src/frontend/src/test/taskHeatmap/heatmapsMultiClassStateTestSupport.tsx`.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated three existing documents and created no pages: `data-analysis-architecture.md` (new "Heatmaps surface states and blocking errors" section covering `computeMultiClassSurfaceState`'s precedence, the `HeatmapsPageError` extension with the total `HEATMAPS_BLOCKING_CONFIG` rule, the single-class carve-out, the `isPending` refresh rule, the notice lifecycle and the blocking option-content rule, plus refreshed hook-seam rows and the single-assignment-summaries paragraph), `frontend-shared-helpers-and-abstraction-standards.md` (the planned `PartialClassNoticeOwner` entry reconciled to its delivered contract) and `frontend-testing.md` (`heatmapsMultiClassStateTestSupport.tsx` registered). It also corrected comment-only JSDoc drift in `heatmapsSurfaceState.ts`, `useHeatmapsPageData.helpers.ts`, `useHeatmapsAnalysis.ts` and `useHeatmapsPreview.ts`, whose comments still described the pre-Section-8 contract; no code changed and lint, typecheck and the focused suites stayed green afterwards. `frontend-logging-and-error-handling.md` and `frontend-loading-and-width-standards.md` were read and intentionally not updated: the generic notification idiom stays accurate and the notice contract is owned by `data-analysis-architecture.md`. Plan compaction reduced the Section 8 body from 114 to 24 lines (backup: `.opencode/scratchpad/feat-multi-class-analysis-section-8-pre-compaction.md`); no other section and not the deferred ledger changed. The first Section 8 regression gate run was FAILING on the E2E check (`.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T10-53-09.556Z/`): two E2E specs still asserted the superseded copy (`navigation-screenshots.spec.ts` singular `noClassEmpty`, `task-heatmap-summary.spec.ts` generic multiple-assignments message), so they were migrated to the delivered plural copy and repeated-instance notice, the heatmaps-builder screenshot baseline was refreshed for the copy change (0.9% of pixels changed, inside the test's 10% tolerance), and one post-analysis feedback case was load-sensitive flaky (stable 13/13 standalone runs with retries disabled, not reproduced). The superseding run is GREEN: 8/8 checks, 0 regressions, 0 new failures (`.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T12-37-53.208Z/`).
- **Deviations from plan:** File sizes exceed the projections but stay under the 500 warn: `partialClassNotice.ts` 198 (projected ~80), `heatmapsSurfaceState.ts` 407 (~238), `useHeatmapsPageData.ts` 446 (the file-size plan projected ~160 after Sections 2–4) and `HeatmapBuilderSurface.tsx` 343 (~318); the overrun is JSDoc and retained legacy code, not bloat. "The summary hook is not called" for multi-class selections is implemented as rules-of-hooks-compliant "given no work": `useHeatmapSelectionSummary` runs unconditionally but receives a document only when exactly one class is selected, and the summary region renders only then. Notice entries additionally require at least one analysed class, matching SPEC's partial-state definition. A single-class selection's global assembly throw also maps to `heatmapAssemblyError` (no test pins it either way). Two pre-existing tests were migrated to the new contract: the `multiClassErrorScoping` assembly-throw case and the summary repeated-definition case. The red-phase notice-owner spec's two `destroy` assertions were unpassable as written (Vitest mock assertions on a non-spy), so green added a `destroy` spy without changing their intent. The shared hook harness `useHeatmapsPageDataSpecMocks.ts` now mounts the real antd `<App>` because the facade publishes through `App.useApp()`. The medium-derived summary fixture filters to submission-bearing instances because the corpus completion bands leave class-0's index-0 assignment with zero submissions, which otherwise emitted the adapter's missing-metric diagnostic.
- **Follow-up implications for later sections:** Section 9 replaces the single-class post-analysis binding and may drop the production-unconsumed `analyserError` / `adapterError` scalars. `computeHeatmapsSurfaceState` (the old positional function) now has no production caller beyond its spec; keep or delete it in a later cleanup (recorded as a nitpick). The accepted E2E flakes and pre-existing documentation drift remain in the deferred ledger and nitpicks log. Section 10 asserts against the delivered copy.
- **Commit record:** Section 8 committed and pushed on `feat/multi-class-analysis` as `738d969a` — "feat(heatmaps): surface states, notification and summary gating (Section 8)" (27 files, +2801/−295); `git push` confirmed `fec1b9b3..738d969a`. This plan-record update follows in a separate commit.

---

## Section 9 — Multi-context post-analysis lifecycle

**Status: complete.** Section checks passed: focused Section 9 suites 87/87, the class-page suite 229/229, `src/features/taskHeatmap` 534/534, full frontend coverage 386 files / 3422 tests, the post-analysis feedback E2E 8/8, and `lint:frontend:check` + `typecheck:all` clean; the red-phase and green-phase reviews were clean, with the green re-review returning PASS.

**Outcome (compacted):** Delivered the multi-context post-analysis lifecycle: `usePostAnalysisTasksForClasses` over the shared session with `PostAnalysisOwner.attachAll`, the set-aware `PostAnalysisFeedback.navigate` with class-qualified notice keys, the `usePagePostAnalysisTasksForClasses` page wrapper, and the Heatmaps call site switched from the single-class binding to the multi-class wrapper fed by `analysedClasses` and `selection.classIds`, with the shared `multiContextPostAnalysisTestSupport.tsx` harness for the new suites. The single-class `usePostAnalysisTasks` API and the class page's `usePagePostAnalysisTasks` behaviour are unchanged. Both planned helper entries (`usePostAnalysisTasksForClasses` new; set-aware `PostAnalysisFeedback.navigate` extend) are delivered in code; the doc-marker removal is owned by the separate docs sync. The section's `@remarks` follow-through (delegation shape and the rules-of-hooks constraint) is done in `usePostAnalysisTasksForClasses.ts`'s JSDoc.

**Retained for later sections:**

- Multi-context hook contract: `usePostAnalysisTasksForClasses(contexts, committedClassIds, tasks)` in `src/frontend/src/hooks/usePostAnalysisTasksForClasses.ts` returns `PostAnalysisByClassState` = `{ outcomesByClassId: ReadonlyMap<string, readonly PostAnalysisTaskOutcome[]> }` and acquires `queryClient`/`notification` internally through `usePostAnalysisSession()`. `contexts` are the successful class contexts in surface order; `committedClassIds` are the classes that currently own feedback lifetime, independent of analysis readiness.
- One session for both hooks: `usePostAnalysisTasks(input, tasks, selectedClassId)` keeps its 3-argument signature and flat `{ outcomes }` return (derived from the map), delegating to `attachAll(input === null ? [] : [input], …)` and `navigate(selectedClassId === null ? [] : [selectedClassId])`. Existing callers and the single-context suites stay unedited.
- Sequential attach: `PostAnalysisOwner.attachAll(inputs, tasks, queryClient, notification)` processes entries in array order, each class's task sequence settling before the next starts, so class writes never overlap inside one attach effect and a failed refresh for one class neither starts nor stops another's work. An empty context list is the explicit no-work request.
- Feedback ownership: `PostAnalysisOwner.navigate(committedClassIds)` is the sole owner of feedback generations — it deletes generations for departed classes, creates one per committed class, then calls `PostAnalysisFeedback.navigate`. A generation exists exactly for a committed class, so an attached entry for a class that has since left resolves no generation and cannot publish (`showFeedback` ignores missing/stale captures). `PostAnalysisFeedback.navigate` destroys only this owner's notices for departed classes; notice keys are `JSON.stringify([ownerId, classId, taskId, source])`, so per-class notice identity includes `classId`, and dismissal memory lasts the mount (a returning class does not reopen a dismissed notice).
- Page wrapper: `usePagePostAnalysisTasksForClasses(status, analysedClasses, assignmentDefinitionPartials, selectedClassIds)` in `src/frontend/src/hooks/usePagePostAnalysisTasks.ts` takes `ReadonlyArray<{ classFull, averagingResult }>` in selected-class order, builds one context per entry only when `status === 'ready'` and the partials are non-null, and returns `void` like the single wrapper. `usePagePostAnalysisTasks` keeps its single-class signature and remains the class page's wrapper.
- Heatmaps call site (`useHeatmapsPageData.ts`): binds `usePagePostAnalysisTasksForClasses(surfaceState.status, analysedClasses, assignmentDefinitionPartials, selection.classIds)` and no longer calls the single-class wrapper. Zero-instance and failed classes never reach it because `analysedClasses` excludes them upstream; the committed selection is forwarded independently of readiness so feedback lifetime follows the teacher's selection.
- Metadata refresh for every analysed class still runs through the shared lifecycle and reserves the existing `classesBulkMutation` queued lane, one class at a time; there is no parallel metadata writer. The metadata attempt key includes `classId`, so per-class contexts cannot dedupe against each other.
- Unchanged: the single-class hook API, the class page's wrapper and tests (229/229), and embedded class-page behaviour. `useClassPageData` requires no change.
- Vitest filter convention: section-check filters are package-relative to `src/frontend` (e.g. `src/hooks/...`); the plan's repo-root-relative filter strings match no files.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Docs sync updated eight existing documents with no new pages: `frontend-data-analysis-response.md` (multi-class lifecycle entry delivered, marker removed), `data-analysis-architecture.md`, `frontend-shared-helpers-and-abstraction-standards.md` (no `Not implemented` entries remain), `frontend-logging-and-error-handling.md`, `abclass.md`, `frontend-react-query-and-prefetch.md`, `frontend-testing.md`, and JSDoc only in `usePagePostAnalysisTasks.ts`. Out-of-scope documentation drift was reported, not fixed: the stale `spreadsheetToMarkdownTable` narrative and the `useHeatmapsAnalysis` omission from the shared-helpers §3.3 module list are already in the nitpicks log, as are the production-unconsumed analyser fields. Final Section 9 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T18-43-32.314Z/` — GREEN in compare mode against the 2026-12-08 baseline, 8/8 checks passing, 0 regressions, 0 new failures (a first invocation with the already-prefixed session ID created a fresh baseline under a double-prefixed directory; it was removed and the correct comparison re-run). Commit record: `ae170517` "feat(heatmaps): multi-context post-analysis lifecycle (Section 9)" on `feat/multi-class-analysis` (23 files, +1536/−506); this plan-record update follows in a separate commit.
- **Deviations from plan:** The plan's section-check filters are repo-root-relative (`src/frontend/src/...`) and match no files in Vitest; package-relative filters were used, as in earlier sections.
- **Follow-up implications for later sections:** None blocking. `useHeatmapsAnalysis` still returns the now production-unconsumed `analyserError` / `adapterError` scalars noted in Section 8, which a later cleanup may drop; `computeFirstAnalysedEntryFields` is deleted.

---

## Section 10 — Browser end-to-end coverage

**Status: complete.** Section checks passed: `heatmaps.spec.ts` 9/9, `heatmaps-layout.spec.ts` 1/1 and `heatmaps-multi-class.spec.ts` 8/8, stable at 40/40 repeats with two workers and retries disabled; `lint:frontend:check` and `typecheck:all` clean.

**Outcome (compacted):** Delivered multi-class browser coverage in the new `src/frontend/e2e-tests/heatmaps-multi-class.spec.ts` (eight tests) and the harness support it needs: `secondClass` / `secondClassFailure` options on `createHeatmapScenario`, a StrictMode-safe alternating per-class `getABClass` queue with a held tail, and `buildSecondClassFullDocument()` in the class fixtures. Coverage only: no production code changed, and the new specs pass against the behaviour delivered in Sections 2–9.

**Retained for later sections:**

- Harness options in `src/frontend/e2e-tests/helpers/task-heatmap-end-to-end-helpers.ts`: `createHeatmapScenario({ secondClass, secondClassFailure })`. `secondClass` serves the second class's warm-up partial in the Classes options and its document in the `getABClass` queue after the first class's; both classes share the fixture assignment definition. `secondClassFailure` (with `secondClass`) fails every second-class read to produce the partial-class notice; combine it with `classFailure` to fail every selected class. Both default to `false`, so the single-class scenario is unchanged.
- StrictMode-safe `getABClass` queue: one alternating round (first class, then second class), then eight held `deferredSuccess` entries waiting on `MULTI_CLASS_QUEUE_TAIL_SIGNAL`, which no journey releases. The tail absorbs StrictMode replays, refetches and re-reads after de-selection so one class's document can never overwrite another's first response; entries past the tail fail, and a failed refetch keeps cached data.
- `buildSecondClassFullDocument(hasEmptySubmissions = false)` in `src/frontend/e2e-tests/helpers/task-heatmap-class-fixtures.ts` mirrors `buildClassFullDocument` from `SECOND_CLASS_SNAPSHOT`; the primary builder's output is unchanged. The second class has a distinct class identity, assignment ID and two-student roster but shares the primary assignment definition, which is what lets the journeys prove definition-keyed Assignments deduplication.
- Second-class identifiers in `src/frontend/e2e-tests/helpers/task-heatmap-fixtures.ts`: `HEATMAP_SECOND_CLASS_ID = '200000000001'`, `HEATMAP_SECOND_CLASS_NAME = '8B1 Computing 2025-2026'`, `HEATMAP_SECOND_ASSIGNMENT_ID = '200000000037'`, `HEATMAP_SECOND_ASSIGNMENT_DISPLAY_TITLE = '9. Spreadsheet Model'`, `HEATMAP_SECOND_DEFINITION_KEY = '00000000-0000-0000-0000-000000000005'` (used by the distinct-second-assignment path) and `HEATMAP_SECOND_TOPIC_KEY` / `HEATMAP_SECOND_TOPIC_NAME` from the second corpus topic.
- `src/frontend/e2e-tests/heatmaps-multi-class.spec.ts`, eight tests: the second class partial is served only when `secondClass` is set; the queue serves per-class outcomes and a held tail; selecting two classes shows the Class column and both row sets; de-selecting one removes its rows and hides the column; a shared definition is one Assignments option; a partial load failure keeps the successful class and raises the sticky notice naming the failed class; all classes failing blocks the surface while the Classes control stays enabled; the summary is hidden for two classes and restored for one. Rows are located by metric-button `aria-label` prefix, and the two-class journey asserts the Class column's full rendered sequence is contiguous per class in class-name order. Run it with `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps-multi-class.spec.ts`.
- Section checks: `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps.spec.ts` and `npm run test:frontend:e2e -- src/frontend/e2e-tests/heatmaps-layout.spec.ts`.
- Convention: multi-class browser tests assert only user-visible proxies (rendered rows, headers, notices, blocking copy), never queued-lane serialisation; the queued-lane contract stays in hook unit tests.

### Implementation notes / deviations / follow-up

- **Implementation notes:** Red phase delivered by `Playwright`; the red review raised one Critical finding (the two-class contiguity assertion de-duplicated through a `Set`, so `A, B, A` would pass) and returned PASS after the assertion was changed to compare the full rendered Class-column sequence against ten primary-class entries followed by two second-class entries. Section 10 is coverage-only, so there is no green implementation: the new specs pass against the production behaviour delivered in Sections 2–9, and no separate green review was run because there is no green diff to review; the red review already covered the whole section diff. Section checks on the final tree: `heatmaps.spec.ts` 9/9, `heatmaps-layout.spec.ts` 1/1, `heatmaps-multi-class.spec.ts` 8/8, stability 40/40 repeats with two workers and retries disabled, `lint:frontend:check` clean, `typecheck:all` clean. Docs sync updated `docs/developer/frontend/frontend-playwright-e2e.md` only (+3/−2: the two-class metadata boundary, the new harness options and queue contract, and the new spec registered with the `shell-controls.ts` consumers); no new page, and `frontend-testing.md` was left unchanged because it is the Vitest guide, not an E2E inventory. The docs sync's drift report (ResponseItem's undocumented `releaseSignal`/`delayMs` fields) was logged as a nitpick. Section 10 regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T20-49-02.258Z/` — GREEN in compare mode against the 2026-12-08 baseline, 8/8 checks passing, 0 regressions, 0 new failures. Commit record: `bfda05cb` "test(heatmaps): multi-class browser journeys (Section 10)" on `feat/multi-class-analysis` (6 files, +683/−133); this plan-record update follows in a separate commit.
- **Deviations from plan:** None.
- **Follow-up implications for later sections:** The multi-class E2E harness and its conventions are available for any later Heatmaps journey; keep asserting user-visible proxies rather than queued-lane serialisation.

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

- **Implementation notes:** Verification-only section: no code changed, so there was no red/green loop or review diff. Required checks, all green on `feat/multi-class-analysis` at `6e908879`:
  1. `npm run test:frontend` — 386 test files, 3422 tests passed (370.95s).
  2. Backend sanity (see deviation): `npm run test:backend -- tests/synthetic-analysis tests/assessors` — 2 files, 27 tests passed in the `node` project; `npm run test:synthetic` — 59 files, 809 tests passed in the `synthetic-analysis` project, which owns the analysis-path backend suites.
  3. `npm run lint:frontend:check` — clean.
  4. `npm run typecheck:all` — clean.
  5. `npm run run-all-checks` — green end to end: lint, coverage across all projects, typecheck and the production GAS bundle build all succeeded (the build is the final `&&` step, so its completion proves every earlier step passed).
  - 550-line hard trigger: the longest production file is `src/frontend/src/features/assignmentWizard/assignmentWizardFormState.ts` at 497 lines; none exceeds 550.
  - Section regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T21-40-07.351Z/` — GREEN in compare mode, 8/8 checks passing, 0 regressions, 0 new failures.
- **Deviations from plan:** The plan's backend sanity command `npm run test:backend -- src/backend/Services/AssessmentService` matches no test files, because backend tests live under `tests/**/*.test.js` and no test file targets that service by path. The analysis-related backend suites were run instead, as the plan's "if the backend suite includes analysis paths" parenthetical intends.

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

- **Implementation notes:** Verification-only section: every required check was already satisfied by the docs syncs of Sections 1–9, so no document needed editing and there was no red/green loop or review diff.
  1. `frontend-data-analysis-response.md` carries the multi-class merged view model, row-key preview lookup and the multi-class page lifecycle, and no `Not implemented` marker remains anywhere in `docs/`.
  2. `frontend-shared-helpers-and-abstraction-standards.md` records the class display-name rule, the Class column builder, the selection-cascade reducer and the multi-context `usePostAnalysisTasksForClasses` entry.
  3. `data-analysis-architecture.md` records the per-class pipeline, the failure precedence and retryability, and per-class refresh behaviour.
  4. `frontend-spacing-and-padding-standards.md` records `APP_COL_WIDTH_CLASS` (`160`, Heatmaps Class column).
  5. `docs/howTos/view-results/index.md` was not touched on this branch; it stays owned by the optional teacher-tutorials section.
  6. `docs/developer/data-shapes/INDEX.md` is unchanged on the branch (no commits since the merge base).
  - Optional `@remarks` review: all four behaviours are documented where non-obvious — the non-restoring cascade in `selectionCascade.ts`, instance-level `sourceAssignments` in `useHeatmapsPreview.ts`/`useHeatmapsPageData.ts`, the zero-instance skip in `useHeatmapsAnalysis.ts`, and per-class feedback generations in `usePostAnalysisTasks.ts`.
  - Section regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T22-01-52.973Z/` — GREEN in compare mode, 8/8 checks passing, 0 regressions, 0 new failures.
- **Deviations from plan:** None.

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

- **Implementation notes:** Run with the user's approval. The Playwright agent captured the Heatmaps builder empty state at 1280×720 using the same runtime mock scenario as the existing screenshot test (Classes control visible, plural placeholder, no class selected) into `.opencode/scratchpad/view-results-heatmap-builder.png`; the Docs agent moved it over `docs/howTos/view-results/images/view-results-heatmap-builder.png` and updated `docs/howTos/view-results/index.md`:
  - "Choose a class to begin." is replaced by "Choose one or more classes to begin; an assignment shared by several classes appears once in the **Assignments** control."
  - A new sentence covers the Class column: with more than one class selected, a student in two classes appears as a separate row for each.
  - Alt text is now "The Heatmaps page with the Classes control and no class selected"; the image sits immediately after the paragraph.
  - No singular placeholder remains anywhere in `docs/`. `docs/howTos/index.md`, `docs/README.md`, `mkdocs.yml` and the image reference all resolve and needed no edit.
  - Only the tutorial and its image changed; no source, test or fixture file was touched.
  - Section regression gate report: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T22-27-44.543Z/` — GREEN in compare mode, 8/8 checks passing, 0 regressions, 0 new failures.
  - Commit: `4c2ff6c2` "docs(howtos): multi-class Heatmaps tutorial and screenshot" on `feat/multi-class-analysis`; `git push` succeeded (`1e21fb93..4c2ff6c2`).
- **Deviations from plan:** None.

---

## Post-implementation cleanup (De-Sloppification)

### Objective

Final quality pass after every section: inspect the delivered production and test-support code for AI-slop, duplication, dead code and stale comments, then apply in-scope cleanups through the Implementation → Code Reviewer loop.

### Applied batches (each reviewed PASS)

1. **UI batch.** Moved `classDisplay*` and `classHeatmapColumns` into `features/shared/class/` (mandatory domain-folder rule); removed the dead `AssignmentPartialEntry.definitionKey` and collapsed its memos; removed the redundant `<SelectionSummary>` render gate; exported and reused the class-name comparator; widened `resolveClassDisplayName` to accept nullish input.
2. **Derivation consolidation.** One memoised definition scan in `useHeatmapsSelectionModel`; one triple-nested preview expansion; one `buildMergedRowKey`/`ROW_KEY_SEPARATOR` owned by `heatmapAdapter.merged.multiClass.ts`. Review follow-up routed the hook back through `deriveHeatmapsSelectionOptions` so production and harnesses share one derivation.
3. **Dead-seam removal.** Deleted the production-dead `computeHeatmapsSurfaceState`; removed the unused `expandedAssignmentIds` and `selection` returns; removed the unused `selectedAssignmentIds` analysed-class field. Review follow-up restored direct ordering coverage for `expandDefinitionAssignmentIds`.
4. **Docs pass** reconciled old module paths, `buildMergedRowKey` ownership, the `deriveHeatmapsSelectionOptions` wording and the nullish display-name contract in the frontend and data-shape docs and `SPEC.md`.

- Commit: `1630d143` "refactor(heatmaps): de-slop cleanup from final inspection"; `git push` succeeded (`f97a0ddc..1630d143`).
- Final post-cleanup comparison: `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-11T06-34-45.411Z/` — GREEN in compare mode, 8/8 checks passing, 0 regressions, 0 new failures against the 2026-12-08 baseline.

### Recorded follow-ups (in-scope findings not actioned in this pass)

The 59 changed spec files were not part of the de-slop pass; their sections' Code Reviewer passes cover them. The remaining findings are recorded here rather than discarded:

- **Production dead seams:** `analyserResult` is still returned from `useHeatmapsAnalysis`/`HeatmapsPageData`, and `analyserError`/`adapterError` are retained only for spec pins; the `classDocuments`, `loadedClassIds` and `deferredClassIds` seam fields still have no production consumer.
- **Stabiliser gates (needs a user decision):** `useHeatmapsAnalysis`, `useHeatmapsPreview` and `useHeatmapsPageData` keep comparison/committed-state machinery whose comments attribute the need to test-double instability (root `AGENTS.md` §2.1 rule 8). Removing it requires stable doubles or a recorded exception.
- **Minor production hygiene:** dataset-trust predicate versus the shared blocking reason; inline metric cell shapes versus `HeatmapCell`; duplicated exclusion helper; unreachable pipeline/status fallbacks; one-caller `attach` wrapper; over-exported helper; stale comments; JSDoc formatting.
- **Test-support consolidation:** repeated query/pipeline doubles across three `useHeatmapsPageData` harnesses; four hand-built `ClassHeatmapProjection` builders; medium-corpus loading split across harnesses; single-caller E2E helper chain; duplicated notification-host capture; three host-wrapper compositions; unused exports; a misleading fixture name; a stale comment; a preview-state type; a default parameter; schema-less corpus parsing.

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

| Finding                                                                                                                                                                                                                                                                                                     | Severity | Scope rationale                                                                                                                                                                                                                    | Evidence                                                                                                                                                                                                                                                                  | Disposition | User decision                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classes control has no loading indicator and is never disabled during warm-up loading, although `MULTI_CLASS_HEATMAP_LAYOUT.md` states 1/3 require both.                                                                                                                                                    | Material | Section 2's plan surface does not authorise changing the shared `SelectAllDropdownHeader` or exposing the class-partials dataset state needed to distinguish loading from failure; the plan pins reuse with no new overflow props. | Red batch 3a report: `classPartials === null` covers both loading and failure, and the SPEC keeps the control enabled on failure.                                                                                                                                         | noted       | —                                                                                                                                                                                      |
| E2E flake: `classes-crud-bulk-progress.spec.ts` "set cohort shows progress modal with correct verb and count updates" timed out once, then passed on retry during the Section 2 regression gate.                                                                                                            | Material | Pre-existing flake in the unrelated Classes CRUD journey; Section 2 does not change that surface.                                                                                                                                  | Section 2 gate raw E2E JSON: `flaky: 1` (passed on retry).                                                                                                                                                                                                                | noted       | Accepted by user as tech debt on 2026-12-08; do not repair as part of this plan.                                                                                                       |
| E2E flake: `heatmaps.spec.ts` "opens a cell preview from the merged table" timed out once waiting for a merged-table cell button under full-suite parallel load, then passed on retry in the final Section 2 gate.                                                                                          | Material | Not reproducible standalone: 10/10 passes with retries disabled, so it is load-related timing, not a deterministic defect in the migrated journey.                                                                                 | Final Section 2 gate raw E2E JSON: `expected: 355, unexpected: 0, flaky: 1`; standalone `--repeat-each=10 --retries=0` → 10 passed.                                                                                                                                       | noted       | Accepted by user as tech debt on 2026-12-08 ("accept those E2E flakes as tech debt").                                                                                                  |
| 18 merged-preview E2E failures: preview popover score statuses and source links are missing in the merged table (`assessment-error-merged-previews.spec.ts`, `task-preview-source-link*.spec.ts`) because merged lookups are `classId::studentId`-keyed while the table resolves cells by bare `studentId`. | Material | Section 6 owns the preview pipeline, but the table's `record.rowKey ?? record.studentId` consumption is Section 7's authorised surface.                                                                                            | Section 6 gate report `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-09T20-27-18.524Z/`: FAILING, 19 regressions, 18 new failures; e.g. `toHaveCount` expected 1 received 0 for `getByRole('status', { name: 'Completeness score: E' })`. | approved    | User accepted as debt on 2026-12-09 and directed Section 7 to fix the lookup and pass the full gate. Resolved: Section 7 gate GREEN on 2026-12-10 (0 regressions, 0 new E2E failures). |
| Pre-existing `max-lines` lint warning in `src/frontend/src/test/heatmapBuilderSurfaceTestHelpers.ts` (502 lines, untouched by Section 7) is counted as a regression by the regression checker.                                                                                                              | Material | Not caused by Section 7: the file predates the section and was unchanged; the checker's baseline predates its growth.                                                                                                              | Section 7 gate report `.ts-regression-checker/reports/session-feat-multi-class-analysis/runs/2026-12-10T00-56-15.787Z/`: frontend-lint-check failing with the max-lines warning; identical at the Section 6 gate.                                                         | approved    | User authorised clearing it on 2026-12-10; decomposed (502 → 193 lines) and Code Reviewer passed with no findings.                                                                     |

Nitpicks log: `.opencode/scratchpad/<branch-slug>-deferred-findings.md` (created by the implementer when the first nitpick is deferred).

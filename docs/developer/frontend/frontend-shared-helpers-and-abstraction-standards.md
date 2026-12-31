# Frontend Shared Helpers and Abstraction Standards

This document is the policy for shared-helper discovery and abstraction decisions in `src/frontend`. For topic-specific docs, see [Other canonical docs](#relationship-to-other-canonical-docs).

## Purpose and scope

Use this policy to decide whether to:

- reuse an existing helper
- extend an existing helper
- keep logic local
- extract a new shared helper

It applies to production frontend source under `src/frontend/src/**`.

## Reuse-first rule

Before creating any new helper, you must:

1. identify the behaviour you want to share
2. check the [canonical helper map](#canonical-helper-map-check-these-first)
3. prefer extending an existing helper when it keeps that helper coherent
4. create a new helper only when no suitable helper exists

Do not create a new helper only to move code out of a large file.

## Canonical helper map (check these first)

### Server-state and query contracts

- Query keys: `src/frontend/src/query/queryKeys.ts`
- Shared query definitions and warm-up contracts: `src/frontend/src/query/sharedQueries.ts`
- Query invalidation helpers: `src/frontend/src/query/queryInvalidationHelpers.ts`
- Query client foundation/provider: `src/frontend/src/query/queryClient.ts`, `src/frontend/src/query/AppQueryProvider.tsx`
- See [React Query and Prefetch Policy](frontend-react-query-and-prefetch.md) for query-key and invalidation rules.

### Hooks and derivation helpers

- Page dataset-state hook and blocking-reason resolver: `src/frontend/src/hooks/usePageDataset/usePageDataset.ts`
- Once-only conditional callback hook: `src/frontend/src/hooks/useLogOnce.ts`
- Post-analysis extension point: `src/frontend/src/hooks/usePostAnalysisTasks.ts`
- Page eligibility wrappers: `src/frontend/src/hooks/usePagePostAnalysisTasks.ts`
- Post-analysis feedback: `src/frontend/src/hooks/postAnalysisFeedback.ts`
- Post-analysis invalidation: `src/frontend/src/hooks/postAnalysisInvalidation.ts`
- Task diagnostics: `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisDiagnostics.ts`
- Multi-class post-analysis extension: `src/frontend/src/hooks/usePostAnalysisTasksForClasses.ts`
- See [Data Analysis Architecture](data-analysis-architecture.md#shared-post-analysis-lifecycle-and-extension) for lifecycle and registration rules.

### Error and transport helpers

- Unknown-error helpers: `src/frontend/src/errors/normaliseUnknownError.ts`
- Blocking-load trust-boundary helper: `src/frontend/src/errors/blockingLoadError.ts`
- Blocking-error config resolver: `src/frontend/src/errors/blockingConfig.ts`
- Transport error contract: `src/frontend/src/errors/apiTransportError.ts`
- Frontend logger: `src/frontend/src/logging/frontendLogger.ts`
- API transport: `src/frontend/src/services/apiService.ts`
- Sequential API request queue: `src/frontend/src/services/api/apiQueue.ts`
- See [Frontend Logging and Error Handling](frontend-logging-and-error-handling.md) for logging policy.

### Feature-shared helpers (existing local precedents)

- Class-page assignment warm-up: `src/frontend/src/features/classPage/useClassPageAssignmentPrefetch.ts`
- Heatmaps preview-query support: `src/frontend/src/features/taskHeatmap/heatmapsPreviewQueries.ts`
- Heatmaps pipeline orchestration: `src/frontend/src/features/taskHeatmap/heatmapsPipeline.ts` — synchronous analyser/adapter orchestration and diagnostics; see [Heatmaps hook seams](data-analysis-architecture.md#heatmaps-hook-seams).
- Classes table shaping/filtering: `src/frontend/src/features/classes/table/ClassesTable.helpers.ts`
- Classes bulk-mutation orchestration: `src/frontend/src/features/classes/bulk/runQueuedBatchMutation.ts`
- Classes batch-mutation shared types: `src/frontend/src/features/classes/bulk/batchMutationEngine.ts`
- Classes metadata bulk-update: `src/frontend/src/features/classes/bulk/bulkMetadataUpdateFlow.ts`
- Classes query refresh/invalidation: `src/frontend/src/features/classes/bulk/queryInvalidation.ts`
- Classes bulk-mutation outcome resolution: `src/frontend/src/features/classes/bulk/bulkMutationResolution.ts`
- Classes bulk-mutation failure copy: `src/frontend/src/features/classes/bulk/bulkMutationFailureMessages.ts`
- Reference-data workflow helpers: `src/frontend/src/features/referenceData/manageReferenceDataHelpers.ts`
- Year-group presentation ordering: `src/frontend/src/features/referenceData/yearGroupSorting.ts`
- Classes bulk form modal scaffold: `src/frontend/src/features/classes/bulk/BulkFormModalScaffold.tsx`
- Reference-data modal family: `src/frontend/src/features/referenceData/` (`ReferenceDataManagementModalScaffold.tsx`, `manageReferenceDataDialogs.tsx`, `InlineDialog.tsx`, `ReferenceDataInitialLoadingState.tsx`)
- Cross-feature re-run entry contract: `src/frontend/src/features/shared/reRunAssessmentContext.ts`
- Cross-feature baseline-availability type: `src/frontend/src/features/shared/baselineAvailability.ts`
- Cross-feature averages-basis mode props: `src/frontend/src/features/shared/averagesBasisModeProps.ts`
- Class display-name rule: `src/frontend/src/features/shared/class/classDisplay.ts`
- Class column builder: `src/frontend/src/features/shared/class/classHeatmapColumns.tsx`
- Selection-cascade reducer: `src/frontend/src/features/taskHeatmap/selectionCascade.ts`
- Partial-class notice owner: `src/frontend/src/features/taskHeatmap/partialClassNotice.ts`

Feature-scoped helpers should stay feature-scoped unless there is proven cross-feature reuse.

### Shared test helpers

Shared test-helper modules (fixtures, mock setup, harnesses, assertion helpers) live under `src/frontend/src/test/**`. [Frontend Testing](frontend-testing.md#finding-shared-helpers) lists the core helpers and the `find`, `grep` and `graphify` commands for discovering the rest; document each helper's purpose in its own file header.

- Production page copy for assertions: `src/frontend/src/pages/pageContent.ts`

Test helper placement rules remain governed by `docs/developer/frontend/frontend-testing.md`.

### Shared presentational components

- `PageNavCard` `wrapActions`: `src/frontend/src/components/PageHeader/PageHeader.tsx`
- `ImageRenderer`: `src/frontend/src/components/ImageRenderer/ImageRenderer.tsx`
- `MarkdownRenderer`: `src/frontend/src/components/MarkdownRenderer/MarkdownRenderer.tsx`
- `AveragesBasisControl`: `src/frontend/src/components/AveragesBasisControl/AveragesBasisControl.tsx`
- `SelectAllDropdownHeader`: `src/frontend/src/features/taskHeatmap/SelectAllDropdownHeader.tsx`

### Student-name helpers

- `splitStudentName` and `compareStudentNamePart`: `src/frontend/src/utils/splitStudentName.ts`
- Shared Forename/Surname Ant Design columns: `src/frontend/src/features/shared/studentNameTableColumns.tsx`
- Student-name row ordering: `src/frontend/src/services/dataAnalysis/compareStudentNames.ts`

### Data analysis display and projection helpers

- Metric display family: `src/frontend/src/services/dataAnalysis/metricDisplay/`
- Heatmap projection: `src/frontend/src/services/dataAnalysis/heatmapAdapter.ts`, `heatmapAdapter.merged.ts`, `heatmapAdapter.merged.multiClass.ts`
- Class summary calculation: `src/frontend/src/services/dataAnalysis/classSummaryAnalyser.ts` with adjacent `classSummary.zod.ts`
- See [Data Analysis Architecture](data-analysis-architecture.md) for the analyser package inventory and hook seams.

### Assignment and definition helpers

- Assignment transport: `src/frontend/src/services/assignmentAssessment/`
- Assignment-read normalisation owners: `src/frontend/src/services/assignmentAssessment/assignmentReadNormalisation.ts`, `assignmentReadItemValidation.ts`, `assessmentResult.zod.ts`
- Effective weighting and coercion: `src/frontend/src/services/assignmentDefinition/assignmentDefinitionUtilities.ts`

### Shared input components

- `SelectWithAddNew`: `src/frontend/src/components/SelectWithAddNew/SelectWithAddNew.tsx`

### ABClass metadata schema

- ABClass metadata schema family: `src/frontend/src/services/abClass/abClassMetadata.zod.ts`
- Mutation request schemas: `src/frontend/src/services/abClass/abClassMutations.zod.ts`
- Queued mutation wrappers: `src/frontend/src/services/abClass/abClassMutationService.ts`
- Pure metadata refresh helpers: `src/frontend/src/services/dataAnalysis/postAnalysis/metadataProjection.ts`
- Metadata task identity: `src/frontend/src/services/dataAnalysis/postAnalysis/postAnalysisTasks.ts`
- Metadata task entry: `src/frontend/src/services/dataAnalysis/postAnalysis/refreshABClassMetadata.ts`
- See [ABClass data shape](../data-shapes/abclass.md) for the metadata contract.

## Extraction decision rules

### Keep logic local when

- there is one call site and no clear independent contract
- extraction would only rename existing code without removing duplication
- extraction introduces a large prop or argument pass-through surface

### Extend an existing helper when

- the new behaviour matches the helper's existing responsibility
- call sites already depend on that helper contract
- extension reduces repeated logic in active call paths

### Create a new helper when

- at least two active call sites need the same behaviour now, or
- one call site exists now but a documented near-term second call site is in the accepted scope, and
- the helper owns a coherent contract (not only a pass-through wrapper)

## Anti-patterns to reject

Reject these patterns during implementation and review:

- single-caller wrapper extraction that does not own an independent contract
- duplicated orchestration skeletons copied across handlers instead of descriptor-driven derivation
- a parallel derivation, preview or query path beside an existing owner
- duplicated routing render sources for the same navigation key set
- mirrored validation error state where two stores track the same errors without distinct responsibilities
- ad-hoc helper modules created without checking the canonical helper map

### Library behaviour notes

- `Select.optionRender` exposes no `selected` flag; derive option state from controlled-value membership.
- Expose a disabled control's reason both as a hover `Tooltip` and an sr-only `aria-describedby` node, with an intermediate `<span>` around the `Tooltip`'s cloned child so the binding survives.
- `Table.defaultSortOrder` does not apply the initial sort in the installed version; pre-sort `dataSource` (for example `rows.toSorted(compareStudentNames)`).
- A disabled `Button` needs a `<span>` wrapper for its tooltip, because `Tooltip` does not trigger on a disabled button.
- Ant Design `Select` advances its internal selection before `onChange` runs, so intercepting the `Add new` sentinel in `onChange` alone cannot stop it appearing as the displayed label; `SelectWithAddNew` owns its own selection.

## Placement and naming

- Keep cross-feature helpers in stable shared domains (`query`, `errors`, `logging`, `services`) when the contract is genuinely cross-feature.
- Keep feature-specific helpers inside the owning feature folder.
- Name helpers by the contract they provide, not by where they were extracted from.
- Prefer explicit function exports and typed return contracts.
- Folder conventions, including domain-folder grouping and the `utils/` layout: `docs/developer/frontend/frontend-architecture.md`.

## Review and PR checks

For frontend changes that add or modify helpers, include a short helper audit in the PR description:

- which existing helpers were checked
- whether logic was reused, extended, kept local, or extracted
- why extraction was justified when a new helper was introduced

Reviewer checks:

1. no unjustified one-caller abstraction extraction, and no duplicated shared-helper logic (treat duplicated helper logic as a Critical review issue)
2. no duplicated orchestration added where descriptor/config derivation is feasible
3. no duplicate source of truth for routing/render mapping
4. no duplicated validation-error source of truth without explicit contract boundaries

## Relationship to other canonical docs

This document defines helper discovery and abstraction rules.

Use topic-specific docs for runtime policy details:

- Frontend component agent guidance: `src/frontend/AGENTS.md`
- React Query and prefetch policy: `docs/developer/frontend/frontend-react-query-and-prefetch.md`
- Loading, width, and busy-state semantics: `docs/developer/frontend/frontend-loading-and-width-standards.md`
- Logging and error-handling policy: `docs/developer/frontend/frontend-logging-and-error-handling.md`
- Testing helper and harness policy: `docs/developer/frontend/frontend-testing.md`
- Shell navigation and motion policy: `docs/developer/frontend/frontend-shell-navigation-and-motion.md`

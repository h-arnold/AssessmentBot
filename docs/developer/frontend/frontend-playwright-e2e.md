# Frontend Playwright E2E Testing Guide

## Overview

This guide covers Assessment Bot's Playwright browser journeys, runtime mock queues and project-specific browser interaction rules. Apply the [E2E policy](../testing/testing-policy.md#e2e-policy) before adding or changing a spec: critical journeys and browser-only assertions belong in Playwright; lower-layer behaviour belongs in Vitest.

For unit/component testing, see [Frontend Testing](frontend-testing.md).

## Commands

From repository root:

```bash
# Full Playwright E2E suite (pass/fail gate)
npm run test:frontend:e2e

# Run a single spec file
npm run test:frontend:e2e -- e2e-tests/auth-status.spec.ts

# Run a specific test by name
npm run test:frontend:e2e -- e2e-tests/auth-status.spec.ts -g "shows a loading status region while authorisation is still loading"

# Interactive modes (for debugging only)
npm run test:frontend:e2e -- --ui
npm run test:frontend:e2e -- --headed --debug
```

### Type-checking E2E tests

Playwright transpiles specs using `tsconfig.e2e.json` but does not type-check them. Run `npm run typecheck:all` to check the E2E project and the other TypeScript projects; CI and the pre-commit hook run the same command. See [TypeScript and ESLint Configuration Hierarchy](../builder/TypeScriptAndLintConfigHierarchy.md) for the project list.

### Chromium Installation

Install Chromium before the first Playwright run. On a fresh machine or CI runner without OS dependencies, use the `--with-deps` form; it installs OS-level packages and requires root, as in `.devcontainer/post-create.sh` and `.github/workflows/ci.yml`. Use the plain form only when those dependencies are already present.

```bash
# Browser only; system dependencies already present
npm --prefix src/frontend exec -- playwright install chromium

# Fresh machine or CI runner; includes OS dependencies and requires root
npm --prefix src/frontend exec -- playwright install --with-deps chromium
```

If Chromium or its dependencies go missing, reinstall with the appropriate form and rerun the affected specs:

```bash
npm run test:frontend:e2e
```

## Test File Structure

Specs live in `src/frontend/e2e-tests/**/*.spec.ts`; Playwright configuration is in `src/frontend/playwright.config.ts`. Runtime mocks and scenario types are under `src/frontend/e2e-tests/shared/`, with feature-specific helpers under `src/frontend/e2e-tests/helpers/`.

### Class-page prefetch consumes the `getAssignment` queue

Opening a class page prefetches the three newest assignments (`updatedAt` descending) through `useClassPageAssignmentPrefetch`, so those reads consume the head of the `getAssignment` queue in prefetch order. A heatmap read for the same assignment shares its query key and is a cache hit rather than another request.

Put a journey's controlled payload in the slot matching its prefetch position, not automatically in the first slot. The assessment-error journeys use `CLASS_PAGE_PREFETCH_ASSIGNMENT_IDS` and `warmUpQueue`; the shared legacy helper is `e2e-tests/helpers/legacy-assignment-results-journeys.ts`. A `deferredSuccess` in the opened assignment's slot holds the preview pending, and a `failureEnvelope` there settles it failed.

Where the canonical corpus lacks a full record for a prefetch slot, preserve the existing helpers' schema-valid canonical filler boundary; do not invent, relabel or rewrite records. The prefetch contract is owned by [Frontend React Query and Prefetch Policy](frontend-react-query-and-prefetch.md#current-view-entry-prefetches).

## Behaviour split: Vitest vs Playwright

The [testing policy](../testing/testing-policy.md#test-levels-and-the-test-of-record) owns test levels, the one-test-of-record rule, critical journeys and the browser-only threshold. Its [E2E policy](../testing/testing-policy.md#e2e-policy) includes the disputed-area tests of record; apply its [review questions](../testing/testing-policy.md#review-questions) before adding a journey.

For frontend-specific decision examples, see [Behaviour split: Vitest vs Playwright](frontend-testing.md#behaviour-split-vitest-vs-playwright).

## Runtime Mock Infrastructure

`installRuntimeMock(page, scenario)` installs a browser-side `google.script.run` mock before navigation. Each backend method has an ordered `ResponseItem` queue; calls consume entries in order. Unknown methods and exhausted queues fail instead of silently returning success. Install the mock before `page.goto()` so the app never renders with stale defaults.

The exported scenario and response contracts live in `src/frontend/e2e-tests/shared/runtimeMockTypes.ts`; the installer and dispatch inventory live in `src/frontend/e2e-tests/shared/endToEndRuntimeMocks.ts`.

### RuntimeScenario Type

A `RuntimeScenario` maps backend method names to ordered `ResponseItem` queues. Use the exported type and its registrations rather than copying a partial type into a spec.

### ResponseItem Types

Response kinds and hold options are defined in `runtimeMockTypes.ts`. Success and failure envelopes are serialised before they reach the shared harness; transport failures call the failure handler with an `Error`. Deferred responses wait for an explicit release.

For void/delete methods, follow [Void/delete response guidance](frontend-testing.md#voiddelete-response-guidance-data-null-required), including the `data: null` requirement for `RuntimeScenario` entries. `startAssessmentRun` returns `{ requestId: string }`, validated by `StartAssessmentRunResponseSchema`; see [ProgressTracker](../data-shapes/progress-tracker.md).

`installRuntimeMock` serialises success and error envelopes with `JSON.stringify` before handing them to the shared harness, mirroring the backend string transport and preserving `null` properties. Do not pass a raw envelope object to `successHandler` from a new mock path. See [GAS serialisation fidelity](frontend-testing.md#gas-serialisation-fidelity-rule) and the [transport envelope](../data-shapes/transport-envelope.md#string-transport).

### Installing Mock Scenarios

When adding a backend method, register it in `RuntimeScenario`, the installer's `allMethods` inventory and the relevant scenario factory. Do not add a fallback success for an unregistered method or an exhausted queue.

Post-analysis metadata journeys use the registered `upsertABClass` and `updateABClass` queues and the shared `e2e-tests/helpers/post-analysis-metadata-scenarios.ts` owner for changed-write and newer-version scenarios. Preserve strict dispatch and the canonical historical-source boundary; do not duplicate that setup in a new spec.

Feedback journeys retain enabled/focused keyboard preconditions and stable-geometry polling without arbitrary sleeps or weakened retries and assertions. Browser and Node coverage ownership is in [Frontend Testing](frontend-testing.md#post-analysis-metadata-browser-and-node-integration-coverage).

### Scenario Factory Pattern

Use scenario factories rather than constructing every `RuntimeScenario` inline. `createAssessTaskScenario` is owned by `e2e-tests/helpers/classes-page-end-to-end-helpers.ts`; shared factories live in `shared/runtimeMockScenarios.ts`. Extend the relevant factory with an explicit queue for the documented scenario, and do not add speculative defaults or a parallel builder.

### Tracking Backend Calls

Use `getMethodCalls(page)` to verify request identity and order during preflight and to support an outcome assertion. It is not a substitute for asserting user-visible behaviour: mock-interaction-only tests are vacuous under the [testing policy](../testing/testing-policy.md#vacuous-tests).

### Deferred Response Pattern for Loading States

Use `deferredSuccess` and `deferredFailure` with `releaseNextDeferredSuccess(page)` to hold and release actual requests; the release function handles the next deferred response whatever its kind. Use `releaseRuntimeSignal` for entries held by a named `releaseSignal`. Match entries and releases to the verified request lifecycle, without arbitrary sleeps or weakened retries and assertions. The helper JSDoc in `shared/endToEndRuntimeMocks.ts` owns the release contract.

## React 19 StrictMode Double-Effect Rule (Critical)

The Vite dev server runs React StrictMode, but queue size must follow the observed request lifecycle rather than a blanket doubling rule. Account for effect replay, React Query deduplication, prefetch, retries and remounts; verify arguments and order with `getMethodCalls(page)` during preflight.

Provide one response per actual call, including a verified repeated call, and release only the responses belonging to the active session. Existing factories may already encode their verified queues, so inspect custom overrides rather than copying queue sizes. If a record is unavailable, use the API's truthful nullable or failure contract rather than rewriting another record's identity.

## Ant Design Interaction Patterns

### Select Component

Do not use Playwright's built-in `selectOption` for an Ant Design `Select`. Use the project helper `selectVisibleOption(page, label)` from `shared/endToEndRuntimeMocks.ts`, then assert the selection's outcome. For placeholder queries, follow [Select placeholder text](frontend-testing.md#select-placeholder-text) and use Playwright's `page` locators rather than Vitest's `screen` queries.

### Keyboard Input Requires an Enabled, Focused Select

Before keyboard input, assert that the target control is enabled and focused. Open the popup with a keydown such as `ArrowDown`, then set the whole label with `page.keyboard.insertText(label)` rather than `page.keyboard.type()`. `insertText` sends no keydown, and the controlled search value can lose characters if a re-render occurs between keystrokes.

Before `Enter`, assert that the exact-text filtered option has count 1 and is visible. After `Enter`, assert that the selection landed on that option: the chosen label for a single-select, or the selected row for a multiple-select. Keep the keyboard path where the control has no pointer target; do not use sleeps, extra retries or weaker assertions to hide a precondition failure.

### Select Popup Readiness Before Option Clicks

At ready-sensitive seams, including the Select Add new, stale-recovery and Classes bulk-create journeys, call `waitForSelectPopupReady(option)` immediately before the ordinary option click. The helper is `e2e-tests/helpers/select-popup-readiness.ts`; its JSDoc owns the motion and placement checks for the body-portalled popup.

The helper only observes the browser. It does not click, scroll, select, sleep, force, retry or disable motion, and it adds no queue entries or mock changes. The caller retains the normal click and its actionability checks.

Do not apply this as a blanket rule for every Select, click twice, use keyboard input to bypass the ready-sensitive click, add sleeps or disable animation globally, or move the readiness wait into the shared `selectVisibleOption` helper.

### Modal Mask (Backdrop) Clicks

For browser mask-close journeys, click `.ant-modal-wrap` near its edge rather than `.ant-modal-mask`; the installed dialog component handles the wrap. Assert the dialog's closed state as the outcome.

### Typography.Text Visibility

The Task Preview Card popover specs use scoped structural and count assertions instead of `toBeVisible()` on Ant Design `Typography.Text`; see `e2e-tests/task-preview-card.spec.ts`. Keep the assertion tied to the rendered content or accessible outcome rather than replacing it with a class-name-only check.

### Sticky Table Split Render

Follow [Sticky student tables render as a split](frontend-testing.md#sticky-student-tables-render-as-a-split) for the shared DOM and accessible-name rules. In Playwright, use the structural bases in `e2e-tests/helpers/sticky-table-locators.ts`; never resolve a sticky student table by accessible name.

The `.ant-table-sticky-scroll` bar renders only while the body overflows horizontally and its scroll region crosses the viewport bottom, so poll for its presence rather than asserting synchronously. Keep journey composition in the spec and measurement primitives in `sticky-table-scroll-geometry.ts`.

On narrow Class page journeys, separate table overflow from existing page chrome: compare document `scrollWidth` with the table card hidden and shown. Apply the strict document no-overflow assertion only to the standalone Heatmaps journey whose fluid frame stays overflow-free.

## Geometry Assertion Stabilisation

For Classes CRUD modal geometry, use the project-controlled scaffold and the helpers in `e2e-tests/helpers/classes-crud-modal-layout.ts`. Measure the `.ant-modal-body > .ant-flex` scaffold with `offsetLeft` and `offsetWidth` rather than `boundingBox()`, so the modal entrance transform cannot supply intermediate visual dimensions. Keep the scaffold full-width and preserve the specified tolerances.

Recalibrate tolerances only after repeated deterministic runs, not after a single pass. Use focused repeated runs with serialised workers when validating a threshold:

```bash
npm run test:frontend:e2e -- e2e-tests/classes-crud-manage-cohorts.spec.ts -g "Create cohort button" --repeat-each=10 --workers=1
```

The [Known Flaky Tests catalogue](../known-flaky-tests.md#geometry-assertion-tests-ant-design) records the current geometry flake and its mitigation. The [E2E policy](../testing/testing-policy.md#e2e-policy) owns whether a measured-layout assertion justifies a browser test.

## Shared Helpers and Imports

Use the existing scenario, locator and geometry owners referenced above; extend them rather than adding parallel queue, fixture or assertion builders. Discover additional helpers from `src/frontend/e2e-tests/shared/`, `src/frontend/e2e-tests/helpers/` and their JSDoc instead of maintaining a duplicate inventory here.

### Scenario and fixture ownership

Assess-task dialog and definition-picker interactions stay in `e2e-tests/helpers/classes-assess-task-journeys.ts`. Serialise class partials for `addInitScript` with `toPlainClassPartials(classPartials)` from `src/frontend/src/test/classes/classesPageTestHelpers.ts`; card ordering and tie-breaking remain in the Vitest suites `src/frontend/src/pages/ClassesPage.cards.spec.tsx` and `src/frontend/src/pages/classesPageModel.sorting.spec.ts`, not new Playwright copies.

`createHeatmapScenario` in `e2e-tests/helpers/task-heatmap-end-to-end-helpers.ts` owns the Heatmaps queues, including the equal-version metadata boundary that keeps the background metadata task on its no-op path and the multi-class alternating queue with its held tail. Supplied metrics remain fixture evidence, not an analysis oracle. Extend that owner rather than building a competing scenario or blindly duplicating entries; replays and refetches must not overwrite a class's first response.

Class metadata browser fixtures use detached clones of committed canonical snapshots; `task-heatmap-class-fixtures.ts` owns the class-snapshot and score builders; `classes-crud-mock-runtime.ts` owns the Classes CRUD transport-mock installation. Assessment-error and legacy journeys extend their existing fixture and journey owners, validate full records through transport schemas, and retain controlled variants rather than adding parallel fixtures. Legacy variants clone canonical JSON and change only the documented read marker, retaining real scores, reasoning, artefacts and feedback.

Heatmaps selection-bar specs use the exported control indices in `e2e-tests/helpers/shell-controls.ts` rather than copying numeric positions. Canonical fixture selection and expectation derivation follow [Synthetic Test Data](../testing/synthetic-test-data.md#policy-canonical-fixtures-for-tests). For the `src/test/**` import boundary and shared Vitest helpers, see [Shared test helpers](frontend-testing.md#shared-test-helpers).

Apply the [large-file decomposition rule](frontend-architecture.md#large-file-decomposition) when a touched spec needs splitting.

### Mandatory `apiHandler` Mock Rule

Follow the [Mandatory `apiHandler` mock rule](frontend-testing.md#mandatory-apihandler-mock-rule). For Playwright init scripts, inline `googleScriptRunApiHandlerFactorySource` from `src/frontend/src/test/googleScriptRunHarness.ts` inside `page.addInitScript(...)`; do not introduce ad-hoc mocks.

### Classes CRUD Harness Continuity

Extend `src/frontend/e2e-tests/classes-crud.harness.spec.ts` and its shared queues and helpers for policy-approved Classes CRUD journeys. Do not create a parallel harness or duplicate backend queueing logic. Keep load-state, failure-state and ordering semantics aligned with the shared fixtures, and consume the same primitives in any new spec that satisfies the [E2E policy](../testing/testing-policy.md#e2e-policy).

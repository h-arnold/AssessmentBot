# Frontend Playwright E2E Testing Guide

## Overview

This document covers Playwright browser end-to-end testing for the Assessment Bot frontend.
It is the reference for E2E test patterns, the runtime mock infrastructure, and
Ant Design interaction patterns in a real browser. The installed Ant Design version is pinned
in `src/frontend/package.json`.

For unit/component testing with Vitest, see `frontend-testing.md`.

## Commands

From repository root:

```bash
# Full Playwright E2E suite (pass/fail gate)
npm run test:frontend:e2e

# Run a single spec file
npm run test:frontend:e2e -- e2e-tests/auth-status.spec.ts

# Run a specific test by name
npm run test:frontend:e2e -- e2e-tests/auth-status.spec.ts -g "shows Authorised when backend returns true"

# Interactive modes (for debugging only)
npm run test:frontend:e2e -- --ui
npm run test:frontend:e2e -- --headed --debug

# Focused repeated runs for flakiness validation
npm run test:frontend:e2e -- e2e-tests/classes-crud-manage-cohorts.spec.ts -g "Create cohort button" --repeat-each=10 --workers=1
```

### Type-checking E2E tests

Playwright transpiles specs using `tsconfig.e2e.json` but does not type-check them, so a type error
in an E2E spec does not fail a Playwright run. Type-check the E2E project with:

```bash
npm run typecheck:all
```

`typecheck:all` is also run by CI and the pre-commit hook. For the full project list, see
[TypeScript and ESLint Configuration Hierarchy](../builder/TypeScriptAndLintConfigHierarchy.md).

### Chromium Installation

Before the first Playwright run on a fresh machine, dev container, or CI image:

```bash
npm --prefix src/frontend exec -- playwright install chromium
```

If Chromium or its system dependencies go missing, reinstall and rerun:

```bash
npm --prefix src/frontend exec -- playwright install chromium
npm run test:frontend:e2e
```

> **Note on `--with-deps`:** `playwright install --with-deps` installs the OS-level
> system dependencies and requires root. It is only valid on a fresh machine,
> dev container, or CI runner where the command runs as root. Inside the Docker
> container the system dependencies are already installed at image build time and
> opencode runs as a non-root user, so use the plain `playwright install chromium`
> form above. The CI workflow and dev container post-create script install system
> dependencies separately with `--with-deps`.

## Test File Structure

- E2E tests live in `src/frontend/e2e-tests/**/*.spec.ts`
- Playwright config: `src/frontend/playwright.config.ts`
- Shared E2E runtime mocks: `src/frontend/e2e-tests/shared/endToEndRuntimeMocks.ts`
- Runtime mock response/scenario types: `src/frontend/e2e-tests/shared/runtimeMockTypes.ts`
- Runtime scenario fixtures and factories: `src/frontend/e2e-tests/shared/runtimeMockScenarios.ts`
- Feature-specific E2E helpers: `src/frontend/e2e-tests/helpers/**`
- Vite dev server is used as the web server (configured in `playwright.config.ts`)

### Class-page prefetch consumes the `getAssignment` queue

Opening a class page fires the assignment prefetch before any heatmap opens, so the
`getAssignment` queue is consumed in prefetch order rather than by the journey's own
read. `useClassPageAssignmentPrefetch` warms the three newest assignments
(updatedAt descending), and the embedded heatmap then joins the same query key as a
cache hit instead of issuing another request.

A journey that controls the opened assignment's full read must therefore place that
payload in the slot matching its prefetch position, not first in the queue. The
assessment-error journeys do this through `CLASS_PAGE_PREFETCH_ASSIGNMENT_IDS` and a
`warmUpQueue` copy local to `assessment-error-previews.spec.ts`; the shared helper is in
`e2e-tests/helpers/legacy-assignment-results-journeys.ts`. A
`deferredSuccess` in that slot holds the preview pending; a `failureEnvelope` there
makes it settle failed. The canonical `medium` class references
`assignment-2-5`, which has no full record in `assignmentsByKey`, so slot 1 serves
another valid canonical record whose content no journey asserts.

## Behaviour split: Vitest vs Playwright

For when a journey justifies Playwright, see the [E2E policy](../testing/testing-policy.md#e2e-policy) and its critical-journey inventory. For the behaviour split, decision matrix and examples, see
[Behaviour split: Vitest vs Playwright](frontend-testing.md#behaviour-split-vitest-vs-playwright).

---

## Runtime Mock Infrastructure

The E2E test suite uses a queue-based mock system (`endToEndRuntimeMocks.ts`) to simulate
backend responses without deploying a real server. Each mock method has a FIFO queue of
response entries. When the app calls a backend method via `google.script.run`, the mock
dequeues the next entry and resolves or rejects the call accordingly.

### RuntimeScenario Type

A `RuntimeScenario` is a plain object mapping backend method names to arrays of `ResponseItem` entries:

```typescript
type RuntimeScenario = {
  hasScriptAuthorisation?: ReadonlyArray<ResponseItem>;
  getABClassPartials?: ReadonlyArray<ResponseItem>;
  getGoogleClassroomAssignments?: ReadonlyArray<ResponseItem>;
  // ... other backend methods
};
```

### ResponseItem Types

Each `ResponseItem` has a `kind` field that controls how the mock behaves:

| Kind               | Behaviour                                                       |
| ------------------ | --------------------------------------------------------------- |
| `success`          | Resolves with `data` as the successful response                 |
| `failureEnvelope`  | Rejects with a structured API error (`code`, `message`)         |
| `transportFailure` | Calls the failure handler with an `Error`                       |
| `deferredSuccess`  | Holds the promise open until `releaseNextDeferredSuccess(page)` |

**Void/delete response rule:** For backend methods that return no data (for example `deleteAssignmentDefinition`), every response entry kind (`success`, `deferredSuccess`) in a `RuntimeScenario` must include `data: null`. Omitting `data` or using `data: undefined` causes the frontend `ApiSuccessResponseSchema.superRefine` to reject the envelope with `"Success response envelope must include a data field."` `startAssessmentRun` is not void: it returns `{ requestId: string }`, validated by `StartAssessmentRunResponseSchema`, so its mocks must use that payload rather than `null` (see [ProgressTracker](../data-shapes/progress-tracker.md)). For the backend `_success()` coercion and the `JSON.stringify` cause, see [Void/delete response guidance: `data: null` required](frontend-testing.md#voiddelete-response-guidance-data-null-required).

**`null` properties survive runtime envelopes.** `installRuntimeMock` serialises each success and
error envelope with `JSON.stringify` before handing it to the shared harness, mirroring the backend
`apiHandler`, which also returns a JSON string. A queued `data` value therefore keeps its `null`
properties, so a scenario can assert that a required nullable field (for example `metadata: null`
on a class partial) survives transport. Do not pass a raw envelope object to `successHandler` from
a new mock path: the harness would drop its `null` properties.

### Installing Mock Scenarios

Use `installRuntimeMock(page, scenario)` **before** navigating. This patches
`google.script.run` at the page level:

```typescript
import { installRuntimeMock } from './shared/endToEndRuntimeMocks';

const scenario = createAssessTaskScenario();
await installRuntimeMock(page, scenario);
await page.goto('/');
```

When adding new backend methods to the mock system, you must:

1. Add the method name to `RuntimeScenario` in `shared/runtimeMockTypes.ts`
2. Add it to `allMethods` inside `installRuntimeMock` in `shared/endToEndRuntimeMocks.ts`
3. Create scenario factory helpers for the new method's response queues in `shared/runtimeMockScenarios.ts`

**Post-analysis metadata consumer compatibility.**
`upsertABClass` and `updateABClass` are registered in `RuntimeScenario`
(`runtimeMockTypes.ts`) and in the `allMethods` dispatch inventory
(`endToEndRuntimeMocks.ts`). Kept strict: an unregistered method or an exhausted
queue still fails; never add a fallback success.

`createHeatmapScenario` anchors each served class's metadata to its newest assignment
at the same timestamp, so the background metadata task takes its no-op path
instead of writing. This is an explicit local equal-version boundary; the supplied
metrics remain fixture evidence, not an analysis oracle. The existing
`task-heatmap-summary.spec.ts` journeys rely on it, and the first journey asserts
that `updateABClass` is never called.

Metadata refresh skips equal-version sources. Changed-write, warning and
theme/geometry journeys use the same runtime queues, in
`post-analysis-metadata.persistence.spec.ts` and
`post-analysis-metadata.feedback.spec.ts`, built on
`e2e-tests/helpers/post-analysis-metadata-scenarios.ts`. The feedback journeys
assert enabled/focused keyboard preconditions, poll stable notice geometry, and use
no sleeps, retries or weakened assertions. For the scenario contents and the Node
dispatcher round-trip suite, see
[Frontend Testing](frontend-testing.md#post-analysis-metadata-browser-and-node-integration-coverage).

### Scenario Factory Pattern

Instead of constructing `RuntimeScenario` objects inline, use scenario factory functions
that provide sensible defaults and allow optional overrides:

```typescript
// Factory with defaults
const scenario = createAssessTaskScenario();

// Factory with overrides for testing specific states
const errorEntry = {
  kind: 'failureEnvelope' as const,
  code: 'INTERNAL_ERROR' as const,
  message: 'API error',
};
const errorScenario = createAssessTaskScenario({
  getGoogleClassroomAssignments: [errorEntry, errorEntry],
});
```

Factories keep test files concise and centralise fixture maintenance. Scenario types and
factory implementations are owned by `shared/runtimeMockTypes.ts` and
`shared/runtimeMockScenarios.ts`; `shared/endToEndRuntimeMocks.ts` remains the installation
module and compatibility facade. When adding a new backend method, extend the relevant factory
to include a default queue.

### Tracking Backend Calls

Use `getMethodCalls(page)` to verify which backend methods were invoked and in what order:

```typescript
const callsBefore = await getMethodCalls(page);
expect(callsBefore).toContain('getGoogleClassroomAssignments');

// Perform action that should NOT trigger a backend call
await dialog.getByRole('button', { name: 'Start Assessment' }).click();

const callsAfter = await getMethodCalls(page);
expect(callsAfter).toEqual(callsBefore);
```

### Deferred Response Pattern for Loading States

To test loading/ready transitions, use `deferredSuccess` entries and
`releaseNextDeferredSuccess(page)`:

```typescript
const deferredEntry = {
  kind: 'deferredSuccess' as const,
  data: MOCK_COURSEWORK_ASSIGNMENTS[0].data,
};
const scenario = createAssessTaskScenario({
  getGoogleClassroomAssignments: [deferredEntry, deferredEntry],
});
await installRuntimeMock(page, scenario);
await page.goto('/');

// Trigger the action that opens the modal
await page.getByRole('button', { name: 'Assess Task' }).first().click();

// Assert loading state
await expect(dialog.locator('[role="status"]')).toBeVisible();
await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeDisabled();

// Release the deferred response
await releaseNextDeferredSuccess(page);

// Assert ready state
await expect(dialog.locator('[role="status"]')).toHaveCount(0);
await expect(dialog.getByRole('combobox')).toBeVisible();
```

---

## React 19 StrictMode Double-Effect Rule (Critical)

React 19 StrictMode intentionally double-fires `useEffect` in development builds. Playwright
E2E tests run against the Vite dev server, so **StrictMode is always active**.

**Rule:** Every custom response queue must provide **2 entries per expected real call**
(one for each StrictMode replay).

```typescript
// ❌ Single entry — second StrictMode call fails with "Unexpected call index"
getGoogleClassroomAssignments: [{ kind: 'success', data: [{ id: 'cw-1', title: 'HW' }] }],

// ✅ Two identical entries — both calls succeed, component stabilises
getGoogleClassroomAssignments: [
  { kind: 'success', data: [{ id: 'cw-1', title: 'HW' }] },
  { kind: 'success', data: [{ id: 'cw-1', title: 'HW' }] },
],
```

The same rule applies to `failureEnvelope`, `deferredSuccess`, and `transportFailure` entries.
For tests that open a modal multiple times, multiply accordingly:

- 1 open × 2 effect replays = **2** queue entries
- 2 opens × 2 effect replays = **4** queue entries

Default shared fixtures should provide at least two entries so that callers relying on the
default get StrictMode-safe queues without extra configuration.

---

## Ant Design Interaction Patterns

### Select Component

antd `Select` uses custom dropdown rendering. Never use Playwright's built-in `selectOption`.
Instead, use the project helper `selectVisibleOption(page, label)`:

```typescript
// Open the dropdown
await dialog.getByRole('combobox').click();

// Select an option by its visible text
await selectVisibleOption(page, 'Algebra Homework');

// Verify selection effect
await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeEnabled();
```

### Keyboard Input Requires an Enabled, Focused Select

Before setting the search value of an antd Select, assert that the target control is enabled
and focused, then set the label atomically:

```typescript
await expect(control).toBeEnabled();
await control.focus();
await expect(control).toBeFocused();
await page.keyboard.press('ArrowDown'); // insertText sends no keydown; open the popup first
await page.keyboard.insertText(optionLabel);
```

`Locator.focus()` is a no-op on a disabled control, so keystrokes go to whichever input
was focused previously. The observed failure was assignment search text landing in the
Class combobox while the assignment control was still disabled awaiting the class query.
Do not paper over this with sleeps, extra retries or weaker assertions.

antd Select's search value is a controlled React value. `page.keyboard.type()` sends one key
event per character; under load a re-render can restore the value between keystrokes and swallow
a character (a trace showed "Deinition" for "Definition"). The query then matches no option and
the test times out in a way that looks like a missing active option. `page.keyboard.insertText()`
sends a single input event, so the whole label is set in one step and cannot be truncated. It
sends no keydown, so open the popup first with a keydown such as `ArrowDown`. Keep the path
keyboard-only for viewports where the control has no pointer target.

Prefer a stable, web-first precondition over a transient `ant-select-item-option-active`
snapshot: assert that the option filtered by exact text has count 1 and is visible. After
`Enter`, assert a post-condition proving the selection landed on that option — for a
single-select, the chosen label appears; for a multiple-select, the row is marked selected.

### Select Popup Readiness Before Option Clicks

antd Select renders its options in a body-portalled `.ant-select-dropdown`, outside the fixed
modal scroll container. `toBeVisible()` passes during the entrance animation, so a click can begin
while the popup is still moving. Playwright then retries its stability check and, after repeated
instability, advances to a native `scrollIntoView` rather than the normal scroll-if-needed path.
That scroll realigns the portalled popup between pointerdown and pointerup, so the press can land
on a different option or outside the option entirely, and no selection fires.

Call `waitForSelectPopupReady(option)` immediately before the ordinary option click at a
ready-sensitive seam, for example:

- `src/frontend/e2e-tests/select-with-add-new-workflow.spec.ts` (`openComboboxAndClickAddNew`)
- `src/frontend/e2e-tests/helpers/stale-recovery-page-end-to-end-helpers.ts`
  (`selectCanonicalAssignmentAndStart`)
- `src/frontend/e2e-tests/classes-crud-bulk-progress.spec.ts`
  (`startBulkCreateWithDeferredUpserts`, before both the Cohort and Year group option clicks)
- `src/frontend/e2e-tests/classes-crud-bulk-core.spec.ts` (before the Cohort and Year group
  option clicks in the bulk-create journey)

The helper is E2E-only and lives at
`src/frontend/e2e-tests/helpers/select-popup-readiness.ts`. It exports
`waitForSelectPopupReady(option: Locator): Promise<void>`, and it:

- re-resolves the locator on each bounded poll and requires exactly one intended option inside a
  real `.ant-select-item-option` and the visible, non-hidden `.ant-select-dropdown`;
- requires a visible, enabled, connected, positive-size popup, option row and target;
- waits out rc-motion's appear/enter/leave lifecycle (including `prepare`/`start` before an
  animation exists) and any pending or running Web Animation on the popup subtree and its
  ancestors;
- then requires unchanged x/y/width/height for the popup, option row and target across four
  consecutive animation frames, so post-motion realignment also settles.

The helper only observes the browser. It does not click, scroll, select, sleep, force, retry or
disable motion, and it adds no queue entries or mock changes. The caller still performs the normal
click with full visibility, enabled, stability and hit-target actionability checks intact.

Keep this scoped. It is not a blanket requirement for every antd Select, it is not permission to
click twice, prefer keyboard input, add sleeps or disable animation globally, and it must not move
into the shared `selectVisibleOption` helper, which unrelated specs depend on.

### Modal Mask (Backdrop) Clicks

Ant Design handles mask clicks on `.ant-modal-wrap`. Click near the edge of the wrap
element:

```typescript
// ✅ Use .ant-modal-wrap with position offset
await page.locator('.ant-modal-wrap').click({ position: { x: 10, y: 10 } });
await expect(page.getByRole('dialog')).toHaveCount(0);
```

Do **not** click `.ant-modal-mask` directly — it does not trigger the close handler in the
installed Ant Design version.

### Typography.Text Visibility

Ant Design's `Typography.Text` renders as a `<span>`. When `type="secondary"` or other styling
props are applied, Playwright may resolve the element as **hidden** even though it is visible
to a human user. `toBeVisible()` assertions on `Typography.Text` elements can therefore fail.

Prefer structural locators that do not depend on visibility checks:

```typescript
// ❌ May resolve as hidden — flaky
await expect(dialog.getByText('Algebra Homework').first()).toBeVisible();

// ✅ Structural check — reliable
await expect(dialog.locator('.ant-typography-secondary').getByText('Algebra Homework')).toHaveCount(
  1
);
```

### Select Placeholder Text

Ant Design attaches `role="combobox"` to a void `<input type="search">` element. Void elements
have no `textContent`, so `expect(select).toHaveTextContent('placeholder')` always fails.
Use `getByText` or a class-based locator instead:

```typescript
// ❌ Fails — void element has no textContent
expect(page.getByRole('combobox')).toHaveTextContent('Select an assignment');

// ✅ Works
await expect(page.getByText('Select an assignment')).toBeVisible();
```

### Sticky Table Split Render

The three student-table surfaces — Student Averages on the Class page overview, the Class page
assignment heatmap view, and the standalone Heatmaps page — render Ant Design tables in `sticky`
mode. Each splits into a header table, a body table and a bar:

- `.ant-table-header.ant-table-sticky-holder` holds the header table. Base every `columnheader`
  query here.
- `.ant-table-body` holds the body table and is the horizontal scroll region. Base every row and
  cell query here.
- `.ant-table-sticky-scroll` renders only while the body overflows horizontally and its scroll
  region crosses the viewport bottom; its thumb is `.ant-table-sticky-scroll-bar`. Poll for its
  presence rather than asserting synchronously.

Use the shared helper in [Shared Helpers and Imports](#shared-helpers-and-imports) for these
bases instead of repeating the selectors.

Never resolve a sticky student table by accessible name. Both sticky student tables supply an
`aria-label`, and Ant Design copies it onto both tables, so `getByRole('table', { name: 'Task Heatmap' })`,
`getByRole('table', { name: 'Student Averages' })` and `getByLabelText` each match two elements and
violate strict mode. Scope by the owning `.ant-card` (Student Averages) or the page (both heatmap
surfaces), then use the structural bases. Wrapper-scoped queries remain valid only for roles whose
occurrence count the split leaves unchanged, such as a named column header, and for ancestor probes.

The body `tbody` starts with an `aria-hidden` `tr.ant-table-measure-row` that repeats the column
titles as text. Count data rows with `tbody tr.ant-table-row`; a bare `tbody tr` includes the
measure row. For the same reason, assert headers by role inside the holder rather than by text.

---

## Playwright Best Practices

### Use Web-First Assertions

Web-first assertions (`toBeVisible()`, `toBeEnabled()`, `toBeDisabled()`) automatically wait
for the expected state. Always prefer them:

```typescript
// ✅ Auto-waits for element to be visible
await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();

// ✅ Auto-waits for element to be enabled
await expect(page.getByRole('button', { name: 'Submit' })).toBeEnabled();

// ✅ Auto-waits for element to be disabled
await expect(page.getByRole('button', { name: 'Delete' })).toBeDisabled();
```

Never use manual assertions that don't await:

```typescript
// ❌ No auto-wait — checks immediately and likely fails
expect(await page.getByText('welcome').isVisible()).toBe(true);
```

### Use Role-Based Locators

Prefer `page.getByRole(...)` over CSS or XPath selectors. Role-based locators are more
resilient to DOM changes and reflect how users interact with the page:

```typescript
// ✅ Resilient
page.getByRole('button', { name: 'Submit' });
page.getByRole('dialog');
page.getByRole('combobox');
page.getByRole('alert');
page.getByRole('menuitem', { name: 'Classes' });

// ❌ Fragile — breaks on DOM/class changes
page.locator('button.buttonIcon.episode-actions-later');
page.locator('#some-dynamic-id');
```

Use chaining and filtering to narrow locators:

```typescript
const product = page.getByRole('listitem').filter({ hasText: 'Product 2' });
await product.getByRole('button', { name: 'Add to cart' }).click();
```

### Never Use Hard-Coded Timeouts

```typescript
// ❌ Anti-pattern — always waits full duration, flaky
await page.waitForTimeout(1000);
await expect(page.getByText('Loaded')).toBeVisible();

// ✅ Let Playwright auto-wait
await expect(page.getByText('Loaded')).toBeVisible();
```

### Assertion Order Must Match Code Execution

When code closes a modal before showing a message, assert in that order:

```typescript
// Code: close modal → refetch → show success message

// ✅ Match execution order
await expect(page.getByRole('dialog')).toHaveCount(0); // Modal closed first
await expect(page.getByText(/deleted\./i)).toBeVisible(); // Then message appears
```

### Test Isolation

Each test must be independently runnable with its own scenario and mock install. Tests should
not depend on state from previous tests. Use `test.describe` blocks for grouping.

### Mock External Dependencies

Never make real backend calls in E2E tests. Always use `installRuntimeMock` to provide
deterministic responses. This keeps tests fast and eliminates flakiness from external services.

### Summary of Anti-Patterns

| Anti-Pattern                                                 | Why It's Bad                                                                                                                             | Correct Approach                                                                |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `page.waitForTimeout(N)`                                     | Always waits full duration, causes flakiness                                                                                             | Use web-first assertions                                                        |
| CSS/XPath selectors                                          | Break on DOM/class changes                                                                                                               | Use `getByRole`, `getByLabel`                                                   |
| Manual `isVisible()` assertions                              | No auto-wait, fails immediately                                                                                                          | Use `expect(...).toBeVisible()`                                                 |
| Single-entry StrictMode queues                               | Second effect call gets "Unexpected index"                                                                                               | Double every queue entry                                                        |
| `selectOption` on antd Select                                | antd uses custom dropdown, not `<select>`                                                                                                | Use `selectVisibleOption(page, ...)`                                            |
| `keyboard.type()` into a controlled antd Select search value | One key event per character; a re-render under load can swallow a character, so no option matches                                        | Open the popup with a keydown, then `keyboard.insertText(label)`                |
| Clicking an antd Select option during entrance motion        | The body-portalled popup can realign between pointerdown and pointerup, so the click misses the option                                   | Call `waitForSelectPopupReady(option)` first at the affected seams              |
| `.ant-modal-mask` click                                      | Ant Design uses `.ant-modal-wrap` for mask                                                                                               | Click `.ant-modal-wrap` edge                                                    |
| `toBeVisible` on Typography.Text                             | Playwright may resolve as hidden                                                                                                         | Use `toHaveCount(1)` or structural                                              |
| Mocks installed AFTER `page.goto`                            | Component renders with stale defaults                                                                                                    | Install mocks before `page.goto`                                                |
| `{ kind: 'success' }` without `data: null` for void methods  | Backend `_success` sends `data: null`; `JSON.stringify` strips `undefined`, and `ApiSuccessResponseSchema` requires `data` to be present | Always use `{ kind: 'success', data: null }` for void/delete responses          |
| Object response entry carrying a required `null` field       | The runtime mock serialises the envelope itself, so `null` properties survive                                                            | Queue the entry normally; do not hand a raw envelope object to `successHandler` |

---

## Geometry Assertion Stabilisation

When asserting modal layout geometry for Ant Design tables, use this stabilisation pattern:

1. Measure against the stable project-controlled scaffold `Flex` container (located via `.ant-modal-body > .ant-flex`, the direct parent of both the create button and the table) rather than antd's internal `ant-table-wrapper` or the inner `<table>` bounding box. The `ant-table-wrapper` bounding box can vary between headless CI Chromium and local headed Chromium due to font substitution and antd internal CSS changes across versions.
2. Use `offsetLeft` and `offsetWidth` (layout properties obtained via `locator.evaluate()`) instead of `boundingBox()` (visual properties). This is critical because antd Modal's entrance zoom animation applies a CSS `transform: scale(...)` that makes `boundingBox()` return intermediate visual sizes during the animation. `offsetLeft` and `offsetWidth` are layout properties unaffected by CSS transforms, so they return the final layout dimensions immediately without waiting for the animation to settle.
3. Keep scaffold ready-state layout full-width (`style={{ width: '100%' }}`) on both the scaffold `Flex` container and the `Table`.
4. Recalibrate tolerance constants only after repeated deterministic Playwright runs, not after a single pass. Playwright assertion error messages include expected and received values for calibration.
5. Validate with focused repeated runs (`--repeat-each`) and optionally serialise workers (`--workers=1`) before finalising thresholds.

```bash
npm run test:frontend:e2e -- e2e-tests/classes-crud-manage-cohorts.spec.ts -g "Create cohort button" --repeat-each=10 --workers=1
```

---

## Debugging and Interactive Usage

### Quick Preview

```bash
# Open Playwright UI (good for clicking through scenarios)
npm run test:frontend:e2e -- --ui

# Run in a visible browser with Playwright Inspector
npm run test:frontend:e2e -- --headed --debug

# Run a single mocked scenario by test name
npm run test:frontend:e2e -- --headed --debug e2e-tests/auth-status.spec.ts -g "shows Authorised"
```

### VS Code Extension

Install the Playwright Test extension for VS Code. It allows:

- Running and debugging individual tests from the Testing panel
- Live locator editing and validation
- Breakpoint-based debugging in the browser

### Trace Viewer

Traces are configured as `on-first-retry` in `playwright.config.ts`. To force trace collection:

```bash
npm run test:frontend:e2e -- --trace on
npx playwright show-report
```

---

## Previewing Mocked Pages Locally

E2E test scenarios double as a manual preview harness. Each test installs `google.script.run`
mocks before the app loads, so in `--ui` or `--headed --debug` mode you can interact with
the mocked UI directly. Keep a dedicated preview-style spec for key UI states (authorised,
unauthorised, backend error, delayed loading) to quickly verify usability during development.

---

## Shared Helpers and Imports

- E2E runtime mocks: `src/frontend/e2e-tests/shared/endToEndRuntimeMocks.ts`
- Classes E2E helpers: `src/frontend/e2e-tests/helpers/classes-page-end-to-end-helpers.ts` (cross-page constants and scenario builders) and `src/frontend/e2e-tests/helpers/classes-assess-task-journeys.ts` (assess-task dialog and definition-picker interactions). The assess-task specs live under `src/frontend/e2e-tests/classes-page-assess-task/`.
- Select popup readiness helper: `src/frontend/e2e-tests/helpers/select-popup-readiness.ts` — exports `waitForSelectPopupReady(option)`, called before each ready-sensitive option click listed in [Select Popup Readiness Before Option Clicks](#select-popup-readiness-before-option-clicks).
- Sticky-table locators: `src/frontend/e2e-tests/helpers/sticky-table-locators.ts` — structural bases for the three sticky student tables: `stickyTableWrapper(scope)`, `stickyTableHeaderHolder(scope)`, `stickyTableBody(scope)`, `stickyTableScrollBar(scope)` and `stickyScrollBarThumb(scope)`, plus the exported selector constants for passing into `evaluate` snapshots, which cannot close over imports. Each takes a `StickyTableScope` (`Page | Locator`) containing exactly one sticky table: the `Page` on either heatmap surface, the owning `.ant-card` for Student Averages on the Class page overview. Use them instead of resolving a sticky table by accessible name; see [Sticky Table Split Render](#sticky-table-split-render).
- Sticky-table geometry helpers: `src/frontend/e2e-tests/helpers/sticky-table-scroll-geometry.ts` — the measurement and scroll primitives extracted from `sticky-table-scroll.spec.ts` (geometry snapshots, name-column probes, pinning, panning and end-of-range steps); the spec's journeys remain the single consumer. Apply the [large-file decomposition rule](frontend-architecture.md#4-large-file-decomposition) when a touched spec needs splitting.
- Sticky-table coverage: `src/frontend/e2e-tests/sticky-table-scroll.spec.ts` covers the student-table surfaces at narrow and wide viewports and is the first consumer of `stickyTableScrollBar`. The narrow journeys pin the bar and header, pan (programmatically or by dragging the thumb), prove the fixed name columns hold their viewport position, sort while pinned on the Class page overview, and assert the bar unmounts once the scroll region's bottom edge reaches the viewport bottom. The Class page journeys collapse the shell navigation before resizing: the expanded sider otherwise squeezes the cards at 390px. The wide journeys assert no bar, no region overflow and no document overflow.
  - Document-overflow encoding: at 390px the Class page chrome already overflows the document independently of the tables, so the Class-page journeys fall back to the table's contribution invariant — document `scrollWidth` is identical with the table's card hidden and shown. The strict `scrollWidth <= clientWidth` assertion applies to the Heatmaps page and the wide journeys.
- Heatmaps selection-bar controls: `src/frontend/e2e-tests/helpers/shell-controls.ts` — exports `CLASS_CONTROL_INDEX = 0`, `TOPICS_CONTROL_INDEX = 1` and `ASSIGNMENTS_CONTROL_INDEX = 2`, the indices of the Class, Topics and Assignments comboboxes in the Heatmaps selection bar's fixed control order. Shared by the specs that pan or select assignments: `heatmaps.spec.ts`, `heatmaps-layout.spec.ts`, `heatmaps-multi-class.spec.ts`, `assessment-error-merged-previews.spec.ts` and `sticky-table-scroll.spec.ts`.
- `google.script.run` harness: `src/frontend/src/test/googleScriptRunHarness.ts`
  - For Playwright init scripts, inline `googleScriptRunApiHandlerFactorySource` inside `page.addInitScript(...)`
- Classes page test helpers (shared fixtures): `src/frontend/src/test/classes/classesPageTestHelpers.ts`
  - Use `toPlainClassPartials(classPartials)` for JSON serialisation in `addInitScript` scenarios
  - Use `createClassesOrderScenario(classPartials)` for ordering tests
- Class metadata browser fixtures: `src/frontend/e2e-tests/helpers/class-metadata-fixtures.ts` serves detached clones of committed canonical `small` metadata snapshots. `task-heatmap-class-fixtures.ts` owns the split class-snapshot/score builders, and `classes-crud-mock-runtime.ts` owns the split Classes CRUD transport-mock installation.
- Heatmaps runtime scenarios: `src/frontend/e2e-tests/helpers/task-heatmap-end-to-end-helpers.ts` builds the Heatmaps response queues through `createHeatmapScenario`. `secondClass` serves a second fixture class (warm-up partial plus `buildSecondClassFullDocument` document), and `secondClassFailure` fails every read for it. The multi-class `getABClass` queue serves one alternating round in selection order, then a held tail on a release signal no journey releases, so StrictMode replays and refetches cannot overwrite a class's first response. `heatmaps-multi-class.spec.ts` covers the two-class journeys.
- Post-analysis metadata scenarios: `src/frontend/e2e-tests/helpers/post-analysis-metadata-scenarios.ts` builds the canonical changed-write and newer-version journeys used by `post-analysis-metadata.persistence.spec.ts` and `post-analysis-metadata.feedback.spec.ts`. Extend this helper rather than duplicating its canonical `small` class-2 setup in new specs.
- Assessment-error preview journeys: `assessment-error-preview-fixtures.ts` selects the canonical `medium` `class-2` roster, assignment instances and definition partials, validates each full record through its transport schema, and owns the controlled variants (`withMissingCriterion`, `withLegacyAssignment`, `withLegacyClassAssignment`, `withStoredReassessmentError`, `withClassPartialAssessmentError`). The legacy variants clone canonical JSON and change only the read marker, so real scores, reasoning, artefacts and feedback are retained. `assessment-error-preview-journeys.ts` owns the runtime scenario, navigation, locators and copy re-exports. `assessment-error-previews.spec.ts` covers the embedded surface, `assessment-error-merged-previews.spec.ts` the standalone merged surface, and `legacy-assignment-results.spec.ts` the legacy read journeys and marker-1 probes. `legacy-assignment-results-journeys.ts` owns the legacy scenario plumbing (response queues, overrides, navigation helpers) and `legacy-reassessment-tag-layout.ts` the tag locators, geometry, ordering and readability assertions. Extend these helpers for further error-preview journeys instead of adding a parallel scenario builder.

For the `src/test/**` import boundary, see [Shared test helpers](frontend-testing.md#shared-test-helpers).

### Mandatory `apiHandler` Mock Rule

When a Playwright test needs to mock `google.script.run.apiHandler`, inline
`googleScriptRunApiHandlerFactorySource` inside `page.addInitScript(...)`. For the prohibition on
ad-hoc mocks and the GAS serialisation fidelity rules, see
[Mandatory `apiHandler` mock rule](frontend-testing.md#mandatory-apihandler-mock-rule).

### Classes CRUD Harness Continuity

Extend the existing scenario harness in `src/frontend/e2e-tests/classes-crud.harness.spec.ts`
and its shared queue/helpers. Do not create a parallel Classes CRUD harness with duplicate
backend queueing logic. Keep new Settings-page Classes CRUD journeys aligned with the shared harness fixtures
so load-state, failure-state, and ordering semantics stay consistent across workstreams. New
Classes CRUD Playwright specs may be added for focused journeys but must consume the same shared
harness primitives.

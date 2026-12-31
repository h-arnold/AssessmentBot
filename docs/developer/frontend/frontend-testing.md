# Frontend Testing Guidelines

## Overview

Frontend testing uses two layers:

- **Unit/component tests** with Vitest + Testing Library — this document covers these.
- **Browser end-to-end tests** with Playwright — see `docs/developer/frontend/frontend-playwright-e2e.md`.

This document focuses on Vitest patterns. For E2E test patterns, runtime mock infrastructure,
antd interaction helpers, and Playwright best practices, use the Playwright E2E guide.

## Commands

From repository root:

```bash
# Frontend unit/component tests
npm run test:frontend

# Frontend tests in watch mode
npm run test:frontend:watch

# Frontend unit/component coverage check
npm run test:frontend:coverage

# Type-check the frontend app, Node tooling, and E2E projects (see ../builder/TypeScriptAndLintConfigHierarchy.md)
npm run typecheck:all
```

Target a specific unit test pattern:

```bash
npm run test:frontend -- src/App/App.navigation.spec.tsx
```

## Behaviour split: Vitest vs Playwright

The generic test-level and browser-only rules are owned by [Test levels and the test of record](../testing/testing-policy.md#test-levels-and-the-test-of-record) and [E2E policy](../testing/testing-policy.md#e2e-policy). The examples below apply them to frontend features.

### Example split for shell/navigation work

- **Vitest owns:**
  - navigation headings and page-heading updates when a nav item is triggered
  - hamburger state and keyboard behaviour for sidenav collapse/expand
  - theme algorithm and state in `ConfigProvider`
  - selected menu key updates and breadcrumb label derivation from shared nav metadata
- **Playwright retains only:**
  - measured nav-rail bounding-box widths in `app.spec.ts` (`hamburger collapses and expands nav rail visually`)
  - one merged real-Chromium computed-style theme round-trip in `app.spec.ts` (dark-mode toggle and toggle-back behaviour)

### Example split for the Select Add new command

`SelectWithAddNew` appends an `Add new` sentinel that dispatches a command rather than selecting a value. Keep the split strict.

- **Vitest owns the command and value matrix.** `SelectWithAddNew.spec.tsx`, `SelectWithAddNew.integration.spec.tsx` and `ClassesManagementPanel.addNew.spec.tsx` render the real `Select` and modal boundaries.
- **Playwright owns the browser journey.** `select-with-add-new-workflow.spec.ts` verifies what only a real browser shows: the accessible names of the stacked dialogs, close motion and the create-and-auto-select journey.

Keep mocks, fixed sleeps, timer advances and weakened retries out of these specs. A delayed assertion is a defect to diagnose.

Keep the state matrix in Vitest and the browser journeys in Playwright; a browser journey must not drive weakened unit assertions.

### Tests of record for disputed E2E areas

| Area                              | Test of record                                                                                                                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth gate                         | The policy-table Auth-gate journey in `auth-status.spec.ts` (`shows a loading status region while authorisation is still loading`)                                                                                                                   |
| Source-link navigation            | One merged real new-tab journey in `task-preview-source-link.spec.ts` (pointer and keyboard activation)                                                                                                                                              |
| Assessment-error portal Tab order | The single native portal Tab-order proof in `assessment-error-merged-previews.spec.ts` (`keeps Tab untrapped while a preview is open`)                                                                                                               |
| Assessment-error narrow viewport  | The measured narrow-viewport geometry test in `assessment-error-merged-previews.spec.ts` (`wraps the unavailable-source copy at a narrow viewport without colour-only errors`)                                                                       |
| Multi-class selection-to-merge    | No E2E test of record; owned in Vitest by `useHeatmapsClassQueries.spec.tsx`, `useHeatmapsPageData.multiClass.spec.ts`, `TaskHeatmapTable.merged.multiClass.spec.tsx`, `HeatmapSelectionBar.spec.tsx` and `heatmapAdapter.merged.multiClass.spec.ts` |

## Test naming and traceability

Name frontend tests after the behaviour, component, hook, or service they verify.

Avoid temporary planning labels in test names and helpers. In particular, do not use action-plan section numbering such as `Section 1`, `Section 2`, or similar in `describe(...)` blocks, test titles, constants, or fixture names. This is a repository-wide rule and applies even when tests are written directly from an action plan. Those labels become misleading as plans evolve or are deleted.

Prefer names such as `getBackendConfig rejects malformed payloads` or `Configuration service calls callApi with the backend method name` over names that refer only to a planning document.

When frontend work depends on backend transport behaviour, keep the layers separate:

- frontend service validation and `callApi` usage live beside the service under `src/frontend/src/services/**`
- schema-contract coverage lives beside the schema in `*.zod.spec.ts` files
- dedicated backend transport coverage lives under `tests/api/` and `tests/backend-api/`
- backend dispatcher coverage lives under `tests/api/apiHandler/`
- frontend/backend acceptance parity suites live under `tests/synthetic-analysis/`; they compare both sides independently without importing each other's selectors, and they are the only place both sides meet. Frontend production code must never import backend modules

Within these suites, mock only the transport boundary (`callApi`) and retain the real request schemas and `parseApiResponse`; never replace `parseApiResponse` with an always-successful stub that could hide field loss. Parameterised registrations must execute every row, not merely type-check. Never replace an explicit `null` with a fixture fallback, and clone frozen canonical fixture selectors (for example with `cloneMetadata`) before any deliberate mutation.

Queued wrappers must not be awaited inside an active same-lane reservation. Test reserved-slot writers with direct `callApi` execution and the shared schemas and parser, not a nested queued wrapper that would deadlock.

### Metadata refresh task and writer tests

Metadata refresh suites share support from `src/test/abClass/` (`metadataRefreshFixtures.ts`, `metadataRefreshTransport.ts`, `metadataEvidenceOracle.ts`). Transport support uses the shared GAS harness with the real transport, schemas and queue; it is not real backend dispatcher coverage. The numeric oracle reads assessment evidence and live weights independently of production calculation and projection; supplied metadata scores are never an oracle.

Success inputs are explicit historical-source boundary clones: the compact classes ship a null submission `studentName` in their newest assignment, which isolated analysis rejects, so the clones omit only the final assignment. Untouched canonical failure probes assert rejection without write or clock access and with lane release. Exact selected versions and scope limitations are recorded in [Synthetic Test Data](../testing/synthetic-test-data.md#metadata-refresh-analysis-boundaries).

### Shared post-analysis lifecycle tests

The lifecycle, feedback and invalidation suites render the real context-aware Ant Design `App` host through `src/test/abClass/postAnalysisHookTestSupport.tsx`, `multiContextPostAnalysisTestSupport.tsx` and `postAnalysisFeedbackTestSupport.tsx` (real query client); the notification host is required and production has no missing-host fallback. Realistic contexts reuse the metadata refresh fixtures and their historical-source limitation.

Use explicit promise gates for pending, replay and cleanup checks. Cleanup only suppresses state publication. Future task tests must cover their own key and eligibility rules; metadata freshness is never a global gate. See the [registration contract](data-analysis-architecture.md#shared-post-analysis-lifecycle-and-extension).

HappyDOM does not run notification CSS animations. After a real dismissal or cleanup, `completeNotificationLeave` waits for the actual leave-active class, dispatches `animationend` inside `act`, then asserts actual DOM removal. Do not disable production motion, manufacture a leave or weaken removal assertions.

Playwright runtime types and the dispatch inventory register `upsertABClass` and `updateABClass`. The remaining Heatmaps summary journey sets an explicit equal-version metadata boundary so the metadata task takes its no-op path.

### Post-analysis metadata browser and Node integration coverage

`src/frontend/e2e-tests/helpers/post-analysis-metadata-scenarios.ts` builds canonical `small` class-2 historical-source scenarios; keep the committed null-`studentName` boundary rather than "repairing" the corpus. The browser specs cover changed writes, re-reads, save-failure and confirmed-save feedback, dismissal and navigation cleanup; the Node dispatcher suite exercises the `apiHandler` read and mutation round trip through `callApi`, service schemas and queued wrappers (see [Synthetic Test Data](../testing/synthetic-test-data.md#node-dispatcher-metadata-round-trip)).

Both browser specs use the existing runtime response queues. Keep strict dispatch: an unknown method or exhausted queue must still fail. Run the full browser suite with `npm run test:e2e` from `src/frontend`.

### API transport and queue suites

Transport coverage lives beside `src/frontend/src/services/apiService.ts`; queue coverage lives under `src/frontend/src/services/api/` beside `apiQueue.ts`. Shared setup lives in `src/test/api/apiServiceTransportTestHelpers.ts`, reusing `apiServiceTestMocks.ts`. After `vi.resetModules()`, use `loadCallApi()` / `loadParseApiResponse()` for transport and `loadApiQueue()` for a fresh job registry. Dynamic imports use the supported owner aliases, not a relative path to another suite. Keep global, timer and mock cleanup in each suite.

Ordinary transport cases use the shared GAS harness. The focused `createRawSuccessResponseRunner` seam is only for parser-edge cases that the harness's automatic JSON serialisation would otherwise make unreachable; do not use it as a replacement mock transport.

Queue mechanics suites use explicit promise gates and scalar probes with the shared GAS harness; no realistic domain fixture is needed. Assert that callbacks are deferred or cancelled without execution and that only explicit `callApi` requests reach GAS, never callback functions. Do not test a same-lane nested awaited enqueue by hanging the suite; the queued-wrapper rule above states the prohibition.

## Related standards

For frontend logging, error mapping, and environment-specific diagnostics policy, use:

- `docs/developer/frontend/frontend-logging-and-error-handling.md`
- `docs/developer/frontend/frontend-shell-navigation-and-motion.md`

When tests cover logging/error pathways, keep expectations aligned with that document (for example stack-trace gating by environment and redaction behaviour). Treat that logging/error document as canonical and avoid duplicating policy text here.

## Coverage requirement

Frontend coverage follows the three-tier policy in [Coverage policy](../testing/testing-policy.md#coverage-policy). Run the frontend scope with:

```bash
npm run test:frontend:coverage
```

The enforced threshold values live in `src/frontend/vite.config.ts`. This command enforces tiers 1 and 3; tier 2 is checked by `npm run coverage:patch` after the coverage scopes have run.

`npm run test:coverage` chains the project coverage scripts and stops at the first failing scope. If it stops before the frontend scope, run `npm run test:frontend:coverage` explicitly and report that actual result. Never describe an unreached scope as passing, and do not treat a regression-checker comparison as a coverage gate: its checks can pass without measuring coverage.

## Canonical synthetic fixtures

The canonical-fixture directive, exceptions and regeneration rule live in [Synthetic Test Data](../testing/synthetic-test-data.md#policy-canonical-fixtures-for-tests). See [Writing tests against the regenerated corpus](../testing/synthetic-test-data.md#writing-tests-against-the-regenerated-corpus) for expectation derivation.

For frontend service round-trip tests, the Node integration spec composes the script-owned dispatcher bridge with the frontend adapter and supplies `callApi`, the service Zod schemas, and `DataAnalysisService` input. For the corpus topology, profile/view selection, commands and failure behaviour, see the canonical guide: [Synthetic Test Data](../testing/synthetic-test-data.md).

### Importing canonical fixtures

Import canonical fixtures through the `@synthetic/*` alias, which resolves to the committed corpus root `tests/__mocks__/data/synthetic-analysis/*`. The profile folder is the next path segment, for example `@synthetic/small/editableDefinitions.json`. For the alias mapping across TypeScript, Vite, and Playwright, see [TypeScript and ESLint Configuration Hierarchy](../builder/TypeScriptAndLintConfigHierarchy.md).

Keep the two import forms distinct:

- **Vitest specs** import the file as raw text with the `?raw` suffix (for example `@synthetic/small/editableDefinitions.json?raw`) and parse or assert on the returned string.
- **Playwright E2E helpers** import the same `.json` file without `?raw`, which yields the parsed value directly.

This split follows the Vitest/Vite and Playwright/Node runner difference; do not convert one form to the other.

Helpers consumed by both runners must not transitively import Vitest-only `?raw`
selectors. For shared ABClass metadata defaults, import
`src/frontend/src/test/abClass/abClassMetadataSharedFixtures.ts` directly: it loads
JSON without `?raw`, validates and freezes the selected snapshot, and returns
detached clones. `abClassMetadataFixtures.ts` is the Vitest raw-profile
selector and re-exports the shared canonical bindings for compatibility.

## Shared test helpers

Shared helpers live under `src/frontend/src/test/**`. Production source must not import from `src/test/**`; the frontend ESLint config enforces that boundary so helper placement and import paths stay explicit.

**Important:** for frontend logging assertions, spy on browser console endpoints (`console.debug/info/warn/error`) rather than reading implementation-specific globals.

Core helpers used across many specs:

- `src/frontend/src/test/setup.ts` — frontend runtime setup and browser doubles.
- `src/frontend/src/test/renderWithFrontendProviders.tsx` — provider-wrapped component rendering.
- `src/frontend/src/test/googleScriptRunHarness.ts` — `apiHandler` mocks and the browser factory source (see [Mandatory `apiHandler` mock rule](#mandatory-apihandler-mock-rule)).

### Finding shared helpers

Discover helpers from the filesystem and the committed knowledge graph (`graphify-out/graph.json`) instead of a maintained list:

```bash
# List every shared helper
find src/frontend/src/test -type f | sort

# Find helpers by naming pattern, for example registration-only mock setup modules
find src/frontend/src/test -name "*.mockSetup.*" | sort

# Find which specs import a given helper
grep -rln "renderWithFrontendProviders" src/frontend/src --include="*.spec.ts" --include="*.spec.tsx"
```

```bash
# Reverse dependencies: which specs and helpers consume a symbol
graphify affected "renderWithFrontendProviders" --depth 2

# One symbol's role and coupling; if the name is ambiguous, retry with path::symbol
graphify explain "renderWithFrontendProviders"

# Most-connected nodes, which surfaces the helpers everything else uses
graphify god-nodes --top 10

# Natural-language search across code and docs; raise --budget if output truncates
graphify query "shared helpers for post-analysis hooks" --budget 8000
```

Graph edges are AST-based, so dynamic imports (for example `loadCallApi()` after `vi.resetModules()`) may not appear; confirm with grep. If helpers changed after the graph was built, run `graphify update .` first. Add new helpers under `src/frontend/src/test/**` and document each helper's purpose in its own file header or JSDoc so `graphify explain` can surface it.

### Shared mock-registration pattern

When several specs mock the same modules identically, prefer a **registration-only mock setup module** over repeating the registrations in each file.

- The module contains only imports and `vi.mock(...)` calls, and exports nothing. Importing it exists solely to register the doubles.
- Import it before the production or test-harness modules it mocks, so registration precedes their first instantiation.
- Obtain typed handles in each spec with `vi.mocked(<service import>)`, then seed and assert on them as usual.
- Keep each spec's own isolation hooks and reset through the shared setup module contract; Vitest evaluates the setup module once per spec file, so each file gets its own registered doubles.
- Do not add `eslint-disable` comments to make the pattern fit. The setup module passes the frontend ESLint config unchanged, and disabling a lint rule to accommodate it is not acceptable.

The registration-only setup modules under `src/frontend/src/test/**` (names ending in `.mockSetup.ts`) are examples. Apply the pattern when you add or touch a spec whose registrations are identical to a sibling's, instead of repeating the block locally.

When specs need genuinely different registrations — different mocked modules, module shapes, or hoist-time configuration — keep the mocks local instead: build them in a pure factory or `vi.hoisted(...)` block and register them with a local `vi.mock(...)`. `useClassPageData.diagnostics.spec.ts` and `useAuthorisationStatus.spec.tsx` follow this local approach.

### Mandatory `apiHandler` mock rule

When a frontend test needs to mock `google.script.run.apiHandler`, you must use the shared helper in `src/frontend/src/test/googleScriptRunHarness.ts`.

- **Vitest / happy-dom tests:** use `createGoogleScriptRunApiHandlerMock(...)`.
- **Playwright browser init scripts:** inline `googleScriptRunApiHandlerFactorySource` inside `page.addInitScript(...)`.

Do not introduce new ad-hoc `google.script.run` mocks that mutate one shared runner object or store handlers on shared mutable state. Each mocked call must model GAS-style per-call callback isolation so overlapping requests cannot overwrite one another's success or failure handlers.

#### GAS serialisation fidelity rule

The shared harness factory (`src/frontend/src/test/google-script-run-harness-factory.js`)
models the real backend boundary: the backend `apiHandler()` returns the envelope as a JSON
string, and `google.script.run` passes a returned string through untouched.

What the factory does with a success value:

- **A string passes through unchanged.** This is what the real backend returns, so a mock should
  deliver a pre-serialised envelope when it is modelling the backend.
- **An object is serialised once after dropping `null` object properties.** Real
  `google.script.run` omits `null` properties from returned objects (which is why the backend
  stringifies). Dropping them keeps object-style mocks faithful; `null` array elements are kept.
  `JSON.stringify` then drops `undefined` properties.
- **Live `Date` values are rejected** on both the request and success graphs, because real
  `google.script.run` prohibits them and `JSON.stringify` would otherwise hide the violation.

Rules:

- **Do not add `JSON.stringify()` around an object you pass to `successHandler`.** The factory
  serialises objects itself; wrapping again double-encodes. Pass a string only when you are
  deliberately modelling the backend's own serialised output.
- **Do not add `JSON.parse()` in test callbacks.** The production `apiService.ts` (`dispatchAttempt`)
  handles deserialisation before Zod validation.
- **`failureHandler` must not be stringified.** Real GAS passes raw error strings to
  `failureHandler`. The factory leaves `failureHandler` unwrapped.
- **Object-style mocks lose `null` properties.** A mock that must prove a required nullable field
  (for example `metadata: null`) survives transport has to deliver a serialised string, as
  `src/frontend/src/test/abClass/metadataRefreshTransport.ts` does. The E2E runtime mock does this
  for every envelope it sends (see
  [Playwright E2E § Runtime Mock Infrastructure](frontend-playwright-e2e.md#runtime-mock-infrastructure)).
- **All `google.script.run` mocks must use the factory:**
  - Vitest: `createGoogleScriptRunApiHandlerMock(invokeRequest)`
  - E2E: inject `googleScriptRunApiHandlerFactorySource` via `page.addInitScript(...)`
  - Direct assignment to `globalThis.google.script.run` that bypasses the factory is prohibited.
  - Install the Vitest harness with `vi.stubGlobal('google', ...)` and restore it with `vi.unstubAllGlobals()`; see [Global stub installation and restoration](#global-stub-installation-and-restoration).

#### Void/delete response guidance: `data: null` required

The factory serialises object success values with `JSON.stringify`. `JSON.stringify` silently
strips `undefined` values from objects, so `{ data: undefined }` becomes `{}` after serialisation.

The backend `_success()` contract converts `undefined → null` via `data: data ?? null`. Therefore,
mock responses for void backend methods (for example `deleteAssignmentDefinition`) **must always
use `data: null`** in the response entry — never omit `data` or use `data: undefined`.
`startAssessmentRun` is not void: it returns `{ requestId: string }`, validated by
`StartAssessmentRunResponseSchema`, so its mocks must use that payload rather than `null` (see
[ProgressTracker](../data-shapes/progress-tracker.md)).

```typescript
// Correct — matches backend contract and survives JSON.stringify
deleteResponses: [{ kind: 'success', data: null }],

// Wrong — data: undefined is stripped by JSON.stringify, causing
//    ApiSuccessResponseSchema.superRefine to reject the envelope
deleteResponses: [{ kind: 'success', data: undefined }],

// Wrong — omitted data is also stripped by JSON.stringify
deleteResponses: [{ kind: 'success' }],
```

This applies equally to Vitest mock responses and E2E `RuntimeScenario` entries.

### Mock Setup Order (Critical Anti-Pattern)

**Problem:** Setting mock return values AFTER `renderWithFrontendProviders()` causes components to receive stale default mock data because React renders immediately with whatever mock values are in place at render time.

**Example - WRONG:**

```typescript
// Component renders with default mock (undefined or stale)
const { queryClient } = renderWithFrontendProviders(<Component />);
// Too late - component already rendered with wrong data
getAssignmentDefinitionMock.mockResolvedValue(initialDefinition);
```

**Example - CORRECT:**

```typescript
// Configure mocks BEFORE rendering
getAssignmentDefinitionMock.mockResolvedValue(initialDefinition);
const { queryClient } = renderWithFrontendProviders(<Component />);
// Now component renders with correct mock data
```

**React Query Specific Guidance:**

- Use `vi.hoisted()` for mock functions defined outside the test
- Use `queryClient.setQueryData()` to set initial query state BEFORE rendering
- For mutation-triggered refetches, you can set mocks for subsequent calls after the initial render

## Test Isolation Patterns

### Global stub installation and restoration

To install a mock `google` runtime for a transport test, use `vi.stubGlobal('google', ...)` with the
existing `createGoogleScriptRunApiHandlerMock(...)` harness, and restore it with an explicit
`vi.unstubAllGlobals()`:

```typescript
import { afterEach, vi } from 'vitest';
import { createGoogleScriptRunApiHandlerMock } from '../test/googleScriptRunHarness';

const runner = createGoogleScriptRunApiHandlerMock((request, callbacks) => {
  callbacks.successHandler?.({ ok: true, requestId: 'req-1', data: null });
});
vi.stubGlobal('google', { script: { run: runner } });

afterEach(() => {
  vi.unstubAllGlobals();
});
```

`vi.restoreAllMocks()` restores spies but does **not** remove globals installed with
`vi.stubGlobal`, so a stub left in place leaks into later tests. Always pair the stub with an
explicit `vi.unstubAllGlobals()` in the test cleanup, and do not assign to or delete
`globalThis.google` directly.

## React Query Testing Patterns

When testing components that use `@tanstack/react-query`'s `useMutation`, be aware that the mutation function receives **additional arguments** beyond the request data. The `mutateAsync` method passes mutation context as a second argument:

```typescript
const upsertMutation = useMutation({
  mutationFn: upsertAssignmentDefinition,
});
// When called: await upsertMutation.mutateAsync(request)
// The service receives: upsertAssignmentDefinition(request, context)
// Where context = { client: QueryClient, meta: undefined, mutationKey: undefined }
```

**Testing patterns:**

**Correct**: Check the first argument directly to avoid matching against the extra context object:

```typescript
// Check the first argument of the first call
expect(upsertAssignmentDefinitionMock.mock.calls[0][0]).toMatchObject({
  definitionKey: 'algebra-baseline',
  referenceDocumentUrl: expect.stringContaining('new-ref'),
});
```

**Correct**: If you need to verify the call structure with multiple arguments:

```typescript
// Verify call count and specific argument
expect(upsertAssignmentDefinitionMock).toHaveBeenCalledTimes(1);
expect(upsertAssignmentDefinitionMock.mock.calls[0][0]).toEqual(expectedRequest);
expect(upsertAssignmentDefinitionMock.mock.calls[0][1]).toHaveProperty('client');
```

**Wrong**: Using `toHaveBeenCalledWith` with asymmetric matchers fails when extra positional arguments are passed:

```typescript
// This fails because mock receives 2 arguments, not 1
expect(upsertAssignmentDefinitionMock).toHaveBeenCalledWith(
  expect.objectContaining({ definitionKey: 'algebra-baseline' })
);
```

### Query Client and Startup Warmup Mocking

When testing components that depend on React Query and startup warmup state, use `renderWithFrontendProviders` and set query data before rendering, for example `queryClient.setQueryData(queryKeys.assignmentTopics(), mockTopics)`. Mock fire-and-forget queries with `vi.spyOn(queryClient, 'query')`. Standardise warmup-state mocking with a small local factory that returns the readiness flags (`isDatasetReady`, `isDatasetFailed`, `isReady`, `warmupState`) for the datasets under test, and keep that factory beside the specs that use it.

## Test file layout

- Unit/component tests: `src/frontend/src/**/*.spec.{ts,tsx}`
- Shared test helpers: `src/frontend/src/test/**`
- Test setup: `src/frontend/src/test/setup.ts`
- E2E tests: `src/frontend/e2e-tests/**/*.spec.ts` (see `frontend-playwright-e2e.md`)
- Playwright config: `src/frontend/playwright.config.ts`

## CSS and style testing

`src/frontend/vite.config.ts` sets `css: true` so Vitest processes `?inline` CSS imports. Specs such as `appStylesRaw.ts` rely on this to read raw CSS strings.

HappyDOM has incomplete `getComputedStyle` support, which Ant Design uses for layout calculations. The shared setup installs `getComputedStyleMock` in `src/frontend/src/test/setup.ts` on both `globalThis` and `window`; use that setup rather than defining a local mock. For the setup location, see [Test file layout](#test-file-layout).

## Ant Design testing patterns

These patterns cover behaviour in the installed Ant Design version (and `@rc-component/dialog`)
that makes older test assumptions fail silently. Apply them when writing modal, select or
state-transition tests. The exact version is pinned in `src/frontend/package.json`.

### Modal mask (backdrop) click

Ant Design delegates modal rendering to `@rc-component/dialog`, which uses a **mousedown‑then‑mouseup
pair** on the `.ant-modal-wrap` element — not the `.ant-modal-mask` sibling. The handler checks
`e.target === wrapperRef.current` on both events.

Because the modal renders in a React portal, React Testing Library's `fireEvent` does **not**
reliably trigger React synthetic event handlers on portal‑mounted elements. The safe pattern
is to use native `dispatchEvent`:

```typescript
const wrap = dialog.closest('.ant-modal-wrap');
expect(wrap).not.toBeNull();

await act(async () => {
  wrap!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  wrap!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  wrap!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
});

expect(onClose).toHaveBeenCalledTimes(1);
```

Do **not** use `fireEvent.click()` on the mask — it will silently fail in happy-dom.

### Select placeholder text

Ant Design attaches `role="combobox"` to a void `<input type="search">` element. Void elements
have no `textContent`, so `expect(select).toHaveTextContent('placeholder')` always fails.

Use a more specific query instead:

```typescript
// Wrong: Fails — void element has no textContent
expect(screen.getByRole('combobox')).toHaveTextContent('Select an assignment');

// Correct: Works
expect(screen.getByText('Select an assignment')).toBeInTheDocument();
// or
expect(container.querySelector('.ant-select-selection-placeholder')).toHaveTextContent(
  'Select an assignment'
);
```

### Selected value rendered in multiple DOM locations

Ant Design renders the currently selected Select value in several places for accessibility
(an `aria-live` region, the Select display area, etc.). `getByText()` will throw
`Found multiple elements` errors.

Either narrow the query or use `getAllByText`:

```typescript
// Wrong: May find multiple matches
getByText('Essay');

// Correct: Narrow to the confirmation element
const items = getAllByText('Essay');
expect(items.length).toBeGreaterThan(0);

// Correct: Query a specific container
within(dialog).getAllByText('Essay');
```

### React 19 forbids render after unmount

React 19 throws `Cannot update an unmounted root` when `rerender()` is called after
`unmount()`. Testing state transitions across modal open/close cycles must use
separate `render()` calls with `cleanup()` between them:

```typescript
// Wrong: React 19 rejects this
const { unmount, rerender } = render(<Modal open />);
unmount();
rerender(<Modal open={false} />); // Cannot update an unmounted root

// Correct: Use separate renders
import { cleanup, render } from '@testing-library/react';

render(<Modal open />);
cleanup();
render(<Modal open={false} />);
```

### Playwright-specific Ant Design patterns

For Playwright-specific Ant Design patterns (StrictMode double-effect handling, `Typography.Text`
visibility, E2E runtime mock infrastructure, `selectVisibleOption`, and modal mask clicks in
a real browser), see `docs/developer/frontend/frontend-playwright-e2e.md`.

### Stacked dialogs share the test-only `aria-labelledby` id

The installed `@rc-component/util` `useId` returns the constant `test-id` when
`process.env.NODE_ENV === 'test'`, so every dialog rendered in one test shares
`aria-labelledby="test-id"`. `getByRole('dialog', { name })` then resolves whichever title
element comes first in the document, which is wrong as soon as two dialogs stack (for example a
reference-data manager opened over a bulk form modal).

Locate a specific stacked dialog by its visible title element instead:

```typescript
const dialog = screen
  .getAllByRole('dialog')
  .find((candidate) => within(candidate).queryByText(title, { selector: '.ant-modal-title' }));
```

Treat this as a bounded harness caveat, not as licence to drop accessible-name coverage. Real
browsers assign unique ids, so the Playwright journey still asserts each dialog's true
accessible name.

### rc-select reads legacy `which`/`keyCode`

The installed `@rc-component/select` `OptionList.onKeyDown` switches on `event.which`, but
`user-event` deliberately leaves the deprecated `keyCode`/`which` fields at zero, so
`user.keyboard('{ArrowDown}')` does not navigate a Select dropdown. Dispatch `keydown` on the
focused combobox with explicit `key`/`code` and matching `keyCode`/`which`, wrapped in `act`,
and assert `aria-activedescendant` before pressing Enter. Keep the keyboard expectation intact;
do not replace it with a hidden-option assertion or drop the real-browser keyboard/closemotion
coverage.

### Sticky student tables render as a split

The Student Averages table and the Task Heatmap (embedded and standalone) enable Ant Design's
`sticky` mode, so each renders as two tables plus a scrollbar:

- `.ant-table-header.ant-table-sticky-holder` holds the header table. Base every `columnheader`
  query here.
- `.ant-table-body` holds the body table and owns the horizontal overflow. Base every row and
  cell query here.
- `.ant-table-sticky-scroll` holds the pinned scrollbar, and renders only while the body overflows
  horizontally and its scroll region crosses the viewport bottom. `happy-dom` never measures
  overflow, so component specs assert the holder and body structure only; the bar's behaviour
  belongs to Playwright.

Never resolve a sticky student table by accessible name. Both tables supply a label
(`Task Heatmap`, `Student Averages`) and Ant Design copies it onto both halves, so
`getByRole('table', { name: 'Task Heatmap' })` matches two elements and fails strict mode. Scope
through the owning `Card` or wrapper, then use the structural bases: rows and cells
from `.ant-table-body`, column headers from `.ant-table-header.ant-table-sticky-holder`.
Wrapper-scoped queries remain valid only for roles whose occurrence count the split leaves
unchanged, such as a named column header.

The body `tbody` starts with an `aria-hidden` `tr.ant-table-measure-row` that repeats the column
titles as text. Count data rows with `tbody tr.ant-table-row`; a bare `tbody tr` includes the
measure row. For the same reason, assert headers by role rather than by text.

## `act()` Warning Avoidance

The project runs React 19 with `happy-dom` as the test environment. React 19 enforces
strict `act()` compliance, and the happy-dom / Ant Design / React Query combination can
produce `act(...)` warnings even in correctly passing tests. None of these warnings
indicate bugs in application code, but they clutter output and obscure real failures.

### Causes

The warnings come from async state updates landing outside `act()` boundaries: happy-dom does not natively support `act()`, Ant Design `rc-motion` schedules timers and animation frames outside them, React Query cache resolution can settle after a mock resolves, and the synchronous GAS harness invokes callbacks in the same call stack.

### Prevention rules

1. **Prefer `userEvent` over `fireEvent`.** Always import interaction helpers from
   `@testing-library/user-event` and use `await user.click(...)`,
   `await user.selectOptions(...)`, etc. `fireEvent` is synchronous and does not
   wrap interactions in `act()` — every `fireEvent.click(...)` in a test with async
   side effects is a potential warning source.

2. **Use `mockImplementation(() => Promise.resolve(value))` instead of
   `mockResolvedValue(value)`.** The former integrates more reliably with Testing
   Library's `act` boundaries. The latter creates microtask-based promises that tend
   to resolve after the current `act()` block has finished.

3. **Always `await` async queries.** Use `await screen.findByRole(...)`,
   `await screen.findByText(...)`, or `await waitFor(() => ...)` to wait for DOM
   updates triggered by async work. Synchronous assertions after state-changing
   interactions let the test finish before React settles.

4. **Assert on final visible state for antd animations.** Instead of trying to
   synchronise with animation lifecycles, wait for the expected DOM element to appear:
   `await screen.findByText('expected text')`. Once the element is visible, the
   animation has settled.

5. **The shared setup sets `globalThis.IS_REACT_ACT_ENVIRONMENT = true`.** Specs
   must not set it themselves.

6. **Avoid `fireEvent.mouseDown` / `fireEvent.click` on antd Select components.**
   Ant Design Select triggers dropdown rendering through `rc-motion` via a
   mousedown-then-click sequence. Use `userEvent.click(...)` or
   `userEvent.selectOptions(...)` instead, which handle the full gesture and wait for
   motion to settle.

7. **Wrap direct mock callback calls in `act()`.**
   When tests invoke callbacks obtained from mock components (for example
   `properties.onClose()` or `properties.onCreateSuccess(...)` on a wizard mock),
   those calls trigger synchronous React state transitions inside component state
   reducers that aren't wrapped by any user interaction. Enclose them in
   `await act(async () => { ... })`:

   ```typescript
   await act(async () => {
     properties.onClose();
   });

   await act(async () => {
     properties.onCreateSuccess('new-def-key');
   });
   ```

   If the callback triggers async work (e.g. a `useMutation`), the `act()` wrapper
   prevents the associated state updates from escaping the current test step.

8. **Wrap `rerender()` calls in `act()` when they change component props that
   trigger async initialisation.**
   `rerender(...)` from Testing Library is synchronous and does not wrap the
   component's re-mount / effect re-run inside `act()`. If the re-render changes
   props that trigger data fetching, state transitions, or animation mounts, wrap
   the call in `await act(async () => { ... })`:

   ```typescript
   await act(async () => {
     rerender(
       <QueryClientProvider client={queryClient}>
         <AssessTaskModal {...defaultProperties({ open: false })} />
       </QueryClientProvider>
     );
   });
   ```

   This applies specifically to prop changes that cause the component to mount
   fresh effects (for example toggling `open` on a modal, or changing a `classId`
   that triggers a `useEffect` fetch).

## Notes

- Frontend unit/component tests run in the frontend package (`src/frontend`) through root scripts.
- For Playwright E2E tests, see `docs/developer/frontend/frontend-playwright-e2e.md`.
- If frontend architecture changes substantially, update this file, `frontend-playwright-e2e.md`, and `.opencode/agents/testing-specialist.md` together.

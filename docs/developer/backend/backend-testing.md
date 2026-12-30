# Backend Testing

Guidance for writing and maintaining tests for the Google Apps Script (GAS) backend: the runtime model, test layout, harness rules, and the conventions that keep suites meaningful.

## Overview

Assessment Bot uses **Vitest** in a Node environment. Backend tests exercise logic, serialisation, state management, persistence workflows and error behaviour against mocked GAS services. They never call live GAS, Drive, Classroom or network services.

Production backend code is concatenated into one GAS script, not loaded as a Node module graph. Tests must adapt to that runtime model rather than making production files behave like Node modules.

Configuration lives in `vitest.config.js`, which defines four projects:

| Project                     | Includes                                       | Command                         |
| --------------------------- | ---------------------------------------------- | ------------------------------- |
| `node`                      | `tests/**/*.test.js`                           | `npm run test:backend`          |
| `synthetic-analysis`        | `tests/synthetic-analysis/**/*.test.ts`        | `npm run test:synthetic`        |
| `synthetic-analysis-stress` | `tests/synthetic-analysis-stress/**/*.test.ts` | `npm run test:synthetic:stress` |
| `plugins`                   | `.opencode/plugins/**/*.test.ts`               | `npm run test:plugins`          |

## Test Runtime Model

GAS concatenates backend files in filename order, so file order is part of runtime behaviour. Numeric prefixes encode that order:

| Prefix        | Role                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `00_*`        | Foundational primitives and constants, loaded first                                                                                 |
| `01_*`–`03_*` | Ordered support files used by later files                                                                                           |
| `98_*`        | Main implementation for a concern                                                                                                   |
| `99_*`        | Legacy globals or thin entry helpers loaded after the implementation; do not add new transport here (see [API Layer](api-layer.md)) |
| `y_*`         | Controller layer                                                                                                                    |
| `z_*`         | API and entry layer, loaded after controllers                                                                                       |

Rules:

- Do not rename numbered files, change prefixes, or renumber a file to make a test import resolve; load order is runtime behaviour.
- Load or expose prerequisites before dependent files in tests.
- Point tests at the real current file paths, not stale aliases.

### Production/test boundary

Production files stay GAS-first. The only permitted Node shim is a guarded export block at the end of the file:

```javascript
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    myFunction,
    MyClass,
  };
}
```

Do not add guarded `require()` calls near the top of runtime files to backfill globals for tests. Attach missing globals in `tests/setupGlobals.js` or a test helper instead, and keep production code reading:

```javascript
const STALE_REQUEST_AGE_MS =
  ACTIVE_REQUEST_STALE_MINUTES *
  RuntimeConstants.SECONDS_PER_MINUTE *
  RuntimeConstants.MS_PER_SECOND;
```

The test harness is responsible for:

- attaching globals GAS files expect;
- loading prerequisites in GAS order;
- mocking GAS services and internal singletons;
- keeping test-only configuration out of runtime source.

## Running Tests

```bash
# Backend suite
npm run test:backend

# Watch mode
npm run test:backend:watch

# One file
npm run test:backend -- tests/models/abclass.test.js

# One folder
npm run test:backend -- tests/models/

# Filter by test name
npm run test:backend -- -t "serialise"

# Synthetic-analysis suites
npm run test:synthetic

# Every project in sequence
npm test
```

## Coverage Gate

Backend coverage follows the three-tier policy in [Coverage policy](../testing/testing-policy.md#coverage-policy). Run the backend scope with:

```bash
npm run test:backend:coverage
```

The backend floor and per-file critical thresholds are configured in `vitest.config.js`; see [Coverage policy](../testing/testing-policy.md#coverage-policy). This command enforces tiers 1 and 3; tier 2 is checked by `npm run coverage:patch` after the coverage scopes have run.

- Do not waive, suppress or lower a threshold to make the aggregate green.
- `npm run test:coverage` chains every project and stops at the first failing scope. Run each scope's `:coverage` command explicitly when you need results after an earlier failure.
- The regression checker's `backend-test-coverage-check` runs `npm run test:backend` without coverage, so it can pass while `npm run test:coverage` fails.

## Test Layout

Test directories mirror the source tree; the following mappings are not obvious from the path alone:

| Path                                    | Covers                                                                                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/api/` vs `tests/api/apiHandler/` | `tests/api/` holds thin `z_Api` transport-wrapper tests; `tests/api/apiHandler/` holds allowlist, dispatcher routing, auth, envelope and real-path dispatcher suites |
| `tests/backend-api/`                    | Backend API units for mutation, validation and definition helpers (distinct from the transport wrappers in `tests/api/`)                                             |
| `tests/y_controllers/`                  | Assignment-definition controller task parsing and equivalence (distinct from the facade tests in `tests/controllers/`)                                               |
| `tests/synthetic-analysis-stress/`      | Opt-in large-graph stress suites, excluded from normal runs                                                                                                          |
| `tests/__mocks__/` vs `tests/mocks/`    | `__mocks__/` holds committed mock data; `mocks/` holds domain mocks                                                                                                  |
| `tests/setupGlobals.js`                 | Global environment installed before every backend and synthetic suite                                                                                                |

## Canonical Synthetic Fixtures

The canonical-fixture directive, exceptions and regeneration rule live in [Synthetic Test Data](../testing/synthetic-test-data.md#policy-canonical-fixtures-for-tests). See [Writing tests against the regenerated corpus](../testing/synthetic-test-data.md#writing-tests-against-the-regenerated-corpus) for expectation derivation.

Load a committed view with `loadSyntheticAnalysisProfile(profileName, viewName)` from `scripts/synthetic-test-data/loadSyntheticAnalysisProfile.js`. Views are deeply frozen; clone before adapting or mutating. For corpus topology, profile and view selection, mutation isolation and commands, see [Synthetic Test Data](../testing/synthetic-test-data.md).

### Backend model-input adapter

`scripts/synthetic-test-data/toBackendModelInputs.js` is test-only infrastructure. Production backend source must never import it.

- Export `loadBackendModelInputs(profileName)`. The profile name is required; use `'small'` by default and `'medium'` for wider variants.
- Return `{ classPartials, classesById, assignmentsByKey }` as independently cloned outputs. The adapter resolves definition views internally and shares no mutable nodes between outputs.
- Class-embedded assignments stay redacted partials with their raw `assignmentDefinitionKey`; the adapter attaches a cloned summary `assignmentDefinition` that `AssignmentDefinition.fromJSON()` accepts.
- Standalone `assignmentsByKey` records keep their full keyed-task definitions so `Assignment.toJSON()` still treats them as full.
- Genuine partial-only definitions stay partial. Never promote them or drop their assignments.
- Preserve raw canonical values, including `assignmentWeighting: null`. Any restoration-time normalisation belongs to the model constructor.
- Never feed a frontend assignment partial directly to `Assignment.fromJSON()`, and never mutate a frozen loader view.
- `ABClass.fromJSON()` does not hydrate `teachers[]`. Wrap owner restoration in `withTemporaryGlobals({ Teacher: () => Teacher }, ...)`; when a test needs the shared `Teacher.toJSON()` serialiser, materialise plain entries with `Teacher.fromJSON()` while composing the class. Do not add production teacher-array hydration.

Shared backend model-input assertions live in `tests/synthetic-analysis/backendModelInputAssertions.js`. They are not reachable through `#test-helpers/*`; import them relative to the suite. `expectMetadataNodesDetached(snapshots)` guards the metadata ownership-isolation contract across cloned copies.

### Import routes

| Specifier           | Maps to                                     | Use                                         |
| ------------------- | ------------------------------------------- | ------------------------------------------- |
| `#backend/*`        | `src/backend/*`                             | Backend CommonJS owners                     |
| `#synthetic-data/*` | `scripts/synthetic-test-data/*`             | ESM-only loader, adapter and bridge modules |
| `#test-helpers/*`   | `tests/helpers/*`                           | Shared test helpers, two or more parents up |
| `#synthetic/*`      | `tests/__mocks__/data/synthetic-analysis/*` | Committed JSON views                        |

- Suites that consume bootstrap globals must load backend CommonJS owners through `#backend/*` with `require()`. Mixing static ESM backend imports with the bootstrap CommonJS globals creates duplicate module identities and silently splits coverage counters.
- The synthetic adapter and loader are ESM-only, so import them with static named `import` from `#synthetic-data/*`.
- `#test-helpers/*` resolves to CommonJS helpers. Use one route for a given helper within a suite; do not mix `require` and `import` of the same module.
- Relative imports may traverse at most one parent. Two or more parents require a configured alias. Nearby helpers reached as `../helpers/...` stay relative: from `tests/requestHandlers/`, use `../helpers/globalMockManager.js`, not `#test-helpers/globalMockManager.js`.

### Real-path dispatcher suites

`setupApiHandlerTestContext` deliberately stubs `ABClassController` and the transport helpers. Default stubs and prebuilt synthetic responses are not evidence of real domain validation.

When a suite claims a real dispatcher contract, start from the shared setup, then reinstall the real controller and real mutation/read handlers before dispatch, restoring all globals afterwards. `tests/api/apiHandler/dispatcher-integration.test.js` and `tests/api/apiHandler/abclassMetadataTestContext.js` show the pattern.

## API Layer Tests

API-layer tests (`tests/api/`, target `src/backend/z_Api`) cover thin boundary wrappers: delegation to the correct controller method, required parameters and fail-fast error propagation. Do not duplicate deep business logic at this level; cover it in controller and service suites.

Transport-level suite placement is pinned in [Frontend Testing § Test naming and traceability](../frontend/frontend-testing.md#test-naming-and-traceability).

## Suite-Specific Notes

Most suites are self-describing. The following ownership rules are not obvious from filenames alone:

- **LLM request suites** share the real `BaseRequestManager`, `LLMRequestManager`, `Assessment` and item owners through `tests/helpers/llmRequestManagerHarness.js`; run-stop scenarios additionally use `tests/helpers/llmRunStopHarness.js`. The concern split across `llmRequestManager.*.test.js` files keeps each file within the backend file-size limit (see [backend-file-organisation.md](backend-file-organisation.md)).
- **Image hydration** suites share setup through `tests/requestHandlers/imageManagerTestHelpers.js`. `imageManager.integration.test.js` connects the real `SlidesAssignment.processImages()` caller and controller/store seam; the other `imageManager*.test.js` suites are hermetic probes, not durable-persistence or live-GAS evidence.
- **Assignment-definition partials** suites share fixtures and module-load helpers in `tests/helpers/assignmentDefinitionPartialsTestHelpers.js`.
- **Backend configuration transport** is covered by `tests/api/backendConfigApi.test.js`; broader dispatcher and allowlist coverage belongs in `tests/api/apiHandler/`.
- **Assignment persistence completion gate**: `tests/controllers/ABClassController/ABClassAssignmentOps.unit.test.js` owns criterion-map, coverage, shared-artefact rejection and write-projection cases; `ABClassAssignmentOps.completionGate.test.js` owns the marker-1 graph/source contradictions the gate must reject before any store operation.
- **Completed-run failed-task counting** lives in the `completed-run failed-item counting` block in `tests/controllers/assignmentController.hydration.test.js`; the end-to-end completion feedback path is in `tests/controllers/assignmentRunCompletion.test.js`.

## Test Conventions

- Name tests and helpers after the behaviour, domain or transport concept they verify. Do not name them after action-plan sections.
- Assert on observable outcomes: returned values, persisted payloads, emitted logs and envelope contents.
- Follow the [canonical-fixture policy](../testing/synthetic-test-data.md#policy-canonical-fixtures-for-tests) when deriving realistic class and assignment graphs.
- Keep the real domain models, shared transport and normaliser in the chain when a suite claims their contract; mock only external seams such as LLM HTTP, the script cache and Drive.
- Treat hermetic stubs as boundary evidence only. They do not prove live GAS, network, cache-expiry, deployed-logging or durable-persistence behaviour.
- Prefer the shared factories and harnesses over ad-hoc mocks.
- Keep one behaviour per test and avoid ordering dependencies between tests.
- Model vendor-faithful DbManager results: an `_id`-only no-op `updateOne` operator patch (for example `$set`) counts as a match, while a query-filter no-op does not.
- Use British English in descriptions and comments.
- Remove temporary `console.*` debugging output before handing work back.

## Test Helpers

| Helper                                       | Owns                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| `mockFactories.js`                           | GAS and service mocks, controller setup, collection and dual-store mocks |
| `modelFactories.js`                          | Model and assignment factories                                           |
| `singletonTestSetup.js`                      | Singleton harness and controlled GAS mocks                               |
| `apiHandlerTestUtils.js`                     | Dispatcher context; controller and transport seam install/restore        |
| `globalMockManager.js`                       | Saving, restoring and temporarily replacing globals                      |
| `testUtils.js`                               | Small generic helpers                                                    |
| `llmRequestManagerHarness.js`                | Real LLM runtime, native cache and model setup                           |
| `llmRunStopHarness.js`                       | Canonical multi-item run-stop fixture                                    |
| `llmRunStopScenarioSteps.js`                 | Stop-scenario validation, seeding and native-response steps              |
| `abclassReadClassTestHelpers.js`             | ABClass read-view fixtures and collection router                         |
| `abclassPartialsRegistryTestHelpers.js`      | Partial-registry suite setup and teardown                                |
| `assignmentControllerTriggerContextMocks.js` | Trigger-context and user-properties global mocks                         |
| `assignmentControllerCollaboratorMocks.js`   | AssignmentController collaborator doubles                                |

Remaining domain-specific helpers live in `tests/helpers/`: `assignmentDefinitionTestHelpers.js`, `assignmentDefinitionPartialsTestHelpers.js`, `backendConfigTestHelpers.js`, `controllerTestHelpers.js`, `driveManagerFacadeMocks.js`, `feedbackTestHelpers.js`, `slidesParserTestHarness.js`, `validationTestHelpers.js` and `abclassRosterPersistenceTestHelpers.js`. `imageManagerTestHelpers.js` lives alongside its suites in `tests/requestHandlers/`.

`imageManagerTestHelpers.js` owns the shared setup for the `imageManager*.test.js` suites: the dummy and real `BaseRequestManager` global installers, `loadImageManager()`, `buildManager(overrides)`, the `imageArtifact`, `httpOutcome` and `networkOutcome` factories, the global-mock `beforeEach`/`afterEach` registrars, and the shared LLM-bypass expectation.

`llmRunStopHarness.js` keeps single-task candidate selection as its default. The opt-in `selectionMode: 'multi-task'` (or `createMultiTaskRunStopAssignment`) requires numeric-healthy TEXT candidates on at least two tasks of one assignment for same-batch-survivor scenarios; both modes use the unchanged type-matching realism gate and fail loudly when no qualifying assignment exists. See the helper's JSDoc for the full API.

See the JSDoc in each helper for its API. Do not duplicate that reference here.

## Global Mocks

Never use bare `delete global.X` in cleanup. Deleting a global that `tests/setupGlobals.js` installed pollutes later suites and causes teardown failures.

Use `tests/helpers/globalMockManager.js` instead:

```javascript
import { withTemporaryGlobals } from '../helpers/globalMockManager.js';

it('uses a temporary global', () => {
  const result = withTemporaryGlobals({ ProgressTracker: () => mockProgressTracker }, () =>
    runCodeUnderTest()
  );

  expect(result).toBe('expected');
});
```

For multi-test suites, prefer the `mockGlobals` beforeEach/afterEach pair. For manual control, use `saveGlobals`/`restoreGlobals`. The helper's JSDoc documents every pattern.

`tests/setupGlobals.js` installs the base environment: `BaseSingleton`, core GAS-like globals (`Utils`, `Utilities`, `Logger`, `PropertiesService`, `LockService`, `CacheService`), error types, domain owners such as `ABClassMetadata`, `Assignment`, `TaskDefinition`, `ArtifactFactory`, and a lightweight `ProgressTracker` and `ClassroomManager`.

## Module Cache

Clear `require.cache` only when a module holds state that must reset between tests, such as singletons:

```javascript
beforeEach(() => {
  delete require.cache[require.resolve('#backend/Models/MySingleton.js')];
  MySingleton = require('#backend/Models/MySingleton.js');
});
```

Prefer `Singleton.resetForTests()` when the owner provides it (see [Singleton Pattern](singletons.md)); clear `require.cache` only when module state itself must be re-evaluated.

## Backend Logging Test Expectations

When backend logging behaviour or error boundaries change, add explicit regression coverage.

1. Add regression tests for critical logging boundaries.
2. For execution-log fidelity, assert at the logger-output seam (`ABLogger` → console), not only mocked logger calls.
3. Failure-path tests must verify both the transport or control-flow outcome and developer-log preservation.
4. When touching `apiHandler` failure paths, prove downstream logs stay visible and boundary logs follow policy without widening frontend error envelopes.

See [Backend Logging and Error Handling](backend-logging-and-error-handling.md) for the policy itself.

## Anti-Patterns

Treat these as regressions if they reappear.

### 1. Stale import paths

Do not import backend owners via stale relative paths or through `z_Api`; use `#backend/*` (mapped to `src/backend/*` in `package.json`). Configuration files keep their numeric prefixes (`03_validators.js`, `98_ConfigurationManagerClass.js`).

### 2. Test fallbacks in production runtime code

Do not add guarded `require()` logic near the top of a GAS file to backfill globals. Attach the global in `tests/setupGlobals.js`; keep production files GAS-style apart from the guarded end-of-file export block.

### 3. Breaking numbered-file references

Numeric prefixes are part of the dependency contract. `require('./1_configKeysAndSchema')` is wrong when the file is `01_configKeysAndSchema.js`.

### 4. Naming tests after action-plan sections

Avoid `describe('Section 1 transport', ...)`, `SECTION_1_API_METHOD_NAMES` and similar. Use behaviour-focused names. Rename legacy section-based names when you next touch those tests.

### 5. Deleting globals without restoring

Do not `delete global.X` in `afterEach`. Save and restore with `globalMockManager` (see [Global Mocks](#global-mocks)).

### 6. Vacuous tests

A test that still passes when the behaviour it names is removed, stubbed or broken adds no protection. Check new tests against the definition and pattern list in [Vacuous tests](../testing/testing-policy.md#vacuous-tests), and replace or delete them rather than keeping them for coverage.

## Frontend Tests

Frontend unit and E2E tests have their own tooling and policy. See [Frontend Testing](../frontend/frontend-testing.md).

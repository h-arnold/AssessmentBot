# Backend Testing

Guidance for writing and maintaining tests for the Google Apps Script (GAS) backend: the runtime model, test layout, harness rules and suite ownership.

## Overview

Assessment Bot uses **Vitest** in a Node environment. Backend tests exercise logic, serialisation, state management, persistence workflows and error behaviour against mocked GAS services. They never call live GAS, Drive, Classroom or network services.

Production backend code is concatenated into one GAS script, not loaded as a Node module graph. Tests must adapt to that runtime model rather than making production files behave like Node modules.

Apply the [Testing Policy](../testing/testing-policy.md) for test levels, the one-test-of-record rule, coverage and vacuous tests.

## Test Runtime Model

GAS concatenates backend files in filename order, so file order is part of runtime behaviour. [Backend File and Folder Organisation](backend-file-organisation.md#concatenation-and-load-order-model) owns numbering and dependency-order rules.

Rules:

- Do not rename numbered files, change prefixes, or renumber a file to make a test import resolve; load order is runtime behaviour.
- Load or expose prerequisites before dependent files in tests.
- Point tests at the real current file paths, not stale aliases.

### Test harness boundary

Follow the [Node test compatibility boundary](backend-file-organisation.md#node-test-compatibility-boundary) for production files. Attach missing globals in `tests/setupGlobals.js` or a test helper rather than adding Node wiring to runtime source.

The test harness is responsible for:

- attaching globals GAS files expect;
- loading prerequisites in GAS order;
- mocking GAS services and internal singletons;
- keeping test-only configuration out of runtime source.

## Running Tests

The root `vitest.config.js` and `package.json` own project selection and commands.

```bash
# Backend suite
npm run test:backend

# Watch mode (for debugging only)
npm run test:backend:watch

# One file
npm run test:backend -- tests/models/abclass.test.js

# One folder
npm run test:backend -- tests/models/

# Filter by test name
npm run test:backend -- -t "serialise"

# Synthetic-analysis suites
npm run test:synthetic

# Opt-in large-graph stress suites
npm run test:synthetic:stress
```

## Coverage Gate

Backend coverage follows the [Coverage policy](../testing/testing-policy.md#coverage-policy). Root `vitest.config.js` owns the backend floor and critical per-file thresholds.

```bash
npm run test:backend:coverage
```

Do not waive, suppress or lower a threshold to make the aggregate green.

## Test Layout

Test directories mirror the source tree; the following mappings are not obvious from the path alone:

| Path                                 | Covers                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `tests/backend-api/`                 | Backend API units for mutation, validation and definition helpers (distinct from the transport wrappers in `tests/api/`) |
| `tests/y_controllers/`               | Assignment-definition controller task parsing and equivalence (distinct from the facade tests in `tests/controllers/`)   |
| `tests/synthetic-analysis-stress/`   | Opt-in large-graph stress suites, excluded from normal runs                                                              |
| `tests/__mocks__/` vs `tests/mocks/` | `__mocks__/` holds committed mock data; `mocks/` holds domain mocks                                                      |
| `tests/setupGlobals.js`              | Global environment installed before every backend and synthetic suite                                                    |

## Canonical Synthetic Fixtures

The canonical-fixture directive, exceptions and regeneration rule live in [Synthetic Test Data](../testing/synthetic-test-data.md#policy-canonical-fixtures-for-tests). See [Writing tests against the regenerated corpus](../testing/synthetic-test-data.md#writing-tests-against-the-regenerated-corpus) for expectation derivation.

Use `loadSyntheticAnalysisProfile` from `scripts/synthetic-test-data/loadSyntheticAnalysisProfile.js` to load a committed view; its JSDoc owns the API. Views are deeply frozen, so clone before adapting or mutating. [Synthetic Test Data](../testing/synthetic-test-data.md) owns corpus topology, profile and view selection, mutation isolation and commands.

### Backend model-input adapter

`scripts/synthetic-test-data/toBackendModelInputs.js` is test-only infrastructure. Production backend source must never import it. The adapter's JSDoc owns the `loadBackendModelInputs` cloning, definition and partial-record contracts.

`ABClass.fromJSON()` does not hydrate `teachers[]`. Wrap owner restoration in `withTemporaryGlobals({ Teacher: () => Teacher }, ...)`; when a test needs the shared `Teacher.toJSON()` serialiser, materialise plain entries with `Teacher.fromJSON()` while composing the class. Do not add production teacher-array hydration.

Shared backend model-input assertions live in `tests/synthetic-analysis/backendModelInputAssertions.js`. They are not reachable through `#test-helpers/*`; import them relative to the suite. `expectMetadataNodesDetached(snapshots)` guards the metadata ownership-isolation contract across cloned copies.

### Import routes

Use the import routes registered in `package.json` and `vitest.config.js`. Use `#test-helpers/*` for shared helpers two or more parents up; nearer helpers stay relative. Load committed views through `loadSyntheticAnalysisProfile` or `@synthetic/*`.

Do not import backend owners through `z_Api` or stale relative paths. Suites that consume bootstrap globals must load backend CommonJS owners through `#backend/*` with `require()`. Mixing static ESM backend imports with the bootstrap CommonJS globals creates duplicate module identities and silently splits coverage counters.

The synthetic adapter and loader are ESM-only, so import them with static named `import` from `#synthetic-data/*`. Use one route for a given helper within a suite; do not mix `require` and `import` of the same module.

Relative imports may traverse at most one parent. Two or more parents require a configured alias. Nearby helpers reached as `../helpers/...` stay relative: from `tests/requestHandlers/`, use `../helpers/globalMockManager.js`, not `#test-helpers/globalMockManager.js`.

### Real-path dispatcher suites

`setupApiHandlerTestContext` deliberately stubs `ABClassController` and the transport helpers. Default stubs and prebuilt synthetic responses are not evidence of real domain validation.

When a suite claims a real dispatcher contract, start from the shared setup, then reinstall the real controller and real mutation/read handlers before dispatch, restoring all globals afterwards. Follow the pattern in `tests/api/apiHandler/dispatcher-integration.test.js` and `tests/api/apiHandler/abclassMetadataTestContext.js`.

## API Layer Tests

API-layer wrapper tests (`tests/api/`, target `src/backend/z_Api`) cover thin boundary wrappers: delegation to the correct controller method, required parameters and fail-fast error propagation. Focused `apiHandler` locking and timing suites also live directly in `tests/api/`. Do not duplicate deep business logic at this level; cover it in controller and service suites.

Transport-level suite placement is pinned in [Frontend Testing § Test naming and traceability](../frontend/frontend-testing.md#test-naming-and-traceability).

## Suite Ownership

Most suites are self-describing. The following ownership rules are not obvious from filenames alone:

- **LLM request suites** share the real `BaseRequestManager`, `LLMRequestManager`, `Assessment` and item owners through `tests/helpers/llmRequestManagerHarness.js`; run-stop scenarios additionally use `tests/helpers/llmRunStopHarness.js`. Extend these harnesses rather than building parallel setup. The concern split across `llmRequestManager.*.test.js` files keeps each file within the backend file-size limit (see [backend-file-organisation.md](backend-file-organisation.md)).
- **Image hydration** suites share setup through `tests/requestHandlers/imageManagerTestHelpers.js`. `imageManager.integration.test.js` connects the real `SlidesAssignment.processImages()` caller and controller/store seam; the other `imageManager*.test.js` suites are hermetic probes, not durable-persistence or live-GAS evidence.
- **Assignment-definition partials** suites share fixtures and module-load helpers in `tests/helpers/assignmentDefinitionPartialsTestHelpers.js`.
- **Assignment persistence completion gate**: `tests/controllers/ABClassController/ABClassAssignmentOps.unit.test.js` owns criterion-map, coverage, shared-artefact rejection and write-projection cases; `ABClassAssignmentOps.completionGate.test.js` owns the marker-1 graph/source contradictions the gate must reject before any store operation.
- **Completed-run failed-task counting** lives in the `completed-run failed-item counting` block in `tests/controllers/assignmentController.hydration.test.js`; the end-to-end completion feedback path is in `tests/controllers/assignmentRunCompletion.test.js`.

## Test Conventions

- Name tests and helpers after the behaviour, domain or transport concept they verify. Do not name them after action-plan sections; rename legacy section-based names when you next touch those tests.
- Keep the real domain models, shared transport and normaliser in the chain when a suite claims their contract; mock only external seams such as LLM HTTP, the script cache and Drive.
- Treat hermetic stubs as boundary evidence only. They do not prove live GAS, network, cache-expiry, deployed-logging or durable-persistence behaviour.
- Keep one behaviour per test and avoid ordering dependencies between tests.
- Model vendor-faithful DbManager results: an `_id`-only no-op `updateOne` operator patch (for example `$set`) counts as a match, while a query-filter no-op does not.

## Test Helpers

Prefer shared factories and harnesses over ad-hoc mocks. Discover helpers from `tests/helpers/`, suite-local helpers and their JSDoc; extend the existing owner rather than adding a parallel helper. The JSDoc owns each helper's API.

## Global Mocks

Never use bare `delete global.X` in cleanup. Deleting a global that `tests/setupGlobals.js` installed pollutes later suites and causes teardown failures.

Use `tests/helpers/globalMockManager.js` instead. The helper's JSDoc documents every pattern.

## Module Cache

Prefer `Singleton.resetForTests()` when the owner provides it (see [Singleton Pattern](singletons.md)). Clear `require.cache` only when module state itself must be re-evaluated between tests.

## Backend Logging Test Expectations

When backend logging behaviour or error boundaries change, add explicit regression coverage:

- Assert execution-log fidelity at the logger-output seam (`ABLogger` → console), not only mocked logger calls.
- Verify both the transport or control-flow outcome and developer-log preservation in failure-path tests.
- For `apiHandler` failure paths, prove downstream logs stay visible and boundary logs follow policy without widening frontend error envelopes.

See [Backend Logging and Error Handling](backend-logging-and-error-handling.md) for the policy itself.

## Frontend Tests

Frontend unit and E2E tests have their own tooling and policy. See [Frontend Testing](../frontend/frontend-testing.md).

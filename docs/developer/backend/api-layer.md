# Backend API Layer (`src/backend/z_Api`)

## Purpose

`src/backend/z_Api` contains the Google Apps Script global transport handlers invoked by the React frontend through `apiHandler`. It is the sole backend transport owner for frontend-callable methods.

This layer is deliberately REST-ish in structure:

- group functions by domain/resource
- keep endpoint-style naming coherent within each file
- use each `.js` file as an API surface for a specific capability area

## Canonical data-shape specifications

All API contracts — request shapes, response envelopes, transport-boundary validation rules, and
persisted data models — are documented in canonical specifications under
`docs/developer/data-shapes/`. These docs are the authoritative contract reference for the
entire codebase.

**Before changing any API method, schema, transport shape, or persistence model, you must:**

1. Read the relevant data-shape specification(s) in `docs/developer/data-shapes/` that cover the
   contract you are changing.
2. Ensure the planned change is accounted for in those docs — either as an existing entry to be
   modified or as a new `Not implemented` planned entry; see
   [AGENTS.md § Same-Change Documentation Obligation](../../../AGENTS.md#72-same-change-documentation-obligation).
3. Update the specification to match the implementation as part of the change.

Do not modify API contracts based on assumptions about what the data-shape docs say. Always verify
against the current specification first.

## Shared helpers

Transport helpers are trailing-underscore functions in the relevant `z_Api` file; their JSDoc owns their signatures and detailed behaviour. Domain validators live with their owning class or controller.

- `validateParametersObject_()` and `validateMutationClassId_()` (`src/backend/z_Api/abclass/`) — request-shape and safe-identifier checks for ABClass transport handlers.
- `_validateRequestMetadata(parameters)` (`src/backend/y_controllers/ABClassController/ABClassValidation.js`) — metadata request gate for ABClass upsert and update; see [Controller request gate](#controller-request-gate).
- `adaptMetadataRequestError_(methodName, operation)` (`src/backend/z_Api/abclass/abclassMutations.js`) — converts request-tagged metadata failures into `ApiValidationError`; see [Transport error adaptation](#transport-error-adaptation).
- `ABClassMetadataStandings` (`src/backend/Models/ABClassMetadataStandings.js`) — nested baseline-average and standings validators plus their copy helpers, called from `ABClassMetadata.validateMetadata()` (via `_validateNewFields()`) and `ABClassMetadata._copyMetadata()`. It keeps the facade within the backend file-size limit (see [backend-file-organisation.md](backend-file-organisation.md)) while `ABClassMetadata` remains the single validation and copy owner, reusing the facade's record, score, array and timestamp rules. See [abclass.md § Sub-entity: ABClassMetadata](../data-shapes/abclass.md#sub-entity-abclassmetadata).
- `validateUpsertParameters_()` and `validateReadParameters_()` (`src/backend/z_Api/assignmentDefinition/`) — request validators for definition upsert and read; see [Assignment-definition upsert validation split](#assignment-definition-upsert-validation-split-upsertassignmentdefinition).
- `toTransportPartialRow_` (`src/backend/z_Api/assignmentDefinitionTransport.js`) — normalises a model or plain object into a transport partial row.
- `LLMSeedPhase.partitionRequests(requests, uidIndex)` (`src/backend/RequestHandlers/LLMSeedPhase.js`) — splits requests into `{ seeds, remainder }`, with the first eligible request per `TaskDefinition.getId()` in generation order as the seed and both arrays preserving order; throws naming the offending UID for a missing route entry or one without `taskDefinition`; duplicate UIDs are rejected by the caller `LLMRequestManager.processStudentResponses()` before partitioning, not by this helper; seeds form one parallel round bypassing the batch-size throttle; called once from `processStudentResponses()`, with no persistence or transport surface and no payload logging.
- `LLMSeedPhase.createBatchConsumer(manager, state)` (`src/backend/RequestHandlers/LLMSeedPhase.js`) — the single `onBatchComplete` consumer shared by the seed and remainder phases; latches `manager.runStopped` on a stop, sorts accepted outcomes before failures, consumes each UID exactly once (throwing on an unknown or duplicate UID), updates progress and delegates writeback to `manager._processSingleResponse()`, returning `!manager.runStopped`; final placement is the sibling module, not `LLMRequestManager.js`.

## ABClass metadata helpers

> `upsertABClass` and `updateABClass` accept an optional `metadata` field and report
> request-provenance metadata failures as `INVALID_REQUEST`.
>
> Cross-references:
> [abclass.md § Validation](../data-shapes/abclass.md#validation) and
> [synthetic-test-data.md § ABClass metadata generator capability](../testing/synthetic-test-data.md#abclass-metadata-generator-capability).

### Metadata domain model — `Models/ABClassMetadata.js`

- `ABClassMetadata` (`src/backend/Models/ABClassMetadata.js`) owns the metadata boundary, base validation and defensive snapshots. `ABClassMetadataStandings` (`src/backend/Models/ABClassMetadataStandings.js`) owns nested standings validation and the baseline-average and standings copy helpers. Transport helpers delegate domain rules to these owners. See [abclass.md § Sub-entity: ABClassMetadata](../data-shapes/abclass.md#sub-entity-abclassmetadata).
- Reads normalise the legacy two-field shape in memory and emit the current five-field snapshot: absent `baselineAverages`, `allTaskStandings` and `baselineStandings` are emitted as `null`. `ABClassMetadata.toJSON()` returns an independent snapshot; `ABClass.toJSON()` and `toPartialJSON()` revalidate and copy the metadata field. Stored-byte writes belong to the persistence path (`src/backend/y_controllers/ABClassController/ABClassPersistence.js`).
- The domain constructor maps an omitted value to `null`, validates every explicitly supplied value and copies it; explicit `undefined` raises a validation error. `ABClass` (`src/backend/Models/ABClass.js`) applies this boundary in its constructor, `fromJSON()` and `setMetadata()`; its serialisers raise `ABClassMetadataValidationError` for invalid mutable metadata.
- `ABClass.fromJSON()` and `ABClassResponseMapper._normaliseClassPartial()` convert revived `Date` values through `DateUtils.deepConvertDates()` before metadata construction. See [rehydration.md § Stored-read Date revival](rehydration.md#stored-read-date-revival).

### ABClass partial-aware assignment projection — `Models/ABClass.js`

- `ABClass.toJSON()` delegates class-embedded assignment serialisation to `ABClass._serialiseAssignmentsForClass()` (`src/backend/Models/ABClass.js`). Partial definitions with a tasks array use `toPartialJSON()`; full definitions use `toJSON()`. The item fallback matches `ArrayUtils.serialiseArray()` (`src/backend/Utils/00_ArrayUtils.js`).
- `AssignmentSerialisation.toJSON()` (`src/backend/AssignmentProcessor/Assignment/00_AssignmentSerialisation.js`) selects the partial or full definition serialiser by shape. `AssignmentDefinition.toJSON()` (`src/backend/Models/AssignmentDefinition.js`) rejects partial definitions, and full-definition serialisation errors propagate to the caller.
- The assignment restoration path owns hydration through `Assignment.fromJSON()` (`src/backend/AssignmentProcessor/Assignment/index.js`) and `ABClassAssignmentOps.readRehydrateAssignment()` (`src/backend/y_controllers/ABClassController/ABClassAssignmentOps.js`). `ABClassPersistence` owns prepared class-persistence payloads and partial writes, and `ABClassResponseMapper._toReadView()` owns the transport read projection and redaction.

### Metadata error type — `Utils/ErrorTypes/ABClassMetadataValidationError.js`

- `ABClassMetadataValidationError` (`src/backend/Utils/ErrorTypes/ABClassMetadataValidationError.js`) extends `Error`, carries `fieldPath` and sets `inputSource: 'model'` in its constructor; its message includes the field path.
- The controller request gate assigns request provenance to metadata validation failures from that invocation. Model restoration, stored-partial validation, serialisation and projection use model provenance; transport errors are created at the transport boundary.

### Canonical-UTC predicate — `Utils/Validate.js`

- `Validate.isCanonicalUtcDateTime(value)` (`src/backend/Utils/Validate.js`) accepts real-calendar strings in the exact `YYYY-MM-DDTHH:mm:ss.sssZ` form and supplies the timestamp predicate used by metadata validation.

### Controller request gate

- `ABClassValidation._validateRequestMetadata(parameters)` (`src/backend/y_controllers/ABClassController/ABClassValidation.js`) owns the request metadata gate for both mutation methods. Actual omission returns immediately; an own `metadata` property is validated through `ABClassMetadata.validateMetadata(parameters.metadata, 'metadata')`.
- The gate tags only a caught `ABClassMetadataValidationError` from that invocation with `inputSource: 'request'` and rethrows the same object and `fieldPath`. Other exceptions propagate with their original identity.
- `ABClassMutationOps.upsertABClass()` and `.updateABClass()` invoke the gate after required-parameter checks and before collection access, reads or writes; upsert also invokes it before roster refresh. `src/backend/z_Api/abclass/abclassMutations.js` passes the original `parameters` object to the facade; [Transport error adaptation](#transport-error-adaptation) owns request-error conversion.

### Transport error adaptation

- `upsertABClass_()` and `updateABClass_()` (`src/backend/z_Api/abclass/abclassMutations.js`) call `adaptMetadataRequestError_(methodName, operation)` around their controller delegations, and the adapter invokes the supplied `operation`. The adapter converts only a request-tagged `ABClassMetadataValidationError` into an `ApiValidationError` with the same message and `{ method: methodName }`; `src/backend/z_Api/z_apiHandler.js` maps that error to `INVALID_REQUEST`.
- The adapter rethrows every other value with its original identity and type. Stored/user-data integrity failures map to `INTERNAL_ERROR` in `z_apiHandler.js`.

### Response mapper reuse

- `ABClassResponseMapper._normaliseClassPartial()` (`src/backend/y_controllers/ABClassController/ABClassResponseMapper.js`) owns stored-partial metadata normalisation. An absent metadata property constructs `new ABClassMetadata()` and emits `null`; a present value is date-converted, validated and defensively copied. Invalid stored metadata raises `ABClassMetadataValidationError`. `_buildClassSummary()` reuses this gate, and `ABClassController.getAllClassPartials()` maps each stored row through it.
- `_toReadView()` emits validated, detached metadata and applies the assignment read projection and redaction. A missing embedded `assignmentDefinition`, or a missing, non-string or empty `definitionKey`, raises `TypeError`; each emitted assignment requires a string `assignmentDefinitionKey`.

### Mutation orchestration — `ABClassMutationOps.js`

- The `ABClassController` facade (`src/backend/y_controllers/ABClassController/index.js`) delegates upsert, update and delete to `ABClassMutationOps` (`src/backend/y_controllers/ABClassController/ABClassMutationOps.js`), which coordinates validation, persistence, roster operations and response mapping.
- `ABClassValidation._validateClassForSave(abClass)` owns the save argument checks for facade `saveClass` and mutation-owner upsert. Facade `saveClass` delegates persistence through `_persistClassAndPartial()` and returns `true`. Mutation-owner `upsertABClass()` calls `persistClassAndPartial()` directly and returns the `_buildClassSummary(abClass)` result from `ABClassResponseMapper`.
- Upsert applies metadata through `abClass.setMetadata(parameters.metadata)` when the request owns that property; actual omission selects the restored value or the new-class `null` default. Update selects fields through `ABClassValidation._buildUpdatePatch(parameters)` and applies them through `_applyPatchToClass()`, with metadata applied through `abClass.setMetadata(...)` as a complete replacement.
- Update applies the selective full-store `$set` before writing the prepared partial through `_writePreparedClassPartial()`; upsert delegates both writes to `persistClassAndPartial()`.

### Class persistence — `ABClassPersistence`

- `ABClassPersistence.persistClassAndPartial(abClass)` (`src/backend/y_controllers/ABClassController/ABClassPersistence.js`) writes the full document followed by the prepared partial. Ordinary class saves prepare both payloads through `_prepareClassAndPartial()` before the first write; supplied assessment-run payloads are consumed directly. `_prepareClassPartial()` builds the complete partial projection; `_metadataCopy()` and `_validatePreparedMetadata()` own metadata copying and projection consistency checks.
- The write sequence is non-transactional: a failure after the full-document write can leave the partial at its prior state. The persistence owner logs the failed phase and rethrows the error. `_writePreparedClassPartial(classId, partialData)` writes the supplied prepared partial directly.
- Field-scoped roster persistence belongs to `_prepareRosterPartial()` and `_writePreparedRosterPartial(prepared, classId)`, orchestrated by `ABClassRoster._persistRoster()` (`src/backend/y_controllers/ABClassController/ABClassRoster.js`). The orchestrator suppresses the write when the refreshed roster matches both stores; otherwise the full-store roster `$set` precedes the partial write.
- A stored registry-row patch contains `className`, `classOwner` and `teachers`, filtered by the row's stored `_id`. A zero `matchedCount` raises an error; a missing row inserts a complete validated partial. See [abclass.md § Field-scoped roster persistence](../data-shapes/abclass.md#field-scoped-roster-persistence).

## Design Rules

1. Keep API functions as thin as possible.
2. Delegate business logic to the appropriate controller class by default.
3. Only keep logic in API functions when delegation would create unnecessary verbosity with no architectural benefit.
4. Validate transport inputs and fail fast; do not hide backend wiring errors. See "Validation ownership rules" below for which layer owns which checks.
5. Keep allowlisted method names stable once used by frontend callers.

## Non-callable transport helpers (trailing-underscore private pattern)

`apiHandler` is the sole frontend-callable GAS entry point for all active `z_Api` methods.
Closures registered in `ALLOWLISTED_METHOD_HANDLERS` are not individually reachable via
`google.script.run` and need no special wrapper to prevent that.

For **trivial handlers** (a single controller delegation with no private helpers), inline the call
as an anonymous closure directly in `ALLOWLISTED_METHOD_HANDLERS`:

```js
getABClassPartials: () => new ABClassController().getAllClassPartials(),
```

For **non-trivial handlers** (requiring validation helpers, multi-step logic, or data transformation),
define trailing-underscore helper functions in the relevant `z_Api` file and call them from a thin
closure in `ALLOWLISTED_METHOD_HANDLERS`:

```js
// In googleClassrooms.js — GAS will NOT expose getGoogleClassrooms_ to google.script.run
function getGoogleClassrooms_(parameters) { … }
```

```js
// In z_apiHandler.js ALLOWLISTED_METHOD_HANDLERS
getGoogleClassrooms: (parameters) => getGoogleClassrooms_(parameters),
```

The official Apps Script specification excludes functions whose names end with an underscore from
the callable surface exposed to `google.script.run`. This makes the trailing underscore the preferred,
sufficient pattern for non-callable transport helpers — no IIFE or namespace-object wrapper is
required.

Internal helper functions within a `z_Api` file that are not themselves transport-entry functions
(e.g. `validateParametersObject_`, `throwValidationError_`, `adaptMetadataRequestError_`) also use
the trailing underscore for consistency and to prevent accidental GAS-global exposure.

The guarded `module.exports` block at the end of each file exports the trailing-underscore handler
functions so that Node unit tests can access them:

```js
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getGoogleClassrooms_ };
}
```

Every trailing-underscore transport helper follows this export pattern; for example `getGoogleClassrooms_` above.

## Validation ownership rules

Transport-boundary validation (shape of the incoming request, type of envelope fields, path-safety
of untrusted string identifiers, foreign-API response shape) belongs in the API layer — specifically
in the trailing-underscore helper functions of the relevant `z_Api` file.

Domain invariants (business rules about what constitutes a valid entity, required field completeness,
value range constraints) belong in the called controller, class, or manager.

Rules:

1. **Transport validation lives in API-layer trailing-underscore helpers.** Checks that guard the transport
   surface — such as `params` being a plain object, path-character safety on string identifiers, or
   shape validation of an external API response — are the responsibility of the `z_Api` helper.
2. **Domain invariants live in the controller.** Non-empty string checks, integer range checks,
   required-field completeness, and other business rules are owned by the controller that receives
   the call. Do not reimplement them in the transport layer.
3. **Do not duplicate the same rule in both layers** unless it is an explicit security
   defence-in-depth guard, which must be marked as such in a code comment so it is retained.
4. **All new functionality must follow this rule** from the point of introduction.
5. **Old functionality should be opportunistically refactored** towards this rule when the code is
   already being touched. Keep the scope of opportunistic refactoring local and low-risk; do not
   expand a focused change into a broad validation audit.

### Assignment-definition upsert validation split (`upsertAssignmentDefinition`)

`upsertAssignmentDefinition` uses a transport validator in `src/backend/z_Api/assignmentDefinition/assignmentDefinitionUpsertValidation.js` that owns only transport-boundary checks, while `AssignmentDefinitionController.upsertDefinition()` owns the domain contract.

Transport helper ownership:

- require `params` to be a plain object
- require transport-presence of `primaryTitle`, `primaryTopicKey`, `referenceDocumentId`, and `templateDocumentId`
- accept `definitionKey` as absent/`null` for create and as an already-trimmed safe string for update
- validate the structural shape of `taskWeightings` when supplied (`Array` entries with transport-safe `taskId` and required `taskWeighting` fields)
- reject malformed container types, unsafe identifier strings, and control-character payloads before controller delegation

Controller ownership:

- reject blank `primaryTitle`, unknown `primaryTopicKey`, invalid `yearGroupKey`, identical source documents, unknown update targets, duplicate business-identity tuples, and invalid task-weighting references
- require `documentType` on create, reuse the stored `documentType` on update when omitted, generate a stable opaque `definitionKey` on create, and preserve the stored key on update
- resolve `primaryTopic` from authoritative assignment-topic reference data rather than treating copied topic strings as the source of truth
- parse or refresh tasks, apply assignment/task weighting values, and manage rollback when registry persistence fails after the full-store write

The transport layer does not derive or rotate `definitionKey` from metadata.

## Testing Guidance

- Test ownership for this layer is defined in [Backend Testing § API Layer Tests](backend-testing.md#api-layer-tests): API-layer functions are thin boundary wrappers, and heavy business-logic tests stay at controller/service level.
- Do not call live GAS services in unit tests.

## API handler transport (`apiHandler`)

`src/backend/z_Api/z_apiHandler.js` is the canonical transport entrypoint used by frontend `callApi` requests.

### Request contract

`apiHandler` accepts a request object with:

- `method` (string, required): allowlisted method name intended for `ALLOWLISTED_METHOD_HANDLERS`
- `params` (optional): method-specific payload

If the payload is invalid, `apiHandler` returns an `INVALID_REQUEST` envelope and does not throw.

### Response envelope

All responses use the stable [transport envelope](../data-shapes/transport-envelope.md).

**`data` coercion contract:** `_success()` in `z_apiHandler.js` wraps handler return data with `data: data ?? null`, so `undefined` values (including implicit returns from void handlers) become `null`. The frontend transport layer (`apiService.ts`) therefore always receives `data: null` for void backend methods, never a missing `data` key.

**String serialisation contract:** the global `apiHandler()` returns `JSON.stringify(ApiDispatcher.getInstance().handle(request))`, a JSON string, not an object. `ApiDispatcher.handle()` still returns the envelope object; only the global entry point serialises it.

This is required because `google.script.run` does not reliably preserve `null` properties on returned objects. It can omit them, so a `null` field such as `metadata: null` reaches the browser as `undefined` and fails the frontend Zod schema (for example `ClassPartialSchema.metadata`). `google.script.run` leaves a returned string untouched, and `JSON.parse` keeps `null`. Keep this contract:

- Do not return the envelope object from `apiHandler()`.
- Do not stringify inside individual handlers or `ApiDispatcher`; the entry point is the single serialisation point.
- Frontend `dispatchAttempt` in `apiService.ts` is the single place that parses the string (`deserialiseRawResponse`).
- `undefined` properties are still dropped by `JSON.stringify`, so handlers must emit explicit `null` for absent nullable fields, as `_success()` does for `data`.
- Tests that call `apiHandler()` directly must `JSON.parse()` the return value; tests of `ApiDispatcher.handle()` receive the object.

### Dispatch and allowlist pattern

`ALLOWLISTED_METHOD_HANDLERS` in `z_apiHandler.js` is the single authoritative registry for all
frontend-callable methods. A method is reachable from the frontend if and only if it has an entry
in this object.

To add a new frontend-callable API method:

1. Add one entry to `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`, either by
   inlining a trivial controller delegation as an anonymous closure or by delegating to a
   trailing-underscore private helper in the relevant `z_Api` file.

Keep business logic in controllers or services; keep the handler closure thin.

### Runtime wiring and the Node test bootstrap

`z_apiHandler.js` is GAS runtime code. It reads its dependencies as concatenated-script globals: the
`apiConstants` values (`LOCK_TIMEOUT_MS`, `LOCK_WAIT_WARN_THRESHOLD_MS`, `ACTIVE_LIMIT`,
`STALE_REQUEST_AGE_MS`), the request-store helpers (for example `loadStore_`, `saveStore_`,
`createStartedRecord_`), the trailing-underscore transport handlers (for example `getBackendConfig_`,
`startAssessmentRun_`, `upsertABClass_`, `getABClass_`), and the error types (`ApiRateLimitError`,
`ApiValidationError`, `ApiDisabledError`, `DefinitionStaleError`). The production file performs no
Node module wiring: it contains no `require(...)` and no `globalThis.* = ...` assignments. Its only
Node-specific code is the guarded `module.exports` block at the end of the file.

Node unit tests mirror that GAS layout through `tests/setupGlobals.js`, which installs the same
constants, request-store helpers, transport handlers, and error types before the dispatcher module
loads. Keep dependency wiring in the test bootstrap; production backend files read
concatenated-script globals. The `ALLOWLISTED_METHOD_HANDLERS` registry, the auth gate and the
admission/completion tracking live in `z_apiHandler.js`.

### Admission control and tracking

`apiHandler` applies per-user admission control before invoking allowlisted handlers:

- acquires `LockService.getUserLock()` with bounded timeout
- prunes stale `started` records
- enforces `ACTIVE_LIMIT`
- records started/success/error lifecycle entries in `UserProperties`

Tracking data is compacted to maintain bounded storage (`MAX_TRACKED_REQUESTS`) and is metadata-only.

### Error mapping

Error types are mapped to transport error codes by `_mapErrorToFailureEnvelope`; the canonical type→code table, including the `INTERNAL_ERROR` fallback for unmapped or malformed errors, is in [transport-envelope.md § Error code mapping](../data-shapes/transport-envelope.md#error-code-mapping).

`IN_USE` is raised when `ReferenceDataController` cannot delete a cohort, year group, or assignment topic because persisted records still reference it.

### Failure diagnostics and transport privacy

When an allowlisted handler throws, `apiHandler` preserves developer diagnostics in Google Apps Script execution logs while keeping the frontend transport envelope stable:

- emits one boundary `ABLogger.error(...)` entry with `requestId`, allowlisted `method`, and the original thrown value
- writes that boundary log before completion tracking updates the request store
- keeps downstream `ABLogger` activity from the failing handler visible; the transport boundary does not suppress those logs
- still returns the same frontend-safe envelope shape, including generic `INTERNAL_ERROR` responses for unmapped failures

This separation is intentional: execution logs remain the place for developer investigation, while the frontend transport contract avoids exposing stack traces or raw exception payloads to callers.

Request-store persistence stays compact. Failed entries record a stringified failure summary for lifecycle tracking, not the full thrown payload.

### Frontend usage pattern

Frontend code should call `callApi` from `src/frontend/src/services/apiService.ts`, not `google.script.run` directly.
Feature services should expose typed helpers per method and return parsed `data` from `callApi`.
Use the allowlisted method names exactly as implemented in `ALLOWLISTED_METHOD_HANDLERS`, for example `callApi('getGoogleClassrooms')`.

### Critical: prohibited types in `google.script.run` parameters and return values

`google.script.run` prohibits `Date`, `Function`, and DOM elements in both **parameters and
return values** — including inside nested objects and arrays.

The **return** direction is already safe at the entry point: `apiHandler()` returns a JSON string,
and `JSON.stringify` calls `Date.prototype.toJSON()`, so a valid `Date` in a handler payload is an
ISO string before GAS sees it. A `Date` in the response graph therefore cannot cause GAS to fall
back to `Object.toString()` serialisation. The **request** direction still passes objects to GAS,
so a live `Date` in a request remains a prohibited type. Code that returns or copies a raw object
outside `apiHandler`, or copies a revived `Date` key by key, can still produce `{}` or non-JSON
output; JsonDbApp Date revival is a common source (see
[rehydration.md § Stored-read Date revival](rehydration.md#stored-read-date-revival)).

Reference: https://developers.google.com/apps-script/guides/html/reference/run
(myFunction section: prohibited types in parameters; return value note confirms same restrictions.)

**Backend rules:**

1. Convert live `Date` objects to ISO 8601 strings in the handler so the emitted shape is explicit
   and independent of string serialisation. Two utilities are available in
   `DateUtils` (at `src/backend/Utils/DateUtils.js`):
   - `DateUtils.normaliseDateFields(response, ['field1', 'field2'])` — for shallow or known
     date fields. Mutates the object in-place. Use this when the date fields are at a known
     depth and you can enumerate them.
   - `DateUtils.deepConvertDates(value)` — recursively converts all `Date` objects in a
     structure to ISO strings, returning a new structure. Use this when the response contains
     deeply nested date objects (e.g. assignments with nested submissions and artefacts) where
     enumerating every field is impractical. Apply this in the specific handler rather than
     in `apiHandler` to avoid the performance cost on endpoints that do not need it.
2. Never return `Function` instances or DOM element references.
3. Ensure all array/object fields are plain JS arrays/objects, not Java-backed types that GAS
   cannot serialise (e.g. `[Ljava.lang.Object;@...` references from Drive API wrappers).
4. Test return values by inspecting `typeof` and `.constructor.name` at the transport boundary
   when diagnosing unexpected `null` responses.
5. `apiHandler()` returns a JSON string, which preserves `null` properties that
   `google.script.run` would otherwise omit from a returned object. See
   [String serialisation contract](#response-envelope).

### Registered transport endpoints

- `getBackendConfig` and `setBackendConfig` — canonical backend configuration transport methods.
  Source: inline closures in `src/backend/z_Api/z_apiHandler.js` delegating to `getBackendConfig_()` and `setBackendConfig_()` in `src/backend/z_Api/apiConfig.js`.
  Frontend wrapper: `src/frontend/src/services/backendConfiguration/backendConfigurationService.ts`, with request and response validation in `src/frontend/src/services/backendConfiguration/backendConfiguration.zod.ts`.
  Ownership note: first-time default seeding belongs to `ConfigurationManager.ensureDefaultConfiguration()`. `getBackendConfig()` remains a thin transport read that delegates bootstrap to the manager before shaping the public payload.

- `getBackendConfig` read data returns the public configuration payload of non-auth stable fields; the field list is owned by [BackendConfig § Transport](../data-shapes/backend-config.md#transport). Auth fields (`authGroupEmail`, `authMode`) are emitted only through the dedicated auth endpoints (`getApplicationAccess` / `getAuthenticationSettings`).
  Masking contract: the raw stored secret never crosses the transport boundary; the masked shapes are defined in [BackendConfig § Transport](../data-shapes/backend-config.md#transport).
  Bootstrap contract: when the persisted configuration store is completely empty, `ConfigurationManager` seeds the defaultable backend settings on first read before the payload is returned. `apiKey`, `backendUrl`, and `jsonDbRootFolderId` remain unseeded when absent.
  Response normalisation: `jsonDbRootFolderId` is returned as `''` when the stored value is blank or unset. `hasApiKey` reflects whether a raw key was present before masking.

- `setBackendConfig` accepts a partial write payload of ordinary (non-auth) fields only; only supplied fields are written.
  Writable patch fields: `backendAssessorBatchSize`, `apiKey`, `backendUrl`, `revokeAuthTriggerSet`, `daysUntilAuthRevoke`, `slidesFetchBatchSize`, `jsonDbMasterIndexKey`, `jsonDbLockTimeoutMs`, `jsonDbLogLevel`, `jsonDbBackupOnInitialise`, and `jsonDbRootFolderId`.
  Auth-field rejection: `setBackendConfig` rejects `authMode`, `authGroupEmail`, `authUsers`, and `authRevision` as a single `INVALID_REQUEST` request-shape violation for every caller, including admins — see the [BackendConfig contract](../data-shapes/backend-config.md#setbackendconfig-write).
  Ordinary-field write path: every supplied ordinary field whose value is not `undefined` is validated/normalised through `ConfigurationManager.preparePropertyValue()` and staged, then the whole patch is committed through a single `writeConfigurationLocked` call (fresh re-read, merge, one write). The existing aggregate redaction behaviour for ordinary-field failures is preserved — secrets are never echoed in the `error` string.
  Validation contract: `params` must be an object; malformed payloads are reported by the transport as `INVALID_REQUEST`.
  Save-result contract: `{ success: true } | { success: false, error: string }`.

- Dedicated transport tests for backend configuration live in `tests/api/backendConfigApi.test.js`.
  Keep broader dispatcher coverage in `tests/api/apiHandler/` (directory with multiple dispatcher test files).

- `hasScriptAuthorisation` — returns current script authorisation status.
  Source: inline closure in `src/backend/z_Api/z_apiHandler.js` delegating to `new ScriptAppManager().isAuthorised()`.
  Do not call `google.script.run.hasScriptAuthorisation` from frontend feature or service modules.

- `getABClassPartials` — returns all class partial documents from the `abclass_partials` registry.
  Source: inline closure in `src/backend/z_Api/z_apiHandler.js` delegating to `new ABClassController().getAllClassPartials()`.
  Frontend wrapper: `src/frontend/src/services/googleClassrooms/classPartialsService.ts` (`getABClassPartials()`).
  Handler behaviour: instantiates `ABClassController` inside the inline closure at call time.
  The controller normalises stored records before returning them, so transport consumers receive only the documented class-partial fields and not storage-only fields such as `_id`. Normalised rows include always-present nullable `metadata`, validated and detached from storage (see §Response mapper reuse).
  The frontend service models `classOwner` and `teachers` as explicit `TeacherSummary` objects (`userId`, `email`, `teacherName`).
  See `docs/developer/data-shapes/abclass.md` (§ABClassPartials) for the class partial shape and persistence strategy.

- `getABClass` — reads a stored class document and returns a transport-ready plain object with partial assignments (no Classroom API calls, no storage mutation).
  Source: `src/backend/z_Api/abclass/abclassRead.js`, via the `getABClass_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ABClassController.readClass()` in `src/backend/y_controllers/ABClassController/index.js`.
  Required request field: `classId`.
  Validation: the helper validates `parameters` is a plain object via the shared `validateParametersObject_` primitive. `classId` must be a non-empty, already-trimmed string without path characters (`/`, `\`, `..`) or ASCII control characters (code points 0–31 and 127). Invalid payloads are reported as `INVALID_REQUEST` by the transport.
  Handler behaviour: calls `new ABClassController().readClass(classId)`. Returns the controller's shaped response (produced by the private `_toReadView` method) on success. Catches `ClassNotFoundError` explicitly and returns `null`. Re-throws all other errors.
  Response shape is produced by `ABClassController._toReadView()` — see `docs/developer/data-shapes/abclass.md` (§ABClass full-read) for the full shape. It includes always-present nullable `metadata` (validated, detached from model state); an absent class still returns top-level `null`.
  Legacy assignment reads: each embedded assignment whose stored marker is not `1` gets submissions prepared with the `partial` form while the embedded task list is still available, and `assessmentContractVersion: 'legacy'` on the read output only. Valid stored results are retained; malformed assessment data becomes per-task `CORRUPT_RECORD` E; a present non-array `submissions` root fails the read with a contextual error naming the assignment (persistence keeps preserving it). Current results keep `assessmentContractVersion: 1`.
  Definition-key integrity: `_toReadView()` throws a `TypeError` when an embedded assignment has no `assignmentDefinition`, or its `definitionKey` is missing, non-string or empty, rather than emitting `null` or omitting `assignmentDefinitionKey`. The read view therefore keeps the required-string `assignmentDefinitionKey` contract, and the dispatcher reports the failure as `INTERNAL_ERROR` without exposing the raw exception.
  Frontend wrapper: `src/frontend/src/services/googleClassrooms/classDetail/classDetailService.ts` (`getABClass()`), with response validation in `src/frontend/src/services/googleClassrooms/classDetail/classDetailService.zod.ts`.
  Query factory: `getABClassQueryOptions(classId)` in `src/frontend/src/query/sharedQueries.ts` (not included in startup warmup — per-class query).

- `getAssignmentDefinitionPartials` — returns assignment-definition registry rows for the Assignments page without loading task artefacts.
  Source: `src/backend/z_Api/assignmentDefinitionTransport.js`, via the `getAssignmentDefinitionPartials_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `AssignmentDefinitionController.getAllPartialDefinitions()` in `src/backend/y_controllers/AssignmentDefinition/index.js`.
  Response data: `Array<{ primaryTitle, primaryTopic, primaryTopicKey, yearGroupKey, yearGroupLabel, alternateTitles, alternateTopics, documentType, referenceDocumentId, templateDocumentId, assignmentWeighting, definitionKey, tasks: Array<{ taskId, taskWeighting, taskTitle }>, createdAt: string | null, updatedAt: string | null }>` inside the standard success envelope.
  Registry contract: rows come from the lightweight `assignment_definitions` collection and carry a `tasks` array of lightweight summaries (empty when the definition has no tasks); `primaryTopicKey` is authoritative, `primaryTopic` is the resolved label, and `referenceLastModified` / `templateLastModified` are not part of the partial transport shape.
  Validation: the helper calls `validatePartialRow_()` (see `src/backend/z_Api/assignmentDefinition/assignmentDefinitionPartialRowValidation.js`) for every row and rejects malformed rows with `ApiValidationError` when a required partial field is missing, `definitionKey` or `primaryTopicKey` are blank or untrimmed, `yearGroupKey` / `yearGroupLabel` are blank or untrimmed, `createdAt` / `updatedAt` are neither `null` nor strict ISO datetime strings with timezone information, or `tasks` is not an array.
  Frontend wrapper: `src/frontend/src/services/assignmentDefinition/assignmentDefinitionPartialsService.ts` (`getAssignmentDefinitionPartials()`), with payload validation in `src/frontend/src/services/assignmentDefinition/assignmentDefinitionPartials.zod.ts`.

- `getGoogleClassroomAssignments` — fetches Google Classroom coursework/assignments for a given class and normalises to transport format.
  Source: `src/backend/z_Api/googleClassroomAssignments.js`, via the `getGoogleClassroomAssignments_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ClassroomApiClient.fetchCourseWork()` in `src/backend/GoogleClassroom/ClassroomApiClient.js`.
  Required request field: `classId`.
  Validation: `classId` must be a non-empty, already-trimmed string without path characters (`/`, `\`, `..`) or ASCII control characters (code points 0–31 and 127). Invalid payloads are reported as `INVALID_REQUEST` by the transport. Malformed Classroom API response rows are reported as `ApiValidationError`.
  Handler behaviour: calls `ClassroomApiClient.fetchCourseWork(classId)`, maps each course-work item to `{ assignmentId, title, creationTime, topicId, topicName }`. Topic names are resolved via a separate `ClassroomApiClient.fetchTopicName(classId, topicId)` call; when no topic is assigned, both `topicId` and `topicName` are `null`. `creationTime` is normalised to a string at the transport boundary.
  Frontend wrapper: `src/frontend/src/services/googleClassrooms/googleClassroomAssignmentsService.ts` (`getGoogleClassroomAssignments()`), with response validation in `src/frontend/src/services/googleClassrooms/googleClassroomAssignmentsService.spec.ts`.

- `deleteAssignmentDefinition` — deletes one assignment definition from both the registry and its dedicated full-definition collection.
  Source: `src/backend/z_Api/assignmentDefinitionTransport.js`, via the `deleteAssignmentDefinition_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `AssignmentDefinitionController.deleteDefinitionByKey()` in `src/backend/y_controllers/AssignmentDefinition/index.js`.
  Required request field: `definitionKey`.
  Validation: `definitionKey` must be a non-empty, already-trimmed string and must not contain `/`, `\`, `..`, or ASCII control characters. Invalid payloads are reported as `INVALID_REQUEST` by the transport.
  Delete behaviour: removes the partial row from `assignment_definitions` and drops the corresponding `assdef_full_<definitionKey>` collection when present. Missing full collections are treated as already deleted, so repeated safe-key deletes remain idempotent.
  Response data: no data payload (`void`) on success.
  Frontend wrapper: `src/frontend/src/services/assignmentDefinition/assignmentDefinitionPartialsService.ts` (`deleteAssignmentDefinition()`).

- `upsertAssignmentDefinition` — creates or updates a full assignment definition and synchronised registry partial.
  Source: `src/backend/z_Api/assignmentDefinitionTransport.js`, via the `upsertAssignmentDefinition_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `AssignmentDefinitionController.upsertDefinition()` in `src/backend/y_controllers/AssignmentDefinition/index.js`.
  Transport-required request fields: `primaryTitle`, `primaryTopicKey`, `referenceDocumentId`, `templateDocumentId`, and `yearGroupKey`.
  Optional request fields: `definitionKey`, `alternateTitles`, `alternateTopics`, `documentType`, `assignmentWeighting`, `taskWeightings`, `forceReparse`, and `updatedAt`.
  Validation split: the transport helper enforces request shape, recovery control-field shapes (`forceReparse` boolean; `updatedAt` a strict ISO datetime string with timezone when supplied non-null, while omission and explicit `null` mean no stale-baseline check), safe-identifier rules for `definitionKey`, `taskWeightings[].taskId`, `referenceDocumentId`, `templateDocumentId`, and URL-extracted document IDs, and structural `taskWeightings` shape; the controller owns topic membership, duplicate-tuple rejection, numeric weighting rules, document-type rules, task-ID matching, and persistence semantics.
  Request-side concurrency token: `updatedAt` carries the reviewed definition's response `updatedAt` from the latest load/reparse, and the frontend sends it only when that value is non-null. A non-null mismatch with the stored `updatedAt` returns `DEFINITION_STALE` before any writes; omission or explicit `null` means no stale-baseline check. This request token is distinct from the persisted/response `AssignmentDefinition.updatedAt` field, which records the stored definition's timestamp.
  Frontend validation split: the frontend Zod `UpsertAssignmentDefinitionRequestSchema` enforces a `superRefine` mutual-exclusion rule between the URL-shape (`referenceDocumentUrl` + `templateDocumentUrl`) and the ID-shape (`referenceDocumentId` + `templateDocumentId` + `documentType`). Payloads with neither shape, only partial URL fields, or only partial ID fields are rejected before the payload reaches the backend. The wizard's existing URL-shape payload continues to pass without modification; the link-to-existing-definition flow uses the ID-shape payload.
  Create behaviour: when `definitionKey` is absent or `null`, the controller requires `yearGroupKey` and `documentType` (or derives it from URLs when URL-based transport is used), parses tasks from the source documents, resolves `primaryTopic` from `assignment_topics`, generates a stable opaque `definitionKey`, and writes both the full store (`assdef_full_<definitionKey>`) and the registry partial (`assignment_definitions`). This is the stage-one create persistence path.
  Update behaviour: when `definitionKey` is present, the controller preserves the stored key, reuses the stored `documentType` when omitted, reparses only when source document IDs changed or refresh is required, and reapplies stored or supplied task weightings before persistence. Re-parse transport behaviour applies when document URLs change: existing task weightings are preserved for matching task IDs, and new tasks default to `1`.
  Final-save persistence behaviour: metadata and weighting edits are persisted through the same `upsertAssignmentDefinition` transport, with duplicate detection enforced on tuple-changing saves using the normalised `(primaryTitle, primaryTopicKey, yearGroupKey)` business identity.
  Response data: the canonical full-definition response shape, including resolved `primaryTopic`, stable `definitionKey`, full `tasks` array, `yearGroupKey`, `yearGroupLabel`, `referenceDocumentId`, `templateDocumentId`, `documentType`, `assignmentWeighting`, `createdAt`, and `updatedAt`. This same response shape is returned for stage-one create, final save, and document-change re-parse so the frontend can keep one editable entity model.

- `getAssignmentDefinition` — reads one full assignment definition by key.
  Source: `src/backend/z_Api/assignmentDefinitionTransport.js`, via the `getAssignmentDefinition_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `AssignmentDefinitionController.getDefinitionByKey()` in `src/backend/y_controllers/AssignmentDefinition/index.js`.
  Required request field: `definitionKey` (non-empty, already-trimmed string with path-character safety enforced at transport boundary).
  Validation: transport enforces `params` object shape, `definitionKey` presence, and safe-key contract using `validateReadParameters_()`; controller performs lookup and returns the stored full definition.
  Response data: the canonical full-definition response shape, identical to `upsertAssignmentDefinition` response, including resolved `primaryTopic`, `primaryTopicKey`, `yearGroupKey`, `yearGroupLabel`, full `tasks` array, and all metadata; or `null` when the definition key is not found. This ensures `upsertAssignmentDefinition` and `getAssignmentDefinition` share the same canonical editable entity contract.

- `startAssessmentRun` — starts an assessment run for an existing assignment definition.
  Source: `src/backend/z_Api/assignmentAssessment.js`, via the `startAssessmentRun_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `AssignmentController.startAssessmentRun()` in `src/backend/y_controllers/AssignmentController.js`.
  Required request fields: `definitionKey`, `assignmentId`, `courseId` (all non-empty strings).
  Validation: transport enforces `params` object shape and non-empty string checks for each field using `Validate.validateNonEmptyString`; controller owns per-document freshness checks via `DateUtils.isNewer`, definition lookup, and ABClass resolution.
  Controller behaviour: fetches the full definition by key, checks that neither the reference nor template document has been modified since the definition was created (throwing `DefinitionStaleError` if stale), resolves the ABClass via `loadClass(courseId)` (which throws if the class does not exist), and delegates to `startProcessing()` to create the time-based trigger with context stored in Script Properties (keyed by triggerUid) via `TriggerController.storeTriggerContext()` — see [Contract: TriggerContext](../data-shapes/trigger-context.md).
  Response data: `{ requestId: string }` on success, equal to the envelope `requestId`. The
  dispatcher passes the generated `requestId` to the handler as a second positional argument, which
  the helper forwards to the controller; the controller still returns `null` and forwards the ID into
  trigger context params.
  Error codes: `DEFINITION_STALE` (non-retriable, with `details` block), `INVALID_REQUEST` (transport validation failure), `INTERNAL_ERROR` (definition not found, ABClass not found, or other domain errors).

- `getProgress` — returns the current keyed progress records for frontend-driven assessment runs.
  Source: `src/backend/z_Api/progressTracker.js`, via the `getProgress_()` helper called from
  `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`.
  Parameters: none.
  Handler behaviour: reads every `ProgressTracker`-prefixed User Property entry through
  `ProgressTrackerStore.readAll()` and parses each value with the shared
  `ProgressTrackerStore.parse()` helper before its own field check. Records without a non-empty
  `requestId` — for example pre-upgrade unkeyed data — are logged at warning level and skipped, so
  they never reach the frontend. Malformed values are logged and skipped the same way; a
  property-store read failure propagates to the `apiHandler` error boundary.
  Response data: `{ tasks: ProgressRecord[] }` inside the standard success envelope, sorted by
  `timestamp` ascending with `requestId` ascending as tie-break, or `{ tasks: [] }` when no
  records survive those checks. See [Contract: ProgressTracker § Transport](../data-shapes/progress-tracker.md#transport).
  Frontend wrapper: `src/frontend/src/services/assignmentAssessment/assignmentAssessmentService.ts`
  (`getProgress()`), with response validation in
  `src/frontend/src/services/assignmentAssessment/assignmentAssessment.zod.ts`
  (`GetProgressResponseSchema`). See
  [Contract: ProgressTracker § Validation](../data-shapes/progress-tracker.md#validation).

- `getAssignment` — reads a single fully-hydrated assignment by course and assignment id.
  Source: `src/backend/z_Api/assignmentAssessment.js`, via the `getAssignment_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ABClassController.readRehydrateAssignment()` in `src/backend/y_controllers/ABClassController/index.js`.
  Required request fields: `courseId` and `assignmentId` (both non-empty, already-trimmed strings with no path/control characters).
  Validation: transport enforces `params` object shape, `courseId` and `assignmentId` presence, non-empty trimmed string, and path-character/control-character safety (using `validateSafeTrimmedIdentifier_`, which internally uses `hasControlCharacters_`, from `assignmentDefinition/assignmentDefinitionValidation.js`); the controller's `readRehydrateAssignment` method owns assignment-existence validation and throws `AssignmentNotFoundError` when no document exists.
  Handler behaviour: calls `new ABClassController().readRehydrateAssignment(courseId, assignmentId)` for a read-only load and hydration (no roster refresh, no `loadClass`, no ABClass mutation), including full-definition resolution, then serialises via `assignment.toReadJSON()`. It defensively strips `progressTracker` at the boundary and applies `DateUtils.deepConvertDates(response)` to recursively convert all `Date` objects to ISO 8601 strings (required because `google.script.run` prohibits `Date` objects in return values). On `AssignmentNotFoundError` thrown by `readRehydrateAssignment`, returns `null` (caught via `instanceof` check); all other errors from `readRehydrateAssignment` propagate.
  Logging: `info` before loading the full assignment document (`"getAssignment: loading full assignment"` with `{ courseId, assignmentId }`), `info` after successful hydration (`"getAssignment: rehydrated assignment"`), `warn` for not-found (`"getAssignment: assignment not found"` — `warn`, not `error`, because the API returns `null` gracefully); other failures propagate without a handler-level log and are logged once at the `apiHandler` boundary (`"API request failed."` with `requestId`, canonical method and the error).
  Response data: the complete `Assignment.toReadJSON()` shape — `courseId`, `assignmentId`, `assignmentName`, `dueDate` (ISO string or `null`), `updatedAt` (ISO string or `null`), `documentType`, `referenceDocumentId`, `templateDocumentId`, `tasks`, `submissions` (full artefacts, assessments, feedback), `assignmentDefinition`, and `assessmentContractVersion`. Current results keep `assessmentContractVersion: 1`; a stored legacy record (marker missing, `null` or unsupported) is prepared into read submissions that keep valid scores, feedback, identities and timestamps and isolate malformed assessment data as per-task `CORRUPT_RECORD` E, with `assessmentContractVersion: 'legacy'`. A present non-array `submissions` root fails the read with a contextual error naming the assignment. Persistence `toJSON()`/`toPartialJSON()` still serialise the stored submissions and marker from instance state. See [Contract: Assignment §`getAssignment` (read)](../data-shapes/assignment.md#getassignment-read). Or `null` when no persisted assignment document exists.
  Error codes: `INVALID_REQUEST` (transport validation failure: non-object params, missing fields, unsafe characters). `INTERNAL_ERROR` (corrupt assignment document, partial-definition rejection, or any other `readRehydrateAssignment` failure). A not-found read returns `null`: the handler catches `AssignmentNotFoundError` before it reaches the dispatcher's error envelope.

- `getGoogleClassrooms` — returns active Classroom picker rows for ABClass creation flows.
  Source: `src/backend/z_Api/googleClassrooms.js`, via the `getGoogleClassrooms_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`.
  Handler behaviour: calls `ClassroomApiClient.fetchAllActiveClassrooms()`, which pages through active Classroom courses, then maps each row to `{ classId, className }`.
  Response data: `Array<{ classId: string, className: string }>`.
  Contract boundary: the payload intentionally omits `teachers`, `students`, `classOwner`, and `enrollmentCode`.
  Validation: malformed Classroom rows raise `ApiValidationError`, so the transport envelope returns `INVALID_REQUEST`.
  Failure nuance: upstream Classroom fetch failures log inside `ClassroomApiClient.fetchAllActiveClassrooms()` and return `[]`, so an upstream Classroom failure does not become a transport error envelope.

- `upsertABClass` — creates a new ABClass or refreshes an existing one using Classroom data plus user-supplied metadata.
  Source: `src/backend/z_Api/abclass/abclassMutations.js`, via the `upsertABClass_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ABClassController.upsertABClass()` in `src/backend/y_controllers/ABClassController/index.js`.
  Required request fields: `classId`, `cohortKey`, `yearGroupKey`, `courseLength`.
  Optional request field: `metadata` — omission preserves an existing snapshot (or initialises a new class to `null`), explicit `null` clears it, and a complete object replaces it wholly (no nested patch). Supplied metadata is validated before any collection access, roster refresh or write.
  Validation: transport enforces `params` as an object and validates `classId` through the shared `validateSafeTrimmedIdentifier_` helper, rejecting non-string, empty, untrimmed, path-character (`..`, `/`, `\`) and control-character values before delegation — the same identifier boundary used by reads. The reuse is an explicit security defence-in-depth guard, marked in a code comment. Controller validation owns required-field completeness, its own `classId` checks, `courseLength` integer/range checks, and the metadata request gate (see §Controller request gate).
  Write-path behaviour: hydrates `className`, `classOwner`, `teachers`, and `students` from Google Classroom. When the class already exists, the controller refreshes the roster and preserves existing `assignments` and any omitted metadata. A corrupt stored snapshot fails before any write; a valid replacement or `null` does not repair it.
  Response data: the partial class summary returned by `ABClass.toPartialJSON()`, not the full class document. `students` and `assignments` are not returned. The summary includes always-present nullable, validated, detached `metadata`.
  Error mapping: invalid request metadata raises a typed `ABClassMetadataValidationError` with `inputSource: 'request'`, which the `abclassMutations.js` request-error adapter converts into an `ApiValidationError`; the dispatcher therefore returns `INVALID_REQUEST`/`isRetriable: false` with the path-bearing message and no extra error fields. Stored/user-data integrity failures keep the generic `INTERNAL_ERROR` envelope.

- `updateABClass` — applies a lightweight patch to editable ABClass fields.
  Source: `src/backend/z_Api/abclass/abclassMutations.js`, via the `updateABClass_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ABClassController.updateABClass()` in `src/backend/y_controllers/ABClassController/index.js`.
  Required request field: `classId`.
  Optional patch fields: `cohortKey`, `yearGroupKey`, `courseLength`, `active`, `metadata`. For `cohortKey` and `yearGroupKey`, omission preserves the stored value, `null` clears it, and a valid value replaces it; an explicitly supplied `undefined` is rejected as a domain `TypeError` before any write instead of being persisted as the string `"undefined"`. `metadata` is a whole-value replacement: omission preserves it, `null` clears it, and a complete object replaces it; nested partial objects are invalid, not patches.
  Forbidden request fields: `classOwner`, `teachers`, `students`, `assignments`.
  Validation: transport enforces `params` as an object, validates `classId` through the shared `validateSafeTrimmedIdentifier_` helper (rejecting non-string, empty, untrimmed, path-character and control-character values before delegation), blocks forbidden fields, and requires `active` to be boolean or `null` when supplied. The `classId` check reuses the read-path identifier boundary as an explicit security defence-in-depth guard, marked in a code comment. Controller validation owns its own `classId` checks, `courseLength` integer/range checks, the `cohortKey`/`yearGroupKey` explicit-`undefined` rejection, and the metadata request gate, which runs before any patch field is applied (see §Controller request gate).
  Existing-class behaviour: updates only the supplied patch fields, persists the partial registry row, and does not mutate the excluded fields. A supplied `metadata` is applied through the model setter; its detached snapshot is written to the selective full-store `$set` and the rebuilt partial. A rejected patch — including an explicitly `undefined` `cohortKey` or `yearGroupKey` — applies none of its fields and performs no write.
  Missing-class behaviour: throws `RangeError`; `updateABClass` is not an upsert path.
  Response data: the same partial class summary shape used by `upsertABClass()`, including always-present nullable, validated, detached `metadata`. Invalid request metadata follows the same `INVALID_REQUEST` mapping as `upsertABClass`; internal integrity failures stay `INTERNAL_ERROR`.

- `deleteABClass` — deletes the stored class record and its class-partial registry row.
  Source: `src/backend/z_Api/abclass/abclassMutations.js`, via the `deleteABClass_()` helper called from `ALLOWLISTED_METHOD_HANDLERS` in `src/backend/z_Api/z_apiHandler.js`. Delegates to `ABClassController.deleteABClass()` in `src/backend/y_controllers/ABClassController/index.js`.
  Required request field: `classId`.
  Validation: transport enforces `params` as an object and validates `classId` through the shared `validateSafeTrimmedIdentifier_` helper, rejecting non-string, empty, untrimmed, path-character (`..`, `/`, `\`) and control-character values before delegation. This matches the read-path identifier boundary; the overlap with the controller's own missing, non-string, and non-empty `classId` checks is an explicit security defence-in-depth guard, marked in a code comment.
  Controller behaviour: deletes the full-class collection with `dropCollection(classId)` and removes the matching `abclass_partials` row with `deleteOne({ classId })`.
  Response data: `{ classId, hasDeletedFullClass, hasDeletedClassPartial }`.
  Idempotency: repeated deletes succeed. A missing registry row yields `hasDeletedClassPartial: false`. The full-collection flag mirrors the `dropCollection()` boolean, so it is `true` only when this call removed the collection and is `false` when the collection was absent, including on a repeated delete.

- Cohort reference data — exposes `getCohorts`, `createCohort`, `updateCohort`, and `deleteCohort`.
  Source: inline closures in `src/backend/z_Api/z_apiHandler.js` delegating to `ReferenceDataController` CRUD helpers backed by the `cohorts` JsonDbApp collection.
  Frontend wrapper: `src/frontend/src/services/referenceData/referenceDataService.ts` (`getCohorts()`, `createCohort()`, `updateCohort()`, `deleteCohort()`).
  List, create, and update responses return plain `{ key, name, active, startYear, startMonth }` objects with storage metadata such as `_id` stripped at the controller boundary. Updates use `{ key, record }`, and duplicate detection is based on `record.name.trim().toLowerCase()` while preserving submitted display casing.
  Delete requests are key-based and succeed with no `data` payload.

- Year-group reference data — exposes `getYearGroups`, `createYearGroup`, `updateYearGroup`, and `deleteYearGroup`.
  Source: inline closures in `src/backend/z_Api/z_apiHandler.js` delegating to `ReferenceDataController` CRUD helpers backed by the `year_groups` JsonDbApp collection.
  Frontend wrapper: `src/frontend/src/services/referenceData/referenceDataService.ts` (`getYearGroups()`, `createYearGroup()`, `updateYearGroup()`, `deleteYearGroup()`).
  List, create, and update responses return plain `{ key, name }` objects with storage metadata removed. Updates use `{ key, record }`, and duplicate detection is based on `record.name.trim().toLowerCase()` while preserving submitted display casing.
  Delete requests are key-based and succeed with no `data` payload.

- Assignment-topic reference data — exposes `getAssignmentTopics`, `createAssignmentTopic`, `updateAssignmentTopic`, and `deleteAssignmentTopic`.
  Source: inline closures in `src/backend/z_Api/z_apiHandler.js` delegating to `ReferenceDataController` CRUD helpers backed by the `assignment_topics` JsonDbApp collection.
  List, create, and update responses return plain `{ key, name }` objects with storage metadata removed. Updates use `{ key, record }`, and duplicate detection is based on `record.name.trim().toLowerCase()` while preserving submitted display casing.
  Delete requests are key-based and succeed with no `data` payload when unused.
  Delete-blocked contract: when one or more assignment definitions still reference the topic via `assignment_definitions.primaryTopicKey`, `ReferenceDataController` throws a plain error with `reason === 'IN_USE'`, and `apiHandler` maps that to the standard `{ ok: false, error: { code: 'IN_USE', ... } }` envelope.

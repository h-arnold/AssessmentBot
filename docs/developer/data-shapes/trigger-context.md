# Contract: TriggerContext

Internal trigger execution context store persisted via GAS Script Properties, keyed by
triggerUid. Stores the method and params for a scheduled time-based trigger so the single
public `triggerHandler()` entrypoint can validate, authorise, and dispatch on fire.

Backend implementation: `src/backend/Triggers/TriggerController.js`
Persistence: `PropertiesService.getScriptProperties()` via `GASPropertiesUtils` (`src/backend/Utils/00_GASPropertiesUtils.js`)
API handlers: Not directly callable — consumed internally by `triggerHandler()` in `src/backend/Triggers/triggerHandler.js`
Frontend service: None — internal backend mechanism
Frontend Zod: None

Sibling contracts:

- [Contract: RequestStore](request-store.md) — Shares the GAS PropertiesService persistence
  pattern (Script Properties vs User Properties) and is likewise an internal backend store
  with no transport.
- [Contract: AuthCache](auth-cache.md) — AuthService's in-memory group-membership cache;
  `triggerHandler()` reads it via `AuthService.checkAccess({ bypassCache: true, neverClaim: true })`.
- [Contract: ProgressTracker](progress-tracker.md) — Owns the `cleanupProgress` trigger whose method
  and empty params are stored here, and consumes the `requestId` carried for
  `processSelectedAssignment`.
- TriggerContext itself is an internal backend mechanism with no frontend-facing transport and no
  registration in `ALLOWLISTED_METHOD_HANDLERS`.

---

## Persistence

### Store shape

The store is a pair of Script Properties keys per triggerUid. Each key embeds the
`triggerUid` — an opaque `String` returned by `Trigger.getUniqueId()` (via
`TriggerController.createTimeBasedTrigger()`) and equal to the GAS `event.triggerUid` at fire
time — so concurrent triggers never collide.

| Key                    | Type     | Value                                                                                                                 | Notes                                                                                   |
| ---------------------- | -------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `trigger:<uid>:method` | `string` | Trigger method name (e.g. `'processSelectedAssignment'`)                                                              | Written by `storeTriggerContext()`; read by `triggerHandler()` for validation and auth. |
| `trigger:<uid>:params` | `string` | JSON-serialised params object, e.g. `{"assignmentId":"...","definitionKey":"...","courseId":"...","requestId":"..."}` | Written by `storeTriggerContext()`; passed to the registered handler on dispatch.       |

### Record lifecycle

The store is managed by three instance methods on `TriggerController`
(`src/backend/Triggers/TriggerController.js`): `storeTriggerContext`, `getTriggerContext`
and `clearTriggerContext`; see the JSDoc on each symbol for its contract. Lifecycle steps
are orchestrated by `triggerHandler()` in `src/backend/Triggers/triggerHandler.js`.

### Key persistence notes

- Trigger-context property access goes through `GASPropertiesUtils`, not raw
  `PropertiesService`. The request store
  ([Contract: RequestStore](request-store.md)) calls `PropertiesService.getUserProperties()`
  directly and is the documented exception.
- The `triggerUid` is the only key namespace — each scheduled trigger owns an isolated
  context, so concurrent triggers do not collide.
- `triggerHandler()` owns cleanup: it clears the context and deletes the fired trigger in
  a `finally` block, and only for a resolved, known triggerUid (malformed input does not
  trigger cleanup).
- The `params` value is a JSON string because Script Properties only stores strings.

The `cleanupProgress` trigger method uses an empty params object. It is a
`TRIGGER_METHOD_HANDLERS` entry dispatched by `triggerHandler()` like any other method; see
[Contract: ProgressTracker § Cleanup behaviour](progress-tracker.md#cleanup-behaviour).

---

## Transport

This store has no API endpoint transport. It is an internal backend mechanism consumed
exclusively by `triggerHandler()` and `AssignmentController.startProcessing()`. There is
no `z_Api` handler file, no `ALLOWLISTED_METHOD_HANDLERS` registration, and no frontend
service or Zod schema for this store.

---

## Sub-entities

None — TriggerContext is a pair of flat key-value properties with no embedded sub-entities.

---

## Validation

**Backend validation** (in `src/backend/Triggers/TriggerController.js` and
`src/backend/Triggers/triggerHandler.js`):

Each method validates its parameters via `Validate.requireParams` as documented in its
JSDoc; `triggerHandler()` additionally validates the resolved context before dispatch
(unknown method or missing context logs an error and aborts). See the symbols for the
per-function contract.

**Key domain rules:**

- The method name read from `trigger:<uid>:method` is resolved during input validation in
  `triggerHandler()`, so it is available for the audit log and the fail-closed auth check
  (`AuthService.checkAccess({ bypassCache: true, neverClaim: true })`).
- `processSelectedAssignment` validates a supplied `requestId` with
  `Validate.validateNonEmptyString()` before starting progress tracking, so an empty or blank ID
  fails loudly. A context with no `requestId` reaches the facade unbound, which generates a
  correlation ID and writes a keyed record (see
  [Contract: ProgressTracker](progress-tracker.md#persistence)).
- Malformed input (missing event, unknown triggerUid, unknown method) surfaces via
  fail-loud logging only — GAS discards trigger return values, so no error envelope is
  produced.

### Known discrepancies

None. Trigger context is stored under `trigger:<uid>:*` keys.
`ConfigurationManager.ensureInitialized()` lazily acquires the `scriptProperties` handle and
reads/writes only the single `__CONFIG_STORE_KEY__` blob. It never enumerates or reacts to other
Script Property keys, so trigger context storage cannot collide with config deserialisation.

---

## File Index

```text
Implementation:       src/backend/Triggers/TriggerController.js
  ├── storeTriggerContext(triggerUid, { method, params })  — write method + params via GASPropertiesUtils
  ├── getTriggerContext(triggerUid)                        — read { method, params }
  └── clearTriggerContext(triggerUid)                      — remove both keys

Writer:               src/backend/y_controllers/AssignmentController.js
  └── startProcessing()          — storeTriggerContext() after createTimeBasedTrigger()

Consumer:             src/backend/Triggers/triggerHandler.js
  ├── resolve triggerUid from event
  ├── getTriggerContext(triggerUid)
  ├── AuthService.checkAccess({ bypassCache: true, neverClaim: true })
  ├── TRIGGER_METHOD_HANDLERS[method](params)
  └── finally: clearTriggerContext(triggerUid) + deleteTriggerById(triggerUid)

Registry:             src/backend/Triggers/triggerMethodHandlers.js
  └── TRIGGER_METHOD_HANDLERS
```

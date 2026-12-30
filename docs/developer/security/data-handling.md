# Data-Handling Discipline

This document is **Layer 4** of the [Security Approach overview](./README.md). It is about
where data exists in Assessment Bot and — just as importantly — where it deliberately does
not exist: the client is not trusted with data at rest, server-side persistence is
confined to a small set of stores with defined lifecycles, and logs are kept free of secrets.

## No durable client-side storage

The frontend has no application-owned durable Web Storage. No use of `localStorage`,
`sessionStorage`, `indexedDB` or `document.cookie` appears in `src/frontend/src` (production
source, co-located specs and test fixtures). Assessment data, configuration and reference data
exist in the browser as React state or React Query cache entries.

React Query caches server responses **in memory only**, for the lifetime of the page
session. `createAppQueryClient()` in `src/frontend/src/query/queryClient.ts` constructs a
plain `new QueryClient({...})` with no persist-client, no
`createSyncStoragePersister` and no storage adapter anywhere in the frontend; `gcTime:
Infinity` keeps entries alive within the session but never writes them to disk. When the
tab closes, the cache is lost with it, and the next load re-fetches from the backend
through `callApi()` (`src/frontend/src/services/apiService.ts`).

This is a deliberate trade-off, not an omission:

- **No offline cache.** The app cannot render previously seen data without a network
  round-trip.
- **No instant re-render after reload.** Every load starts cold; there is no warm cache to
  serve from.
- **In exchange, no application-owned durable Web Storage exists for assessment data, marks
  or the API key.** The verified absence is limited to those application-owned stores; other
  browser-session artefacts and in-memory React state or React Query cache entries remain
  residual risks. A compromised device or session can expose that state. The README threat model
  attributes data theft from a stolen or compromised device to this layer.

## Server-side storage inventory

What the backend _does_ persist is confined to a small set of stores, each with a defined
lifecycle. Five places hold data server-side.

### GAS Script Properties

`GASPropertiesUtils` (`src/backend/Utils/00_GASPropertiesUtils.js`) is the backend
convention for `PropertiesService` access — direct calls are migrated to it
opportunistically. Two Script Properties stores live here:

- **Backend configuration** — a single JSON blob
  (`src/backend/ConfigurationManager/98_ConfigurationManagerClass.js`); its key, shape and
  validation contract are owned by
  [backend-config.md](../data-shapes/backend-config.md#persistence). It includes
  `authGroupEmail` and the LLM `apiKey`. The raw API key is never transported to the
  frontend; the read transport returns only the masked value defined by the
  [BackendConfig masking contract](../data-shapes/backend-config.md#transport).
- **Trigger context** — per-scheduled-trigger keys written and cleared by `TriggerController`
  (`src/backend/Triggers/TriggerController.js`). The key format and lifecycle are owned by
  [Contract: TriggerContext](../data-shapes/trigger-context.md#persistence); the security
  consequence is that the stored params carry **opaque identifiers only**, never student
  content.

### GAS User Properties

Per-user state lives in User Properties. Three stores live here:

- **RequestStore** (`src/backend/z_Api/requestStore.js`) tracks API request lifecycle
  (method, status, timestamps, error message) for rate limiting and diagnostics. It is an
  internal backend-only mechanism with no transport, and the known exception to the
  `GASPropertiesUtils` convention: it calls `PropertiesService.getUserProperties()`
  directly. The key, store shape, compaction bound and lifecycle are owned by
  [Contract: RequestStore](../data-shapes/request-store.md#persistence).
- **Progress records** — one record per assessment run, written by `ProgressTracker`
  (`src/backend/Utils/ProgressTracker.js`) so the frontend can poll run progress. The key
  scheme, record shape and lifecycle are owned by
  [Contract: ProgressTracker](../data-shapes/progress-tracker.md#persistence).
- **Cleanup marker** — the per-user marker for the single pending progress-cleanup trigger,
  written by `ProgressTrackerCleanup`
  (`src/backend/Utils/02_ProgressTrackerCleanup.js`); owned by the same
  [ProgressTracker contract](../data-shapes/progress-tracker.md#persistence).

Terminal records are deleted by the deferred cleanup sweep; in-flight records are kept and
re-arm it, so retention is event-driven rather than a fixed upper bound. See
[Contract: ProgressTracker § Cleanup behaviour](../data-shapes/progress-tracker.md#cleanup-behaviour).

### CacheService (via `CacheManager`)

`CacheManager` (`src/backend/RequestHandlers/CacheManager.js`) wraps CacheService caches —
in-memory, TTL-bounded, **not durable storage**. Two caches are used:

- **Script cache** (shared across users) holds two kinds of entries:
  - **Auth results — Google Groups provider only.** Successful authorisations, written by
    `GoogleGroupsAuthService._resolveAccess`
    (`src/backend/Utils/GoogleGroupsAuthService.js`); denials are never cached. The key,
    entry shape and TTL are owned by
    [Contract: AuthCache](../data-shapes/auth-cache.md#persistence). The security consequence
    is bounded revocation latency for that provider — a revoked user remains authorised until
    their entry expires (an accepted risk; see
    [accepted-risks.md § Auth revocation latency](./accepted-risks.md#auth-revocation-latency-is-bounded-by-the-six-hour-cache-ttl)).
    The Script Properties provider keeps no success cache: it reads the stored list fresh on
    every call.
  - **Assessment data** — validated numeric LLM results, read and written through the generic
    `CacheManager.get()`/`put()`. The cache identity, validation rule and TTL are owned by
    [assessment.md § LLM assessment outcomes and validated cache reuse](../data-shapes/assessment.md#llm-assessment-outcomes-and-validated-cache-reuse);
    the security consequence is that only results passing the same numeric validator as live
    output are reused, and malformed entries are logged misses that are never cached.
- **User cache** (per user) holds the progress-cleanup pending flag written by
  `ProgressTrackerCleanup`; owned by the
  [ProgressTracker contract](../data-shapes/progress-tracker.md#persistence).

Writes are **best-effort**: `put()` catches and logs cache-service failures via `ABLogger`
and does not throw, so a cache outage degrades performance (re-processing) rather than
breaking the assessment workflow. Entries expire on their TTL; nothing in the cache
survives as an authoritative record.

### Google Drive / Sheets

Assessment records, class data and student work live in Drive/Sheets, protected by the
Layer 1 sharing controls (restricted folder sharing with named individuals). This is where
the data actually resides long-term; the layers above keep it from leaking elsewhere.

### LLM service (trust boundary)

Student work is transmitted to the separately-deployed LLM service during assessment.
`LLMRequestManager.generateRequestObjects()` builds payloads containing the student's
response (`studentResponse`), the task reference and template content, and sends them
initially via `UrlFetchApp.fetchAll()` per batch, with bounded per-member
`UrlFetchApp.fetch()` retries owned by `BaseRequestManager`, to `${backendUrl}/v1/assessor`
with `Authorization: Bearer ${apiKey}`. This is an **external network call — the data leaves
the Google Workspace domain**. It is a documented trust boundary in the
[overview](./README.md); the API key protecting that boundary is itself a stored asset
(Script Properties above), so key hygiene is not optional.

The LLM service's provider and retention settings are documented in the
[setup guide](../../setup/README.md); they are configured outside this repository. Student work
crossing to that service remains an external trust boundary regardless of those settings.

## Logging hygiene

The governing logging policy is owned by
[backend-logging-and-error-handling.md](../backend/backend-logging-and-error-handling.md).
This section records only the security-specific exposures and their mitigations.

### Frontend

`frontendLogger.ts` (`src/frontend/src/logging/frontendLogger.ts`) gates levels by runtime:
`isLevelEnabled()` keeps only `warn` and `error` in production and drops `debug` and
`info` entirely. It also sanitises metadata before emission: `redactValue()` recursively
replaces values under the keys `token`, `secret`, `password`, `authorisation`,
`authorization` and `email` with `[REDACTED]`.

There is a known **development-only** exposure: in development mode all levels are
enabled, and `callApi()` (`src/frontend/src/services/apiService.ts`) debug-logs
`metadata: { attempt, params: requestPayload.params, method }` on every dispatch attempt.
For `setBackendConfig`, `params` contains the raw, newly-entered API key
(`BackendApiKeyWriteSchema` in
`src/frontend/src/services/backendConfiguration/backendConfiguration.zod.ts`), and the
nested key name `apiKey` is not in the redaction set — so the raw key appears in the
browser console in development. This is a development-only exposure: in production the
debug call is dropped by `isLevelEnabled()` before it reaches the console.

### Backend debug-log exposure

This remains a real gap against the never-log-secrets policy:
`ApiDispatcher.handle()` in `src/backend/z_Api/z_apiHandler.js` debug-logs the full
incoming request:

```javascript
ABLogger.getInstance().debug('API request received.', {
  requestId,
  method: methodName,
  ...(PII_LOG_METHODS.includes(methodName) ? {} : { params: JSON.stringify(request.params) }),
});
```

`ABLogger.debug()` (`src/backend/Utils/ABLogger.js`) is gated by `globalThis.DEBUG_UI`: it
emits to `console.log` only when that flag is truthy and is silent otherwise. Nothing in
production sets the flag, so the statement produces no output on a normal deployment — the
exposure requires debug logging to be explicitly enabled. When it is enabled and the
request is not one of the PII-log methods (`getAuthenticationSettings`,
`setAuthenticationSettings`), the params are stringified verbatim; a `setBackendConfig`
call that sets a new API key can then place that raw key in the GAS execution logs at debug
level. The same dispatcher also debug-logs the response envelope (which for config
endpoints carries only masked or redacted values), so the risk is concentrated in the
request-params log. This remains a candidate for future redaction at the transport boundary.

### Recommended operational practice

- Treat GAS execution logs as **sensitive**: they are observable to anyone with edit or
  view access to the Apps Script project.
- Restrict access to the Apps Script project to the smallest set of administrators.
- Leave `globalThis.DEBUG_UI` unset in production so dispatcher request-params debug logs
  stay silent; enable it deliberately and only for short troubleshooting windows.
- Do not leave debug logging enabled in production; run with production log levels and
  rely on `warn`/`error` for diagnostics.
- Avoid performing API-key rotation or initial configuration while verbose log capture is
  switched on.

## Related documentation

- [Security approach overview](./README.md) — the layering model, threat model and trust boundaries
- [Layer 1 — platform security](./platform-security.md) — deployment mode, OAuth scopes, Drive sharing controls
- [Layer 2 — application authentication](./application-authentication.md#the-api-auth-gate) — the application access gate through which every protected API call passes
- [Layer 3 — attack-surface reduction](./attack-surface-reduction.md) — private-by-default functions and the sole-transport discipline
- [Accepted risks and trade-offs](./accepted-risks.md) — revocation latency, the bounded first-admin bootstrap claim and the other accepted trade-offs
- [Backend logging and error handling](../backend/backend-logging-and-error-handling.md) — canonical logging and payload-hygiene policy
- Data-shape contracts: [BackendConfig](../data-shapes/backend-config.md),
  [TriggerContext](../data-shapes/trigger-context.md),
  [AuthCache](../data-shapes/auth-cache.md),
  [RequestStore](../data-shapes/request-store.md),
  [ProgressTracker](../data-shapes/progress-tracker.md), and the
  [INDEX](../data-shapes/INDEX.md)

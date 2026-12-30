# Attack-Surface Reduction

This is Layer 3 of the security approach described in the
[security overview](./README.md). The deployed surface of a GAS web app is larger than
the UI: anything exposed to `google.script.run` can be invoked directly from the browser
console, or by any script that has the web app URL — with no reference to the React
frontend at all. Layer 3 shrinks that surface to a small, auditable set of entrypoints and
keeps the transport boundary hygienic so that probing the surface reveals nothing about
the implementation behind it. It assumes an authorised caller and asks what can be called
and what leaks when it fails.

## The GAS function-exposure model

In Google Apps Script, every top-level function whose name does **not** end in an
underscore is automatically exposed to `google.script.run`. The official specification
excludes trailing-underscore functions from the callable surface (see
[api-layer.md § Non-callable transport helpers](../backend/api-layer.md#non-callable-transport-helpers-trailing-underscore-private-pattern)), which makes the underscore the platform's only
built-in privacy switch. A developer who forgets the underscore ships a public endpoint
that bypasses every application-level check — including the auth gate — because the gate
lives _inside_ `apiHandler`, not in front of the deployment.

This default is the mechanism that makes the private-by-default convention below
necessary rather than merely stylistic.

## Private-by-default convention

The universal backend rule is owned by the
[backend private-by-default non-negotiable](../../../src/backend/AGENTS.md#2-non-negotiables).
This page records the GAS exposure consequence and the entrypoint inventory. The only public
entrypoints are:

| Entrypoint       | File                                     | Purpose                                     |
| ---------------- | ---------------------------------------- | ------------------------------------------- |
| `apiHandler`     | `src/backend/z_Api/z_apiHandler.js`      | Sole frontend transport entrypoint          |
| `doGet`          | `src/backend/z_Api/WebApp.js`            | Serves the built React HtmlService template |
| `triggerHandler` | `src/backend/Triggers/triggerHandler.js` | Sole scheduled-trigger execution entrypoint |

The [sole transport registry](../backend/api-layer.md#dispatch-and-allowlist-pattern) keeps
allowlisted API methods off the top-level GAS surface.

## The guard test

The [global-exposure guard test](../../../tests/api/apiHandler/globalExposure.test.js)
enforces the private-by-default convention.

**Known limitation.** The matcher is anchored to column zero, so an indented top-level
public declaration is not matched; the scan is not complete enforcement. The control owner
should consider an AST/lint check or a fixture covering indented top-level declarations.
Until then, review must not rely on the scan alone for indented declarations.
Vendored code sits outside the scan root; its isolation from `google.script.run` is recorded
in
[accepted-risks.md § Vendored JsonDbApp isolation](./accepted-risks.md#vendored-jsondbapp-code-is-isolated-from-googlescriptrun).

## Sole-transport discipline

The private-by-default convention reduces the surface to three entrypoints. The frontend
`callApi` rule is owned by the
[frontend non-negotiables](../../../src/frontend/AGENTS.md#2-non-negotiables), and response
deserialisation by the
[frontend backend-transport guidance](../../../src/frontend/AGENTS.md#5-backend-transport).
This page records only the security consequence: security controls have one choke point. The
auth gate (`AuthService.checkAccess`), admission control (lock acquisition, stale pruning,
`ACTIVE_LIMIT`) and error mapping all live inside `apiHandler`'s dispatch path in
`z_apiHandler.js`; there is no second path a caller can use to skip them. Scheduled work
funnels through the single `triggerHandler` entrypoint and its registry; see
[Layer 2 — application authentication § Trigger auth](./application-authentication.md#trigger-auth).

## Envelope and error hygiene

When a call does reach `apiHandler` and fails, the response must reveal as little as
possible about the backend:

- **Stable envelope, no internals.** Every response uses the transport envelope documented
  in [transport-envelope.md](../data-shapes/transport-envelope.md), which owns the error-code
  mapping. Raw exception details, stack traces and internal error payloads are never sent to
  callers; the full thrown value is preserved in GAS execution logs via one boundary
  `ABLogger.error(...)` call (see
  [apiHandler boundary standards](../backend/backend-logging-and-error-handling.md#apihandler-boundary-standards)).
- **Secrets never echo in config errors.** The configuration write handler aggregates
  per-field failures into a generic error; validator messages never echo submitted values.
  The [aggregate-error redaction contract](../data-shapes/backend-config.md#setbackendconfig-write)
  owns the messageless-error fallback.
- **API keys are masked at the transport boundary.** The raw key never crosses the
  transport boundary; the masked shapes and the frontend validator that enforces them are
  owned by the [masking contract](../data-shapes/backend-config.md#transport).
- **Prohibited types stay out of the transport.** `google.script.run` prohibits live
  `Date`, `Function` and DOM element values in request parameters. `apiHandler` returns a
  JSON string, so a `Date` in a response payload reaches GAS already converted to an ISO
  string and cannot force non-JSON output. The remaining hazards are a live `Date` sent in
  a request, a raw object returned outside `apiHandler`, and code that copies a revived
  JsonDbApp `Date` key by key. Handlers convert dates explicitly with the `DateUtils`
  helpers so the emitted shape does not depend on serialisation. See
  [api-layer.md § prohibited types](../backend/api-layer.md#critical-prohibited-types-in-googlescriptrun-parameters-and-return-values)
  for the rules and
  [rehydration.md § Stored-read Date revival](../backend/rehydration.md#stored-read-date-revival)
  for the stored-read conversion.
- **Logging hygiene.** The mandatory `ABLogger` primitive and the never-log-secrets policy
  are owned by
  [backend-logging-and-error-handling.md](../backend/backend-logging-and-error-handling.md#sensitive-data-and-payload-hygiene).
  The masking and redaction above keep secrets out of **error envelopes and transport
  payloads**. One security-specific caveat applies to logs — the dispatcher debug log can
  stringify a newly-entered API key when debug logging is explicitly enabled — and is
  recorded with its mitigation in
  [Layer 4 — data handling](./data-handling.md#backend-debug-log-exposure).

## Related documentation

- [Security approach overview](./README.md) — layering model and threat model
- [Layer 2 — application authentication](./application-authentication.md) — the auth gate
  and trigger authorisation (including `TRIGGER_METHOD_HANDLERS`)
- [Accepted risks and trade-offs](./accepted-risks.md) — including the IIFE isolation of
  the vendored `JsonDbApp` code
- [Backend API layer](../backend/api-layer.md) — transport handlers, allowlist pattern and
  validation ownership
- [Backend logging and error handling](../backend/backend-logging-and-error-handling.md) —
  `apiHandler` boundary standards and secret hygiene
- [Transport envelope](../data-shapes/transport-envelope.md) — the stable success/error
  envelope contract
- [BackendConfig contract](../data-shapes/backend-config.md) — API key masking and
  `REDACTED` error aggregation
- [Frontend architecture](../frontend/frontend-architecture.md) — serialisation boundary
  and frontend structural conventions

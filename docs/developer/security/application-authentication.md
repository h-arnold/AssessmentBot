# Application-Level Authentication

This is **Layer 2** of the security approach, built on the platform controls of
[Layer 1](./platform-security.md) (see the [security overview](./README.md) for the layering
model). It verifies that the calling user is authorised — either as a member of a designated
Google Group or as a named user stored in Script Properties — before any protected request is
dispatched, and guards against accidental misconfiguration of the platform layer. It resolves
the caller's role: `getAuthenticationSettings` and `setAuthenticationSettings` are admin-only,
while the remaining methods do not filter by role.

The layer is implemented by `AuthService` (`src/backend/Utils/AuthService.js`), a singleton
that centralises identity resolution, provider resolution, role mapping, successful-result
caching, access-attempt audit logging, the fresh-install bootstrap claim, and the
auth-management domain operations consumed by the transport endpoints. Provider-specific
membership decisions are delegated to two concrete subclasses selected by the stored
`authMode`:

- `GoogleGroupsAuthService` (`src/backend/Utils/GoogleGroupsAuthService.js`) — Google Groups
  membership provider.
- `ScriptPropertiesAuthService` (`src/backend/Utils/ScriptPropertiesAuthService.js`) — Script
  Properties user-list provider.

The gate is enforced at two boundaries: the API transport gate in `ApiDispatcher.handle()`
(`src/backend/z_Api/z_apiHandler.js`) and the trigger execution path
(`src/backend/Triggers/triggerHandler.js`).

## Identity resolution

- `AuthService.checkAccess()` resolves the caller with
  `Session.getActiveUser().getEmail()` (`src/backend/Utils/AuthService.js`). Under the
  Layer 1 deployment pairing (`webapp.executeAs: USER_ACCESSING` with
  `webapp.access: DOMAIN`, see `src/backend/appsscript.json`), the script runs _as the
  signed-in user_ and the platform has already established that this is a real
  Workspace-domain identity. Layer 2 therefore never handles credentials or
  authentication tokens; it consumes the platform's identity verdict and applies its own
  authorisation decision on top.
- **Normalisation.** The resolved email is trimmed and lowercased once, before any
  membership lookup, bootstrap claim, or audit log. Stored `AuthUserEntry` emails follow the
  same canonical form (trimmed, lowercased), so a raw identity with mixed case or surrounding
  whitespace compares correctly without special-casing.
- **Blank-email defence-in-depth.** If the resolved email is blank — which should not
  occur under the correct deployment mode, but is cheap to guard against — access is
  denied with a warn-level audit log (`AuthService.js`:
  `'AuthService: failed to resolve the active user email.'`). This check runs first, before
  any bootstrap or membership resolution, so a blank identity is never authorised, claimed,
  or cached.
- The gate never falls back to `Session.getEffectiveUser()` or any other identity source,
  so the authorisation decision is always anchored to the caller's signed-in identity.

## Provider model

The resolved `authMode` selects which provider performs the membership decision. The strict
auth-state resolver (`validateAuthStateStrict_`) validates the stored configuration first and
applies a single documented leniency; every other broken configuration denies access
fail-closed.

- **`googleGroups`.** The caller's Google Group membership is checked (see below). This is
  the appropriate choice when all application users already belong to one Workspace group.
- **`scriptProperties`.** The caller's email is matched against a stored `authUsers` list
  (see below). This choice removes the Google Groups dependency, which is useful for
  domains or cohorts that cannot be modelled as a single Workspace group.
- **No disabled mode.** `'none'` is not a valid `authMode`. The strict resolver rejects a stored
  or requested `'none'` as an unrecognised mode, so the access gate fails closed rather than
  disabling authentication.
- **Single leniency.** An absent or blank `authMode` **paired with** a non-blank
  `authGroupEmail` reads as `'googleGroups'`. This preserves legacy hand-edited or cloned
  configuration blobs that stored only a group email. Every other broken configuration —
  a stored `'none'`, an unrecognised mode, a blank group with no users, a malformed user
  list, zero admins, or a missing/invalid revision — denies fail-closed and never falls back
  to Google Groups.

### Google Groups provider

- **The configured group.** The provider reads the group email from the `authGroupEmail`
  configuration key via `ConfigurationManager.getAuthGroupEmail()`
  (`src/backend/ConfigurationManager/98_ConfigurationManagerClass.js`). A blank value in
  `scriptProperties` mode is expected (the user list carries membership instead); in
  `googleGroups` mode a blank value is broken configuration.
- **Membership check.** `GoogleGroupsAuthService._isGroupMember(email, groupEmail)` performs
  a point lookup: `GroupsApp.getGroupByEmail(groupEmail)`, then `group.hasUser(email)` and
  `group.getRole(email)`. The full member list of the group is **never** retrieved, stored or
  transported — the check asks Google Groups for a single caller's membership only, which
  keeps sensitive membership data out of the application's own storage and logs.
- **Role mapping.** The Google Group role is mapped to an application role:

  | Google Group role                                 | Application role | Decision |
  | ------------------------------------------------- | ---------------- | -------- |
  | `OWNER`                                           | `admin`          | allowed  |
  | `MANAGER`                                         | `admin`          | allowed  |
  | `MEMBER`                                          | `user`           | allowed  |
  | `INVITED`, `PENDING`, `BANNED` or any other value | —                | denied   |

- **Fail-closed on error.** Any `GroupsApp` failure — group not found, permission
  problem, transient service error — is caught, logged as an error with email, group
  email and the thrown value as metadata, and treated as a denial. Membership errors
  never fail open.

### Script Properties provider

- **The stored list.** `ScriptPropertiesAuthService._resolveAccess` parses the validated
  `authUsers` JSON array from the resolved auth state and looks up the caller's email. A
  non-member is denied; a listed caller is allowed with their stored role.
- **Role mapping.** The stored `AuthUserEntry.role` (`'admin'` or `'user'`) maps directly to
  the application role. There is no secondary mapping step, because an administrator has
  already assigned the role explicitly.
- **No cache.** The provider never reads or writes a cache entry; the stored list is parsed
  fresh on every request. Broken stored state is rejected by the strict resolver before this
  provider is reached, which emits the error-level audit in the base.

## Bootstrap claim (fresh install)

When the configuration store is genuinely absent (`__CONFIG_STORE_KEY__` not present in raw
Script Properties), `checkAccess()` performs the atomic bootstrap claim: the first eligible
interactive caller — one whose server-resolved email is non-blank — is committed as the sole
admin in a single locked write that stores only auth fields (`authMode: 'scriptProperties'`,
the caller as the sole `admin`, `authRevision: '1'`); default seeding is deliberately skipped
so non-auth getters fall back to `DEFAULTS`. The claim re-checks freshness before entering
the locked write and again inside the lock, so a concurrent writer that committed
configuration first is never overwritten. The two caller paths then diverge on a claim
failure: the protected `checkAccess` path denies fail-closed (a later request may retry the
claim), while the gate-exempt `getApplicationAccess` path re-checks freshness and, when a
competing writer has already committed a valid configuration, falls through and resolves
access from that new state instead of denying. A blank-identity caller or a
trigger-execution caller (`neverClaim: true`) is denied without claiming. Any existing
configuration — however empty, blank or malformed — is **not** a fresh install and never
bootstraps; invalid or present configuration denies access fail-closed. The bounded claim is
an accepted trade-off — see
[accepted-risks.md § First interactive caller claims admin on a fresh install](./accepted-risks.md#first-interactive-caller-claims-admin-on-a-fresh-install).

## Role delivery and access status

- `AuthService.checkAccess()` returns `{ allowed, role? }` — the access decision plus the
  application role when allowed.
- `AuthService.resolveApplicationAccess()` powers the gate-exempt `getApplicationAccess`
  endpoint and returns the access-status shape owned by
  [Contract: AuthUsers § getApplicationAccess](../data-shapes/auth-users.md#getapplicationaccess-gate-exempt-all-callers).
  The transport never exposes the resolved provider or an `'unconfigured'` reason. On a
  genuinely fresh install the first eligible interactive caller is claimed automatically and
  receives `reason: 'ok'` with the claimed admin role in the same call; `reason: 'freshInstall'`
  is returned only for the non-claimable blank-identity case, which the frontend renders as
  the blocking "Application not configured" identity-resolution state
  (`ApplicationAccessBlockingResult` in `src/frontend/src/features/auth/AuthGateStates.tsx`) —
  not a claim-admin prompt. Broken configuration surfaces as `brokenConfig` so the frontend can
  show a clear, non-blaming recovery message.

## The API auth gate

The gate lives in `ApiDispatcher.handle()` (`src/backend/z_Api/z_apiHandler.js`). Its
placement is deliberate — the dispatch order is:

1. Request validation (`_isValidRequest`) runs first, so malformed payloads get the
   `INVALID_REQUEST` envelope regardless of the caller.
2. Debug logging of the request runs next (gated by `ABLogger.debug`).
3. `AuthService.checkAccess(...)` runs **before** the allowlist lookup — with
   `bypassCache: true` for the two admin-required methods, whose returned role is checked in
   the same gate. A non-member (or a non-`admin` role on an admin-required method) receives
   the uniform `FORBIDDEN` response (`API_ERROR_CODE_MAP.FORBIDDEN`, `'Access denied.'`) and
   cannot distinguish `UNKNOWN_METHOD` from an existing method.
4. The allowlist lookup (`ALLOWLISTED_METHOD_HANDLERS`) runs only for authorised callers.
5. `_runAdmissionPhase` then acquires the lock, prunes stale entries and tracks the request —
   it does not resolve access.

Denied requests consume no lock capacity and are not counted against the rate limit, so
callers outside the authorised set cannot exhaust those budgets.

- **Gate-exempt methods.** `hasScriptAuthorisation` runs its OAuth-only handler
  (`() => new ScriptAppManager().isAuthorised()`) so the frontend can tell an _OAuth-scope denial_
  from a _membership denial_. `getApplicationAccess` runs the shared access-resolution path, so
  the bootstrap claim fires on a fresh install (claim outcome: see _Role delivery and access
  status_ above).
- **Admin-required methods.** `getAuthenticationSettings` and `setAuthenticationSettings` are
  admitted only for an `admin` role: the dispatcher calls `AuthService.checkAccess` with
  `bypassCache: true` for these two methods and checks the returned role in the same gate
  (step 3 above). A non-admin receives `FORBIDDEN` before the handler runs; the cache bypass
  lives in the dispatcher, not in the transport handler.
- **Error envelope.** `FORBIDDEN` is one of the documented transport error codes
  (see the [transport envelope](../data-shapes/transport-envelope.md)); it is produced
  directly by the gate rather than thrown by a dedicated exception type.
- **Thrown auth errors are not denials.** If `checkAccess()` throws — for example, a
  `ConfigurationManager` persistence failure — the gate logs once at the transport boundary and
  maps the error through `_mapErrorToFailureEnvelope` to `INTERNAL_ERROR`, never `FORBIDDEN`.
  A denial is a security event; an internal error is an operational fault.

## Management endpoints

Three transport endpoints manage and report authentication state. They are registered in
`ALLOWLISTED_METHOD_HANDLERS` inside `z_apiHandler.js`; the thin transport handlers live in
`src/backend/z_Api/apiAuth.js` and delegate every domain invariant to `AuthService` /
`AuthSettingsDomain`. Exact request and response shapes are specified in
[Contract: AuthUsers](../data-shapes/auth-users.md).

- **`getApplicationAccess`** (gate-exempt) — resolves and shapes the caller's own access
  status, performing the fresh-install bootstrap claim (outcome semantics: see _Role
  delivery and access status_ above). The frontend auth gate (`AppAuthGate`) consumes the
  `reason` to admit the caller and render the application; the startup warm-up is a
  post-admission prefetch that does not gate admission.
- **`getAuthenticationSettings`** (admin-only) — returns `authMode`, `authGroupEmail`,
  `authUsers` and `authRevision`. In `scriptProperties` mode the stored user list and revision
  are returned; in `googleGroups` mode `authUsers` is `[]` and `authRevision` is `null`
  (the group carries membership).
- **`setAuthenticationSettings`** (admin-only) — commits a complete settings save atomically,
  or not at all. `AuthSettingsDomain` enforces every invariant: candidate validity, the
  revision guard, provider-switch saving-admin checks, mode-shape rules, and the 8 KB blob
  cap. The transport handler rejects a non-object payload; the atomic, revision-guarded save
  and the auth-field rejection below are both transport defence-in-depth.

**Transport defence-in-depth.** The ordinary backend-configuration write transport
(`setBackendConfig` in `src/backend/z_Api/apiConfig.js`) rejects the auth-managed fields
(`authMode`, `authGroupEmail`, `authUsers`, `authRevision`) for **every** caller, including
admins. Authentication state is therefore managed only through the dedicated endpoints above
and can never reach an ordinary config write. See
[Contract: BackendConfig](../data-shapes/backend-config.md).

## Trigger auth

`triggerHandler()` (`src/backend/Triggers/triggerHandler.js`) is the single public
trigger execution entrypoint, and it applies the same auth layer with stricter
parameters:

- **Validate-then-dispatch.** The handler rejects malformed events (missing event or
  `triggerUid`), unknown triggerUids, incomplete stored contexts, and unknown or
  unregistered trigger methods with fail-loud `ABLogger` errors and no dispatch. Only a
  fully resolved, registered trigger proceeds to authorisation.
- **The auth call.** Authorisation runs as
  `AuthService.checkAccess({ bypassCache: true, neverClaim: true, method: context.method })`.
- **Why `bypassCache: true`.** A revoked user's scheduled triggers must stop
  _immediately_ on the next fire, not after the cache TTL. For the Google Groups provider,
  bypassing the read forces a fresh `GroupsApp` lookup on every trigger execution, closing
  the revocation window for background work (an accepted risk, see
  [accepted-risks.md § Auth revocation latency](./accepted-risks.md#auth-revocation-latency-is-bounded-by-the-six-hour-cache-ttl)).
  The Script Properties provider reads the
  list fresh on every call regardless, so no cache bypass is needed for it. The refreshed
  allowed result is still written back to the Google Groups cache, so a trigger execution
  refreshes the user's authorisation for subsequent API calls.
- **Why `neverClaim: true`.** Triggers are stricter than the interactive API surface: they pass an explicit never-claim flag so a scheduled run never bootstraps a first admin. First-admin claiming is the responsibility of the bootstrap claim, not of trigger execution; trigger execution therefore fails closed whenever a claim would otherwise be required — a scheduled run with no configuration simply does not execute. This keeps the bootstrap claim restricted to interactive callers.
- **Cleanup ownership.** `triggerHandler` owns all cleanup — clearing the stored trigger
  context and deleting the fired trigger via `TriggerController` — in a `finally` block
  and on every resolved, known `triggerUid` path, including auth denial and auth
  throw. A denied or errored trigger is released so failed authorisations do not
  accumulate scheduled work; malformed input that never resolves a triggerUid is logged
  and left alone.
- **Trigger context contents.** The stored context carries only the dispatch method and
  opaque identifiers (for example an assignment ID) — never student content. The key
  format and lifecycle are owned by
  [Contract: TriggerContext](../data-shapes/trigger-context.md).

## Caching policy

Authorisation results for the **Google Groups provider** are cached through the generic
`CacheManager` (`src/backend/RequestHandlers/CacheManager.js`) to avoid a `GroupsApp`
round-trip on every call. The entry contract — key format, shape and TTL — is owned by
[Contract: AuthCache](../data-shapes/auth-cache.md#persistence). The security-relevant
behaviour:

- **Only successes are cached.** A cached value is always a grant, so a user _added_ to the
  group is authorised on their very next request, with no wait for expiry.
- **Bypass semantics.** `bypassCache: true` skips the cache _read_ but still writes the
  refreshed allowed result, so a trigger-execution grant refreshes the API-call grant.
- **Revocation latency.** A user whose membership is revoked remains authorised for API
  calls until their cached entry expires — bounded by the contract TTL and recorded as an
  accepted risk (see
  [accepted-risks.md § Auth revocation latency](./accepted-risks.md#auth-revocation-latency-is-bounded-by-the-six-hour-cache-ttl)).
- **Failure is not a denial of service.** A failed or unreadable cache entry is treated as
  a miss, so the gate re-runs the `GroupsApp` check instead of denying the caller.

The **Script Properties provider does not cache**: the configured user list is parsed fresh
on every request, so membership and role changes take effect on the very next call with no
TTL latency.

## Audit logging

AuthService access attempts are audited through `ABLogger` with structured metadata. The
tables below summarise the auth-specific events by emitting provider and outcome; they are
not exhaustive, and the metadata columns list the fields emitted for each event. The
governing logging policy is owned by
[backend-logging-and-error-handling.md](../backend/backend-logging-and-error-handling.md).
`groupEmail` metadata appears only in Google Groups provider events; the Script Properties
provider's grant and denial events carry no `groupEmail` field.

**Google Groups provider** (`GoogleGroupsAuthService.js`):

| Event                             | Level | Log message                               | Metadata                                 |
| --------------------------------- | ----- | ----------------------------------------- | ---------------------------------------- |
| Grant from cache                  | info  | `'AuthService: access granted (cached).'` | email, method, groupEmail, allowed, role |
| Fresh grant                       | info  | `'AuthService: access granted.'`          | email, method, groupEmail, allowed, role |
| Denial (non-member / denied role) | warn  | `'AuthService: access denied.'`           | email, method, groupEmail, allowed       |
| Group lookup failure              | error | `'AuthService: group lookup failed.'`     | email, groupEmail, err                   |

**Script Properties provider** (`ScriptPropertiesAuthService.js`):

| Event                    | Level | Log message                      | Metadata                     |
| ------------------------ | ----- | -------------------------------- | ---------------------------- |
| Fresh grant              | info  | `'AuthService: access granted.'` | email, method, allowed, role |
| Denial (unlisted caller) | warn  | `'AuthService: access denied.'`  | email, method, allowed       |

**Base `AuthService`** (`AuthService.js`):

| Event                                           | Level | Log message                                                                          | Metadata                  |
| ----------------------------------------------- | ----- | ------------------------------------------------------------------------------------ | ------------------------- |
| Blank identity                                  | warn  | `'AuthService: failed to resolve the active user email.'`                            | email, method             |
| Fresh-install claim (interactive)               | info  | `'AuthService: fresh install claimed; caller granted admin.'`                        | email, method, role       |
| Fresh install, trigger execution (`neverClaim`) | info  | `'AuthService: fresh install detected but trigger execution never claims an admin.'` | email, method, neverClaim |
| Broken configuration                            | error | `'AuthService: broken authentication configuration denies access.'`                  | email, method, reason     |

Blank identity and `neverClaim` are distinct paths: a blank identity returns through the
warn-level failed-email path before any claim is attempted; `neverClaim` reaches the claim and
is refused there. The audit trail is the primary operational signal for the threat model's
"Workspace-domain users outside the authorised set" actor — repeated warn-level denials from
a specific email are visible in the script's execution logs.

## Configuration protection

- **Auth fields are endpoint-managed only.** `authMode`, `authGroupEmail`, `authUsers` and
  `authRevision` are read and written exclusively through the dedicated authentication
  endpoints (and, for recovery, by hand-editing Script Properties). The ordinary backend
  configuration transport rejects these fields for every caller, including admins.
- **Blank-tolerant write, compulsory once set (Google Groups).** The `authGroupEmail` write
  path accepts blank (normalised to `''`), but the `CONFIG_SCHEMA` validator
  (`src/backend/ConfigurationManager/01_configKeysAndSchema.js`) rejects clearing a stored
  value: blank input while a non-blank value is stored throws
  `'Auth Group Email cannot be cleared once set.'` A different non-blank email remains allowed;
  the lockout risk and recovery path are in
  [accepted-risks.md § No self-membership verification](./accepted-risks.md#no-self-membership-verification-when-saving-the-auth-group-email).
- **Frontend mirror.** The compulsory-once-set rule is enforced in the Authentication tab's
  `useAuthenticationSettings` hook
  (`src/frontend/src/features/settings/authentication/useAuthenticationSettings.ts`), which
  refuses to clear a previously configured group email at the UX layer; the backend rule is
  defence-in-depth, not the primary UX path. See
  [Contract: BackendConfig](../data-shapes/backend-config.md).
- **Auth shape ownership.** The `getBackendConfig` transport emits no auth fields. The
  `getAuthenticationSettings` endpoint (admin-only) owns the auth shape: `authMode`,
  `authGroupEmail`, `authUsers` and `authRevision` (or `[]` / `null` where a mode does not use
  them). On a genuinely fresh install the first-admin claim resolves the state, so an
  unconfigured group email is only observable before the first eligible interactive caller
  claims the install.
- **Admin lockout recovery.** There is no self-membership verification on save, so an admin
  can save a group they do not belong to and lock everyone out of the UI. Recovery is by
  hand-editing the script's Script Properties to correct or remove `authGroupEmail`; the same
  path can seed or repair the `scriptProperties` provider when the UI is unreachable. Current
  literal values are owned by the [AuthUsers persistence contract](../data-shapes/auth-users.md#persistence)
  and [bootstrap contract](../data-shapes/auth-users.md#bootstrap-fresh-install). The full treatment is in
  [accepted-risks.md § No self-membership verification](./accepted-risks.md#no-self-membership-verification-when-saving-the-auth-group-email).

> **Recommended operational practice:** on a genuinely fresh install the first interactive
> caller with a resolvable identity becomes administrator automatically. Configure the
> application promptly after deployment so an unintended first caller cannot claim admin.

> **Recommended operational practice:** before saving an `authGroupEmail`, confirm the group
> and your own membership. Recovery is documented in
> [accepted-risks.md § No self-membership verification](./accepted-risks.md#no-self-membership-verification-when-saving-the-auth-group-email).

## Frontend auth surfaces

`AppAuthGate` (`src/frontend/src/features/auth/AppAuthGate/AppAuthGate.tsx`) is a blocking, fail-closed gate
that resolves access in three ordered stages before rendering its protected children (the
dashboard, including `AuthStatusCard`). The first-admin bootstrap claim fires through the
gate-exempt `getApplicationAccess` path, distinct from the OAuth-only `hasScriptAuthorisation`
check.

### OAuth admission

`useAuthorisationStatus` runs the gate-exempt `hasScriptAuthorisation` check while the gate paints
an accessible "Loading authorisation status" surface. An OAuth transport error renders a
retryable `Result`; an unresolved scope (`isAuthorised === false`) renders the "Permissions
required" result, and the dashboard is not revealed on the OAuth verdict alone.

### Application-access admission

Once OAuth is authorised, the gate calls `getApplicationAccess` (via `useApplicationAccess`) and
shows a "Verifying access" surface while pending. Only `reason: 'ok'` admits the caller; a
transport error renders a retryable `Result`, and `freshInstall`, `brokenConfig` or `denied`
renders a non-blaming blocking `Result`.

### Post-admission warm-up

After admission, the gate mounts `ApplicationAccessContext.Provider` (delivering
`{ allowed, role, email, reason }`) and wraps the children in `StartupWarmupStateProvider` for
background prefetch of shared lookup datasets. A warm-up failure is logged and published to the
provider but does not fail the shell closed or block admission.

### Frontend auth contracts

- **`useAuthorisationStatus`** (`src/frontend/src/features/auth/useAuthorisationStatus.ts`)
  returns `{ isAuthorised, isLoading, error }`. It resolves OAuth scope status through
  `hasScriptAuthorisation` (query definition in `src/frontend/src/query/sharedQueries.ts`,
  service call in `src/frontend/src/services/authService/authService.ts`) and does not observe
  `FORBIDDEN` — the group/user-denial case is owned by the application-access gate.
- **Role delivery.** `getApplicationAccess` returns the caller's `role`. `AppAuthGate` lifts it
  into an `ApplicationAccessContext` (`src/frontend/src/features/auth/AppAuthGate/AppAuthGate.tsx`) so
  descendants — most notably `SettingsPage` — can gate admin-only surfaces on `role: 'admin'`.
  `SettingsPage` renders the **Authentication tab** only for admins.
- **`AuthenticationSettingsTab`**
  (`src/frontend/src/features/settings/authentication/AuthenticationSettingsTab/AuthenticationSettingsTab.tsx`) is the
  admin-only management UI. It shows a provider card (mode `Select` plus, for Google Groups,
  the compulsory-once-set group email and a membership note) and, for the Script Properties
  provider, a staged user table with add/remove and role changes. A single atomic Save carries
  `expectedAuthRevision` so a stale-revision conflict is surfaced without losing the staged
  edits.
- **`FORBIDDEN` message mapping.** `FORBIDDEN` is registered in
  `src/frontend/src/errors/map-error-to-ui.ts` with the user-safe message
  "You do not have permission to access this application. Please contact your
  administrator."
- **Two distinct mechanisms.** OAuth denial ("Permissions required") comes from the
  gate-exempt scope check and reflects missing script authorisation; application-access denial
  comes from the `FORBIDDEN` error code (or a non-`ok` `reason`) returned by the gate on
  protected methods and reflects membership/role. The frontend distinguishes them so users see
  an accurate remediation path.

## Related documentation

- [Security approach overview](./README.md) — the layering model and threat model this
  layer sits within
- [Layer 1 — platform security](./platform-security.md) — the deployment-mode and
  identity controls this layer builds on
- [Accepted risks, trade-offs and future direction](./accepted-risks.md) — revocation
  latency, first-admin bootstrap claim, self-membership verification, provider choice
- [Contract: AuthUsers](../data-shapes/auth-users.md) — the management-endpoint and
  access-status shapes
- [Contract: AuthCache](../data-shapes/auth-cache.md) — the cached authorisation entry
- [Contract: TriggerContext](../data-shapes/trigger-context.md) — the stored trigger
  execution context
- [Contract: BackendConfig](../data-shapes/backend-config.md) — `authGroupEmail`
  persistence, transport and validation contract
- [Transport envelope](../data-shapes/transport-envelope.md) — the `FORBIDDEN` error
  code and envelope contract
- [OAuth scopes](../backend/oauth-scopes.md) — the `groups` and `userinfo.email` scopes
  the auth service depends on
- [Backend logging and error handling](../backend/backend-logging-and-error-handling.md) —
  logging policy that governs the audit trail
- [Backend authentication and deployment guidance](../../../src/backend/AGENTS.md#7-authentication-and-deployment) —
  the `AuthService` singleton contract for backend development

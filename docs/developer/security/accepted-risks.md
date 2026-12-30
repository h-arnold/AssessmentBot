# Accepted Risks, Trade-offs and Future Direction

Security decisions are trade-offs. This document records the risks the project accepts,
the justifications for accepting them, and the direction future work will take. It is
intended to be read alongside the [Security Approach overview](./README.md).

The guiding principle is openness: a security document that records only what is
protected — and not what is deliberately unprotected, or protected only partially —
gives auditors and future maintainers a false picture. Every entry below states the
risk, why it is accepted, and what would change the decision.

## Accepted risks

### Vendored `JsonDbApp` code is isolated from `google.script.run`

The builder wraps the vendored source in an IIFE and assigns only the returned namespace
object to the top-level `JsonDbApp` constant. Functions such as `loadDatabase` and
`createAndInitialiseDatabase` therefore remain local to the IIFE; they are not top-level
Apps Script functions and cannot be called directly through `google.script.run`.

The application uses `apiHandler` as its sole frontend-callable backend function. Calls to
the vendored API are made internally through the namespace object and consequently remain
behind the application auth gate.

### Auth revocation latency is bounded by the six-hour cache TTL

Under the **Google Groups provider**, only successful authorisations are cached, for six
hours (see [Contract: AuthCache](../data-shapes/auth-cache.md)); the cache writer is
`GoogleGroupsAuthService._resolveAccess`. A user whose group membership is revoked remains
authorised for API calls until their cached entry expires — up to six hours. The
**Script Properties provider** keeps no success cache: it reads the stored list fresh on
every call, so revocation there takes effect on the next call.

**Why accepted:** caching avoids a `GroupsApp` round-trip on every call and keeps the
frontend responsive. The impact is deliberately bounded:

- trigger execution bypasses the cache (`bypassCache: true`), so revoked users cannot
  continue scheduled work (Google Groups provider; the Script Properties provider reads
  fresh regardless);
- denials are never cached, so a user _added_ to the group is authorised immediately.

**Change trigger:** if revocation latency becomes operationally unacceptable, the TTL can
be shortened or the cache removed.

### First interactive caller claims admin on a fresh install

On a genuinely fresh install (no `__CONFIG_STORE_KEY__` blob present), the first eligible
interactive caller — one whose server-resolved email is non-blank — is committed as the
sole administrator through the atomic first-admin bootstrap claim. The claim writes only
auth fields and cannot be performed by trigger execution (`neverClaim: true`) or by a
blank-identity caller, both of whom are denied fail-closed. Any existing configuration —
however empty, blank or malformed — is not a fresh install and never bootstraps; broken
configuration denies access fail-closed.

**Why accepted:** without a first-admin bootstrap the application could not be configured
at all on a new deployment. The claim is bounded: it fires only on a genuinely absent
store, only for an interactive caller with a verifiable non-blank identity, and re-checks
freshness before and inside the script lock so a concurrent writer is never overwritten.
When a concurrent writer wins the race, the protected `checkAccess` path denies fail-closed
(a later request may retry the claim), while the gate-exempt `getApplicationAccess` path
re-checks freshness and, if the competing writer has committed a valid configuration,
resolves access from that new state instead of denying. Configuration that is present but
invalid or incomplete never opens a claim window. The fail-closed rules around the claim
are owned by
[Layer 2 — application authentication](./application-authentication.md#bootstrap-claim-fresh-install).

**Change trigger:** if the unauthenticated first-claim risk becomes unacceptable, a
pre-shared bootstrap secret could gate the claim, or the claim could require an explicit
out-of-band confirmation before granting admin.

### No self-membership verification when saving the auth group email

An administrator can save an `authGroupEmail` for a group they are not themselves a
member of, locking themselves (and everyone) out of the UI. The value is compulsory once
set — it cannot be cleared through the UI or the backend write path — so the lockout is
only recoverable by hand-editing Script Properties.

**Why accepted:** the self-membership check adds complexity and the lockout is
recoverable. The compulsory-once-set rule is itself a security
feature: it prevents accidental removal of the gate by a later misconfiguration.

**Change trigger:** a guard that verifies the caller's own membership before persisting the
group email would turn lockout from a recovery procedure into an impossibility.

### Most API methods are accessible to both `admin` and `user` roles

The auth layer resolves a role (`admin` or `user`); `getAuthenticationSettings` and
`setAuthenticationSettings` are admitted only for admins. Every other allowlisted method is
available to any authorised caller, with no role-based filtering.

**Why accepted:** roles are resolved and audited on every call. The two authentication-management
endpoints are admin-only; the remaining methods do not filter by role.

**Change trigger:** see "Role-based method filtering" under Future direction below.

### The Script Properties provider relies on manual seeding

In `scriptProperties` mode the authorised user list lives entirely in Script Properties
(`authUsers`, a JSON-encoded array) with no discovery mechanism such as a Google Group
directory. The first admin is established either by the fresh-install bootstrap claim
([First interactive caller claims admin on a fresh install](#first-interactive-caller-claims-admin-on-a-fresh-install))
or by an administrator persisting a valid `authUsers` list through `setAuthenticationSettings`;
when the UI is unreachable, the list can only be seeded or repaired by hand-editing Script
Properties. A malformed seed — invalid JSON, a list that parses but contains zero admins, or a
missing/invalid `authRevision` — is rejected by the strict resolver
(`validateAuthStateStrict_`) and surfaces as a `brokenConfig` denial (an error-level audit),
not as a partially granted access.

**Why accepted:** removing the Google Groups dependency is the whole point of the provider; it
supports domains and cohorts that cannot be modelled as a single Workspace group and avoids a
`GroupsApp` round-trip on every call. The strict resolver is the safety net: a half-written or
corrupt seed can never grant access, and the recovery path (correct the Script Properties value
or clear the config blob to re-bootstrap) is well defined.

**Change trigger:** a guided admin-recovery UI (for example a verified out-of-band token or a
script-property repair wizard) would remove the need to hand-edit Script Properties.

### The apiAuth transport and the dispatcher auth gate form one locked contract

The `apiAuth.js` request/response shapes and the dispatcher's admin gate form one locked
contract. Request validation and debug logging precede `AuthService.checkAccess`; the two
admin-required methods bypass the provider cache, and the dispatcher checks the returned
`admin` role before the allowlist lookup. `_runAdmissionPhase` then handles locking and
request tracking. If either surface changes without the other, clients can send or receive
mismatched shapes and the auth gate can admit or deny incorrectly.

The backend-configuration `.strict()` schemas are a second coupling: `getBackendConfig`
emits no auth fields, and the frontend schemas accept only their declared fields. The read
contract requires the backend and frontend to agree on the emitted shape.

**Why accepted:** the builder emits one `build/gas` bundle containing the backend and
frontend, so the documented deployment keeps the transport handlers, dispatcher auth gate
and frontend schemas aligned.

**Change trigger:** a staged or canary deployment path would require a negotiated schema
version so mismatched surfaces fail safe.

## Future direction

- **Role-based method filtering.** Methods in `ALLOWLISTED_METHOD_HANDLERS` will
  declare which roles may call them, using an allow-list approach: a method is closed to
  all roles unless explicitly granted. Denials reuse the `FORBIDDEN` error code.
- **Self-membership verification guard.** Prevent the admin-lockout scenario in
  [No self-membership verification when saving the auth group email](#no-self-membership-verification-when-saving-the-auth-group-email)
  by verifying the caller's own membership before persisting `authGroupEmail`.
- **Admin UI for group membership.** Group membership management currently lives in the
  Google Groups admin console; a frontend management surface is possible once role-based
  filtering lands.

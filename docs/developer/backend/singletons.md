# Singleton Pattern Guide

All backend singletons extend `BaseSingleton` (`src/backend/00_BaseSingleton.js`) and are accessed through `Class.getInstance()`, never constructed directly.

## BaseSingleton contract

`BaseSingleton` provides:

- `static getInstance()` — returns the shared instance, creating it on first call through `static _createInstance()`.
- `static _createInstance()` — factory hook; the default calls `new this(true)`, passing `isSingletonCreator = true`. Subclasses override it only when they need special construction wiring.
- `static resetForTests()` — clears `_instance` so the next `getInstance()` creates a fresh instance.
- `static _maybeFreeze(instance)` — checks `this.FREEZE_AFTER_INIT` on the static receiver and freezes the supplied instance when enabled. The initialisation-method call to `_maybeFreeze(this)` is required only for subclasses that enable the flag.
  `DbManager` conditionally calls `this.constructor._maybeFreeze(this)`, so `this` is `DbManager` when the flag is checked; `ProgressTracker` calls `BaseSingleton._maybeFreeze(this)`, so `this` is `BaseSingleton`. The `ProgressTracker` class comment states that it does not set `FREEZE_AFTER_INIT`.
  `ConfigurationManager.ensureInitialized()` has no `_maybeFreeze` call, and `ApiDispatcher` has neither `ensureInitialized()` nor `_maybeFreeze`.

## Constructor guards

Subclasses take an `isSingletonCreator` constructor flag. The guard varies by class:

- `AuthService` throws when the flag is false, rejecting direct construction at runtime.
- `ProgressTracker` self-registers: it assigns `ProgressTracker._instance = this` when no instance exists, without throwing.
- `DbManager` returns early only when `!isSingletonCreator && this.constructor._instance`, then self-registers when `this.constructor._instance` is absent; `ABLogger` applies the equivalent guard with `!isSingletonCreator && ABLogger._instance` and self-registers through `ABLogger._instance`.
- `ConfigurationManager` does neither; it relies on `BaseSingleton._createInstance()` passing the flag.

No class returns an existing instance from its constructor. Do not add that pattern.

Constructors do light initialisation only; heavy work (Drive, PropertiesService, Classroom access) belongs in the class's initialisation method. `ConfigurationManager` and `ProgressTracker` implement `ensureInitialized()` with a `this._initialized` guard so lazy setup runs once. `DbManager` instead exposes `ensureInitialised()` and explicitly calls `this.constructor._maybeFreeze(this)` after initialisation. When `FREEZE_AFTER_INIT` is enabled, subclasses must call `_maybeFreeze(this)` from their initialisation method.

## Singleton inventory

| Class                  | Path                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| `ApiDispatcher`        | `src/backend/z_Api/z_apiHandler.js`                                |
| `AuthService`          | `src/backend/Utils/AuthService.js`                                 |
| `ABLogger`             | `src/backend/Utils/ABLogger.js`                                    |
| `ConfigurationManager` | `src/backend/ConfigurationManager/98_ConfigurationManagerClass.js` |
| `DbManager`            | `src/backend/DbManager/DbManager.js`                               |
| `ProgressTracker`      | `src/backend/Utils/ProgressTracker.js`                             |

## Testing

- Call `Class.resetForTests()` in test cleanup to clear `_instance`.
- For classes implementing `ensureInitialized()`, clear state bound after initialisation in `resetForTests()` alongside `_instance` and do not set `FREEZE_AFTER_INIT` for that state (for example `ProgressTracker`'s active run ID).
- `tests/singletons/SingletonTestHarness.js` provides GAS mocks and call tracking (`wasDriveAccessed()`, `wasPropertiesServiceAccessed()`, `getConstructorCallCount()`, `getInitializationCallCount()`). See [backend-testing.md](backend-testing.md) for harness rules.

## AuthService and CacheManager

### AuthService

- Owning path: `src/backend/Utils/AuthService.js`
- Extends `BaseSingleton`.
- Contract: `checkAccess({ bypassCache?, neverClaim?, method? })` returning `{ allowed, role? }`. The singleton owns the access decision: it resolves the caller's identity, delegates the membership decision to the configured provider, and delivers the resulting role. Behaviour is documented in [application-authentication.md](../security/application-authentication.md); the cached entry contract in [auth-cache.md](../data-shapes/auth-cache.md).

### CacheManager generic methods

`CacheManager` is a plain class, not a `BaseSingleton` subclass; the frontend reaches it through the request managers that own it.

- Owning path: `src/backend/RequestHandlers/CacheManager.js`
- Exposes generic `get(key)`, `put(key, value, ttlSeconds)` and `remove(key)` methods. Generic methods handle JSON serialisation/deserialisation internally; `put()` requires an explicit TTL (no default — the AuthService passes its 6-hour TTL at the call site). Removal failures are logged and `remove(key)` does not throw, like every other method. The constructor takes the cache client it wraps, defaulting to the script cache. Logging uses `ABLogger`.

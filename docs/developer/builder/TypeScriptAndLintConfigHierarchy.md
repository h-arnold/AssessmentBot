# TypeScript and ESLint Configuration Hierarchy

This project uses a shared configuration tree so TypeScript and linting standards remain consistent across frontend and builder code, while still allowing environment-specific settings.

## Why this exists

- Keep one source of truth for strictness and quality standards.
- Avoid drift between frontend and builder defaults.
- Isolate runtime-specific settings (browser vs Node.js) to leaf configs.

## Why this structure is intentional

- One neutral root base keeps shared standards in a single place.
- Leaf configs stay explicit about runtime behaviour (frontend app, frontend Node tooling, builder Node CLI).
- This avoids hidden coupling where one runtime config accidentally becomes the parent for another runtime.
- A frontend-only intermediate base could remove a small amount of duplication, but adds another inheritance layer with limited practical benefit at current project size.

## TypeScript hierarchy

### 1) Single global base

- [`tsconfig.base.json`](../../../tsconfig.base.json) defines the shared language and safety defaults used everywhere.

### 2) Component leaf configs

Each leaf extends the shared base and adds its runtime settings; the linked config file is the source for its contents.

- [`src/frontend/tsconfig.app.json`](../../../src/frontend/tsconfig.app.json) — frontend app compilation.
- [`src/frontend/tsconfig.node.json`](../../../src/frontend/tsconfig.node.json) — frontend Node tooling; type-checks `vite.config.ts` and `playwright.config.ts`.
- [`src/frontend/tsconfig.e2e.json`](../../../src/frontend/tsconfig.e2e.json) — E2E compilation, with the `playwright/test` types and the frontend path aliases.
- [`scripts/builder/tsconfig.json`](../../../scripts/builder/tsconfig.json) — builder CLI compilation. Maps `#builder/*` to builder source for compilation; `scripts/builder/package.json` maps the same package import to emitted `dist/*` for Node runtime execution, and the builder Vitest config resolves it to source during tests.
- [`scripts/builder/tsconfig.vitest.json`](../../../scripts/builder/tsconfig.vitest.json) — type-checks the builder Vitest config (`vitest.config.ts`); `noEmit`.
- [`scripts/synthetic-test-data/tsconfig.json`](../../../scripts/synthetic-test-data/tsconfig.json) — type-checks the synthetic TypeScript suites and generator JavaScript; `noEmit`.
- [`.opencode/tsconfig.json`](../../../.opencode/tsconfig.json) — lint-only project (`noEmit`) backing the type-aware ESLint rules for the OpenCode plugin tree (`.opencode/plugins/**/*.ts`).

### 3) Module-resolution aliases

Two alias families resolve non-relative module specifiers:

- **Bundler aliases** (`@…`), declared as TypeScript `paths` and Vite `resolve.alias`, for frontend code.
- **Node package imports** (`#…`), declared in a `package.json` `imports` map, for Node-side code (backend tests, synthetic tooling, builder).

| Alias               | Resolves to                                 | Declared in                                                                                                    | Used by                                       |
| ------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `@/*`               | `src/frontend/src/*`                        | `tsconfig.app.json`, `tsconfig.e2e.json`, `vite.config.ts`, root `vitest.config.js`, synthetic `tsconfig.json` | app source, specs, E2E tests, synthetic tests |
| `@synthetic/*`      | `tests/__mocks__/data/synthetic-analysis/*` | `tsconfig.app.json`, `tsconfig.e2e.json`, `vite.config.ts`, root `vitest.config.js`, synthetic `tsconfig.json` | specs, E2E helpers, synthetic tests           |
| `#backend/*`        | `src/backend/*`                             | root `package.json` `imports`                                                                                  | backend tests                                 |
| `#synthetic/*`      | `tests/__mocks__/data/synthetic-analysis/*` | root `package.json` `imports`                                                                                  | fixture corpus (no consumer yet)              |
| `#synthetic-data/*` | `scripts/synthetic-test-data/*`             | root `package.json` `imports`                                                                                  | synthetic tests                               |
| `#test-helpers/*`   | `tests/helpers/*`                           | root `package.json` `imports`                                                                                  | backend tests, synthetic tooling              |
| `#builder/*`        | `scripts/builder/dist/*` (Node runtime)     | `scripts/builder/package.json` `imports`                                                                       | builder runtime code                          |
| `#builder/*`        | `scripts/builder/src/*` (compile and test)  | `scripts/builder/tsconfig.json` `paths`, `scripts/builder/vitest.config.ts`                                    | builder source and specs                      |

The frontend aliases are declared in the places that must stay in step:

- `src/frontend/tsconfig.app.json` (`compilerOptions.paths`) — app and Vitest spec compilation.
- `src/frontend/tsconfig.e2e.json` (`compilerOptions.paths`) — E2E compilation.
- `src/frontend/vite.config.ts` (`resolve.alias`, built with `fileURLToPath(new URL(...))`) — runtime resolution for the Vite dev server and Vitest.
- `vitest.config.js` (`resolve.alias`, at the repository root) — runtime resolution for the Node-side test projects that import frontend source.
- `scripts/synthetic-test-data/tsconfig.json` (`compilerOptions.paths`) — type-checking the synthetic suites that import frontend contracts.

`@synthetic/*` resolves outside the frontend package (the repository-root `tests/` tree), so Vite's `server.fs.allow: ['../..']` also permits `?raw` reads of those fixtures from specs.

`playwright.config.ts` sets `tsconfig: './tsconfig.e2e.json'`, so Playwright compiles `e2e-tests` under the E2E-specific options above — the `playwright/test` types and this alias map — rather than the app config. Without that option, Playwright falls back to the nearest `tsconfig.json` (`src/frontend/tsconfig.json`), which declares no `paths`.

Node package imports resolve without extension or directory-index guessing, so `#…` specifiers must name the concrete file (for example `#backend/Models/ABClass.js`). Bundler aliases are extensionless because Vite and TypeScript resolve them.

The alias convention for choosing between relative and alias imports is defined in the root `AGENTS.md` (Prime Directives → Coding Principles). Production backend GAS scripts remain module-free: their files are concatenated, so these Node package aliases apply to tests only.

## ESLint hierarchy

### 1) Shared TypeScript rule base

- `config/eslint/ts-base-rules.cjs`
- Contains cross-component TypeScript lint standards:
  - `eslint-plugin-security` recommended rules promoted to `error` severity
  - Complexity limit
  - JSDoc requirement baseline
  - Magic number policy
  - Consistent type imports

### 2) Shared Unicorn preference module

- `config/eslint/unicorn-preference-rules.cjs`
- Holds the Unicorn preference rules shared by the backend and frontend configs so the two cannot drift. The frontend config (`src/frontend/eslint.config.js`) and the backend root config (`eslint.config.js`) import these maps instead of restating the rules.
- Exports two maps, preserving the original frontend scoping:
  - `unicornPreferenceRules` — general shared preferences, applied to backend source and, in the frontend config, unscoped across all frontend files.
  - `crossRuntimeUnicornPreferenceRules` — the four cross-runtime preferences (`catch-error-name`, `no-null`, `no-keyword-prefix`, `filename-case`), applied to backend source and to frontend TypeScript/TSX files only.
- `unicorn/try-complexity` is currently disabled in `unicornPreferenceRules`: its default limit of one `try` block per function conflicts with the existing error-handling approach.
- Keeps each rule's rationale, caveats and issue links beside the rule it explains.
- Runtime-specific and file-scoped overrides stay local to their leaf config; only preferences shared across runtimes live here.
- Parameter defaults outside constructors are permitted only where the shared ESLint configs explicitly exempt a site from `unicorn/prefer-default-parameters`. The exempted set is the file-scoped overrides in `eslint.config.js` and `src/frontend/eslint.config.js`; those sites keep their existing null, undefined and empty-value behaviour. This is a scoped exception to constructor-owned defaults (root [`AGENTS.md` coding principles](../../../AGENTS.md#21-coding-principles)).

### 3) Component ESLint configs

Shared preferences and their rationales live in the [shared Unicorn preference module](#2-shared-unicorn-preference-module); each leaf config composes them and adds only its own overrides, with rationales beside the rules in the config file.

- `src/frontend/eslint.config.js`
  - Imports shared TS base rules.
  - Applies `unicorn.configs.all` as the frontend baseline.
  - Adds frontend-only rules/plugins (React hooks, Vite React refresh, browser globals).
  - Applies the shared Unicode hardening rules as errors for `src/**/*.{spec,test}.{ts,tsx}` (globs relative to `src/frontend`), with `require-unicode-regexp` suppressed in that block.
  - Disables `security/detect-object-injection` within the `**/*.{ts,tsx}` block; input sanitisation and validation at the trust boundaries are the preferred controls.
  - Uses targeted `unicorn/*` overrides only where current frontend conventions intentionally differ.
  - Disables `unicorn/prefer-default-parameters` only for `src/frontend/src/features/taskHeatmap/TaskPreviewCard.tsx`.
  - Disables `unicorn/no-array-front-mutation` only for `src/frontend/src/services/apiService.ts`.
- `scripts/builder/eslint.config.js`
  - Imports shared TS base rules.
  - Adds builder-only parser/project context for Node-side TypeScript files.
  - Also governs the OpenCode plugin tree (`.opencode/plugins/**`) via the lint-only `.opencode/tsconfig.json` project.
  - Keeps `security/detect-non-literal-fs-filename` disabled because builder path resolution is already constrained to repo-root-safe paths, plus a small explicit `security/detect-object-injection` allowlist for triaged false positives.
- `eslint.config.js` (repo root)
  - Covers backend JavaScript linting rules; frontend and builder TypeScript linting live in their own leaf configs above.
  - Applies shared `eslint-plugin-security` and Unicode hardening rules as errors for backend source.
  - Keeps `require-unicode-regexp` disabled for root `tests/**/*.js` and disables `security/detect-object-injection` backend-wide; validation and input sanitisation at the trust boundaries are the preferred controls.
  - Bans class field declarations, class static blocks and logical assignment operators in backend source via `no-restricted-syntax`, scoped to `src/backend/**` (Node-side test code is unaffected); see [GAS runtime constraints](#6-gas-runtime-constraints) for the parser constraint.
  - Disables `unicorn/prefer-private-class-fields`, `unicorn/prefer-class-fields` and `unicorn/class-reference-in-static-methods` for backend files only; the frontend config retains all three. Rationales sit beside the rules in `eslint.config.js`; see also the upstream [V8 runtime class limitations](https://developers.google.com/apps-script/guides/v8-runtime#class_limitations).
  - Disables `unicorn/no-undeclared-class-members` for `src/backend/AssignmentProcessor/Assignment/index.js` only; enforcement stays at `error` for all other backend classes.
  - Disables `unicorn/no-global-object-property-assignment` through a file-scoped override for the GAS export files listed in `eslint.config.js`; use that list rather than inline `eslint-disable` comments. The rule stays at `error` for every other backend file and for frontend files.
  - Disables `unicorn/prefer-default-parameters` only for `src/backend/Models/ABClass.js` and `src/backend/y_controllers/AssignmentDefinition/AssignmentDefinitionValidation.js`; enforcement remains enabled in other backend files.
- Two rules are handled outside the shared preference module: one deliberately left to the preset, one file-scoped override.
  - `unicorn/no-unnecessary-global-this` stays enabled in both runtimes through `unicorn.configs.all`, which both configs apply at `error`, so it is deliberately absent from the shared preference module and needs no override.
  - The frontend config disables `unicorn/no-top-level-side-effects` only for `src/frontend/eslint.config.js`, `src/frontend/playwright.config.ts`, `src/frontend/vite.config.ts` and `src/frontend/src/test/taskHeatmapPageMocks.ts`. Application modules and other files retain enforcement.

### 4) Shared import-path depth rule

- `config/eslint/import-path-rules.cjs`
  - Holds the canonical import-path depth rule and its plugin wrapper as one shared definition, implementing the root [`AGENTS.md` coding principles](../../../AGENTS.md#21-coding-principles) import-depth rule: relative imports may traverse at most one parent directory (`./x`, `../x`, `../sibling/x`); reaching two or more parents (`../../x`) must use a configured alias.
  - A custom rule is used because the core rules cannot express the policy across every specifier form: `no-restricted-imports` only inspects static ESM `import`/`export` and cannot cover CommonJS `require()` or the Vitest mock family. The custom rule covers static ESM imports/exports, dynamic `import()`, CommonJS `require()`, and the Vitest mock family (`vi.mock`, `vi.doMock`, `vi.unmock`, `vi.importActual`, `vi.importMock`, `vi.requireActual`) from one definition.
  - It is enabled in every enforced config: the frontend config (`src/frontend/eslint.config.js`), the Node-side `tests/**` scope in the root config, and the shared `nodeToolingRules` (builder source, `.opencode/plugins`, and the synthetic scripts).
  - It autofixes a flagged specifier to a canonical alias when the specifier resolves inside a configured alias target, preserving any `?raw` query suffix and the source quote style. It never invents an alias and never rewrites a specifier that no configured alias covers, so unresolved cases stay visible as errors. Node package-import aliases (`#…`) are emitted with the concrete file because Node resolves them without extension guessing.
  - The canonical alias registry (`pathAliases` in the same module) is the single source the configs compose, keeping the rule in step with the [Module-resolution aliases](#3-module-resolution-aliases) table.
  - The two frontend specs that read non-module assets with no canonical alias (`src/frontend/src/index.css.spec.ts`, `src/frontend/src/query/reactQueryFoundation.query.spec.tsx`) switch the rule off with a comment explaining why.

### 5) Synthetic test scope

`scripts/synthetic-test-data/**`, `tests/synthetic-analysis/**` and `tests/synthetic-analysis-stress/**` are Node ESM, not GAS runtime source, and they run under the root `eslint.config.js`. `npm run lint:synthetic` and `npm run lint:synthetic:check` select these scopes; see [Synthetic Test Data](../testing/synthetic-test-data.md) for the corpus workflow.

Three blocks cover the scope:

| Block                       | Files                                             | Rules                                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Synthetic scripts           | `scripts/synthetic-test-data/**/*.js`             | Shared `nodeToolingRules` (the builder Node-tooling set), parsed against `scripts/synthetic-test-data/tsconfig.json`.                                                                         |
| Synthetic suites (combined) | `tests/synthetic-analysis{,-stress}/**/*.{js,ts}` | Node-test baseline (Unicode security rules, `prefer-object-has-own`, `no-negated-condition`, `require-unicode-regexp` off), the full `sonarjs.configs.recommended` rule set, and `max-lines`. |
| Synthetic TypeScript specs  | `tests/synthetic-analysis{,-stress}/**/*.test.ts` | Restores `require-unicode-regexp: 'error'` for TypeScript specs.                                                                                                                              |

The combined block gives non-test helper modules in the suites a parser-bearing block and puts `.js` and `.test.ts` files under one rule regime. Its `sonarjs.configs.recommended` set is the same local recommended set the backend scope uses.

Three rule-specific override blocks cover five files. Each carries a config comment; do not widen them or replace them with inline disables:

| File                                                                                                                                                                                                                        | Rule                              | Reason                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `tests/synthetic-analysis/syntheticAssessmentCauseCatalogue.test.ts`                                                                                                                                                        | `sonarjs/no-empty-test-file`      | Cases are registered through `runCauseCatalogueMatrix`, which the rule cannot see; the matching Sonar issue is a false positive. |
| `tests/synthetic-analysis/syntheticAssessmentDefinitionSourceMatrices.js`, `tests/synthetic-analysis/syntheticAssessmentDeclaredTaskIdentity.test.ts`, `tests/synthetic-analysis/syntheticAssessmentSourceStateMatrices.js` | `sonarjs/assertions-in-tests`     | These suites assert through the shared `expectRule` helper, which the rule does not inspect.                                     |
| `tests/synthetic-analysis/syntheticIgnoreBoundary.test.ts`                                                                                                                                                                  | `sonarjs/no-os-command-from-path` | `spawnSync('git', …)` is the only portable way to verify `.gitignore` behaviour.                                                 |

### 6) GAS runtime constraints

The Apps Script script parser, not the V8 runtime, constrains backend source. It rejects class field declarations and logical assignment operators, so the root `eslint.config.js` bans both (see [Component ESLint configs](#3-component-eslint-configs)). Further constraints shape individual rules:

- `unicorn/prefer-smaller-scope` keeps the GAS script-global `LOCK_WAIT_WARN_THRESHOLD_MS` at program top level because `src/backend/z_Api/z_apiHandler.js` reads it at script-evaluation time, before any dispatcher instance exists.
- The declaration in `src/backend/z_Api/apiConstants.js` carries `/* exported LOCK_WAIT_WARN_THRESHOLD_MS */`, which tells scope analysis that an external GAS consumer uses the binding; elsewhere in backend source the convention is `/* global … */` on the consuming file. The documented GAS consumer is the API layer ([API layer](../backend/api-layer.md)).
- `unicorn/prefer-iterator-to-array` is satisfied by collecting ordered `Map` values or keys with `Map.forEach`, which the shared iteration-style preference permits. Native `Iterator.prototype.toArray()` is absent from the ES2024 lib typings the projects compile against, so `npm run typecheck:all` rejects it, and GAS support is unestablished. Do not add a library, polyfill, runtime fallback or Node wiring to satisfy it.

One backend API choice is **unverified in the Apps Script V8 runtime** and is explicitly accepted pending live testing:

- `Object.groupBy` in `src/backend/RequestHandlers/ImageManager.js` returns a **null-prototype** dictionary, so reserved keys such as `__proto__` and `constructor` become ordinary keys; normal Drive-ID string keys are unaffected. Node lint and tests do not establish Apps Script availability, and Google's V8 overview names neither this API nor a guaranteeing engine version.

Do not add feature detection, polyfills or runtime fallbacks to make these APIs work, and do not treat Node or browser results as evidence that Apps Script supports them. Do not describe these APIs as confirmed supported.

The Apps Script parser **rejects** logical assignment with `ParseError: Unexpected token =`, so the affected sites use an explicit falsy-check `if` instead. At `src/backend/ConfigurationManager/98_ConfigurationManagerClass.js`, `||=` and `??=` are not interchangeable: `||=` falls through on every falsy value, while `??=` falls through on `null` and `undefined` only (the differentiating inputs are `false`, `0` and `''`).

## Running lint and type checks

The `typescript` dependency drives type-aware ESLint parsing and services. Project compilation
uses the separate `@typescript/native` alias explicitly, so npm's `.bin/tsc` selection cannot
change the compiler; see `package.json` for the pinned versions.
The root builder compile script and frontend build script invoke
`node node_modules/@typescript/native/bin/tsc` (from their respective package roots).

### Aggregate type-check gate

`npm run typecheck:all` is the canonical full type gate. It type-checks every TypeScript project in
order and stops at the first failure:

| Project                       | Config                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| Builder source                | `scripts/builder/tsconfig.json` (via `npm run builder:compile`)                     |
| Builder Vitest tooling        | `scripts/builder/tsconfig.vitest.json`                                              |
| Frontend app and Node tooling | `src/frontend/tsconfig.json` (references `tsconfig.app.json`, `tsconfig.node.json`) |
| Frontend E2E                  | `src/frontend/tsconfig.e2e.json`                                                    |
| OpenCode plugins              | `.opencode/tsconfig.json`                                                           |
| Synthetic test TypeScript     | `scripts/synthetic-test-data/tsconfig.json`                                         |

`typecheck:all` is the type gate for:

- CI — the `Check all TypeScript projects` step in `.github/workflows/ci.yml`.
- The regression checker — check `typescript-compile-check` (`tool: "tsc"`, `run.script: "typecheck:all"`).
- `npm run run-all-checks`.
- The pre-commit hook (`.husky/pre-commit`).

**Playwright transpiles the E2E project; it does not type-check it.** `playwright.config.ts` points
Playwright at `tsconfig.e2e.json` so specs get its `playwright/test` types and path aliases, but
Playwright transpiles each spec without reporting type errors. The `tsc -b … tsconfig.e2e.json`
segment of `typecheck:all` is what type-checks `e2e-tests`.

For a manual frontend project type-check, run:

```bash
node src/frontend/node_modules/@typescript/native/bin/tsc -b src/frontend/tsconfig.json
```

For a manual builder project type-check, run:

```bash
npm run builder:compile
```

Run all lint checks across the codebase from repo root:

```bash
npm run lint        # every scope, fixing issues in place
npm run lint:check  # every scope, no file modification
```

The plain variants pass `--fix` and rewrite files. Use the `:check` variants when verifying rather than fixing. The backend, builder and synthetic `:check` variants enforce a zero-warning budget (`--max-warnings 0`); the frontend `:check` variant reports warnings without failing on them.

Run lint for a specific module:

- Backend GAS JavaScript:

```bash
npm run lint:backend
npm run lint:backend:check
```

- Frontend TypeScript/React:

```bash
npm run lint:frontend
npm run lint:frontend:check
```

- Builder TypeScript and OpenCode plugins:

```bash
npm run lint:builder
npm run lint:builder:check
```

- Synthetic test data (`scripts/synthetic-test-data`, `tests/synthetic-analysis`, `tests/synthetic-analysis-stress`):

```bash
npm run lint:synthetic
npm run lint:synthetic:check
```

The shared import-path depth rule applies to frontend source, builder source, `.opencode/plugins`, the synthetic scripts and the Node-side `tests/**` suites; production backend GAS source under `src/backend` is outside its scope. There is no separate discovery command.

## Change policy

When updating TypeScript or lint standards:

1. Update root shared base first (`tsconfig.base.json`, `config/eslint/ts-base-rules.cjs`, or `config/eslint/unicorn-preference-rules.cjs`) when the rule is intended to apply across components.
2. Update leaf config only for runtime- or component-specific behaviour.
3. Run affected validation commands:
   - `npm run typecheck:all`
   - `npm run build:production`
   - `npm run lint:builder:check`
   - `node src/frontend/node_modules/@typescript/native/bin/tsc -b src/frontend/tsconfig.json`
   - `npm run build:frontend`
   - `npm run lint:frontend:check`

If a proposed change does not clearly belong to a specific runtime, prefer placing it in a shared root config.

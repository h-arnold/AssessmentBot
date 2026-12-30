# Builder Script

This document covers the TypeScript builder pipeline in `scripts/builder`.

## Usage guidance

### What the builder produces

The builder creates one deployable Google Apps Script output in `build/gas` by combining:

- Frontend output from `src/frontend`
- Backend runtime files from `src/backend`
- A namespaced JsonDbApp snapshot from `scripts/builder/vendor/jsondbapp`

### Prerequisites

Run from the repository root:

```bash
npm install
```

Make sure these inputs exist:

- `src/frontend`
- `src/backend`
- `scripts/builder/builder.config.json`

### Commands

Use the builder commands from the root `package.json`:

```bash
# Full validation pipeline (lint:check + test:coverage + coverage:patch + typecheck:all + production build; see package.json)
npm run run-all-checks

# Production build only (compiles builder, runs gas-bundle in production mode)
npm run build:production

# Fast development builder routine (compiles builder, runs gas-bundle in dev mode)
npm run build:dev
```

Useful supporting commands:

```bash
# Builder lint checks (verifies without modifying files)
npm run lint:builder:check

# Builder unit tests
npm run test:builder

# Regression checker CLI
npm run regression-checker -- [sessionId]
```

For full regression-checker configuration, report interpretation, compatibility rules, and troubleshooting, use [Regression Checker How-To](./regression-checker-how-to.md).

### Coverage requirement

Builder unit tests must meet the coverage policy in [Coverage policy](../testing/testing-policy.md#coverage-policy). The thresholds are enforced in `scripts/builder/vitest.config.ts` and checked via `npm run test:builder:coverage`.

### Typical local workflow

1. `npm run build:production` (or `npm run build:dev` during frontend debugging)
2. Inspect `build/gas`
3. Deploy with your normal clasp workflow

### Output directories

- `build/frontend`: Raw Vite output used as an intermediate artefact.
- `build/work`: Reserved temporary workspace directory.
- `build/gas`: Final clasp-ready output.

Expected core files in `build/gas`:

- `appsscript.json`
- `JsonDbApp.inlined.js`
- `UI/ReactApp.html`

### Configuration

Builder configuration lives in [`scripts/builder/builder.config.json`](../../../scripts/builder/builder.config.json).

Notes:

- Paths must resolve inside the repository root.
- `buildDir` is fully removed and recreated during preflight.
- If `build/gas/.clasp.json` exists before preflight, it is preserved and restored after directory recreation.
- `builder.config.json` is the authoritative JsonDbApp inclusion allowlist for the committed vendored subset.
- `scripts/builder/src/config.zod.ts` owns JSON shape and JsonDb path-schema validation, and the builder config types are inferred from that schema. `resolveBuildDir`, `resolveSourceDir` and `resolveBuilderPaths` in `scripts/builder/src/config.ts` own directory containment and path resolution.
- `jsonDbApp.sourceFiles` is sorted deterministically before inlining.
- `jsonDbApp.publicExports` controls what is exposed on `JsonDbApp`.
- The committed vendored snapshot in `scripts/builder/vendor/jsondbapp` is the source of truth; Stage 6 validates it locally and never downloads or extracts releases at runtime. See [Vendoring](../backend/Vendoring.md) for how that snapshot is managed.
- The vendored upstream logger implementation at `scripts/builder/vendor/jsondbapp/src/01_utils/JDbLogger.js` intentionally retains `console.error`, `console.warn`, and `console.log` for upstream/runtime parity. This is a narrow exception for that vendored file only, not a general precedent for active project code.

### Failure behaviour

The builder fails fast with stage-specific messages. Stage IDs map directly to pipeline modules:

- `preflight-clean`
- `frontend-install-deps`
- `frontend-build`
- `frontend-htmlservice-transform`
- `backend-copy`
- `resolve-jsondb-source`
- `jsondb-inline-namespace`
- `merge-manifest`
- `materialise-output`
- `validate-output`

## How it works

The entrypoint is `scripts/builder/src/build-gas-bundle.ts`. It resolves config and runs ten stages in order.

### Stage 1: Preflight clean

- Validates required input directories/files.
- Removes `buildDir`.
- Recreates deterministic directories:
  - `build`
  - `build/frontend`
  - `build/work`
  - `build/gas`
  - `build/gas/UI`

### Stage 2: Frontend dependency check and install

- Verifies frontend dependencies with:
  - `npm --prefix <frontendDir> ls --depth=0`
- If verification fails, runs:
  - `npm --prefix <frontendDir> ci --no-audit --no-fund`
- Fails with stage-aware diagnostics if dependency installation fails.

### Stage 3: Frontend build

- Runs:
  - `npm --prefix <frontendDir> run build -- --base=./ --outDir <buildFrontendDir> --emptyOutDir`
- Accepts a `FrontendBuildMode` parameter (`production` or `dev`):
  - In **dev mode**, the builder also sets `NODE_ENV=development` and appends `--mode=development --minify=false` to the Vite build args for faster iteration.
  - In **production mode** (the default), no additional flags are added.
- Requires `build/frontend/index.html` to exist after build completes.
- Captures chunk and warning metadata from command output.

### Stage 4: HtmlService transform

- Reads `build/frontend/index.html`.
- Replaces stylesheet `<link ... href="...">` tags with inline `<style>` blocks.
- Replaces local `<script type="module" src="..."></script>` references with inline `<script>` blocks, removing only `src` and preserving remaining attributes (including `type="module"`).
- Writes final HtmlService template to `build/gas/UI/ReactApp.html`.
- Handles module script attributes in quoted or unquoted form, and supports either `src`/`type` attribute order.
- Fails the build when the transformed HTML still contains any of these:
  - A `/assets/` reference anywhere in the HTML.
  - A `src` or `href` attribute (quoted or unquoted) whose value starts with `assets/`, `./assets/`, `../assets/` or `/assets/`.
  - A `<script type="module">` tag that still carries a `src` attribute.

**Frontend authoring constraint:** keep `index.html` stylesheet and module-script wiring as local references produced by the Vite build, because Stage 4 replaces them with inline blocks. These checks are pattern-based, not a general external-asset detector: a reference outside the listed forms, such as an unquoted non-module `<img src=https://cdn.example/x.png>`, passes both Stage 4 and Stage 10.

### Stage 5: Backend copy

- Recursively copies runtime `.js` files from `src/backend` to `build/gas`.
- Preserves relative directory structure.
- Wraps per-file destination-directory creation and copy failures in `BuildStageError` with `backend-copy` stage context and path detail.
- Excludes non-runtime noise:
  - `*.test.*`
  - `*.spec.*`
  - `.map`
  - `~`, `.tmp`, `.temp` suffixed files

### Stage 6: Resolve JsonDb source

- Validates the committed vendored snapshot rooted at `scripts/builder/vendor/jsondbapp`.
- Verifies `appsscript.json` exists and every configured `jsonDbApp.sourceFiles` entry resolves inside that snapshot.
- Rejects placeholder vendored content before Stage 7 begins.
- Leaves `BuilderPaths` pointed at the committed vendored snapshot; no runtime download, archive extraction, or file auto-discovery occurs here.

### Stage 7: Inline JsonDb namespace

- Resolves ordered JsonDb source files by sorting `jsonDbApp.sourceFiles` alphabetically via `localeCompare` for deterministic concatenation order.
- Validates that every configured `jsonDbApp.publicExports` entry maps to an actual top-level declaration in the concatenated source before proceeding.
- De-duplicates and preserves configured export order (from `jsonDbApp.publicExports`).
- Concatenates the ordered source files and wraps them in an IIFE namespace:

```javascript
const JsonDbApp = (function () {
  // inlined JsonDb source
  return {
    loadDatabase,
    createAndInitialiseDatabase,
  };
})();
```

- Writes `build/gas/JsonDbApp.inlined.js`.
- Keeps JsonDb internals out of global scope except `JsonDbApp`.

### Stage 8: Merge manifest

- Reads:
  - backend manifest (`src/backend/appsscript.json`)
  - JsonDb snapshot manifest (`scripts/builder/vendor/jsondbapp/appsscript.json`)
- Uses backend manifest as the base object.
- Merges and de-duplicates:
  - `oauthScopes` (sorted)
  - `dependencies.enabledAdvancedServices` by `serviceId` (backend version wins on collisions)
- Sorts keys recursively for deterministic output.
- Writes merged `build/gas/appsscript.json`.

### Stage 9: Materialise output

- Scans final `build/gas` tree.
- Verifies required layout files exist.
- Verifies no temporary `work` or `frontend` directories leaked under `build/gas`.
- Emits summary metadata (`fileCount`, `totalBytes`).

### Stage 10: Validate output

- Re-validates required files.
- Checks manifest sanity:
  - Valid JSON
  - Non-empty `oauthScopes`
  - No duplicate scopes
  - No duplicate advanced services by `serviceId`
- Checks UI HTML for quoted `src=`/`href=` references (no whitespace around `=`) whose values start with `http://`, `https://`, `/assets/`, `./assets/` or `assets/`.
- Normalises reported relative paths to forward-slash form across Windows and POSIX runs.
- Scans JavaScript top-level declarations and fails on duplicate protected globals:
  - `Validate`
  - `JsonDbApp`
- Scans the emitted JavaScript for the specific constructs the Apps Script script parser rejects, and fails the build when it finds any:
  - Class field declarations (instance, static and `#private`)
  - Class static initialisation blocks
  - Logical assignment operators (`||=`, `&&=`, `??=`)
  - Findings are reported as `<construct> at <relative path>:<line>`
- The scan recognises only these construct families; it is not a complete Apps Script parser compatibility check, so other parser-incompatible syntax can still reach deployment. Extending the guarantee requires an implementation change.
- The syntax scan runs against the emitted `build/gas` artefact rather than the source tree, so vendored code that no lint scope covers is checked too.
- Emits artefact sizes and SHA-256 checksums for determinism tracking.

### Error model and determinism

- Stage failures throw `BuildStageError` with stage context.
- Command failures from spawned processes are wrapped with diagnostics.
- Successful builds log deterministic checksums for:
  - `appsscript.json`
  - `JsonDbApp.inlined.js`
  - `UI/ReactApp.html`

## Builder mode and logging boundaries

The builder exposes two workflows:

- `npm run build:production` (production-oriented)
- `npm run build:dev` (fast developer feedback loop)

Treat these modes as diagnostics controls, not separate runtime contracts.

### What should differ by mode

- **Developer mode (`build:dev`)**
  - Higher diagnostic verbosity is acceptable.
  - Frontend debug logs can be enabled for local troubleshooting.
  - Builder step summaries should still stay deterministic and structured.

- **Production mode (`build:production`)**
  - Keep logs concise and operationally useful.
  - Avoid noisy debug-level browser logs by default.
  - Keep stack-trace-heavy client diagnostics disabled by default.
  - Preserve the same user-facing error behaviour and copy as dev mode.

### What must not differ by mode

- API envelope contracts (`ok`, `requestId`, `error.code`, `error.message`, `isRetriable`).
- Error-mapping semantics from transport failures to user-facing UI states.
- Build failure signalling (non-zero exit code and stage-aware failure output).

### Practical boundary guidance

1. Keep builder logs focused on pipeline stages, artefact outputs, and deterministic checksums.
2. Keep stage failures explicit and actionable, including stage identity and cause details.
3. Keep frontend developer diagnostics in frontend logger abstractions, not mixed into builder pipeline messages.
4. Keep user-facing message copy stable across build modes.
5. Never log sensitive values (tokens, secrets, personal data) in either mode.
6. Preserve stream discipline: routine build progress to stdout, failure diagnostics to stderr.

For frontend implementation details, see [frontend logging and error handling](../frontend/frontend-logging-and-error-handling.md).

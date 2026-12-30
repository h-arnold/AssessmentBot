# Regression Checker CLI Specification

## Operational contract ownership

The [Regression Checker How-To](./builder/regression-checker-how-to.md) owns configuration, execution flows, session resolution, report formats, artefact layout and exit codes. This specification records the CLI's purpose, non-goals and derived comparison semantics.

## Purpose

This document defines the behaviour of the config-driven regression checker CLI, which captures tool-native structured outputs, stores baseline runs by session and compares follow-up runs to detect regressions. The CLI:

- runs configured checks for supported tools without changing human-oriented npm scripts
- stores a baseline report for a given session identifier
- runs follow-up comparisons for the same session identifier
- produces a fixed-structure summary header suitable for LLM-first reading before full details
- supports hook-friendly non-zero exit codes when regressions are detected

## Non-goals

The CLI does not:

- normalise all tool outputs into one universal canonical schema
- execute arbitrary shell commands outside supported tool families
- replace existing human-readable developer workflows

## Derived comparison semantics

### Derived summaries (per tool)

`eslint`:

- counts: errors, warnings
- finding fingerprints: `ruleId|filePath|line|column|message`

`vitest` / `playwright`:

- counts: total, passed, failed, skipped
- failure fingerprints: `file|suite|testName`

`tsc`:

- counts: diagnostics total
- diagnostic fingerprints: `code|filePath|line|column|message`

### Comparison categories

- Derived summaries for `vitest` / `playwright`:
  - `regressions`: current `failed` with baseline `passed`, `skipped` or absent; current `skipped` with baseline `passed`, `failed` or absent.
  - `new-failures`: `passed` -> `failed` only. A newly introduced failing test or `skipped` -> `failed` is a regression but not a new failure.
  - `fixes`: baseline `failed` counts when current is `passed`, `skipped` or absent; baseline `skipped` counts when current is `passed`.
- Derived summaries for `eslint` / `tsc`:
  - `regressions`: newly appearing fingerprints (ESLint warnings and errors).
  - `new-failures`: always empty.
  - `fixes`: baseline fingerprints absent from current.
- Runtime/execution errors: any check execution/runtime error counts as a regression.

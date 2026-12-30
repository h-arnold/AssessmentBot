# Testing Policy

This document sets out what Assessment Bot tests, at which layer, and how much coverage is enough. The main rule: one behaviour has one test of record, at the lowest layer that can express it.

## Purpose and principles

Tests exist to catch defects, not to raise a number. A test that cannot fail when its behaviour breaks is worse than no test, because it suggests protection that does not exist.

- Prefer a few tests that pin real behaviour over many that restate the implementation.
- Test observable behaviour and contracts, not private structure.
- Derive expectations independently of the code under test.
- Delete a test when its behaviour no longer exists; do not keep it for the count.

## Test levels and the test of record

| Level               | Runtime              | Use for                                                         |
| ------------------- | -------------------- | --------------------------------------------------------------- |
| Backend unit        | Vitest, Node         | Models, services, pure logic and validation                     |
| Backend integration | Vitest, Node         | Controller, dispatcher and persistence wiring across real seams |
| Builder unit        | Vitest, Node         | Build stages, manifest merging and output validation            |
| Frontend unit       | Vitest, happy-dom    | Hooks, services, mapping and component decisions                |
| End-to-end          | Playwright, Chromium | Critical journeys and browser-only behaviour                    |

One behaviour has exactly one test of record, at the lowest layer that can express it.

A higher-layer test must assert something the lower layer cannot: integration wiring across real boundaries, or behaviour that only a real browser produces. If a Playwright test repeats an assertion that a Vitest test already makes, the duplicate is redundant. Keep the lower-layer test and delete the copy, unless the higher layer adds a distinct assertion.

## What must be tested

- **Scoring and analysis maths**, with an independent oracle: a raw-data calculation or a hand-computed fixture, never the production formula restated.
- **Persistence round-trips**, including backward compatibility with stored shapes written by earlier versions.
- **Auth and authorisation**, including exposure boundaries: what a non-member can see and call.
- **Transport envelopes and error mapping**, including failure identity, code and retryability.
- **Concurrency, race and cancellation state machines**, using explicit promise gates rather than sleeps.
- **Every fixed bug**: one regression test at the lowest layer that reproduces it.
- **Data-shape contracts at real boundaries**: parse, serialise and reject malformed input.

## What must not be tested

- Framework or library behaviour.
- Trivial getters, setters, constants or static configuration.
- Pass-through wrappers with no mapping.
- Exact DOM structure, class names or copy text, unless the assertion is about an accessible name.
- Mock interactions as the sole assertion.
- Generated artefacts, vendored code or type declarations.
- The same contract at multiple layers.
- Private helpers, or branches that cannot occur.

## Coverage policy

Vitest enforces the project floors and critical per-file allowlists. `npm run coverage:patch` separately enforces patch coverage; update the relevant config or script in the same change when a floor changes.

| Tier | Scope                 | Requirement                                                                                                    | Enforced by                                                                                                                                          |
| ---- | --------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Project floor         | Frontend: 70% lines, functions, statements and branches. Backend, builder, synthetic and OpenCode plugins: 80% | Frontend: `src/frontend/vite.config.ts`; builder: `scripts/builder/vitest.config.ts`; backend, synthetic and plugins: root `vitest.config.js`        |
| 2    | Patch coverage        | At least 90% of changed production lines                                                                       | `npm run coverage:patch` on merged coverage JSON, separately from Vitest                                                                             |
| 3    | Per-file critical set | 90% per-file line coverage for the critical allowlist                                                          | Allowlists in `src/frontend/vite.config.ts`, root `vitest.config.js` (backend) and `scripts/builder/vitest.config.ts`; none for synthetic or plugins |

Tier 2 reads existing coverage output: run the coverage scopes first (`npm run test:coverage` or the affected scope commands), then `npm run coverage:patch`.

The floors are static and raised deliberately when the project comfortably exceeds them. Patch coverage prevents a decline between reviews. There is no auto-updating ratchet.

## E2E policy

The table lists the critical journeys Playwright must cover. Other Playwright specs are allowed only for the browser-only assertions in the rule below.

| Critical journey                            | Spec                                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Auth gate                                   | `src/frontend/e2e-tests/auth-status.spec.ts`                                                                  |
| Assess-task picker and modal states         | `src/frontend/e2e-tests/classes-page-assess-task/classes-page-assess-task.spec.ts`                            |
| Create or link a definition and start a run | `src/frontend/e2e-tests/classes-page-assess-task/classes-page-assess-task.create.spec.ts` and `.link.spec.ts` |
| View class results/heatmap happy path       | `src/frontend/e2e-tests/task-heatmap.spec.ts`                                                                 |
| One classes-management happy path           | `src/frontend/e2e-tests/classes-crud-bulk-core.spec.ts` (bulk create and set-active)                          |
| Settings save                               | `src/frontend/e2e-tests/settings-backend-save.spec.ts`                                                        |

Add a Playwright test only when the assertion needs a real browser: measured layout, native focus, tooltip or navigation, real event ordering, motion, or cross-page runtime integration. Everything else belongs in Vitest.

An E2E test for a bug is justified only when the bug is browser-specific and cannot be reproduced in happy-dom. Otherwise add the regression test at the lowest layer that reproduces it.

One E2E journey may cover multiple interactions. E2E must not duplicate a Vitest matrix: extend the unit suite for an interaction matrix, and add an E2E case only for the assertion that needs the browser.

## Flaky tests

Known flaky tests do not block feature development. The [Known Flaky Tests catalogue](../known-flaky-tests.md) records their patterns and current mitigations.

## Vacuous tests

A test is vacuous if it still passes when the behaviour it names is removed, stubbed or broken.

Treat these patterns as vacuous:

- **Mock-interaction-only assertion**: checks that a mock was called, with no outcome.
- **Production formula as oracle**: the test re-implements the calculation it is meant to verify.
- **Unreviewed whole-page snapshot**: pins markup drift instead of behaviour.
- **Parameterised rows that type-check but never execute**.
- **Truthy or "does not throw" only**: no assertion about the result.
- **Dead defensive branch**: exercises a path that cannot occur.
- **Duplicated lower-layer assertion**: repeats a contract already owned below.
- **Always passes regardless of input**.

Pinned corpus-derived literals, counts and key lists are **brittle and regeneration-coupled**, not vacuous: they can break on regeneration without signalling a defect. Follow the [independent-oracle rule](synthetic-test-data.md#writing-tests-against-the-regenerated-corpus) for tests that consume regenerated corpus data.

Replace a vacuous test with one that fails for a concrete defect, or delete it.

## Review questions

Ask these of every new or changed test:

1. If I delete the implementation, does this test fail?
2. What concrete defect would it catch?
3. Is this the lowest layer that can catch it?

Rewrite or delete the test if it survives removal of the behaviour, if no concrete defect can be named, or if a lower layer can catch the defect.

## Optional quality spot-check

Mutation testing (for example Stryker) on critical modules is an optional periodic check, not a CI gate. Use it to find assertions that survive plausible mutations; do not block a change on a mutation score.

## Related documentation

- [Frontend Testing](../frontend/frontend-testing.md)
- [Frontend Playwright E2E](../frontend/frontend-playwright-e2e.md)
- [Backend Testing](../backend/backend-testing.md)
- [Synthetic Test Data](synthetic-test-data.md)

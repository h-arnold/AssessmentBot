# ADR-001: Adopt yearGroupKey-only with Controller-Resolution Pattern

## Context

Assignment definition creation crosses transport, controller and persisted-model boundaries. Without one year-group reference and resolution point, numeric `yearGroup` and string `yearGroupKey` can diverge, and defaulting can be repeated across layers.

## Decision

Use `yearGroupKey` as the only year-group reference at the `AssignmentDefinition` model boundary, resolved by controllers before model or persistence calls. The [AssignmentDefinition data-shape contract](../developer/data-shapes/assignment-definition.md) owns parameter, default and key-format details.

- **Model boundary:** Direct construction and `fromJSON()` require a string `yearGroupKey` and reject a supplied `yearGroup`. `fromJSON()` retains compatibility for legacy persisted partials by converting `tasks: null` to an empty array.
- **Controller resolution:** `AssignmentController.ensureDefinitionFromInputs()` falls back to `abClass.yearGroupKey` before delegating. `AssignmentDefinitionController.upsertDefinition()` is the definition controller's only creation/update persistence method and requires an already resolved non-null key.
- **Transport boundary:** Partial-response serialisation strips `yearGroup`. Upsert validation checks known fields but does not reject unknown fields, and the orchestrator passes selected fields to the model.
- **Keys and defaults:** Production creates receive an opaque UUID preserved on update; `buildDefinitionKey()` is only the constructor fallback when no key is supplied. The constructor owns the `assignmentWeighting` default, while `defaultTaskWeightings()` provides defence-in-depth for non-constructor task paths.

## Alternatives considered

- **Dual-field support with runtime conversion** preserves compatibility but keeps two representations and permanent conversion paths, retaining the ambiguity.
- **Model getters and setters** would centralise access but require a broader refactor and would not follow the existing controller-resolution pattern for reference data.

## Rationale and consequences

- One key and one controller resolution point remove ambiguity and reduce the number of creation paths to maintain.
- Explicit model and transport boundaries make deprecated-field behaviour visible and testable at the layer that owns it.
- Upsert callers must resolve a non-null key before writing; direct model callers receive an error when `yearGroup` is present, while supported legacy partial reads retain their explicit compatibility path.

## Related documents

- [Validation ownership rules](../developer/backend/api-layer.md#validation-ownership-rules) — canonical validation policy.
- [Backend testing standards](../developer/backend/backend-testing.md) — test runtime, layout and conventions.

# Frontend Spacing and Padding Standards

This is the canonical standards document for spacing and padding decisions in `src/frontend`.

Use it alongside:

- `src/frontend/AGENTS.md`
- `docs/developer/frontend/frontend-loading-and-width-standards.md`
- `docs/developer/frontend/frontend-shell-navigation-and-motion.md`
- `docs/developer/frontend/frontend-logging-and-error-handling.md`
- `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`

## Spacing scale

Frontend spacing follows an **8px grid**. The token module is `src/frontend/src/theme/spacing.ts` and the CSS custom properties are defined in `src/frontend/src/index.css`. The 4px half-unit is permitted only for tight inner-element spacing (see [4px exception rules](#4px-exception-rules)).

### Three standard spacing formats

| Format             | Value | Usage                                                           |
| ------------------ | ----- | --------------------------------------------------------------- |
| **Small spacing**  | 8px   | Tightly related elements; compact layouts                       |
| **Middle spacing** | 16px  | Related but distinct elements; default between grouped elements |
| **Large spacing**  | 24px  | Section-level separations; container padding                    |

## CSS custom property spacing tokens

These custom properties are the **single source of truth** for spacing values in CSS and inline styles, defined in `src/frontend/src/index.css`:

```css
:root {
  /* Spacing tokens — aligned to Ant Design 8px grid */
  --app-spacing-xs: 4px; /* Half-unit exception (tight inner-element spacing only) */
  --app-spacing-sm: 8px; /* Small spacing */
  --app-spacing-md: 16px; /* Middle spacing */
  --app-spacing-lg: 24px; /* Large spacing */
  --app-spacing-xl: 32px; /* Extra-large (section margins, large containers) */
  --app-spacing-xxl: 48px; /* Major section separations */
}
```

**Rules for using tokens (by priority):**

1. When adding spacing to a file that already references these tokens, reuse the existing token.
2. When using spacing in CSS classes, reference the custom property (e.g. `padding: var(--app-spacing-lg)`).
3. When using spacing in inline `style` props, prefer the raw pixel value that maps to a token (e.g. `padding: 24` is valid; `padding: 27` is not).
4. Never introduce a spacing value that is not a multiple of 8, unless it is a documented 4px exception (see [4px exception rules](#4px-exception-rules)).

## Container-level spacing rules

### App content area (`.app-content`)

The shell content area **must** use consistent padding across all pages:

```css
.app-content {
  padding: var(--app-spacing-lg) var(--app-spacing-md);
  /* = 24px top/bottom, 16px left/right */
}
```

- **Vertical padding**: `var(--app-spacing-lg)` — 24px
- **Horizontal padding**: `var(--app-spacing-md)` — 16px

This applies to the outermost content wrapper rendered by `AppShell` and affects the positioning of the breadcrumb and all page content.

### Page content container (`.app-page-content`)

The page content container centres content and applies a max-width:

```css
.app-page-content {
  width: min(var(--app-page-width-wide-data), calc(100% - 1rem));
}
```

This does **not** add additional padding — it constrains width only. Pages share this container identically via the `PageSection` component, except for the heatmap fluid-width exception below.

> **Fluid-width exception (heatmap pages):** Heatmap pages render the page-content container in a fluid variant with no fixed maximum width; the full rule lives in [Frontend Loading and Width Standards](frontend-loading-and-width-standards.md#fluid-width-exception-for-heatmap-pages-and-panels).

### Breadcrumb (`.app-breadcrumb`)

```css
.app-breadcrumb {
  margin-bottom: 1.5rem; /* 24px — aligned to var(--app-spacing-lg) */
}
```

Use `margin-bottom: 1.5rem` for `.app-breadcrumb`.

## Component-level spacing rules

### Ant Design component defaults

Ant Design components have baked-in spacing that follows the 8px grid. **Do not override these defaults unless there is a documented UX justification.** Default values vary between Ant Design versions; cached component notes live in `docs/developer/frontend/ant-design-docs-cache/`.

**Card size convention:** List/grid _data_ cards (e.g. class cards in a grid, per-row/per-item cards in tables, bulk-action cards) **must** use `size="small"`. Standalone _settings / configuration_ panels (e.g. the `settings-tab-panel` cards, `BackendSettingsPanel` cards, `AuthStatusCard`) use `size="medium"` (the Ant default — do not set `size`). Rationale: small keeps dense list/grid layouts compact; medium gives standalone config surfaces room. This is intentional, not an inconsistency.

**Text button restriction:** `Button type="text"` is permitted **only** for (a) icon-only actions such as back/chevron buttons, and (b) header-inline toggles in the app shell. All other action buttons (including in-card "View"/"Assess Task" style actions) **must** use the default button (or `primary` where it is the primary action). Do not use `type="text"` for labelled in-card actions.

### Space component usage

Use `Space` for aligning related controls:

- `size="small"` (8px) — tightly related action buttons, icon + label pairs
- `size="middle"` (16px) — related but distinct controls, default choice
- `size="large"` (24px) — section-level groupings, distinct operation groups

Do not use a numeric `size` value that is not an 8px multiple. If you need custom spacing, use `Flex` with `gap` set to a token-aligned value.

### Flex gap usage

When using `Flex` with `gap`, use token-aligned values:

```tsx
// Correct: token-aligned gap
<Flex vertical gap={16}>
<Flex vertical gap="small"> {/* maps to 8px */}
<Flex vertical gap="middle"> {/* maps to 16px */}
<Flex vertical gap="large"> {/* maps to 24px */}

// Avoid: non-standard values
<Flex vertical gap={13}>
<Flex vertical gap={18}>
```

### Card header clearance for inline action buttons

A small (`size="small"`) data card whose header contains a normal-sized action button (a default or `primary` button, not an icon-only button) must give that button at least 8px of vertical clearance above and below. The tight small-card header does not leave enough room by default, so a normal-sized button can sit flush against, or overflow, the header chrome.

- Apply the clearance narrowly through the card's semantic header styling: set `classNames={{ header: 'app-card-header--controls' }}` so the shared `.ant-card-small > .app-card-header--controls` rule gives the header block padding `var(--app-spacing-sm)` (8px).
- Leave Ant's other header defaults intact: inline padding, background, height behaviour, and title typography stay as Ant renders them.
- Do not change the card body padding or the button size. The fix is header block padding on the affected cards only, not a global override of Ant's card header token.

### Card inner spacing

When a `Card` contains multiple child sections, prefer Ant Design's built-in `Card` padding over additional wrapper padding. Children inside a `Card` body should use `Space` or `Flex` with token-aligned gaps rather than wrapping in extra `<div>` elements with margins.

### Inline-dialog container

The `InlineDialog` container uses `padding: 24` (`--app-spacing-lg`) with `marginTop: 16` (`--app-spacing-md`).

### Canonical gap constants

All inter-element gaps/spacings expressed in TSX must come from a single constant module:

- **Module path:** `src/frontend/src/theme/spacing.ts` — the implemented owner of the canonical spacing tokens; this section documents its contract.
- **Exports and their token mapping:**

  | Constant                 | Value      | Maps To                                                                                 |
  | ------------------------ | ---------- | --------------------------------------------------------------------------------------- |
  | `APP_GAP_XS`             | `4`        | `--app-spacing-xs`                                                                      |
  | `APP_GAP_SM`             | `8`        | `--app-spacing-sm`                                                                      |
  | `APP_GAP_COMPACT`        | `12`       | Accepted Flex half-step (see [Known permitted exceptions](#known-permitted-exceptions)) |
  | `APP_GAP_MD`             | `16`       | `--app-spacing-md`                                                                      |
  | `APP_GAP_LG`             | `24`       | `--app-spacing-lg`                                                                      |
  | `APP_SPACE_SIZE_DEFAULT` | `'middle'` | 16px Space size                                                                         |
  | `APP_SPACE_SIZE_TIGHT`   | `'small'`  | 8px Space size                                                                          |

- **Rule:** Replace magic-number `gap`/`margin`/`padding` literals and implicit `<Space>` sizes with these constants. The `<Space size={0}>` zero-gap option list in `AssignmentDefinitionsTable.tsx` (the table filter dropdown) is a documented exception and need not use a constant.
- **Relationship to CSS tokens:** These constants mirror the existing `--app-spacing-*` CSS custom properties defined in `src/frontend/src/index.css`. The TS module is the TypeScript-side source of truth for component code.

### Column-width constants

Table column widths also come from `src/frontend/src/theme/spacing.ts`, alongside the gap tokens:

| Constant                    | Value | Consumer                   |
| --------------------------- | ----- | -------------------------- |
| `APP_COL_WIDTH_FORENAME`    | `104` | Student-name columns       |
| `APP_COL_WIDTH_SURNAME`     | `96`  | Student-name columns       |
| `APP_COL_WIDTH_METRIC`      | `40`  | Heatmap metric sub-columns |
| `APP_COL_WIDTH_METRIC_PILL` | `72`  | Metric pill columns        |
| `APP_COL_WIDTH_CLASS`       | `160` | Heatmaps Class column      |

The Heatmap table consumes these tokens rather than inlined pixel widths; `APP_COL_WIDTH_CLASS` sits beside the fixed Forename/Surname pair at the table's start edge and is consumed by the shared Class column builder.

### Settings form section-to-submit spacing

In a settings layout that uses a single `Form` with a single submit `Form.Item`, the gap between the form body (the section cards) and the submit row is `APP_GAP_LG` (24px, `var(--app-spacing-lg)`). This matches the gap used between the section cards above, so the submit row reads as the next item in the same vertical stack.

- Current examples: the Backend settings panel and the Authentication settings tab both wrap their section cards and their submit `Form.Item` in one vertical flex container whose `gap` is `APP_GAP_LG`.
- Keep the layout to one form and one submit action; do not add per-section submit buttons.
- Use the canonical `theme/spacing.ts` constant rather than a literal.

## Inline style rules

### Permitted inline spacing values

When using inline `style` props, only use values from the spacing token set:

```tsx
// Correct: token-aligned values
style={{ marginBottom: 16 }}
style={{ padding: '4px 8px' }}  // 4px only for tight inner-element spacing
style={{ marginTop: 24 }}
style={{ gap: 12 }}             // Accepted: Flex gap uses numbers

// Rejected: non-standard values
style={{ marginBottom: 14 }}
style={{ padding: '5px 9px' }}
style={{ marginTop: 18 }}
```

### 4px exception rules

The 4px (`var(--app-spacing-xs)`) value is permitted **only** for tight inner-element spacing where 8px would be visually too loose. Examples:

- Filter dropdown items: `padding: '4px 8px'` (tight vertical, standard horizontal) — confirmed in `AssignmentDefinitionsTable.tsx`
- Metric pill compact mode: `padding: '2px 4px'` (tighter still, compact-only) — confirmed in `MetricPill.tsx`
- Icon-to-text inline gap in compact controls

If you introduce a new 4px-level spacing, document the rationale in the component code as a comment.

### Inline margin on alert components

Alerts inside modals or cards that need visual separation from child content below should use `marginBottom: 16` (`var(--app-spacing-md)`).

## Known permitted exceptions

Most spacing comes from the `theme/spacing.ts` constants or the `--app-spacing-*` CSS
variables. The remaining non-token values below are deliberate:

- `padding: '4px 8px'` in `AssignmentDefinitionsTable.tsx` filter dropdowns — the 4px vertical is
  the permitted half-unit exception; the 8px horizontal maps to `var(--app-spacing-sm)`.
- `padding: '2px 4px'` in `MetricPill.tsx` compact mode — see [4px exception rules](#4px-exception-rules).
- `APP_GAP_COMPACT` (12px) Flex gaps such as those in `src/frontend/src/features/classes/ClassesManagementPanel/ClassesManagementPanel.tsx` and
  `AssignmentsManagementSurface.tsx` — a deliberate 8 + 4 half-step between the 8px grid steps,
  permitted for Flex `gap` where a tighter visual grouping needs it.
- `CLASSES_CARD_HORIZONTAL_PADDING_FACTOR = 2` in `ClassesPage.tsx` — a scaling factor, not a
  spacing literal. The card gap itself derives from `APP_GAP_MD`.

## Enforcement in code review

All frontend code reviews **must** check:

1. **No non-standard spacing values**: Reject any padding, margin, or gap value that is not a multiple of 8 (or a documented 4px exception).
2. **No CSS class introduced without using spacing tokens**: New CSS classes that set padding or margin must reference `var(--app-spacing-*)` tokens.
3. **No inline style spacing without rationale**: Inline spacing values that do not map to a token require a comment explaining the deviation.
4. **Component defaults preserved**: Ant Design component spacing defaults (Card, Typography, Space, etc.) must not be overridden without documented justification.
5. **Consistent horizontal page padding**: All pages must use the same `.app-content` padding (`24px 16px`). Any page-specific override must be approved in code review with documented rationale.

## Relationship to other canonical docs

This document defines spacing and padding rules only.

- Loading, width, and busy-state semantics: `docs/developer/frontend/frontend-loading-and-width-standards.md`
- Shell layout, navigation, and motion conventions: `docs/developer/frontend/frontend-shell-navigation-and-motion.md`
- Logging and error-handling policy: `docs/developer/frontend/frontend-logging-and-error-handling.md`
- Shared helpers and abstraction decisions: `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`
- Tests: `docs/developer/frontend/frontend-testing.md`
- E2E tests: `docs/developer/frontend/frontend-playwright-e2e.md`

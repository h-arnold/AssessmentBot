# Frontend Shell Navigation and Motion Conventions

This document defines the canonical conventions for frontend shell navigation, motion behaviour, and related test selectors used in:

- `src/frontend/src/AppShell.tsx`
- `src/frontend/src/AppThemeShell.tsx`
- `src/frontend/src/navigation/appNavigation.tsx`
- `src/frontend/src/index.css`

Use these rules when extending shell behaviour so future changes stay consistent and performant.

For surface loading, fail-closed degraded-data behaviour, and page or panel width ownership, also read `docs/developer/frontend/frontend-loading-and-width-standards.md`.

## Navigation model and rendering contract

### Keep navigation metadata and page rendering centralised

Navigation keys, labels, icons, and the page-render contract must be defined in `src/frontend/src/navigation/appNavigation.tsx` and consumed from there.

- `renderNavigationPage(...)` is the single runtime source of truth for navigation-key-to-page rendering.
- `AppShell` must consume that contract rather than keeping a second page-selection switch.
- Do not duplicate page labels in multiple feature files.

### Keep menu item identity stable

`AppShell` must pass memoised Ant Design `Menu` items to avoid rebuilding equivalent object graphs on every render.

Current pattern:

- source model: `navigationItems`
- transformation: `toMenuItems(...)`
- memoisation boundary: `useMemo(() => toMenuItems(navigationItems), [])`

Menu item transformation stays memoised over the smallest required dependency set.

### Key validation must be explicit and constant-time

When handling menu clicks, validate unknown keys before updating state.

Use a module-level `Set<AppNavigationKey>` for membership checks (`isAppNavigationKey`) rather than repeated array scans.

### Breadcrumb extension for class detail

The shell renders the `Breadcrumb` itself via `getBreadcrumbItems(key, className, onNavigateToClasses)` in `appNavigation.tsx`. The trail does not include a separate root/`AssessmentBot Frontend` segment; `components/PageHeader` does not render a breadcrumb, and `appBreadcrumbBaseLabel` is used for the application title rather than as a breadcrumb item.

- With no class detail open the breadcrumb has a single non-clickable segment: the label for the active navigation key.
- When the active key is `classes` and a class detail is open, a second segment shows the class name, and the `Classes` label becomes a clickable link back to the class list.
- Keep breadcrumb construction in `appNavigation.tsx`; do not render a second in-page breadcrumb in the Class page.
- Pass the class name and navigation callback through `ClassSelectionContext` so `AppShell` can extend the trail without duplicating page labels.
- The final segment (current location) must be non-clickable.

If a future page needs breadcrumb segments beyond this contract, extend `getBreadcrumbItems` rather than adding an in-page breadcrumb.

## Accessibility and selector conventions for navigation icons

### Decorative icon wrappers

Navigation icon wrappers are decorative only and must stay hidden from assistive technology:

- wrapper: `<span aria-hidden className="app-navigation-icon">...`
- icon element: `aria-hidden`

Do not reintroduce unnamed `role="img"` wrappers.

### Stable selector strategy in tests

For collapsed-menu icon assertions, prefer stable structural selectors over inferred accessibility roles:

- Unit tests: query `.app-navigation-icon`
- E2E tests: when checking toggle button icons, use accessible labels emitted by Ant icons

This avoids brittle tests tied to incidental DOM role output.

## Motion behaviour (theme-first, token-aligned)

### Global reduced-motion source of truth

`AppThemeShell` is the shell-level source of truth for OS reduced-motion preference:

- listen to `matchMedia('(prefers-reduced-motion: reduce)')`
- update Ant Design theme token `motion`

When reduced motion is enabled by the OS, Ant Design motion should be disabled by default (`token.motion = false`).

### Token-aligned CSS transitions

Shell CSS transitions must consume values provided from Ant tokens (via CSS custom properties) rather than hard-coded easing/duration values.

Current variables:

- `--app-motion-duration-mid` ← `token.motionDurationMid`
- `--app-motion-ease-in-out` ← `token.motionEaseInOut`

### CSS reduced-motion fallback

Keep a CSS-level fallback for reduced motion:

- `@media (prefers-reduced-motion: reduce)` sets transition duration/delay to zero for shell sider transitions.

This protects behaviour even when JavaScript media-query handling is unavailable or delayed.

## Shell invariants

- `src/frontend/src/App/App.tsx` stays thin and composition-only.
- Navigation labels and keys come from `appNavigation.tsx`.
- Menu item transformation stays memoised.
- `isAppNavigationKey` stays fail-fast and constant-time.
- Decorative icon wrappers stay `aria-hidden`.
- Motion stays token-aligned (theme token + CSS variables).
- Reduced-motion behaviour is honoured in both theme and CSS fallback layers.
- Vitest and Playwright assertions align with the selector conventions above.

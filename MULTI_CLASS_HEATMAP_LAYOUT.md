# Multi-Class Heatmap Layout Specification

## Status

- Revised after the thirteenth Planner Reviewer round.
- No open questions; the contract is ready to drive `ACTION_PLAN.md`.

## Purpose

This document defines the explicit layout, component hierarchy, workflow surfaces and user-visible states for the **standalone Heatmaps page when more than one class is selected**.

Use it alongside:

- `SPEC.md` (domain rules, contracts, scope)
- `ACTION_PLAN.md` (delivery sequencing)
- `docs/developer/frontend/frontend-loading-and-width-standards.md`
- `docs/developer/frontend/frontend-spacing-and-padding-standards.md`
- `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`

This document is intentionally UI-focused. It does not redefine analysis contracts, the selection cascade algorithm or backend behaviour; those live in `SPEC.md`.

## Scope of this document

This document covers:

1. the page hierarchy for the standalone Heatmaps surface;
2. the visible regions inside it;
3. the component choice for each region;
4. the user-visible states of the page and the table;
5. the placement of the partial-class notification;
6. responsive and accessibility expectations that affect layout.

This document does **not** redefine:

- the selection cascade or merge/ordering contracts (see `SPEC.md`);
- analysis maths, metric display or preview content;
- rollout or sequencing decisions (`ACTION_PLAN.md`).

## Design principles

1. The page keeps its current single-surface shape: header, one builder card containing the selectors, then the summary and table. No new navigation layers.
2. All three selectors use the same checkbox/select-all control, so the Classes control reads as a peer of Topics and Assignments rather than a special case.
3. Class identity is always visible in the table when more than one class is shown; it is never tooltip-only.
4. Partial-success is surfaced above the data, not hidden in a transient toast that disappears before the teacher reads the table.
5. The single-class experience must look unchanged; every multi-class affordance is conditional on two or more classes being selected.

## Ant Design references

- [Select](https://ant.design/components/select) — `mode="multiple"`, `showSearch`, `maxTagCount`, `optionRender` for checkbox rows.
- [Table](https://ant.design/components/table) — `columns[].fixed`, `columns[].sorter`, `columns[].defaultSortOrder`, `scroll.x`, `rowKey`.
- [Notification](https://ant.design/components/notification) — `notification.warning({ duration: 0, closable: true, role: 'status', key })` via `App.useApp()`.
- [Empty](https://ant.design/components/empty), [Result](https://ant.design/components/result), [Skeleton](https://ant.design/components/skeleton) for the non-data states.
- [Flex](https://ant.design/components/flex) for the selector row and vertical stacking.

## Surface hierarchy

```text
HeatmapsPage
└── HeatmapBuilderSurface
    ├── PageTitleCard — heading only
    ├── PageNavCard — Refresh action only
    ├── Builder card
    │   └── Selection row: Classes | Topics | Assignments
    ├── Content region
    │   ├── Summary region (content-owned, single class only)
    │   ├── Heatmap table card
    │   │   └── Table (Class + Forename + Surname + task columns)
    │   └── Empty / Skeleton / Result (content-level states; they replace the summary + table-card pair)
    └── Partial-class notification (app-level popup via the App notification host)
```

The summary region sits between the builder card and the table card, inside the content region, exactly as it does today. It is not part of the builder card.

This is the only supported entry point for the standalone Heatmaps feature. Do not add a class selector to the class page, a second heatmap route, or a nested tab structure.

## No extra navigation layers

The surface stays single-page with no tabs, drawers, or modal workflows.

Rationale:

- The selection controls and their result must stay visible together so the teacher can see the effect of adding or removing a class.
- Adding a class-management modal would split one decision (which classes) across two surfaces.
- The existing cascade already provides the narrowing behaviour; extra structure would obscure it.

## Recommended page skeleton

```text
HeatmapBuilderSurface
└── Flex vertical, gap = APP_GAP_MD
    ├── PageTitleCard
    ├── PageNavCard (Refresh)
    ├── Card (builder)
    │   └── Flex wrap row, gap = APP_GAP_MD, align = end
    │       ├── Classes control (flex: 1, minWidth: 0)
    │       ├── Topics control (flex: 1, minWidth: 0)
    │       └── Assignments control (flex: 1, minWidth: 0)
    └── ContentRegion
        └── Flex vertical, gap = APP_GAP_MD
            ├── Summary region (single class only)
            └── Card (table)
```

Spacing follows the 8px grid via `APP_GAP_*` tokens; do not introduce ad-hoc pixel values.

## Recommended top-level UI components

### 1. `Card`

Use `Card` for:

- the builder region holding the three selectors;
- the table region.

Reason:

- Matches the current surface and the rest of the app; both regions already own their own titles and spacing.
- Keeps the selectors and the table visually separable without adding navigation.

### 2. `Flex`

Use `Flex` for:

- the page-level vertical stack;
- the selector row, which wraps on narrow widths;
- the label/control pairs inside each selector cell.

Reason:

- The selector row already uses `Flex wrap` with equal-flex children; keeping it means the third control needs no new layout mechanism.
- Avoids bespoke CSS for wrapping.

### 3. `SelectAllDropdownHeader`

Use `SelectAllDropdownHeader` for:

- Classes;
- Topics;
- Assignments.

Reason:

- Issue #342 already centralises the checkbox options, controlled search query, and select-all/select-none header in this component.
- Using it for Classes removes the last plain `Select` from the bar and makes the three controls visually identical.

### 4. `App.useApp()` notification

Use `notification.warning` for:

- the partial-class warning when one or more selected classes are excluded.

Reason:

- Reuses the established feedback channel already used for the post-analysis persistence warning, so teachers see one warning idiom rather than a second.
- `duration: 0` keeps the message until dismissed, which satisfies the "never silently omit a class" rule without occupying inline layout space that the single-class page does not have.

### 5. `Table`

Use `Table` for:

- the merged heatmap, with `scroll={{ x: 'max-content' }}` and fixed leading columns.

Reason:

- Preserves the existing sticky-column behaviour and the existing column-cell components.

## Region-by-region design

## 1. Page chrome

### Components

- `PageTitleCard` — the page title only.
- `PageNavCard` — the Refresh action only.

### Content

- Title: the selected class's name when exactly one class is **selected**, that class's document is loaded and its `className` is non-null; otherwise `Heatmaps` (including the null-name fallback, as today).
- Refresh button, disabled while a refresh is in flight.
- No summary or descriptive paragraph is added to the header. `pageContent.heatmaps.summary` exists but is currently rendered by no component; it may be updated to plural wording for copy accuracy, but it must not be newly rendered in the header as part of this change.

### States

1. **Ready**
   - Title and Refresh render as today.
2. **Refreshing**
   - Refresh is disabled and the existing busy treatment applies.
3. **Blocking failure**
   - Chrome remains; the content region shows the blocking `Result`.

### Notes

- Do not add a class-count badge, summary copy, or class chips to the chrome. The Classes control shows the selection.

## 2. Builder card — selection row

### Components

- `Card`
- `Flex` (wrapping row)
- Three `SelectAllDropdownHeader` instances
- `Typography.Text` labels

### Recommended structure

```text
Card
└── Flex wrap gap APP_GAP_MD align end
    ├── Classes      (flex 1, minWidth 0)
    ├── Topics       (flex 1, minWidth 0)
    └── Assignments  (flex 1, minWidth 0)
```

### Content

- `Classes` — checkbox multi-select over `classPartials`, sorted by display label, placeholder `Select classes`.
- `Topics` — unchanged checkbox multi-select; options are the union across loaded selected classes.
- `Assignments` — checkbox multi-select over definitions; one option per resolvable definition, labelled by `primaryTitle`.
- Each control keeps its visible label above it and its existing `aria-labelledby` wiring.

### States

1. **Warm-up loading**
   - Classes control shows a loading indicator and is disabled.
   - Topics and Assignments are disabled with the existing disabled-reason description.
2. **No class selected**
   - Classes control enabled, empty.
   - Topics and Assignments disabled, wrapped in the existing tooltip and `aria-describedby` reason node carrying `Select at least one class first`.
3. **Classes selected, no class document loaded yet**
   - Classes control shows selected tags and a loading indicator.
   - Topics and Assignments remain disabled. A second, new reason node (`DEPENDENTS_REASON_ID`, alongside the existing `DISABLED_REASON_ID`) carries the dependent-control reason; its text is `Loading class data` while queries settle with no document loaded, and `No class data available` once every selected class has settled as failed with no cached document. One node whose text switches — do not add a third node. Like the existing node, render it unconditionally so the `aria-describedby` target is always present and cannot dangle on the settle→enable transition. The controls' `aria-describedby` references that node, and the wrapping `Tooltip` title carries the same copy, while they are disabled for this reason. The original "Select at least one class first" node is unreferenced whenever this reason applies, so its copy cannot leak into the accessible description.
   - As soon as the first class document loads, both controls enable with the widened option sets and the reason wiring is dropped, per state 4.
4. **Some selected class documents loaded, others pending**
   - Classes control keeps its selected tags and shows a loading indicator while any selected class query is pending.
   - Topics and Assignments are enabled as soon as at least one class document is loaded, showing options derived from the loaded subset only; the sets widen as further documents settle.
   - The `Loading class data` reason node applies only while **zero** documents are loaded. Once one has loaded, the controls are enabled and reference no reason node.
   - The content region stays in its loading skeleton until every selected class has settled.
5. **Ready**
   - All three controls enabled; selection tags show the current selection.
6. **Blocking failure**
   - Applies only with one or more classes selected. With none selected, state 2's rule stands even when the surface is blocking (a warm-up dataset failure blocks at zero classes too); the blocking `Result` still replaces the content region.
   - The Classes control stays enabled so the teacher can change the selection; do not clear it.
   - Topics and Assignments follow the loaded-set rule: disabled while zero documents are loaded, referencing `Loading class data` while queries are still settling and `No class data available` once every selected class has settled as failed **with no cached document**.
   - Once at least one class document is loaded, Topics and Assignments are enabled; option content then follows `assignmentDefinitionPartials`' presence, not the blocking reason. When it is `null` (dataset never produced data, e.g. a first-load failure), the enabled controls have empty option sets and their existing `notFoundContent` copy (`No topics available` / `No assignments available`), matching the bar's `assignmentDefinitionPartials === null` guard.
   - When it is non-null — a global merge/preview failure, an **untrustworthy** dataset, or a dataset refetch error that retained cached data — the bar still holds real partials: enabled controls with populated option sets. Only the content region blocks.
   - Warm-up class dataset failure (`classPartials`): pre-existing behaviour preserved. The Classes control is enabled with no options and the surface does not block (only the definition dataset participates in blocking derivation). Handling that failure belongs to the warm-up dataset path, not this layout change, and is recorded here as an out-of-scope boundary rather than a silent gap.
   - The content region shows the blocking `Result`; Retry re-runs the owned queries.

### Notes

- Selected class tags must remain readable. `SelectAllDropdownHeader` already sets `maxTagCount="responsive"`, so Classes, Topics and Assignments share the same `+N …` overflow behaviour with no new prop. The full list remains available in the dropdown; do not add a tag tooltip or `maxTagPlaceholder`, because the component is shared and would change Topics and Assignments too.
- The class control's select-all label uses `classes`; topic and assignment labels keep `topics` / `assignments`.
- Adding or removing a class must not reorder the three controls or change their widths; only the tags change.
- The control order is fixed: Classes, Topics, Assignments.

## 3. Content region — summary

### Components

- Existing `SelectionSummary` wrapper.
- Existing `TaskHeatmapSummaryCards`.
- `Typography.Text` notice for the multi-instance case.

### Placement

- Inside the content region, between the builder card and the table card. This is today's placement and it must not move.
- Not part of the builder card; the builder card contains only the selection row.

### Content

- Single class selected, one selected assignment instance: existing completeness/accuracy summary cards.
- Single class selected, more than one selected instance: the existing explanatory notice.
- Two or more classes selected: nothing.

### States

1. **Hidden (multi-class)**
   - Region is not rendered at all: no card, no placeholder, no extra vertical gap.
   - Hidden is decided by the **selected** class count, not by how many classes contributed rows. Two classes selected with one excluded still hides the summary.
2. **Loading (single class)**
   - Existing skeleton/placeholder behaviour.
3. **Ready (single class)**
   - Summary cards as today.
4. **Notice (single class, multiple instances)**
   - Existing notice copy. SPEC's copy table defines two variants: multiple selected definitions, and one selected definition that maps to several instances in the class. Implement both; do not merge them into one string.
5. **Local summary failure (single class)**
   - Existing inline error alert, unchanged.
6. **Blocking failure**
   - Not rendered. The content region renders the blocking `Result` instead; the selectors above remain rendered.

### Notes

- The summary decision is per selected assignment **instance**, because one definition can map to several instances inside one class.
- Removing the region for multi-class must leave no gap and must not change the table card's spacing relative to today's single-class layout.

## 4. Heatmap table card

### Components

- `Card`
- `Table` with `rowKey`, fixed leading columns and `scroll.x`
- Existing preview popover cell components

### Recommended columns

1. `Class` — visible only when two or more classes are **selected**, read from the merged result's `selectedClassCount` (SPEC "Merged result contract"); fixed to the start; sortable by class display name using the same comparator the merge step uses (including `(unnamed class)` handling, with `classId` then `studentId` tie-breaks). No `defaultSortOrder`: the adapter's class → student-name order stands on first render, matching the existing pattern where name sorters have no default order.
2. `Forename` — fixed to the start; existing sorter.
3. `Surname` — fixed to the start; existing sorter.
4. Task metric columns — existing grouped headers and preview cells.

### States

1. **Loading**
   - Skeleton or the existing loading treatment; no partial table while any selected class is still pending.
2. **Ready**
   - Rows ordered class → student full name → `studentId`; class groups are contiguous.
3. **Empty**
   - The content region renders the `Empty` state instead of the table card; the table card itself does not render.
   - No class selected: no-class `Empty` copy.
   - No definitions selected, or selected definitions resolve to no instance: no-assignments `Empty` copy.
4. **Partial result**
   - Successful classes rendered; the notification (region 5) names the excluded classes.
5. **Selected class with no matching instance**
   - A loaded class that has no instance for any selected definition contributes no rows and raises no notification.
   - When another selected class contributes rows, the table renders those rows with the Class column visible (two or more classes selected) and no rows for the zero-instance class. The Classes control's tags are the only identity cue; nothing is reported as a failure.
6. **Blocking failure**
   - The blocking `Result` replaces the table; no interactive table is rendered.

### Notes

- `rowKey` becomes a discriminated rule: merged rows use the merged row key, the embedded class-page path keeps `studentId`. The table currently hardcodes `rowKey="studentId"`, so this prop must become conditional; a student appearing in two classes must produce two distinct keys.
- Rows are not grouped with expandable parents; class grouping is expressed by ordering and the Class column only.
- No row actions, no row selection, no bulk actions.
- Preview lookup keys are per row, so the same student ID in two classes shows each class's own evidence.
- Pagination (`pageSize: 50`, size changer) and the per-task score-range filters keep their current behaviour and lifted filter state for merged rows.

## 5. Partial-class notification

### Components

- `App.useApp()` `notification.warning`

### Placement

- Viewport-level, default `topRight` placement, above page content.
- Not inline in the builder card and not inside the table card.

### Content

- Title and description copy come from SPEC's "Warning surface contract" copy table; do not restate or reword it here. It is one sentence per excluded class, naming the class display name and the failure kind in plain English.
- The same deferral applies to the single-class summary notice: SPEC's copy table defines its two variants.
- A close button only. No action buttons, because retry lives on the page refresh control.

### States

1. **No excluded class**
   - Nothing is shown.
2. **One or more excluded classes**
   - One notification for the whole set, sticky (`duration: 0`), `closable`, `role: 'status'`.
   - The failed set is re-evaluated on every settlement wave of the selected-class queries: the initial settle, a manual Refresh (which leaves the surface `ready` rather than `loading`), and any re-load after a class add or removal. No provisional set is published while any selected class is pending (see Global state rules → Meaning of "pending").
3. **Excluded set changes**
   - The previous notification is destroyed before the new one opens: a changed set produces a new key, and the old key is never reused. An unchanged set updates the existing notification in place.
4. **Transition out of a notified state**
   - Entering the blocking state, or the excluded set becoming empty (including after a successful Refresh retry), destroys the outstanding notification without opening a new one.
   - Re-entering `loading` after a class add or removal destroys the outstanding notification immediately; the failed set is re-evaluated once every selected class has settled again.
5. **All selected classes excluded**
   - No notification; the blocking `Result` owns the message.

### Notes

- The notification must not steal focus or interrupt screen-reader output (`role: 'status'` rather than the default `alert`).
- Dismissal is remembered for that failed set. A newly failing set after a change re-shows the notification, and the dismissal memory is cleared when the set changes; returning to a previously dismissed set counts as a new set and re-shows.
- Ownership of the dismissal memory and key lifecycle is defined in SPEC ("Partial-class notice owner"): `PartialClassNoticeOwner`, feature-local, mirroring `PostAnalysisFeedback`'s mount and owned-key contract.
- The notification does not list successful classes.

## Global state rules

### Meaning of "pending"

- A selected class is **pending** only while its query has no data yet: initial load, or a re-load after a class add or removal. A refetch in flight on a query that already has data (manual Refresh, Retry) does not count.
- Concretely, the gate reads React Query `isPending` (data-less), not `isFetching`. This is what lets a manual Refresh keep the surface `ready`, keep the table rendered and leave the sticky notification to be re-evaluated on settlement rather than destroyed at once.

### Blocking error state

- The existing blocking `Result` with Retry replaces the content region, so neither the summary nor the table renders.
- The chrome and the builder card's selectors stay rendered so the teacher can change the class selection.
- No table rows, no preview popovers, no summary cards.

### Partial-load state

- The table renders from the successful classes.
- A selected class whose Refresh refetch rejects loses its rows for that wave and joins the notice as a load failure; its class and definition options stay available, so nothing is pruned and a successful retry brings the rows back.
- The summary follows region 3's rule, which keys on the **selected** class count: hidden when two or more classes are selected, even if only one contributed rows. The Class column follows the same basis, so it stays visible.
- The sticky notification names the excluded classes.
- Refresh remains available and retries every owned query, including the failed class.

### Empty state

- No classes: selector-only page with the no-class `Empty` copy.
- Classes but no definitions: no-assignments `Empty` copy.
- Definitions that resolve to no instances: no-assignments `Empty` copy.

### Success and mutation feedback

- No success toast for selection changes.
- Metadata refresh feedback stays owned by the shared post-analysis lifecycle and is not duplicated by this surface.

## Responsive behaviour

- The selector row wraps: three equal-flex cells on wide screens, stacked full-width cells on narrow screens. Wrapping must not hide any control.
- Selected class tags collapse with `maxTagCount="responsive"`; the row height must not grow without bound as classes are added.
- The table scrolls horizontally with `scroll={{ x: 'max-content' }}`; the Class, Forename and Surname columns stay pinned.
- On narrow widths the Class column keeps a fixed width rather than shrinking below readable label length. Add one width token (`APP_COL_WIDTH_CLASS`, 160px) beside the existing `APP_COL_WIDTH_FORENAME` / `APP_COL_WIDTH_SURNAME` tokens; there is no Class token today.
- The notification keeps Ant Design's default fixed width and `topRight` placement; do not widen or reposition it per breakpoint.

## Accessibility and motion

- Each selector keeps a visible label and an `aria-labelledby` link; the Classes control's accessible name is `Classes`.
- Select-all and select-none header buttons keep the existing keyboard behaviour (activation must not close the dropdown or move focus).
- The Class column header is plain visible text `Class`; the value is visible text in every row.
- The partial-class notification is a `role="status"` warning with a keyboard-reachable close button and no focus transfer.
- Sorting a column keeps focus on the header button.
- No new motion beyond Ant Design defaults; the notification uses the standard enter/exit motion and respects reduced-motion settings inherited from the app shell.

## Implementation guardrails

- Do not introduce an alternative entry point for the multi-class heatmap.
- Do not duplicate domain rules from `SPEC.md` into this document or into component comments.
- Do not add bespoke layout abstractions where `Flex`, `Space`, `Card` and `Table` already express the structure.
- Do not hide the partial-class warning in a purely transient toast: `duration: 0` is required.
- Do not render the Class column for a single class.
- Keep layout decisions aligned with `frontend-loading-and-width-standards.md` and `frontend-spacing-and-padding-standards.md`.

## Open questions

None.

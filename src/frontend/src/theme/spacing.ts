/**
 * Canonical spacing constants for the frontend.
 *
 * This module is the TypeScript-side source of truth for inter-element gaps
 * and spacing values. Each constant maps to the corresponding `--app-spacing-*`
 * CSS custom property defined in `src/frontend/src/index.css`.
 *
 * | Constant                 | Value | Maps To              |
 * |--------------------------|-------|----------------------|
 * | `APP_GAP_XS`             | 4     | `--app-spacing-xs`   |
 * | `APP_GAP_SM`             | 8     | `--app-spacing-sm`   |
 * | `APP_GAP_COMPACT`        | 12    | Accepted half-step   |
 * | `APP_GAP_MD`             | 16    | `--app-spacing-md`   |
 * | `APP_GAP_LG`             | 24    | `--app-spacing-lg`   |
 * | `APP_SPACE_SIZE_DEFAULT` | 'middle' | 16px Space size   |
 * | `APP_SPACE_SIZE_TIGHT`   | 'small'  | 8px Space size    |
 */

/** 4px — half-unit exception for tight inner-element spacing only. */
export const APP_GAP_XS = 4 as const;

/** 8px — small spacing (`--app-spacing-sm`). */
export const APP_GAP_SM = 8 as const;

/** 12px — accepted Flex compact half-step. */
export const APP_GAP_COMPACT = 12 as const;

/** 16px — middle spacing (`--app-spacing-md`). */
export const APP_GAP_MD = 16 as const;

/** 24px — large spacing (`--app-spacing-lg`). */
export const APP_GAP_LG = 24 as const;

/**
 * Default Ant Design Space size (`'middle'` → 16px).
 * Use for related-but-distinct control groups.
 */
export const APP_SPACE_SIZE_DEFAULT = 'middle' as const;

/**
 * Tight Ant Design Space size (`'small'` → 8px).
 * Use for tightly related action buttons, icon + label pairs.
 */
export const APP_SPACE_SIZE_TIGHT = 'small' as const;

/**
 * Fixed width (px) for the Forename column in the split student-name pair.
 * Shared by the Class and Task Heatmap tables for consistent alignment.
 * Pairs with `APP_COL_WIDTH_SURNAME` to preserve the original 200px
 * single-column total: Forename (104) + Surname (96) = 200.
 */
export const APP_COL_WIDTH_FORENAME = 104 as const;

/**
 * Fixed width (px) for the Surname column in the split student-name pair.
 * Shared by the Class and Task Heatmap tables for consistent alignment.
 * Pairs with `APP_COL_WIDTH_FORENAME` to preserve the original 200px
 * single-column total: Forename (104) + Surname (96) = 200.
 */
export const APP_COL_WIDTH_SURNAME = 96 as const;

/**
 * Fixed width (px) for the Class column in the multi-class Task Heatmap
 * table. Sized to keep class labels readable while the column stays pinned
 * at the table's start edge beside the fixed student-name pair.
 */
export const APP_COL_WIDTH_CLASS = 160 as const;

/**
 * Fixed width (px) for a single metric column (e.g. Completeness, Accuracy, SPaG)
 * in the Task Heatmap table. Shows a single-digit score.
 */
export const APP_COL_WIDTH_METRIC = 40 as const;

/**
 * Fixed width (px) for a single MetricPill column in the Student Averages table.
 * The width leaves room for the visible `Excluded` status label while staying
 * aligned to the Class Page metric columns' 8px spacing grid.
 */
export const APP_COL_WIDTH_METRIC_PILL = 72 as const;

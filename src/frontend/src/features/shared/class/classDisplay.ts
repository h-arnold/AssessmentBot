/**
 * Shared class display-name rules for the multi-class heatmap.
 *
 * Lives in `features/shared` because the services layer consumes it: the
 * multi-class merge in
 * `services/dataAnalysis/heatmapAdapter.merged.multiClass.ts` resolves each
 * merged row's `className` through `resolveClassDisplayName`. Services
 * importing features is a layer inversion; this placement is the sanctioned
 * exception for that import, registered in
 * `docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md`
 * §3.3. A second reason is the ban on `features/taskHeatmap` importing
 * `features/classPage`: the selection bar's class options, the merged rows
 * and the Class column sorter share this one label rule.
 */

/**
 * Label shown in place of a missing class name.
 *
 * @remarks
 * Deliberately separate from `DEFAULT_CLASS_NAME_LABEL` (`Class Overview`) in
 * `services/dataAnalysis/heatmapAdapter.ts`: that constant is the class-page
 * title fallback with a different meaning, whereas this label is the
 * merged-row fallback for a class whose `className` is `null`. Sharing one
 * literal across the two meanings would couple unrelated fallback copy, so
 * each keeps its own constant.
 */
export const UNNAMED_CLASS_LABEL = '(unnamed class)';

/**
 * Resolves a class's display name, substituting {@link UNNAMED_CLASS_LABEL}
 * when the stored name is nullish and returning any other name unchanged.
 *
 * @param {string | null | undefined} name - The stored class name; `null` or
 *   `undefined` when the class has no name.
 * @returns {string} The display name to show for the class.
 */
export function resolveClassDisplayName(name: string | null | undefined): string {
  return name ?? UNNAMED_CLASS_LABEL;
}

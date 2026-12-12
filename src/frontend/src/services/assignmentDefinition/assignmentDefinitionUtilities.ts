import type {
  AssignmentDefinitionPartial,
  AssignmentDefinitionPartialsResponse,
} from './assignmentDefinitionPartials.zod';
import type { TaskPartial } from './taskPartial.zod';
import { DEFAULT_WEIGHTING_VALUE } from './assignmentDefinition.zod';

/**
 * Per-response lookup index: `definitionKey` → partial, built once per
 * partials array and held weakly so a replaced dataset response can be
 * collected.
 */
const partialIndexByResponse = new WeakMap<
  AssignmentDefinitionPartialsResponse,
  Map<string, AssignmentDefinitionPartial>
>();

/**
 * Locate a warm-up assignment-definition partial by its `definitionKey`.
 *
 * @param {AssignmentDefinitionPartialsResponse} partials - The array of warm-up
 *   assignment-definition partials from the frontend dataset.
 * @param {string} definitionKey - The definition key to locate.
 * @returns {AssignmentDefinitionPartial | null} The matching partial, or `null`
 *   when no entry is found.
 *
 * @remarks
 * This is the single seam for warm-up-partial lookup by `definitionKey`. The
 * heatmap adapter and any other consumer that needs task-column structure or
 * per-task titles should use this helper rather than inlining the array `find`.
 * Lookups are served from a `definitionKey`-keyed `Map` cached per partials
 * array (weakly held, built on first use), so repeated lookups are O(1)
 * amortised; the first entry for a key wins, as the previous array `find` did,
 * and the null-on-miss contract is unchanged.
 */
export function getAssignmentDefinitionPartial(
  partials: AssignmentDefinitionPartialsResponse,
  definitionKey: string
): AssignmentDefinitionPartial | null {
  let index = partialIndexByResponse.get(partials);
  if (index === undefined) {
    index = new Map<string, AssignmentDefinitionPartial>();
    for (const partial of partials) {
      if (!index.has(partial.definitionKey)) {
        index.set(partial.definitionKey, partial);
      }
    }
    partialIndexByResponse.set(partials, index);
  }
  return index.get(definitionKey) ?? null;
}

/**
 * Coerces an assignment-weighting form value to its effective number.
 *
 * @remarks
 * Shared by the active weighting callers (create/update dirty-state checks,
 * the wizard save/re-parse request builders and the recovery approval
 * request) so non-numeric values fall back to the model default in one place.
 * Valid zero weightings are preserved.
 *
 * @param {unknown} value - The raw assignment-weighting value.
 * @returns {number} The numeric weighting, or the default when not a number.
 */
export function coerceAssignmentWeighting(value: unknown): number {
  return typeof value === 'number' ? value : DEFAULT_WEIGHTING_VALUE;
}

/** Pre-indexed live weighting data used for constant-time task lookups. */
export interface TaskWeightingIndex {
  readonly assignmentWeighting: number | null;
  readonly taskWeightingById: ReadonlyMap<string, number>;
}

/**
 * Build a task-weighting index from a live definition partial.
 *
 * @param {object} partial - Live assignment-definition weighting data.
 * @param {number | null} partial.assignmentWeighting - Nullable assignment weighting.
 * @param {ReadonlyArray<TaskPartial>} partial.tasks - Live task weightings.
 * @returns {TaskWeightingIndex} An index for constant-time task-weight lookups.
 *
 * @remarks
 * Building the index once per partial keeps repeated effective-weight lookups
 * independent of the number of tasks.
 */
export function createTaskWeightingIndex(partial: {
  readonly assignmentWeighting: number | null;
  readonly tasks: ReadonlyArray<TaskPartial>;
}): TaskWeightingIndex {
  return {
    assignmentWeighting: partial.assignmentWeighting,
    taskWeightingById: new Map(
      partial.tasks.map((task) => [task.taskId, task.taskWeighting] as const)
    ),
  };
}

/**
 * Compute one task's effective weight from pre-indexed live weighting data.
 *
 * @param {TaskWeightingIndex} weightingIndex - Indexed live weighting data.
 * @param {string} taskId - Task identifier to resolve.
 * @returns {number | undefined} The effective weight, or `undefined` when the
 *   task is absent from the live partial.
 * @throws {Error} If the resolved effective weight is negative or non-finite.
 *
 * @remarks
 * A `null` assignment weighting intentionally retains the established meaning
 * of full default weight (`1`). Task weighting is required by `TaskPartial`; an
 * absent task ID is therefore unknown data, not a missing-weight default.
 */
export function computeEffectiveWeight(
  weightingIndex: TaskWeightingIndex,
  taskId: string
): number | undefined {
  const taskWeighting = weightingIndex.taskWeightingById.get(taskId);
  if (taskWeighting === undefined) {
    return undefined;
  }
  const effectiveWeight = (weightingIndex.assignmentWeighting ?? 1) * taskWeighting;
  if (!Number.isFinite(effectiveWeight)) {
    throw new TypeError(
      `computeEffectiveWeight: task '${taskId}' resolves to non-finite effective weight ${effectiveWeight}`
    );
  }
  if (effectiveWeight < 0) {
    throw new Error(
      `computeEffectiveWeight: task '${taskId}' resolves to negative effective weight ${effectiveWeight}`
    );
  }
  return effectiveWeight;
}

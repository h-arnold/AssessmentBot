/**
 * Multi-class selection reducer for the standalone Heatmaps page.
 *
 * @remarks
 * Owns the selection contract behind the Classes, Topics and Assignments controls:
 * a `SelectionState` records the selected class IDs, topic keys and assignment
 * definition keys, and this reducer owns every cascade between them. The reducer is
 * pure and deterministic: the selection model supplies an `AvailableDefinitions` map
 * (definitionKey → resolved primaryTopicKey for every definition present in the
 * currently loaded selected classes) at dispatch time, and the reducer never reaches
 * into class or definition documents itself.
 *
 * Action contract (the behaviour the implementation must satisfy):
 *
 * - `changeClassIds` replaces the selected classes with the given IDs,
 *   deduplicated, in input order. An empty list returns the frozen
 *   `INITIAL_SELECTION_STATE`, so clearing all classes also clears every topic and
 *   definition. A non-empty list keeps `classIds` and prunes the other selections
 *   against availability: topics survive while they appear as a `primaryTopicKey`
 *   in `availableDefinitions`, definitions while their key is present in the map.
 *   Widening the selection with a new class therefore keeps every still-valid
 *   selection, never auto-selects newly available definitions and never restores a
 *   pruned selection.
 * - `changeTopics` replaces `topicKeys` (deduplicated, input order) and narrows
 *   `definitionKeys` to definitions whose resolved topic is in the active topic
 *   set. A zero-topic selection means "no constraint": every current definition
 *   survives untouched. Narrowing never restores: a definition removed by an
 *   earlier cascade stays removed even when the topic set widens again or becomes
 *   unconstrained.
 * - `pruneToAvailable` runs the same availability prune without changing
 *   `classIds`. It exists for availability shrinking that is not a class
 *   change: a load failure drops a loaded class, and dispatching this action
 *   prunes the selections only that class provided. The facade dispatches it
 *   when a still-selected class settles with no document (a data-less
 *   rejection or `null` resolution); a cached-refetch rejection and a
 *   de-selection never dispatch it. Like every prune here, it never restores:
 *   a later class load does not resurrect a pruned selection.
 * - `changeDefinitions` replaces `definitionKeys` (deduplicated, input order) and
 *   leaves `classIds` and `topicKeys` untouched. The control only offers currently
 *   available definitions, so no availability re-check runs here.
 *
 * Every action returns a new state object and never mutates its inputs.
 */

/**
 * The definitions present in the currently loaded selected classes, keyed by
 * definition key with the resolved primary topic key as value. The selection
 * model derives this map at dispatch time; the reducer treats it as read-only input.
 */
export type AvailableDefinitions = ReadonlyMap<string, string>;

/**
 * Selection state for the standalone Heatmaps page: which classes, topic filters
 * and assignment definitions the teacher has chosen. Every array is deduplicated
 * and follows input (selection) order.
 */
export type SelectionState = Readonly<{
  /** Selected class IDs, in selection order. Empty when no class is chosen. */
  classIds: readonly string[];
  /** Selected topic keys filtering the definitions (empty means unconstrained). */
  topicKeys: readonly string[];
  /** Selected assignment definition keys, in click order. */
  definitionKeys: readonly string[];
}>;

/** Discriminated union of selection-cascade actions. */
export type SelectionCascadeAction =
  | {
      /** Replaces the selected classes and prunes the other selections against availability. */
      readonly type: 'changeClassIds';
      readonly classIds: readonly string[];
      readonly availableDefinitions: AvailableDefinitions;
    }
  | {
      /** Replaces the topic filter and narrows the definitions against availability. */
      readonly type: 'changeTopics';
      readonly topicKeys: readonly string[];
      readonly availableDefinitions: AvailableDefinitions;
    }
  | {
      /** Prunes selections against availability without changing the classes. */
      readonly type: 'pruneToAvailable';
      readonly availableDefinitions: AvailableDefinitions;
    }
  | {
      /** Replaces the definition selection; classes and topics stay untouched. */
      readonly type: 'changeDefinitions';
      readonly definitionKeys: readonly string[];
    };

/** The empty selection every reset converges on; frozen and shared. */
export const INITIAL_SELECTION_STATE: SelectionState = Object.freeze({
  classIds: [],
  topicKeys: [],
  definitionKeys: [],
});

/**
 * Deduplicates values while preserving first-occurrence input order.
 *
 * @param {readonly string[]} values - The values to deduplicate.
 * @returns {readonly string[]} The deduplicated values in input order.
 */
function dedupe(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

/**
 * Keeps the topic keys that still appear as a resolved topic in the
 * availability map.
 *
 * @param {readonly string[]} topicKeys - The topic keys to prune.
 * @param {AvailableDefinitions} availableDefinitions - The availability map.
 * @returns {readonly string[]} The surviving topic keys, in input order.
 */
function pruneTopics(
  topicKeys: readonly string[],
  availableDefinitions: AvailableDefinitions
): readonly string[] {
  const availableTopics = new Set(availableDefinitions.values());
  return topicKeys.filter((topicKey) => availableTopics.has(topicKey));
}

/**
 * Keeps the definition keys still present in the availability map.
 *
 * @param {readonly string[]} definitionKeys - The definition keys to prune.
 * @param {AvailableDefinitions} availableDefinitions - The availability map.
 * @returns {readonly string[]} The surviving definition keys, in input order.
 */
function pruneDefinitions(
  definitionKeys: readonly string[],
  availableDefinitions: AvailableDefinitions
): readonly string[] {
  return definitionKeys.filter((definitionKey) => availableDefinitions.has(definitionKey));
}

/**
 * Applies a selection action to the current selection state.
 *
 * @param {SelectionState} state - The current selection state.
 * @param {SelectionCascadeAction} action - The selection action to apply.
 * @returns {SelectionState} The next selection state; the inputs are never
 *   mutated.
 */
export function selectionCascadeReducer(
  state: SelectionState,
  action: SelectionCascadeAction
): SelectionState {
  switch (action.type) {
    case 'changeClassIds': {
      const classIds = dedupe(action.classIds);
      if (classIds.length === 0) {
        // Clearing all classes resets topics and definitions.
        return INITIAL_SELECTION_STATE;
      }
      return {
        classIds,
        topicKeys: pruneTopics(state.topicKeys, action.availableDefinitions),
        definitionKeys: pruneDefinitions(state.definitionKeys, action.availableDefinitions),
      };
    }
    case 'changeTopics': {
      const topicKeys = dedupe(action.topicKeys);
      if (topicKeys.length === 0) {
        // Zero topics means no constraint: the current definitions survive.
        return { ...state, topicKeys };
      }
      const activeTopics = new Set(topicKeys);
      const definitionKeys = state.definitionKeys.filter((definitionKey) => {
        const resolvedTopic = action.availableDefinitions.get(definitionKey);
        return resolvedTopic !== undefined && activeTopics.has(resolvedTopic);
      });
      return { ...state, topicKeys, definitionKeys };
    }
    case 'pruneToAvailable': {
      // The class selection is passed through untouched (same reference).
      return {
        classIds: state.classIds,
        topicKeys: pruneTopics(state.topicKeys, action.availableDefinitions),
        definitionKeys: pruneDefinitions(state.definitionKeys, action.availableDefinitions),
      };
    }
    case 'changeDefinitions': {
      return { ...state, definitionKeys: dedupe(action.definitionKeys) };
    }
    // No default: the action union is exhaustive, so TypeScript flags a missed action.
  }
}

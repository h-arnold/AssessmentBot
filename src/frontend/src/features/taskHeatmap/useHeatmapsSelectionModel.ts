/**
 * Selection model for the standalone Heatmaps page.
 *
 * @remarks
 * Owns the selection seam behind the Classes, Topics and Assignments controls.
 * `useHeatmapsSelectionState` instantiates the `selectionCascadeReducer`
 * (extracted from `useHeatmapsPageData` so the selection state has one owner);
 * `useHeatmapsSelectionModel` derives everything the cascade needs at dispatch
 * time, the option lists for the three controls, and the expanded assignment
 * instances for the selected definitions.
 *
 * **Availability.** The reducer is pure and never reaches into class documents,
 * so this module derives the `AvailableDefinitions` map (definitionKey →
 * resolved primaryTopicKey for every definition present in a loaded selected
 * class) from the loaded class documents and the warm-up definition partials,
 * and passes it to every availability-checked action at dispatch time. The map
 * is rebuilt whenever the loaded classes or the partials change.
 *
 * **Options.**
 * - Class options come from the warm-up `classPartials` dataset, sorted by
 *   display label with `(unnamed class)` for null names.
 * - Topic options are the unique resolved topics across the loaded selected
 *   classes, sorted by label.
 * - Definition options are the unique resolvable definitions across the loaded
 *   selected classes, in first-appearance order, narrowed to the active topic
 *   selection (a zero-topic selection leaves every definition visible).
 * - A definition whose partial cannot be resolved is omitted from the options
 *   silently. The selection bar renders the option lists, so it owns the
 *   omission warning; this module stays silent to keep one diagnostic per
 *   omitted assignment.
 * - The three lists are derived by the exported `deriveHeatmapsSelectionOptions`:
 *   the hook memoises its result and the shared test harness calls it directly,
 *   so the bar receives the lists as props instead of re-deriving them.
 *
 * **Expansion.** `expandDefinitionAssignmentIds` maps each selected definition
 * key to its assignment instances in the loaded selected classes, ordered by
 * definition selection order first and `ClassFull.assignments` order within
 * each class; a definition with no instance in a loaded class contributes
 * nothing for that class. The facade fetches one document per selected class
 * (the query seam is split out into `useHeatmapsClassQueries`, which owns the
 * per-class `useQueries` entries and the loaded/failed class sets), so
 * `loadedClasses` holds every loaded selected class and the expansion covers
 * all of them.
 *
 * **Loaded set.** A class is loaded while its query currently holds a document,
 * including cached data retained across a rejected refetch. The query seam's
 * `isPending` (no document yet) gates the loaded set and the surface's loading
 * state; its `isFetching` (any transport in flight, including refetches of
 * loaded queries) is only the refresh-busy signal. The model learns about a
 * shrink purely through the loaded classes it is given: when a still-selected
 * class settles with no document, the facade dispatches `pruneToAvailable` so
 * the selections prune against the shrunken availability map.
 */

import { useCallback, useMemo, useReducer } from 'react';
import type { Dispatch } from 'react';
import type { AssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { getAssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionUtilities';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassPartial } from '@/services/googleClassrooms/classPartialsService';
import { resolveClassDisplayName } from '../shared/classDisplay';
import {
  INITIAL_SELECTION_STATE,
  selectionCascadeReducer,
  type AvailableDefinitions,
  type SelectionCascadeAction,
  type SelectionState,
} from './selectionCascade';

/** One selectable option rendered by a Heatmaps selector control. */
export type HeatmapsSelectionOption = Readonly<{ value: string; label: string }>;

/** The three option lists the Heatmaps selector controls render. */
export type HeatmapsSelectionOptions = Readonly<{
  /** Class options from the warm-up class partials, sorted by display label. */
  classOptions: readonly HeatmapsSelectionOption[];
  /** Topic options from the loaded selected classes, unique and sorted by label. */
  topicOptions: readonly HeatmapsSelectionOption[];
  /** Definition options, one per resolvable definition, narrowed by the active topics. */
  definitionOptions: readonly HeatmapsSelectionOption[];
}>;

/** Selection state and dispatch, instantiated once by the owning surface hook. */
export type HeatmapsSelectionStateApi = Readonly<{
  /** Current selection state (classes, topics, definitions). */
  selection: SelectionState;
  /** Dispatch for the selection-cascade reducer. */
  dispatch: Dispatch<SelectionCascadeAction>;
}>;

/**
 * The first selected class ID, or null when no class is selected.
 *
 * @remarks Read as the first deferred class (single-class pipeline invocation
 * until the per-class analysis work) and as the first selected class
 * (surface-state inputs), so it lives with the selection seam.
 *
 * @param {readonly string[]} classIds - The selected class IDs in selection order.
 * @returns {string | null} The first selected class ID, or null when none is selected.
 */
export function getFirstSelectedClassId(classIds: readonly string[]): string | null {
  if (classIds.length === 0) {
    return null;
  }
  return classIds[0];
}

/**
 * Compares two string lists element-wise.
 *
 * @remarks Lives with the selection seam: its only consumer is the facade's
 * refresh-busy derivation, which compares the urgent and deferred selections'
 * `classIds` / `definitionKeys` to detect the deferral lag.
 *
 * @param {readonly string[]} left - The first list.
 * @param {readonly string[]} right - The other list.
 * @returns {boolean} `true` when both lists hold the same values in the same order.
 */
export function areStringArraysEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
}

/** Inputs the selection model derives from, supplied by the owning facade. */
export type HeatmapsSelectionModelInputs = Readonly<{
  /** Current selection state, from {@link useHeatmapsSelectionState}. */
  selection: SelectionState;
  /** Selection-cascade dispatch, from {@link useHeatmapsSelectionState}. */
  dispatch: Dispatch<SelectionCascadeAction>;
  /** Warm-up class-partials dataset (class options); null until ready. */
  classPartials: ClassPartial[] | null;
  /** Warm-up definition partials (label + topic resolution); null until ready. */
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null;
  /** Loaded documents of the currently selected classes. */
  loadedClasses: ReadonlyArray<ClassFull>;
}>;

/** Complete selection API consumed by the Heatmaps surface. */
export type HeatmapsSelectionModel = Readonly<{
  /** Current selection state (same reference as the state hook's). */
  selection: SelectionState;
  /** Class options derived from the warm-up class partials, sorted by label. */
  classOptions: readonly HeatmapsSelectionOption[];
  /** Topic options derived from the loaded selected classes, sorted by label. */
  topicOptions: readonly HeatmapsSelectionOption[];
  /** Definition options derived from the loaded selected classes, narrowed by the active topics. */
  definitionOptions: readonly HeatmapsSelectionOption[];
  /** Instance assignment IDs expanded from the selected definitions across the loaded classes. */
  expandedAssignmentIds: readonly string[];
  /** Select (or clear) the classes; atomically cascades topics + definitions via the reducer. */
  selectClasses: (classIds: readonly string[]) => void;
  /** Change the active topic set (narrows the definitions via the reducer). */
  changeTopics: (topicKeys: readonly string[]) => void;
  /** Change the definition selection. */
  changeDefinitions: (definitionKeys: readonly string[]) => void;
  /** Prune topics + definitions against current availability without changing the classes. */
  pruneToAvailable: () => void;
}>;

/**
 * Instantiate the selection state for the Heatmaps surface.
 *
 * @remarks
 * Extracted from `useHeatmapsPageData` so the reducer has one owner and the
 * facade consumes the selection model module for everything selection-shaped.
 *
 * @returns {HeatmapsSelectionStateApi} The selection state and its dispatch.
 */
export function useHeatmapsSelectionState(): HeatmapsSelectionStateApi {
  const [selection, dispatch] = useReducer(selectionCascadeReducer, INITIAL_SELECTION_STATE);
  return { selection, dispatch };
}

/**
 * Derive the availability map from the loaded selected classes.
 *
 * @param {ReadonlyArray<ClassFull>} loadedClasses - Loaded documents of the
 *   currently selected classes.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials -
 *   The warm-up definition partials used to resolve each definition's topic.
 * @returns {AvailableDefinitions} definitionKey → resolved primaryTopicKey for
 *   every resolvable definition present in a loaded selected class. Empty when
 *   the partials are not yet available.
 */
function deriveAvailableDefinitions(
  loadedClasses: ReadonlyArray<ClassFull>,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null
): AvailableDefinitions {
  const map = new Map<string, string>();
  if (assignmentDefinitionPartials === null) {
    return map;
  }
  for (const classFull of loadedClasses) {
    for (const assignment of classFull.assignments) {
      const definitionKey = assignment.assignmentDefinitionKey;
      if (map.has(definitionKey)) {
        continue;
      }
      const partial = getAssignmentDefinitionPartial(assignmentDefinitionPartials, definitionKey);
      if (partial !== null) {
        map.set(definitionKey, partial.primaryTopicKey);
      }
    }
  }
  return map;
}

/**
 * Expand selected definition keys into their assignment instance IDs.
 *
 * @param {readonly string[]} definitionKeys - The selected definition keys, in
 *   click order.
 * @param {ReadonlyArray<ClassFull>} loadedClasses - Loaded documents of the
 *   currently selected classes, in selected-class order.
 * @returns {readonly string[]} One entry per matching assignment instance,
 *   ordered by definition selection order first, then `ClassFull.assignments`
 *   order within each class. A definition with no instance in a loaded class
 *   contributes nothing for that class.
 */
export function expandDefinitionAssignmentIds(
  definitionKeys: readonly string[],
  loadedClasses: ReadonlyArray<ClassFull>
): readonly string[] {
  const instanceIds: string[] = [];
  for (const definitionKey of definitionKeys) {
    for (const classFull of loadedClasses) {
      for (const assignment of classFull.assignments) {
        if (assignment.assignmentDefinitionKey === definitionKey) {
          instanceIds.push(assignment.assignmentId);
        }
      }
    }
  }
  return instanceIds;
}

/**
 * Derive the class options from the warm-up class partials.
 *
 * @remarks Sorted by display label, with `(unnamed class)` for null names.
 *
 * @param {ClassPartial[] | null} classPartials - Warm-up class partials; null until ready.
 * @returns {readonly HeatmapsSelectionOption[]} The class options.
 */
function deriveClassOptions(
  classPartials: ClassPartial[] | null
): readonly HeatmapsSelectionOption[] {
  if (classPartials === null) {
    return [];
  }
  return classPartials
    .map((classPartial) => {
      return {
        value: classPartial.classId,
        label: resolveClassDisplayName(classPartial.className),
      };
    })
    .toSorted((left, right) => left.label.localeCompare(right.label));
}

/**
 * Resolve the definitions present in the loaded selected classes.
 *
 * @remarks A definition without a resolvable partial is omitted silently; the
 * selection bar, which renders the option lists, owns the omission warning.
 *
 * @param {ReadonlyArray<ClassFull>} loadedClasses - Loaded documents of the currently selected classes.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials - Warm-up definition partials; null until ready.
 * @returns {ReadonlyMap<string, AssignmentDefinitionPartial>} definitionKey → resolved partial, in first-appearance order.
 */
function resolveLoadedDefinitions(
  loadedClasses: ReadonlyArray<ClassFull>,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null
): ReadonlyMap<string, AssignmentDefinitionPartial> {
  const resolved = new Map<string, AssignmentDefinitionPartial>();
  if (assignmentDefinitionPartials === null) {
    return resolved;
  }
  for (const classFull of loadedClasses) {
    for (const assignment of classFull.assignments) {
      const definitionKey = assignment.assignmentDefinitionKey;
      if (resolved.has(definitionKey)) {
        continue;
      }
      const partial = getAssignmentDefinitionPartial(assignmentDefinitionPartials, definitionKey);
      if (partial !== null) {
        resolved.set(definitionKey, partial);
      }
    }
  }
  return resolved;
}

/**
 * Derive the topic options from the resolved loaded-class definitions.
 *
 * @remarks Unique `primaryTopicKey`/`primaryTopic` pairs, sorted by label.
 *
 * @param {ReadonlyMap<string, AssignmentDefinitionPartial>} resolvedDefinitions - definitionKey → resolved partial.
 * @returns {readonly HeatmapsSelectionOption[]} The topic options.
 */
function deriveTopicOptions(
  resolvedDefinitions: ReadonlyMap<string, AssignmentDefinitionPartial>
): readonly HeatmapsSelectionOption[] {
  const seen = new Set<string>();
  const collected: HeatmapsSelectionOption[] = [];
  for (const partial of resolvedDefinitions.values()) {
    if (seen.has(partial.primaryTopicKey)) {
      continue;
    }
    seen.add(partial.primaryTopicKey);
    collected.push({ value: partial.primaryTopicKey, label: partial.primaryTopic });
  }
  return collected.toSorted((left, right) => left.label.localeCompare(right.label));
}

/**
 * Derive the definition options from the resolved loaded-class definitions.
 *
 * @remarks One option per definition, in first-appearance order across the
 * loaded classes and never re-sorted by title, narrowed to the active topic
 * set; a zero-topic selection leaves every definition visible.
 *
 * @param {ReadonlyMap<string, AssignmentDefinitionPartial>} resolvedDefinitions - definitionKey → resolved partial.
 * @param {readonly string[]} topicKeys - The active topic selection.
 * @returns {readonly HeatmapsSelectionOption[]} The definition options.
 */
function deriveDefinitionOptions(
  resolvedDefinitions: ReadonlyMap<string, AssignmentDefinitionPartial>,
  topicKeys: readonly string[]
): readonly HeatmapsSelectionOption[] {
  const activeTopics = new Set(topicKeys);
  const collected: HeatmapsSelectionOption[] = [];
  for (const [definitionKey, partial] of resolvedDefinitions) {
    // A zero-topic selection means no constraint: every definition is offered.
    if (activeTopics.size > 0 && !activeTopics.has(partial.primaryTopicKey)) {
      continue;
    }
    collected.push({ value: definitionKey, label: partial.primaryTitle });
  }
  return collected;
}

/**
 * Derive the three selector option lists in one pass.
 *
 * @remarks
 * The single derivation of the Heatmaps selector options: the selection-model
 * hook memoises its result and the shared test harness calls it directly, so no
 * consumer re-derives the lists. A definition whose partial cannot be resolved
 * is omitted silently; the selection bar, which renders the lists, owns the
 * omission warning.
 *
 * @param {ClassPartial[] | null} classPartials - Warm-up class partials; null until ready.
 * @param {AssignmentDefinitionPartialsResponse | null} assignmentDefinitionPartials - Warm-up definition partials; null until ready.
 * @param {ReadonlyArray<ClassFull>} loadedClasses - Loaded documents of the currently selected classes.
 * @param {readonly string[]} topicKeys - The active topic selection (empty means no constraint).
 * @returns {HeatmapsSelectionOptions} The three option lists.
 */
export function deriveHeatmapsSelectionOptions(
  classPartials: ClassPartial[] | null,
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null,
  loadedClasses: ReadonlyArray<ClassFull>,
  topicKeys: readonly string[]
): HeatmapsSelectionOptions {
  const resolvedDefinitions = resolveLoadedDefinitions(loadedClasses, assignmentDefinitionPartials);
  return {
    classOptions: deriveClassOptions(classPartials),
    topicOptions: deriveTopicOptions(resolvedDefinitions),
    definitionOptions: deriveDefinitionOptions(resolvedDefinitions, topicKeys),
  };
}

/**
 * Derive the selection API for the Heatmaps surface.
 *
 * @remarks
 * Called after the class query so the loaded documents are available; the
 * owning facade instantiates {@link useHeatmapsSelectionState} first because
 * the class query is keyed on the selected classes.
 *
 * @param {HeatmapsSelectionModelInputs} inputs - Selection state, dispatch and
 *   the datasets the derivations read.
 * @returns {HeatmapsSelectionModel} The selection API.
 */
export function useHeatmapsSelectionModel(
  inputs: HeatmapsSelectionModelInputs
): HeatmapsSelectionModel {
  const { selection, dispatch, classPartials, assignmentDefinitionPartials, loadedClasses } =
    inputs;

  const availableDefinitions = useMemo<AvailableDefinitions>(
    () => deriveAvailableDefinitions(loadedClasses, assignmentDefinitionPartials),
    [loadedClasses, assignmentDefinitionPartials]
  );

  const { classOptions, topicOptions, definitionOptions } =
    useMemo<HeatmapsSelectionOptions>(() => {
      return deriveHeatmapsSelectionOptions(
        classPartials,
        assignmentDefinitionPartials,
        loadedClasses,
        selection.topicKeys
      );
    }, [assignmentDefinitionPartials, classPartials, loadedClasses, selection.topicKeys]);

  const expandedAssignmentIds = useMemo<readonly string[]>(
    () => expandDefinitionAssignmentIds(selection.definitionKeys, loadedClasses),
    [selection.definitionKeys, loadedClasses]
  );

  const selectClasses = useCallback(
    (classIds: readonly string[]): void => {
      dispatch({ type: 'changeClassIds', classIds, availableDefinitions });
    },
    [availableDefinitions, dispatch]
  );

  const changeTopics = useCallback(
    (topicKeys: readonly string[]): void => {
      dispatch({ type: 'changeTopics', topicKeys, availableDefinitions });
    },
    [availableDefinitions, dispatch]
  );

  const changeDefinitions = useCallback(
    (definitionKeys: readonly string[]): void => {
      dispatch({ type: 'changeDefinitions', definitionKeys });
    },
    [dispatch]
  );

  const pruneToAvailable = useCallback((): void => {
    dispatch({ type: 'pruneToAvailable', availableDefinitions });
  }, [availableDefinitions, dispatch]);

  return {
    selection,
    classOptions,
    topicOptions,
    definitionOptions,
    expandedAssignmentIds,
    selectClasses,
    changeTopics,
    changeDefinitions,
    pruneToAvailable,
  };
}

/**
 * Tests for the multi-class selection-cascade reducer (`selectionCascade`).
 *
 * The suite pins the selection contract behind the Heatmaps page's Classes,
 * Topics and Assignments controls: class selection changes prune the topic and
 * definition selections against the currently loaded classes only, topic
 * changes narrow the definitions, availability pruning drops vanished entries,
 * and no cascade ever restores a pruned selection — only the teacher can
 * re-select it.
 */

import { describe, expect, it } from 'vitest';
import { INITIAL_SELECTION_STATE, selectionCascadeReducer } from './selectionCascade';
import type {
  AvailableDefinitions,
  SelectionCascadeAction,
  SelectionState,
} from './selectionCascade';

/**
 * Builds the availability map the selection wiring derives from the currently
 * loaded selected classes: definitionKey → resolved primaryTopicKey.
 *
 * @param {ReadonlyArray<readonly [definitionKey: string, primaryTopicKey: string]>}
 *     entries - Definition and topic key pairs present in the loaded classes.
 * @returns {AvailableDefinitions} The availability map handed to the reducer
 *   actions.
 */
function availableDefinitions(
  entries: ReadonlyArray<readonly [definitionKey: string, primaryTopicKey: string]>
): AvailableDefinitions {
  return new Map(entries);
}

describe('selectionCascadeReducer — class selection changes', () => {
  it('keeps valid topic and definition selections when a second class widens the options', () => {
    const start: SelectionState = {
      classIds: ['class-a'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    };

    const next = selectionCascadeReducer(start, {
      type: 'changeClassIds',
      classIds: ['class-a', 'class-b'],
      // The widened availability now also carries class-b's definition, but
      // widening options must not auto-select it.
      availableDefinitions: availableDefinitions([
        ['def-alpha', 'topic-alpha'],
        ['def-beta', 'topic-beta'],
      ]),
    });

    expect(next).toEqual({
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    });
    // The reducer is pure: the previous state is left untouched.
    expect(start).toEqual({
      classIds: ['class-a'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    });
  });

  it('prunes selections that the remaining loaded classes no longer offer when a class is de-selected', () => {
    const start: SelectionState = {
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha', 'topic-beta'],
      definitionKeys: ['def-alpha', 'def-beta'],
    };

    // class-b is the only remaining selected class and it is still loaded, so
    // the caller supplies only its definition: class-a's selections disappear
    // with the class while class-b's survive.
    const next = selectionCascadeReducer(start, {
      type: 'changeClassIds',
      classIds: ['class-b'],
      availableDefinitions: availableDefinitions([['def-beta', 'topic-beta']]),
    });

    expect(next).toEqual({
      classIds: ['class-b'],
      topicKeys: ['topic-beta'],
      definitionKeys: ['def-beta'],
    });
  });

  it('prunes against loaded classes only while another class is unloaded and never restores later', () => {
    const start: SelectionState = {
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    };

    // class-b is selected but still loading, so the loaded remaining set is
    // empty: the de-selection of class-a prunes every selection even though
    // class-b will later prove to hold them.
    const pruned = selectionCascadeReducer(start, {
      type: 'changeClassIds',
      classIds: ['class-b'],
      availableDefinitions: availableDefinitions([]),
    });
    expect(pruned).toEqual({
      classIds: ['class-b'],
      topicKeys: [],
      definitionKeys: [],
    });

    // Once class-b finishes loading, a later class-selection change prunes
    // against its definitions — and the pruned selections stay removed.
    const afterLoad = selectionCascadeReducer(pruned, {
      type: 'changeClassIds',
      classIds: ['class-b'],
      availableDefinitions: availableDefinitions([['def-alpha', 'topic-alpha']]),
    });
    expect(afterLoad).toEqual({
      classIds: ['class-b'],
      topicKeys: [],
      definitionKeys: [],
    });
  });

  it('returns the frozen initial state when every class is cleared', () => {
    const start: SelectionState = {
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    };

    const next = selectionCascadeReducer(start, {
      type: 'changeClassIds',
      classIds: [],
      // Availability of the removed classes must not leak into the reset state.
      availableDefinitions: availableDefinitions([['def-alpha', 'topic-alpha']]),
    });

    expect(next).toBe(INITIAL_SELECTION_STATE);
    expect(next).toEqual({ classIds: [], topicKeys: [], definitionKeys: [] });
    expect(Object.isFrozen(next)).toBe(true);
  });
});

describe('selectionCascadeReducer — availability prune', () => {
  it('pruneToAvailable removes vanished definitions and topics without touching classIds', () => {
    const start: SelectionState = {
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha', 'topic-gamma'],
      definitionKeys: ['def-alpha', 'def-gamma'],
    };

    // A selected class's document vanished from the loaded set, so the caller
    // re-supplies the surviving availability only.
    const next = selectionCascadeReducer(start, {
      type: 'pruneToAvailable',
      availableDefinitions: availableDefinitions([['def-alpha', 'topic-alpha']]),
    });

    expect(next).toEqual({
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    });
    // The class selection is passed through untouched.
    expect(next.classIds).toBe(start.classIds);
  });
});

describe('selectionCascadeReducer — topic narrowing', () => {
  it('narrows definitions to the active topics, prunes nothing on zero topics and never restores', () => {
    const availability = availableDefinitions([
      ['def-alpha', 'topic-alpha'],
      ['def-beta', 'topic-beta'],
    ]);
    const start: SelectionState = {
      classIds: ['class-a'],
      topicKeys: ['topic-alpha', 'topic-beta'],
      definitionKeys: ['def-alpha', 'def-beta'],
    };

    const narrowed = selectionCascadeReducer(start, {
      type: 'changeTopics',
      topicKeys: ['topic-alpha'],
      availableDefinitions: availability,
    });
    expect(narrowed).toEqual({
      classIds: ['class-a'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    });

    // Zero topics means no constraint: the current definitions survive
    // untouched rather than being re-expanded to every available definition...
    const unconstrained = selectionCascadeReducer(narrowed, {
      type: 'changeTopics',
      topicKeys: [],
      availableDefinitions: availability,
    });
    expect(unconstrained).toEqual({
      classIds: ['class-a'],
      topicKeys: [],
      definitionKeys: ['def-alpha'],
    });

    // ...and widening the topic set never brings def-beta back.
    const widened = selectionCascadeReducer(narrowed, {
      type: 'changeTopics',
      topicKeys: ['topic-alpha', 'topic-beta'],
      availableDefinitions: availability,
    });
    expect(widened).toEqual({
      classIds: ['class-a'],
      topicKeys: ['topic-alpha', 'topic-beta'],
      definitionKeys: ['def-alpha'],
    });
  });
});

describe('selectionCascadeReducer — definition changes', () => {
  it('changeDefinitions replaces the definitions and leaves classIds and topicKeys untouched', () => {
    const start: SelectionState = {
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-alpha'],
    };

    const next = selectionCascadeReducer(start, {
      type: 'changeDefinitions',
      definitionKeys: ['def-beta', 'def-alpha'],
    });

    expect(next).toEqual({
      classIds: ['class-a', 'class-b'],
      topicKeys: ['topic-alpha'],
      definitionKeys: ['def-beta', 'def-alpha'],
    });
  });
});

describe('selectionCascadeReducer — duplicate values and idempotence', () => {
  it('deduplicates values in input order and stays idempotent on re-dispatch', () => {
    const classAction: SelectionCascadeAction = {
      type: 'changeClassIds',
      classIds: ['class-b', 'class-a', 'class-b'],
      availableDefinitions: availableDefinitions([
        ['def-alpha', 'topic-alpha'],
        ['def-beta', 'topic-beta'],
      ]),
    };
    const withClasses = selectionCascadeReducer(INITIAL_SELECTION_STATE, classAction);
    expect(withClasses.classIds).toEqual(['class-b', 'class-a']);

    const topicAction: SelectionCascadeAction = {
      type: 'changeTopics',
      topicKeys: ['topic-alpha', 'topic-alpha'],
      availableDefinitions: availableDefinitions([['def-alpha', 'topic-alpha']]),
    };
    const withTopics = selectionCascadeReducer(withClasses, topicAction);
    expect(withTopics.topicKeys).toEqual(['topic-alpha']);

    const definitionAction: SelectionCascadeAction = {
      type: 'changeDefinitions',
      definitionKeys: ['def-beta', 'def-alpha', 'def-beta'],
    };
    const withDefinitions = selectionCascadeReducer(withTopics, definitionAction);
    expect(withDefinitions.definitionKeys).toEqual(['def-beta', 'def-alpha']);

    // Repeating each action on its own result leaves the state unchanged.
    expect(selectionCascadeReducer(withClasses, classAction)).toEqual(withClasses);
    expect(selectionCascadeReducer(withTopics, topicAction)).toEqual(withTopics);
    expect(selectionCascadeReducer(withDefinitions, definitionAction)).toEqual(withDefinitions);
  });
});

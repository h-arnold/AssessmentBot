/**
 * Specification for the per-class query seam (`useHeatmapsClassQueries`).
 *
 * @remarks
 * Written red-first: this suite failed to resolve its import until the
 * green phase created `./useHeatmapsClassQueries`. The cases
 * pin the query-seam contract ("Query or transport additions", "Class
 * and option derivation", "Loading"):
 *
 * - one query entry per selected class, keyed `queryKeys.abClass(classId)` in
 *   selected-class order; removing a class stops only that query;
 * - topic and definition options derive from the loaded class documents only,
 *   unioned across them and deduplicated by definition key;
 * - the loaded set is classes whose query currently holds a document, including
 *   cached data retained across a rejected refetch. Only a data-less rejection
 *   (no cached document — a load-kind failure on first load or a re-load) or a
 *   `null` resolution shrinks the loaded set, and only then does
 *   `onLoadedSetShrink` fire; a cached-refetch rejection and a plain
 *   de-selection never do.
 *
 * Harness: the real React Query `useQueries` runs against the shared test query
 * client (`retry: false`), with `getABClassQueryOptions` mocked to control each
 * class read's outcome, so cache retention across a rejected refetch is real
 * React Query behaviour rather than a simulated result. The issued query list is
 * asserted through the mocked factory's calls and the query cache. Canonical
 * documents come from the committed `medium` profile; option expectations are
 * derived from the raw corpus by an independent walk, never from the production
 * derivation under test.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/query/queryKeys';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { AssignmentDefinitionPartialsResponseSchema } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { createTestQueryClient } from '@/test/dataAnalysis/heatmapFixtures';
import { createTestWrapper } from '@/test/heatmapsPageDataFixtures';
import classesByIdRaw from '@synthetic/medium/classesById.json?raw';
import assignmentDefinitionPartialsRaw from '@synthetic/medium/assignmentDefinitionPartials.json?raw';
import {
  deriveHeatmapsSelectionOptions,
  type HeatmapsSelectionOption,
} from './useHeatmapsSelectionModel';
import { useHeatmapsClassQueries } from './useHeatmapsClassQueries';

const mockGetABClassQueryOptions = vi.hoisted(() => vi.fn());

vi.mock('@/query/sharedQueries', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, getABClassQueryOptions: mockGetABClassQueryOptions };
});

/** Properties the hook under test consumes, as the facade binds them. */
type ClassQueriesHookProperties = Readonly<{
  classIds: readonly string[];
  onLoadedSetShrink: () => void;
}>;

/** One controlled `getABClass` read outcome. */
type ClassRead = () => Promise<ClassFull | null>;

/** The raw committed `medium` class shape the oracle walks (identifier fields only). */
type RawMediumClass = Readonly<{
  assignments: ReadonlyArray<Readonly<{ assignmentDefinitionKey: string }>>;
}>;

/** The raw committed `medium` definition-partial shape the oracle walks. */
type RawDefinitionPartial = Readonly<{
  definitionKey: string;
  primaryTitle: string;
  primaryTopicKey: string;
  primaryTopic: string;
}>;

const MEDIUM_RAW_CLASSES = JSON.parse(classesByIdRaw) as Record<string, RawMediumClass | undefined>;
const MEDIUM_RAW_PARTIALS = JSON.parse(
  assignmentDefinitionPartialsRaw
) as ReadonlyArray<RawDefinitionPartial>;

/** The warm-up definition partials validated through the real response schema. */
const MEDIUM_DEFINITION_PARTIALS: AssignmentDefinitionPartialsResponse =
  AssignmentDefinitionPartialsResponseSchema.parse(MEDIUM_RAW_PARTIALS);

/**
 * Select a raw `medium` class record, tripping on a missing profile entry.
 *
 * @param {string} classId - The class ID to select.
 * @returns {RawMediumClass} The raw committed record.
 */
function rawMediumClass(classId: string): RawMediumClass {
  const record = MEDIUM_RAW_CLASSES[classId];
  if (record === undefined) {
    throw new Error(`useHeatmapsClassQueries spec: medium profile has no ${classId}.`);
  }
  return record;
}

/**
 * Load a canonical `medium` class document through the real read schema.
 *
 * @param {string} classId - The class ID to load.
 * @returns {ClassFull} A detached, validated class document.
 */
function mediumClassDocument(classId: string): ClassFull {
  return ClassFullSchema.parse(rawMediumClass(classId));
}

/**
 * Derive the expected definition options from the raw corpus.
 *
 * @remarks Independent oracle: walks the committed classes and partials directly,
 * collecting each selected class's resolvable definitions once, in selected-class
 * first-appearance order, labelled by the partial's `primaryTitle`.
 *
 * @param {readonly string[]} classIds - The selected class IDs, in selection order.
 * @returns {readonly HeatmapsSelectionOption[]} The expected definition options.
 */
function expectedDefinitionOptions(
  classIds: readonly string[]
): readonly HeatmapsSelectionOption[] {
  const seen = new Set<string>();
  const options: HeatmapsSelectionOption[] = [];
  for (const classId of classIds) {
    for (const assignment of rawMediumClass(classId).assignments) {
      const definitionKey = assignment.assignmentDefinitionKey;
      if (seen.has(definitionKey)) {
        continue;
      }
      seen.add(definitionKey);
      const partial = MEDIUM_RAW_PARTIALS.find(
        (candidate) => candidate.definitionKey === definitionKey
      );
      if (partial !== undefined) {
        options.push({ value: partial.definitionKey, label: partial.primaryTitle });
      }
    }
  }
  return options;
}

/**
 * Derive the expected topic options from the raw corpus.
 *
 * @remarks Independent oracle: unique `primaryTopicKey`/`primaryTopic` pairs
 * behind the selected classes' resolvable definitions, sorted by label.
 *
 * @param {readonly string[]} classIds - The selected class IDs, in selection order.
 * @returns {readonly HeatmapsSelectionOption[]} The expected topic options.
 */
function expectedTopicOptions(classIds: readonly string[]): readonly HeatmapsSelectionOption[] {
  const seen = new Set<string>();
  const options: HeatmapsSelectionOption[] = [];
  for (const classId of classIds) {
    for (const assignment of rawMediumClass(classId).assignments) {
      const partial = MEDIUM_RAW_PARTIALS.find(
        (candidate) => candidate.definitionKey === assignment.assignmentDefinitionKey
      );
      if (partial === undefined || seen.has(partial.primaryTopicKey)) {
        continue;
      }
      seen.add(partial.primaryTopicKey);
      options.push({ value: partial.primaryTopicKey, label: partial.primaryTopic });
    }
  }
  return options.toSorted((left, right) => left.label.localeCompare(right.label));
}

/**
 * Control each class read's outcome through the mocked shared query factory.
 *
 * @remarks The factory keeps the shared `queryKeys.abClass(classId)` key so the
 * issued queries stay identifiable; a read for an unmocked class trips the guard
 * instead of hanging.
 *
 * @param {Readonly<Record<string, ClassRead>>} reads - Outcome per class ID.
 * @returns {void}
 */
function mockClassReads(reads: Readonly<Record<string, ClassRead | undefined>>): void {
  mockGetABClassQueryOptions.mockImplementation((classId: string) => {
    const read = reads[classId];
    if (read === undefined) {
      throw new Error(`useHeatmapsClassQueries spec: unexpected class read for ${classId}`);
    }
    return { queryKey: queryKeys.abClass(classId), queryFn: () => read() };
  });
}

/**
 * Create a fresh test query client and its `renderHook` wrapper.
 *
 * @returns {object} The query client and provider wrapper.
 */
function createClassQueriesHarness(): {
  queryClient: QueryClient;
  wrapper: ReturnType<typeof createTestWrapper>;
} {
  const queryClient = createTestQueryClient();
  return { queryClient, wrapper: createTestWrapper(queryClient) };
}

/**
 * Render the hook under test with the given selection properties.
 *
 * @param {ClassQueriesHookProperties} properties - Class IDs and the shrink callback.
 * @param {ReturnType<typeof createTestWrapper>} wrapper - Query-client provider wrapper.
 * @returns {ReturnType<typeof renderHook>} The render view.
 */
function renderClassQueries(
  properties: ClassQueriesHookProperties,
  wrapper: ReturnType<typeof createTestWrapper>
) {
  return renderHook(
    (current: ClassQueriesHookProperties) =>
      useHeatmapsClassQueries(current.classIds, current.onLoadedSetShrink),
    { initialProps: properties, wrapper }
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('useHeatmapsClassQueries', () => {
  it('issues one class query per selected class and stops only the removed class query', async () => {
    mockClassReads({
      'class-1': () => Promise.resolve(mediumClassDocument('class-1')),
      'class-2': () => Promise.resolve(mediumClassDocument('class-2')),
    });
    const onLoadedSetShrink = vi.fn();
    const { queryClient, wrapper } = createClassQueriesHarness();
    const view = renderClassQueries(
      { classIds: ['class-1', 'class-2'], onLoadedSetShrink },
      wrapper
    );

    await waitFor(() => expect(view.result.current.loadedClassIds).toEqual(['class-1', 'class-2']));
    expect(mockGetABClassQueryOptions).toHaveBeenCalledWith('class-1');
    expect(mockGetABClassQueryOptions).toHaveBeenCalledWith('class-2');
    // Per-key cache lookups: the cache holds each class's query entry. Cache
    // iteration order is not a documented React Query guarantee, so the issued
    // set is not asserted as an ordered list.
    expect(
      queryClient.getQueryCache().find({ queryKey: queryKeys.abClass('class-1') })
    ).toBeDefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: queryKeys.abClass('class-2') })
    ).toBeDefined();

    const readCallsBeforeRemoval = mockGetABClassQueryOptions.mock.calls.length;
    await act(async () => {
      view.rerender({ classIds: ['class-2'], onLoadedSetShrink });
    });
    await waitFor(() => expect(view.result.current.loadedClassIds).toEqual(['class-2']));

    expect(view.result.current.queryResults).toHaveLength(1);
    expect(view.result.current.classDocuments.map((entry) => entry.classId)).toEqual(['class-2']);

    // The options follow the shrunk documents: the removed class contributes no
    // entries and no first-appearance position. The medium corpus gives every
    // class the same definition set, so the observable consequence is the
    // recomputed first-appearance order, which now starts from class-2 alone.
    const optionsAfterRemoval = deriveHeatmapsSelectionOptions(
      null,
      MEDIUM_DEFINITION_PARTIALS,
      view.result.current.classDocuments.map((entry) => entry.classFull),
      []
    );
    expect(optionsAfterRemoval.definitionOptions).toEqual(expectedDefinitionOptions(['class-2']));
    expect(optionsAfterRemoval.topicOptions).toEqual(expectedTopicOptions(['class-2']));

    const readsAfterRemoval = mockGetABClassQueryOptions.mock.calls
      .slice(readCallsBeforeRemoval)
      .map((call) => call[0]);
    expect(readsAfterRemoval).not.toContain('class-1');
    expect(
      queryClient
        .getQueryCache()
        .find({ queryKey: queryKeys.abClass('class-1') })
        ?.getObserversCount()
    ).toBe(0);
    expect(
      queryClient
        .getQueryCache()
        .find({ queryKey: queryKeys.abClass('class-2') })
        ?.getObserversCount()
    ).toBe(1);
    expect(onLoadedSetShrink).not.toHaveBeenCalled();
  });

  it('unions topic and definition options across two loaded selected classes', async () => {
    mockClassReads({
      'class-1': () => Promise.resolve(mediumClassDocument('class-1')),
      'class-2': () => Promise.resolve(mediumClassDocument('class-2')),
    });
    const onLoadedSetShrink = vi.fn();
    const { wrapper } = createClassQueriesHarness();
    const { result } = renderClassQueries(
      { classIds: ['class-1', 'class-2'], onLoadedSetShrink },
      wrapper
    );

    await waitFor(() => expect(result.current.loadedClassIds).toEqual(['class-1', 'class-2']));
    expect(result.current.classDocuments.map((entry) => entry.classId)).toEqual([
      'class-1',
      'class-2',
    ]);
    expect(onLoadedSetShrink).not.toHaveBeenCalled();

    const loadedDocuments = result.current.classDocuments.map((entry) => entry.classFull);
    const options = deriveHeatmapsSelectionOptions(
      null,
      MEDIUM_DEFINITION_PARTIALS,
      loadedDocuments,
      []
    );

    // The union contains each class's resolvable definitions, deduplicated by
    // definition key in selected-class first-appearance order, plus the topic
    // pairs behind them — as walked independently over the raw corpus.
    expect(options.definitionOptions).toEqual(expectedDefinitionOptions(['class-1', 'class-2']));
    expect(options.topicOptions).toEqual(expectedTopicOptions(['class-1', 'class-2']));
  });

  it('derives options from the loaded classes only while another selected class is still loading', async () => {
    mockClassReads({
      'class-1': () => Promise.resolve(mediumClassDocument('class-1')),
      // Never settles: models a selected class whose query stays pending.
      'class-2': () => new Promise<ClassFull | null>(() => {}),
    });
    const onLoadedSetShrink = vi.fn();
    const { wrapper } = createClassQueriesHarness();
    const { result } = renderClassQueries(
      { classIds: ['class-1', 'class-2'], onLoadedSetShrink },
      wrapper
    );

    await waitFor(() => expect(result.current.loadedClassIds).toEqual(['class-1']));

    expect(result.current.classDocuments.map((entry) => entry.classId)).toEqual(['class-1']);
    expect(result.current.failedClassIds).toEqual([]);
    expect(result.current.queryResults[1]?.isPending).toBe(true);
    expect(onLoadedSetShrink).not.toHaveBeenCalled();

    const loadedDocuments = result.current.classDocuments.map((entry) => entry.classFull);
    const options = deriveHeatmapsSelectionOptions(
      null,
      MEDIUM_DEFINITION_PARTIALS,
      loadedDocuments,
      []
    );

    expect(options.definitionOptions).toEqual(expectedDefinitionOptions(['class-1']));
    expect(options.topicOptions).toEqual(expectedTopicOptions(['class-1']));
  });

  it('keeps a cached class loaded through a refresh rejection and calls the shrink callback only for a data-less rejection', async () => {
    // A refresh rejection on a class holding cached data: React Query retains the
    // document, so the class stays loaded and the shrink callback never fires.
    // The class-2 read outcome is swapped to a rejection before the refresh.
    let classTwoOutcome: Promise<ClassFull | null> = Promise.resolve(
      mediumClassDocument('class-2')
    );
    mockClassReads({
      'class-1': () => Promise.resolve(mediumClassDocument('class-1')),
      'class-2': () => classTwoOutcome,
    });
    const onLoadedSetShrink = vi.fn();
    const { wrapper } = createClassQueriesHarness();
    const view = renderClassQueries(
      { classIds: ['class-1', 'class-2'], onLoadedSetShrink },
      wrapper
    );

    await waitFor(() => expect(view.result.current.loadedClassIds).toEqual(['class-1', 'class-2']));
    classTwoOutcome = Promise.reject(new Error('Refresh rejected for class-2'));
    await act(async () => {
      view.result.current.refetch();
    });
    await waitFor(() => expect(view.result.current.isFetching).toBe(false));

    expect(view.result.current.loadedClassIds).toEqual(['class-1', 'class-2']);
    expect(view.result.current.failedClassIds).toEqual([]);
    expect(view.result.current.classDocuments.map((entry) => entry.classId)).toEqual([
      'class-1',
      'class-2',
    ]);
    expect(onLoadedSetShrink).not.toHaveBeenCalled();

    // A data-less rejection (no cached document — a first-load failure here)
    // removes the class from the loaded set, lists it as failed and calls the
    // shrink callback exactly once, per the loaded-set shrink contract.
    mockClassReads({
      'class-1': () => Promise.resolve(mediumClassDocument('class-1')),
      'class-2': () => Promise.reject(new Error('First load rejected for class-2')),
    });
    const { wrapper: datalessWrapper } = createClassQueriesHarness();
    const datalessView = renderClassQueries(
      { classIds: ['class-1', 'class-2'], onLoadedSetShrink },
      datalessWrapper
    );

    await waitFor(() => expect(datalessView.result.current.failedClassIds).toEqual(['class-2']));
    expect(datalessView.result.current.loadedClassIds).toEqual(['class-1']);
    expect(datalessView.result.current.classDocuments.map((entry) => entry.classId)).toEqual([
      'class-1',
    ]);
    expect(onLoadedSetShrink).toHaveBeenCalledTimes(1);
  });
});

/**
 * Tests for the standalone Heatmaps orchestration helpers.
 *
 * @remarks
 * The cases pin each helper's documented contract: the global fetching signal
 * over the three owned query families, the refresh signal that also covers the
 * deferred-selection lag, and the first-loaded-class derivation in
 * selected-class order.
 */

import type { UseQueryResult } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  computeFirstLoadedClass,
  isAnyHeatmapQueryFetching,
  isHeatmapsRefreshing,
} from './useHeatmapsPageData.helpers';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { SelectionState } from './selectionCascade';
import type { HeatmapsClassDocument } from './useHeatmapsClassQueries';
import { createMetadataRefreshFixture } from '@/test/abClass/metadataRefreshFixtures';

/** A selection state used as both urgent and deferred unless overridden. */
const BASE_SELECTION: SelectionState = {
  classIds: ['class-a'],
  topicKeys: [],
  definitionKeys: [],
};

/** A selection state whose class IDs lag behind the urgent state. */
const LAGGING_CLASS_SELECTION: SelectionState = {
  ...BASE_SELECTION,
  classIds: [],
};

/** A selection state whose definition keys lag behind the urgent state. */
const LAGGING_DEFINITION_SELECTION: SelectionState = {
  ...BASE_SELECTION,
  definitionKeys: ['definition-a'],
};

/**
 * Build a fake query result carrying only the fetching flag.
 * @param {boolean} isFetching - Whether the query reports itself as fetching.
 * @returns {UseQueryResult<Shape>} The fake query result.
 */
function createQuery<Shape>(isFetching: boolean): UseQueryResult<Shape> {
  return { isFetching } as unknown as UseQueryResult<Shape>;
}

/** The ADP query result, not fetching. */
const IDLE_ADP_QUERY = createQuery<AssignmentDefinitionPartialsResponse>(false);

/** The assignment query results, not fetching. */
const IDLE_ASSIGNMENT_QUERIES = [createQuery<AssignmentFull | null>(false)];

describe('isAnyHeatmapQueryFetching', () => {
  it('reports true when a class query fetches', () => {
    expect(isAnyHeatmapQueryFetching(true, IDLE_ADP_QUERY, IDLE_ASSIGNMENT_QUERIES)).toBe(true);
  });

  it('reports true when the ADP query fetches', () => {
    expect(
      isAnyHeatmapQueryFetching(
        false,
        createQuery<AssignmentDefinitionPartialsResponse>(true),
        IDLE_ASSIGNMENT_QUERIES
      )
    ).toBe(true);
  });

  it('reports true when any assignment query fetches', () => {
    expect(
      isAnyHeatmapQueryFetching(false, IDLE_ADP_QUERY, [
        createQuery<AssignmentFull | null>(false),
        createQuery<AssignmentFull | null>(true),
      ])
    ).toBe(true);
  });

  it('reports false when no owned query fetches', () => {
    expect(isAnyHeatmapQueryFetching(false, IDLE_ADP_QUERY, IDLE_ASSIGNMENT_QUERIES)).toBe(false);
    expect(isAnyHeatmapQueryFetching(false, IDLE_ADP_QUERY, [])).toBe(false);
  });
});

describe('isHeatmapsRefreshing', () => {
  it('reports true when an owned query fetches', () => {
    expect(
      isHeatmapsRefreshing(
        true,
        IDLE_ADP_QUERY,
        IDLE_ASSIGNMENT_QUERIES,
        BASE_SELECTION,
        BASE_SELECTION
      )
    ).toBe(true);
  });

  it('reports true when the deferred class selection lags the urgent selection', () => {
    expect(
      isHeatmapsRefreshing(
        false,
        IDLE_ADP_QUERY,
        IDLE_ASSIGNMENT_QUERIES,
        BASE_SELECTION,
        LAGGING_CLASS_SELECTION
      )
    ).toBe(true);
  });

  it('reports true when the deferred definition selection lags the urgent selection', () => {
    expect(
      isHeatmapsRefreshing(
        false,
        IDLE_ADP_QUERY,
        IDLE_ASSIGNMENT_QUERIES,
        BASE_SELECTION,
        LAGGING_DEFINITION_SELECTION
      )
    ).toBe(true);
  });

  it('reports false when only the deferred topic selection lags', () => {
    expect(
      isHeatmapsRefreshing(false, IDLE_ADP_QUERY, IDLE_ASSIGNMENT_QUERIES, BASE_SELECTION, {
        ...BASE_SELECTION,
        topicKeys: ['topic-a'],
      })
    ).toBe(false);
  });

  it('reports false when nothing fetches and the pipeline inputs agree', () => {
    expect(
      isHeatmapsRefreshing(false, IDLE_ADP_QUERY, IDLE_ASSIGNMENT_QUERIES, BASE_SELECTION, {
        ...BASE_SELECTION,
      })
    ).toBe(false);
  });
});

describe('computeFirstLoadedClass', () => {
  it('returns null when no class document is loaded', () => {
    expect(computeFirstLoadedClass([])).toBeNull();
  });

  it('returns the first loaded class in selected order', () => {
    const first = createMetadataRefreshFixture('small').classFull;
    const second = createMetadataRefreshFixture('medium').classFull;
    const documents: readonly HeatmapsClassDocument[] = [
      { classId: first.classId, classFull: first },
      { classId: second.classId, classFull: second },
    ];

    expect(computeFirstLoadedClass(documents)).toBe(first);
    expect(computeFirstLoadedClass(documents.slice(1))).toBe(second);
  });
});

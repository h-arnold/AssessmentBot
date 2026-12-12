/**
 * Mock factories for the `useHeatmapsPageData` hook specs: identity-stable
 * warm-up dataset results and a `QueriesObserver`-mirroring `useQueries`
 * double installer.
 */

import { replaceEqualDeep } from '@tanstack/react-query';
import type { Mock } from 'vitest';
import {
  createAssignmentDefinitionPartials,
  createClassPartials,
  createDatasetState,
  createMockQueryResult,
} from '../heatmapsPageDataFixtures';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';

/**
 * The ready dataset results, built once per dataset key and shared by every
 * later call. React Query serves one data object per query from its cache and
 * the hook's memo chain keys on that identity, so a fresh fixture per call
 * would re-run every derivation on each render. The cached objects are shared
 * for the module's lifetime and must stay read-only.
 */
const readyResultsByDatasetKey = new Map<
  StartupWarmupDatasetKey,
  ReturnType<typeof createReadyHeatmapsDatasetResult>
>();

/**
 * Build the ready dataset result used by the Heatmaps page-data hook specs.
 *
 * @param {StartupWarmupDatasetKey} datasetKey - The dataset requested by the hook.
 * @returns {object} A ready query and dataset-state pair with stable identity.
 */
export function createReadyHeatmapsDatasetResult(datasetKey: StartupWarmupDatasetKey): {
  query: ReturnType<typeof createMockQueryResult<unknown>>;
  datasetState: ReturnType<typeof createDatasetState>;
} {
  const cached = readyResultsByDatasetKey.get(datasetKey);
  if (cached !== undefined) {
    return cached;
  }
  const result = {
    query: createMockQueryResult<unknown>({
      data: getHeatmapsDatasetData(datasetKey),
    }),
    datasetState: createDatasetState(),
  };
  readyResultsByDatasetKey.set(datasetKey, result);
  return result;
}

/**
 * Select the fixture supported by the Heatmaps hook and reject unsupported keys.
 *
 * @param {StartupWarmupDatasetKey} datasetKey - The requested startup dataset.
 * @returns {unknown} The corresponding fixture data.
 */
function getHeatmapsDatasetData(datasetKey: StartupWarmupDatasetKey): unknown {
  switch (datasetKey) {
    case 'classPartials': {
      return createClassPartials();
    }
    case 'assignmentDefinitionPartials': {
      return createAssignmentDefinitionPartials();
    }
    default: {
      throw new Error(`Unsupported Heatmaps dataset: ${datasetKey}`);
    }
  }
}

/**
 * Install a `useQueries` double that mirrors `QueriesObserver`'s reference
 * behaviour.
 *
 * @remarks
 * Two caches, both held in this call's closure so each install starts empty
 * and `vi.resetAllMocks` cannot carry results between tests:
 *
 * - Per query result: a real observer returns the same result object while a
 *   query's observable state is unchanged. The result doubles rebuild their
 *   objects per render (with fresh `refetch` and `promise` members), so the
 *   installer caches the previous result per query key and reuses it while the
 *   fresh result's observable state is unchanged. The signature covers every
 *   member a real result carries except functions and promises, and keys
 *   `Error` members on identity so a fresh rejection object per wave stays
 *   observable to the hook's read-state classification.
 * - Per combine output: `QueriesObserver` stabilises the `combine` result with
 *   `replaceEqualDeep` for an unchanged query-key list, mirroring
 *   `useHeatmapsPageData.preview.spec.ts`'s own `installUseQueriesMock`.
 *
 * @param {Mock} queriesMock - The hoisted `useQueries` double to bind.
 * @param {Mock} queryMock - The hoisted `useQuery` double producing the
 *   per-query results.
 * @returns {void}
 */
export function installStabilisedUseQueriesMock(queriesMock: Mock, queryMock: Mock): void {
  const stableResultsByQueryKey = new Map<string, { signature: string; result: unknown }>();
  const previousCombinedByQueryKeys = new Map<string, unknown>();
  let nextErrorIdentity = 0;
  const errorIdentities = new WeakMap<object, number>();

  /**
   * Signs a query result's observable state, omitting the members the doubles
   * rebuild per call and keying `Error` members on identity.
   * @param {unknown} result - The fresh query result from the double.
   * @returns {string} The observable-state signature.
   */
  function observableSignature(result: unknown): string {
    return JSON.stringify(result, (_key, value) => {
      if (typeof value === 'function') {
        return null;
      }
      if (value instanceof Promise) {
        return '<promise>';
      }
      if (value instanceof Error) {
        let identity = errorIdentities.get(value);
        if (identity === undefined) {
          identity = nextErrorIdentity;
          nextErrorIdentity += 1;
          errorIdentities.set(value, identity);
        }
        return { __errorIdentity: identity };
      }
      return value;
    });
  }

  /**
   * Reads one query's result through the double, reusing the previous result
   * object while its observable state is unchanged.
   * @param {unknown} queryOptions - The query options the hook supplied.
   * @returns {unknown} The stable result object.
   */
  function stableQueryResult(queryOptions: unknown): unknown {
    const fresh = queryMock(queryOptions);
    const queryKey = (queryOptions as { queryKey?: unknown } | null)?.queryKey ?? null;
    const signature = observableSignature(fresh);
    const cached = stableResultsByQueryKey.get(JSON.stringify(queryKey));
    if (cached?.signature === signature) {
      return cached.result;
    }
    stableResultsByQueryKey.set(JSON.stringify(queryKey), { signature, result: fresh });
    return fresh;
  }

  queriesMock.mockImplementation(
    (options: {
      queries: ReadonlyArray<unknown>;
      combine?: (results: ReadonlyArray<unknown>) => unknown;
    }) => {
      const results = options.queries.map((query) => stableQueryResult(query));
      if (typeof options.combine !== 'function') {
        return results;
      }
      const combined = options.combine(results);
      const queryKeys = options.queries
        // An unconfigured options double returns undefined; pass it through
        // rather than crashing on the site key.
        .map((query) => JSON.stringify((query as { queryKey?: unknown } | null)?.queryKey ?? null))
        .join('|');
      const stableCombined = replaceEqualDeep(previousCombinedByQueryKeys.get(queryKeys), combined);
      previousCombinedByQueryKeys.set(queryKeys, stableCombined);
      return stableCombined;
    }
  );
}

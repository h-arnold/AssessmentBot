/**
 * Typed handles and shared setup for the `useHeatmapsPageData` hook specs.
 *
 * @remarks
 * Import `./useHeatmapsPageData.mockSetup` before the production hook so the
 * doubles register first; this module only binds the handles and supplies the
 * per-spec harness, so it stays free of registration side effects.
 */

import { createElement, type JSX, type ReactNode } from 'react';
import { App } from 'antd';
import type { QueryClient } from '@tanstack/react-query';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import { createTestWrapper } from '@/test/heatmapsPageDataFixtures';
import { createTestQueryClient } from '@/test/dataAnalysis/heatmapFixtures';
import {
  createReadyHeatmapsDatasetResult,
  installStabilisedUseQueriesMock,
} from './hookMockFactories';
import {
  heatmapsPageDataMockHandles,
  type HeatmapsPageDataMockHandles,
} from './useHeatmapsPageDataMockHandles';

/**
 * Reads the hoisted doubles published by `useHeatmapsPageData.mockSetup`.
 *
 * @returns {HeatmapsPageDataMockHandles} The registered doubles.
 */
function getMockHandles(): HeatmapsPageDataMockHandles {
  const handles = heatmapsPageDataMockHandles.current;
  if (handles == null) {
    throw new Error(
      'useHeatmapsPageDataSpecMocks: import useHeatmapsPageData.mockSetup before this module.'
    );
  }
  return handles;
}

/** Typed handles onto the doubles registered by `useHeatmapsPageData.mockSetup`. */
export const heatmapsPageDataMocks = getMockHandles();

/**
 * Installs the dynamic query mock, including React Query's combine callback.
 *
 * @remarks
 * Delegates to the shared `QueriesObserver`-mirroring installer: per-query
 * results and the `combine` output keep their identities while their contents
 * are unchanged, as the real `useQueries` provides, so the hook's memo chain
 * does not re-run on an unrelated render.
 *
 * @returns {void}
 */
export function installUseQueriesMock(): void {
  const { mockUseQueries: useQueriesMock, mockUseQuery: useQueryMock } = heatmapsPageDataMocks;
  installStabilisedUseQueriesMock(useQueriesMock, useQueryMock);
}

/**
 * Creates a fresh query client and its `renderHook` wrapper, then installs the
 * dynamic query mock. The wrapper mounts the real Ant Design `App` host the
 * hook needs to publish its partial-class notice through `App.useApp()`.
 *
 * @returns {object} The query client and its wrapper component.
 */
export function createHeatmapsPageDataHarness(): {
  queryClient: QueryClient;
  wrapper: (properties: Readonly<{ children: ReactNode }>) => JSX.Element;
} {
  const queryClient = createTestQueryClient();
  installUseQueriesMock();
  const queryWrapper = createTestWrapper(queryClient);
  /**
   * Wraps the query provider in the real App notification host.
   * @param {Readonly<{children: ReactNode}>} properties - The hook consumer.
   * @returns {JSX.Element} The hosted tree.
   */
  function AppHostedWrapper(properties: Readonly<{ children: ReactNode }>): JSX.Element {
    return createElement(App, null, createElement(queryWrapper, null, properties.children));
  }
  return { queryClient, wrapper: AppHostedWrapper };
}

/**
 * Configures both selector datasets as trustworthily ready.
 *
 * @returns {void}
 */
export function mockWarmupDatasetsReady(): void {
  heatmapsPageDataMocks.mockUsePageDataset.mockImplementation(
    (datasetKey: StartupWarmupDatasetKey) => createReadyHeatmapsDatasetResult(datasetKey)
  );
}

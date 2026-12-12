/**
 * Scenario and notification-host support for the Heatmaps multi-class suites.
 *
 * @remarks
 * Serves the suites that exercise the real `useHeatmapsPageData` hook and the
 * real `HeatmapBuilderSurface` over the per-class query doubles:
 *
 * - warm-up dataset doubles built on the canonical `medium` corpus (class
 *   partials from the shared selection-bar harness, definition partials from
 *   the schema-validated pipeline fixtures), with overridable definition
 *   dataset scenarios for the blocking-option-content cases;
 * - per-key class-query "waves" a test can mutate between renders, so each
 *   settlement wave (initial settle, refetch rejection, recovery) is driven
 *   explicitly;
 * - per-class pipeline doubles that analyse one class per call and project one
 *   row per analysed class;
 * - a real Ant Design `App` host whose notification API is captured through a
 *   probe sibling, so suites spy on the sticky partial-class warning without
 *   mocking `App.useApp`.
 *
 * Import the `@/test/abClass/postAnalysisHookMockSetup` and
 * `@/test/taskHeatmap/useHeatmapsPageData.mockSetup` registration modules
 * before this module so the doubles are registered and bound.
 */

import { useLayoutEffect, type JSX, type ReactNode } from 'react';
import { App } from 'antd';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { RenderHookResult, RenderResult } from '@testing-library/react';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { PageDatasetState } from '@/hooks/usePageDataset/usePageDataset';
import type { StartupWarmupDatasetKey } from '@/query/sharedQueries';
import { useHeatmapsPageData } from '@/features/taskHeatmap/useHeatmapsPageData';
import { HeatmapBuilderSurface } from '@/features/taskHeatmap/HeatmapBuilderSurface';
import { createClassProjectionFor, createTestQueryClient } from '@/test/dataAnalysis/heatmapFixtures';
import { MEDIUM_CLASS_PARTIALS } from '@/test/taskHeatmap/heatmapSelectionBarHarness';
import { MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS } from '@/test/taskHeatmap/heatmapsPipelineFixtures';
import { createAveragingResultFor } from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';
import type { AnalyserCallInput } from '@/test/taskHeatmap/useHeatmapsPageDataDeferredHarness';
import { createDatasetState, createMockQueryResult } from '@/test/heatmapsPageDataFixtures';
import {
  heatmapsPageDataMocks,
  installUseQueriesMock,
} from '@/test/taskHeatmap/useHeatmapsPageDataSpecMocks';
import { renderWithFrontendProviders } from '@/test/renderWithFrontendProviders';

/** The notification host the real App context supplies. */
export type HeatmapsNotificationHost = ReturnType<typeof App.useApp>['notification'];

/** One selected class's query state for one settlement wave. */
export type ClassQueryWave = Readonly<{
  /** The class document, or null when the read settled without one. */
  data?: ClassFull | null;
  /** Whether the class read settled as rejected. */
  isError?: boolean;
  /** Whether the class read is still pending (no document yet). */
  isPending?: boolean;
  /** The read's error; supply a fresh error per wave so a re-settle is observable. */
  error?: Error | null;
  /** Marks an already-loaded query as refetching (a manual Refresh in flight). */
  isRefetching?: boolean;
}>;

/** The definition dataset's data and state for one warm-up scenario. */
export type DefinitionDatasetScenario = Readonly<{
  /** The dataset data; null when the dataset never produced data. */
  data: AssignmentDefinitionPartialsResponse | null;
  /** State overrides applied over a trustworthily-ready dataset state. */
  state: Partial<PageDatasetState>;
}>;

/** The definition dataset scenarios the blocking option-content cases use. */
export const MEDIUM_DEFINITION_DATASETS: Readonly<{
  ready: DefinitionDatasetScenario;
  failedWithoutData: DefinitionDatasetScenario;
  untrustworthy: DefinitionDatasetScenario;
  refetchErrorWithCachedData: DefinitionDatasetScenario;
}> = {
  ready: {
    data: [...MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS],
    state: {},
  },
  failedWithoutData: {
    data: null,
    state: {
      hasQueryData: false,
      isDatasetFailed: true,
      isDatasetReady: false,
      isDatasetTrustworthy: false,
      hasTrustworthyDataset: false,
    },
  },
  untrustworthy: {
    data: [...MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS],
    state: {
      isDatasetTrustworthy: false,
      hasTrustworthyDataset: false,
    },
  },
  refetchErrorWithCachedData: {
    data: [...MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS],
    state: {
      isQueryError: true,
    },
  },
};

/** Options for the medium warm-up dataset installer. */
export type MediumWarmupOptions = Readonly<{
  /**
   * The class-partials dataset's pending flag; defaults to false (the canonical
   * registry loaded), so a suite can pin the warm-up loading state.
   */
  classDatasetIsPending?: boolean;
  /** The definition dataset scenario; defaults to the ready registry. */
  definitionDataset?: DefinitionDatasetScenario;
  /** Extra definition partials added to the canonical registry. */
  extraDefinitionPartials?: AssignmentDefinitionPartialsResponse;
}>;

/**
 * Install the warm-up dataset doubles over the canonical `medium` fixtures:
 * the corpus class partials as the class options, and the schema-validated
 * definition registry (plus any extra partials) as the definition dataset.
 *
 * @param {MediumWarmupOptions} [options] Dataset overrides for one scenario.
 * @returns {void}
 */
export function installMediumWarmupDatasets(options: MediumWarmupOptions = {}): void {
  const scenario = options.definitionDataset ?? MEDIUM_DEFINITION_DATASETS.ready;
  const extraPartials = options.extraDefinitionPartials ?? [];
  const definitionData =
    scenario.data === null ? null : [...scenario.data, ...extraPartials];
  heatmapsPageDataMocks.mockUsePageDataset.mockImplementation(
    (datasetKey: StartupWarmupDatasetKey) => {
      if (datasetKey === 'classPartials') {
        return {
          query: createMockQueryResult({
            data: options.classDatasetIsPending === true ? null : MEDIUM_CLASS_PARTIALS,
            isPending: options.classDatasetIsPending === true,
          }),
          datasetState: createDatasetState(),
        };
      }
      return {
        query: createMockQueryResult({
          data: definitionData,
          isError: scenario.state.isQueryError === true,
        }),
        datasetState: createDatasetState(scenario.state),
      };
    }
  );
}

/**
 * Install per-key class and preview query doubles for one settlement wave.
 *
 * @remarks
 * A queried class without a wave entry stays pending. The waves map can be
 * mutated between renders and the hook re-rendered, so each settlement wave is
 * driven explicitly; supply a fresh `error` object per rejected wave so the
 * re-settle is observable to the hook's content stabilisation.
 *
 * @param {ReadonlyMap<string, ClassQueryWave>} waves - Query state by class ID.
 * @returns {void}
 */
export function installClassQueryWaves(waves: ReadonlyMap<string, ClassQueryWave>): void {
  const { mockGetABClassQueryOptions, mockGetAssignmentQueryOptions, mockUseQuery } =
    heatmapsPageDataMocks;
  mockGetABClassQueryOptions.mockImplementation(
    (classId: string) => ({ queryKey: ['abClass', classId] })
  );
  mockGetAssignmentQueryOptions.mockImplementation(
    (_classId: string, assignmentId: string) => ({ queryKey: ['assignment', assignmentId] })
  );
  mockUseQuery.mockImplementation((options: { queryKey: ReadonlyArray<unknown> }) => {
    const [family, identifier] = options.queryKey;
    if (family !== 'abClass') {
      // Preview queries stay pending with no data; the suites assert
      // class-level settlement, not preview content.
      return createMockQueryResult<ClassFull | null>({ isPending: true });
    }
    const wave = waves.get(String(identifier));
    if (wave === undefined) {
      return createMockQueryResult<ClassFull | null>({ isPending: true });
    }
    const result = createMockQueryResult<ClassFull | null>({
      data: wave.data ?? null,
      isError: wave.isError,
      isPending: wave.isPending,
      error: wave.error,
    });
    if (wave.isRefetching !== true) {
      return result;
    }
    // A refetch in flight on an already-loaded query: data present, transport busy.
    return { ...result, isFetching: true, isRefetching: true };
  });
}

/**
 * Install the per-class pipeline doubles: one analyser call per class shaped to
 * its own one-class filter, one projection per analysed class, and an empty
 * merged-preview assembly.
 *
 * @returns {void}
 */
export function installMediumPipelineDoubles(): void {
  const { mockAnalyse, mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } =
    heatmapsPageDataMocks;
  mockAnalyse.mockImplementation((input: AnalyserCallInput) => {
    const [classId] = input.filter.classIds;
    const isClassMatched = input.classes.length > 0 && input.classes[0].classId === classId;
    if (!isClassMatched) {
      throw new Error('analyser input class does not match the class filter');
    }
    return [createAveragingResultFor(classId)];
  });
  mockAdaptMergedHeatmap.mockImplementation(
    (_analyserResult: unknown, classFull: ClassFull) =>
      createClassProjectionFor(classFull.classId)
  );
  mockAssembleMergedPreviewData.mockReturnValue({
    mergedLookup: new Map(),
    previewStatusByTaskKey: new Map(),
  });
}

type NotificationCapture = Readonly<{
  HostProbe: () => null;
  notificationHost: () => HeatmapsNotificationHost;
}>;

/**
 * Capture the real App notification host through a probe sibling without
 * mocking `App.useApp`, so the feature and the spy share one host instance.
 *
 * @returns {NotificationCapture} The probe component and its host accessor.
 */
function createNotificationCapture(): NotificationCapture {
  let captured: HeatmapsNotificationHost | null = null;

  /**
   * Captures the real host API during layout effects, before passive effects.
   * @returns {null} Renders nothing.
   */
  function HostProbe(): null {
    const app = App.useApp();
    useLayoutEffect(() => {
      captured = app.notification;
    }, [app]);
    return null;
  }

  return {
    HostProbe,
    notificationHost: () => {
      if (captured === null) {
        throw new Error('Expected the App notification host to be captured by the probe.');
      }
      return captured;
    },
  };
}

/** A rendered orchestration-hook view paired with its captured notification host. */
export type HeatmapsPageDataNotificationHarness = Readonly<{
  view: RenderHookResult<ReturnType<typeof useHeatmapsPageData>, void>;
  notificationHost: () => HeatmapsNotificationHost;
}>;

/**
 * Render the real Heatmaps orchestration hook beneath a real App notification
 * host, so notification-host spies observe what the feature itself would call.
 *
 * @returns {HeatmapsPageDataNotificationHarness} The hook view and host accessor.
 */
export function renderHeatmapsPageDataWithNotificationHost(): HeatmapsPageDataNotificationHarness {
  const capture = createNotificationCapture();
  const queryClient = createTestQueryClient();
  installUseQueriesMock();
  const { HostProbe } = capture;

  /**
   * Providers wrapper: the real App notification host around the query client.
   * @param {Readonly<{children: ReactNode}>} properties - The wrapped children.
   * @returns {JSX.Element} The provider tree.
   */
  function Wrapper(properties: Readonly<{ children: ReactNode }>): JSX.Element {
    return (
      <App>
        <QueryClientProvider client={queryClient}>
          <HostProbe />
          {properties.children}
        </QueryClientProvider>
      </App>
    );
  }

  const view = renderHook(() => useHeatmapsPageData(), { wrapper: Wrapper });
  return { view, notificationHost: capture.notificationHost };
}

/**
 * Render the real Heatmaps builder surface beneath a real App notification host,
 * with the real orchestration hook driving it through the registered doubles.
 *
 * @returns {RenderResult & {notificationHost: () => HeatmapsNotificationHost}} The
 *   rendered surface and its captured notification host.
 */
export function renderHeatmapsSurfaceWithNotificationHost(): RenderResult & {
  notificationHost: () => HeatmapsNotificationHost;
} {
  const capture = createNotificationCapture();
  const queryClient = createTestQueryClient();
  installUseQueriesMock();
  const { HostProbe } = capture;

  const view = renderWithFrontendProviders(
    <App>
      <HostProbe />
      <HeatmapBuilderSurface />
    </App>,
    { queryClient }
  );
  return { ...view, notificationHost: capture.notificationHost };
}

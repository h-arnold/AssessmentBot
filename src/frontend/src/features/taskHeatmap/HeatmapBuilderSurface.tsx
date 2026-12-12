/**
 * Feature-owned entry component for the standalone Heatmaps builder surface.
 *
 * @remarks
 * Assembles the full builder surface:
 * chrome region (`PageTitleCard` + `PageNavCard` actions-only with Refresh),
 * the co-located `HeatmapSelectionBar`, and the content region.
 *
 * **Precedence-order ownership (single source).** The content region renders
 * exactly ONE of the six ranked branches below, chosen by a single decision in
 * `renderContent` (not scattered conditionals across the component):
 *
 *   1. `loading`           → shape-matched `Skeleton`
 *   2. `blocking`          → `Result` (documented deviation from `Alert`; see `docs/developer/frontend/frontend-logging-and-error-handling.md` §4)
 *   3. no class selected   → `Empty` (no-class copy)
 *   4. no assignments      → `Empty` (no-assignments copy)
 *   5. ready w/ selections → merged-table `Card`
 *   6. selections present but the merged result not yet available → defensive
 *      shape-matched `Skeleton` (avoids flashing empty while the adapter resolves)
 *
 * The rank is derived from the hook's discriminated `surfaceState` plus the
 * `selection` (class/definition presence). Because the hook already encodes the
 * blocking-vs-loading-vs-ready precedence, the surface only needs to branch on
 * that one derived state and the two selection booleans — no second, conflicting
 * readiness calculation lives here.
 *
 * The component consumes the REAL `useHeatmapsPageData` hook (no data logic is
 * duplicated in the surface) and never imports from `pages/` for feature logic.
 *
 * @see docs/developer/frontend/frontend-logging-and-error-handling.md
 */

import type { JSX } from 'react';
import { useMemo } from 'react';
import { Alert, Button, Card, Empty, Flex, Result, Skeleton } from 'antd';
import { RefreshCw } from 'lucide-react';
import { PageTitleCard, PageNavCard } from '@/components/PageHeader/PageHeader';
import { pageContent } from '@/pages/pageContent';
import { APP_GAP_MD } from '@/theme/spacing';
import { TaskHeatmapTable } from './TaskHeatmapTable';
import { HeatmapSelectionBar } from './HeatmapSelectionBar';
import { useHeatmapsPageData } from './useHeatmapsPageData';
import { TaskHeatmapSummaryCards } from './TaskHeatmapSummaryCards';
import {
  useHeatmapSelectionSummary,
  type HeatmapSelectionSummaryResult,
} from './useHeatmapSelectionSummary';
import type { HeatmapsPageError } from './heatmapsSurfaceState';
import type { SelectionState } from './selectionCascade';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { BlockingConfig } from '@/errors/blockingConfig';
import { resolveBlockingResultConfig } from '@/errors/blockingConfig';

/**
 * User-safe `Result` configuration per `HeatmapsPageError.type`.
 *
 * @remarks
 * The mapping *mechanism* is shared (`resolveBlockingResultConfig`); only this
 * feature-specific copy is owned here. Titles/status/retryable match the prior
 * per-feature switch exactly.
 */
const HEATMAPS_BLOCKING_CONFIG: Record<HeatmapsPageError['type'], BlockingConfig> = {
  classNotFound: { status: 'error', title: 'Class not found', retryable: false },
  adapterError: { status: 'error', title: 'The heatmap could not be built', retryable: false },
  classQueryError: {
    status: 'warning',
    title: 'We could not load this class',
    retryable: true,
  },
  assignmentDefinitionPartialsFailed: {
    status: 'warning',
    title: 'Assignment definitions failed to load',
    retryable: true,
  },
  assignmentDefinitionPartialsUntrustworthy: {
    status: 'warning',
    title: 'Assignment definitions are not trustworthy',
    retryable: true,
  },
  analyserError: { status: 'warning', title: 'Analysis failed', retryable: true },
  allClassesFailed: {
    status: 'warning',
    title: 'We could not analyse the selected classes',
    retryable: true,
  },
  heatmapAssemblyError: {
    status: 'warning',
    title: 'The heatmap could not be built',
    retryable: true,
  },
};

/**
 * Render the content region for a blocking surface error.
 *
 * @param {HeatmapsPageError} error - The structured blocking error.
 * @param {() => void} onRetry - Retry callback (re-runs the owned queries).
 * @returns {JSX.Element} The blocking `Result`.
 */
function BlockingResult({
  error,
  onRetry,
}: Readonly<{ error: HeatmapsPageError; onRetry: () => void }>): JSX.Element {
  const config = resolveBlockingResultConfig(error, HEATMAPS_BLOCKING_CONFIG);
  return (
    <Result
      status={config.status}
      title={config.title}
      extra={
        config.retryable ? (
          <Button type="primary" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
    />
  );
}

/**
 * Persistent content region for the builder surface.
 *
 * @remarks
 * Wraps the rendered content in a container that carries the background-refresh
 * busy signal. A disabled Refresh button is removed from the accessibility
 * tree, so its `aria-busy` would never be announced; the busy signal therefore
 * lives on this persistent container. The visually-hidden live status is a
 * sibling of that container, not a descendant: nesting a live region inside an
 * `aria-busy` region can produce conflicting screen-reader announcements. One
 * status carries both the refresh and initial-loading announcements, so the
 * loading skeleton needs no live wrapper of its own.
 *
 * @param {Readonly<{ isRefreshing: boolean; isLoading: boolean; children: JSX.Element }>} properties - Region properties.
 * @param {boolean} properties.isRefreshing - Whether a background refresh is in flight.
 * @param {boolean} properties.isLoading - Whether the initial-loading skeleton is showing.
 * @param {JSX.Element} properties.children - The rendered content region.
 * @returns {JSX.Element} The live status and busy-aware content region as siblings.
 */
function ContentRegion({
  isRefreshing,
  isLoading,
  children,
}: Readonly<{ isRefreshing: boolean; isLoading: boolean; children: JSX.Element }>): JSX.Element {
  let announcement = '';
  if (isRefreshing) {
    announcement = 'Refreshing heatmap…';
  } else if (isLoading) {
    announcement = 'Loading heatmap content';
  }
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      <div aria-busy={isRefreshing}>{children}</div>
    </>
  );
}

/**
 * Render a selection summary without affecting the existing heatmap result.
 * @param {Readonly<{ result: HeatmapSelectionSummaryResult }>} properties - Prepared summary state.
 * @returns {JSX.Element | null} Summary cards, a local failure, or no content.
 */
function SelectionSummary({
  result,
}: Readonly<{ result: HeatmapSelectionSummaryResult }>): JSX.Element | null {
  if (result.error !== null)
    return <Alert type="error" showIcon title="The summary could not be built" />;
  if (result.view === null) return null;
  return <TaskHeatmapSummaryCards {...result.view} />;
}

/**
 * Whether every selected class has settled as failed with no cached document:
 * the dependents' reason switches from the loading copy to the unavailable copy.
 *
 * @param {SelectionState} selection - The current selection state.
 * @param {ReadonlySet<string>} failedClassIds - IDs of the selected classes
 *   settled with no document.
 * @returns {boolean} `true` when classes are selected, none loaded and all failed.
 */
function areAllSelectedClassesFailed(
  selection: SelectionState,
  failedClassIds: ReadonlySet<string>
): boolean {
  return (
    selection.classIds.length > 0 &&
    selection.classIds.every((classId) => failedClassIds.has(classId))
  );
}

/**
 * Derive the builder card's title: the selected class's name when exactly one
 * class is selected, its document is loaded and its name is non-null;
 * otherwise the page heading (the null-name case falls through to the heading,
 * never a raw fallback label for the missing name).
 *
 * @param {number} selectedClassCount - How many classes are selected.
 * @param {ClassFull | null} classFull - The first loaded class document.
 * @param {string} heading - The page heading.
 * @returns {string} The title.
 */
function computeBuilderTitle(
  selectedClassCount: number,
  classFull: ClassFull | null,
  heading: string
): string {
  if (selectedClassCount !== 1 || classFull?.className == null) {
    return heading;
  }
  return classFull.className;
}

/**
 * Feature-owned entry component for the standalone Heatmaps builder surface.
 *
 * @returns {JSX.Element} The rendered builder surface.
 */
export function HeatmapBuilderSurface(): JSX.Element {
  const {
    selection,
    classOptions,
    topicOptions,
    definitionOptions,
    assignmentDefinitionPartials,
    classFull,
    classDocuments,
    failedClassIds,
    mergedResult,
    mergedPreview,
    surfaceState,
    isRefreshing,
    isClassPartialsLoading,
    refetch,
    selectClasses,
    changeTopics,
    changeDefinitions,
  } = useHeatmapsPageData();

  const failedClassIdSet = useMemo(() => new Set(failedClassIds), [failedClassIds]);
  const areAllSelectedClassesFailedNow = areAllSelectedClassesFailed(
    selection,
    failedClassIdSet
  );

  // A selected class's query is loaded, failed or pending: pending means the
  // selected class is absent from both the loaded documents and the failures.
  // `some` returns false for an empty selection, so no length guard is needed.
  const loadedClassIdSet = useMemo(
    () => new Set(classDocuments.map((document) => document.classId)),
    [classDocuments]
  );
  const isAnySelectedClassPending = useMemo(() => {
    return selection.classIds.some(
      (classId) => !loadedClassIdSet.has(classId) && !failedClassIdSet.has(classId)
    );
  }, [selection.classIds, loadedClassIdSet, failedClassIdSet]);

  // The summary hook is supplied the selected class's document only when
  // exactly one class is selected; for two or more the region is hidden — the
  // gate keys on the selected class count, never on how many classes
  // contributed rows.
  const singleClassFull = selection.classIds.length === 1 ? classFull : null;

  const summaryResult = useHeatmapSelectionSummary(
    singleClassFull,
    assignmentDefinitionPartials,
    mergedResult,
    surfaceState.status === 'ready'
  );

  // The selected class's name only when exactly one class is selected, its
  // document is loaded and its `className` is non-null; otherwise the page
  // heading (the null-name case falls through to the heading, never a raw
  // fallback label for the missing name).
  const title = computeBuilderTitle(
    selection.classIds.length,
    classFull,
    pageContent.heatmaps.heading
  );

  const cellPreviewLookup = mergedPreview?.mergedLookup ?? null;
  const previewStatusByTaskKey = mergedPreview?.previewStatusByTaskKey;

  const renderContent = (): JSX.Element => {
    if (surfaceState.status === 'loading') {
      return <Skeleton active paragraph={{ rows: 6 }} />;
    }

    if (surfaceState.status === 'blocking') {
      return <BlockingResult error={surfaceState.error} onRetry={refetch} />;
    }

    if (selection.classIds.length === 0) {
      return <Empty description={pageContent.heatmaps.noClassEmpty} />;
    }

    if (selection.definitionKeys.length === 0) {
      return <Empty description={pageContent.heatmaps.noAssignmentsEmpty} />;
    }

    if (mergedResult !== null) {
      return (
        <Flex vertical gap={APP_GAP_MD}>
          <SelectionSummary result={summaryResult} />
          <Card size="small">
            <TaskHeatmapTable
              heatmapResult={mergedResult}
              cellPreviewLookup={cellPreviewLookup}
              isAssignmentLoading={false}
              showAssignmentError={false}
              previewStatusByTaskKey={previewStatusByTaskKey}
            />
          </Card>
        </Flex>
      );
    }

    // Defensive fallback: selections present but the merged result is not yet
    // available — keep the shape-matched skeleton rather than flashing empty.
    return <Skeleton active paragraph={{ rows: 6 }} />;
  };

  return (
    <Flex vertical gap={APP_GAP_MD}>
      <PageTitleCard title={title} titleLevel={2} />
      <PageNavCard
        actions={
          <Button
            icon={<RefreshCw size={16} />}
            onClick={() => {
              refetch();
            }}
            disabled={isRefreshing}
          >
            Refresh
          </Button>
        }
      />
      <Card size="small">
        <HeatmapSelectionBar
          selection={selection}
          classOptions={classOptions}
          topicOptions={topicOptions}
          definitionOptions={definitionOptions}
          assignmentDefinitionPartials={assignmentDefinitionPartials}
          classDocuments={classDocuments}
          isClassPartialsLoading={isClassPartialsLoading}
          isAnySelectedClassPending={isAnySelectedClassPending}
          allSelectedClassesFailed={areAllSelectedClassesFailedNow}
          selectClasses={selectClasses}
          changeTopics={changeTopics}
          changeDefinitions={changeDefinitions}
        />
      </Card>
      <ContentRegion isRefreshing={isRefreshing} isLoading={surfaceState.status === 'loading'}>
        {renderContent()}
      </ContentRegion>
    </Flex>
  );
}

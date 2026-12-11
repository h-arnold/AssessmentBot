/**
 * Integration tests for the Heatmaps surface's multi-class content states.
 *
 * @remarks
 * Renders the REAL `HeatmapBuilderSurface` over the REAL `useHeatmapsPageData`
 * hook with the per-class query and pipeline doubles, driving selection through
 * the Classes and Assignments controls, so the sticky notification's
 * user-visible rendering, the blocking `Result` copy and retry affordance, the
 * multi-class summary gate and the page copy are asserted as rendered output
 * rather than hook state. Import the `postAnalysisHookMockSetup` and
 * `useHeatmapsPageData.mockSetup` registration modules before this module.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
import {
  installClassQueryWaves,
  installMediumPipelineDoubles,
  installMediumWarmupDatasets,
  renderHeatmapsSurfaceWithNotificationHost,
  type ClassQueryWave,
} from '@/test/taskHeatmap/heatmapsMultiClassStateTestSupport';
import { heatmapsPageDataMocks } from '@/test/taskHeatmap/useHeatmapsPageDataSpecMocks';
import {
  SECOND_CLASS,
  SECOND_CLASS_ID,
  SELECTED_DEFINITION_KEY,
  THIRD_CLASS,
  THIRD_CLASS_ID,
} from '@/test/taskHeatmap/useHeatmapsAnalysisTestSupport';
import { MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS } from '@/test/taskHeatmap/heatmapsPipelineFixtures';
import { createClassProjectionFor } from '@/test/dataAnalysis/heatmapFixtures';
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';
import { pageContent } from '@/pages/pageContent';

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: vi.fn(),
    logFrontendEvent: vi.fn(),
  };
});

const { mockAdaptMergedHeatmap, mockAssembleMergedPreviewData } = heatmapsPageDataMocks;

/** The sticky warning title the plan assigns to the partial-class notice. */
const NOTICE_TITLE = 'Some classes could not be included';
/** The blocking title for the all-classes-failed error variant. */
const ALL_CLASSES_FAILED_TITLE = 'We could not analyse the selected classes';
/** The blocking title shared by the assembly-error and single-class adapter variants. */
const ASSEMBLY_ERROR_TITLE = 'The heatmap could not be built';
/** The plural no-class empty copy this section owns. */
const PLURAL_NO_CLASS_EMPTY = 'Select one or more classes to build a heatmap.';
/** The plural summary copy this section owns (currently rendered by no component). */
const PLURAL_SUMMARY = 'Build task heatmaps by selecting classes, topics, and assignments.';

/**
 * Read one definition's visible option label from the canonical registry.
 * @param {string} definitionKey - The definition to label.
 * @returns {string} The definition's `primaryTitle`.
 */
function definitionOptionLabel(definitionKey: string): string {
  const partial = MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS.find(
    (candidate) => candidate.definitionKey === definitionKey
  );
  if (partial === undefined) {
    throw new Error(`Expected the medium registry to hold ${definitionKey}.`);
  }
  return partial.primaryTitle;
}

/** The healthy class's display label, derived from the canonical document. */
const HEALTHY_CLASS_LABEL = resolveClassDisplayName(SECOND_CLASS.className);
/** The failing class's display label, derived from the canonical document. */
const FAILING_CLASS_LABEL = resolveClassDisplayName(THIRD_CLASS.className);
/** The second definition's option label, derived from the canonical registry. */
const OTHER_DEFINITION_LABEL = definitionOptionLabel('definition-1-sheets');
/** The shared definition's option label, derived from the canonical registry. */
const SHARED_DEFINITION_LABEL = definitionOptionLabel(SELECTED_DEFINITION_KEY);

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => {
  vi.resetAllMocks();
});

/**
 * Select the given classes through the Classes control's dropdown options.
 * @param {readonly string[]} labels - The class option labels to click.
 * @returns {Promise<void>} Resolves after the selection commits.
 */
async function selectClassesThroughControl(labels: readonly string[]): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /classes/i }));
  for (const label of labels) {
    await user.click(await screen.findByRole('option', { name: label }));
  }
  await user.keyboard('{Escape}');
}

/**
 * Select the given definitions through the Assignments control's dropdown.
 * @param {readonly string[]} labels - The definition option labels to click.
 * @returns {Promise<void>} Resolves after the selection commits.
 */
async function selectDefinitionsThroughControl(labels: readonly string[]): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /assignments/i }));
  for (const label of labels) {
    await user.click(await screen.findByRole('option', { name: label }));
  }
  await user.keyboard('{Escape}');
}

/**
 * Install the two-class scenario where both classes load successfully.
 * @returns {void}
 */
function installTwoLoadedClasses(): void {
  installMediumWarmupDatasets();
  installClassQueryWaves(
    new Map<string, ClassQueryWave>([
      [SECOND_CLASS_ID, { data: SECOND_CLASS }],
      [THIRD_CLASS_ID, { data: THIRD_CLASS }],
    ])
  );
  installMediumPipelineDoubles();
}

describe('HeatmapBuilderSurface — partial-class notification', () => {
  it('renders the successful class rows with one sticky notification naming the failed class', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { isError: true }],
      ])
    );
    installMediumPipelineDoubles();
    const { notificationHost } = renderHeatmapsSurfaceWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    // The successful class's table renders above which the notice appears.
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: NOTICE_TITLE,
        description: `${FAILING_CLASS_LABEL} could not be loaded.`,
        duration: 0,
        closable: true,
        role: 'status',
      })
    );
    expect(await screen.findByText(NOTICE_TITLE)).toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — multi-class blocking Result', () => {
  it('renders the blocking Result with retry when every selected class failed', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { isError: true }],
        [THIRD_CLASS_ID, { isError: true }],
      ])
    );
    installMediumPipelineDoubles();
    const { notificationHost } = renderHeatmapsSurfaceWithNotificationHost();
    const warning = vi.spyOn(notificationHost(), 'warning');

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    expect(document.querySelector('.ant-result-title')?.textContent).toBe(
      ALL_CLASSES_FAILED_TITLE
    );
    expect(document.querySelector('.ant-result-warning')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    // The blocking Result owns the message; no notification is raised.
    expect(warning).not.toHaveBeenCalled();
  });

  it('renders a retryable warning Result when the merged preview assembly throws', async () => {
    installTwoLoadedClasses();
    mockAssembleMergedPreviewData.mockImplementation(() => {
      throw new Error('preview assembly failed');
    });
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    expect(document.querySelector('.ant-result-title')?.textContent).toBe(ASSEMBLY_ERROR_TITLE);
    // The assembly error maps to the retryable warning variant, not the
    // non-retryable adapter variant, so the Result carries a Retry action.
    expect(document.querySelector('.ant-result-warning')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('keeps a single selected class projection failure on the non-retryable adapterError Result', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );
    installMediumPipelineDoubles();
    mockAdaptMergedHeatmap.mockImplementation(() => {
      throw new Error('projection failed');
    });
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    // On this surface the adapter variant covers only a single selected class's
    // projection failure, where retrying the read cannot help: no Retry action.
    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    expect(document.querySelector('.ant-result-error')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — multi-class summary gate', () => {
  it('hides the summary region when two classes are selected', async () => {
    installTwoLoadedClasses();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Completeness summary' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Accuracy summary' })).not.toBeInTheDocument();
  });

  it('keeps the summary region for a single selected class', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );
    installMediumPipelineDoubles();
    // Project one source assignment per selected instance so the single-class
    // selection reaches the region's multiple-instance notice branch; the
    // shared per-class double always returns one source assignment.
    mockAdaptMergedHeatmap.mockImplementation(
      (_result: unknown, classFull: ClassFull, assignmentIds: readonly string[]) => {
        return {
          ...createClassProjectionFor(classFull.classId),
          sourceAssignments: assignmentIds.map((assignmentId: string) => {
            return {
              assignmentId,
              definitionKey: `def-${assignmentId}`,
              assignmentName: `Title ${assignmentId}`,
            };
          }),
        };
      }
    );
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL]);
    // Two selected definitions make the region show its explanatory notice.
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL, OTHER_DEFINITION_LABEL]);

    expect(screen.getByRole('region', { name: 'Completeness summary' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Accuracy summary' })).toBeInTheDocument();
  });

  it('hides the summary region when two classes are selected but only one contributed rows', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { isError: true }],
      ])
    );
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    // The summary gate keys on the selected class count, not the contributing
    // class count: one contributing class out of two still hides the region —
    // neither the summary cards, nor a notice, nor a local summary failure.
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Completeness summary' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Accuracy summary' })).not.toBeInTheDocument();
    expect(screen.queryByText('The summary could not be built')).not.toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — refresh over loaded classes', () => {
  it('keeps the table rendered without a skeleton while a refresh refetches the loaded classes', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS, isRefetching: true }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS, isRefetching: true }],
      ])
    );
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    // A refetch in flight is not pending: no loading skeleton, table stays.
    expect(document.querySelector('.ant-skeleton')).not.toBeInTheDocument();
    expect(document.querySelector('.ant-table-body')).toBeInTheDocument();
  });
});

describe('HeatmapBuilderSurface — owned copy rows', () => {
  it('shows the plural no-class empty copy when no class is selected', () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(new Map<string, ClassQueryWave>());
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    expect(screen.getByText(PLURAL_NO_CLASS_EMPTY)).toBeInTheDocument();
  });

  it('states the plural summary copy for the Heatmaps page', () => {
    // Copy-only row: the summary string is currently rendered by no component,
    // so the assertion pins the string value rather than rendered output.
    expect(pageContent.heatmaps.summary).toBe(PLURAL_SUMMARY);
  });
});

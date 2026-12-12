/**
 * Integration tests for the Heatmaps selection controls' states under the
 * multi-class query lifecycle.
 *
 * @remarks
 * Renders the REAL `HeatmapBuilderSurface` over the REAL `useHeatmapsPageData`
 * hook with the per-class query doubles, driving class selection through the
 * Classes control, so the dependent controls' disabled reasons, their
 * reason-node references and the blocking option-content rules are asserted as
 * rendered output. Import the `postAnalysisHookMockSetup` and
 * `useHeatmapsPageData.mockSetup` registration modules before this module.
 *
 * The states pinned here are the loaded-set rules the multi-class plan restates
 * for the section that owns the surface-state derivation: the controls stay
 * disabled while zero class documents are loaded (loading copy while queries
 * settle, unavailable copy once every selected class has settled as failed with
 * no cached document), enable with no reason reference once a document loads,
 * and under a blocking surface keep their option content keyed on the
 * definition dataset's presence rather than the blocking reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/test/abClass/postAnalysisHookMockSetup';
import '@/test/taskHeatmap/useHeatmapsPageData.mockSetup';
import { selectWrapper } from '@/test/taskHeatmap/heatmapSelectionBarHarness';
import {
  installClassQueryWaves,
  installMediumPipelineDoubles,
  installMediumWarmupDatasets,
  MEDIUM_DEFINITION_DATASETS,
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
import { resolveClassDisplayName } from '@/features/shared/class/classDisplay';
import { pageContent } from '@/pages/pageContent';

vi.mock('@/logging/frontendLogger', () => {
  return {
    logFrontendError: vi.fn(),
    logFrontendEvent: vi.fn(),
  };
});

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
/** The shared definition's option label, derived from the canonical registry. */
const SHARED_DEFINITION_LABEL = definitionOptionLabel(SELECTED_DEFINITION_KEY);

const DEPENDENTS_REASON_SELECTOR = '#heatmap-selection-dependents-reason';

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
 * Render the surface with the medium warm-up datasets and the given class waves.
 * @param {ReadonlyMap<string, ClassQueryWave>} waves - Query state by class ID.
 * @returns {void}
 */
function renderWithClassWaves(waves: ReadonlyMap<string, ClassQueryWave>): void {
  installMediumWarmupDatasets();
  installClassQueryWaves(waves);
  installMediumPipelineDoubles();
  renderHeatmapsSurfaceWithNotificationHost();
}

describe('HeatmapBuilderSurface — dependent control states across the class-query lifecycle', () => {
  it('disables the Classes control with a loading indicator and the dependents with the no-class reason during warm-up', () => {
    installMediumWarmupDatasets({ classDatasetIsPending: true });
    installClassQueryWaves(new Map<string, ClassQueryWave>());
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    const classes = screen.getByRole('combobox', { name: /classes/i });
    expect(classes).toBeDisabled();
    expect(selectWrapper(classes)).toHaveClass('ant-select-loading');

    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionDisabledReason);
    }
  });

  it('disables the dependent controls with the no-class reason while no class is selected', () => {
    renderWithClassWaves(new Map<string, ClassQueryWave>());

    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAttribute('aria-describedby', 'heatmap-selection-disabled-reason');
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionDisabledReason);
    }
    expect(document.querySelector(DEPENDENTS_REASON_SELECTOR)).toHaveTextContent('');
  });

  it('disables the dependent controls with the loading reason while a selected class query is pending', async () => {
    renderWithClassWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { isPending: true }],
        [THIRD_CLASS_ID, { isPending: true }],
      ])
    );

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL]);

    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAttribute('aria-describedby', 'heatmap-selection-dependents-reason');
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionLoadingReason);
    }
  });

  it('disables the dependent controls with the unavailable reason once every selected class has settled as failed', async () => {
    renderWithClassWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { isError: true }],
        [THIRD_CLASS_ID, { isError: true }],
      ])
    );

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);

    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAttribute('aria-describedby', 'heatmap-selection-dependents-reason');
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionUnavailableReason);
    }
    // The Classes control stays enabled so the teacher can change the selection.
    expect(screen.getByRole('combobox', { name: /classes/i })).toBeEnabled();
  });

  it('enables the dependent controls without a reason node once a class document has loaded', async () => {
    renderWithClassWaves(
      new Map<string, ClassQueryWave>([[SECOND_CLASS_ID, { data: SECOND_CLASS }]])
    );

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL]);

    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeEnabled();
      expect(control).not.toHaveAttribute('aria-describedby');
    }
  });
});

describe('HeatmapBuilderSurface — option content under a blocking surface with loaded documents', () => {
  it('leaves the enabled dependent controls with empty option sets when the definition dataset produced no data', async () => {
    installMediumWarmupDatasets({
      definitionDataset: MEDIUM_DEFINITION_DATASETS.failedWithoutData,
    });
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);

    // Only the content region blocks; the controls stay enabled with the
    // dataset-absent option sets and their not-found copy.
    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    for (const name of [/topics/i, /assignments/i]) {
      const control = screen.getByRole('combobox', { name });
      expect(control).toBeEnabled();
      // An enabled control references no reason node.
      expect(control).not.toHaveAttribute('aria-describedby');
    }
    await user.click(screen.getByRole('combobox', { name: /assignments/i }));
    expect(await screen.findByText('No assignments available')).toBeInTheDocument();
  });

  it('keeps the dependent controls populated when the definition dataset is untrustworthy', async () => {
    installMediumWarmupDatasets({
      definitionDataset: MEDIUM_DEFINITION_DATASETS.untrustworthy,
    });
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    // An enabled control references no reason node even while the surface blocks.
    for (const name of [/topics/i, /assignments/i]) {
      expect(screen.getByRole('combobox', { name })).not.toHaveAttribute('aria-describedby');
    }
    await user.click(screen.getByRole('combobox', { name: /assignments/i }));
    expect(
      await screen.findByRole('option', { name: SHARED_DEFINITION_LABEL })
    ).toBeInTheDocument();
  });

  it('keeps the dependent controls populated when a definition dataset refetch error retained cached data', async () => {
    installMediumWarmupDatasets({
      definitionDataset: MEDIUM_DEFINITION_DATASETS.refetchErrorWithCachedData,
    });
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    // An enabled control references no reason node even while the surface blocks.
    for (const name of [/topics/i, /assignments/i]) {
      expect(screen.getByRole('combobox', { name })).not.toHaveAttribute('aria-describedby');
    }
    await user.click(screen.getByRole('combobox', { name: /assignments/i }));
    expect(
      await screen.findByRole('option', { name: SHARED_DEFINITION_LABEL })
    ).toBeInTheDocument();
  });

  it('keeps the dependent controls populated when the merged preview assembly throws', async () => {
    installMediumWarmupDatasets();
    installClassQueryWaves(
      new Map<string, ClassQueryWave>([
        [SECOND_CLASS_ID, { data: SECOND_CLASS }],
        [THIRD_CLASS_ID, { data: THIRD_CLASS }],
      ])
    );
    installMediumPipelineDoubles();
    heatmapsPageDataMocks.mockAssembleMergedPreviewData.mockImplementation(() => {
      throw new Error('preview assembly failed');
    });
    renderHeatmapsSurfaceWithNotificationHost();

    await selectClassesThroughControl([HEALTHY_CLASS_LABEL, FAILING_CLASS_LABEL]);
    await selectDefinitionsThroughControl([SHARED_DEFINITION_LABEL]);

    expect(document.querySelector('.ant-result')).toBeInTheDocument();
    // An enabled control references no reason node even while the surface blocks.
    for (const name of [/topics/i, /assignments/i]) {
      expect(screen.getByRole('combobox', { name })).not.toHaveAttribute('aria-describedby');
    }
    await user.click(screen.getByRole('combobox', { name: /assignments/i }));
    expect(
      await screen.findByRole('option', { name: SHARED_DEFINITION_LABEL })
    ).toBeInTheDocument();
  });
});

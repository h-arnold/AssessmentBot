import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAssessmentSuccessSurface } from './helpers/assessment-success-surface';
import {
  getMethodCalls,
  installRuntimeMock,
  releaseNextDeferredSuccess,
} from './shared/endToEndRuntimeMocks';
import { stickyTableWrapper } from './helpers/sticky-table-locators';
import { assignmentNameButton } from './helpers/assignments-table-locators';
import {
  createReRunHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_UPDATED_CLASSROOM_TITLE,
  openHeatmapClass,
} from './helpers/task-heatmap-end-to-end-helpers';

const START_ASSESSMENT_RUN_METHOD = 'startAssessmentRun';
const RE_RUN_BUTTON_NAME = 'Re-run Assessment';
const ASSIGNMENT_SELECT_TEST_ID = 'assignment-select';
const SUCCESS_COPY = `Assessment started for '${HEATMAP_UPDATED_CLASSROOM_TITLE}'.`;

/**
 * Locate one action button in the assess-task modal footer.
 *
 * @param {Locator} dialog - The open dialog locator.
 * @param {string} name - The accessible name of the footer button.
 * @returns {Locator} The footer button locator.
 */
function footerButton(dialog: Locator, name: string): Locator {
  return dialog.locator('.ant-modal-footer').getByRole('button', { name });
}

/**
 * Count `startAssessmentRun` dispatches tracked by the runtime mock.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<number>} The number of dispatched assessment runs.
 */
async function countStartAssessmentRuns(page: Page): Promise<number> {
  const methodCalls = await getMethodCalls(page);
  return methodCalls.filter((method) => method === START_ASSESSMENT_RUN_METHOD).length;
}

/**
 * Navigate from the shell to the fixture assignment's individual heatmap.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the heatmap table is visible.
 */
async function openAssignmentHeatmap(page: Page): Promise<void> {
  await openHeatmapClass(page);
  await assignmentNameButton(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE).click();
  await expect(stickyTableWrapper(page)).toBeVisible();
}

/**
 * Assert the navigation-card action order: Back, Re-run, then Refresh.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the ordering assertions pass.
 */
async function assertNavActionOrder(page: Page): Promise<void> {
  const backButton = page.getByRole('button', { name: 'Back to Class overview' });
  const reRunButton = page.getByRole('button', { name: RE_RUN_BUTTON_NAME });
  const refreshButton = page.getByRole('button', { name: 'Refresh' });
  await expect(reRunButton).toBeVisible();
  await expect(refreshButton).toBeVisible();

  const backButtonBox = await backButton.boundingBox();
  const reRunButtonBox = await reRunButton.boundingBox();
  const refreshButtonBox = await refreshButton.boundingBox();
  if (backButtonBox === null || reRunButtonBox === null || refreshButtonBox === null) {
    throw new Error('Expected the heatmap navigation actions to report a bounding box.');
  }

  expect(reRunButtonBox.x + reRunButtonBox.width).toBeLessThanOrEqual(refreshButtonBox.x);
  expect(backButtonBox.x + backButtonBox.width).toBeLessThanOrEqual(reRunButtonBox.x);
}

test.describe('Re-run Assessment from the assignment heatmap', () => {
  test('re-run skips selection and starts exactly one run from the heatmap', async ({ page }) => {
    const scenario = createReRunHeatmapScenario({
      startAssessmentRun: [{ kind: 'deferredSuccess', data: { requestId: 'e2e-run-id' } }],
    });
    await installRuntimeMock(page, scenario);
    await openAssignmentHeatmap(page);

    // The navigation card's action order is a measured layout assertion.
    await assertNavActionOrder(page);
    await page.getByRole('button', { name: RE_RUN_BUTTON_NAME }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // The selection stage is skipped: no assignment picker and no manual start.
    await expect(dialog.getByTestId(ASSIGNMENT_SELECT_TEST_ID)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toHaveCount(0);

    // The automatic run is in flight, so the primary action follows the modal
    // confirm-loading pattern instead of offering a second confirmation click.
    await expect(footerButton(dialog, RE_RUN_BUTTON_NAME)).toBeDisabled();
    await expect.poll(() => countStartAssessmentRuns(page)).toBe(1);

    await releaseNextDeferredSuccess(page);

    // Queued-success: the run was accepted for background processing, so the
    // success copy reports the start and the footer offers only Close.
    await expectAssessmentSuccessSurface(dialog, HEATMAP_UPDATED_CLASSROOM_TITLE);
    await expect(dialog.getByRole('alert')).toContainText(SUCCESS_COPY);
    expect(await countStartAssessmentRuns(page)).toBe(1);
  });
});

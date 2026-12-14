import { expect, test, type Page } from '@playwright/test';
import { installRuntimeMock } from './shared/endToEndRuntimeMocks';
import { stickyTableHeaderHolder } from './helpers/sticky-table-locators';
import { assignmentNameButton } from './helpers/assignments-table-locators';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  openHeatmapClass,
} from './helpers/task-heatmap-end-to-end-helpers';

const TASK_COUNT = 3;
const ALIGNMENT_TOLERANCE = 1;

/**
 * Check equal card heights and matching task-row positions on desktop.
 * @param {Page} page - Browser page showing both summary cards.
 * @returns {Promise<void>} Resolves after checking the visible layout.
 */
async function expectAlignedSummaryCards(page: Page): Promise<void> {
  const completeness = page.getByRole('region', { name: 'Completeness summary' });
  const accuracy = page.getByRole('region', { name: 'Accuracy summary' });
  const completenessBox = await completeness.boundingBox();
  const accuracyBox = await accuracy.boundingBox();
  expect(Math.abs(completenessBox!.height - accuracyBox!.height)).toBeLessThanOrEqual(
    ALIGNMENT_TOLERANCE
  );
  for (let index = 0; index < TASK_COUNT; index += 1) {
    const left = await completeness.getByRole('listitem').nth(index).boundingBox();
    const right = await accuracy.getByRole('listitem').nth(index).boundingBox();
    expect(Math.abs(left!.y - right!.y)).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  }
}

test.describe('Task Heatmap assignment summaries', () => {
  test('aligns both summary cards above the heatmap and explains an N cell on focus', async ({
    page,
  }) => {
    await installRuntimeMock(page, createHeatmapScenario());
    await openHeatmapClass(page);
    await assignmentNameButton(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE).click();

    const completeness = page.getByRole('region', { name: 'Completeness summary' });
    const accuracy = page.getByRole('region', { name: 'Accuracy summary' });
    await expect(completeness).toBeVisible();
    await expect(accuracy).toBeVisible();

    // Measured layout: the two cards share a row grid, and both sit above the
    // heatmap table. Bounding boxes are only available in a real browser.
    await expectAlignedSummaryCards(page);
    const cardsBox = await completeness.boundingBox();
    const tableBox = await stickyTableHeaderHolder(page).boundingBox();
    expect(cardsBox!.y + cardsBox!.height).toBeLessThan(tableBox!.y);

    // Native focus opens the N explanation tooltip and blur dismisses it.
    const taskOne = completeness.getByRole('listitem', { name: 'Task 1', exact: true });
    const notAttempted = taskOne.getByText('2 not attempted / not applicable', { exact: true });
    // Park the mouse so the focus() scroll cannot hover a table header and open a competing tooltip.
    await page.mouse.move(0, 0);
    await notAttempted.focus();
    await expect(
      page.getByRole('tooltip', { name: /N means not attempted or not applicable/ })
    ).toContainText('N means not attempted or not applicable');
    await notAttempted.blur();
    await expect(
      page.getByRole('tooltip', { name: /N means not attempted or not applicable/ })
    ).toBeHidden();
  });
});

import { expect, test, type Page } from '@playwright/test';
import { pageContent } from '../src/pages/pageContent';
import { installRuntimeMock, selectVisibleOption } from './shared/endToEndRuntimeMocks';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_CLASS_NAME,
} from './helpers/task-heatmap-end-to-end-helpers';
import { stickyTableBody, stickyTableHeaderHolder } from './helpers/sticky-table-locators';
import {
  ASSIGNMENTS_CONTROL_INDEX,
  CLASS_CONTROL_INDEX,
  TOPICS_CONTROL_INDEX,
} from './helpers/shell-controls';

const HEATMAPS_LABEL = pageContent.heatmaps.heading;
const TOPIC_LABEL = 'Earth';

/**
 * Navigate to the standalone Heatmaps page.
 *
 * @param {Page} page The Playwright page under test.
 */
async function openHeatmaps(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('menuitem', { name: HEATMAPS_LABEL }).click();
  await expect(page.getByRole('heading', { level: 2, name: HEATMAPS_LABEL })).toBeVisible();
}

/**
 * Select the fixture class through the Classes multi-select and wait for
 * dependent controls to enable.
 *
 * @param {Page} page The Playwright page under test.
 */
async function selectClass(page: Page): Promise<void> {
  await page.getByRole('combobox').nth(CLASS_CONTROL_INDEX).click();
  await selectVisibleOption(page, HEATMAP_CLASS_NAME);
  // The multi-select keeps its dropdown open after picking an option; assert
  // the selection landed as a tag, then close the dropdown for the journey.
  await expect(
    page
      .locator('.ant-select')
      .nth(CLASS_CONTROL_INDEX)
      .locator('.ant-select-selection-item')
      .filter({ hasText: HEATMAP_CLASS_NAME })
  ).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox').nth(TOPICS_CONTROL_INDEX)).toBeEnabled();
  await expect(page.getByRole('combobox').nth(ASSIGNMENTS_CONTROL_INDEX)).toBeEnabled();
}

test.describe('Heatmaps builder', () => {
  test('builds a heatmap and opens a cell preview after selecting a class, topic, and assignment', async ({
    page,
  }) => {
    await installRuntimeMock(page, createHeatmapScenario());
    await openHeatmaps(page);
    await selectClass(page);

    await page.getByRole('combobox').nth(TOPICS_CONTROL_INDEX).click();
    await selectVisibleOption(page, TOPIC_LABEL);
    await page.getByRole('combobox').nth(ASSIGNMENTS_CONTROL_INDEX).click();
    await selectVisibleOption(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE);
    await page.keyboard.press('Escape');

    const header = stickyTableHeaderHolder(page);
    await expect(header).toBeVisible();
    await expect(header.getByRole('columnheader', { name: 'Forename' })).toHaveCount(1);
    await expect(header.getByRole('columnheader', { name: 'Surname' })).toHaveCount(1);
    const studentTwoRow = stickyTableBody(page)
      .locator('tbody tr.ant-table-row')
      .filter({ has: page.locator('[aria-label^="Student Two,"]') });
    await expect(studentTwoRow.locator('td').nth(0)).toHaveText('Student');
    await expect(studentTwoRow.locator('td').nth(1)).toHaveText('Two');
    await expect(header.getByRole('columnheader', { name: 'Task 1' })).toHaveCount(1);

    // Hovering a metric cell opens the real antd popover, which is browser-only.
    const cell = page.getByRole('button', {
      name: 'Student Two, Task 1, Completeness: 5',
      exact: true,
    });
    await expect(cell).toHaveCount(1);
    await cell.hover();
    const popover = page.locator('.ant-popover');
    await expect(popover).toBeVisible();
    await expect(popover.getByText('Reasoning', { exact: true })).toHaveCount(1);
    await expect(popover.getByText('Student Response', { exact: true })).toHaveCount(1);
  });
});

/**
 * Multi-class browser journey for the standalone Heatmaps surface.
 *
 * Selecting two classes mounts one class query per class and merges their rows
 * into a single sticky table, which only the real browser runtime exercises.
 * The journey also de-selects one class to prove the merged table drops its
 * rows and the Class column.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { installRuntimeMock, selectVisibleOption } from './shared/endToEndRuntimeMocks';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_CLASS_NAME,
  HEATMAP_SECOND_CLASS_NAME,
} from './helpers/task-heatmap-end-to-end-helpers';
import { stickyTableBody, stickyTableHeaderHolder } from './helpers/sticky-table-locators';
import { ASSIGNMENTS_CONTROL_INDEX, CLASS_CONTROL_INDEX } from './helpers/shell-controls';

/**
 * Roster sizes of the two classes the `secondClass` scenario serves: the
 * primary fixture class has ten students and the second class two. The fixture
 * rosters are not exported, so the expected Class-column sequence spells them
 * out here.
 */
const PRIMARY_CLASS_ROSTER_SIZE = 10;
const SECOND_CLASS_ROSTER_SIZE = 2;

/**
 * Navigate to the standalone Heatmaps page.
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the page heading is visible.
 */
async function openHeatmaps(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'Heatmaps', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Heatmaps' })).toBeVisible();
}

/**
 * Select the supplied classes, in order, through the Classes multi-select.
 * @param {Page} page - The Playwright page under test.
 * @param {ReadonlyArray<string>} classNames - Class display names to add.
 * @returns {Promise<void>} Resolves once the dropdown is closed.
 */
async function selectClasses(page: Page, classNames: ReadonlyArray<string>): Promise<void> {
  await page.getByRole('combobox').nth(CLASS_CONTROL_INDEX).click();
  for (const className of classNames) {
    await selectVisibleOption(page, className);
  }
  await page.keyboard.press('Escape');
}

/**
 * Remove one selected class by toggling its dropdown option off.
 * @param {Page} page - The Playwright page under test.
 * @param {string} className - Class display name to remove.
 * @returns {Promise<void>} Resolves once the option is deselected.
 */
async function deselectClass(page: Page, className: string): Promise<void> {
  await page.getByRole('combobox').nth(CLASS_CONTROL_INDEX).click();
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  const option = dropdown.locator('.ant-select-item-option').filter({ hasText: className });
  await expect(option).toHaveClass(/ant-select-item-option-selected/);
  await option.click();
  await expect(option).not.toHaveClass(/ant-select-item-option-selected/);
  await page.keyboard.press('Escape');
}

/**
 * Select the shared assignment definition through the Assignments multi-select.
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the dropdown is closed.
 */
async function selectSharedDefinition(page: Page): Promise<void> {
  const assignments = page.getByRole('combobox').nth(ASSIGNMENTS_CONTROL_INDEX);
  await expect(assignments).toBeEnabled();
  await assignments.click();
  await selectVisibleOption(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE);
  await page.keyboard.press('Escape');
}

/**
 * One student's merged table row, located by the accessible prefix of its
 * metric-cell buttons rather than its split name cells.
 * @param {Page} page - The Playwright page under test.
 * @param {string} studentName - The student's full display name.
 * @returns {Locator} The student's table row.
 */
function studentRow(page: Page, studentName: string): Locator {
  return stickyTableBody(page)
    .locator('tbody tr.ant-table-row')
    .filter({ has: page.locator(`[aria-label^="${studentName},"]`) });
}

/**
 * The Class column's rendered values, in row order.
 * @param {Page} page - The Playwright page under test.
 * @returns {Locator} The first cell of every data row.
 */
function classColumnCells(page: Page): Locator {
  return stickyTableBody(page).locator('tbody tr.ant-table-row td:first-child');
}

test.describe('Heatmaps multi-class builder', () => {
  test('merges two class row sets under a Class column and drops one class on de-selection', async ({
    page,
  }) => {
    await installRuntimeMock(page, createHeatmapScenario({ secondClass: true }));
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);
    await selectSharedDefinition(page);

    const header = stickyTableHeaderHolder(page);
    await expect(header).toBeVisible();
    await expect(header.getByRole('columnheader', { name: 'Class', exact: true })).toHaveCount(1);

    const firstClassRow = studentRow(page, 'Student Two');
    const secondClassRow = studentRow(page, 'Second Class Student One');
    await expect(firstClassRow).toHaveCount(1);
    await expect(secondClassRow).toHaveCount(1);
    await expect(firstClassRow.locator('td').first()).toHaveText(HEATMAP_CLASS_NAME);
    await expect(secondClassRow.locator('td').first()).toHaveText(HEATMAP_SECOND_CLASS_NAME);

    // Class groups are contiguous and ordered by class display name: the full
    // rendered sequence is every primary-class row, then every second-class
    // row, so a non-contiguous `A, B, A` order cannot pass.
    const expectedClassSequence = [
      ...Array.from({ length: PRIMARY_CLASS_ROSTER_SIZE }, () => HEATMAP_CLASS_NAME),
      ...Array.from({ length: SECOND_CLASS_ROSTER_SIZE }, () => HEATMAP_SECOND_CLASS_NAME),
    ];
    await expect
      .poll(async () => await classColumnCells(page).allInnerTexts())
      .toEqual(expectedClassSequence);

    // De-selecting the second class removes its rows and hides the Class column.
    await deselectClass(page, HEATMAP_SECOND_CLASS_NAME);
    await expect(studentRow(page, 'Second Class Student One')).toHaveCount(0);
    await expect(studentRow(page, 'Second Class Student Two')).toHaveCount(0);
    await expect(studentRow(page, 'Student Two')).toHaveCount(1);
    await expect(header.getByRole('columnheader', { name: 'Class', exact: true })).toHaveCount(0);
  });
});

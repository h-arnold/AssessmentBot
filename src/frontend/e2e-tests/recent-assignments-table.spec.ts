/**
 * Browser coverage for the Class page's Assignments table entry points.
 *
 * The canonical `medium` class-2 transport views supply the assignments through
 * the shared Class-page runtime scenario. Only the `getAssignment` prefetch queue
 * is supplied explicitly: its order and size come from the Class page's verified
 * warm-up lifecycle, with no fallback success.
 */

import { expect, test, type Locator } from '@playwright/test';
import { assignmentsTable } from './helpers/assignments-table-locators';
import { EXPECTED_ASSIGNMENT_TITLES } from './helpers/assignments-table-expectations';
import {
  classPageAssignmentQueue,
  openErrorClass,
} from './helpers/assessment-error-preview-journeys';

/** Assignment whose name button opens the heatmap in the navigation journey. */
const OPENED_TITLE = EXPECTED_ASSIGNMENT_TITLES.at(1);
if (OPENED_TITLE === undefined) {
  throw new Error('Canonical class must supply a second assignment for navigation.');
}

/**
 * Resolve only data rows, excluding the header and Ant Design's measure row.
 * @param {Locator} table - The Assignments table.
 * @returns {Locator} The data rows.
 */
function dataRows(table: Locator): Locator {
  return table.locator('tbody tr.ant-table-row');
}

test.describe('Assignments table', () => {
  test('opens the heatmap from an assignment-name button but not from a row', async ({ page }) => {
    await openErrorClass(page, { getAssignment: classPageAssignmentQueue() });

    const table = assignmentsTable(page);

    // A cell click is not an entry point: no heatmap heading appears and the
    // overview table stays mounted.
    await dataRows(table).first().getByRole('cell').nth(1).click();
    await expect(page.getByRole('heading', { name: OPENED_TITLE })).toHaveCount(0);
    await expect(table).toBeVisible();

    const openedButton = dataRows(table).getByRole('button', { name: OPENED_TITLE, exact: true });
    await expect(openedButton).toHaveCount(1);
    await openedButton.click();

    await expect(page.getByRole('heading', { name: OPENED_TITLE })).toBeVisible();
    await expect(table).toHaveCount(0);
  });
});

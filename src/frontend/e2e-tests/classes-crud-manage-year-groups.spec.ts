/**
 * Classes CRUD — Manage Year Groups browser journey tests.
 */

import { expect, test } from '@playwright/test';
import {
  ALIGNMENT_TOLERANCE_PX,
  MIN_WIDTH_DIFFERENCE_PX,
  baseClassPartials,
  baseGoogleClassrooms,
  baseCohorts,
  createSuccessfulClassesScenario,
  openClassesTabWithScenario,
} from './classes-crud.shared';
import { assertCreateButtonPositioning } from './helpers/classes-crud-modal-layout';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const manageYearGroupsYearGroups = [
  { key: 'year-7', name: 'Year 7' },
  { key: 'year-8', name: 'Year 8' },
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Opens the Classes tab with a baseline scenario suitable for year-group management tests.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @returns {Promise<void>} Resolves once the Classes tab is active.
 */
async function openClassesTabWithYearGroupManagementScenario(
  page: Parameters<typeof openClassesTabWithScenario>[0]
) {
  await openClassesTabWithScenario(page, {
    ...createSuccessfulClassesScenario({
      classPartials: baseClassPartials,
      cohorts: baseCohorts,
      googleClassrooms: baseGoogleClassrooms,
      yearGroups: manageYearGroupsYearGroups,
    }),
  });
}

/**
 * Opens the Manage Year Groups modal from the Classes tab toolbar.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @returns {Promise<import('@playwright/test').Locator>} The opened management modal.
 */
async function openManageYearGroupsModal(page: Parameters<typeof openClassesTabWithScenario>[0]) {
  await page.getByRole('button', { name: 'Manage Year Groups' }).click();
  const modal = page.getByRole('dialog', { name: /manage year groups/i });
  await expect(modal).toBeVisible();
  return modal;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Classes CRUD — Manage Year Groups', () => {
  test('closes the management modal via its close control', async ({ page }) => {
    await openClassesTabWithYearGroupManagementScenario(page);

    const modal = await openManageYearGroupsModal(page);

    await modal.getByRole('button', { name: /close/i }).click();

    await expect(modal).toHaveCount(0);
  });

  // Section 3 Red Phase: Visible-layout assertions for create button positioning

  test('Create year group button stays near the table start edge within tolerance', async ({
    page,
  }) => {
    await openClassesTabWithYearGroupManagementScenario(page);

    const modal = await openManageYearGroupsModal(page);

    await assertCreateButtonPositioning({
      modal,
      assertionType: 'left edge',
      createButtonName: /create year group/i,
      tableName: /year groups/i,
      tolerance: ALIGNMENT_TOLERANCE_PX,
    });
  });

  test('Create year group button width is at least 32px narrower than the Table width', async ({
    page,
  }) => {
    await openClassesTabWithYearGroupManagementScenario(page);

    const modal = await openManageYearGroupsModal(page);

    await assertCreateButtonPositioning({
      modal,
      assertionType: 'width',
      createButtonName: /create year group/i,
      tableName: /year groups/i,
      minDiff: MIN_WIDTH_DIFFERENCE_PX,
    });
  });
});

import { expect, test } from '@playwright/test';
import {
  ALIGNMENT_TOLERANCE_PX,
  MIN_WIDTH_DIFFERENCE_PX,
  baseClassPartials,
  baseGoogleClassrooms,
  baseYearGroups,
  createSuccessfulClassesScenario,
  openClassesTabWithScenario,
} from './classes-crud.shared';
import { assertCreateButtonPositioning } from './helpers/classes-crud-modal-layout';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const manageCohortsCohorts = [
  {
    key: 'cohort-2025',
    name: 'Cohort 2025',
    active: true,
    startYear: 2025,
    startMonth: 9,
  },
  {
    key: 'cohort-2024',
    name: 'Cohort 2024',
    active: false,
    startYear: 2024,
    startMonth: 9,
  },
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Opens the Classes tab with a baseline scenario suitable for cohort management tests.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @returns {Promise<void>} Resolves once the Classes tab is active.
 */
async function openClassesTabWithCohortManagementScenario(
  page: Parameters<typeof openClassesTabWithScenario>[0]
) {
  await openClassesTabWithScenario(page, {
    ...createSuccessfulClassesScenario({
      classPartials: baseClassPartials,
      cohorts: manageCohortsCohorts,
      googleClassrooms: baseGoogleClassrooms,
      yearGroups: baseYearGroups,
    }),
  });
}

/**
 * Opens the Manage Cohorts modal from the Classes tab toolbar.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 * @returns {Promise<import('@playwright/test').Locator>} The opened management modal.
 */
async function openManageCohortsModal(page: Parameters<typeof openClassesTabWithScenario>[0]) {
  await page.getByRole('button', { name: 'Manage Cohorts' }).click();
  const modal = page.getByRole('dialog', { name: /manage cohorts/i });
  await expect(modal).toBeVisible();
  return modal;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Classes CRUD — Manage Cohorts', () => {
  // Section 3 Red Phase: Visible-layout assertions for create button positioning

  test('Create cohort button stays near the table start edge within tolerance', async ({
    page,
  }) => {
    await openClassesTabWithCohortManagementScenario(page);

    const modal = await openManageCohortsModal(page);

    await assertCreateButtonPositioning({
      modal,
      assertionType: 'left edge',
      createButtonName: /create cohort/i,
      tableName: /cohorts/i,
      tolerance: ALIGNMENT_TOLERANCE_PX,
    });
  });

  test('Create cohort button width is at least 32px narrower than the Table width', async ({
    page,
  }) => {
    await openClassesTabWithCohortManagementScenario(page);

    const modal = await openManageCohortsModal(page);

    await assertCreateButtonPositioning({
      modal,
      assertionType: 'width',
      createButtonName: /create cohort/i,
      tableName: /cohorts/i,
      minDiff: MIN_WIDTH_DIFFERENCE_PX,
    });
  });
});

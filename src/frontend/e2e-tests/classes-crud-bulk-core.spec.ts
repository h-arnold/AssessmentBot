/**
 * Classes bulk core journey — E2E test.
 *
 * Covers the critical classes-management happy path in a real browser:
 * creating the selected notCreated rows in bulk, then setting an existing
 * inactive row active and seeing the refetched table reflect it.
 *
 * Navigation: the Classes management panel lives under Settings > Classes tab.
 */

import { expect, test } from '@playwright/test';
import { mockBulkCoreRuntime } from './helpers/classes-crud-bulk-core-scenario';
import {
  CANONICAL_NULL_CLASS_METADATA,
  createCanonicalNotAttemptedClassMetadata,
} from './helpers/class-metadata-fixtures';
import {
  classesTableAriaLabel,
  clickModalConfirmAndDismiss,
  openClassesManagementTab,
} from './helpers/classes-crud-bulk-scaffold';
import { waitForSelectPopupReady } from './helpers/select-popup-readiness';

const bulkCreateButtonLabel = 'Create ABClass';
const bulkActivateButtonLabel = 'Set active';

const notCreatedGCR = { classId: 'gcr-class-not-created-001', className: 'Year 11 History' };
const linkedGCR = { classId: 'gcr-class-linked-001', className: 'Year 10 Maths' };

/** Existing inactive class row used by the set-active journey. */
const linkedClassPartial = {
  classId: 'gcr-class-linked-001',
  className: 'Year 10 Maths',
  cohortKey: 'cohort-2025',
  courseLength: 2,
  yearGroupKey: 'year-10',
  classOwner: null,
  teachers: [],
  active: false,
  metadata: createCanonicalNotAttemptedClassMetadata(),
};

test.describe('classes bulk core journey', () => {
  test('submitting bulk create creates selected rows and closes the modal', async ({ page }) => {
    await mockBulkCoreRuntime(page, {
      googleClassrooms: [notCreatedGCR],
      classPartials: [],
      classPartialsAfterMutation: [
        {
          classId: notCreatedGCR.classId,
          className: notCreatedGCR.className,
          cohortKey: 'cohort-2025',
          courseLength: 2,
          yearGroupKey: 'year-11',
          classOwner: null,
          teachers: [],
          active: true,
          // A class created moments ago carries canonical null metadata.
          metadata: CANONICAL_NULL_CLASS_METADATA,
        },
      ],
      cohorts: [
        {
          key: 'cohort-2025',
          name: 'Cohort 2025',
          active: true,
          startYear: 2025,
          startMonth: 9,
        },
      ],
      yearGroups: [
        {
          key: 'year-11',
          name: 'Year 11',
        },
      ],
    });

    await page.goto('/');
    await openClassesManagementTab(page);

    const table = page.getByRole('table', { name: classesTableAriaLabel });
    const notCreatedRow = table.getByRole('row').filter({ hasText: notCreatedGCR.className });
    await notCreatedRow.getByRole('checkbox').check();
    await page.getByRole('button', { name: bulkCreateButtonLabel }).click();

    const dialog = page.getByRole('dialog', { name: bulkCreateButtonLabel });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Cohort' }).click();
    await waitForSelectPopupReady(page.getByRole('option', { name: 'Cohort 2025' }));
    await page.getByRole('option', { name: 'Cohort 2025' }).click();
    await dialog.getByRole('combobox', { name: 'Year group' }).click();
    await waitForSelectPopupReady(page.getByRole('option', { name: 'Year 11' }));
    await page.getByRole('option', { name: 'Year 11' }).click();
    await dialog.getByRole('spinbutton', { name: 'Course length' }).fill('2');
    await clickModalConfirmAndDismiss(dialog, dialog.getByRole('button', { name: 'OK' }));

    // The refetched row carries the submitted values and the created class is active.
    const createdRow = table.getByRole('row').filter({ hasText: notCreatedGCR.className });
    await expect(createdRow).toHaveCount(1);
    await expect(createdRow).toContainText('Cohort 2025');
    await expect(createdRow).toContainText('Year 11');
    await expect(createdRow.getByRole('cell', { name: 'Yes', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: bulkCreateButtonLabel })).toBeDisabled();
  });

  test('setting rows to active refetches the table with the row active', async ({ page }) => {
    await mockBulkCoreRuntime(page, {
      googleClassrooms: [linkedGCR],
      classPartials: [linkedClassPartial],
      classPartialsAfterMutation: [{ ...linkedClassPartial, active: true }],
    });

    await page.goto('/');
    await openClassesManagementTab(page);

    const table = page.getByRole('table', { name: classesTableAriaLabel });
    const linkedRow = table.getByRole('row').filter({ hasText: linkedGCR.className });
    await expect(linkedRow).toHaveCount(1);
    // Baseline: the row is inactive before the action.
    await expect(linkedRow.getByRole('cell', { name: 'No', exact: true })).toHaveCount(1);

    await linkedRow.getByRole('checkbox').check();
    await page.getByRole('button', { name: bulkActivateButtonLabel }).click();

    // After activation + refetch, the Active column flips to Yes.
    await expect(linkedRow.getByRole('cell', { name: 'Yes', exact: true })).toHaveCount(1);
  });
});

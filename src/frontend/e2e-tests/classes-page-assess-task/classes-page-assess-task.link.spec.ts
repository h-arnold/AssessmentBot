import { expect, test } from '@playwright/test';
import {
  algebraHomeworkEntry,
  createLinkableScenario,
} from '../helpers/classes-page-end-to-end-helpers';
import {
  ALGEBRA_HW_PARTIAL,
  pickLinkableDefinitionE2E,
  selectAssignmentAndStart,
  setupLinkableDialog,
} from '../helpers/classes-assess-task-journeys';

// ============================================================================
// Assess Task Modal — Playwright E2E Tests
// ============================================================================
//
// The link-to-existing-definition-and-start-a-run journey.  React 19
// StrictMode double-fires effects in development, so custom response queues
// provide an entry for each replay.
//
// Card layout (Year 10 panel is expanded by the shared modal setup helper):
//   Card 0: English 10       (class-english-10)
//   Card 1: Mathematics 10A  (class-math-10a)

test.describe('Assess Task modal', () => {
  test('"Link to Existing Definition" shows a tooltip when the picker would be empty', async ({
    page,
  }) => {
    // Partials with a different year group — no match for English 10 (year-group-10)
    const DIFFERENT_YEAR_GROUP_PARTIAL = {
      ...ALGEBRA_HW_PARTIAL,
      definitionKey: 'year-9-key',
      yearGroupKey: 'year-group-9',
      yearGroupLabel: 'Year 9',
    };

    const dialog = await setupLinkableDialog(
      page,
      createLinkableScenario({
        getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
        linkablePartialsEntry: { kind: 'success', data: [DIFFERENT_YEAR_GROUP_PARTIAL] },
      })
    );

    await selectAssignmentAndStart(dialog, page);

    const linkButton = dialog.getByRole('button', { name: 'Link to Existing Definition' });

    // The hover-rendered tooltip is browser-only: antd triggers it on a real
    // pointer hover and portals it outside the button.
    await linkButton.hover();
    await expect(page.getByRole('tooltip')).toContainText(
      /no assignment definitions exist for this class's year group/i
    );
  });

  test('linking a definition shows the success surface from the real Classes page', async ({
    page,
  }) => {
    const dialog = await setupLinkableDialog(
      page,
      createLinkableScenario({
        getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
      })
    );

    await selectAssignmentAndStart(dialog, page);
    await dialog.getByRole('button', { name: 'Link to Existing Definition' }).click();

    // Select the first (and only) option
    await pickLinkableDefinitionE2E(dialog, page, 'Algebra HW');

    // Click Link
    await dialog.getByRole('button', { name: 'Link' }).click();

    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' }).last()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Link' })).toHaveCount(0);
  });
});

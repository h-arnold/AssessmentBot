import { expect, test } from '@playwright/test';
import {
  algebraHomeworkEntry,
  createLinkableScenario,
} from '../helpers/classes-page-end-to-end-helpers';
import {
  selectAssignmentAndStart,
  setupLinkableDialog,
} from '../helpers/classes-assess-task-journeys';

// ============================================================================
// Assess Task Modal — Playwright E2E Tests
// ============================================================================
//
// Browser-only assertions for the link picker.  React 19 StrictMode
// double-fires effects in development, so custom response queues provide an
// entry for each replay.
//
// Card layout (Year 10 panel is expanded by the shared modal setup helper):
//   Card 0: English 10       (class-english-10)
//   Card 1: Mathematics 10A  (class-math-10a)

test.describe('Assess Task modal', () => {
  test('link picker combobox spans full width', async ({ page }) => {
    const dialog = await setupLinkableDialog(
      page,
      createLinkableScenario({
        getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
      })
    );

    await selectAssignmentAndStart(dialog, page);
    await dialog.getByRole('button', { name: 'Link to Existing Definition' }).click();

    // Measured layout is browser-only: assert the picker Select fills the modal
    // body's content width using layout offsets.
    const FULL_WIDTH_TOLERANCE_PX = 5;
    const comboboxWidth = await dialog
      .getByTestId('linkable-definition-select')
      .evaluate((element: HTMLElement) => element.offsetWidth);
    const bodyWidth = await dialog
      .locator('.ant-modal-body')
      .evaluate((element: HTMLElement) => element.offsetWidth);
    expect(Math.abs(comboboxWidth - bodyWidth)).toBeLessThan(FULL_WIDTH_TOLERANCE_PX);
  });
});

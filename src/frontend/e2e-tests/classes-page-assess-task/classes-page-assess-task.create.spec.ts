import { expect, test, type Page } from '@playwright/test';
import {
  installRuntimeMock,
  getMethodCalls,
  type RuntimeScenario,
} from '../shared/endToEndRuntimeMocks';
import {
  algebraHomeworkEntry,
  createAssessTaskScenario,
} from '../helpers/classes-page-end-to-end-helpers';
import {
  openAssessTaskModal,
  selectAssignmentAndStart,
} from '../helpers/classes-assess-task-journeys';

// ============================================================================
// Assess Task Modal — Playwright E2E Tests
// ============================================================================
//
// The create-a-definition-and-start-a-run journey.  React 19 StrictMode
// double-fires effects in development, so custom response queues provide an
// entry for each replay.
//
// Card layout (Year 10 panel is expanded by the shared modal setup helper):
//   Card 0: English 10       (class-english-10)
//   Card 1: Mathematics 10A  (class-math-10a)

/**
 * Opens the in-modal create review and changes its title so the wizard is dirty.
 *
 * @param {Page} page - Playwright page under test.
 * @returns {Promise<import('@playwright/test').Locator>} The owning modal dialog.
 */
async function openDirtyCreateReview(page: Page) {
  const scenario = createAssessTaskScenario({
    getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
  });
  await installRuntimeMock(page, scenario);
  const dialog = await openAssessTaskModal(page);

  await selectAssignmentAndStart(dialog, page);
  await dialog.getByRole('button', { name: 'Create New Definition' }).click();
  const title = dialog.getByRole('textbox', { name: /assignment title/i });
  await title.fill('Edited Algebra Homework');
  return page.getByRole('dialog', { name: /Assess Task —/ });
}

/**
 * Locates the nested discard confirmation without matching the owning modal.
 *
 * @param {Page} page - Playwright page under test.
 * @returns {import('@playwright/test').Locator} The discard confirmation dialog.
 */
function getDiscardConfirmationDialog(page: Page) {
  return page.locator('[role="dialog"][aria-labelledby="assignment-discard-confirm-title"]');
}

test.describe('Assess Task modal', () => {
  test('full in-modal create flow triggers auto-assessment and shows success', async ({ page }) => {
    const topicsData = [
      { key: 'topic-algebra', name: 'Algebra', yearGroupKeys: ['year-group-10'] },
    ];

    // Parsed definition returned by getAssignmentDefinition after document parse
    const parsedDefinition = {
      definitionKey: 'new-def-key',
      primaryTitle: 'Algebra Homework',
      primaryTopicKey: 'topic-algebra',
      primaryTopic: 'Algebra',
      yearGroupKey: 'year-group-10',
      yearGroupLabel: 'Year 10',
      alternateTitles: [],
      alternateTopics: [],
      documentType: 'SLIDES' as const,
      referenceDocumentId: 'ref-123',
      templateDocumentId: 'tpl-456',
      assignmentWeighting: 5,
      tasks: [{ taskId: 'task-1', taskTitle: 'Solve equations', taskWeighting: 1 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const scenario: RuntimeScenario = {
      ...createAssessTaskScenario({
        getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
      }),
      getAssignmentTopics: [
        { kind: 'success', data: topicsData },
        { kind: 'success', data: topicsData },
      ],
      getAssignmentDefinition: [
        { kind: 'success', data: parsedDefinition },
        { kind: 'success', data: parsedDefinition },
      ],
      upsertAssignmentDefinition: [
        { kind: 'success', data: parsedDefinition },
        { kind: 'success', data: parsedDefinition },
      ],
      startAssessmentRun: [
        { kind: 'success', data: { requestId: 'e2e-run-id' } },
        { kind: 'success', data: { requestId: 'e2e-run-id' } },
      ],
    };

    await installRuntimeMock(page, scenario);
    const dialog = await openAssessTaskModal(page);

    await selectAssignmentAndStart(dialog, page);
    await dialog.getByRole('button', { name: 'Create New Definition' }).click();

    // In-modal composition: create content renders inside the single owning dialog,
    // so no stacked "Create assignment" modal appears.
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: /create assignment/i })).toHaveCount(0);

    // Fill required fields: reference and template document URLs
    await dialog
      .getByRole('textbox', { name: /reference document url/i })
      .fill('https://docs.google.com/presentation/d/ref-123/edit');
    await dialog
      .getByRole('textbox', { name: /template document url/i })
      .fill('https://docs.google.com/presentation/d/tpl-456/edit');

    // Click Parse and continue
    await dialog.getByRole('button', { name: /parse and continue/i }).click();

    // Stage two renders in-modal: the task table and assignment weighting field.
    await expect(dialog.getByRole('table', { name: 'Task weightings' })).toBeVisible();
    await expect(dialog.getByRole('spinbutton', { name: /assignment weighting/i })).toBeVisible();

    // Wait for parse to complete then click Save
    await expect(dialog.getByRole('button', { name: /save/i })).toBeEnabled();
    await dialog.getByRole('button', { name: /save/i }).click();

    // Verify startAssessmentRun was called
    const calls = await getMethodCalls(page);
    expect(calls).toContain('startAssessmentRun');

    // Success alert should appear
    await expect(dialog.getByText(/assessment started for/i)).toBeVisible();

    // Footer should show Close button (scope to footer to disambiguate from modal X close)
    await expect(
      dialog.locator('.ant-modal-footer').getByRole('button', { name: 'Close' })
    ).toBeVisible();
  });

  test('owning-modal mask click confirms before dismissing dirty in-modal create edits', async ({
    page,
  }) => {
    const dialog = await openDirtyCreateReview(page);

    // antd v6 handles the mask on .ant-modal-wrap with a real mousedown/mouseup
    // pair, so this native pointer sequence is only faithful in a browser.
    await page.locator('.ant-modal-wrap').click({ position: { x: 10, y: 10 } });

    const discardDialog = getDiscardConfirmationDialog(page);
    await expect(discardDialog).toBeVisible();
    await expect(dialog).toBeVisible();

    await discardDialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(discardDialog).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Create New Definition' })).toBeVisible();
    await expect(dialog).toBeVisible();
  });
});

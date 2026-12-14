import { expect, test } from '@playwright/test';
import { installRuntimeMock, releaseNextDeferredSuccess } from '../shared/endToEndRuntimeMocks';
import { createAssessTaskScenario } from '../helpers/classes-page-end-to-end-helpers';
import { openAssessTaskModal, pickAssignmentE2E } from '../helpers/classes-assess-task-journeys';

// ============================================================================
// Assess Task Modal — Playwright E2E Tests
// ============================================================================
//
// The assess-task picker and modal states journey.  React 19 StrictMode
// double-fires effects in development, so custom response queues provide an
// entry for each replay.
//
// Card layout (Year 10 panel is expanded by the shared modal setup helper):
//   Card 0: English 10       (class-english-10)
//   Card 1: Mathematics 10A  (class-math-10a)

test.describe('Assess Task modal', () => {
  test('opens the picker and enables Start Assessment after selecting an assignment', async ({
    page,
  }) => {
    const scenario = createAssessTaskScenario();
    await installRuntimeMock(page, scenario);
    const dialog = await openAssessTaskModal(page);

    // The modal opens against the real Classes page with the owning class title
    // and an empty picker.
    await expect(dialog).toContainText('Assess Task — English 10');
    await expect(dialog.getByTestId('assignment-select')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeDisabled();

    // Pick through the real antd Select portal.
    await pickAssignmentE2E(dialog, page);

    await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeEnabled();
    // Use toHaveCount rather than toBeVisible — the antd Typography.Text element
    // may be resolved as hidden by Playwright depending on rendering context.
    await expect(
      dialog.locator('.ant-typography-secondary').getByText('Algebra Homework')
    ).toHaveCount(1);
  });

  test('shows spinner during fetch and transitions to Select on response', async ({ page }) => {
    // Two deferred entries for StrictMode.  The AssessTaskModal uses a raw
    // useEffect (not useQuery), so StrictMode fires the effect twice, creating
    // two separate fetch promises and two deferred entries.  The first
    // StrictMode mount's cleanup sets cancelled=true, so the first released
    // deferred is silently dropped.  We must release both deferreds: the first
    // is consumed by the cancelled mount, and the second triggers the visible
    // component's state update.
    const deferredEntry = {
      kind: 'deferredSuccess' as const,
      data: [{ assignmentId: 'cw-1', title: 'Algebra Homework' }],
    };

    const scenario = createAssessTaskScenario({
      getGoogleClassroomAssignments: [deferredEntry, deferredEntry],
    });
    await installRuntimeMock(page, scenario);
    const dialog = await openAssessTaskModal(page);

    // Verify loading spinner is visible
    await expect(dialog.getByRole('status')).toBeVisible();
    await expect(dialog.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    // Verify Start Assessment is disabled while loading
    await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeDisabled();

    // Verify Select is not rendered during loading
    await expect(dialog.getByTestId('assignment-select')).toHaveCount(0);

    // Release both deferred success responses: the first is consumed by the
    // cancelled StrictMode mount, the second transitions the visible component
    await releaseNextDeferredSuccess(page);
    await releaseNextDeferredSuccess(page);

    // Verify spinner is replaced by Select dropdown
    await expect(dialog.getByRole('status')).toHaveCount(0);
    await expect(dialog.getByTestId('assignment-select')).toBeVisible();

    // Verify Start Assessment remains disabled (no selection yet)
    await expect(dialog.getByRole('button', { name: 'Start Assessment' })).toBeDisabled();
  });

  test('clicking the modal mask closes the dialog', async ({ page }) => {
    const scenario = createAssessTaskScenario();
    await installRuntimeMock(page, scenario);
    await openAssessTaskModal(page);

    // antd v6 handles the mask on .ant-modal-wrap with a real mousedown/mouseup
    // pair, so this native pointer sequence is only faithful in a browser.
    await page.locator('.ant-modal-wrap').click({ position: { x: 10, y: 10 } });

    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

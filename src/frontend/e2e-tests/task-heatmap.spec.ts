import { expect, test } from '@playwright/test';
import { installRuntimeMock } from './shared/endToEndRuntimeMocks';
import { assignmentNameButton, assignmentsTable } from './helpers/assignments-table-locators';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_CLASS_NAME,
  openHeatmapClass,
} from './helpers/task-heatmap-end-to-end-helpers';

test.describe('Task Heatmap E2E journey', () => {
  test('opens the heatmap from an assignment-name button and returns to the overview', async ({
    page,
  }) => {
    const scenario = createHeatmapScenario();
    await installRuntimeMock(page, scenario);
    await openHeatmapClass(page);

    // The table exposes each assignment name as a button (primaryTitle display);
    // the surrounding row is not itself an entry point.
    const assignmentName = assignmentNameButton(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE);
    await expect(assignmentName).toHaveCount(1);
    await assignmentName.click();

    // Header: assignment display title (primaryTitle) + class name.
    await expect(
      page.getByRole('heading', { name: HEATMAP_ASSIGNMENT_DISPLAY_TITLE })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: HEATMAP_CLASS_NAME })).toBeVisible();

    // Back navigation swaps the heatmap route for the class overview in the
    // real shell, which only a browser can exercise.
    await page.getByRole('button', { name: 'Back to Class overview' }).click();
    await expect(assignmentsTable(page)).toBeVisible();
    await expect(page.getByText('Student Averages')).toBeVisible();
  });
});

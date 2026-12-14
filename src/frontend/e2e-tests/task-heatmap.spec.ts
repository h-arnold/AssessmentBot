import { expect, test } from '@playwright/test';
import { installRuntimeMock } from './shared/endToEndRuntimeMocks';
import { stickyTableBody, stickyTableHeaderHolder } from './helpers/sticky-table-locators';
import { assignmentNameButton, assignmentsTable } from './helpers/assignments-table-locators';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_CLASS_NAME,
  openHeatmapClass,
} from './helpers/task-heatmap-end-to-end-helpers';

/** Number of metric sub-columns per task group (Completeness, Accuracy, SPaG). */
const METRIC_SUBCOLUMN_COUNT = 3;
/** Human-readable task titles sourced from the warm-up partial (taskColumn.taskTitle). */
const HEATMAP_TASK_TITLES = ['Task 1', 'Task 2', 'Task 3'];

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

    // Grouped header: split student name columns + Task 1/2/3 with Completeness/Accuracy/SPaG.
    const header = stickyTableHeaderHolder(page);
    await expect(header).toBeVisible();
    await expect(header.getByRole('columnheader', { name: 'Forename' })).toHaveCount(1);
    await expect(header.getByRole('columnheader', { name: 'Surname' })).toHaveCount(1);
    const studentTwoRow = stickyTableBody(page)
      .locator('tbody tr.ant-table-row')
      .filter({ has: page.locator('[aria-label^="Student Two,"]') });
    await expect(studentTwoRow.locator('td').nth(0)).toHaveText('Student');
    await expect(studentTwoRow.locator('td').nth(1)).toHaveText('Two');
    for (const taskTitle of HEATMAP_TASK_TITLES) {
      await expect(header.getByRole('columnheader', { name: taskTitle })).toHaveCount(1);
    }
    await expect(header.getByRole('columnheader', { name: 'Completeness' })).toHaveCount(
      METRIC_SUBCOLUMN_COUNT
    );

    // Student Two's Task 1 Completeness cell shows green band + aria-label (integer, 0 dp).
    // The aria-label is applied to BOTH the `<td role="cell">` (via onCell) and the
    // popover trigger; the button role and exact accessible name disambiguate it.
    const cell = page.getByRole('button', {
      name: 'Student Two, Task 1, Completeness: 5',
      exact: true,
    });
    await expect(cell).toHaveCount(1);

    // Back navigation swaps the heatmap route for the class overview in the
    // real shell, which only a browser can exercise.
    await page.getByRole('button', { name: 'Back to Class overview' }).click();
    await expect(assignmentsTable(page)).toBeVisible();
    await expect(page.getByText('Student Averages')).toBeVisible();
  });
});

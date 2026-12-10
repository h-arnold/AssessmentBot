/**
 * Multi-class browser journeys for the standalone Heatmaps surface.
 *
 * Covers the Section 10 acceptance criteria: two classes render both row sets
 * with the Class column, de-selection drops one class's rows and the column,
 * a shared assignment definition is one Assignments option, a partial class
 * failure raises the sticky notice while the successful class stays, every
 * class failing blocks the surface, and the summary region gates on the
 * selected class count.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  installRuntimeMock,
  selectVisibleOption,
  type ResponseItem,
} from './shared/endToEndRuntimeMocks';
import {
  createHeatmapScenario,
  HEATMAP_ASSIGNMENT_DISPLAY_TITLE,
  HEATMAP_CLASS_ID,
  HEATMAP_CLASS_NAME,
  HEATMAP_SECOND_CLASS_ID,
  HEATMAP_SECOND_CLASS_NAME,
} from './helpers/task-heatmap-end-to-end-helpers';
import { stickyTableBody, stickyTableHeaderHolder } from './helpers/sticky-table-locators';
import { ASSIGNMENTS_CONTROL_INDEX, CLASS_CONTROL_INDEX } from './helpers/shell-controls';

const PARTIAL_NOTICE_TITLE = 'Some classes could not be included';
const ALL_CLASSES_FAILED_TITLE = 'We could not analyse the selected classes';
/** Length of the alternating multi-class first round: one entry per served class. */
const FIRST_ROUND_LENGTH = 2;
/**
 * Roster sizes of the two classes the `secondClass` scenario serves: the
 * primary fixture class has ten students and the second class two. The fixture
 * rosters are not exported, so the expected Class-column sequence spells them
 * out here.
 */
const PRIMARY_CLASS_ROSTER_SIZE = 10;
const SECOND_CLASS_ROSTER_SIZE = 2;

/**
 * Read one runtime success entry's payload, failing loudly on any other kind.
 * @param {ResponseItem | undefined} entry - A queued runtime response.
 * @returns {unknown} The success payload.
 */
function successData(entry: ResponseItem | undefined): unknown {
  if (entry?.kind !== 'success') {
    throw new Error('Expected a runtime success entry.');
  }
  return entry.data;
}

/**
 * Assert that every entry of a multi-class queue tail waits on the signal no
 * journey releases, so replays and refetches cannot overwrite the first round.
 * @param {ReadonlyArray<ResponseItem>} entries - The tail entries.
 * @returns {void}
 */
function expectHeldTail(entries: ReadonlyArray<ResponseItem>): void {
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) {
    expect(entry.kind).toBe('deferredSuccess');
    expect(entry.releaseSignal).toBe('heatmap-multi-class-queue-tail');
  }
}

/**
 * Navigate to the standalone Heatmaps page.
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the page heading is visible.
 */
async function openHeatmaps(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'Heatmaps', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Heatmaps' })).toBeVisible();
}

/**
 * Select the supplied classes, in order, through the Classes multi-select.
 * @param {Page} page - The Playwright page under test.
 * @param {ReadonlyArray<string>} classNames - Class display names to add.
 * @returns {Promise<void>} Resolves once the dropdown is closed.
 */
async function selectClasses(page: Page, classNames: ReadonlyArray<string>): Promise<void> {
  await page.getByRole('combobox').nth(CLASS_CONTROL_INDEX).click();
  for (const className of classNames) {
    await selectVisibleOption(page, className);
  }
  await page.keyboard.press('Escape');
}

/**
 * Remove one selected class by toggling its dropdown option off.
 * @param {Page} page - The Playwright page under test.
 * @param {string} className - Class display name to remove.
 * @returns {Promise<void>} Resolves once the option is deselected.
 */
async function deselectClass(page: Page, className: string): Promise<void> {
  await page.getByRole('combobox').nth(CLASS_CONTROL_INDEX).click();
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  const option = dropdown.locator('.ant-select-item-option').filter({ hasText: className });
  await expect(option).toHaveClass(/ant-select-item-option-selected/);
  await option.click();
  await expect(option).not.toHaveClass(/ant-select-item-option-selected/);
  await page.keyboard.press('Escape');
}

/**
 * Select the shared assignment definition through the Assignments multi-select.
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<void>} Resolves once the dropdown is closed.
 */
async function selectSharedDefinition(page: Page): Promise<void> {
  const assignments = page.getByRole('combobox').nth(ASSIGNMENTS_CONTROL_INDEX);
  await expect(assignments).toBeEnabled();
  await assignments.click();
  await selectVisibleOption(page, HEATMAP_ASSIGNMENT_DISPLAY_TITLE);
  await page.keyboard.press('Escape');
}

/**
 * One student's merged table row, located by the accessible prefix of its
 * metric-cell buttons rather than its split name cells.
 * @param {Page} page - The Playwright page under test.
 * @param {string} studentName - The student's full display name.
 * @returns {Locator} The student's table row.
 */
function studentRow(page: Page, studentName: string): Locator {
  return stickyTableBody(page)
    .locator('tbody tr.ant-table-row')
    .filter({ has: page.locator(`[aria-label^="${studentName},"]`) });
}

/**
 * The Class column's rendered values, in row order.
 * @param {Page} page - The Playwright page under test.
 * @returns {Locator} The first cell of every data row.
 */
function classColumnCells(page: Page): Locator {
  return stickyTableBody(page).locator('tbody tr.ant-table-row td:first-child');
}

test.describe('Heatmaps multi-class builder', () => {
  test('harness serves the second class partial only for multi-class scenarios', () => {
    const multiClassPartials = successData(
      createHeatmapScenario({ secondClass: true }).getABClassPartials?.[0]
    ) as ReadonlyArray<{ classId: string }>;
    expect(multiClassPartials.map((row) => row.classId)).toEqual([
      HEATMAP_CLASS_ID,
      HEATMAP_SECOND_CLASS_ID,
    ]);

    // The default scenario stays single-class.
    const singleClassPartials = successData(
      createHeatmapScenario().getABClassPartials?.[0]
    ) as unknown[];
    expect(singleClassPartials).toHaveLength(1);
  });

  test('harness serves per-class outcomes and a held tail', () => {
    const scenario = createHeatmapScenario({ secondClass: true, secondClassFailure: true });

    // One alternating round carries each class's own outcome...
    const queue = scenario.getABClass ?? [];
    expect(queue.slice(0, FIRST_ROUND_LENGTH).map((entry) => entry.kind)).toEqual([
      'success',
      'failureEnvelope',
    ]);
    // ...and every later read waits on a signal no journey releases.
    expectHeldTail(queue.slice(FIRST_ROUND_LENGTH));

    // The default scenario keeps its two-entry replay queue.
    expect(createHeatmapScenario().getABClass).toHaveLength(FIRST_ROUND_LENGTH);
  });

  test('selecting two classes shows the Class column and both class row sets', async ({ page }) => {
    await installRuntimeMock(page, createHeatmapScenario({ secondClass: true }));
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);
    await selectSharedDefinition(page);

    const header = stickyTableHeaderHolder(page);
    await expect(header).toBeVisible();
    await expect(header.getByRole('columnheader', { name: 'Class', exact: true })).toHaveCount(1);

    const firstClassRow = studentRow(page, 'Student Two');
    const secondClassRow = studentRow(page, 'Second Class Student One');
    await expect(firstClassRow).toHaveCount(1);
    await expect(secondClassRow).toHaveCount(1);
    await expect(firstClassRow.locator('td').first()).toHaveText(HEATMAP_CLASS_NAME);
    await expect(secondClassRow.locator('td').first()).toHaveText(HEATMAP_SECOND_CLASS_NAME);

    // Class groups are contiguous and ordered by class display name: the full
    // rendered sequence is every primary-class row, then every second-class
    // row, so a non-contiguous `A, B, A` order cannot pass.
    const expectedClassSequence = [
      ...Array.from({ length: PRIMARY_CLASS_ROSTER_SIZE }, () => HEATMAP_CLASS_NAME),
      ...Array.from({ length: SECOND_CLASS_ROSTER_SIZE }, () => HEATMAP_SECOND_CLASS_NAME),
    ];
    await expect
      .poll(async () => await classColumnCells(page).allInnerTexts())
      .toEqual(expectedClassSequence);
  });

  test('de-selecting one class removes its rows and hides the Class column', async ({ page }) => {
    await installRuntimeMock(page, createHeatmapScenario({ secondClass: true }));
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);
    await selectSharedDefinition(page);

    const header = stickyTableHeaderHolder(page);
    await expect(studentRow(page, 'Second Class Student One')).toHaveCount(1);
    await expect(studentRow(page, 'Student Two')).toHaveCount(1);

    await deselectClass(page, HEATMAP_SECOND_CLASS_NAME);

    await expect(studentRow(page, 'Second Class Student One')).toHaveCount(0);
    await expect(studentRow(page, 'Second Class Student Two')).toHaveCount(0);
    await expect(studentRow(page, 'Student Two')).toHaveCount(1);
    await expect(header.getByRole('columnheader', { name: 'Class', exact: true })).toHaveCount(0);
  });

  test('shows a shared assignment definition as a single Assignments option', async ({ page }) => {
    await installRuntimeMock(page, createHeatmapScenario({ secondClass: true }));
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);

    await page.getByRole('combobox').nth(ASSIGNMENTS_CONTROL_INDEX).click();
    const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
    const options = dropdown.locator('.ant-select-item-option');
    await expect(options).toHaveCount(1);
    await expect(options.filter({ hasText: HEATMAP_ASSIGNMENT_DISPLAY_TITLE })).toHaveCount(1);
  });

  test('keeps the successful class and warns when one class fails to load', async ({ page }) => {
    await installRuntimeMock(
      page,
      createHeatmapScenario({ secondClass: true, secondClassFailure: true })
    );
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);
    await selectSharedDefinition(page);

    // The successful class renders and the selected-class count keeps the
    // Class column visible.
    await expect(stickyTableHeaderHolder(page)).toBeVisible();
    await expect(
      stickyTableHeaderHolder(page).getByRole('columnheader', { name: 'Class', exact: true })
    ).toHaveCount(1);
    await expect(studentRow(page, 'Student Two')).toHaveCount(1);
    await expect(studentRow(page, 'Second Class Student One')).toHaveCount(0);

    // The excluded class is never silently omitted: one sticky notice names it.
    const partialNotice = page.getByRole('status').filter({ hasText: PARTIAL_NOTICE_TITLE });
    await expect(partialNotice).toHaveCount(1);
    await expect(partialNotice).toContainText(`${HEATMAP_SECOND_CLASS_NAME} could not be loaded.`);
    await expect(partialNotice.getByRole('button', { name: 'Close' })).toBeVisible();
  });

  test('blocks the surface when every selected class fails', async ({ page }) => {
    await installRuntimeMock(
      page,
      createHeatmapScenario({
        secondClass: true,
        classFailure: true,
        secondClassFailure: true,
      })
    );
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);

    await expect(page.getByText(ALL_CLASSES_FAILED_TITLE, { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(stickyTableHeaderHolder(page)).toHaveCount(0);
    // The Classes control stays enabled so the teacher can change the selection.
    await expect(page.getByRole('combobox').nth(CLASS_CONTROL_INDEX)).toBeEnabled();
  });

  test('hides the summary for two classes and restores it for one', async ({ page }) => {
    await installRuntimeMock(page, createHeatmapScenario({ secondClass: true }));
    await openHeatmaps(page);
    await selectClasses(page, [HEATMAP_CLASS_NAME, HEATMAP_SECOND_CLASS_NAME]);
    await selectSharedDefinition(page);

    // Two selected classes: the region is absent, keyed on the selected count.
    await expect(stickyTableHeaderHolder(page)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Completeness summary' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Accuracy summary' })).toHaveCount(0);

    await deselectClass(page, HEATMAP_SECOND_CLASS_NAME);

    // One selected class: the existing summary cards return.
    await expect(page.getByRole('region', { name: 'Completeness summary' })).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Accuracy summary' })).toHaveCount(1);
  });
});

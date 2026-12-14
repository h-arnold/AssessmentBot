import { expect, test, type Page } from '@playwright/test';
import {
  createChangedMetadataScenario,
  createLaterVersionMetadataScenario,
  POST_ANALYSIS_ASSIGNMENT_TITLE,
  POST_ANALYSIS_CLASS_NAME,
} from './helpers/post-analysis-metadata-scenarios';
import {
  getMethodCalls,
  installRuntimeMock,
  selectVisibleOption,
} from './shared/endToEndRuntimeMocks';
import { stickyTableWrapper } from './helpers/sticky-table-locators';

const EXPECTED_CLASS_READ_COUNT = 3;
const STRICT_MODE_READ_COUNT = 2;
const MAX_EXPECTED_WRITES = 1;
const EXPECTED_REFRESH_WRITE_COUNT = 2;
const EXPECTED_REFRESH_CLASS_READ_COUNT = 6;

/**
 * Select the canonical class through the Classes multi-select.
 * @param {Page} page - Browser page showing the standalone Heatmaps surface.
 * @returns {Promise<void>} Resolves once the tag landed and the dropdown closed.
 */
async function selectPostAnalysisClass(page: Page): Promise<void> {
  const classSelect = page.getByRole('combobox', { name: 'Classes', exact: true });
  await classSelect.click();
  await selectVisibleOption(page, POST_ANALYSIS_CLASS_NAME);
  // Multi-select: the dropdown stays open, so assert the tag then close it.
  await expect(
    page
      .locator('.ant-select')
      .filter({ has: classSelect })
      .locator('.ant-select-selection-item')
      .filter({ hasText: POST_ANALYSIS_CLASS_NAME })
  ).toHaveCount(1);
  await page.keyboard.press('Escape');
}

/**
 * Toggle the canonical assignment definition option and close the dropdown.
 *
 * The Assignments control binds definitions, one option per definition. The
 * canonical target definition has exactly one instance in the selected class,
 * so picking it selects that instance; picking it again deselects it.
 * @param {Page} page - Browser page with the Assignments dropdown closed.
 * @returns {Promise<void>} Resolves once the option click has been issued.
 */
async function toggleAssignmentDefinition(page: Page): Promise<void> {
  const assignments = page.getByRole('combobox', { name: 'Assignments', exact: true });
  await assignments.click();
  await selectVisibleOption(page, POST_ANALYSIS_ASSIGNMENT_TITLE);
  await page.keyboard.press('Escape');
}

test('persists changed post-analysis metadata for a class overview', async ({ page }) => {
  await installRuntimeMock(page, createChangedMetadataScenario('class'));
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'Classes' }).click();
  const card = page.getByRole('article').filter({ hasText: 'Synthetic Class 3' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic Class 3' })).toBeVisible();
  await expect
    .poll(async () => {
      const methodCalls = await getMethodCalls(page);
      return methodCalls.filter((method) => method === 'updateABClass').length;
    })
    .toBe(MAX_EXPECTED_WRITES);
  await expect
    .poll(async () => {
      const methodCalls = await getMethodCalls(page);
      return methodCalls.filter((method) => method === 'getABClass').length;
    })
    .toBe(EXPECTED_CLASS_READ_COUNT);
  await expect(page.getByRole('status').filter({ hasText: /warning/i })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('persists changed post-analysis metadata for standalone Heatmaps without a write loop', async ({
  page,
}) => {
  await installRuntimeMock(page, createChangedMetadataScenario('heatmaps'));
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'Heatmaps', exact: true }).click();
  await selectPostAnalysisClass(page);
  const assignments = page.getByRole('combobox', { name: 'Assignments', exact: true });
  await expect(assignments).toBeEnabled();
  await toggleAssignmentDefinition(page);
  await expect(stickyTableWrapper(page)).toBeVisible();

  const calls = await getMethodCalls(page);
  expect(calls.filter((method) => method === 'updateABClass')).toHaveLength(MAX_EXPECTED_WRITES);
  expect(calls.filter((method) => method === 'getABClass')).toHaveLength(EXPECTED_CLASS_READ_COUNT);
  expect(calls.filter((method) => method === 'getABClassPartials')).toHaveLength(
    STRICT_MODE_READ_COUNT
  );
  expect(calls.indexOf('updateABClass')).toBeLessThan(calls.lastIndexOf('getABClass'));
  expect(calls).toContain('getAssignment');

  // Removing and restoring the selected definition commits two visible dataset
  // changes, exercising post-commit effects against the same loaded source.
  await toggleAssignmentDefinition(page);
  await expect(stickyTableWrapper(page)).toHaveCount(0);
  await toggleAssignmentDefinition(page);
  await expect(stickyTableWrapper(page)).toBeVisible();
  const updateCountAssertion = expect
    .poll(async () => {
      const latestCalls = await getMethodCalls(page);
      return latestCalls.filter((method) => method === 'updateABClass').length;
    })
    .toBe(MAX_EXPECTED_WRITES);
  await updateCountAssertion;
  await expect(page.getByRole('status').filter({ hasText: /warning/i })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('writes a refreshed newer assignment version exactly once', async ({ page }) => {
  await installRuntimeMock(page, createLaterVersionMetadataScenario());
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'Heatmaps', exact: true }).click();
  await selectPostAnalysisClass(page);
  const assignments = page.getByRole('combobox', { name: 'Assignments', exact: true });
  await expect(assignments).toBeEnabled();
  await toggleAssignmentDefinition(page);
  await expect(stickyTableWrapper(page)).toBeVisible();
  await expect
    .poll(async () => {
      const methodCalls = await getMethodCalls(page);
      return methodCalls.filter((method) => method === 'updateABClass').length;
    })
    .toBe(MAX_EXPECTED_WRITES);
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect
    .poll(async () => {
      const methodCalls = await getMethodCalls(page);
      return methodCalls.filter((method) => method === 'updateABClass').length;
    })
    .toBe(EXPECTED_REFRESH_WRITE_COUNT);
  await expect
    .poll(async () => {
      const methodCalls = await getMethodCalls(page);
      return methodCalls.filter((method) => method === 'getABClass').length;
    })
    .toBe(EXPECTED_REFRESH_CLASS_READ_COUNT);
  const methodCalls = await getMethodCalls(page);
  expect(methodCalls.filter((method) => method === 'updateABClass')).toHaveLength(
    EXPECTED_REFRESH_WRITE_COUNT
  );
  await expect(page.getByRole('status').filter({ hasText: /warning/i })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

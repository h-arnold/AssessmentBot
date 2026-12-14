import { expect, type Locator, type Page } from '@playwright/test';
import type { RuntimeScenario } from '../shared/endToEndRuntimeMocks';
import { installRuntimeMock, selectVisibleOption } from '../shared/endToEndRuntimeMocks';
import {
  CLASSES_LABEL,
  createLinkableScenario,
  DEFAULT_LINKABLE_PARTIAL,
} from './classes-page-end-to-end-helpers';

// ============================================================================
// Assess Task dialog and link-picker journeys
// ============================================================================
//
// Shared interactions and fixtures for the Assess Task modal E2E suites.  The
// link-picker fixtures are defined once here and imported by both the link-flow
// and picker suites so their test data stays identical.

// ---------------------------------------------------------------------------
// Link-picker fixtures
// ---------------------------------------------------------------------------

export const ALGEBRA_HW_PARTIAL = {
  ...DEFAULT_LINKABLE_PARTIAL,
  definitionKey: 'algebra-hw-key',
};

/**
 * Installs a linkable runtime scenario and opens the Assess Task modal.
 *
 * Convenience helper that combines {@link installRuntimeMock} and
 * {@link openAssessTaskModal} for the link-picker flow preamble.
 * The caller is responsible for calling `selectAssignmentAndStart`
 * after this function returns.
 *
 * @param {Page} page - The Playwright page under test.
 * @param {RuntimeScenario} [scenario] - Optional scenario. Defaults to `createLinkableScenario()`.
 * @returns {Promise<ReturnType<typeof page.getByRole>>} The visible dialog locator.
 */
export async function setupLinkableDialog(
  page: Page,
  scenario?: RuntimeScenario
): Promise<ReturnType<typeof page.getByRole>> {
  await installRuntimeMock(page, scenario ?? createLinkableScenario());
  return openAssessTaskModal(page);
}

// ============================================================================
// Assess Task Modal Helpers
// ============================================================================

/**
 * Navigates to the Classes page and opens the first Assess Task modal.
 *
 * Handles the common test preamble: goto → menu click → panel visibility
 * check → Assess Task button click → dialog visibility check.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<ReturnType<typeof page.getByRole>>} The visible dialog locator.
 */
export async function openAssessTaskModal(page: Page): Promise<ReturnType<typeof page.getByRole>> {
  await page.goto('/');
  await page.getByRole('menuitem', { name: CLASSES_LABEL }).click();
  await expect(page.locator('#panel-content-year-group-9')).toBeVisible();
  await page.getByRole('heading', { level: 3, name: 'Year 10' }).click();
  await expect(page.locator('#panel-content-year-group-10')).toBeVisible();
  await page.getByRole('heading', { level: 3, name: 'Year 9' }).click();
  await expect(page.locator('#panel-content-year-group-9')).not.toBeVisible();

  await page
    .locator('#panel-content-year-group-10')
    .getByRole('button', { name: 'Assess Task' })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  return dialog;
}

/**
 * Selects an assignment from the combobox and clicks Start Assessment.
 *
 * @param {Locator} dialog - The modal dialog locator.
 * @param {Page} page - The Playwright page.
 * @param {string} [title] - The visible text of the assignment option to select.
 * @returns {Promise<void>}
 */
export async function selectAssignmentAndStart(
  dialog: Locator,
  page: Page,
  title: string = 'Algebra Homework'
): Promise<void> {
  await dialog.getByTestId('assignment-select').click();
  await selectVisibleOption(page, title);
  await dialog.getByRole('button', { name: 'Start Assessment' }).click();
}

/**
 * Opens the linkable-definition Select dropdown and selects the option matching
 * the given primary title.
 *
 * @param {Locator} dialog The Assess Task modal dialog locator.
 * @param {Page} page The Playwright page under test.
 * @param {string} title The primary title of the option to select.
 * @returns {Promise<void>}
 */
export async function pickLinkableDefinitionE2E(
  dialog: Locator,
  page: Page,
  title: string
): Promise<void> {
  await dialog.getByTestId('linkable-definition-select').click();
  await selectVisibleOption(page, title);
}

/**
 * Opens the assignment Select dropdown and selects the option matching
 * the given title.
 *
 * @param {Locator} dialog The Assess Task modal dialog locator.
 * @param {Page} page The Playwright page under test.
 * @param {string} [title] The visible text of the assignment option to select.
 * @returns {Promise<void>}
 */
export async function pickAssignmentE2E(
  dialog: Locator,
  page: Page,
  title: string = 'Algebra Homework'
): Promise<void> {
  await dialog.getByTestId('assignment-select').click();
  await selectVisibleOption(page, title);
}

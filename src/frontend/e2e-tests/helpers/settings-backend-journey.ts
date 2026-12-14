import { expect, type Page } from '@playwright/test';

/** Menu label of the Settings page. */
export const settingsMenuLabel = 'Settings';
/** Level-2 heading of the Settings page. */
export const settingsPageHeading = 'Settings';
/** Maximum Tab presses used to reach a backend settings field. */
const MAX_KEYBOARD_FOCUS_STEPS = 20;
/** Tab label that opens the backend settings panel. */
export const backendSettingsTabLabel = 'Backend settings';
/** Accessible name of the backend settings panel region. */
export const backendSettingsPanelLabel = 'Backend settings panel';
/** Label of the backend settings save button. */
export const saveButtonLabel = 'Save';
/** Label of the API key field. */
export const apiKeyLabel = 'API key';
/** Label of the backend URL field. */
export const backendUrlLabel = 'Backend URL';
/** Label of the backend assessor batch size field. */
export const backendAssessorBatchSizeLabel = 'Backend assessor batch size';
/** Helper copy shown when a stored API key already exists. */
export const storedApiKeyHelperCopy =
  'Stored API key already exists. Leave this field blank to keep it.';
/** Confirmation copy for a successful backend settings save. */
export const backendSettingsSavedCopy = 'Backend settings saved.';
/** Delay applied to the queued save so the loading state is observable. */
export const backendSettingsSaveDelayMs = 150;

/**
 * Opens the settings page and activates the backend settings tab.
 *
 * @param {Page} page The Playwright page under test.
 * @returns {Promise<void>} A promise that resolves once the tab is active.
 */
export async function openBackendSettings(page: Page): Promise<void> {
  await page.getByRole('menuitem', { name: settingsMenuLabel }).click();
  await expect(page.getByRole('heading', { level: 2, name: settingsPageHeading })).toBeVisible();
  await page.getByRole('tab', { name: backendSettingsTabLabel }).click();
}

/**
 * Uses keyboard navigation to reach and edit a backend settings field.
 *
 * @param {Page} page The Playwright page under test.
 * @param {object} options Keyboard navigation and field edit options.
 * @param {string} options.fieldLabel Accessible label of the field to edit.
 * @param {string} options.value Value to enter.
 * @returns {Promise<void>} A promise that resolves once the field is edited.
 */
export async function editFieldViaKeyboard(
  page: Page,
  options: { fieldLabel: string; value: string }
): Promise<void> {
  const field = page.getByLabel(options.fieldLabel);
  let hasReachedField = false;

  for (let index = 0; index < MAX_KEYBOARD_FOCUS_STEPS; index += 1) {
    await page.keyboard.press('Tab');
    hasReachedField = await field.evaluate((element) => element === document.activeElement);
    if (hasReachedField) break;
  }

  expect(hasReachedField).toBe(true);
  await expect(field).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(options.value);
}

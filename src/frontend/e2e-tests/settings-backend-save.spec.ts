import { expect, test } from '@playwright/test';
import { createBackendSettingsScenario, installRuntimeMock } from './shared/endToEndRuntimeMocks';
import {
  baseBackendConfig,
  refreshedBackendConfig,
  refreshedWriteResult,
} from './helpers/settings-backend-fixtures';
import {
  apiKeyLabel,
  backendAssessorBatchSizeLabel,
  backendSettingsSaveDelayMs,
  backendSettingsSavedCopy,
  editFieldViaKeyboard,
  openBackendSettings,
  saveButtonLabel,
  storedApiKeyHelperCopy,
} from './helpers/settings-backend-journey';

test.describe('backend settings save journey', () => {
  test('retains the stored API key when saving refreshed backend data', async ({ page }) => {
    await installRuntimeMock(
      page,
      createBackendSettingsScenario({
        getBackendConfig: [
          {
            kind: 'success',
            data: baseBackendConfig,
          },
          {
            kind: 'success',
            data: refreshedBackendConfig,
          },
        ],
        setBackendConfig: [
          {
            kind: 'success',
            data: refreshedWriteResult,
            delayMs: backendSettingsSaveDelayMs,
          },
        ],
      })
    );

    await page.goto('/');
    await openBackendSettings(page);

    await expect(page.getByText(storedApiKeyHelperCopy)).toBeVisible();

    await editFieldViaKeyboard(page, {
      fieldLabel: backendAssessorBatchSizeLabel,
      value: '45',
    });

    await page.getByRole('button', { name: saveButtonLabel }).click();

    await expect(page.getByRole('button', { name: saveButtonLabel })).toBeDisabled();
    await expect(page.getByText(backendSettingsSavedCopy)).toBeVisible();

    // The post-save refresh replaces the edited value, while the masked key
    // stays stored and the field stays blank.
    await expect(page.getByLabel(backendAssessorBatchSizeLabel)).toHaveValue('48');
    await expect(page.getByLabel(apiKeyLabel)).toHaveValue('');
    await expect(page.getByText(storedApiKeyHelperCopy)).toBeVisible();
  });
});

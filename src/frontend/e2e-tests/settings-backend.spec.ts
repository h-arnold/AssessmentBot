import { expect, test } from '@playwright/test';
import { backendApiKeyValidationMessage } from '@/services/backendConfiguration/backendConfigurationValidation';
import { createBackendSettingsScenario, installRuntimeMock } from './shared/endToEndRuntimeMocks';
import { noStoredKeyBackendConfig } from './helpers/settings-backend-fixtures';
import {
  apiKeyLabel,
  backendAssessorBatchSizeLabel,
  backendSettingsTabLabel,
  backendUrlLabel,
  editFieldViaKeyboard,
  openBackendSettings,
  saveButtonLabel,
} from './helpers/settings-backend-journey';

test.describe('backend settings journey', () => {
  test('supports keyboard-only edits and focuses the first invalid field when API key is required', async ({
    page,
  }) => {
    await installRuntimeMock(
      page,
      createBackendSettingsScenario({
        getBackendConfig: [
          {
            kind: 'success',
            data: noStoredKeyBackendConfig,
          },
        ],
        setBackendConfig: [],
      })
    );

    await page.goto('/');
    await openBackendSettings(page);

    await page.keyboard.press('Tab');
    await expect(page.getByRole('tabpanel', { name: backendSettingsTabLabel })).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(page.getByLabel(apiKeyLabel)).toBeFocused();

    await editFieldViaKeyboard(page, {
      fieldLabel: backendUrlLabel,
      value: 'https://backend-settings.example.com',
    });
    await editFieldViaKeyboard(page, {
      fieldLabel: backendAssessorBatchSizeLabel,
      value: '45',
    });

    await page.getByRole('button', { name: saveButtonLabel }).click();

    await expect(page.getByLabel(apiKeyLabel)).toBeFocused();
    await expect(page.getByText(backendApiKeyValidationMessage)).toBeVisible();
  });
});

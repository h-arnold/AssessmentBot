import { expect, test, type Locator } from '@playwright/test';
import type { BackendConfig } from '../src/services/backendConfiguration/backendConfiguration.zod';
import { createAuthorisationScenario, installRuntimeMock } from './shared/endToEndRuntimeMocks';

const settingsMenuLabel = 'Settings';
const settingsPageHeading = 'Settings';
const backendSettingsTabLabel = 'Backend settings';
const backendSettingsPanelLabel = 'Backend settings panel';
const panelCentreTolerancePixels = 2;

const backendConfig = {
  backendAssessorBatchSize: 30,
  apiKey: '****cdef',
  hasApiKey: true,
  backendUrl: 'https://backend.example.com',
  revokeAuthTriggerSet: false,
  daysUntilAuthRevoke: 60,
  slidesFetchBatchSize: 20,
  jsonDbMasterIndexKey: 'master-index',
  jsonDbLockTimeoutMs: 30_000,
  jsonDbLogLevel: 'INFO',
  jsonDbBackupOnInitialise: true,
  jsonDbRootFolderId: 'folder-1234',
} satisfies BackendConfig;

/**
 * Returns a rounded bounding box for a visible locator.
 *
 * @param {Locator} locator The locator whose bounding box should be measured.
 * @returns {Promise<{ left: number; right: number; width: number }>} The rounded box metrics.
 */
async function getRoundedBox(locator: Locator) {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('Expected locator to have a visible bounding box.');
  }

  const left = Math.round(box.x);
  const width = Math.round(box.width);

  return {
    left,
    right: left + width,
    width,
  };
}

test.describe('settings page width contracts', () => {
  test('keeps the outer Settings frame stable while rendering a narrower centred backend panel inside it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installRuntimeMock(page, {
      ...createAuthorisationScenario({
        warmupResponseFactory: () => ({ kind: 'success', data: [] }),
      }),
      getGoogleClassrooms: [
        { kind: 'success', data: [] },
        { kind: 'success', data: [] },
      ],
      getBackendConfig: [
        { kind: 'success', data: backendConfig },
        { kind: 'success', data: backendConfig },
      ],
      setBackendConfig: [],
    });

    await page.goto('/');
    await page.getByRole('menuitem', { name: settingsMenuLabel }).click();
    await expect(page.getByRole('heading', { level: 2, name: settingsPageHeading })).toBeVisible();

    const settingsPageContent = page
      .locator('section[aria-label="Settings page"] .app-page-content')
      .first();
    const classesFrameBox = await getRoundedBox(settingsPageContent);

    await page.getByRole('tab', { name: backendSettingsTabLabel }).click();

    const backendSettingsPanel = page.getByRole('region', { name: backendSettingsPanelLabel });
    await expect(backendSettingsPanel).toBeVisible();

    const backendFrameBox = await getRoundedBox(settingsPageContent);
    const backendPanelBox = await getRoundedBox(backendSettingsPanel);
    const leftInset = backendPanelBox.left - backendFrameBox.left;
    const rightInset = backendFrameBox.right - backendPanelBox.right;

    expect(backendFrameBox.width).toBe(classesFrameBox.width);
    expect(backendPanelBox.width).toBeLessThan(backendFrameBox.width);
    expect(leftInset).toBeGreaterThan(0);
    expect(Math.abs(leftInset - rightInset)).toBeLessThanOrEqual(panelCentreTolerancePixels);
  });
});

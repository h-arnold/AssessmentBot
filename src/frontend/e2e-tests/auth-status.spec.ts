import { expect, test } from '@playwright/test';
import {
  AUTHORISATION_WARMUP_METHODS,
  createAuthorisationScenario,
  installRuntimeMock,
  releaseNextDeferredSuccess,
} from './shared/endToEndRuntimeMocks';

test.describe('auth status flow', () => {
  test('shows a loading status region while authorisation is still loading', async ({ page }) => {
    await installRuntimeMock(
      page,
      createAuthorisationScenario({
        authorisationStatus: { kind: 'deferredSuccess', data: true },
        applicationAccess: {
          kind: 'deferredSuccess',
          data: { allowed: true, role: 'admin', email: 'owner@example.com', reason: 'ok' },
        },
        warmupResponseFactory: (data) => ({ kind: 'deferredSuccess', data }),
      })
    );

    await page.goto('/');

    const loadingStatus = page.getByRole('status', { name: 'Loading authorisation status' });
    await expect(loadingStatus).toBeVisible();
    await expect(page.getByText('Authorised', { exact: true })).toHaveCount(0);

    await releaseNextDeferredSuccess(page);
    await expect(page.getByRole('status', { name: 'Verifying access' })).toBeVisible();
    await expect(page.getByText('Authorised', { exact: true })).toHaveCount(0);

    await releaseNextDeferredSuccess(page);
    await expect(page.getByText('Authorised', { exact: true })).toBeVisible();

    for (let index = 0; index < AUTHORISATION_WARMUP_METHODS.length; index += 1) {
      await releaseNextDeferredSuccess(page);
    }

    await expect(loadingStatus).toHaveCount(0);
  });
});

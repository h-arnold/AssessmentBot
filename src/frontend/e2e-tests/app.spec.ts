import { expect, test, type Page } from '@playwright/test';
import { googleScriptRunApiHandlerFactorySource } from '../src/test/googleScriptRunHarness';
import { baseBackendConfig } from './helpers/settings-backend-fixtures';

const themeSwitchLabel = 'Dark mode';
const primaryNavigationLabel = 'Primary navigation';
const collapseNavigationButtonLabel = 'Collapse navigation';
const expandNavigationButtonLabel = 'Expand navigation';

/**
 * Returns the rendered theme mode switch.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Locator} The theme mode switch locator.
 */
function getThemeModeSwitch(page: Page) {
  return page.getByRole('switch', { name: themeSwitchLabel });
}

/**
 * Returns the computed header background colour.
 *
 * @param {Page} page - The Playwright page under test.
 * @returns {Promise<string>} The computed banner background colour.
 */
async function getHeaderBackgroundColour(page: Page) {
  const banner = page.getByRole('banner');
  await expect(banner).toBeVisible();
  return banner.evaluate((element) => getComputedStyle(element).backgroundColor);
}

/**
 * Installs a deterministic `google.script.run` mock that keeps auth status pending.
 *
 * @param {Page} page - The Playwright page under test.
 */
async function mockPendingGoogleScriptRun(page: Page) {
  await page.addInitScript(`
    (() => {
      const createGoogleScriptRunApiHandlerMock = ${googleScriptRunApiHandlerFactorySource};
      const backendConfigFixture = ${JSON.stringify(baseBackendConfig)};

      /**
       * Delivers a success envelope as the backend apiHandler does: a JSON string
       * that real GAS passes through, so explicit null properties survive.
       *
       * @param {*} handler The registered success handler.
       * @param {string} requestId Request correlation identifier.
       * @param {*} data Successful payload.
       */
      function sendSuccess(handler, requestId, data) {
        handler?.(JSON.stringify({ ok: true, requestId, data }));
      }

      globalThis.google = {
        script: {
          run: createGoogleScriptRunApiHandlerMock((request, callbacks) => {
            if (request?.method === 'getBackendConfig') {
              sendSuccess(callbacks.successHandler, 'req-backend-config', backendConfigFixture);
              return;
            }

            if (request?.method === 'hasScriptAuthorisation') {
               // AppAuthGate (wrapping the whole app in main.tsx) blocks the shell until
               // authorisation and startup warm-up have resolved, so this shell fixture supplies
               // valid empty responses for every warm-up dataset.
              sendSuccess(callbacks.successHandler, 'req-authorisation-status', true);
              return;
            }

            if (request?.method === 'getApplicationAccess') {
              sendSuccess(callbacks.successHandler, 'req-application-access', {
                allowed: true,
                role: 'admin',
                email: 'owner@example.com',
                reason: 'ok',
              });
              return;
            }

            if (request?.method === 'getABClassPartials') {
              sendSuccess(callbacks.successHandler, 'req-class-partials', []);
              return;
            }

            if (
              request?.method === 'getAssignmentDefinitionPartials' ||
              request?.method === 'getAssignmentTopics' ||
              request?.method === 'getCohorts' ||
              request?.method === 'getYearGroups'
            ) {
              sendSuccess(callbacks.successHandler, 'req-' + request.method, []);
            }
          }),
        },
      };
    })();
  `);
}

test.describe('app shell', () => {
  test('hamburger collapses and expands nav rail visually', async ({ page }) => {
    await mockPendingGoogleScriptRun(page);
    await page.goto('/');

    const collapseButton = page.getByRole('button', { name: collapseNavigationButtonLabel });
    const navigation = page.getByRole('navigation', { name: primaryNavigationLabel });
    const expandedBox = await navigation.boundingBox();

    expect(expandedBox).not.toBeNull();

    await collapseButton.click();

    // Re-acquire by the new accessible name after the toggle changes the button label.
    const expandButton = page.getByRole('button', { name: expandNavigationButtonLabel });
    const collapsedBox = await navigation.boundingBox();

    expect(collapsedBox).not.toBeNull();
    expect(collapsedBox!.width).toBeLessThan(expandedBox!.width);

    await expandButton.click();

    const reexpandedBox = await navigation.boundingBox();

    expect(reexpandedBox).not.toBeNull();
    expect(reexpandedBox!.width).toBeGreaterThan(collapsedBox!.width);
  });

  test('user can toggle between dark and light mode with computed-style changes', async ({
    page,
  }) => {
    await mockPendingGoogleScriptRun(page);
    await page.goto('/');

    const themeModeSwitch = getThemeModeSwitch(page);
    const initialHeaderBackground = await getHeaderBackgroundColour(page);

    await themeModeSwitch.click();

    await expect
      .poll(async () => getHeaderBackgroundColour(page), { timeout: 10_000 })
      .not.toBe(initialHeaderBackground);

    await themeModeSwitch.click();

    await expect
      .poll(async () => getHeaderBackgroundColour(page), { timeout: 10_000 })
      .toBe(initialHeaderBackground);
  });
});

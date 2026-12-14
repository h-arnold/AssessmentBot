/**
 * Settings Topics browser journey.
 *
 * The mask-close route is covered here because HappyDOM cannot reproduce Ant
 * Design's mask mousedown/mouseup handling. The modal's other interactions are
 * covered by the `ManageTopicsModal` unit suite under
 * `features/referenceData/ManageTopicsModal/`.
 */

import { expect, test, type Page } from '@playwright/test';
import { mockTopics } from '../src/test/assignmentDefinition/sharedTestFixtures';
import { googleScriptRunApiHandlerFactorySource } from '../src/test/googleScriptRunHarness';
import { baseYearGroups } from './classes-crud.shared';
import {
  assertTransientStateResetOnClose,
  topicsModalConfig,
} from './helpers/classes-crud-modal-layout';

// ---------------------------------------------------------------------------
// Test Data
// ---------------------------------------------------------------------------

const settingsMenuLabel = 'Settings';
const settingsPageHeading = 'Settings';
const referenceDataTabLabel = 'Reference Data';

// Topics for testing - using the shared fixtures
const baseTopics = mockTopics;

// ---------------------------------------------------------------------------
// Runtime Mock
// ---------------------------------------------------------------------------

/**
 * Installs a browser-side `google.script.run` mock for the topics management feature.
 *
 * @param {Page} page Playwright page.
 * @returns {Promise<void>} A promise that resolves once the init script is installed.
 */
async function mockTopicsCrudRuntime(page: Page) {
  await page.addInitScript(`
    (() => {
      const createGoogleScriptRunApiHandlerMock = ${googleScriptRunApiHandlerFactorySource};

      function sendSuccess(handler, data, requestId) {
        if (handler !== undefined) {
          // The backend apiHandler returns the envelope as a JSON string and real GAS
          // passes it through, so fixtures keep their explicit null properties.
          handler(JSON.stringify({ ok: true, requestId, data }));
        }
      }

      globalThis.google = {
        script: {
          run: createGoogleScriptRunApiHandlerMock((request, callbacks) => {
            const method = request?.method;

            if (method === 'hasScriptAuthorisation') {
              sendSuccess(callbacks.successHandler, true, 'req-auth-status');
              return;
            }

            if (method === 'getApplicationAccess') {
              sendSuccess(
                callbacks.successHandler,
                { allowed: true, role: 'admin', email: 'owner@example.com', reason: 'ok' },
                'req-application-access'
              );
              return;
            }

            if (method === 'getABClassPartials') {
              sendSuccess(callbacks.successHandler, [], 'req-class-partials');
              return;
            }

            if (method === 'getCohorts' || method === 'getAssignmentDefinitionPartials') {
              sendSuccess(callbacks.successHandler, [], 'req-' + method);
              return;
            }

            if (method === 'getBackendConfig') {
              sendSuccess(callbacks.successHandler, {}, 'req-backend-config');
              return;
            }

            if (method === 'getAssignmentTopics') {
              sendSuccess(callbacks.successHandler, ${JSON.stringify(baseTopics)}, 'req-assignment-topics');
              return;
            }

            if (method === 'getYearGroups') {
              sendSuccess(callbacks.successHandler, ${JSON.stringify(baseYearGroups)}, 'req-year-groups');
              return;
            }

            callbacks.failureHandler?.(new Error('No mocked response configured for method: ' + String(method)));
          }),
        },
      };
    })();
  `);
}

/**
 * Opens the Settings page with topics management scenario.
 *
 * @param {Page} page Playwright page.
 * @returns {Promise<void>} A promise that resolves once the Settings > Reference Data tab is active.
 */
async function openSettingsTopicsTab(page: Page) {
  await mockTopicsCrudRuntime(page);
  await page.goto('/');

  // Navigate to Settings
  await page.getByRole('menuitem', { name: settingsMenuLabel }).click();
  await expect(page.getByRole('heading', { level: 2, name: settingsPageHeading })).toBeVisible();

  // Navigate to Reference Data tab
  await page.getByRole('tab', { name: referenceDataTabLabel }).click();
  await expect(page.getByRole('region', { name: /reference data/i })).toBeVisible();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Settings Topics CRUD — Manage Topics', () => {
  test('Mask close dismisses modal and reopening starts from a clean ready state', async ({
    page,
  }) => {
    await assertTransientStateResetOnClose({
      page,
      setupScenario: () => openSettingsTopicsTab(page),
      closeMethod: 'mask',
      config: topicsModalConfig,
    });
  });
});

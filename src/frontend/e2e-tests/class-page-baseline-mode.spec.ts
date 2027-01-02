/**
 * Class page "Averages basis" mode-control browser journey.
 *
 * The light-theme half proves the keyboard-modality computed outline. The
 * dark-theme half checks visibility and usability only: baseline selection,
 * Segmented motion settling and the resulting radio checked state.
 *
 * The scenario uses the heatmap class fixture with the base scenario's
 * equal-version metadata anchor so the StrictMode-safe queue keeps the
 * background metadata task on its no-op write path.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { installRuntimeMock, type RuntimeScenario } from './shared/endToEndRuntimeMocks';
import { createHeatmapScenario, openHeatmapClass } from './helpers/task-heatmap-end-to-end-helpers';
import {
  buildClassFullDocument,
  type HeatmapSkippedTasksByStudentId,
} from './helpers/task-heatmap-class-fixtures';

// Visible control copy pinned by the attempt-baseline layout specification
// (copy home: `pageContent` under `classDetail`).
const MODE_CONTROL_LABEL = 'Averages basis';
const ABSOLUTE_OPTION_LABEL = 'All tasks';
const BASELINE_OPTION_LABEL = 'Baseline tasks';

/**
 * Build the StrictMode-safe heatmap scenario while keeping the base scenario's
 * equal-version metadata anchor. The anchored metadata snapshot keeps the
 * background metadata task on its no-op write path.
 *
 * @param {HeatmapSkippedTasksByStudentId} skippedTasksByStudentId - Per-student
 *   task skips; the retained journey passes an empty object.
 * @returns {RuntimeScenario} Scenario for the mode-control journey.
 */
function createBaselineModeScenario(
  skippedTasksByStudentId: HeatmapSkippedTasksByStudentId
): RuntimeScenario {
  const baseScenario = createHeatmapScenario();
  const [classEntry] = baseScenario.getABClass ?? [];
  if (classEntry?.kind !== 'success') {
    throw new Error('The heatmap scenario must open with a successful class response.');
  }
  const anchoredMetadata = ClassFullSchema.parse(classEntry.data).metadata;
  const classDocument = ClassFullSchema.parse(buildClassFullDocument(skippedTasksByStudentId));
  classDocument.metadata = anchoredMetadata;
  return {
    ...baseScenario,
    getABClass: [
      { kind: 'success' as const, data: classDocument },
      { kind: 'success' as const, data: classDocument },
    ],
  };
}

/**
 * Locate the Class page's mode control.
 * @param {Page} page - Browser page showing the Class page.
 * @returns {Locator} The "Averages basis" radiogroup.
 */
function getModeControl(page: Page): Locator {
  return page.getByRole('radiogroup', { name: MODE_CONTROL_LABEL });
}

/**
 * Wait for the Segmented thumb motion to settle on the chosen option.
 *
 * The thumb element exists only while the slide animation runs; at rest the
 * selected item carries the selected class again. Asserting both keeps the
 * post-toggle assertions on the settled state.
 * @param {Locator} control - The mode-control radiogroup.
 * @param {string} optionLabel - The option the thumb must settle on.
 * @returns {Promise<void>} Resolves once the motion has settled.
 */
async function expectModeSettled(control: Locator, optionLabel: string): Promise<void> {
  await expect(control.locator('.ant-segmented-thumb')).toHaveCount(0);
  await expect(
    control.locator('.ant-segmented-item-selected', { hasText: optionLabel })
  ).toHaveCount(1);
}

test.describe('Class page Averages basis mode control', () => {
  test('shows the light-theme keyboard focus outline and keeps the control usable in the dark theme', async ({
    page,
  }) => {
    await installRuntimeMock(page, createBaselineModeScenario({}));
    await openHeatmapClass(page);

    const control = getModeControl(page);
    await expect(control).toBeVisible();
    await expect(control.getByRole('radio', { name: ABSOLUTE_OPTION_LABEL })).toBeChecked();

    // Light theme: enter keyboard modality, then focus the control so its
    // focus-visible outline applies (the ring is keyboard-modality gated).
    await page.keyboard.press('Tab');
    await control.focus();
    await expect(control).toBeFocused();
    const focusStyle = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
      };
    });
    expect(focusStyle.outlineStyle).toBe('solid');
    expect(focusStyle.outlineWidth).not.toBe('0px');
    expect(focusStyle.outlineColor).not.toBe('transparent');
    expect(focusStyle.outlineColor).not.toBe('rgba(0, 0, 0, 0)');

    // Dark theme: check visibility, baseline selection, motion settle and
    // checked state.
    const themeSwitch = page.getByRole('switch', { name: 'Dark mode' });
    await themeSwitch.click();
    await expect(themeSwitch).toBeChecked();
    const darkControl = getModeControl(page);
    await expect(darkControl).toBeVisible();
    await darkControl.getByText(BASELINE_OPTION_LABEL).click();
    await expectModeSettled(darkControl, BASELINE_OPTION_LABEL);
    await expect(darkControl.getByRole('radio', { name: BASELINE_OPTION_LABEL })).toBeChecked();
  });
});

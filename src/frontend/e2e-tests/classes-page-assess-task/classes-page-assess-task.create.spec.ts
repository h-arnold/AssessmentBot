import { expect, test } from '@playwright/test';
import { installRuntimeMock, type RuntimeScenario } from '../shared/endToEndRuntimeMocks';
import {
  algebraHomeworkEntry,
  createAssessTaskScenario,
} from '../helpers/classes-page-end-to-end-helpers';
import {
  openAssessTaskModal,
  selectAssignmentAndStart,
} from '../helpers/classes-assess-task-journeys';

// ============================================================================
// Assess Task Modal — Playwright E2E Tests
// ============================================================================
//
// The create-a-definition-and-start-a-run journey.  React 19 StrictMode
// double-fires effects in development, so custom response queues provide an
// entry for each replay.
//
// Card layout (Year 10 panel is expanded by the shared modal setup helper):
//   Card 0: English 10       (class-english-10)
//   Card 1: Mathematics 10A  (class-math-10a)

test.describe('Assess Task modal', () => {
  test('creating a definition shows the success surface from the real Classes page', async ({
    page,
  }) => {
    const topicsData = [
      { key: 'topic-algebra', name: 'Algebra', yearGroupKeys: ['year-group-10'] },
    ];

    // Parsed definition returned by getAssignmentDefinition after document parse
    const parsedDefinition = {
      definitionKey: 'new-def-key',
      primaryTitle: 'Algebra Homework',
      primaryTopicKey: 'topic-algebra',
      primaryTopic: 'Algebra',
      yearGroupKey: 'year-group-10',
      yearGroupLabel: 'Year 10',
      alternateTitles: [],
      alternateTopics: [],
      documentType: 'SLIDES' as const,
      referenceDocumentId: 'ref-123',
      templateDocumentId: 'tpl-456',
      assignmentWeighting: 5,
      tasks: [{ taskId: 'task-1', taskTitle: 'Solve equations', taskWeighting: 1 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const scenario: RuntimeScenario = {
      ...createAssessTaskScenario({
        getGoogleClassroomAssignments: [algebraHomeworkEntry(), algebraHomeworkEntry()],
      }),
      getAssignmentTopics: [
        { kind: 'success', data: topicsData },
        { kind: 'success', data: topicsData },
      ],
      getAssignmentDefinition: [
        { kind: 'success', data: parsedDefinition },
        { kind: 'success', data: parsedDefinition },
      ],
      upsertAssignmentDefinition: [
        { kind: 'success', data: parsedDefinition },
        { kind: 'success', data: parsedDefinition },
      ],
      startAssessmentRun: [
        { kind: 'success', data: { requestId: 'e2e-run-id' } },
        { kind: 'success', data: { requestId: 'e2e-run-id' } },
      ],
    };

    await installRuntimeMock(page, scenario);
    const dialog = await openAssessTaskModal(page);

    await selectAssignmentAndStart(dialog, page);
    await dialog.getByRole('button', { name: 'Create New Definition' }).click();

    // Fill required fields: reference and template document URLs
    await dialog
      .getByRole('textbox', { name: /reference document url/i })
      .fill('https://docs.google.com/presentation/d/ref-123/edit');
    await dialog
      .getByRole('textbox', { name: /template document url/i })
      .fill('https://docs.google.com/presentation/d/tpl-456/edit');

    // Click Parse and continue
    await dialog.getByRole('button', { name: /parse and continue/i }).click();

    // Wait for parse to complete then click Save
    await expect(dialog.getByRole('button', { name: /save/i })).toBeEnabled();
    await dialog.getByRole('button', { name: /save/i }).click();

    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' }).last()).toBeVisible();
    await expect(dialog.getByRole('button', { name: /save/i })).toHaveCount(0);
  });
});

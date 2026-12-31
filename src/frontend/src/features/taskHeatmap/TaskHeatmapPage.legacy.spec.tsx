/**
 * Assignment status tag on the Task Heatmap navigation card.
 *
 * Pins the `'legacy'` read marker behaviour described in
 * `LEGACY_ASSIGNMENT_READ_LAYOUT.md`: the tag follows the selected assignment
 * in the loaded class response, appears only in the normal navigation card,
 * carries no interaction, and survives full-preview loading and failure.
 *
 * Fixtures validate the committed canonical `small` class and assignment
 * records against their transport schemas, deep-freeze them, and clone per
 * test, changing only the selected assignment's marker so real scores and
 * content are retained. The definition partial is derived from the same
 * canonical assignment, so the page resolves task titles and renders its
 * normal navigation and table.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import { QueryClientProvider } from '@tanstack/react-query';
import smallClassesRaw from '@synthetic/small/classesById.json?raw';
import smallAssignmentsRaw from '@synthetic/small/assignmentsByKey.json?raw';
import { mockGetAssignment, mockTaskHeatmapTable } from '@/test/taskHeatmapPageMocks';
import { analyserResultFixture } from '@/test/taskHeatmapPageFixtures';
import { createTestQueryClient } from '@/test/dataAnalysis/heatmapFixtures';
import { deepFreeze, requireRecord } from '@/test/shared/canonicalFixturePrimitives';
import { AssignmentFullSchema } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import type { AssignmentFull } from '@/services/assignmentAssessment/assignmentAssessment.zod';
import { AssignmentDefinitionPartialSchema } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import type { AssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { ClassFullSchema } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import { queryKeys } from '@/query/queryKeys';
import type { ReRunContext } from '../shared/reRunAssessmentContext';
import { TaskHeatmapPage } from './TaskHeatmapPage';

const LEGACY_TAG_TEXT = 'Reassessment required';
const SELECTED_ASSIGNMENT_ID = 'assignment-0-1';
const CANONICAL_CLASS_ID = 'class-0';

const classesById = JSON.parse(smallClassesRaw) as Record<string, unknown>;
const assignmentsByKey = JSON.parse(smallAssignmentsRaw) as Record<string, unknown>;

/** Canonical `class-0` roster, validated against `ClassFullSchema`. */
const CANONICAL_CLASS: ClassFull = deepFreeze(
  ClassFullSchema.parse(requireRecord(classesById, CANONICAL_CLASS_ID, 'classesById'))
);

/** Canonical selected assignment, validated against `AssignmentFullSchema`. */
const CANONICAL_ASSIGNMENT: AssignmentFull = deepFreeze(
  AssignmentFullSchema.parse(
    requireRecord(assignmentsByKey, SELECTED_ASSIGNMENT_ID, 'assignmentsByKey')
  )
);

/** Optional render inputs: definition partials and the rerun-callback switch. */
type RenderOptions = Readonly<{
  partials?: AssignmentDefinitionPartial[];
  withReRunCallback?: boolean;
  onReRunAssessment?: (context: ReRunContext) => void;
}>;

/**
 * Derive the definition partial for the canonical selected assignment, the same
 * projection the backend emits for its full definition.
 * @returns {AssignmentDefinitionPartial} The partial whose key and tasks match the assignment.
 */
function buildCanonicalPartial(): AssignmentDefinitionPartial {
  const definition = CANONICAL_ASSIGNMENT.assignmentDefinition;
  const partial: Record<string, unknown> = {
    primaryTitle: definition.primaryTitle,
    primaryTopic: definition.primaryTopic,
    primaryTopicKey: definition.primaryTopicKey,
    yearGroupKey: definition.yearGroupKey,
    yearGroupLabel: definition.yearGroupLabel,
    alternateTitles: definition.alternateTitles,
    alternateTopics: definition.alternateTopics,
    documentType: definition.documentType,
    referenceDocumentId: definition.referenceDocumentId,
    templateDocumentId: definition.templateDocumentId,
    assignmentWeighting: definition.assignmentWeighting,
    definitionKey: definition.definitionKey,
    tasks: Object.values(definition.tasks).map((task) => {
      return {
        taskId: task.id,
        taskWeighting: task.taskWeighting,
        taskTitle: task.taskTitle,
      };
    }),
    createdAt: definition.createdAt,
    updatedAt: definition.updatedAt,
  };
  return AssignmentDefinitionPartialSchema.parse(partial);
}

/** Definition partial derived from the canonical assignment, validated against its schema. */
const CANONICAL_PARTIAL: AssignmentDefinitionPartial = deepFreeze(buildCanonicalPartial());

/**
 * Clone the canonical class and set the selected assignment's read marker.
 * @param {'legacy' | 1} marker - The read marker to apply to the selected assignment.
 * @returns {ClassFull} A detached class view with only that marker changed.
 */
function buildClassWithMarker(marker: 'legacy' | 1): ClassFull {
  const clone = structuredClone(CANONICAL_CLASS);
  const assignment = clone.assignments.find(
    (entry) => entry.assignmentId === SELECTED_ASSIGNMENT_ID
  );
  if (!assignment) throw new Error(`Canonical ${SELECTED_ASSIGNMENT_ID} is missing`);
  assignment.assessmentContractVersion = marker;
  return clone;
}

/**
 * Clone the canonical full assignment for the selected assignment.
 * @returns {AssignmentFull} A detached full assignment read.
 */
function buildCanonicalAssignmentFixture(): AssignmentFull {
  return structuredClone(CANONICAL_ASSIGNMENT);
}

/**
 * Render the page with the canonical class fixture and an isolated query client.
 * @param {ClassFull} classFull - The class view supplied to the page.
 * @param {RenderOptions} [options] - Definition partials and the rerun-callback switch.
 * @returns {object} The query client, the render result, and a class-swapping rerender helper.
 */
function renderPage(classFull: ClassFull, options: RenderOptions = {}) {
  const queryClient = createTestQueryClient();
  // Hoisted so a rerender keeps the same callback reference (for example a
  // gate-controlled rerun mock) instead of minting a fresh one.
  const onReRunAssessment =
    options.onReRunAssessment ?? (options.withReRunCallback === false ? undefined : vi.fn());
  const buildTree = (nextClassFull: ClassFull) => {
    return (
      <QueryClientProvider client={queryClient}>
        <App>
          <TaskHeatmapPage
            analyserResult={analyserResultFixture}
            classFull={nextClassFull}
            assignmentId={SELECTED_ASSIGNMENT_ID}
            assignmentDefinitionPartials={options.partials ?? [CANONICAL_PARTIAL]}
            onBack={vi.fn()}
            refetch={vi.fn()}
            onReRunAssessment={onReRunAssessment}
          />
        </App>
      </QueryClientProvider>
    );
  };
  const view = render(buildTree(classFull));
  return {
    queryClient,
    ...view,
    rerenderWithClass: (nextClassFull: ClassFull) => view.rerender(buildTree(nextClassFull)),
  };
}

/**
 * Resolve the navigation card that owns the Back action.
 * @returns {HTMLElement} The navigation card element.
 */
function navigationCard(): HTMLElement {
  const back = screen.getByRole('button', { name: 'Back to Class overview' });
  const card = back.closest('.ant-card');
  if (!(card instanceof HTMLElement)) throw new TypeError('Navigation card is missing');
  return card;
}

/**
 * Assert the status tag renders between the Back action and the following
 * action button in document order. Pinned with DOM positions instead of Ant
 * Design class names, so the ordering survives an Ant Design upgrade.
 * @param {HTMLElement} card - The navigation card.
 * @param {string} followingAction - The action button name that follows the tag.
 */
function expectTagBetweenBackAndAction(card: HTMLElement, followingAction: string): void {
  const back = within(card).getByRole('button', { name: 'Back to Class overview' });
  const tag = within(card).getByText(LEGACY_TAG_TEXT);
  const following = within(card).getByRole('button', { name: followingAction });
  expect(back.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(tag.compareDocumentPosition(following) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
}

/**
 * Assert the page is in its normal state: table rendered and Back, Re-run and Refresh present.
 * @returns {Promise<void>} Resolves once the rendered table is found.
 */
async function expectNormalNavigation(): Promise<void> {
  await screen.findByTestId('task-heatmap-table');
  const card = navigationCard();
  expect(within(card).getByRole('button', { name: 'Re-run Assessment' })).toBeInTheDocument();
  expect(within(card).getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
}

beforeEach(() => {
  mockGetAssignment.mockImplementation(() => Promise.resolve(buildCanonicalAssignmentFixture()));
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('TaskHeatmapPage — legacy reassessment tag', () => {
  it('shows the non-dismissible warning tag in the navigation card for a legacy selection', async () => {
    renderPage(buildClassWithMarker('legacy'));
    await expectNormalNavigation();

    const card = navigationCard();
    const tag = within(card).getByText(LEGACY_TAG_TEXT);
    // The tag carries the production zero margin as an inline style.
    expect(tag).toHaveStyle({ margin: '0px' });
    // Non-dismissible: the tag renders exactly the warning text with no close
    // control or icon inside.
    expect(tag.textContent).toBe(LEGACY_TAG_TEXT);
    expect(within(tag).queryByRole('button')).toBeNull();
    expect(within(tag).queryByRole('img')).toBeNull();
    // The card renders exactly Back, the tag, and the two actions, with the
    // tag between Back and Re-run Assessment.
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Back to Class overview', 'Re-run Assessment', 'Refresh']);
    expectTagBetweenBackAndAction(card, 'Re-run Assessment');
  });

  it('omits the tag for a current selection', async () => {
    renderPage(buildClassWithMarker(1));
    await expectNormalNavigation();

    expect(mockTaskHeatmapTable).toHaveBeenCalled();
    // Whole-screen absence is safe here: the canonical corpus carries no
    // reassessment reasoning, so no preview or stored error shares the tag text.
    expect(screen.queryByText(LEGACY_TAG_TEXT)).toBeNull();
  });

  it('keeps the title-error navigation Back-only with no tag', async () => {
    renderPage(buildClassWithMarker('legacy'), { partials: [] });

    await screen.findByRole('alert');
    const card = navigationCard();
    expect(within(card).queryByText(LEGACY_TAG_TEXT)).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Re-run Assessment' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Refresh' })).toBeNull();
    expect(within(card).getAllByRole('button')).toHaveLength(1);
  });

  it('renders the tag as static text with no button or interactive role', async () => {
    renderPage(buildClassWithMarker('legacy'));
    await expectNormalNavigation();

    const tag = within(navigationCard()).getByText(LEGACY_TAG_TEXT);
    expect(tag.closest('button')).toBeNull();
    expect(tag.closest('a')).toBeNull();
    expect(tag).not.toHaveAttribute('role');
    expect(tag).not.toHaveAttribute('tabindex');
    expect(within(navigationCard()).queryByRole('button', { name: LEGACY_TAG_TEXT })).toBeNull();
  });

  it('keeps the tag while the full preview is loading', async () => {
    mockGetAssignment.mockImplementation(() => new Promise(() => {}));
    renderPage(buildClassWithMarker('legacy'));
    await expectNormalNavigation();

    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();
    expect(mockGetAssignment).toHaveBeenCalled();
  });

  it('keeps the tag when the full preview fails', async () => {
    mockGetAssignment.mockImplementation(() =>
      Promise.reject(new Error('Preview transport failure'))
    );
    const { queryClient } = renderPage(buildClassWithMarker('legacy'));
    await expectNormalNavigation();

    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();
    await waitFor(() => {
      const state = queryClient.getQueryState(
        queryKeys.assignment(CANONICAL_CLASS_ID, SELECTED_ASSIGNMENT_ID)
      );
      expect(state).toMatchObject({ status: 'error' });
    });
    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();
  });

  it('keeps the tag before Refresh when no rerun callback is supplied', async () => {
    renderPage(buildClassWithMarker('legacy'), { withReRunCallback: false });
    await screen.findByTestId('task-heatmap-table');

    const card = navigationCard();
    expect(within(card).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Back to Class overview', 'Refresh']);
    expectTagBetweenBackAndAction(card, 'Refresh');
  });

  it('keeps the tag while a rerun is in flight and after a failed rerun', async () => {
    const user = userEvent.setup();
    const rerunGate = Promise.withResolvers<void>();
    const onReRunAssessment = vi.fn(() => rerunGate.promise);
    renderPage(buildClassWithMarker('legacy'), { onReRunAssessment });
    await expectNormalNavigation();

    await user.click(within(navigationCard()).getByRole('button', { name: 'Re-run Assessment' }));
    expect(onReRunAssessment).toHaveBeenCalledTimes(1);
    // In flight: the loaded class response is unchanged, so there is no optimistic removal.
    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();

    // The held rerun fails: the tag and the loaded class response are left intact.
    await act(async () => {
      rerunGate.reject(new Error('Assessment run rejected'));
      await expect(rerunGate.promise).rejects.toThrow('Assessment run rejected');
    });
    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();
  });

  it('keeps the tag after a successful rerun and removes it only when the refreshed class response clears the marker', async () => {
    const user = userEvent.setup();
    const rerunGate = Promise.withResolvers<void>();
    const onReRunAssessment = vi.fn(() => rerunGate.promise);
    const options: RenderOptions = { onReRunAssessment };
    const { rerenderWithClass } = renderPage(buildClassWithMarker('legacy'), options);
    await expectNormalNavigation();

    await user.click(within(navigationCard()).getByRole('button', { name: 'Re-run Assessment' }));
    // A successful rerun start does not by itself clear the tag: the loaded
    // class response still carries the legacy marker.
    await act(async () => {
      rerunGate.resolve();
      await rerunGate.promise;
    });
    expect(within(navigationCard()).getByText(LEGACY_TAG_TEXT)).toBeInTheDocument();

    // Only the refreshed class response, with the marker cleared, removes the tag.
    await act(async () => {
      rerenderWithClass(buildClassWithMarker(1));
    });
    expect(screen.queryByText(LEGACY_TAG_TEXT)).toBeNull();
  });
});

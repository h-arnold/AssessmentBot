/**
 * Selection bar for the standalone Heatmaps builder surface.
 *
 * @remarks
 * Renders the three labelled, controlled selector controls (classes → topics →
 * assignments, fixed order), all rendered by the feature-local
 * `SelectAllDropdownHeader` (checkbox options, search, select-all / select-none
 * header, #342):
 *
 * - **Classes** — multi-select whose options are derived from the warm-up
 *   class-partials dataset by the selection model (sorted by display label,
 *   `(unnamed class)` for null names) and passed in as props. Selecting or
 *   clearing classes is the only control that drives the dependent selectors'
 *   enabled/disabled state.
 * - **Topics / Assignments** — multi-selects that stay disabled until a class
 *   document has loaded and expose their disabled reason via a DOM-present
 *   `aria-describedby` node, so the reason is discoverable by assistive tech
 *   and never tooltip-only.
 *
 * **Dependent reason nodes (two-node structure).** `DISABLED_REASON_ID` carries
 * the no-class copy (`Select at least one class first`) and is referenced while
 * no class is selected. `DEPENDENTS_REASON_ID` renders unconditionally: empty
 * and unreferenced while no class is selected, carrying the loading copy
 * (`Loading class data`) once a class is selected but no document has loaded,
 * or the unavailable copy (`No class data available`) once every selected class
 * has settled as failed with no cached document (via `allSelectedClassesFailed`,
 * derived by the owning surface). An enabled control references neither node.
 *
 * **Assignments select definitions.** One option is shown per resolvable
 * assignment definition (labelled `primaryTitle`); the control binds
 * `definitionKeys`, so a definition with several instances in the loaded class
 * appears once. Topic labels use `primaryTopic`. Definitions whose
 * `definitionKey` has no resolvable partial are omitted from the option lists
 * by the selection model, and this bar warns via `logFrontendEvent` per
 * affected assignment, scanning every loaded selected class.
 *
 * The component is declarative and fully controlled by the owning hook
 * (`useHeatmapsPageData` via `useHeatmapsSelectionModel`); it holds no
 * selection state of its own.
 *
 * @see docs/developer/frontend/frontend-shared-helpers-and-abstraction-standards.md §3.3/§3.5
 */

import type { JSX } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { Flex, Tooltip, Typography } from 'antd';
import type { ClassFull } from '@/services/googleClassrooms/classDetail/classDetailService.zod';
import type { AssignmentDefinitionPartialsResponse } from '@/services/assignmentDefinition/assignmentDefinitionPartials.zod';
import { getAssignmentDefinitionPartial } from '@/services/assignmentDefinition/assignmentDefinitionUtilities';
import { pageContent } from '@/pages/pageContent';
import { logFrontendEvent } from '@/logging/frontendLogger';
import type { SelectionState } from './selectionCascade';
import type { HeatmapsSelectionOption } from './useHeatmapsSelectionModel';
import { SelectAllDropdownHeader } from './SelectAllDropdownHeader';
import { APP_GAP_MD, APP_GAP_SM } from '@/theme/spacing';

/** Stable DOM id for the no-class disabled-reason description node. */
const DISABLED_REASON_ID = 'heatmap-selection-disabled-reason';

/**
 * Stable DOM id for the dependents' reason node, rendered unconditionally so
 * the `aria-describedby` target is always present and cannot dangle on the
 * settle → enable transition.
 */
const DEPENDENTS_REASON_ID = 'heatmap-selection-dependents-reason';

/** Placeholders — action-describing, never auto-selected. */
const CLASS_PLACEHOLDER = 'Select classes';
const TOPICS_PLACEHOLDER = 'Select topics';
const ASSIGNMENTS_PLACEHOLDER = 'Select assignments';

/** Properties for {@link HeatmapSelectionBar}. */
export type HeatmapSelectionBarProperties = Readonly<{
  /** Current selection state (classIds / topicKeys / definitionKeys). */
  selection: SelectionState;
  /** Class options derived by the selection model from the warm-up class partials. */
  classOptions: readonly HeatmapsSelectionOption[];
  /** Topic options derived by the selection model, deduplicated by topic key. */
  topicOptions: readonly HeatmapsSelectionOption[];
  /** Definition options, one per resolvable definition, narrowed by the active topic set. */
  definitionOptions: readonly HeatmapsSelectionOption[];
  /** Warm-up assignment-definition partials (omitted-definition warning); null until ready. */
  assignmentDefinitionPartials: AssignmentDefinitionPartialsResponse | null;
  /** Loaded documents per selected class, in selected-class order (the facade's array). */
  classDocuments: ReadonlyArray<{ classId: string; classFull: ClassFull }>;
  /**
   * Whether the warm-up class-partials dataset is still loading; disables the
   * Classes control.
   */
  isClassPartialsLoading: boolean;
  /**
   * Whether any selected class's document query is still pending; shows the
   * Classes control's loading indicator.
   */
  isAnySelectedClassPending: boolean;
  /**
   * Whether every selected class has settled as failed with no cached document;
   * switches the dependents' reason from the loading copy to the unavailable copy.
   */
  allSelectedClassesFailed: boolean;
  /** Select (or clear) the classes; cascades topics + definitions via the selection model. */
  selectClasses: (classIds: readonly string[]) => void;
  /** Change the active topic set (narrows the definitions via the selection model). */
  changeTopics: (topicKeys: readonly string[]) => void;
  /** Change the definition selection. */
  changeDefinitions: (definitionKeys: readonly string[]) => void;
}>;

/**
 * Resolve the dependents' disabled reason and its `aria-describedby` node id.
 *
 * @remarks
 * The dependents' reason lives in exactly one node: while no class is selected
 * the existing no-class node carries it; once a class is selected but no
 * document has loaded, the dependents node carries the loading copy — or the
 * unavailable copy once every selected class has settled as failed with no
 * cached document. An enabled control references neither node.
 *
 * @param {ClassFull | null} classFull - The loaded class document, null until loaded.
 * @param {boolean} hasSelectedClass - Whether at least one class is selected.
 * @param {boolean} areAllSelectedClassesFailed - Whether every selected class has
 *   settled as failed with no cached document.
 * @returns {Readonly<{reason: string | undefined, describedBy: string | undefined}>} The
 *   reason copy and node id, both undefined when the controls are enabled.
 */
function deriveDependentsReasonState(
  classFull: ClassFull | null,
  hasSelectedClass: boolean,
  areAllSelectedClassesFailed: boolean
): Readonly<{ reason: string | undefined; describedBy: string | undefined }> {
  if (classFull !== null) {
    return { reason: undefined, describedBy: undefined };
  }
  if (hasSelectedClass) {
    return {
      reason: areAllSelectedClassesFailed
        ? pageContent.heatmaps.selectionUnavailableReason
        : pageContent.heatmaps.selectionLoadingReason,
      describedBy: DEPENDENTS_REASON_ID,
    };
  }
  return {
    reason: pageContent.heatmaps.selectionDisabledReason,
    describedBy: DISABLED_REASON_ID,
  };
}

/**
 * Render the three labelled selector controls for the Heatmaps builder surface.
 *
 * @param {HeatmapSelectionBarProperties} properties - Component properties.
 * @returns {JSX.Element} The rendered selection bar.
 */
export function HeatmapSelectionBar({
  selection,
  classOptions,
  topicOptions,
  definitionOptions,
  assignmentDefinitionPartials,
  classDocuments,
  isClassPartialsLoading,
  isAnySelectedClassPending,
  allSelectedClassesFailed: areAllSelectedClassesFailed,
  selectClasses,
  changeTopics,
  changeDefinitions,
}: HeatmapSelectionBarProperties): JSX.Element {
  // The first loaded document serves the dependents' reason derivation; the
  // omission warning below scans every loaded selected class.
  const classFull = classDocuments.at(0)?.classFull ?? null;

  // One pass over every loaded class's assignments, resolving each definition
  // partial exactly once to collect the omissions the warning below reports;
  // the option lists themselves arrive as derived props. Guarded on
  // `assignmentDefinitionPartials` being present so resolution happens only once
  // the warm-up data has resolved (not during the still-loading phase).
  // Assignments whose `definitionKey` has no resolvable partial are omitted from
  // the topic/assignment selectors; SPEC requires these omissions to be logged
  // as warnings.
  const omittedAssignmentIds = useMemo(() => {
    if (assignmentDefinitionPartials === null) {
      return [];
    }
    return classDocuments.flatMap((document) => {
      return document.classFull.assignments
        .filter((assignment) => {
          const partial = getAssignmentDefinitionPartial(
            assignmentDefinitionPartials,
            assignment.assignmentDefinitionKey
          );
          return partial === null;
        })
        .map((assignment) => assignment.assignmentId);
    });
  }, [classDocuments, assignmentDefinitionPartials]);

  // Idempotency guard: warn for each omitted id only once, even if the memo above
  // recomputes (e.g. on unrelated re-renders), per logging policy §3 (no double-logging).
  const warnedOmittedAssignmentIds = useRef<Set<string>>(new Set<string>());

  useEffect(() => {
    for (const assignmentId of omittedAssignmentIds) {
      if (warnedOmittedAssignmentIds.current.has(assignmentId)) {
        continue;
      }
      warnedOmittedAssignmentIds.current.add(assignmentId);
      logFrontendEvent('warn', {
        context: 'HeatmapSelectionBar',
        errorMessage: `Assignment "${assignmentId}" omitted from Heatmaps selectors: no resolvable assignment-definition partial`,
        metadata: { assignmentId },
      });
    }
  }, [omittedAssignmentIds]);

  const hasSelectedClass = selection.classIds.length > 0;
  const areDependentsDisabled = classFull === null;
  const { reason: dependentsReason, describedBy: dependentsDescribedBy } =
    deriveDependentsReasonState(classFull, hasSelectedClass, areAllSelectedClassesFailed);

  return (
    <Flex vertical gap={APP_GAP_MD}>
      {/* Always present in the DOM so the `aria-describedby` targets are
          reachable when the dependent controls are disabled. The
          dependents' reason text lives in exactly one of the two nodes; only
          that node is referenced while the controls are disabled. */}
      <span id={DISABLED_REASON_ID} className="sr-only">
        {pageContent.heatmaps.selectionDisabledReason}
      </span>
      <span id={DEPENDENTS_REASON_ID} className="sr-only">
        {areDependentsDisabled && hasSelectedClass ? dependentsReason : ''}
      </span>
      <Flex wrap gap={APP_GAP_MD} align="end">
        <Flex vertical gap={APP_GAP_SM} style={{ flex: 1, minWidth: 0 }}>
          <Typography.Text id="heatmap-class-label">Classes</Typography.Text>
          <SelectAllDropdownHeader
            labelledBy="heatmap-class-label"
            disabled={isClassPartialsLoading}
            loading={isClassPartialsLoading || isAnySelectedClassPending}
            placeholder={CLASS_PLACEHOLDER}
            notFoundContent="No classes available"
            controlName="classes"
            options={classOptions}
            selectedValues={selection.classIds}
            onSelectionChange={selectClasses}
          />
        </Flex>

        <Flex vertical gap={APP_GAP_SM} style={{ flex: 1, minWidth: 0 }}>
          <Typography.Text id="heatmap-topics-label">Topics</Typography.Text>
          <Tooltip title={dependentsReason}>
            <span style={{ width: '100%' }}>
              <SelectAllDropdownHeader
                labelledBy="heatmap-topics-label"
                describedBy={dependentsDescribedBy}
                disabled={areDependentsDisabled}
                placeholder={TOPICS_PLACEHOLDER}
                notFoundContent="No topics available"
                controlName="topics"
                options={topicOptions}
                selectedValues={selection.topicKeys}
                onSelectionChange={changeTopics}
              />
            </span>
          </Tooltip>
        </Flex>

        <Flex vertical gap={APP_GAP_SM} style={{ flex: 1, minWidth: 0 }}>
          <Typography.Text id="heatmap-assignments-label">Assignments</Typography.Text>
          <Tooltip title={dependentsReason}>
            <span style={{ width: '100%' }}>
              <SelectAllDropdownHeader
                labelledBy="heatmap-assignments-label"
                describedBy={dependentsDescribedBy}
                disabled={areDependentsDisabled}
                placeholder={ASSIGNMENTS_PLACEHOLDER}
                notFoundContent="No assignments available"
                controlName="assignments"
                options={definitionOptions}
                selectedValues={selection.definitionKeys}
                onSelectionChange={changeDefinitions}
              />
            </span>
          </Tooltip>
        </Flex>
      </Flex>
    </Flex>
  );
}

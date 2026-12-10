/**
 * Test support for the merged class-aware `TaskHeatmapTable` specs.
 *
 * @remarks
 * Holds what `TaskHeatmapTable.merged.multiClass.spec.tsx` and
 * `TaskHeatmapTable.merged.multiClassControls.spec.tsx` share: the canonical
 * medium-backed merged-result fixtures and the render session that captures
 * the last rendered properties so popover helpers can re-bind Ant Design's
 * reused popup node. The user-event and cleanup lifecycle stays in each spec
 * file. Rendering uses `createElement` rather than JSX so this support module
 * stays a plain `.ts` module.
 */

import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import type { ComponentProps } from 'react';
import { TaskHeatmapTable } from '@/features/taskHeatmap/TaskHeatmapTable';
import { runHeatmapsClassPipeline } from '@/features/taskHeatmap/heatmapsPipeline';
import type {
  ClassHeatmapProjection,
  MergedHeatmapResult,
} from '@/services/dataAnalysis/heatmapAdapter.merged';
import { mergeClassHeatmaps } from '@/services/dataAnalysis/heatmapAdapter.merged.multiClass';
import {
  MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
  MEDIUM_FIRST_CLASS,
  MEDIUM_SECOND_CLASS,
  mediumSelectedInstanceIds,
} from './heatmapsPipelineFixtures';

// ---------------------------------------------------------------------------
// Shared render session
//
// `renderTable` captures the last rendered properties so popover helpers can
// re-mount the table and re-bind Ant Design's reused popup node to a fresh
// trigger; the specs keep their own user-event and cleanup lifecycle.
// ---------------------------------------------------------------------------

let lastRenderProperties: ComponentProps<typeof TaskHeatmapTable> | null = null;

/**
 * Render `TaskHeatmapTable` with its narrowed structural props.
 *
 * @remarks
 * `TaskHeatmapTable.merged.spec.tsx` keeps its own private copy of this
 * helper; the two multi-class specs share this one. Built with
 * `createElement` rather than JSX so this support module stays a plain `.ts`
 * module.
 *
 * @param {ComponentProps<typeof TaskHeatmapTable>} properties - Component props.
 * @returns {ReturnType<typeof render>} The Testing Library render result.
 */
export function renderTable(
  properties: ComponentProps<typeof TaskHeatmapTable>
): ReturnType<typeof render> {
  lastRenderProperties = properties;
  return render(createElement(TaskHeatmapTable, properties));
}

/**
 * Re-mount the table from the properties captured by the most recent
 * `renderTable` call; a no-op before the first render.
 *
 * @remarks
 * antd v6 reuses a single popup node across triggers and under happy-dom
 * never rebinds it to a second trigger once it has opened, so popover helpers
 * re-mount the table before opening a second cell's popover.
 *
 * @returns {void}
 */
export function remountLastRenderedTable(): void {
  if (lastRenderProperties === null) {
    return;
  }
  cleanup();
  renderTable(lastRenderProperties);
}

// ---------------------------------------------------------------------------
// Canonical medium-backed merged fixtures
//
// Built through the real per-class pipeline (`runHeatmapsClassPipeline`) and
// the real multi-class merge (`mergeClassHeatmaps`) over the canonical
// synthetic `medium` profile, so the table renders corpus-derived rows with
// class-0's null name (the `(unnamed class)` group) and per-class cells.
// ---------------------------------------------------------------------------

/** Selected-class count for the two-class medium-backed fixtures. */
export const MEDIUM_TWO_CLASS_COUNT = 2;

/** Selected-class count for the single-class medium-backed fixtures. */
export const MEDIUM_ONE_CLASS_COUNT = 1;

/** Memoised per-class projections for the two medium fixture classes. */
let mediumProjections: ClassHeatmapProjection[] | null = null;

/**
 * Build (once) the per-class projections for the canonical medium classes.
 *
 * @returns {ClassHeatmapProjection[]} The class-0 and class-1 projections in
 *   selection order.
 */
function getMediumProjections(): ClassHeatmapProjection[] {
  if (mediumProjections === null) {
    const projections: ClassHeatmapProjection[] = [];
    for (const classFull of [MEDIUM_FIRST_CLASS, MEDIUM_SECOND_CLASS]) {
      const outcome = runHeatmapsClassPipeline(
        classFull,
        MEDIUM_ASSIGNMENT_DEFINITION_PARTIALS,
        mediumSelectedInstanceIds(classFull)
      );
      if (outcome.status !== 'analysed' || outcome.classProjection === null) {
        throw new Error(
          `Medium-backed table fixture: ${classFull.classId} did not project (status "${outcome.status}").`
        );
      }
      projections.push(outcome.classProjection);
    }
    mediumProjections = projections;
  }
  return mediumProjections;
}

/**
 * Build a medium-backed merged result with an explicit selected-class count.
 *
 * @param {number} selectedClassCount - The selected-class count the table must read.
 * @param {number} contributingClassCount - How many medium classes contribute projections.
 * @returns {MergedHeatmapResult} The merged result the table renders.
 */
export function buildMediumMergedResult(
  selectedClassCount: number,
  contributingClassCount: number
): MergedHeatmapResult {
  const projections = getMediumProjections().slice(0, contributingClassCount);
  if (projections.length !== contributingClassCount) {
    throw new Error('Medium-backed table fixture: not enough medium projections were built.');
  }
  const result = mergeClassHeatmaps(projections, selectedClassCount);
  if (result.classIds.length !== contributingClassCount) {
    throw new Error('Medium-backed table fixture: the contributing class count drifted.');
  }
  return result;
}

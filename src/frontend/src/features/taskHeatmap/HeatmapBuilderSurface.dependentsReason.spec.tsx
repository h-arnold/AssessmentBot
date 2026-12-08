/**
 * Component tests for the dependents-reason derivation on the Heatmaps builder
 * surface (`HeatmapBuilderSurface`).
 *
 * @remarks
 * Pins the reason copy the dependent Topics and Assignments controls advertise
 * across the per-class query states: the no-class copy while nothing is
 * selected, `Loading class data` while a selected class has not settled, and
 * `No class data available` once every selected class has settled as failed
 * with no cached document. Copy comes from `pageContent.heatmaps`. The
 * orchestration hook is mocked at the module seam, exactly as in
 * `HeatmapBuilderSurface.spec.tsx`; `renderSurface` seeds the mocked page data.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { CLASS_FULL, renderSurface } from '@/test/heatmapBuilderSurfaceTestHelpers';
import { pageContent } from '@/pages/pageContent';

vi.mock('./useHeatmapsPageData', () => {
  return {
    useHeatmapsPageData: vi.fn(),
  };
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('HeatmapBuilderSurface — dependents reason derivation', () => {
  it('disables the dependents with the unavailable reason once every selected class has settled as failed with no document', () => {
    renderSurface({
      selection: { classIds: ['class-1', 'class-2'], topicKeys: [], definitionKeys: [] },
      classFull: null,
      classDocuments: [],
      loadedClassIds: [],
      failedClassIds: ['class-1', 'class-2'],
      deferredClassIds: ['class-1', 'class-2'],
    });

    const dependents = screen.getAllByRole('combobox', { name: /topics|assignments/i });
    for (const control of dependents) {
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionUnavailableReason);
    }
  });

  it('keeps the dependents enabled with neither reason node while a loaded document wins over one failed class', () => {
    renderSurface({
      selection: { classIds: ['class-1', 'class-2'], topicKeys: [], definitionKeys: [] },
      classDocuments: [{ classId: 'class-1', classFull: CLASS_FULL }],
      failedClassIds: ['class-2'],
    });

    const dependents = screen.getAllByRole('combobox', { name: /topics|assignments/i });
    for (const control of dependents) {
      expect(control).toBeEnabled();
      expect(control).not.toHaveAttribute('aria-describedby');
    }
  });

  it('keeps the loading reason while a selected class is still unsettled with no document', () => {
    renderSurface({
      selection: { classIds: ['class-1'], topicKeys: [], definitionKeys: [] },
      classDocuments: [],
    });

    const dependents = screen.getAllByRole('combobox', { name: /topics|assignments/i });
    for (const control of dependents) {
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleDescription(pageContent.heatmaps.selectionLoadingReason);
    }
  });
});

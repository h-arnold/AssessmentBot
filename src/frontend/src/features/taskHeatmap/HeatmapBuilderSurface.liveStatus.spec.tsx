/**
 * Component tests for the live status region on the Heatmaps builder surface
 * (`HeatmapBuilderSurface`).
 *
 * @remarks
 * Pins the content region's accessibility semantics: the visually-hidden live
 * status sits beside (not inside) the busy content region, announces the
 * background refresh and the initial load, and the defensive skeleton renders
 * unwrapped inside the busy region. `useHeatmapsPageData` is mocked at the
 * module seam, exactly as in `HeatmapBuilderSurface.spec.tsx`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { HeatmapsSurfaceState } from './heatmapsSurfaceState';
import { CLASS_FULL, renderSurface } from '@/test/heatmapBuilderSurfaceTestHelpers';

vi.mock('./useHeatmapsPageData', () => {
  return {
    useHeatmapsPageData: vi.fn(),
  };
});

/** One class and one selected definition. */
const SINGLE_CLASS_ONE_DEFINITION = { classIds: ['class-1'], topicKeys: [], definitionKeys: ['def1'] } as const;

afterEach(() => {
  vi.resetAllMocks();
});

describe('HeatmapBuilderSurface — content-region accessibility semantics', () => {
  it('places the live status beside the busy content region rather than inside it', () => {
    renderSurface({ isRefreshing: true });

    const status = screen.getByRole('status');
    const busy = status.nextElementSibling;
    if (!(busy instanceof HTMLElement)) throw new TypeError('Expected the busy content region');
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(status.nextElementSibling).toBe(busy);
    expect(status.parentElement).toBe(busy.parentElement);
    expect(busy).not.toContainElement(status);
    expect(busy.querySelector('span.sr-only[role="status"]')).toBeNull();
  });

  it.each([
    {
      state: 'a background refresh',
      overrides: { isRefreshing: true },
      text: 'Refreshing heatmap…',
    },
    {
      state: 'the initial load',
      overrides: { surfaceState: { status: 'loading' } as HeatmapsSurfaceState },
      text: 'Loading heatmap content',
    },
    { state: 'a ready, idle surface', overrides: {}, text: '' },
  ])('announces $state in the live status', ({ overrides, text }) => {
    renderSurface(overrides);

    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it.each([
    {
      state: 'the initial load',
      overrides: { surfaceState: { status: 'loading' } as HeatmapsSurfaceState },
    },
    {
      state: 'the defensive fallback with selections but no merged result',
      overrides: {
        selection: SINGLE_CLASS_ONE_DEFINITION,
        classFull: CLASS_FULL,
        mergedResult: null,
        surfaceState: { status: 'ready' } as HeatmapsSurfaceState,
      },
    },
  ])('renders an unwrapped skeleton during $state', ({ overrides }) => {
    renderSurface(overrides);

    const busy = screen.getByRole('status').nextElementSibling;
    // The bare skeleton must carry no live wrapper inside the busy region.
    expect(busy?.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(busy?.querySelector('[aria-live], [role="status"]')).toBeNull();
  });
});

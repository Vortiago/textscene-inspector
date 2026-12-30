import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { TRANSFORM2D_IDENTITY } from '../../godot/math/transform2d';
import {
  PixelSnapProvider,
  useSnappedCanvasTransform,
  useSnaps2DTransformsToPixel,
  useSnaps2DVerticesToPixel,
} from './PixelSnapContext';

const project = vi.hoisted(() => ({
  settings: null as Record<string, string> | null,
  viewportSize: { width: 1152, height: 648 },
}));
vi.mock('./ProjectSettingsContext', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ProjectSettingsContext')>();
  return { ...original, useProjectSettings: () => ({ ...original.useProjectSettings(), ...project }) };
});
afterEach(() => {
  project.settings = null;
  project.viewportSize = { width: 1152, height: 648 };
});

const inSubViewport =
  (snaps: { transforms: boolean; vertices: boolean }, viewportSize = { x: 1152, y: 648 }) =>
  ({ children }: { children: ReactNode }) => (
    <PixelSnapProvider {...snaps} viewportSize={viewportSize}>
      {children}
    </PixelSnapProvider>
  );

describe.each([
  [
    'useSnaps2DTransformsToPixel',
    useSnaps2DTransformsToPixel,
    'snap_2d_transforms_to_pixel',
    { transforms: true, vertices: false },
  ],
  [
    'useSnaps2DVerticesToPixel',
    useSnaps2DVerticesToPixel,
    'snap_2d_vertices_to_pixel',
    { transforms: false, vertices: true },
  ],
] as const)('%s', (_name, useSnaps, setting, own) => {
  const other = { transforms: own.vertices, vertices: own.transforms };

  it('is off in the root viewport of no project', () => {
    expect(renderHook(useSnaps).result.current).toBe(false);
  });

  it('follows the project in its root viewport, and not in a SubViewport (scene_tree.cpp:2106-2110)', () => {
    project.settings = { [`rendering/2d/snap/${setting}`]: 'true' };
    expect(renderHook(useSnaps).result.current).toBe(true);
    expect(renderHook(useSnaps, { wrapper: inSubViewport(other) }).result.current).toBe(false);
  });

  it('takes a SubViewport’s own property, and not the other one', () => {
    expect(renderHook(useSnaps, { wrapper: inSubViewport(own) }).result.current).toBe(true);
    expect(renderHook(useSnaps, { wrapper: inSubViewport(other) }).result.current).toBe(false);
  });
});

describe('useSnappedCanvasTransform', () => {
  const layer = { ...TRANSFORM2D_IDENTITY, tx: 10.3, ty: 300.3 };
  const snapped = (transforms: boolean, viewportSize?: { x: number; y: number }) =>
    renderHook(() => useSnappedCanvasTransform(layer), {
      wrapper: inSubViewport({ transforms, vertices: false }, viewportSize),
    }).result.current;

  it('rounds each axis by the parity of the viewport', () => {
    expect(snapped(true)).toMatchObject({ tx: 10, ty: 300 });
    expect(snapped(true, { x: 1151, y: 648 })).toMatchObject({ tx: 11, ty: 300 });
    expect(snapped(true, { x: 1152, y: 647 })).toMatchObject({ tx: 10, ty: 301 });
  });

  it('reads the size of the window in the root viewport', () => {
    project.settings = { 'rendering/2d/snap/snap_2d_transforms_to_pixel': 'true' };
    project.viewportSize = { width: 1151, height: 648 };
    expect(renderHook(() => useSnappedCanvasTransform(layer)).result.current).toMatchObject({
      tx: 11,
      ty: 300,
    });
  });

  it('keeps the transform where the viewport does not snap', () => {
    expect(snapped(false)).toBe(layer);
  });
});

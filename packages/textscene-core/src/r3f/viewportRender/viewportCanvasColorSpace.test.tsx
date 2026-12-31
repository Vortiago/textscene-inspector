import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  useRootCanvasColorSpace,
  useSubViewportCanvasColorSpace,
  viewportCanvasColorSpace,
} from './viewportCanvasColorSpace';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS } from '../canvasColorSpace';
import { withProject } from '../testing/ProjectFixture';

const LINEAR_CANVAS = canvasColorSpaceOf(true);
const SRGB_CANVAS = canvasColorSpaceOf(false);

const project = (method: string, usesHdr2D: boolean) =>
  withProject(`[rendering]\n\nrenderer/rendering_method="${method}"\nviewport/hdr_2d=${usesHdr2D}\n`);

describe('viewportCanvasColorSpace', () => {
  it.each([
    ['forward_plus', true, LINEAR_CANVAS],
    ['mobile', true, LINEAR_CANVAS],
    ['gl_compatibility', true, SRGB_HALF_FLOAT_CANVAS],
    ['forward_plus', false, SRGB_CANVAS],
    ['gl_compatibility', false, SRGB_CANVAS],
  ])('under %s with use_hdr_2d %s', (method, usesHdr2D, space) => {
    expect(viewportCanvasColorSpace(usesHdr2D, { 'rendering/renderer/rendering_method': method })).toBe(
      space
    );
  });

  it('is linear for an HDR viewport of a scene with no project, which Forward+ draws', () => {
    expect(viewportCanvasColorSpace(true, null)).toBe(LINEAR_CANVAS);
  });
});

describe('useRootCanvasColorSpace', () => {
  it('is linear when a forward_plus project sets hdr_2d', async () => {
    const { result } = renderHook(() => useRootCanvasColorSpace(), {
      wrapper: project('forward_plus', true),
    });
    await waitFor(() => expect(result.current).toBe(LINEAR_CANVAS));
  });

  it('keeps sRGB numbers in half floats when a gl_compatibility project sets hdr_2d', async () => {
    const { result } = renderHook(() => useRootCanvasColorSpace(), {
      wrapper: project('gl_compatibility', true),
    });
    await waitFor(() => expect(result.current).toBe(SRGB_HALF_FLOAT_CANVAS));
  });

  it('is sRGB with no project (edge case)', () => {
    const { result } = renderHook(() => useRootCanvasColorSpace(), { wrapper: withProject(null) });
    expect(result.current).toBe(SRGB_CANVAS);
  });
});

describe('useSubViewportCanvasColorSpace', () => {
  const HDR = { use_hdr_2d: true };

  it('is linear for use_hdr_2d with no project, which Forward+ draws', () => {
    const { result } = renderHook(() => useSubViewportCanvasColorSpace(HDR), { wrapper: withProject(null) });
    expect(result.current).toBe(LINEAR_CANVAS);
  });

  it('keeps sRGB numbers in half floats for use_hdr_2d in a gl_compatibility project', async () => {
    const { result } = renderHook(() => useSubViewportCanvasColorSpace(HDR), {
      wrapper: project('gl_compatibility', false),
    });
    await waitFor(() => expect(result.current).toBe(SRGB_HALF_FLOAT_CANVAS));
  });

  it("ignores the root's hdr_2d (edge case)", async () => {
    const { result } = renderHook(
      () => ({
        root: useRootCanvasColorSpace(),
        subViewport: useSubViewportCanvasColorSpace({ use_hdr_2d: false }),
      }),
      { wrapper: project('forward_plus', true) }
    );
    await waitFor(() => expect(result.current.root).toBe(LINEAR_CANVAS));
    expect(result.current.subViewport).toBe(SRGB_CANVAS);
  });
});

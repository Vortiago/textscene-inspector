import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { act, renderHook } from '@testing-library/react';
import { canvasColorSpaceOf } from '../canvasColorSpace';
import { useGroupBuffer } from './compositeBuffer';

const SRGB_CANVAS = canvasColorSpaceOf(false);

/** Lets the holds that a release queued dispose what nothing holds. */
const flushReleases = () => act(async () => await Promise.resolve());

describe('the group buffer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps its buffer while mounted under StrictMode, and frees it once on unmount', async () => {
    const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
    const group = renderHook(() => useGroupBuffer(SRGB_CANVAS), { wrapper: StrictMode });
    await flushReleases();
    expect(dispose).not.toHaveBeenCalled();

    group.unmount();
    await flushReleases();

    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

/**
 * The two views of a sub-viewport target, as Godot's `R8G8B8A8_UNORM` storage with an `R8G8B8A8_SRGB`
 * view (`texture_storage.cpp:3593-3594`, `:3644-3647`): the plain view a canvas item samples
 * (`texture_storage.cpp:754`) and the decoding view a `source_color` sampler reads.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';

import { createCanvasTarget, createSceneTarget } from '../offscreen/targets';
import { useTargetViews } from './targetViews';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS } from '../canvasColorSpace';
import { holdsSrgbBytes } from '../srgbByteTextures';
import { ownedTextureView } from '../../resources/textures/textureView';
import { CaptureRenderer } from '../testing/CaptureRenderer';
import { withStubbedGl } from '../testing/stubbedGl';
import { holdUntilReleased } from '../useDisposeOnRelease';

const LINEAR_CANVAS = canvasColorSpaceOf(true);

type TargetViews = ReturnType<typeof useTargetViews>;

function Probe({
  target,
  views,
}: {
  target: THREE.WebGLRenderTarget;
  views: { current: TargetViews | null };
}) {
  views.current = useTargetViews(target, false);
  return null;
}

/** The views of `target`, and a fill that reports the targets it rendered into. */
async function mount(target: THREE.WebGLRenderTarget) {
  const views: { current: TargetViews | null } = { current: null };
  const captured: { current: THREE.WebGLRenderer | null } = { current: null };
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <Probe target={target} views={views} />
      <CaptureRenderer captured={captured} />
    </>
  );
  const gl = captured.current!;
  const fill = async (): Promise<(THREE.WebGLRenderTarget | null)[]> => {
    const drawnInto: (THREE.WebGLRenderTarget | null)[] = [];
    await withStubbedGl(gl, { onRender: (bound) => drawnInto.push(bound) }, () => views.current!.fill());
    return drawnInto;
  };
  return { views: views.current!, fill, gl, unmount: () => renderer.unmount() };
}

/** A reader that samples a view through its own window, so it reads its own copy. */
const flippedReader = (view: THREE.Texture) =>
  ownedTextureView(view, {
    colorSpace: THREE.SRGBColorSpace,
    window: { repeat: { x: -1, y: 1 }, offset: { x: 1, y: 0 } },
  });

describe('useTargetViews', () => {
  it("serves a linear canvas target's own texture as both views, since its sRGB view is the same half floats", async () => {
    const target = createCanvasTarget(8, 8, 'Probe', LINEAR_CANVAS);
    const { views } = await mount(target);
    expect(views.plain.texture).toBe(target.texture);
    expect(views.decoding.texture).toBe(target.texture);
  });

  it("serves an HDR 3D target's own texture as both views, since its sRGB view is the same half floats", async () => {
    const target = createSceneTarget(8, 8, 'Probe', LINEAR_CANVAS);
    const { views } = await mount(target);
    expect(views.plain.texture).toBe(target.texture);
    expect(views.decoding.texture).toBe(target.texture);
  });

  it("serves a 3D-content target's own texture as its decoding view, which its storage decodes already", async () => {
    const target = createSceneTarget(8, 8, 'Probe', canvasColorSpaceOf(false));
    const { views } = await mount(target);
    expect(views.decoding.texture).toBe(target.texture);
  });

  it("serves a canvas target's own texture as its plain view, which holds the bytes", async () => {
    const target = createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false));
    const { views } = await mount(target);
    expect(views.plain.texture).toBe(target.texture);
  });

  it('stores the decoding copy of an 8-bit canvas in SRGB8_ALPHA8, which decodes each texel before the filter', async () => {
    const target = createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false));
    const { views } = await mount(target);
    expect(views.decoding.texture).not.toBe(target.texture);
    expect(views.decoding.texture.internalFormat).toBe('SRGB8_ALPHA8');
  });

  it('stores the decoding copy of an sRGB half-float canvas in linear half floats, which keep a value above 1', async () => {
    const target = createCanvasTarget(8, 8, 'Probe', SRGB_HALF_FLOAT_CANVAS);
    const { texture } = (await mount(target)).views.decoding;
    expect(texture).not.toBe(target.texture);
    expect([texture.internalFormat, texture.type]).toEqual(['RGBA16F', THREE.HalfFloatType]);
    expect(texture.colorSpace).toBe(THREE.LinearSRGBColorSpace);
  });

  it('stores the plain copy of a 3D target in RGBA8 and marks it as sRGB bytes, which a canvas consumer filters raw', async () => {
    const target = createSceneTarget(8, 8, 'Probe', canvasColorSpaceOf(false));
    const { views } = await mount(target);
    expect(views.plain.texture).not.toBe(target.texture);
    expect(views.plain.texture.internalFormat).toBe('RGBA8');
    expect(holdsSrgbBytes(views.plain.texture)).toBe(true);
  });

  it('fills the decoding copy from the plain view while a consumer retains it', async () => {
    const { views, fill } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    views.decoding.retain();
    expect((await fill()).map((drawn) => drawn?.texture)).toEqual([views.decoding.texture]);
  });

  it('fills the plain copy of a 3D target while a consumer retains it', async () => {
    const { views, fill } = await mount(createSceneTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    views.plain.retain();
    expect((await fill()).map((drawn) => drawn?.texture)).toEqual([views.plain.texture]);
  });

  it('fills nothing for the view that is the target itself, however many consumers retain it', async () => {
    const scene = await mount(createSceneTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    scene.views.decoding.retain();
    expect(await scene.fill()).toEqual([]);
    const canvas = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    canvas.views.plain.retain();
    expect(await canvas.fill()).toEqual([]);
  });

  it('fills nothing while no consumer retains a copy (edge case)', async () => {
    const { fill } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    expect(await fill()).toEqual([]);
  });

  describe('storage of a copy', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is freed once the last consumer releases it and the task ends', async () => {
      const { views } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
      const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
      const releaseFirst = views.decoding.retain();
      const releaseSecond = views.decoding.retain();
      releaseFirst();
      releaseSecond();
      await Promise.resolve();
      expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('stays while a consumer retakes it in the same task as the release (edge case)', async () => {
      const { views, fill } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
      const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
      views.decoding.retain()();
      views.decoding.retain();
      await Promise.resolve();
      expect(dispose).not.toHaveBeenCalled();
      expect(await fill()).toHaveLength(1);
    });
  });

  it('stops filling once the last consumer releases the copy', async () => {
    const { views, fill } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    const releaseFirst = views.decoding.retain();
    const releaseSecond = views.decoding.retain();
    releaseFirst();
    releaseFirst();
    expect(await fill()).toHaveLength(1);
    releaseSecond();
    expect(await fill()).toEqual([]);
  });

  it("fills a reader's own copy of a view after the view", async () => {
    const { views, fill } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    views.decoding.retain();
    const reader = flippedReader(views.decoding.texture);
    const release = holdUntilReleased(reader);
    expect((await fill()).map((drawn) => drawn?.texture)).toEqual([views.decoding.texture, reader]);
    release();
  });

  it('fills its views and their readers within one save and restore of the renderer', async () => {
    const { views, fill, gl } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    views.decoding.retain();
    const release = holdUntilReleased(flippedReader(views.decoding.texture));
    // `getActiveCubeFace`, not `getRenderTarget`: the stubbed renderer replaces the latter.
    const save = vi.spyOn(gl, 'getActiveCubeFace');
    await fill();
    expect(save).toHaveBeenCalledTimes(1);
    release();
  });

  it('leaves the renderer alone when no reader holds a view or a copy', async () => {
    const { fill, gl } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    // `getActiveCubeFace`, not `getRenderTarget`: the stubbed renderer replaces the latter.
    const save = vi.spyOn(gl, 'getActiveCubeFace');
    await fill();
    expect(save).not.toHaveBeenCalled();
  });

  it('gives a reader the view itself once the target is gone (edge case)', async () => {
    const { views, unmount } = await mount(createCanvasTarget(8, 8, 'Probe', canvasColorSpaceOf(false)));
    await unmount();
    expect(flippedReader(views.plain.texture)).toBe(views.plain.texture);
  });
});

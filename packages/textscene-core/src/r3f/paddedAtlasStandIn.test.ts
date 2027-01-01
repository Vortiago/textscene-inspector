import { renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasSourceModel } from '../resources/tileset/types';
import { canvasColorSpaceOf } from './canvasColorSpace';
import { publishLiveTargets } from './liveTargets';
import { createCanvasTarget } from './offscreen/targets';
import { usePaddedAtlasStandIn as useStandIn } from './paddedAtlasStandIn';
import type { AnimatedTexturePlayer } from '../resources/textures/animatedtexture/player';
import { HOLD_TEXTURE, type HoldableTexture } from '../resources/textures/textureHold';
import { topDownTexture } from '../resources/textures/topDownTexture';
import { imageSize } from '../resources/formats/image/imagePixels';

const SOURCE: AtlasSourceModel = {
  texture: null,
  margins: { x: 0, y: 0 },
  separation: { x: 0, y: 0 },
  textureRegionSize: { x: 16, y: 16 },
  usesTexturePadding: true,
  tiles: new Map([['0:0', { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map() }]]),
};

/** Written by `unrenderedTarget`, each run after its test. */
const withdrawals: (() => void)[] = [];

afterEach(() => withdrawals.splice(0).forEach((withdraw) => withdraw()));

/** A SubViewport's target that its pass publishes and has not rendered yet. */
function unrenderedTarget() {
  const target = createCanvasTarget(32, 16, 'SubViewport', canvasColorSpaceOf(false));
  withdrawals.push(publishLiveTargets([target.texture], null, false));
  return { texture: target.texture as THREE.Texture };
}

function animatedSlot() {
  const texture: THREE.Texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
  const frame = texture.clone();
  return { texture, animated: { snapshot: () => frame } as unknown as AnimatedTexturePlayer };
}

type Slot = { texture: THREE.Texture; animated?: AnimatedTexturePlayer };

const usePaddedAtlasStandIn = (slot: Slot, source: AtlasSourceModel) =>
  useStandIn(slot, source, imageSize(slot.texture.image))?.texture;

describe('usePaddedAtlasStandIn', () => {
  it('gives every run of a source over an unrendered target one stand-in', () => {
    const slot = unrenderedTarget();

    const first = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));
    const second = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));

    expect(second.result.current).toBe(first.result.current);
  });

  it.each([
    ['an unrendered target', unrenderedTarget],
    ['an AnimatedTexture', animatedSlot],
  ])('keeps a stand-in of %s alive while a draw holds it past its last run', async (_, slotOf) => {
    const slot = slotOf();
    const run = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));
    const standIn: HoldableTexture = run.result.current!;
    const disposed = vi.fn();
    standIn.addEventListener('dispose', disposed);
    const release = standIn[HOLD_TEXTURE]!();

    run.unmount();
    await Promise.resolve();
    expect(disposed).not.toHaveBeenCalled();
    release();
    await Promise.resolve();
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('pads a target resized before its first render at its new size', () => {
    const target = createCanvasTarget(32, 16, 'SubViewport', canvasColorSpaceOf(false));
    withdrawals.push(publishLiveTargets([target.texture], null, false));
    const slot = { texture: target.texture as THREE.Texture };
    const hook = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));

    target.setSize(64, 16);
    hook.rerender();

    expect(imageSize(hook.result.current!.image)).toEqual({ width: 72, height: 18 });
  });

  it('pads a target in its own unrendered colour when its transparency changes', () => {
    const target = createCanvasTarget(32, 16, 'SubViewport', canvasColorSpaceOf(false));
    const withdrawOpaque = publishLiveTargets([target.texture], null, false);
    const slot = { texture: target.texture as THREE.Texture };
    const opaque = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));
    withdrawOpaque();
    withdrawals.push(publishLiveTargets([target.texture], null, true));

    const transparent = renderHook(() => usePaddedAtlasStandIn(slot, SOURCE));

    expect(transparent.result.current).not.toBe(opaque.result.current);
  });

  it('marks the stand-in top row first, so the shader path samples it with no turned copy', () => {
    const { result } = renderHook(() => usePaddedAtlasStandIn(unrenderedTarget(), SOURCE));

    expect(topDownTexture(result.current!)).toBe(result.current);
  });
});

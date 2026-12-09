import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ParaboloidHalf, ParaboloidHalfLight } from './dualParaboloidShadow';
import { holdPositionalShadowAtlas, positionalShadowAtlas } from './shadowAtlasTarget';

// The tests read the atlas at the root viewport's size.
holdPositionalShadowAtlas({}, 4096);

const slot = { x: 2048, y: 1024, size: 512, paraboloidStep: [1, 0] as const };

/** An omni light of range 6 at (0, 3, 0), and the stand-in of its pass `pass`, placed in `slot`. */
function halfLight(pass: 0 | 1): ParaboloidHalfLight {
  const light = new THREE.PointLight(0xffffff, 1, 6);
  light.position.set(0, 3, 0);
  light.updateMatrixWorld();
  const half = new ParaboloidHalf(pass);
  half.place(slot);
  return new ParaboloidHalfLight(light, half);
}

function boxAt(x: number, y: number, z: number): THREE.Mesh {
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5));
  box.position.set(x, y, z);
  box.updateMatrixWorld();
  return box;
}

describe('ParaboloidHalf.place', () => {
  it('draws the first pass into the slot inset one texel, in texels of the atlas', () => {
    const { shadow } = halfLight(0);
    expect(shadow.map).toBe(positionalShadowAtlas());
    expect(shadow.mapSize.toArray()).toEqual([1, 1]);
    expect(shadow.getFrameExtents().toArray()).toEqual([4096, 4096]);
    expect(shadow.getViewport(0).toArray()).toEqual([2049, 1025, 510, 510]);
  });

  it('steps the second pass by the inset side', () => {
    expect(halfLight(1).shadow.getViewport(0).toArray()).toEqual([2559, 1025, 510, 510]);
  });

  it('is never drawn by three’s own pass (edge case)', () => {
    expect(halfLight(0).shadow.autoUpdate).toBe(false);
  });
});

describe('ParaboloidHalf.updateMatrices', () => {
  it('views from the light, its far plane at the light’s range', () => {
    const standIn = halfLight(0);
    standIn.shadow.updateMatrices(standIn);
    const { camera } = standIn.shadow;
    expect(camera.position.toArray()).toEqual([0, 3, 0]);
    expect(camera.far).toBe(6);
  });

  it('holds the casters of the -Z half in the first pass and of the +Z half in the second', () => {
    const [first, second] = [halfLight(0), halfLight(1)];
    first.shadow.updateMatrices(first);
    second.shadow.updateMatrices(second);
    const behind = boxAt(0, 3, -2);
    const ahead = boxAt(0, 3, 2);
    expect(first.shadow.getFrustum().intersectsObject(behind)).toBe(true);
    expect(first.shadow.getFrustum().intersectsObject(ahead)).toBe(false);
    expect(second.shadow.getFrustum().intersectsObject(ahead)).toBe(true);
  });

  it('holds no caster past the range (error case)', () => {
    const standIn = halfLight(0);
    standIn.shadow.updateMatrices(standIn);
    expect(standIn.shadow.getFrustum().intersectsObject(boxAt(0, 3, -8))).toBe(false);
  });

  it('confines the draw to its square with the atlas’s scissor', () => {
    const standIn = halfLight(1);
    standIn.shadow.updateMatrices(standIn);
    expect(positionalShadowAtlas().scissor.toArray()).toEqual([2559, 1025, 510, 510]);
    expect(positionalShadowAtlas().scissorTest).toBe(true);
  });
});

describe('ParaboloidHalfLight', () => {
  it('stands in as no point light, so three draws no cube for it', () => {
    const standIn = halfLight(0);
    expect((standIn as unknown as THREE.PointLight).isPointLight).toBeUndefined();
    expect(standIn.castShadow).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AtlasOmniShadow } from './atlasOmniShadow';
import { OmniCubeCamera } from './omniCubeCamera';
import { holdPositionalShadowAtlas } from './shadowAtlasTarget';

// The tests read the atlas at the root viewport's size.
holdPositionalShadowAtlas({}, 4096);

/** An omni light at (1, 2, 3), turned a quarter about Y and scaled, as a node's transform can. */
function turnedLight(): THREE.PointLight {
  const light = new THREE.PointLight();
  light.position.set(1, 2, 3);
  light.rotation.y = Math.PI / 2;
  light.scale.setScalar(2);
  light.updateMatrixWorld();
  return light;
}

describe('AtlasOmniShadow.fitCube', () => {
  it('gives the shadow a cube whose depth the copy can read texel by texel', () => {
    const shadow = new AtlasOmniShadow();
    shadow.fitCube(512);
    const cube = shadow.map as THREE.WebGLCubeRenderTarget;
    expect(cube).toBeInstanceOf(THREE.WebGLCubeRenderTarget);
    expect(cube.width).toBe(512);
    expect(shadow.mapSize.toArray()).toEqual([512, 512]);
    const depth = cube.depthTexture!;
    expect(depth.compareFunction).toBeNull();
    expect([depth.minFilter, depth.magFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
  });

  it('keeps a cube of the size (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.fitCube(256);
    const cube = shadow.map;
    shadow.fitCube(256);
    expect(shadow.map).toBe(cube);
  });

  it('replaces a cube three built, which compares and so reads no depth (error case)', () => {
    const shadow = new AtlasOmniShadow();
    const threeCube = new THREE.WebGLCubeRenderTarget(256);
    threeCube.depthTexture = new THREE.DepthTexture(256, 256);
    threeCube.depthTexture.compareFunction = THREE.LessEqualCompare;
    const dispose = vi.spyOn(threeCube, 'dispose');
    shadow.map = threeCube;
    shadow.fitCube(256);
    expect(shadow.map).not.toBe(threeCube);
    expect(dispose).toHaveBeenCalledOnce();
  });
});

describe('AtlasOmniShadow.place', () => {
  it('takes the slot and renders each cube face at half its side', () => {
    const shadow = new AtlasOmniShadow();
    const slot = { x: 2048, y: 0, size: 1024, paraboloidStep: [1, 0] as const };
    shadow.place(slot);
    expect(shadow.slot).toBe(slot);
    expect((shadow.map as THREE.WebGLCubeRenderTarget).width).toBe(512);
  });

  it('keeps its cube for a null slot (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.place({ x: 0, y: 0, size: 512, paraboloidStep: [1, 0] });
    const cube = shadow.map;
    shadow.place(null);
    expect(shadow.slot).toBeNull();
    expect(shadow.map).toBe(cube);
  });
});

describe('AtlasOmniShadow.setShadowMode', () => {
  const slot = { x: 2048, y: 0, size: 1024, paraboloidStep: [1, 0] as const };

  it('draws both paraboloids itself in Dual Paraboloid mode, with no cube for three to render', () => {
    const shadow = new AtlasOmniShadow();
    const light = turnedLight();
    shadow.place(slot);
    const cube = shadow.map!;
    const dispose = vi.spyOn(cube, 'dispose');
    shadow.setShadowMode(light, true);
    shadow.place(slot);
    expect(shadow.map).toBeNull();
    expect(dispose).toHaveBeenCalledOnce();
    expect(shadow.autoUpdate).toBe(false);
    expect(shadow.halfLights!.map(({ light: lit, shadow: half }) => [lit, half.pass])).toEqual([
      [light, 0],
      [light, 1],
    ]);
    expect(shadow.halfLights![1]!.shadow.getViewport(0).toArray()).toEqual([2049 + 1022, 1, 1022, 1022]);
  });

  it('keeps its stand-ins from one frame to the next (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.setShadowMode(turnedLight(), true);
    const halves = shadow.halfLights;
    shadow.setShadowMode(turnedLight(), true);
    expect(shadow.halfLights).toBe(halves);
  });

  it('renders the cube again back in Cube mode (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.setShadowMode(turnedLight(), true);
    shadow.setShadowMode(turnedLight(), false);
    shadow.place(slot);
    expect(shadow.halfLights).toBeNull();
    expect(shadow.autoUpdate).toBe(true);
    expect((shadow.map as THREE.WebGLCubeRenderTarget).width).toBe(512);
  });
});

describe('AtlasOmniShadow.writeLookupMatrix', () => {
  it('maps the world into the light’s own space, without its scale', () => {
    const light = turnedLight();
    const shadow = new AtlasOmniShadow();
    shadow.writeLookupMatrix(light);
    // One unit along the light's local +Z lies one unit along the world's +X.
    const local = new THREE.Vector3(2, 2, 3).applyMatrix4(shadow.matrix);
    expect(local.x).toBeCloseTo(0, 12);
    expect(local.y).toBeCloseTo(0, 12);
    expect(local.z).toBeCloseTo(1, 12);
  });

  it('keeps the slot in the bottom row, in units of the atlas', () => {
    const shadow = new AtlasOmniShadow();
    shadow.slot = { x: 2048, y: 1024, size: 512, paraboloidStep: [1, 0] };
    shadow.writeLookupMatrix(turnedLight());
    const e = shadow.matrix.elements;
    expect([e[3], e[7], e[11], e[15]]).toEqual([0.5, 0.25, 0.125, 0]);
  });

  it('steps to the next row for a pair that wraps (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.slot = { x: 1024, y: 0, size: 1024, paraboloidStep: [-1, 1] };
    shadow.writeLookupMatrix(turnedLight());
    const e = shadow.matrix.elements;
    expect([e[11], e[15]]).toEqual([-0.25, 0.25]);
  });

  it('writes no slot for a light without one (error case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.writeLookupMatrix(turnedLight());
    const e = shadow.matrix.elements;
    expect([e[3], e[7], e[11], e[15]]).toEqual([0, 0, 0, 1]);
  });
});

describe('AtlasOmniShadow.viewToLookup', () => {
  it('maps a point in the view’s space into the light’s own space, without its scale', () => {
    const view = new THREE.PerspectiveCamera();
    view.position.set(0, 0, 5);
    view.updateMatrixWorld();
    const matrix = new AtlasOmniShadow().viewToLookup(view, new THREE.Matrix4(), turnedLight());
    // The world origin lies 5 in front of the view. The light sits at (1, 2, 3) and is turned a
    // quarter about Y, so its local +Z is the world's +X and its local +X the world's -Z.
    const local = new THREE.Vector3(0, 0, -5).applyMatrix4(matrix);
    expect(local.distanceTo(new THREE.Vector3(3, -2, -1))).toBeCloseTo(0, 12);
  });
});

describe('AtlasOmniShadow.slotRect', () => {
  it('gives the first paraboloid and the step to the second, in units of the atlas', () => {
    const shadow = new AtlasOmniShadow();
    shadow.slot = { x: 2048, y: 1024, size: 512, paraboloidStep: [1, 0] };

    expect(shadow.slotRect(new THREE.Vector4())!.toArray()).toEqual([0.5, 0.25, 0.125, 0]);
  });

  it('gives none without a slot (error case)', () => {
    expect(new AtlasOmniShadow().slotRect(new THREE.Vector4())).toBeNull();
  });

  it('gives none for a slot without a paraboloid pair (edge case)', () => {
    const shadow = new AtlasOmniShadow();
    shadow.slot = { x: 0, y: 0, size: 512, paraboloidStep: null };

    expect(shadow.slotRect(new THREE.Vector4())).toBeNull();
  });
});

describe('AtlasOmniShadow.dispose', () => {
  it('frees the cube', () => {
    const shadow = new AtlasOmniShadow();
    shadow.fitCube(128);
    const dispose = vi.spyOn(shadow.map!, 'dispose');
    shadow.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(shadow.map).toBeNull();
  });

  it('frees nothing for a shadow that never drew (edge case)', () => {
    expect(() => new AtlasOmniShadow().dispose()).not.toThrow();
  });
});

describe('AtlasOmniShadow cube faces', () => {
  it('turns each face with the light, as Godot’s faces follow the light’s basis', () => {
    const light = turnedLight();
    const shadow = new AtlasOmniShadow();
    shadow.setShadowMode(light, false);
    const camera = shadow.camera;
    camera.up.set(0, -1, 0);
    camera.lookAt(camera.position.clone().add(new THREE.Vector3(1, 0, 0)));
    camera.updateMatrixWorld();
    const facing = camera.getWorldDirection(new THREE.Vector3());
    [0, 0, -1].forEach((axis, i) => expect(facing.getComponent(i)).toBeCloseTo(axis, 9));
  });

  it('keeps its turning camera through a copy of a light’s first shadow (edge case)', () => {
    const shadow = new AtlasOmniShadow().copy(new THREE.PointLight().shadow);
    expect(shadow.camera).toBeInstanceOf(OmniCubeCamera);
  });

  it('keeps world faces before any light sets it (edge case)', () => {
    const camera = new AtlasOmniShadow().camera;
    camera.lookAt(new THREE.Vector3(1, 0, 0));
    camera.updateMatrixWorld();
    const facing = camera.getWorldDirection(new THREE.Vector3());
    [1, 0, 0].forEach((axis, i) => expect(facing.getComponent(i)).toBeCloseTo(axis, 9));
  });
});

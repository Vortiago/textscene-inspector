/**
 * The Godot render-layer mask carried on THREE `userData`: the writer a slice
 * hands R3F, and the reader a consumer (`Decal.cull_mask`, a ReflectionProbe's masks) filters with.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../godot/scene/visualLayers';
import {
  cameraCullMask,
  setCameraCullMask,
  isInMask,
  setVisualLayers,
  visualLayersOf,
  visualLayersUserData,
} from './visualLayers';

describe('visualLayersUserData', () => {
  it('carries an authored layers mask', () => {
    expect(visualLayersUserData(2)).toEqual({ godotLayers: 2 });
  });

  it('keeps a zero mask rather than defaulting it — Godot allows "no layers"', () => {
    expect(visualLayersUserData(0)).toEqual({ godotLayers: 0 });
  });
});

describe('visualLayersOf', () => {
  it('reads a stamped mask back', () => {
    const mesh = new THREE.Mesh();
    Object.assign(mesh.userData, visualLayersUserData(2));

    expect(visualLayersOf(mesh)).toBe(2);
  });

  it("reads an untagged object as Godot's default", () => {
    expect(visualLayersOf(new THREE.Mesh())).toBe(GODOT_DEFAULT_VISUAL_LAYERS);
  });

  it('ignores a non-numeric tag rather than propagating it into a bitwise test', () => {
    const mesh = new THREE.Mesh();
    mesh.userData.godotLayers = 'ThisIsNotAMask';

    expect(visualLayersOf(mesh)).toBe(GODOT_DEFAULT_VISUAL_LAYERS);
  });

  it('does not inherit a parent mask — Godot applies layers per instance', () => {
    const parent = new THREE.Group();
    Object.assign(parent.userData, visualLayersUserData(2));
    const child = new THREE.Mesh();
    parent.add(child);

    expect(visualLayersOf(child)).toBe(GODOT_DEFAULT_VISUAL_LAYERS);
  });
});

describe('setVisualLayers', () => {
  it('sets the mask of the object alone, not of its children', () => {
    const mesh = new THREE.Mesh();
    const child = new THREE.Mesh();
    mesh.add(child);

    setVisualLayers(mesh, 2);

    expect([visualLayersOf(mesh), visualLayersOf(child)]).toEqual([2, GODOT_DEFAULT_VISUAL_LAYERS]);
  });

  it('overwrites an earlier mask', () => {
    const mesh = new THREE.Mesh();
    setVisualLayers(mesh, 2);
    setVisualLayers(mesh, 8);

    expect(visualLayersOf(mesh)).toBe(8);
  });

  it('sets a mask of zero, which no decal or camera matches', () => {
    const mesh = new THREE.Mesh();
    setVisualLayers(mesh, 0);

    expect(visualLayersOf(mesh)).toBe(0);
  });
});

describe('isInMask', () => {
  it('admits an object whose layers share a bit with the mask', () => {
    const mesh = new THREE.Mesh();
    setVisualLayers(mesh, 0b110);

    expect(isInMask(mesh, 0b010)).toBe(true);
  });

  it('refuses an object whose layers share no bit with the mask', () => {
    const mesh = new THREE.Mesh();
    setVisualLayers(mesh, 0b100);

    expect(isInMask(mesh, 0b011)).toBe(false);
  });

  it("tests an untagged object on Godot's default layer (edge case)", () => {
    expect([isInMask(new THREE.Mesh(), 1), isInMask(new THREE.Mesh(), 2)]).toEqual([true, false]);
  });

  it('admits a layer past bit 31 of a uint32 mask (edge case)', () => {
    const mesh = new THREE.Mesh();
    setVisualLayers(mesh, 0x8000_0000);

    expect(isInMask(mesh, 0xffff_ffff)).toBe(true);
  });
});

describe('cameraCullMask', () => {
  it("reads a Camera3D's cull_mask, 0 included", () => {
    const camera = new THREE.Camera();
    expect(
      [1, 0].map((cullMask) => cameraCullMask(Object.assign(camera, { userData: { cullMask } })))
    ).toEqual([1, 0]);
  });

  it("gives a camera with none the mask of the editor's own camera", () => {
    expect(cameraCullMask(new THREE.Camera())).toBe(0x0f0fffff);
  });

  it('gives a camera with a mask that is no number the same (error case)', () => {
    const camera = new THREE.Camera();
    camera.userData.cullMask = 'all';
    expect(cameraCullMask(camera)).toBe(0x0f0fffff);
  });
});

describe('setCameraCullMask', () => {
  const setMasks = (...masks: number[]) => {
    const camera = new THREE.Camera();
    for (const mask of masks) setCameraCullMask(camera, mask);
    return cameraCullMask(camera);
  };

  it('gives the camera all 32 bits of the mask', () => {
    expect(setMasks(0xffffffff)).toBe(0xffffffff);
  });

  it('gives the camera no layer at 0 (edge case)', () => {
    expect(setMasks(0)).toBe(0);
  });

  it('takes the place of the mask before it', () => {
    expect(setMasks(1, 6)).toBe(6);
  });
});

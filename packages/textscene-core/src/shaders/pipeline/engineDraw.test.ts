import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ENGINE_DRAW_FLAG, isEngineDraw } from './engineDraw.js';

describe('isEngineDraw', () => {
  it('holds for a mesh with no parent, as three adds its background', () => {
    expect(isEngineDraw(new THREE.Mesh())).toBe(true);
  });

  it('holds for a parented mesh that carries the engine-draw flag', () => {
    const sky = new THREE.Mesh();
    sky.userData[ENGINE_DRAW_FLAG] = true;
    new THREE.Scene().add(sky);
    expect(isEngineDraw(sky)).toBe(true);
  });

  it('fails for a plain mesh of the scene', () => {
    const mesh = new THREE.Mesh();
    new THREE.Scene().add(mesh);
    expect(isEngineDraw(mesh)).toBe(false);
  });

  it('fails for a flag that is truthy but not true (edge case)', () => {
    const mesh = new THREE.Mesh();
    mesh.userData[ENGINE_DRAW_FLAG] = 1;
    new THREE.Scene().add(mesh);
    expect(isEngineDraw(mesh)).toBe(false);
  });
});

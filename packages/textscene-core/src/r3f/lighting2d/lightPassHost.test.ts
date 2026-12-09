import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stageClip } from './lightPassHost';

function orthoCamera(x: number, y: number, zoom: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-640, 640, 400, -400);
  camera.position.set(x, y, 1000);
  camera.zoom = zoom;
  return camera;
}

describe('stageClip', () => {
  it("is the world rect the stage shows, as the editor's viewport is the panel it fills", () => {
    expect(stageClip(orthoCamera(640, -400, 1), null).rect).toEqual({ x: 0, y: -800, w: 1280, h: 800 });
  });

  it('follows a pan and a zoom past the project viewport', () => {
    expect(stageClip(orthoCamera(1000, -600, 2), null).rect).toEqual({ x: 680, y: -800, w: 640, h: 400 });
  });

  it("scales screen pixels per world unit by the zoom, as the editor's canvas transform does", () => {
    expect(stageClip(orthoCamera(640, -400, 2), null).scale).toEqual({ x: 2, y: 2 });
  });

  it('gives a new clip when only the zoom changes', () => {
    const held = stageClip(orthoCamera(0, 0, 1), null);
    const camera = orthoCamera(0, 0, 2);
    camera.left = -1280;
    camera.right = 1280;
    camera.top = 800;
    camera.bottom = -800;
    expect(stageClip(camera, held)).not.toBe(held);
  });

  it('hands back the held clip while the view is unchanged', () => {
    const camera = orthoCamera(640, -400, 1);
    const held = stageClip(camera, null);
    expect(stageClip(camera, held)).toBe(held);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stageClip } from './lightPassHost';

function stageCamera(x: number, y: number, zoom: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-640, 640, 400, -400);
  camera.position.set(x, y, 1000);
  camera.zoom = zoom;
  return camera;
}

describe('stageClip', () => {
  it("is the world rect the stage shows, as the editor's viewport is the panel it fills", () => {
    expect(stageClip(stageCamera(640, -400, 1), null).rect).toEqual({ x: 0, y: -800, w: 1280, h: 800 });
  });

  it('follows a pan and a zoom past the project viewport', () => {
    expect(stageClip(stageCamera(1000, -600, 2), null).rect).toEqual({ x: 680, y: -800, w: 640, h: 400 });
  });

  it('hands back the held clip while the view is unchanged', () => {
    const camera = stageCamera(640, -400, 1);
    const held = stageClip(camera, null);
    expect(stageClip(camera, held)).toBe(held);
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stageCapture } from './captureStage';
import { markEditorHelper } from '../editorHelpers';

const CLEAR = new THREE.Color(0.3, 0.3, 0.3);

function litScene() {
  const scene = new THREE.Scene();
  const background = new THREE.Color(0, 0, 1);
  scene.background = background;
  scene.environmentIntensity = 2;
  const ambient = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambient);
  return { scene, background, ambient };
}

describe('stageCapture', () => {
  it('hides editor chrome, which no scene mask holds, until the restore', () => {
    const scene = new THREE.Scene();
    const gizmo = new THREE.Group();
    gizmo.add(new THREE.LineSegments());
    markEditorHelper(gizmo);
    scene.add(gizmo);

    const restore = stageCapture(scene, { interior: false }, CLEAR);
    const during = gizmo.visible;
    restore();

    expect([during, gizmo.visible]).toEqual([false, true]);
  });

  it('drops the environment of an interior capture: its sky, its ambient and its background', () => {
    const { scene, background, ambient } = litScene();

    const restore = stageCapture(scene, { interior: true }, CLEAR);
    const during = [scene.environmentIntensity, ambient.intensity, scene.background];
    restore();

    expect(during).toEqual([0, 0, CLEAR]);
    expect([scene.environmentIntensity, ambient.intensity, scene.background]).toEqual([2, 0.6, background]);
  });

  it('drops an ambient of infinite energy to zero, not to NaN (edge case)', () => {
    const { scene, ambient } = litScene();
    ambient.intensity = Infinity;

    const restore = stageCapture(scene, { interior: true }, CLEAR);
    const during = ambient.intensity;
    restore();

    expect([during, ambient.intensity]).toEqual([0, Infinity]);
  });

  it('leaves the environment of an exterior capture (edge case)', () => {
    const { scene, background } = litScene();

    stageCapture(scene, { interior: false }, CLEAR);

    expect([scene.environmentIntensity, scene.background]).toEqual([2, background]);
  });
});

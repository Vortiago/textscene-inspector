import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneLodViews } from './sceneLodViews';

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  view.position.set(1, 2, 3);
  view.updateMatrixWorld();
  return view;
}

describe('SceneLodViews', () => {
  it("opens a view at the camera's position, with Godot's LOD multiplier (projection.cpp:897)", () => {
    const views = new SceneLodViews();

    views.open(camera(), null);

    expect(views.current?.cameraPosition).toEqual([1, 2, 3]);
    expect(views.current?.isOrthogonal).toBe(false);
    expect(views.current?.colourMultiplier).toBeCloseTo(2, 5);
    expect(views.current?.meshLodThreshold).toBe(1);
  });

  it('gives each render a view of its own, and the outer one back when the inner closes', () => {
    const views = new SceneLodViews();
    views.open(camera(), null);
    const outer = views.current!.id;

    views.open(new THREE.OrthographicCamera(), null);
    const inner = views.current!;
    expect([inner.id === outer, inner.isOrthogonal]).toEqual([false, true]);
    views.close();

    expect(views.current?.id).toBe(outer);
  });

  it('holds no view once every render closes', () => {
    const views = new SceneLodViews();
    views.open(camera(), null);

    views.close();
    views.close();

    expect(views.current).toBeNull();
  });
});

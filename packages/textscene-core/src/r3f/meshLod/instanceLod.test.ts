import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { InstanceLod, type LodSubject } from './instanceLod';
import { SceneLodViews } from './sceneLodViews';

const f = Math.fround;
const LODS = [0.01, 0.05, 0.2].map((edgeLength, at) => ({
  edgeLength: f(edgeLength),
  start: 100 * (at + 1),
  count: 30,
}));
const CANVAS_WIDTH = 1000;

/** A unit box at `position`, scaled by `scale`. */
function subjectAt(position: THREE.Vector3, scale = 1): LodSubject {
  const matrix = new THREE.Matrix4().compose(
    position,
    new THREE.Quaternion(),
    new THREE.Vector3(scale, scale, scale)
  );
  return {
    isPlaced: true,
    worldBox: (target) =>
      target.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)).applyMatrix4(matrix),
    nodeMatrixWorld: (target) => (target.copy(matrix), true),
  };
}

/** A 90-degree camera at the origin looking down -Z: its lod multiplier is 2. */
function viewsFrom(camera: THREE.Camera = new THREE.PerspectiveCamera(90, 1, 0.1, 1000)): SceneLodViews {
  camera.updateMatrixWorld();
  const views = new SceneLodViews();
  views.open(camera, null);
  return views;
}

function lodIndexAt(distance: number, { scale = 1, bias = 1, isShadow = false, views = viewsFrom() } = {}) {
  const lod = new InstanceLod(subjectAt(new THREE.Vector3(0, 0, -(distance + 0.5 * scale)), scale));
  lod.views = views;
  lod.bias = bias;
  const picked = isShadow ? lod.pickShadowLod(LODS, CANVAS_WIDTH) : lod.pickColourLod(LODS, CANVAS_WIDTH);
  return picked ? LODS.indexOf(picked) + 1 : 0;
}

describe('InstanceLod', () => {
  // Threshold 1/1000 per unit of distance times 2: an edge of 0.01 fits from 5 units.
  it.each([
    { distance: 4, lod: 0 },
    { distance: 6, lod: 1 },
    { distance: 30, lod: 2 },
    { distance: 120, lod: 3 },
  ])('draws LOD $lod at $distance units', ({ distance, lod }) => {
    expect(lodIndexAt(distance)).toBe(lod);
  });

  it('keeps detail farther with a larger lod_bias', () => {
    expect(lodIndexAt(30, { bias: 4 })).toBe(1);
  });

  it('keeps detail farther on a larger instance', () => {
    expect(lodIndexAt(30, { scale: 4 })).toBe(1);
  });

  it('draws the coarsest LOD at lod_bias 0', () => {
    expect(lodIndexAt(1, { bias: 0 })).toBe(3);
  });

  it('measures an orthogonal camera at distance 1 in the colour pass', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    expect(lodIndexAt(500, { views: viewsFrom(camera) })).toBe(0);
  });

  it('measures the real distance from an orthogonal camera in a shadow pass', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    expect(lodIndexAt(500, { views: viewsFrom(camera), isShadow: true })).toBe(3);
  });

  it('draws the full surface outside any render', () => {
    const lod = new InstanceLod(subjectAt(new THREE.Vector3(0, 0, -500)));
    lod.views = new SceneLodViews();
    expect(lod.pickColourLod(LODS, CANVAS_WIDTH)).toBeNull();
  });

  it('draws the full surface at a threshold of 0', () => {
    const views = viewsFrom();
    views.current!.meshLodThreshold = 0;
    expect(lodIndexAt(500, { views })).toBe(0);
  });
});

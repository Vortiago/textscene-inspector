import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FogVolumeShape } from '../../godot/rendering/environment/fogVolume';
import type { TranspiledFog } from '../../shaders/fog/transpileFog';
import { FogVolumeObject } from './fogVolumeObject';
import { setCameraCullMask, setVisualLayers } from '../visualLayers';
import { FogVolumeDraws } from './fogVolumeDraws';
import type { FogVolumeView } from '../../shaders/fog/volumetric/fogVolumeDispatch';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum';

/** The camera of `unit-fog-volume`: at (0, 3, 8), looking down -Z. */
function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(75, 955 / 756, 0.05, 4000);
  view.position.set(0, 3, 8);
  view.updateMatrixWorld();
  return view;
}

/** Its volumetric fog: a 64-unit fog over a 71×56×64 grid, the near plane's corner 0.08 away. */
const FRAME: FogVolumeView = {
  grid: { width: 71, height: 56, depth: 64 },
  begin: { x: 0.0485, y: 0.0384 },
  end: { x: 62.1, y: 49.2 },
  length: 64,
  detailSpread: 2,
  nearCornerDistance: 0.08,
  frustum: cameraFrustum(camera(), new THREE.Frustum()),
};

const fogShader = (usesTime = false) => ({ usesTime }) as TranspiledFog;
const FOG = fogShader();

function volume(
  position: [number, number, number],
  shape: number = FogVolumeShape.BOX,
  fog: TranspiledFog | null = FOG
): FogVolumeObject {
  const object = new FogVolumeObject();
  object.position.set(...position);
  object.size.set(3, 3, 3);
  object.shape = shape;
  object.fog = fog;
  object.updateMatrixWorld();
  return object;
}

const drawsOf = (volumes: FogVolumeObject[]) => {
  const draws = new FogVolumeDraws();
  draws.pack(volumes, camera(), FRAME);
  return draws.draws;
};

describe('FogVolumeDraws.pack', () => {
  it.each([
    [1, [[0, 1, -5]]],
    [2, [[1, 1, -5]]],
    [0, []],
  ])('dispatches the volumes on a camera mask of %i', (cullMask, positions) => {
    const other = volume([1, 1, -5]);
    setVisualLayers(other, 2);
    const view = camera();
    setCameraCullMask(view, cullMask);
    const draws = new FogVolumeDraws();
    draws.pack([volume([0, 1, -5]), other], view, FRAME);
    expect(draws.draws.map(({ dispatch }) => dispatch.push.position.toArray())).toEqual(positions);
  });

  it("pushes the volume's position, size, shape and world-to-local transform", () => {
    const [draw] = drawsOf([volume([0, 1, -5])]);
    const { push } = draw!.dispatch;
    expect(push.position.toArray()).toEqual([0, 1, -5]);
    expect(push.size.toArray()).toEqual([3, 3, 3]);
    expect(push.shape).toBe(FogVolumeShape.BOX);
    expect(new THREE.Vector3(0, 1, -5).applyMatrix4(push.transform).toArray()).toEqual([0, 0, 0]);
  });

  it('dispatches from the first froxel it covers over the froxels to the last', () => {
    const [draw] = drawsOf([volume([0, 1, -5])]);
    const { corner } = draw!.dispatch.push;
    const { kernel } = draw!.dispatch;
    expect(corner.x + kernel.x).toBeLessThanOrEqual(71);
    expect(kernel.x).toBeGreaterThan(0);
    expect(kernel.z).toBeGreaterThan(0);
  });

  it('skips a volume whose shader has not loaded, or which runs none', () => {
    expect(drawsOf([volume([0, 1, -5], FogVolumeShape.BOX, null)])).toEqual([]);
  });

  it('skips a hidden volume', () => {
    const hidden = volume([0, 1, -5]);
    hidden.visible = false;
    expect(drawsOf([hidden])).toEqual([]);
  });

  it("skips a local volume outside the camera's frustum, as Godot's culling does", () => {
    expect(drawsOf([volume([0, 1, 20])])).toEqual([]);
  });

  it('covers the whole screen up to the farthest corner when the camera is in the volume', () => {
    const [draw] = drawsOf([volume([0, 3, 8])]);
    expect(draw!.dispatch.push.corner.toArray()).toEqual([0, 0, 0]);
    expect(draw!.dispatch.kernel.toArray().slice(0, 2)).toEqual([71, 56]);
  });

  it('covers every froxel with a WORLD volume, sized twice the grid, wherever it is (edge case)', () => {
    const [draw] = drawsOf([volume([0, 1, 20], FogVolumeShape.WORLD)]);
    expect(draw!.dispatch.push.size.toArray()).toEqual([142, 112, 128]);
    expect(draw!.dispatch.kernel.toArray()).toEqual([71, 56, 64]);
  });

  it('answers that nothing changed when the volumes and the camera hold still', () => {
    const draws = new FogVolumeDraws();
    const volumes = [volume([0, 1, -5])];
    draws.pack(volumes, camera(), FRAME);
    expect(draws.pack(volumes, camera(), FRAME)).toBe(false);
  });

  it('answers that a draw changed when a volume moves', () => {
    const draws = new FogVolumeDraws();
    const moving = volume([0, 1, -5]);
    draws.pack([moving], camera(), FRAME);
    moving.position.x = 1;
    moving.updateMatrixWorld();
    expect(draws.pack([moving], camera(), FRAME)).toBe(true);
  });

  it('answers that a draw changed when a volume runs another shader', () => {
    const draws = new FogVolumeDraws();
    const changing = volume([0, 1, -5]);
    draws.pack([changing], camera(), FRAME);
    changing.fog = fogShader();
    expect(draws.pack([changing], camera(), FRAME)).toBe(true);
  });

  it("answers that a draw changed when the same shader's parameters take new values", () => {
    const draws = new FogVolumeDraws();
    const changing = volume([0, 1, -5]);
    changing.fogValues = {};
    draws.pack([changing], camera(), FRAME);
    changing.fogValues = {};
    expect(draws.pack([changing], camera(), FRAME)).toBe(true);
  });

  it('notes a shader that reads TIME, which redraws every frame', () => {
    const draws = new FogVolumeDraws();
    draws.pack([volume([0, 1, -5], FogVolumeShape.BOX, fogShader(true))], camera(), FRAME);
    expect(draws.usesTime).toBe(true);
  });
});

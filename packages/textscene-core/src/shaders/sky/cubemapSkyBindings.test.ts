import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader.js';
import { ToneMapper } from '../../godot/rendering/environment/toneMapping.js';
import { disposeCubemapSky, transpileCubemapSky, type CubemapSky } from './cubemapSky.js';
import { writeCubemapSkyBindings, type CubemapSkyScene } from './cubemapSkyBindings.js';

const READS_LIGHT =
  'shader_type sky;\nvoid sky() { COLOR = LIGHT0_COLOR * LIGHT0_ENERGY * LIGHT0_SIZE + LIGHT0_DIRECTION + POSITION * TIME; }';

const SCENE: CubemapSkyScene = {
  face: 0,
  position: { x: 1, y: 2, z: 3 },
  time: 4.5,
  energy: 2,
  toneMapping: { mode: ToneMapper.REINHARDT, exposure: 1.5, white: 3, agxContrast: 1.25 },
  lights: [
    { direction: new THREE.Vector3(0, 1, 0), energy: 3, color: new THREE.Color(0.5, 0.25, 1), size: 0.1 },
  ],
};

function valueOf(sky: CubemapSky, name: string): unknown {
  const node = sky.uniforms.get(name) as unknown as { value: unknown } | { array: unknown[] };
  return 'array' in node ? node.array : node.value;
}

function written(scene: CubemapSkyScene = SCENE): CubemapSky {
  const sky = transpileCubemapSky(parsedShader(READS_LIGHT, {}), '');
  writeCubemapSkyBindings(sky, scene);
  return sky;
}

describe('writeCubemapSkyBindings', () => {
  it("turns each face's -Z onto its normal, as Basis::looking_at does (basis.cpp:1033)", () => {
    const sky = written();
    const looks = [0, 1, 2, 3, 4, 5].map((face) => {
      writeCubemapSkyBindings(sky, { ...SCENE, face });
      const orientation = valueOf(sky, 'orientation') as THREE.Matrix4;
      return new THREE.Vector3(0, 0, -1)
        .applyMatrix4(orientation)
        .toArray()
        .map((lane) => Math.round(lane) + 0);
    });
    expect(looks).toEqual([
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]);
    disposeCubemapSky(sky);
  });

  it('writes the 90 degree projection that rasterizer_scene_gles3.cpp:995 hands each face', () => {
    const sky = written();
    expect(
      (valueOf(sky, 'projection') as THREE.Vector4).toArray().map((lane) => +lane.toFixed(6) + 0)
    ).toEqual([0, 1, 0, -1]);
    disposeCubemapSky(sky);
  });

  it('writes the light colour as stored, in sRGB (rasterizer_scene_gles3.cpp:745-748)', () => {
    const sky = written();
    const [colourSize] = valueOf(sky, 'directional_lights.data.color_size') as THREE.Vector4[];
    expect(colourSize!.x).toBeCloseTo(new THREE.Color(0.5, 0.25, 1).convertLinearToSRGB().r, 6);
    disposeCubemapSky(sky);
  });

  it("writes the environment's exposure and tone mapper, which the face's tone mapping reads", () => {
    const sky = written();
    expect([valueOf(sky, 'TonemapData.exposure'), valueOf(sky, 'TonemapData.tonemapper')]).toEqual([
      1.5,
      ToneMapper.REINHARDT,
    ]);
    expect((valueOf(sky, 'TonemapData.tonemapper_params') as THREE.Vector4).x).toBe(9);
    disposeCubemapSky(sky);
  });

  it('enables a slot per light and counts them', () => {
    const sky = written();
    expect((valueOf(sky, 'directional_lights.data.enabled_bake_mode') as number[]).slice(0, 2)).toEqual([
      1, 0,
    ]);
    disposeCubemapSky(sky);
  });
});

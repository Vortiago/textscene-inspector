import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EMPTY_FOG_VOLUME } from '../../pipeline/fogVolumeTextureNode.js';
import type { SpatialScene } from '../../spatial/spatialBindings.js';
import {
  VolumetricFogProcess,
  type VolumetricFogEnvironment,
  type VolumetricFogFrame,
} from './volumetricFogProcess.js';

/** A renderer the process must not touch: any call on it throws. */
const UNTOUCHED_RENDERER = new Proxy(
  {},
  {
    get(_target, name) {
      throw new Error(`expected no renderer call, got ${String(name)}`);
    },
  }
) as THREE.WebGLRenderer;

const ENVIRONMENT = { length: 64, detailSpread: 2, skyAffect: 1 } as VolumetricFogEnvironment;

function frameOfSize(width: number, height: number): VolumetricFogFrame {
  return { scene: { width, height } as SpatialScene, environment: ENVIRONMENT };
}

describe('VolumetricFogProcess on a view with no froxel', () => {
  it.each([
    ['an empty view', 0, 0],
    ['a view too thin for a froxel column', 1, 400],
  ])('draws nothing and points the scene at an empty volume for %s', (_name, width, height) => {
    const process = new VolumetricFogProcess();
    expect(process.run(UNTOUCHED_RENDERER, frameOfSize(width, height))).toBeUndefined();
    expect(process.volume.volume).toBe(EMPTY_FOG_VOLUME);
  });
});

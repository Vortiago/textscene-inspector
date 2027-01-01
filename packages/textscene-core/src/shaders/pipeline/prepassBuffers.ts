import * as THREE from 'three';
import {
  sampleJitter,
  standardSampleLocations,
  type SampleLocation,
} from '../../godot/rendering/msaaSampleLocations.js';
import { effectStageReader } from '../effects/effectStageReader.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { sampleResolveOf } from './sampleResolve.js';

const NORMAL_ROUGHNESS: THREE.RenderTargetOptions = {
  depthBuffer: false,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  type: THREE.UnsignedByteType,
};

interface PrepassShape {
  readonly width: number;
  readonly height: number;
  readonly samples: number;
}

export class PrepassBuffers {
  readonly samplePrepasses: readonly THREE.WebGLRenderTarget[];
  readonly resolved: THREE.WebGLRenderTarget | null;
  readonly offsets: readonly SampleLocation[];
  private readonly values: Record<string, THREE.Texture> = {};

  constructor(
    readonly shape: PrepassShape,
    readonly sharedDepth: THREE.DepthTexture | null
  ) {
    const { width, height, samples } = shape;
    const locations = standardSampleLocations(samples);
    this.offsets =
      locations.length === 1 ? [] : locations.map((location) => sampleJitter(location, width, height));
    this.samplePrepasses = locations.map((_, index) => {
      const target = prepassTarget(width, height, sharedDepth);
      this.values[`depth${index}`] = target.depthTexture!;
      this.values[`normalRoughness${index}`] = target.texture;
      return target;
    });
    this.resolved = locations.length > 1 ? resolvedTarget(width, height) : null;
  }

  get frameDepth(): THREE.Texture {
    return this.resolved?.textures[1] ?? this.samplePrepasses[0]!.depthTexture!;
  }

  get frameNormalRoughness(): THREE.Texture {
    return this.resolved?.texture ?? this.samplePrepasses[0]!.texture;
  }

  /** @perFrame */
  resolve(renderer: THREE.WebGLRenderer): void {
    if (this.resolved)
      drawCompute(
        renderer,
        sampleResolveOf(renderer, this.samplePrepasses.length),
        this.values,
        this.resolved
      );
    effectStageReader()?.(renderer, 'normal-roughness', this.resolved ?? this.samplePrepasses[0]!);
  }

  dispose(): void {
    // WebGLTextures.js:479
    for (const prepass of this.samplePrepasses) prepass.dispose();
    this.resolved?.dispose();
  }
}

function prepassTarget(
  width: number,
  height: number,
  shared: THREE.DepthTexture | null
): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    ...NORMAL_ROUGHNESS,
    depthBuffer: true,
    stencilBuffer: shared?.format === THREE.DepthStencilFormat,
  });
  target.texture.name = 'Normal-roughness';
  target.depthTexture = shared ?? new THREE.DepthTexture(width, height, THREE.FloatType);
  return target;
}

/** The resolve's R32F depth beside its RGBA8 normal and roughness, both drawn by one pass. */
function resolvedTarget(width: number, height: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, { ...NORMAL_ROUGHNESS, count: 2 });
  // Stage capture reads colour attachment zero, as on a single-sample frame.
  target.texture.name = 'Normal-roughness';
  const depth = target.textures[1]!;
  depth.type = THREE.FloatType;
  depth.format = THREE.RedFormat;
  return target;
}

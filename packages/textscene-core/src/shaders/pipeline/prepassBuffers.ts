import * as THREE from 'three';
import {
  sampleJitter,
  standardSampleLocations,
  type SampleLocation,
} from '../../godot/rendering/msaaSampleLocations.js';
import { effectStageReader } from '../effects/effectStageReader.js';
import { perObject } from '@textscene/utils/perObject';
import { drawPass, multipleTargetPass, namedUniformPass } from './fullScreenPass.js';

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
      drawPass(renderer, sampleResolveOf(renderer, this.samplePrepasses.length), this.values, this.resolved);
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

// resolve.glsl:52-230
function sampleResolveFragment(samples: number): string {
  const indices = Array.from({ length: samples }, (_, index) => index);
  const declarations = indices
    .map((i) => `uniform highp sampler2D depth${i};\nuniform highp sampler2D normalRoughness${i};`)
    .join('\n');
  const depthReads = indices
    .map((i) => `if ( i == ${i} ) return texelFetch( depth${i}, pixel, 0 ).x;`)
    .join('\n\t');
  const normalReads = indices
    .map((i) => `if ( i == ${i} ) return texelFetch( normalRoughness${i}, pixel, 0 );`)
    .join('\n\t');
  return /* glsl */ `
#define SAMPLES ${samples}
${declarations}
float godotDepth( float threeDepth ) {
	return 1.0 - threeDepth;
}
layout( location = 0 ) out highp vec4 resolvedNormalRoughness;
layout( location = 1 ) out highp vec4 resolvedDepth;

float threeDepthOf( int i, ivec2 pixel ) {
	${depthReads}
	return 1.0;
}

vec4 normalRoughnessOf( int i, ivec2 pixel ) {
	${normalReads}
	return vec4( 0.0 );
}

// resolve.glsl:114-183
int bestSample( ivec2 pixel ) {
	float depths[ SAMPLES ];
	for ( int i = 0; i < SAMPLES; i ++ ) depths[ i ] = godotDepth( threeDepthOf( i, pixel ) );
#if SAMPLES == 2
	return depths[ 0 ] < depths[ 1 ] ? 1 : 0;
#elif SAMPLES == 4 || SAMPLES == 8
	int best[ 2 ] = int[ 2 ]( 0, 4 );
	float least[ 2 ] = float[ 2 ]( 1e20, 1e20 );
	for ( int group = 0; group < SAMPLES / 4; group ++ ) {
		for ( int i = group * 4; i < group * 4 + 4; i ++ ) {
			float frequency = 0.0;
			for ( int j = 0; j < SAMPLES; j ++ ) frequency += depths[ i ] == depths[ j ] ? 1.0 : 0.0;
			if ( frequency < least[ group ] ) {
				least[ group ] = frequency;
				best[ group ] = i;
			}
		}
	}
#if SAMPLES == 4
	return best[ 0 ];
#else
	return least[ 0 ] < least[ 1 ] ? best[ 1 ] : best[ 0 ];
#endif
#else
	return 0;
#endif
}

void main() {
	ivec2 pixel = ivec2( gl_FragCoord.xy );
	int best = bestSample( pixel );
	resolvedDepth = vec4( threeDepthOf( best, pixel ), 0.0, 0.0, 0.0 );
	resolvedNormalRoughness = normalRoughnessOf( best, pixel );
}
`;
}

/** Each renderer's sample resolve, one per sample count, as the count shapes its program. */
const sampleResolvesOf = perObject(
  (_renderer: THREE.WebGLRenderer) => new Map<number, THREE.ShaderMaterial>()
);

/** @perFrame */
function sampleResolveOf(renderer: THREE.WebGLRenderer, samples: number): THREE.ShaderMaterial {
  const resolves = sampleResolvesOf(renderer);
  let resolve = resolves.get(samples);
  if (!resolve) {
    resolve = makeSampleResolve(samples);
    resolves.set(samples, resolve);
  }
  return resolve;
}

/** @notPerFrame only on the first resolve of each sample count */
function makeSampleResolve(samples: number): THREE.ShaderMaterial {
  const names = Array.from({ length: samples }, (_, i) => [`depth${i}`, `normalRoughness${i}`]).flat();
  return multipleTargetPass(namedUniformPass('SampleResolve', sampleResolveFragment(samples), names));
}

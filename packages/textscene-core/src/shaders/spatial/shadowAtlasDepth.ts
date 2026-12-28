import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { readAsStored } from '../language/readAsStored.js';
import { readStoredDepth } from '../language/storedDepthReads.js';
import type { Float, Vec2 } from '../tslTypes.js';
import { shaderUvTexture } from '../uniforms/shaderUvTexture.js';
import { perObject } from '@textscene/utils/perObject';
import { vogelDisk, type ShadowQuality } from '../../godot/rendering/lights/softShadowKernel.js';
import { DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS } from '../../godot/rendering/lights/directionalShadow.js';

/** The first `count` lanes of a kernel: the Vogel disk taps that `store_soft_shadow_kernel` writes. */
const softShadowKernelOf = (count: number): THREE.Vector4[] =>
  vogelDisk(count).map(([x, y]) => new THREE.Vector4(x, y, 0, 0));

/**
 * renderer_scene_render_rd.cpp:1180-1181, :1227-1228
 * @canonical The soft shadow kernels of a directional or positional shadow
 */
export const shadowKernelsOf = perObject((quality: ShadowQuality) => ({
  soft: softShadowKernelOf(quality.softShadowSamples),
  penumbra: softShadowKernelOf(quality.penumbraShadowSamples),
}));

/** A raw read of the stored depth: one sample of two bytes or of a float, or four texels by hand. */
export type StoredDepthRead = 'sampled' | 'float' | 'fetched';

/** A byte colour holds each texel's stored depth as two bytes, high byte in red. */
const DEPTH_BYTES = TSL.vec2(256, 1);
const DEPTH_STEPS = 65535;

/** A float colour holds the stored depth rounded to the bits of the directional atlas's depth. */
const FLOAT_DEPTH_STEPS = 2 ** DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS - 1;

/** The atlas colour of a caster fragment at Godot's depth `godotDepth`, stored as GL's window depth. */
export function atlasColourOf(colour: 'bytes' | 'float', godotDepth: Node): Node {
  const depth = TSL.clamp(TSL.float(1).sub(godotDepth as never), 0, 1);
  if (colour === 'float') {
    const rounded = TSL.floor(depth.mul(FLOAT_DEPTH_STEPS).add(0.5)).div(FLOAT_DEPTH_STEPS);
    return TSL.vec4(rounded, 0, 0, 1) as unknown as Node;
  }
  const bits = TSL.floor(depth.mul(DEPTH_STEPS).add(0.5));
  const high = TSL.floor(bits.div(256));
  return TSL.vec4(high.div(255), bits.sub(high.mul(256)).div(255), 0, 1) as unknown as Node;
}

/** What a read binds while no atlas is drawn. A light with no shadow reads nothing. */
const NO_COLOUR = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NO_COLOUR.needsUpdate = true;

/**
 * The colour a read binds while no atlas is drawn, which the previewer releases on unmount.
 * @perFrame
 */
export function unboundShadowAtlasColour(): THREE.Texture {
  return NO_COLOUR;
}

/** Written only by `shadowAtlasNode`: the colour each program's atlas node reads raw. */
// eslint-disable-next-line no-restricted-syntax -- `shadowAtlasNode` writes it, so no read builds a value and perObject does not fit.
const colourReads = new WeakMap<TextureNode, TextureNode>();

function storedDepthAt(colour: TextureNode, texel: Node): Float {
  const load = colour.load(texel as never);
  const bytes = TSL.floor(load.rg.mul(255).add(0.5));
  return TSL.dot(bytes, DEPTH_BYTES).div(DEPTH_STEPS) as unknown as Float;
}

/** One filtered sample, as Godot takes: a GPU that filters in floating point mixes the bytes exactly. */
function sampledStoredDepth(colour: TextureNode, uv: Vec2): Float {
  const sample = colour.sample(uv as never).level(TSL.float(0) as never) as unknown as TextureNode;
  return TSL.dot(sample.rg.mul(255), DEPTH_BYTES).div(DEPTH_STEPS) as unknown as Float;
}

/** One filtered sample of a float colour, which holds the 16-bit depth exactly. */
function floatStoredDepth(colour: TextureNode, uv: Vec2): Float {
  const sample = colour.sample(uv as never).level(TSL.float(0) as never) as unknown as TextureNode;
  return sample.r as unknown as Float;
}

const STORED_DEPTH_READS = {
  sampled: sampledStoredDepth,
  float: floatStoredDepth,
  fetched: filteredStoredDepth,
};

/** Filtered by hand over four texels: a GPU that filters 8-bit channels at 8 bits loses the low byte. */
function filteredStoredDepth(colour: TextureNode, uv: Vec2): Float {
  const size = TSL.vec2(colour.size(TSL.int(0)) as never) as unknown as Vec2;
  const last = TSL.ivec2(size.sub(1) as never);
  const position = TSL.clamp(uv, 0, 1).mul(size).sub(0.5) as unknown as Vec2;
  const corner = TSL.ivec2(TSL.floor(position) as never);
  const weight = TSL.fract(position) as unknown as Vec2;
  const at = (x: number, y: number) =>
    storedDepthAt(
      colour,
      TSL.clamp(corner.add(TSL.ivec2(x, y)) as never, TSL.ivec2(0) as never, last as never) as unknown as Node
    );
  const bottom = TSL.mix(at(0, 0), at(1, 0), weight.x);
  const top = TSL.mix(at(0, 1), at(1, 1), weight.x);
  return TSL.mix(bottom, top, weight.y) as unknown as Float;
}

/** A template's shadow atlas, whose reads take Godot's depth through the one raw read picked. */
export function shadowAtlasNode(read: StoredDepthRead): TextureNode {
  // Every read goes through the stored depth, so the node's own texture is never sampled.
  const atlas = shaderUvTexture(NO_COLOUR);
  const colour = shaderUvTexture(NO_COLOUR);
  // Unmergeable: three gives one sampler to nodes of one texture, and every atlas starts at NO_COLOUR.
  colour.mergeable = false;
  readAsStored(colour);
  colourReads.set(atlas, colour);
  const storedDepth = STORED_DEPTH_READS[read];
  readStoredDepth(atlas, {
    read: (uv) => TSL.float(1).sub(storedDepth(colour, uv as unknown as Vec2) as never) as unknown as Node,
    storedReference: (_uv, reference) => TSL.float(1).sub(reference as never) as unknown as Node,
  });
  return atlas;
}

/**
 * Binds the colour of `atlas`'s raw reads.
 * @perFrame
 */
export function bindShadowAtlasColour(
  atlas: TextureNode,
  colour: THREE.Texture | undefined,
  bind: BindTexture = bindTexture
): void {
  const read = colourReads.get(atlas);
  if (read) bind(read, colour ?? NO_COLOUR);
}

import * as THREE from 'three';
import { texture } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { placeholderOf } from '../template/placeholderTextures.js';

/** A LightmapGI the render draws, as `_setup_lightmaps` reads it (`render_forward_clustered.cpp:1201-1239`). */
export interface LightmapSource {
  /** The LightmapGI's node to world. */
  readonly transform: THREE.Matrix4;
  readonly textureWidth: number;
  readonly textureHeight: number;
  /** The render's exposure over the one the bake ran at, 1 with no camera attributes. */
  readonly exposureNormalization: number;
  readonly shadowmaskMode: number;
  readonly usesSphericalHarmonics: boolean;
}

/** `MAX_LIGHTMAPS` (`render_forward_clustered.h:72`). */
export const MAX_LIGHTMAPS = 8;

/** `Lightmap` (`scene_forward_clustered_inc.glsl:221-226`), in std140 words. */
const LIGHTMAP_WORDS = 16;

/** Scratch for one `lightmapWords`, overwritten by the next. */
const toLightmap = new THREE.Matrix3();
const cameraBasis = new THREE.Matrix3();

/** The `lightmaps` buffer of `lightmaps` for a render from `cameraWorld`. */
export function lightmapWords(lightmaps: readonly LightmapSource[], cameraWorld: THREE.Matrix4): Uint32Array {
  const count = Math.min(lightmaps.length, MAX_LIGHTMAPS);
  const words = new Uint32Array(count * LIGHTMAP_WORDS);
  const floats = new Float32Array(words.buffer);
  cameraBasis.setFromMatrix4(cameraWorld);
  for (let index = 0; index < count; index++) {
    const lightmap = lightmaps[index]!;
    const at = index * LIGHTMAP_WORDS;
    // A normal takes the inverse transpose of what moves a point (`:1213-1214`).
    toLightmap.setFromMatrix4(lightmap.transform).invert().multiply(cameraBasis).invert().transpose();
    const e = toLightmap.elements;
    floats.set([e[0]!, e[1]!, e[2]!, 0, e[3]!, e[4]!, e[5]!, 0, e[6]!, e[7]!, e[8]!, 0], at);
    floats.set([lightmap.textureWidth, lightmap.textureHeight, lightmap.exposureNormalization], at + 12);
    words[at + 15] = lightmap.shadowmaskMode;
  }
  return words;
}

/** `INSTANCE_FLAGS_USE_LIGHTMAP_CAPTURE`, `_USE_LIGHTMAP` and `_USE_SH_LIGHTMAP` (`scene_forward_clustered_inc.glsl`). */
const USE_LIGHTMAP_CAPTURE = 1 << 7;
const USE_LIGHTMAP = 1 << 8;
const USE_SH_LIGHTMAP = 1 << 9;

/** What an instance's words hold of its global illumination. */
export interface InstanceGi {
  readonly flags: number;
  readonly offset: number;
  readonly lightmapUvScale: readonly number[];
}

/** An instance no lightmap lights: Godot's offset cache of all ones (`render_forward_clustered.cpp:1051`). */
export const NO_GI: InstanceGi = { flags: 0, offset: 0xffffffff, lightmapUvScale: [0, 0, 0, 0] };

/** Where an instance reads its lightmap: the lightmap's index in the buffer, its slice and its UV2 rectangle. */
export interface LightmapDraw {
  readonly index: number;
  readonly slice: number;
  readonly uvScale: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly usesSphericalHarmonics: boolean;
}

/** The instance words of a draw `draw` lights (`render_forward_clustered.cpp:994-1000`, `:850`). */
export function lightmapGi({ index, slice, uvScale, usesSphericalHarmonics }: LightmapDraw): InstanceGi {
  return {
    flags: USE_LIGHTMAP | (usesSphericalHarmonics ? USE_SH_LIGHTMAP : 0),
    offset: ((slice << 16) | index) >>> 0,
    lightmapUvScale: [uvScale.x, uvScale.y, uvScale.width, uvScale.height],
  };
}

/** The instance words of a draw whose SH is entry `index` of `lightmap_captures` (`render_forward_clustered.cpp:1005-1019`). */
export function captureGi(index: number): InstanceGi {
  return { flags: USE_LIGHTMAP_CAPTURE, offset: index, lightmapUvScale: NO_GI.lightmapUvScale };
}

const LIGHTMAP_TEXTURES = 'lightmap_textures';

/** The draw's lightmap and shadowmask, Godot's `lightmap_textures[ofs]` and `[MAX_LIGHTMAP_TEXTURES + ofs]`. */
export interface LightmapTextures {
  readonly lightmap: THREE.DataArrayTexture;
  /** None for a bake without one, which the template never reads then. */
  readonly shadowmask: THREE.DataArrayTexture | null;
}

const NO_LAYERS = (): THREE.Texture => placeholderOf('texture2DArray');

/**
 * Binds each half of `lightmap_textures` to one node: GLSL ES 3.00 indexes a sampler array by a
 * constant only, so a draw binds its own lightmap and shadowmask, as Godot's GLES3 renderer does.
 */
export function prepareLightmapTextures(textures: Map<string, TextureNode>): void {
  const lightmap = unmergedLayers();
  const shadowmask = unmergedLayers();
  for (let index = 0; index < MAX_LIGHTMAPS; index++) {
    textures.set(`${LIGHTMAP_TEXTURES}[${index}]`, lightmap);
    textures.set(`${LIGHTMAP_TEXTURES}[${MAX_LIGHTMAPS + index}]`, shadowmask);
  }
}

/** Unmergeable: three gives one sampler to nodes of one texture, and both start at the placeholder. */
function unmergedLayers(): TextureNode {
  const node = texture(NO_LAYERS()) as TextureNode;
  node.mergeable = false;
  return node;
}

export function bindLightmapTextures(
  textures: ReadonlyMap<string, TextureNode>,
  drawn?: LightmapTextures
): void {
  const lightmap = textures.get(`${LIGHTMAP_TEXTURES}[0]`);
  if (lightmap) lightmap.value = drawn?.lightmap ?? NO_LAYERS();
  const shadowmask = textures.get(`${LIGHTMAP_TEXTURES}[${MAX_LIGHTMAPS}]`);
  if (shadowmask) shadowmask.value = drawn?.shadowmask ?? NO_LAYERS();
}

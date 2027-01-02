import * as THREE from 'three';
import type { DrawScope } from '../../pipeline/drawScope.js';
import { StatePerRender } from '../../pipeline/statePerRender.js';
import {
  DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS,
  DIRECTIONAL_SHADOW_SIZE_DEFAULT,
} from '../../../godot/rendering/lights/directionalShadow.js';
import { createShadowAtlas } from '../filter/atlasTarget.js';
import { nextPowerOfTwo } from '../../../godot/math/powerOfTwo.js';
import type { StoredDepthRead } from '../../spatial/shadowAtlasDepth.js';

/**
 * The atlas in Godot's default depth bits, which the raw depth in its colour also holds.
 * @notPerFrame created once for each nesting depth and reused on subsequent draws
 */
function createAtlas(): THREE.WebGLRenderTarget {
  const atlas = createShadowAtlas({
    name: 'DirectionalShadowAtlas',
    size: DIRECTIONAL_SHADOW_SIZE_DEFAULT,
    type: DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS === 16 ? THREE.UnsignedShortType : THREE.UnsignedIntType,
    // Godot compares `GREATER` on its reversed depth (`scene_shader_forward_clustered.cpp:1000`).
    compare: THREE.LessCompare,
  });
  // A translated lit surface samples the colour filtered, as Godot samples its depth.
  atlas.texture.minFilter = THREE.LinearFilter;
  atlas.texture.magFilter = THREE.LinearFilter;
  return atlas;
}

// Suns of one view share a target. A render inside a caster hook needs its own until colour has drawn.
const primary = createAtlas();
let atlas = primary;
const nested: THREE.WebGLRenderTarget[] = [];

// Written only by `holdDirectionalShadowAtlas` and `releaseDirectionalShadowAtlas`. Empty frees the GPU.
const holders = new Set<THREE.LightShadow>();

/** @perFrame */
export function directionalShadowAtlasSide(): number {
  return atlas.width;
}

/** Rounds `side` up to a power of two. A new side frees the atlas, which three builds at its next draw. */
export function sizeDirectionalShadowAtlas(side: number): void {
  // A side under 1 rounds to 0, and an infinite side to an infinite one: three can draw into neither.
  if (!(side >= 1 && Number.isFinite(side))) {
    throw new RangeError(`expected a finite directional shadow size of 1 or more, got ${side}`);
  }
  // light_storage.cpp:2556
  const rounded = nextPowerOfTwo(side);
  atlas.setSize(rounded, rounded);
}

/**
 * The depth texture every lit program samples.
 * @perFrame
 */
export function directionalShadowAtlasDepth(): THREE.DepthTexture {
  return atlas.depthTexture!;
}

/**
 * The colour every lit program reads the raw depth from.
 * @perFrame
 */
export function directionalShadowAtlasColour(): THREE.Texture {
  return atlas.texture;
}

/**
 * Gives the colour the format of `read`. A change frees the atlas, which three builds at its next draw.
 * @perFrame
 */
export function formatDirectionalShadowColour(read: StoredDepthRead): void {
  const colour = atlas.texture;
  const formatAndType = read === 'float' ? FLOAT_COLOUR : BYTE_COLOUR;
  const format = formatAndType[0];
  const type = formatAndType[1];
  if (colour.format === format && colour.type === type) return;
  colour.format = format;
  colour.type = type;
  atlas.dispose();
}

/** The float colour costs four bytes per texel against two: 32 MB more at Godot's default size. */
const FLOAT_COLOUR = [THREE.RedFormat, THREE.FloatType] as const;
const BYTE_COLOUR = [THREE.RGFormat, THREE.UnsignedByteType] as const;

class DirectionalMaps implements DrawScope {
  private readonly scopes = new StatePerRender(() => ({ parent: null as THREE.WebGLRenderTarget | null }));
  private depth = 0;
  private views = 0;

  /** @perFrame */
  leaveDraw(): void {
    this.depth++;
    this.scopes.enter();
  }

  /** Three's light, the fog and each lit material must read the same target.
   * @perFrame
   */
  forView(): THREE.WebGLRenderTarget {
    if (!this.depth) return atlas;
    const scope = this.scopes.now();
    if (scope.parent) return atlas;
    scope.parent = atlas;
    const index = this.views++;
    if (index) {
      const next = (nested[index - 1] ??= createAtlas());
      next.setSize(atlas.width, atlas.height);
      const format = atlas.texture.type === THREE.FloatType ? 'float' : 'sampled';
      bindAtlas(next);
      formatDirectionalShadowColour(format);
    }
    return atlas;
  }

  /** @perFrame */
  returnToDraw(): void {
    this.depth--;
    const scope = this.scopes.leave();
    if (!scope?.parent) return;
    this.views--;
    if (atlas !== scope.parent) bindAtlas(scope.parent);
    scope.parent = null;
  }
}

/** @perFrame */
function bindAtlas(target: THREE.WebGLRenderTarget): void {
  atlas = target;
  holders.forEach(assignCurrent);
}

/** @perFrame */
function assignCurrent(shadow: THREE.LightShadow): void {
  shadow.map = atlas;
}

export const directionalMaps = new DirectionalMaps();

/** The atlas, which `shadow` draws its share into until it lets go. */
export function holdDirectionalShadowAtlas(shadow: THREE.LightShadow): THREE.WebGLRenderTarget {
  holders.add(shadow);
  return atlas;
}

/** Lets go of the atlas for `shadow`. The last holder frees its GPU memory. */
export function releaseDirectionalShadowAtlas(shadow: THREE.LightShadow): void {
  if (!holders.delete(shadow) || holders.size > 0) return;
  primary.dispose();
  for (let i = 0; i < nested.length; i++) nested[i]!.dispose();
}

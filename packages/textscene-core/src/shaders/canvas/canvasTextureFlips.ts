import type * as THREE from 'three';
import { bitAnd, notEqual } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { tsl, unsignedNode } from '../language/compositeParts.js';
import { readFlipFrom } from '../language/readAsStored.js';
import type { TemplateUniforms } from '../template/templateUniforms.js';

/** Godot's unused `Params.pad0` (canvas_uniforms_inc.glsl:55), so no draw binds a uniform for a flip. */
export const FLIP_WORD = 'params.pad0';

/** The textures a batch binds: the bit of each in the flip word is its index. */
const FLIPPED_TEXTURES = ['color_texture', 'normal_texture', 'specular_texture', 'atlas_texture'] as const;

/** The textures a batch binds, by template name: a batch with no light binds no atlas. */
export type FlippedTextures = Readonly<Record<Exclude<FlippedTexture, 'atlas_texture'>, THREE.Texture>> & {
  readonly atlas_texture?: THREE.Texture;
};

type FlippedTexture = (typeof FLIPPED_TEXTURES)[number];

/** three's test for a texture WebGL stores bottom-up (r187 `TextureNode.js:422`). */
const isStoredBottomUp = (texture: THREE.Texture) =>
  (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap && texture.flipY) ||
  texture.isRenderTargetTexture ||
  (texture as { isFramebufferTexture?: boolean }).isFramebufferTexture === true ||
  (texture as { isDepthTexture?: boolean }).isDepthTexture === true;

/** The flip word of the textures a batch binds. */
export function flipWordOf(bound: FlippedTextures): number {
  let word = 0;
  for (let index = 0; index < FLIPPED_TEXTURES.length; index++) {
    const texture = bound[FLIPPED_TEXTURES[index]!];
    if (texture && isStoredBottomUp(texture)) word |= 1 << index;
  }
  return word;
}

/** Each template texture a batch binds reads its flip from the draw's words. */
export function readFlipsFromParams(
  textures: ReadonlyMap<string, TextureNode>,
  uniforms: TemplateUniforms
): void {
  const word = uniforms.uniformOf(FLIP_WORD, 'uint');
  FLIPPED_TEXTURES.forEach((name, index) => {
    const node = textures.get(name);
    if (node) readFlipFrom(node, tsl(notEqual)(tsl(bitAnd)(word, unsignedNode(1 << index)), unsignedNode(0)));
  });
}

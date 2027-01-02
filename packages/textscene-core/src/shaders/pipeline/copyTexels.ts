import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** Where a copy lands in its target: a mip level, an array layer, and a texel offset in it. */
export interface CopyPlace {
  readonly level?: number;
  readonly layer?: number;
  readonly x?: number;
  readonly y?: number;
}

// three replaces its state on context restore. A framebuffer left over from the old context is invalid.
const copyStateOf = perObject((_state: THREE.WebGLState) => ({
  readFramebuffer: null as WebGLFramebuffer | null,
}));

const WHOLE_TARGET: CopyPlace = {};

/**
 * Not three's `copyTextureToTexture`, which reads GL state back, and each read waits for queued commands.
 *
 * @perFrame
 * @canonical Copy a render target's texels into a level or layer of another target, without a stall
 */
export function copyTexels(
  renderer: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget,
  { level = 0, layer, x = 0, y = 0 }: CopyPlace = WHOLE_TARGET
): void {
  // A copy into a target no draw has bound yet finds no storage.
  renderer.initRenderTarget(target);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { state } = renderer;
  const { width, height } = source.image as { width: number; height: number };
  const copy = copyStateOf(state);
  state.bindFramebuffer(gl.READ_FRAMEBUFFER, (copy.readFramebuffer ??= gl.createFramebuffer()));
  gl.framebufferTexture2D(
    gl.READ_FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    storageOf(renderer, source),
    0
  );
  if (layer === undefined) {
    state.bindTexture(gl.TEXTURE_2D, storageOf(renderer, target.texture), gl.TEXTURE0);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, level, x, y, 0, 0, width, height);
  } else {
    state.bindTexture(gl.TEXTURE_2D_ARRAY, storageOf(renderer, target.texture), gl.TEXTURE0);
    gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, x, y, layer, 0, 0, width, height);
  }
  state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
}

/** @perFrame */
function storageOf(renderer: THREE.WebGLRenderer, texture: THREE.Texture): WebGLTexture {
  return (renderer.properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture;
}

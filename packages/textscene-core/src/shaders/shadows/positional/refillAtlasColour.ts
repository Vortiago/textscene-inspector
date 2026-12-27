import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { DepthCopy } from '../../template/compute/depthCopy.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { atlasColourOf } from '../../spatial/shadowAtlasDepth.js';
import { drawWithUncomparedDepth } from '../filter/uncomparedDepth.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';

const copyFor = perObject(() => new DepthCopy((depth) => atlasColourOf('bytes', depth)));
const depthsOf = perObject((depth: THREE.DepthTexture) => [depth]);

/**
 * scene_forward_lights_inc.glsl:858-863
 * @perFrame
 */
export function refillAtlasColour(renderer: THREE.WebGLRenderer, area: THREE.Box2): void {
  const atlas = positionalShadowAtlas();
  const { x, y, z, w } = atlas.scissor;
  const { min, max } = area;
  atlas.scissor.set(min.x, min.y, max.x - min.x + 1, max.y - min.y + 1);
  try {
    drawOffscreen(renderer, refill, renderer);
  } finally {
    atlas.scissor.set(x, y, z, w);
    if (renderer.getRenderTarget() === atlas) renderer.state.scissor(atlas.scissor);
  }
}

/** @perFrame */
function refill(renderer: THREE.WebGLRenderer): void {
  const atlas = positionalShadowAtlas();
  const depth = atlas.depthTexture!;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { x, y, z, w } = atlas.viewport;
  const { scissorTest } = atlas;
  const { autoReset } = renderer.info;
  renderer.info.autoReset = false;
  atlas.viewport.set(0, 0, atlas.width, atlas.height);
  atlas.scissorTest = true;
  try {
    renderer.setRenderTarget(atlas);
    const { __webglTexture } = renderer.properties.get(depth) as { __webglTexture: WebGLTexture };
    // A draw cannot sample an attachment of its own framebuffer, even with depth writes off.
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
    try {
      drawWithUncomparedDepth(renderer, depthsOf(depth), copy, renderer);
    } finally {
      renderer.setRenderTarget(atlas);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, __webglTexture, 0);
    }
  } finally {
    atlas.viewport.set(x, y, z, w);
    atlas.scissorTest = scissorTest;
    renderer.info.autoReset = autoReset;
  }
}

/** @perFrame */
function copy(renderer: THREE.WebGLRenderer): void {
  const atlas = positionalShadowAtlas();
  copyFor(renderer).draw(renderer, atlas.depthTexture!, atlas);
}

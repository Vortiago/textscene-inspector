import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** three r187 `WebGLRenderer.js:2943`, which its types leave out. */
interface ExternalFramebuffers {
  setRenderTargetFramebuffer(target: THREE.WebGLRenderTarget, framebuffer: WebGLFramebuffer): void;
}

/** Each array target's layered targets by level and layers, built on its first draw. */
const layeredTargetsOf = perObject(() => new Map<string, THREE.WebGLRenderTarget>());

/** Colour `k` is layer `layers[k]` of `target`: three attaches one layer per target, so this one is ours. */
export function layeredTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  level: number,
  layers: readonly number[]
): THREE.WebGLRenderTarget {
  const held = layeredTargetsOf(target);
  const key = `${level}:${layers.join(',')}`;
  let layered = held.get(key);
  if (!layered) {
    layered = attachedLayers(renderer, target, level, layers);
    held.set(key, layered);
    if (held.size === 1) target.addEventListener('dispose', () => disposeLayered(renderer, held));
  }
  return layered;
}

function attachedLayers(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  level: number,
  layers: readonly number[]
): THREE.WebGLRenderTarget {
  // The layers' storage must exist before a framebuffer can name it.
  renderer.initRenderTarget(target);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const storage = (renderer.properties.get(target.texture) as { __webglTexture: WebGLTexture })
    .__webglTexture;
  const framebuffer = gl.createFramebuffer();
  renderer.state.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const attachments = layers.map((layer, index) => {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, storage, level, layer);
    return gl.COLOR_ATTACHMENT0 + index;
  });
  gl.drawBuffers(attachments);
  renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
  const [width, height] = [Math.max(1, target.width >> level), Math.max(1, target.height >> level)];
  const layered = new THREE.WebGLRenderTarget(width, height, {
    count: layers.length,
    depthBuffer: false,
    generateMipmaps: false,
  });
  (renderer as unknown as ExternalFramebuffers).setRenderTargetFramebuffer(layered, framebuffer);
  return layered;
}

function disposeLayered(renderer: THREE.WebGLRenderer, held: Map<string, THREE.WebGLRenderTarget>): void {
  const gl = renderer.getContext();
  for (const layered of held.values()) {
    gl.deleteFramebuffer(
      (renderer.properties.get(layered) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer
    );
    renderer.properties.remove(layered);
  }
  held.clear();
}

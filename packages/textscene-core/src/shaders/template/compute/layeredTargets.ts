import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** three r187 `WebGLRenderer.js:2943`, which its types leave out. */
interface ExternalFramebuffers {
  setRenderTargetFramebuffer(target: THREE.WebGLRenderTarget, framebuffer: WebGLFramebuffer): void;
}

type Layered = Map<readonly number[], Map<number, THREE.WebGLRenderTarget>>;

/** Each array target's layered targets by layers and level, built on its first draw. */
const layeredTargetsOf = perObject((_target: THREE.WebGLRenderTarget): Layered => new Map());

/**
 * Colour `k` is layer `layers[k]` of `target`, keyed by the identity of `layers`, which the caller keeps.
 * @perFrame
 */
export function layeredTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  level: number,
  layers: readonly number[]
): THREE.WebGLRenderTarget {
  const held = layeredTargetsOf(target);
  return held.get(layers)?.get(level) ?? newLayered(renderer, target, level, layers, held);
}

/** @notPerFrame a target's layers at a level are attached once, at their first draw */
function newLayered(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  level: number,
  layers: readonly number[],
  held: Layered
): THREE.WebGLRenderTarget {
  const layered = attachedLayers(renderer, target, level, layers);
  if (held.size === 0) target.addEventListener('dispose', () => disposeLayered(renderer, held));
  let byLevel = held.get(layers);
  if (!byLevel) held.set(layers, (byLevel = new Map()));
  byLevel.set(level, layered);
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

function disposeLayered(renderer: THREE.WebGLRenderer, held: Layered): void {
  const gl = renderer.getContext();
  for (const byLevel of held.values()) {
    for (const layered of byLevel.values()) {
      // eslint-disable-next-line no-restricted-syntax -- a restore replaces the properties, so this is never a lost one's
      gl.deleteFramebuffer(
        (renderer.properties.get(layered) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer
      );
      renderer.properties.remove(layered);
    }
  }
  held.clear();
}

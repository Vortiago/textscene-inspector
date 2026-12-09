import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** The framebuffer three drew the opaque list into, and whether its pixels hold several samples. */
export interface FrameSource {
  readonly framebuffer: WebGLFramebuffer | null;
  readonly isMultisampled: boolean;
}

/** three's framebuffers of a target (`WebGLTextures.js` `setupRenderTarget`). */
interface TargetFramebuffers {
  readonly __webglFramebuffer?: WebGLFramebuffer;
  readonly __webglMultisampledFramebuffer?: WebGLFramebuffer;
}

/** Written only by `frameSourceOf`, in place: one for each renderer, so a read makes no garbage. */
const sourceOf = perObject((_renderer: THREE.WebGLRenderer) => ({
  framebuffer: null as WebGLFramebuffer | null,
  isMultisampled: false,
}));

/** Read once: a canvas keeps the samples it was made with. */
const isCanvasMultisampled = perObject(
  (renderer: THREE.WebGLRenderer) => renderer.getContext().getContextAttributes()?.antialias === true
);

/**
 * The framebuffer three's opaque list draws into, read from three's record: it holds until the next call.
 * @perFrame
 */
export function frameSourceOf(renderer: THREE.WebGLRenderer): FrameSource {
  const source = sourceOf(renderer);
  const target = renderer.getRenderTarget();
  if (!target) {
    source.framebuffer = null;
    source.isMultisampled = isCanvasMultisampled(renderer);
    return source;
  }
  source.isMultisampled = target.samples > 0;
  source.framebuffer = framebufferOf(renderer, target);
  return source;
}

/**
 * The framebuffer three draws `target` through: its sampled one where it has samples.
 * @perFrame
 */
function framebufferOf(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): WebGLFramebuffer {
  const framebuffers = renderer.properties.get(target) as TargetFramebuffers;
  return (framebuffers.__webglMultisampledFramebuffer ?? framebuffers.__webglFramebuffer)!;
}

/** Copies `mask` of `source` into `target`, resolving its samples. Returns `target`'s framebuffer. */
export function blit(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number
): WebGLFramebuffer {
  return blitRows(renderer, source, target, mask, [0, target.height]);
}

/** Copies `mask` of the single-sampled `source` into `target`, its first row last. */
export function blitFlipped(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number
): void {
  blitRows(renderer, source, target, mask, [target.height, 0]);
}

function blitRows(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number,
  [targetY0, targetY1]: readonly [number, number]
): WebGLFramebuffer {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { width, height } = target;
  renderer.setRenderTarget(target);
  const drawn = framebufferOf(renderer, target);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  gl.blitFramebuffer(0, 0, width, height, 0, targetY0, width, targetY1, mask, gl.NEAREST);
  // three tracks only the draw binding, so the read binding goes back to the target it bound.
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn);
  return drawn;
}

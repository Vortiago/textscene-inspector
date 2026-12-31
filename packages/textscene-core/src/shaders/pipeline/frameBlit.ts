import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** The framebuffer three drew the opaque list into, and whether its pixels hold several samples. */
export interface FrameSource {
  readonly framebuffer: WebGLFramebuffer | null;
  readonly isMultisampled: boolean;
}

/** three's framebuffers of a target: one per cube face, then one per mip level when mipmapped. */
type Framebuffers = WebGLFramebuffer | readonly Framebuffers[];

/** three's record of a target's framebuffers (`WebGLTextures.js` `setupRenderTarget`). */
interface TargetFramebuffers {
  readonly __webglFramebuffer: Framebuffers;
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
 * The framebuffer three draws `target` through, as `WebGLRenderer.setRenderTarget` picks it.
 * @perFrame
 */
export function framebufferOf(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  level?: number,
  cubeFace?: number
): WebGLFramebuffer {
  const framebuffers = renderer.properties.get(target) as TargetFramebuffers;
  const drawn = framebuffers.__webglFramebuffer;
  const face = (target as THREE.WebGLCubeRenderTarget).isWebGLCubeRenderTarget
    ? (drawn as readonly Framebuffers[])[cubeFace ?? renderer.getActiveCubeFace()]!
    : (framebuffers.__webglMultisampledFramebuffer ?? drawn);
  return isLevelled(face) ? face[level ?? renderer.getActiveMipmapLevel()]! : face;
}

const isLevelled = (framebuffers: Framebuffers): framebuffers is readonly WebGLFramebuffer[] =>
  Array.isArray(framebuffers);

/**
 * Copies `mask` of `source` into `target`, resolving its samples. Returns `target`'s framebuffer.
 * @perFrame
 */
export function blit(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number,
  regions?: readonly THREE.Box2[] | null
): WebGLFramebuffer {
  return blitRows(renderer, source, target, mask, 0, target.height, regions);
}

/**
 * Copies `mask` of the single-sampled `source` into `target`, its first row last.
 * @perFrame
 */
export function blitFlipped(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number
): void {
  blitRows(renderer, source, target, mask, target.height, 0);
}

/** @perFrame */
function blitRows(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number,
  targetY0: number,
  targetY1: number,
  regions?: readonly THREE.Box2[] | null
): WebGLFramebuffer {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { width, height } = target;
  renderer.setRenderTarget(target);
  const drawn = framebufferOf(renderer, target);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  if (regions) {
    for (let i = 0; i < regions.length; i++) {
      const { min, max } = regions[i]!;
      gl.blitFramebuffer(min.x, min.y, max.x, max.y, min.x, min.y, max.x, max.y, mask, gl.NEAREST);
    }
  } else gl.blitFramebuffer(0, 0, width, height, 0, targetY0, width, targetY1, mask, gl.NEAREST);
  // three tracks only the draw binding, so the read binding goes back to the target it bound.
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn);
  return drawn;
}

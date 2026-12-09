import type * as THREE from 'three';

/** The framebuffer three drew the opaque list into, and whether its pixels hold several samples. */
export interface FrameSource {
  readonly framebuffer: WebGLFramebuffer | null;
  readonly isMultisampled: boolean;
}

/**
 * The framebuffer bound for drawing, read while three's opaque list still draws into it.
 * @perFrame
 */
export function frameSourceOf(gl: WebGL2RenderingContext): FrameSource {
  return {
    framebuffer: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
    isMultisampled: (gl.getParameter(gl.SAMPLES) as number) > 0,
  };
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
  const drawn = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  gl.blitFramebuffer(0, 0, width, height, 0, targetY0, width, targetY1, mask, gl.NEAREST);
  // three tracks only the draw binding, so the read binding goes back to the target it bound.
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn);
  return drawn;
}

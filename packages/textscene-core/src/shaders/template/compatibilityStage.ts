import { Fn, pointUV, screenCoordinate, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Vec4 } from '../tslTypes.js';
import type { ClipStep } from './vulkanStage.js';

/** The clip position as GL's, flipped with depth reversed (projection.cpp:801); `godotClip` keeps Godot's. */
export function glClipFromCompatibility(position: Node, godotClip: Vec4, step?: ClipStep | null): Node {
  return Fn(() => {
    const clip = (position as unknown as Vec4).toVar();
    step?.(clip as unknown as Vec4);
    godotClip.assign(clip);
    return vec4(clip.x, clip.y.negate(), clip.z.negate(), clip.w);
  })() as unknown as Node;
}

/** Godot's `gl_FragCoord`: the pixel from the top row, its reversed window depth and 1 / w. */
export function compatibilityFragCoord(clip: Vec4): Node {
  const windowDepth = clip.z.div(clip.w).mul(0.5).add(0.5);
  return vec4(screenCoordinate, windowDepth, clip.w.reciprocal()) as unknown as Node;
}

/** Godot's `gl_PointCoord`, from the bottom row of the image as its upside-down target puts it. */
export function compatibilityPointCoord(): Node {
  return pointUV as unknown as Node;
}

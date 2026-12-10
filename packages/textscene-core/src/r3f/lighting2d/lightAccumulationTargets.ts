/**
 * The offscreen targets the 2D light pass accumulates `S` into, and their lifetime: one per item
 * light list, whose attachments hold its buffers (`ListAttachments`), and one layered target for the
 * lights of a list kept apart. `lightPassContext.ts` says what each holds.
 */

import * as THREE from 'three';
import { createAccumulationTarget, type TargetShape } from '../offscreen/targets';

/**
 * 32-bit float, as the canvas shader sums its lights (canvas.glsl:727-760): unclamped, and no
 * half-float conversion, which lavapipe truncates. WebGL2 blends into a float attachment only with
 * `EXT_float_blend` and filters one only with `OES_texture_float_linear`, both absent on some
 * mobile GPUs, so those keep a half float.
 */
export function accumulatorType(gl: THREE.WebGLRenderer): THREE.TextureDataType {
  const canBlendAndFilter =
    gl.extensions.has('EXT_float_blend') && gl.extensions.has('OES_texture_float_linear');
  return canBlendAndFilter ? THREE.FloatType : THREE.HalfFloatType;
}

/** A target's shape as one key: no id holds a tab. */
const shapeKey = (id: string, { attachments, layers }: TargetShape) => `${id}\t${attachments}\t${layers}`;

/** The pass binds every item to its new list in the frame it plans, so a dropped target goes at once. */
export class AccumulationTargets {
  private kept = new Map<string, THREE.WebGLRenderTarget>();

  constructor(private readonly type: THREE.TextureDataType) {}

  /** One target per id of `shapes`, a kept one where its shape stands. */
  update(shapes: ReadonlyMap<string, TargetShape>): ReadonlyMap<string, THREE.WebGLRenderTarget> {
    const kept = new Map<string, THREE.WebGLRenderTarget>();
    const targets = new Map<string, THREE.WebGLRenderTarget>();
    for (const [id, shape] of shapes) {
      const key = shapeKey(id, shape);
      const target = this.kept.get(key) ?? createAccumulationTarget(this.type, shape);
      this.kept.delete(key);
      kept.set(key, target);
      targets.set(id, target);
    }
    for (const dropped of this.kept.values()) dropped.dispose();
    this.kept = kept;
    return targets;
  }

  dispose(): void {
    for (const target of this.kept.values()) target.dispose();
    this.kept.clear();
  }
}

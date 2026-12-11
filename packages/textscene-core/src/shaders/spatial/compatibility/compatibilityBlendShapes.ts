import { Fn, If, Loop, abs, clamp, float, int, normalize, round, select } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { GLES3_ZERO_WEIGHT, SNORM16_MAX } from '../../../godot/rendering/blendShapeBuffer.js';
import type { Float, Vec3 } from '../../tslTypes.js';
import { shapeCountOf, shapeNormalAt, weightAt, type NormalBlend } from '../blendShapeVertex.js';

/** GLES3 snorm-clamps the running normal each pass (`mesh_storage.cpp:1390-1480`, `skeleton.glsl:187`). */
export const gles3BlendedNormal: NormalBlend = (blend, normal) =>
  Fn(() => {
    const count = shapeCountOf(blend);
    const shapes = float(count as never) as unknown as Float;
    const baseWeight = float(1).toVar();
    Loop({ start: int(0), end: count as never, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      baseWeight.subAssign(weightAt(blend, i));
    });
    const held = snorm(normal.mul(baseWeight).div(shapes) as unknown as Vec3).toVar() as unknown as Vec3;
    const last = int(count as never).sub(1) as unknown as Node;
    Loop({ start: int(0), end: last as never, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const weight = weightAt(blend, i);
      If(abs(weight).greaterThan(GLES3_ZERO_WEIGHT), () => {
        (held as never as { assign(value: Node): void }).assign(
          snorm(added(held, shapes, shapeNormalAt(blend, i), weight).div(shapes) as unknown as Vec3) as never
        );
      });
    });
    const blended = normalize(added(held, shapes, shapeNormalAt(blend, last), weightAt(blend, last)));
    return select(int(count as never).greaterThan(0), blended, normal);
  })() as unknown as Vec3;

/** `vec2_to_vec4(in_normal).xyz * blend_shape_count` plus the shape's normal by its weight. */
function added(held: Vec3, shapes: Float, shapeNormal: Vec3, weight: Float): Vec3 {
  return held.mul(shapes).add(shapeNormal.mul(weight)) as unknown as Vec3;
}

/** `packSnorm2x16` read back. */
function snorm(value: Vec3): Vec3 {
  return round(clamp(value, -1, 1).mul(SNORM16_MAX)).div(SNORM16_MAX) as unknown as Vec3;
}

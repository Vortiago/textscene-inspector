import { abs, clamp, float, floor, max, normalize, select, sign, step, vec2, vec3, vec4 } from 'three/tsl';
import type { Float, Vec2, Vec3, Vec4 } from '../tslTypes.js';

/** The largest value of a lane of 16 unsigned normalised bits. */
const UNORM16_MAX = 65535;

/** The normal, the tangent and the binormal sign that a vertex's four 16-bit lanes hold. */
export interface AxisTangent {
  readonly normal: Vec3;
  readonly tangent: Vec3;
  readonly binormalSign: Float;
}

/** `decode_uint_oct_to_norm` and `decode_uint_oct_to_tang` of the lanes (`skeleton.glsl:191-198`). */
export function decodedAxisTangent(lanes: Vec4): AxisTangent {
  const signed = lanes.mul(2).sub(1);
  const tangentY = signed.w;
  return {
    normal: octahedronDecode(signed.xy as unknown as Vec2),
    tangent: octahedronDecode(vec2(signed.z, abs(tangentY).mul(2).sub(1)) as unknown as Vec2),
    binormalSign: sign(tangentY) as unknown as Float,
  };
}

/** The lanes stored again, as `skeleton.glsl:266-274` writes them. */
export function encodedAxisTangent({ normal, tangent, binormalSign }: AxisTangent): Vec4 {
  const normalLanes = octahedronEncode(normal);
  const tangentLanes = tangentEncode(tangent, binormalSign);
  return vec4(stored(normalLanes), stored(tangentLanes)) as unknown as Vec4;
}

/** `oct_to_vec3` (`skeleton.glsl:71-76`). */
function octahedronDecode(oct: Vec2): Vec3 {
  const z = float(1).sub(abs(oct.x)).sub(abs(oct.y));
  const fold = max(z.negate(), 0);
  return normalize(vec3(oct.add(fold.mul(sign(oct).negate())), z)) as unknown as Vec3;
}

/** `vec3_to_oct` (`skeleton.glsl:101-105`). */
function octahedronEncode(axis: Vec3): Vec2 {
  const e = axis.div(abs(axis.x).add(abs(axis.y)).add(abs(axis.z)));
  const signNotZero = step(0, e.xy).mul(2).sub(1);
  const folded = vec2(1).sub(abs(e.yx)).mul(signNotZero);
  return select(e.z.greaterThanEqual(0), e.xy, folded).mul(0.5).add(0.5) as unknown as Vec2;
}

/** `encode_tang_to_uint_oct` before it packs (`skeleton.glsl:111-124`). */
function tangentEncode(tangent: Vec3, binormalSign: Float): Vec2 {
  const oct = octahedronEncode(tangent);
  const halved = oct.y.mul(0.5).add(0.5);
  const y = select(binormalSign.greaterThanEqual(0), halved, float(1).sub(halved)) as unknown as Float;
  // (0, 1) decodes as (1, 1), and the scene pass reads (0, 1) as a compressed surface's lanes.
  const x = select(oct.x.equal(0).and(y.equal(1)), float(1), oct.x) as unknown as Float;
  return vec2(x, y) as unknown as Vec2;
}

/** `vec2_to_uint` read back: 16 unsigned normalised bits a lane (`skeleton.glsl:96-99`). */
function stored(lanes: Vec2): Vec2 {
  return clamp(floor(lanes.mul(UNORM16_MAX)), 0, UNORM16_MAX).div(UNORM16_MAX) as unknown as Vec2;
}

import {
  abs,
  attribute,
  clamp,
  dot,
  float,
  floor,
  int,
  max,
  normalize,
  select,
  sign,
  step,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { ArrayValue } from '../language/emitValue.js';
import type { BlockMember } from '../template/blockReader.js';
import { BONE_ROWS } from './skeletonWords.js';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { Float, Vec2, Vec3, Vec4 } from '../tslTypes.js';

/** The buffer of each draw's bones and the skin's flags, as `SkeletonData` and `Params` name them. */
export const SKELETON_DATA = 'bone_transforms';

/** `has_normal` (`skeleton.glsl:40`) as 1 or 0, then three rows a bone (`skeleton.glsl:30-33`). */
const SKELETON_MEMBERS: readonly BlockMember[] = [
  { name: 'has_normal', type: 'float' },
  { name: 'data', type: 'vec4', isRuntimeSized: true },
];

/** The largest value of a lane of 16 unsigned normalised bits. */
const UNORM16_MAX = 65535;

const BONE_LANES = ['x', 'y', 'z', 'w'] as const;

/** Skins the vertex attributes as `skeleton.glsl:166-260`, in the vertex stage: WebGL 2 has no compute. */
export function skinnedInputs<V>(buffers: TemplateBuffers, inputs: ReadonlyMap<string, V>): Map<string, V> {
  const skeleton = buffers.added(SKELETON_DATA, SKELETON_MEMBERS, 'std430');
  const rows = skinRows(skeleton.members.get('data') as ArrayValue);
  const skinned = new Map(inputs);
  const vertexAngle = inputs.get('vertex_angle_attrib') as unknown as Vec4 | undefined;
  if (vertexAngle)
    skinned.set(
      'vertex_angle_attrib',
      vec4(skinnedPoint(rows, vertexAngle.xyz as never), vertexAngle.w) as never
    );
  const axisTangent = inputs.get('axis_tangent_attrib') as unknown as Vec4 | undefined;
  if (axisTangent) {
    const hasNormal = (skeleton.members.get('has_normal') as unknown as Float).greaterThan(0.5);
    skinned.set(
      'axis_tangent_attrib',
      select(hasNormal, skinnedAxisTangent(rows, axisTangent), axisTangent) as never
    );
  }
  return skinned;
}

/** The weighted sum of the vertex's four bones as three rows (`skeleton.glsl:224-249`). */
function skinRows(bones: ArrayValue): Vec4[] {
  const indices = attribute('skinIndex', 'vec4') as unknown as Vec4;
  const weights = attribute('skinWeight', 'vec4') as unknown as Vec4;
  const rows: Vec4[] = [];
  for (let row = 0; row < BONE_ROWS; row++) {
    const weighted = BONE_LANES.map((lane) => {
      const first = int(indices[lane]).mul(BONE_ROWS).add(row);
      return (bones.element(first as unknown as Node) as unknown as Vec4).mul(weights[lane]);
    });
    rows.push(weighted.reduce((sum, term) => sum.add(term)) as Vec4);
  }
  return rows;
}

/** `vec4(vertex, 1.0) * m` (`skeleton.glsl:252`). */
function skinnedPoint(rows: readonly Vec4[], point: Vec3): Vec3 {
  const widened = vec4(point, 1);
  return vec3(...(rows.map((row) => dot(widened, row)) as [Float, Float, Float])) as unknown as Vec3;
}

/** `normalize((vec4(axis, 0.0) * m).xyz)` (`skeleton.glsl:253-254`). */
function skinnedAxis(rows: readonly Vec4[], axis: Vec3): Vec3 {
  return normalize(
    vec3(...(rows.map((row) => dot(axis, row.xyz)) as [Float, Float, Float]))
  ) as unknown as Vec3;
}

/** The normal and tangent lanes skinned and stored again (`skeleton.glsl:191-198`, `:266-274`). */
function skinnedAxisTangent(rows: readonly Vec4[], lanes: Vec4): Vec4 {
  const signed = lanes.mul(2).sub(1);
  const normal = octahedronDecode(signed.xy as unknown as Vec2);
  const tangentY = signed.w;
  const tangent = octahedronDecode(vec2(signed.z, abs(tangentY).mul(2).sub(1)) as unknown as Vec2);
  const normalLanes = octahedronEncode(skinnedAxis(rows, normal));
  const tangentLanes = tangentEncode(skinnedAxis(rows, tangent), sign(tangentY) as unknown as Float);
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

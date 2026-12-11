import { Fn, If, select, vec3, vec4 } from 'three/tsl';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { Vec3, Vec4 } from '../tslTypes.js';
import { decodedAxisTangent, encodedAxisTangent } from './axisTangentLanes.js';
import {
  blendOf,
  blendedAxis,
  blendedVertex,
  shapeNormalAt,
  shapeTangentAt,
  type AxisBlend,
  type Blend,
  type ShapeAxis,
} from './blendShapeVertex.js';
import { skinOf, skinnedAxis, skinnedPoint, type Skin } from './skinnedVertex.js';

/** What moves each vertex of a draw before its shader's vertex function. */
export interface VertexDeforms {
  /** Each draw is a `THREE.SkinnedMesh`, whose skeleton moves its vertices. */
  readonly skinned?: boolean;
  /** Each draw's surface holds blend shapes, which its weights mix in. */
  readonly blendShapes?: boolean;
}

/** The attributes blended, then skinned (`skeleton.glsl:185-274`), in the vertex stage. */
export function deformedInputs<V>(
  buffers: TemplateBuffers,
  inputs: ReadonlyMap<string, V>,
  { skinned, blendShapes }: VertexDeforms,
  axisBlend: AxisBlend = blendedAxis
): ReadonlyMap<string, V> {
  if (!skinned && !blendShapes) return inputs;
  const blend = blendShapes ? blendOf(buffers, inputs.get('gl_VertexIndex') as never) : null;
  const skin = skinned ? skinOf(buffers) : null;
  const deformed = new Map(inputs);
  const vertexAngle = inputs.get('vertex_angle_attrib') as unknown as Vec4 | undefined;
  if (vertexAngle)
    deformed.set(
      'vertex_angle_attrib',
      vec4(deformedPoint(vertexAngle.xyz as unknown as Vec3, blend, skin), vertexAngle.w) as never
    );
  const lanes = inputs.get('axis_tangent_attrib') as unknown as Vec4 | undefined;
  if (lanes) {
    const hasNormal = (blend ?? skin)!.hasNormal;
    deformed.set(
      'axis_tangent_attrib',
      select(hasNormal as never, deformedLanes(lanes, blend && { blend, axisBlend }, skin), lanes) as never
    );
  }
  return deformed;
}

function deformedPoint(point: Vec3, blend: Blend | null, skin: Skin | null): Vec3 {
  const blended = blend ? blendedVertex(blend, point) : point;
  return skin ? skinnedPoint(skin, blended) : blended;
}

function deformedLanes(
  lanes: Vec4,
  blending: { blend: Blend; axisBlend: AxisBlend } | null,
  skin: Skin | null
): Vec4 {
  const decoded = decodedAxisTangent(lanes);
  const blendAxis = (axis: Vec3, shapeAxis: ShapeAxis) =>
    blending ? blending.axisBlend(blending.blend, axis, shapeAxis) : axis;
  const normal = blendAxis(decoded.normal, shapeNormalAt);
  const tangent = blending ? whenTangents(blending.blend, decoded.tangent, blendAxis) : decoded.tangent;
  return encodedAxisTangent({
    normal: skin ? skinnedAxis(skin, normal) : normal,
    tangent: skin ? skinnedAxis(skin, tangent) : tangent,
    binormalSign: decoded.binormalSign,
  });
}

/** A surface without tangents keeps the made-up one its normal gives: its shapes hold none. */
function whenTangents(
  blend: Blend,
  tangent: Vec3,
  blendAxis: (axis: Vec3, shapeAxis: ShapeAxis) => Vec3
): Vec3 {
  return Fn(() => {
    const blended = vec3(tangent).toVar();
    If(blend.hasTangent as never, () => {
      blended.assign(blendAxis(tangent, shapeTangentAt));
    });
    return blended;
  })() as unknown as Vec3;
}

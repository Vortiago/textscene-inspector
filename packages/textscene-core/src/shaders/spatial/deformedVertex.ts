import { select, vec4 } from 'three/tsl';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { Vec3, Vec4 } from '../tslTypes.js';
import { decodedAxisTangent, encodedAxisTangent } from './axisTangentLanes.js';
import { blendOf, blendedNormal, blendedVertex, type Blend, type NormalBlend } from './blendShapeVertex.js';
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
  normalBlend: NormalBlend = blendedNormal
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
      select(hasNormal as never, deformedLanes(lanes, blend && { blend, normalBlend }, skin), lanes) as never
    );
  }
  return deformed;
}

function deformedPoint(point: Vec3, blend: Blend | null, skin: Skin | null): Vec3 {
  const blended = blend ? blendedVertex(blend, point) : point;
  return skin ? skinnedPoint(skin, blended) : blended;
}

/** The tangent keeps its lanes through a blend: three imports no shape tangents, so each is its base's. */
function deformedLanes(
  lanes: Vec4,
  blending: { blend: Blend; normalBlend: NormalBlend } | null,
  skin: Skin | null
): Vec4 {
  const decoded = decodedAxisTangent(lanes);
  const normal = blending ? blending.normalBlend(blending.blend, decoded.normal) : decoded.normal;
  return encodedAxisTangent({
    normal: skin ? skinnedAxis(skin, normal) : normal,
    tangent: skin ? skinnedAxis(skin, decoded.tangent) : decoded.tangent,
    binormalSign: decoded.binormalSign,
  });
}

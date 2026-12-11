import { attribute, dot, int, normalize, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { ArrayValue } from '../language/emitValue.js';
import { BONE_ROWS, SKELETON_MEMBERS } from '../../godot/rendering/skeletonBuffer.js';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { Float, Vec3, Vec4 } from '../tslTypes.js';

/** The buffer of each draw's bones and the skin's flags, as `SkeletonData` and `Params` name them. */
export const SKELETON_DATA = 'bone_transforms';

const BONE_LANES = ['x', 'y', 'z', 'w'] as const;

/** The template's bones and weights, which `withGodotAttributes` writes and an emulated point copies. */
export const SKIN_ATTRIBUTES = ['bone_attrib', 'weight_attrib'] as const;

/** What the skin of one vertex reads: its weighted bone rows, and whether the surface has normals. */
export interface Skin {
  readonly rows: readonly Vec4[];
  readonly hasNormal: Node;
}

/** The draw's skin, read in the vertex stage as `skeleton.glsl:224-249`: WebGL 2 has no compute. */
export function skinOf(buffers: TemplateBuffers): Skin {
  const skeleton = buffers.added(SKELETON_DATA, SKELETON_MEMBERS, 'std430');
  return {
    rows: skinRows(skeleton.members.get('data') as ArrayValue),
    hasNormal: (skeleton.members.get('has_normal') as unknown as Float).greaterThan(0.5) as unknown as Node,
  };
}

/** The weighted sum of the vertex's four bones as three rows (`skeleton.glsl:224-249`). */
function skinRows(bones: ArrayValue): Vec4[] {
  const [bonesName, weightsName] = SKIN_ATTRIBUTES;
  const indices = attribute(bonesName, 'uvec4') as unknown as Vec4;
  const weights = attribute(weightsName, 'vec4') as unknown as Vec4;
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
export function skinnedPoint({ rows }: Skin, point: Vec3): Vec3 {
  const widened = vec4(point, 1);
  return vec3(...(rows.map((row) => dot(widened, row)) as [Float, Float, Float])) as unknown as Vec3;
}

/** `normalize((vec4(axis, 0.0) * m).xyz)` (`skeleton.glsl:253-254`). */
export function skinnedAxis({ rows }: Skin, axis: Vec3): Vec3 {
  return normalize(
    vec3(...(rows.map((row) => dot(axis, row.xyz)) as [Float, Float, Float]))
  ) as unknown as Vec3;
}

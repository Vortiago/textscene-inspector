import { Fn, If, Loop, abs, float, int, normalize, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import {
  BLEND_SHAPE_MEMBERS,
  BLEND_SHAPE_MIN_WEIGHT,
  BLEND_SHAPE_WEIGHT_MEMBERS,
} from '../../godot/rendering/blendShapeBuffer.js';
import type { ArrayValue, StructValue } from '../language/emitValue.js';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { Float, Vec3, Vec4 } from '../tslTypes.js';

/** Each draw's weights and the surface's counts, as `BlendShapeWeights` and `Params` name them. */
export const BLEND_SHAPE_WEIGHTS = 'blend_shape_weights';

/** Each surface's shapes, a texture of their own that a draw binds, as `BlendShapeData` names them. */
export const BLEND_SHAPES = 'src_blend_shapes';

/** What the blend of one vertex reads: the weights, the shapes and the vertex's index in its surface. */
export interface Blend {
  readonly weights: StructValue;
  readonly shapes: ArrayValue;
  readonly vertexIndex: Node;
  readonly hasNormal: Node;
  readonly hasTangent: Node;
}

/** How a template mixes a vertex's normal or tangent, `axis`, with its shapes' `shapeAxis`. */
export type AxisBlend = (blend: Blend, axis: Vec3, shapeAxis: ShapeAxis) => Vec3;

/** A shape's normal or tangent at the blended vertex. */
export type ShapeAxis = (blend: Blend, shape: Node) => Vec3;

/** The draw's blend shapes, read in the vertex stage: WebGL 2 has no compute. */
export function blendOf(buffers: TemplateBuffers, vertexIndex: Node): Blend {
  const weights = buffers.added(BLEND_SHAPE_WEIGHTS, BLEND_SHAPE_WEIGHT_MEMBERS, 'std430');
  const shapes = buffers.added(BLEND_SHAPES, BLEND_SHAPE_MEMBERS, 'std430');
  return {
    weights,
    shapes: shapes.members.get('data') as ArrayValue,
    vertexIndex,
    hasNormal: memberOf(weights, 'has_normal').greaterThan(0.5) as unknown as Node,
    hasTangent: memberOf(weights, 'has_tangent').greaterThan(0.5) as unknown as Node,
  };
}

/** `vertex` of glTF's normalised shapes (`skeleton.glsl:237-243`, `gltf_document.cpp:1788`). */
export function blendedVertex(blend: Blend, vertex: Vec3): Vec3 {
  return normalisedSum(blend, vertex, (shape) => shapeVertexAt(blend, shape));
}

/** `normal` or `tangent`, whose shapes the import holds whole (`skeleton.glsl:237-245`, `gltf_document.cpp:1834-1899`). */
export const blendedAxis: AxisBlend = (blend, axis, shapeAxis) =>
  normalize(normalisedSum(blend, axis, (shape) => shapeAxis(blend, shape))) as unknown as Vec3;

/** `(1.0 - blend_total) * base` plus each shape's value by its weight (`skeleton.glsl:215-243`). */
function normalisedSum(blend: Blend, base: Vec3, shapeValue: (shape: Node) => Vec3): Vec3 {
  return Fn(() => {
    const total = float(0).toVar();
    const sum = vec3(0).toVar();
    Loop(
      { start: int(0), end: shapeCountOf(blend) as never, type: 'int', condition: '<' },
      ({ i }: { i: Node }) => {
        const weight = weightAt(blend, i);
        If(abs(weight).greaterThan(BLEND_SHAPE_MIN_WEIGHT), () => {
          sum.addAssign(shapeValue(i).mul(weight));
          total.addAssign(weight);
        });
      }
    );
    return base.mul(float(1).sub(total)).add(sum);
  })() as unknown as Vec3;
}

export function shapeCountOf(blend: Blend): Node {
  return int(memberOf(blend.weights, 'blend_shape_count')) as unknown as Node;
}

export function weightAt(blend: Blend, shape: Node): Float {
  return (blend.weights.members.get('data') as ArrayValue).element(shape) as unknown as Float;
}

function shapeVertexAt(blend: Blend, shape: Node): Vec3 {
  return (blend.shapes.element(shapeTexel(blend, shape, 0)) as unknown as Vec4).xyz as unknown as Vec3;
}

export const shapeNormalAt: ShapeAxis = (blend, shape) => {
  const texel = shapeTexel(blend, shape, memberOf(blend.weights, 'vertex_count'));
  return (blend.shapes.element(texel) as unknown as Vec4).xyz as unknown as Vec3;
};

/** The tangent after the normal, as `base_normal++` steps (`skeleton.glsl:224-231`). */
export const shapeTangentAt: ShapeAxis = (blend, shape) => {
  const vertexCount = memberOf(blend.weights, 'vertex_count');
  const normalTexels = vertexCount.mul(
    float(1).add(memberOf(blend.weights, 'has_normal'))
  ) as unknown as Float;
  const texel = shapeTexel(blend, shape, normalTexels);
  return (blend.shapes.element(texel) as unknown as Vec4).xyz as unknown as Vec3;
};

/** `base_offset` and `base_normal` at a stride of one texel each (`skeleton.glsl:219-222`). */
function shapeTexel(blend: Blend, shape: Node, offset: Float | number): Node {
  const vertexCount = memberOf(blend.weights, 'vertex_count');
  const texelsPerVertex = float(1)
    .add(memberOf(blend.weights, 'has_normal'))
    .add(memberOf(blend.weights, 'has_tangent'));
  const shapeStart = vertexCount.mul(texelsPerVertex).mul(float(shape as never));
  return int(shapeStart.add(offset).add(float(blend.vertexIndex as never))) as unknown as Node;
}

function memberOf(struct: StructValue, name: string): Float {
  return struct.members.get(name) as unknown as Float;
}

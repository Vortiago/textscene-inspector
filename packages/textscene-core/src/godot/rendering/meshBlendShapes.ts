// skeleton.glsl:217.
const BLEND_SHAPE_EPSILON = Math.fround(0.0001);

// mesh_instance_3d.cpp:51-67.
export const BLEND_SHAPE_PROPERTY_PREFIX = 'blend_shapes/';

export function renderedBlendShapeWeight(weight: number): number {
  return Math.abs(Math.fround(weight)) > BLEND_SHAPE_EPSILON ? weight : 0;
}

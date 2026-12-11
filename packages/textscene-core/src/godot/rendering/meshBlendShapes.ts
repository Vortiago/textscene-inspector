// skeleton.glsl:217.
const BLEND_SHAPE_EPSILON = Math.fround(0.0001);

export function renderedBlendShapeWeight(weight: number): number {
  return Math.abs(Math.fround(weight)) > BLEND_SHAPE_EPSILON ? weight : 0;
}

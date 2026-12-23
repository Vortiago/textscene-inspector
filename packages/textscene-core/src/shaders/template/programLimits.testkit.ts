/** WebGL 2's lowest `MAX_TEXTURE_IMAGE_UNITS` and `MAX_VERTEX_TEXTURE_IMAGE_UNITS`. */
export const MIN_SAMPLERS = 16;

/** The lavapipe and SwiftShader `MAX_TEXTURE_IMAGE_UNITS` of the reference harness. */
export const HARNESS_UNITS = 32;

/** WebGL 2's lowest `MAX_FRAGMENT_UNIFORM_BLOCKS` and `MAX_VERTEX_UNIFORM_BLOCKS`. */
export const MIN_UNIFORM_BLOCKS = 12;

/**
 * A device's count, not SwiftShader's 32: the test counts the declarations, not a link.
 * @canonical count the samplers a generated GLSL stage declares
 */
export function samplersOf(stage: string): number {
  return stage.match(/^\s*uniform\s+[iu]?sampler\w+\s+\w+;/gm)?.length ?? 0;
}

/**
 * The units a linked program takes: the stages declare a sampler they share under one name, which links once.
 * @canonical count the texture units of a generated GLSL program
 */
export function unitsOf(...stages: readonly string[]): number {
  const names = stages.flatMap((stage) => [...stage.matchAll(/^\s*uniform\s+[iu]?sampler\w+\s+(\w+);/gm)]);
  return new Set(names.map(([, name]) => name)).size;
}

/** @canonical count the uniform blocks a generated GLSL stage declares */
export function uniformBlocksOf(stage: string): number {
  return stage.match(/^\s*(?:layout\s*\([^)]*\)\s*)?uniform\s+\w+\s*\{/gm)?.length ?? 0;
}

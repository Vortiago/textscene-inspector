import { rewriteFunction } from '../../language/lowering/rewrite.js';
import { operator } from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode } from '../../language/shaderTree.js';
import type { TemplateStageNode } from '../templateTree.js';
import { glslCall, imageOf, isStore, scalar } from './computeCalls.js';

/** A normalised format's steps from 0 to 1, and its least value. */
interface Steps {
  readonly steps: number;
  readonly least: number;
}

/** The normalised formats WebGL 2 renders into no target of. */
const UNRENDERED_NORMALIZED: Readonly<Record<string, Steps>> = {
  r8_snorm: { steps: 127, least: -1 },
  rg8_snorm: { steps: 127, least: -1 },
  rgba8_snorm: { steps: 127, least: -1 },
  r16_snorm: { steps: 32767, least: -1 },
  rg16_snorm: { steps: 32767, least: -1 },
  rgba16_snorm: { steps: 32767, least: -1 },
  r16: { steps: 65535, least: 0 },
  rg16: { steps: 65535, least: 0 },
  rgba16: { steps: 65535, least: 0 },
};

/**
 * `main` with each store into an image of `UNRENDERED_NORMALIZED` rounded to the format's steps.
 * The host draws such an image into a float target, which keeps what the format would round away.
 */
export function withNormalizedStores(stage: TemplateStageNode, main: FunctionNode): FunctionNode {
  const images = normalizedImages(stage);
  return rewriteFunction(main, (statement) => {
    if (!isStore(statement)) return statement;
    const format = images.get(imageOf(statement));
    if (!format) return statement;
    const [image, texel, value] = statement.operands;
    return { ...statement, operands: [image!, texel!, rounded(value!, format)] };
  });
}

/** `round(clamp(value, least, 1.0) * steps) / steps`, as a store converts to the format (Vulkan, fixed-point data conversion). */
function rounded(value: Expression, { steps, least }: Steps): Expression {
  const at = value.position;
  const clamped = glslCall('clamp', [value, scalar('float', least, at), scalar('float', 1, at)], at);
  const scaled = operator('OP_MUL', [clamped, scalar('float', steps, at)], at);
  return operator('OP_DIV', [glslCall('round', [scaled], at), scalar('float', steps, at)], at);
}

/** Each image declared in a format of `UNRENDERED_NORMALIZED`, by name. */
function normalizedImages(stage: TemplateStageNode): Map<string, Steps> {
  const images = new Map<string, Steps>();
  for (const part of stage.declarations) {
    if (part.kind !== 'global') continue;
    const format = part.qualifiers.layout.find(({ name }) => Object.hasOwn(UNRENDERED_NORMALIZED, name));
    for (const { name } of format ? part.declarators : [])
      images.set(name, UNRENDERED_NORMALIZED[format!.name]!);
  }
  return images;
}

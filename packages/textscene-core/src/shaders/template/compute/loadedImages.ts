import { variable } from '../../language/lowering/nodes.js';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { isCall, withExpressionsMapped } from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { glslCall, scalar } from './computeCalls.js';

/**
 * `stage` with each `readonly` image a sampler, and each `imageLoad` of one a `texelFetch` of level 0,
 * as WebGL 2 has no image units to load from.
 */
export function withLoadedImagesSampled(stage: TemplateStageNode): TemplateStageNode {
  const samplers = new Map(
    stage.declarations
      .filter(isReadOnlyImage)
      .flatMap((image) => image.declarators.map(({ name }) => [name, samplerType(image)] as const))
  );
  if (samplers.size === 0) return stage;
  const fetched = (expression: Expression): Expression => {
    const sampler = isCall(expression) && loadedSampler(expression, samplers);
    if (!sampler) return expression;
    const [image, texel] = (expression as CallNode).operands as [Expression & { name: string }, Expression];
    const operands = [variable(image.name, sampler, image.position), texel, scalar('int', 0, image.position)];
    return glslCall('texelFetch', operands, expression.position);
  };
  const declarations = stage.declarations.map((part): TemplateDeclaration => {
    if (isReadOnlyImage(part))
      return { ...part, qualifiers: { layout: [], words: ['uniform'] }, type: samplerType(part) };
    return part.kind === 'function' ? { ...part, body: withExpressionsMapped(part.body, fetched) } : part;
  });
  return { ...stage, declarations };
}

const isReadOnlyImage = (part: TemplateDeclaration): part is GlobalNode =>
  part.kind === 'global' && /^[iu]?image/.test(part.type) && part.qualifiers.words.includes('readonly');

/** The sampler that stands for the image: its storage format and access words mean nothing to a texture. */
const samplerType = (image: GlobalNode) => image.type.replace('image', 'sampler');

/** The sampler type of the image `call` loads, or nothing for any other call. */
function loadedSampler(call: CallNode, samplers: ReadonlyMap<string, string>): string | undefined {
  const image = call.operands[0];
  if (call.function !== 'imageLoad' || image?.kind !== 'variable') return undefined;
  return samplers.get(image.name);
}

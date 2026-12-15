import { variable } from '../../language/lowering/nodes.js';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { everyExpressionIn, isCall, withExpressionsMapped } from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { glslCall, scalar } from './computeCalls.js';

/** The texture that holds a stored image's content from before the dispatch, which its loads read. */
export const computeLoadedName = (image: string) => `compute_loaded_${image}`;

/** Samples each `readonly` image with `texelFetch` at level 0, as WebGL 2 has no image units to load from. */
export function withReadOnlyImagesSampled(stage: TemplateStageNode): TemplateStageNode {
  const images = stage.declarations.filter(isReadOnlyImage);
  const samplers = samplersOf(images, (name) => name);
  const declarations = stage.declarations.map((part) => (isReadOnlyImage(part) ? asSampler(part) : part));
  return withLoadsFetched({ ...stage, declarations }, samplers);
}

/** A stored image loads from `compute_loaded_<image>`, as WebGL reads no texture a draw writes. */
export function withStoredImageLoadsSampled(stage: TemplateStageNode): TemplateStageNode {
  const images = stage.declarations.filter((part) => isImage(part) && !isReadOnly(part)) as GlobalNode[];
  const samplers = samplersOf(images, computeLoadedName);
  const loads = loadedImagesIn(stage);
  const loaded = images
    .filter((image) => image.declarators.some(({ name }) => loads.has(name)))
    .map((image) => ({
      ...asSampler(image),
      declarators: image.declarators.map((declarator) => ({
        ...declarator,
        name: computeLoadedName(declarator.name),
      })),
    }));
  if (loaded.length === 0) return stage;
  const at = stage.declarations.findIndex((part) => part.kind === 'function');
  const declarations = [...stage.declarations.slice(0, at), ...loaded, ...stage.declarations.slice(at)];
  return withLoadsFetched({ ...stage, declarations }, samplers);
}

/** Each image's sampler, by the image's name: the sampler's name and type. */
type Samplers = ReadonlyMap<string, { readonly name: string; readonly type: string }>;

function samplersOf(images: readonly GlobalNode[], nameOf: (image: string) => string): Samplers {
  return new Map(
    images.flatMap((image) =>
      image.declarators.map(({ name }) => [name, { name: nameOf(name), type: samplerType(image) }] as const)
    )
  );
}

function withLoadsFetched(stage: TemplateStageNode, samplers: Samplers): TemplateStageNode {
  if (samplers.size === 0) return stage;
  const fetched = (expression: Expression): Expression => {
    const sampler = isCall(expression) ? loadedSampler(expression, samplers) : undefined;
    if (!sampler) return expression;
    const [image, texel] = (expression as CallNode).operands as [Expression, Expression];
    const operands = [
      variable(sampler.name, sampler.type, image.position),
      texel,
      scalar('int', 0, image.position),
    ];
    return glslCall('texelFetch', operands, expression.position);
  };
  const declarations = stage.declarations.map((part): TemplateDeclaration =>
    part.kind === 'function' ? { ...part, body: withExpressionsMapped(part.body, fetched) } : part
  );
  return { ...stage, declarations };
}

const isImage = (part: TemplateDeclaration): part is GlobalNode =>
  part.kind === 'global' && /^[iu]?image/.test(part.type);

const isReadOnly = (image: GlobalNode) => image.qualifiers.words.includes('readonly');

const isReadOnlyImage = (part: TemplateDeclaration): part is GlobalNode => isImage(part) && isReadOnly(part);

/** The images an `imageLoad` of the stage reads, found in one walk of every function. */
function loadedImagesIn(stage: TemplateStageNode): Set<string> {
  const loads = new Set<string>();
  for (const part of stage.declarations) {
    if (part.kind !== 'function') continue;
    for (const expression of everyExpressionIn(part.body)) {
      const image = isCall(expression) ? loadedImage(expression) : undefined;
      if (image !== undefined) loads.add(image);
    }
  }
  return loads;
}

/** The sampler that stands for an image: its storage format and access words mean nothing to a texture. */
function asSampler(image: GlobalNode): GlobalNode {
  return { ...image, qualifiers: { layout: [], words: ['uniform'] }, type: samplerType(image) };
}

const samplerType = (image: GlobalNode) => image.type.replace('image', 'sampler');

const loadedImage = (call: CallNode) => {
  const image = call.operands[0];
  return call.function === 'imageLoad' && image?.kind === 'variable' ? image.name : undefined;
};

function loadedSampler(call: CallNode, samplers: Samplers) {
  const image = loadedImage(call);
  return image === undefined ? undefined : samplers.get(image);
}

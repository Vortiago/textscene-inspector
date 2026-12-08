import { variable } from '../../language/lowering/nodes.js';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { everyExpressionIn, isCall, withExpressionsMapped } from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { glslCall, scalar } from './computeCalls.js';

/** The texture that holds a stored image's content from before the dispatch, which its loads read. */
export const computeLoadedName = (image: string) => `compute_loaded_${image}`;

/**
 * `stage` with each `readonly` image a sampler of its name, and each `imageLoad` of one a `texelFetch` of
 * level 0, as WebGL 2 has no image units to load from.
 */
export function withReadOnlyImagesSampled(stage: TemplateStageNode): TemplateStageNode {
  const images = stage.declarations.filter((part) => isImage(part) && isReadOnly(part)) as GlobalNode[];
  const samplers = samplersOf(images, (name) => name);
  const declarations = stage.declarations.map((part) =>
    images.includes(part as GlobalNode) ? asSampler(part as GlobalNode) : part
  );
  return withLoadsFetched({ ...stage, declarations }, samplers);
}

/**
 * `stage` with each `imageLoad` of an image it may also store into a `texelFetch` of the image's content
 * before the dispatch, `compute_loaded_<image>`: WebGL reads no texture that a draw writes.
 */
export function withStoredImageLoadsSampled(stage: TemplateStageNode): TemplateStageNode {
  const images = stage.declarations.filter((part) => isImage(part) && !isReadOnly(part)) as GlobalNode[];
  const samplers = samplersOf(images, computeLoadedName);
  const loaded = images
    .filter((image) => image.declarators.some(({ name }) => isLoaded(stage, name)))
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

const isLoaded = (stage: TemplateStageNode, image: string) =>
  stage.declarations.some(
    (part) =>
      part.kind === 'function' &&
      [...everyExpressionIn(part.body)].some(
        (expression) => isCall(expression) && loadedImage(expression) === image
      )
  );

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

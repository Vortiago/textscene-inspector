import * as THREE from 'three';
import { heldInVariable } from '../language/heldInVariable.js';
import { comparedTextureOf } from '../language/comparedTextures.js';
import { cubeTexture, Fn, int, texture, texture3D } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { type BodyEmitter, CalledFunctions } from '../language/emitCall.js';
import { constantNode } from '../language/emitConstant.js';
import { asWritten, GlslangFolding } from '../language/glslangFolding.js';
import type { EmitContext } from '../language/emitExpression.js';
import { EmitScope } from '../language/emitScope.js';
import { StatementEmitter } from '../language/emitStatement.js';
import { subgroupVariables } from '../language/subgroupComposites.js';
import { emittedGlslTree, type EmittedTree } from '../language/emittedTree.js';
import {
  copyInto,
  declareVariables,
  type StructOf,
  type StructValue,
  type Value,
} from '../language/emitValue.js';
import type { Expression, FunctionNode, StructNode } from '../language/shaderTree.js';
import { isImageType, isSamplerType, isTextureType, type ValueType } from '../language/types.js';
import { withGlobalParameters } from './globalParameters.js';
import { withSquareMatrices } from './squareMatrices.js';
import { StageVaryings } from './stageVaryings.js';
import { TemplateBuffers, type BuffersApart } from './templateBuffers.js';
import { TemplateUniforms } from './templateUniforms.js';
import { samplerNodeOf } from '../uniforms/samplerNodes.js';
import type { GlobalNode, InterfaceBlockNode, TemplateStageNode } from './templateTree.js';
import { perObject } from '@textscene/utils/perObject';

/** Each `in` global, built-in and material uniform a stage reads, and each varying the next stage reads. */
export type StageInputs = ReadonlyMap<string, Value>;

/** The value `main` leaves in a variable of its own: `frag_color`, or `gl_Position`. */
export interface StageResult {
  readonly name: string;
  readonly type: string;
  /** The built-ins `main` writes beside it, `gl_FragDepth`. */
  readonly beside?: readonly WrittenBuiltIn[];
}

/** A built-in `main` writes, which starts at `initial`, and whose last value `store` takes. */
export interface WrittenBuiltIn {
  readonly name: string;
  readonly type: string;
  readonly initial: Node;
  readonly store: (value: Node) => void;
}

/** A stage as TSL: the value `main` leaves in the result, its uniforms, and its textures. */
export interface EmittedStage {
  readonly result: Node;
  readonly uniforms: TemplateUniforms['byName'];
  readonly textures: ReadonlyMap<string, TextureNode>;
}

/** The uniforms, the textures, the buffers and the varyings of a program, which its stages share. */
export interface ProgramResources {
  readonly uniforms: TemplateUniforms;
  readonly textures: Map<string, TextureNode>;
  readonly buffers: TemplateBuffers;
  readonly varyings: StageVaryings;
}

/** What a program's resources hold apart from the template's own layout. */
export interface ResourceOptions {
  /** The block members the previewer holds for a whole frame, each folded as a specialisation constant. */
  readonly specialisedMembers?: ReadonlySet<string>;
  /** The buffers each read from a texture of their own, which the previewer can share between programs. */
  readonly buffersApart?: BuffersApart;
}

export const programResources = ({
  specialisedMembers,
  buffersApart,
}: ResourceOptions = {}): ProgramResources => ({
  uniforms: new TemplateUniforms(specialisedMembers),
  textures: new Map(),
  buffers: new TemplateBuffers(buffersApart),
  varyings: new StageVaryings(),
});

/** A block's instance as one global, or each member as a global when the block has no instance. */
function setBlockGlobals(block: InterfaceBlockNode, value: StructValue, globals: Map<string, Value>): void {
  if (block.instanceName !== undefined) globals.set(block.instanceName, value);
  else for (const [name, member] of value.members) globals.set(name, member);
}

/** The TSL of `stage`. An input wins over the template's declaration of the same name. */
export function emitTemplateStage(
  stage: TemplateStageNode,
  inputs: StageInputs,
  result: StageResult,
  resources = programResources()
): EmittedStage {
  const structs = new Map<string, StructNode>();
  const structOf: StructOf = (type) => structs.get(type);
  const declared = asDeclared(stage);
  const { textures } = resources;
  const globals = new Map<string, Value>();
  const trees = new Map<string, EmittedTree>();
  const plain: GlobalNode[] = [];
  const written: WrittenArrayVarying[] = [];
  for (const declaration of passedOnce(stage, result).declarations) {
    if (declaration.kind === 'struct') structs.set(declaration.name, declaration);
    else if (declaration.kind === 'function') trees.set(declaration.name, loweredOnce(declaration));
    else if (declaration.kind === 'interface block' && declaration.qualifiers.words.includes('uniform'))
      setBlockGlobals(declaration, resources.uniforms.block(declaration, structOf), globals);
    else if (declaration.kind === 'interface block' && declaration.qualifiers.words.includes('buffer')) {
      const name = declaration.instanceName!;
      globals.set(name, resources.buffers.block(declared.buffers.get(name)!, structLookup(declared.structs)));
    } else if (declaration.kind === 'global' && isSpecialisationConstant(declaration)) {
      for (const declarator of declaration.declarators)
        globals.set(
          declarator.name,
          resources.uniforms.specialisation(
            declarator.name,
            declaration.type,
            (constantGlobal(declaration, declarator) as unknown as { value: number | boolean }).value
          )
        );
    } else if (declaration.kind === 'global') {
      uniformGlobals(declaration, globals, resources);
      stageVaryings(stage.stage, declaration, result, resources.varyings, globals, written);
      if (isPlain(stage.stage, declaration) || isConstantArray(declaration)) plain.push(declaration);
    }
  }
  for (const [name, value] of [...subgroupVariables(), ...inputs]) globals.set(name, value);
  const body: BodyEmitter = (tree, names) =>
    new StatementEmitter(tree.folding, context).body(
      tree.lowered.body,
      EmitScope.of(new Map([...globals, ...names]))
    );
  const context: EmitContext = { structOf, functions: new CalledFunctions(trees, structOf, body, globals) };
  const main = trees.get('main');
  if (!main) throw new Error('expected a main function in the template stage');
  const run = Fn((builder: object) => {
    context.functions.buildingFor(builder);
    const variable = declareVariables(result.type, 0, structOf) as Node;
    const arrays = written.map(
      ({ name, type, count }) => [name, declareVariables(type, count, structOf)] as const
    );
    const beside = (result.beside ?? []).map(({ name, initial }) => [name, heldInVariable(initial)] as const);
    body(
      main,
      new Map([[result.name, variable], ...plainVariables(plain, result, structOf), ...arrays, ...beside])
    );
    written.forEach(({ varying }, index) => copyInto(varying, arrays[index]![1]));
    result.beside?.forEach(({ store }, index) => store(beside[index]![1]));
    return variable;
  });
  return { result: run() as unknown as Node, uniforms: resources.uniforms.byName, textures };
}

/** The structs and buffer blocks as the template declares them, before `withSquareMatrices`. */
interface Declared {
  readonly structs: ReadonlyMap<string, StructNode>;
  readonly buffers: ReadonlyMap<string, InterfaceBlockNode>;
}

/** A buffer reads the declared layout, so its matrices keep the shape the template gives them. */
function asDeclared(stage: TemplateStageNode): Declared {
  const structs = new Map<string, StructNode>();
  const buffers = new Map<string, InterfaceBlockNode>();
  for (const declaration of stage.declarations) {
    if (declaration.kind === 'struct') structs.set(declaration.name, declaration);
    else if (declaration.kind === 'interface block' && declaration.instanceName)
      buffers.set(declaration.instanceName, declaration);
  }
  return { structs, buffers };
}

/** Out of the stage's scope, so a buffer that lives with the material holds only the structs. */
const structLookup =
  (structs: ReadonlyMap<string, StructNode>): StructOf =>
  (type) =>
    structs.get(type);

/** A global the stage holds itself: no storage word, or an `out` of the fragment stage, which none reads. */
function isPlain(stage: TemplateStageNode['stage'], global: GlobalNode): boolean {
  const { words } = global.qualifiers;
  if (stage === 'fragment' && words.includes('out')) return true;
  return !words.some((word) => STORAGE_WORDS.has(word));
}

const STORAGE_WORDS = new Set(['uniform', 'buffer', 'const', 'in', 'out', 'shared']);

/** A variable of `main` for each plain global but the result, holding its folded initialiser. */
function plainVariables(
  globals: readonly GlobalNode[],
  result: StageResult,
  structOf: StructOf
): [string, Value][] {
  return globals.flatMap((global) =>
    global.declarators
      .filter(({ name }) => name !== result.name)
      .map(({ name, arraySize, value }): [string, Value] => {
        const variable = declareVariables(global.type, arraySize ?? 0, structOf);
        if (value)
          copyInto(
            variable,
            constantGlobal(global, { name, value, position: value.position, ...(arraySize && { arraySize }) })
          );
        return [name, variable];
      })
  );
}

/** An array the vertex stage writes into a local array, which main copies into its varyings at its end. */
interface WrittenArrayVarying {
  readonly name: string;
  readonly type: ValueType;
  readonly count: number;
  readonly varying: Value;
}

/** Each `out` and `in` varying but the result. An array `out` is a local array a computed index writes. */
function stageVaryings(
  stage: TemplateStageNode['stage'],
  global: GlobalNode,
  result: StageResult,
  varyings: StageVaryings,
  values: Map<string, Value>,
  written: WrittenArrayVarying[]
): void {
  const { words } = global.qualifiers;
  const passes = stage === 'vertex' ? words.includes('out') : stage === 'fragment' && words.includes('in');
  if (!passes) return;
  const isFlat = words.includes('flat');
  for (const { name, arraySize } of global.declarators) {
    if (name === result.name) continue;
    if (!arraySize) values.set(name, varyings.of(global.type, name, isFlat));
    else if (stage === 'fragment') values.set(name, varyings.ofArray(global.type, name, arraySize, isFlat));
    else
      written.push({
        name,
        type: global.type,
        count: arraySize,
        varying: varyings.ofArray(global.type, name, arraySize, isFlat),
      });
  }
}

/** Each stage's passed functions, so `loweredOnce` finds the same functions. */
const passedOf = perObject((_stage: TemplateStageNode) => new Map<string, TemplateStageNode>());

function passedOnce(stage: TemplateStageNode, result: StageResult): TemplateStageNode {
  const byResult = passedOf(stage);
  const beside = (result.beside ?? []).map(({ name, type }) => ({ name, type }));
  const key = [result.name, ...beside.map(({ name }) => name)].join(' ');
  let passed = byResult.get(key);
  if (!passed) byResult.set(key, (passed = withGlobalParameters(withSquareMatrices(stage), result, beside)));
  return passed;
}

/** A stage lowers once. */
const loweredOnce = perObject((definition: FunctionNode): EmittedTree => emittedGlslTree(definition));

/** Three keeps a sampler's state on the texture, so `sampler3D(t, s)` reads `t` alone. */
function uniformGlobals(
  global: GlobalNode,
  values: Map<string, Value>,
  { textures, uniforms }: ProgramResources
): void {
  const { words } = global.qualifiers;
  for (const declarator of global.declarators) {
    if (words.includes('uniform') && global.type === 'sampler') {
      values.set(declarator.name, int(0) as unknown as Node);
    } else if (words.includes('uniform') && (isTextureType(global.type) || isSamplerType(global.type))) {
      values.set(declarator.name, textureValue(global.type, declarator, textures));
    } else if (words.includes('uniform') && !isImageType(global.type)) {
      // A compute pass turns each image store into a draw, so no stage reads an image as a value.
      values.set(declarator.name, uniforms.plain(declarator.name, global.type, declarator.arraySize));
    } else if (words.includes('const') && !declarator.arraySize) {
      values.set(declarator.name, constantGlobal(global, declarator));
    }
  }
}

/** Godot's pipeline sets each draw's specialisation constants, so a binding writes them. */
const isSpecialisationConstant = (global: GlobalNode) =>
  global.qualifiers.words.includes('const') &&
  global.qualifiers.layout.some(({ name }) => name === 'constant_id');

/** A `const` array a computed index may read, so `main` holds it in a variable: `halton_map`. */
const isConstantArray = (global: GlobalNode) =>
  global.qualifiers.words.includes('const') && global.declarators.some(({ arraySize }) => arraySize);

/** The value glslang folds a `const` global to, each element of an array, or a refusal that names it. */
function constantGlobal(global: GlobalNode, declarator: GlobalNode['declarators'][number]): Value {
  const { value, arraySize } = declarator;
  if (!arraySize) return foldedConstant(global, declarator, value);
  if (value?.kind !== 'array construct')
    throw new Error(`expected a const array the emitter folds, got ${global.type} ${declarator.name}`);
  return {
    kind: 'array',
    count: arraySize,
    element: (index) => foldedConstant(global, declarator, value.elements[index as number]),
  };
}

function foldedConstant(
  global: GlobalNode,
  declarator: GlobalNode['declarators'][number],
  value: Expression | undefined
): Node {
  const lanes = value && FOLDING.lanesOf(value);
  if (!lanes)
    throw new Error(`expected a const global the emitter folds, got ${global.type} ${declarator.name}`);
  return constantNode(global.type as ValueType, lanes);
}

/** Folds the const globals. A tree never changes, so every stage shares one. */
const FOLDING = new GlslangFolding(asWritten);

/** The texture type a combined sampler reads: `texture2D` for `sampler2D`. */
const textureTypeOf = (type: string) => type.replace(/^([iu]?)sampler/, '$1texture');

/** A texture's node, or an array of them by `name[index]`. Three binds only the nodes a stage reads. */
function textureValue(
  type: string,
  declarator: GlobalNode['declarators'][number],
  textures: Map<string, TextureNode>
): Value {
  const named = (name: string) => {
    const node = textures.get(name) ?? textureNode(type, name);
    textures.set(name, node);
    return node;
  };
  // A GLES `sampler2DShadow` compares as an RD template's `sampler2DShadow(texture, sampler)` does.
  if (type === 'sampler2DShadow') return comparedTextureOf(named(declarator.name));
  if (!declarator.arraySize) return named(declarator.name);
  return {
    kind: 'array',
    count: declarator.arraySize,
    element: (index) => {
      if (typeof index !== 'number')
        throw new Error(
          `expected a constant index of the texture array ${declarator.name}, got a computed one`
        );
      return named(`${declarator.name}[${index}]`);
    },
  };
}

/** An `RGBA32UI` texel of zeros, which an unsigned sampler reads until its texture is bound. */
function unsignedPlaceholder(): THREE.DataTexture {
  const placeholder = new THREE.DataTexture(
    new Uint32Array(4),
    1,
    1,
    THREE.RGBAIntegerFormat,
    THREE.UnsignedIntType
  );
  placeholder.internalFormat = 'RGBA32UI';
  // three binds a float texture for one never uploaded, and an integer sampler of it fails the draw.
  placeholder.needsUpdate = true;
  return placeholder;
}

/** The caller binds a texture with the filter and the wrap that Godot's sampler names. */
function textureNode(declared: string, name: string): TextureNode {
  const type = textureTypeOf(declared);
  if (type === 'texture3D') return texture3D(placeholderOf(type)) as TextureNode;
  if (type === 'texture2DArray') return texture(placeholderOf(type)) as TextureNode;
  if (type === 'textureCube')
    return cubeTexture(placeholderOf(type) as THREE.CubeTexture) as unknown as TextureNode;
  // A following node: a bound copy takes its source's new pixels before each draw.
  if (type === 'texture2D' || type === 'utexture2D') return samplerNodeOf('flat', placeholderOf(type));
  throw new Error(`expected a texture type the emitter has a node for, got ${declared} ${name}`);
}

/** Written only by `placeholderOf`: one texture a type, so an unset texture never breaks a batch. */
const placeholders = new Map<string, THREE.Texture>();

/** Each placeholder made so far, which the host frees from its renderers when a canvas unmounts. */
export const placeholderTextures = (): Iterable<THREE.Texture> => placeholders.values();

function placeholderOf(type: string): THREE.Texture {
  let held = placeholders.get(type);
  if (!held) placeholders.set(type, (held = newPlaceholder(type)));
  return held;
}

function newPlaceholder(type: string): THREE.Texture {
  if (type === 'texture3D') return new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  if (type === 'texture2DArray') return new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  if (type === 'textureCube') return new THREE.CubeTexture();
  if (type === 'utexture2D') return unsignedPlaceholder();
  return new THREE.DataTexture(new Uint8Array(4), 1, 1);
}

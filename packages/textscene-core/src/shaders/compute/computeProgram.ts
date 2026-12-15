import { PUSH_CONSTANT_ALIGNMENT } from '../../godot/rendering/vulkanDriver.js';
import { everyExpressionIn, isCall } from '../language/treeWalk.js';
import type { ConstantNode, Expression, StructNode } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { isImageType, isSamplerType, isTextureType } from '../language/types.js';
import { roundUp, type BlockPacking } from '../template/blockLayout.js';
import type {
  GlobalNode,
  GlobalQualifiers,
  InterfaceBlockNode,
  TemplateDeclaration,
  TemplateStageNode,
} from '../template/templateTree.js';
import { ComputeRefusal } from './computeRefusal.js';
import { formatOfQualifier, isFormatQualifier } from './cpu/images.js';
import { byteSize, structType, type MemoryType } from './cpu/memory.js';

export type ComputeResourceKind =
  'storage buffer' | 'uniform buffer' | 'image' | 'sampled texture' | 'texture' | 'sampler';

/** Whether the shader reads a resource, writes it, or both, from its `readonly` and `writeonly` words. */
export type ComputeAccess = 'read' | 'write' | 'read write';

/** A descriptor the program binds: what a caller must give at `set` and `binding` before a dispatch. */
export interface ComputeResource {
  readonly set: number;
  readonly binding: number;
  readonly kind: ComputeResourceKind;
  /** The block's instance name, or its block name; an image's or a texture's variable name. */
  readonly name: string;
  readonly access: ComputeAccess;
  /** A buffer's members. A runtime-sized last array takes whatever bytes follow its offset. */
  readonly layout?: MemoryType & { kind: 'struct' };
  /** The bytes a buffer needs at the least: its fixed members, with no element of a runtime array. */
  readonly minimumBytes?: number;
  /** An image's `DataFormat` name; nothing for a writeonly image, which takes the bound image's. */
  readonly format?: string;
  /** The elements of an array of images or textures, which bind one image each. */
  readonly count?: number;
  /** The image or texture type, `uimage2D` or `sampler2D`. */
  readonly type?: string;
  readonly position: SourcePosition;
}

/** `layout(constant_id = n) const T name = value;`: a value a dispatch may replace. */
export interface SpecializationConstant {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly defaultValue: number | boolean;
}

/** A user's compute shader, compiled: what it binds, its workgroup and its typed stage. */
export interface ComputeProgram {
  readonly path: string;
  /** `local_size_x`, `_y` and `_z`; one is 1 where the shader names none. */
  readonly workgroupSize: readonly [number, number, number];
  /** The specialisation constant that sets each of the three sizes, `local_size_x_id`. */
  readonly workgroupSizeIds: readonly (number | undefined)[];
  readonly resources: readonly ComputeResource[];
  /** The bytes of the push constant block, or nothing for a program without one. */
  readonly pushConstant?: { readonly layout: MemoryType & { kind: 'struct' }; readonly bytes: number };
  readonly specializationConstants: readonly SpecializationConstant[];
  /** The typed tree the CPU dispatch runs. It is plain data, so a worker takes it as it is. */
  readonly stage: TemplateStageNode;
}

const LOCAL_SIZES = ['local_size_x', 'local_size_y', 'local_size_z'];

const layoutValue = (qualifiers: GlobalQualifiers, name: string): Expression | undefined =>
  qualifiers.layout.find((entry) => entry.name === name)?.value;

const hasLayout = (qualifiers: GlobalQualifiers, name: string): boolean =>
  qualifiers.layout.some((entry) => entry.name === name);

/** A layout value is a constant expression the parser folds; a specialisation constant there is not. */
function layoutNumber(
  qualifiers: GlobalQualifiers,
  name: string,
  position: SourcePosition
): number | undefined {
  const value = layoutValue(qualifiers, name);
  if (value === undefined) return undefined;
  if (value.kind !== 'constant')
    throw new ComputeRefusal(
      'unsupported',
      `expected a constant for layout ${name}, found an expression`,
      position
    );
  return Number((value as ConstantNode).values[0]);
}

/** The layout identifiers glslang reads in a compute stage, besides the image formats (GLSL 4.60, 4.4). */
const LAYOUT_IDENTIFIERS = new Set([
  ...LOCAL_SIZES.flatMap((name) => [name, `${name}_id`]),
  'shared',
  'packed',
  'std140',
  'std430',
  'row_major',
  'column_major',
  'binding',
  'offset',
  'align',
  'set',
  'push_constant',
  'constant_id',
  'location',
  'component',
  'index',
]);

/** glslang refuses a layout identifier it does not know, such as a template's unreplaced placeholder. */
function checkLayoutIdentifiers(declaration: TemplateDeclaration): void {
  if (!('qualifiers' in declaration) || !declaration.qualifiers.layout) return;
  const unknown = declaration.qualifiers.layout.find(
    ({ name }) => !LAYOUT_IDENTIFIERS.has(name) && !isFormatQualifier(name)
  );
  if (unknown)
    throw new ComputeRefusal(
      'compile error',
      `'${unknown.name}' : unrecognized layout identifier, or qualifier requires assignment (e.g., binding = 4)`,
      declaration.position
    );
}

/** glslang gives a compute stage the derivatives only with `GL_NV_compute_shader_derivatives`. */
const DERIVATIVE = /^(dFdx|dFdy|fwidth)(Fine|Coarse)?$/;

/** glslang refuses a derivative in any function, called or not. */
function checkDerivatives(declaration: TemplateDeclaration): void {
  if (declaration.kind !== 'function') return;
  for (const node of everyExpressionIn(declaration.body))
    if (isCall(node) && DERIVATIVE.test(node.function))
      throw new ComputeRefusal(
        'compile error',
        `'${node.function}' : required extension not requested: GL_NV_compute_shader_derivatives`,
        node.position
      );
}

/** The program `stage` describes: its resources, workgroup size and specialisation constants. */
export function computeProgram(path: string, stage: TemplateStageNode): ComputeProgram {
  stage.declarations.forEach(checkLayoutIdentifiers);
  stage.declarations.forEach(checkDerivatives);
  const structOf = structsOf(stage);
  const resources: ComputeResource[] = [];
  const workgroupSize: [number, number, number] = [1, 1, 1];
  const workgroupSizeIds: (number | undefined)[] = [undefined, undefined, undefined];
  let pushConstant: ComputeProgram['pushConstant'];
  const specializationConstants: SpecializationConstant[] = [];
  for (const declaration of stage.declarations) {
    if (declaration.kind === 'default layout' && declaration.qualifiers.words.includes('in')) {
      LOCAL_SIZES.forEach((name, axis) => {
        workgroupSize[axis] =
          layoutNumber(declaration.qualifiers, name, declaration.position) ?? workgroupSize[axis]!;
        workgroupSizeIds[axis] =
          layoutNumber(declaration.qualifiers, `${name}_id`, declaration.position) ?? workgroupSizeIds[axis];
      });
    } else if (declaration.kind === 'interface block') {
      if (hasLayout(declaration.qualifiers, 'push_constant')) {
        const layout = blockLayoutOf(declaration, 'std430', structOf);
        pushConstant = { layout, bytes: roundUp(byteSize(layout), PUSH_CONSTANT_ALIGNMENT) };
      } else resources.push(blockResource(declaration, structOf));
    } else if (declaration.kind === 'global') {
      const opaque = opaqueResource(declaration);
      if (opaque) resources.push(opaque);
      const id = layoutNumber(declaration.qualifiers, 'constant_id', declaration.position);
      if (id !== undefined) specializationConstants.push(specializationConstant(declaration, id));
    }
  }
  return {
    path,
    workgroupSize,
    workgroupSizeIds,
    resources,
    ...(pushConstant ? { pushConstant } : {}),
    specializationConstants,
    stage,
  };
}

/** Every struct by name, each interface block's type among them. */
export function structsOf(stage: TemplateStageNode): (type: string) => StructNode | undefined {
  const structs = new Map<string, StructNode>();
  for (const declaration of stage.declarations) {
    if (declaration.kind === 'struct') structs.set(declaration.name, declaration);
    if (declaration.kind === 'interface block')
      structs.set(declaration.blockName, {
        kind: 'struct',
        name: declaration.blockName,
        members: declaration.members.filter((member) => member.kind === 'block member'),
        position: declaration.position,
      });
  }
  return (type) => structs.get(type);
}

function blockLayoutOf(
  block: InterfaceBlockNode,
  fallback: BlockPacking,
  structOf: (type: string) => StructNode | undefined
): MemoryType & { kind: 'struct' } {
  if (block.arraySize !== undefined)
    throw new ComputeRefusal(
      'unsupported',
      `expected one block ${block.blockName}, found an array of blocks`,
      block.position
    );
  const packing: BlockPacking = hasLayout(block.qualifiers, 'std140')
    ? 'std140'
    : hasLayout(block.qualifiers, 'std430')
      ? 'std430'
      : fallback;
  const members = block.members.filter((member) => member.kind === 'block member');
  for (const member of members)
    if (member.qualifiers.layout.length > 0)
      throw new ComputeRefusal(
        'unsupported',
        `expected no layout on block member ${member.name}`,
        member.position
      );
  return structType(members, packing, structOf);
}

function accessOf(words: readonly string[]): ComputeAccess {
  if (words.includes('readonly')) return 'read';
  return words.includes('writeonly') ? 'write' : 'read write';
}

const bindingOf = (qualifiers: GlobalQualifiers, position: SourcePosition) => ({
  set: layoutNumber(qualifiers, 'set', position) ?? 0,
  binding: layoutNumber(qualifiers, 'binding', position) ?? 0,
});

function blockResource(
  block: InterfaceBlockNode,
  structOf: (type: string) => StructNode | undefined
): ComputeResource {
  const isStorage = block.qualifiers.words.includes('buffer');
  if (!isStorage && !block.qualifiers.words.includes('uniform'))
    throw new ComputeRefusal(
      'unsupported',
      `expected a buffer or uniform block, found ${block.qualifiers.words.join(' ')}`,
      block.position
    );
  // A uniform block defaults to std140 and a storage block to std430 in Vulkan GLSL.
  const layout = blockLayoutOf(block, isStorage ? 'std430' : 'std140', structOf);
  return {
    ...bindingOf(block.qualifiers, block.position),
    kind: isStorage ? 'storage buffer' : 'uniform buffer',
    name: block.instanceName ?? block.blockName,
    access: isStorage ? accessOf(block.qualifiers.words) : 'read',
    layout,
    minimumBytes: fixedBytes(layout),
    position: block.position,
  };
}

/** A block's reflected size: SPIRV-Reflect sizes a runtime-sized last array at 0 (spirv_reflect.c:2701). */
function fixedBytes(layout: MemoryType & { kind: 'struct' }): number {
  const last = layout.members.at(-1);
  const isRuntimeSized = last?.type.kind === 'array' && last.type.length === undefined;
  return isRuntimeSized ? last.offset : byteSize(layout);
}

function opaqueResource(global: GlobalNode): ComputeResource | undefined {
  const { type, qualifiers, position } = global;
  const isImage = isImageType(type);
  if (!isImage && !isSamplerType(type) && !isTextureType(type)) return undefined;
  if (global.declarators.length !== 1)
    throw new ComputeRefusal('unsupported', `expected one ${type} in a declaration, found a list`, position);
  const { name, arraySize } = global.declarators[0]!;
  const common = {
    ...bindingOf(qualifiers, position),
    name,
    type,
    position,
    ...(arraySize === undefined ? {} : { count: arraySize }),
  };
  if (arraySize !== undefined && type === 'sampler')
    throw new ComputeRefusal('unsupported', `expected one sampler, found an array of them`, position);
  if (type === 'sampler') return { ...common, kind: 'sampler', access: 'read' };
  if (!isImage && !/^[iu]?(sampler|texture)(1D|2D|3D|2DArray|2DMS|2DMSArray)$/.test(type))
    throw new ComputeRefusal(
      'unsupported',
      `expected a texture or a combined sampler of 1D, 2D, 3D, 2DArray, 2DMS or 2DMSArray, found ${type}`,
      position
    );
  if (isTextureType(type)) return { ...common, kind: 'texture', access: 'read' };
  if (!isImage) return { ...common, kind: 'sampled texture', access: 'read' };
  const qualifier = qualifiers.layout.find((entry) => isFormatQualifier(entry.name))?.name;
  const access = accessOf(qualifiers.words);
  if (qualifier === undefined && access === 'write') return { ...common, kind: 'image', access };
  if (qualifier === undefined)
    throw new ComputeRefusal(
      'compile error',
      "'image variables not declared 'writeonly' and without a format layout qualifier' : not supported for this version or the enabled extensions",
      position
    );
  const format = formatOfQualifier(qualifier);
  if (!format)
    throw new ComputeRefusal(
      'unsupported',
      `expected an image format this port stores, found ${qualifier} on ${name}`,
      position
    );
  return { ...common, kind: 'image', access, format: format.name };
}

function specializationConstant(global: GlobalNode, id: number): SpecializationConstant {
  const declarator = global.declarators[0]!;
  const value = declarator.value;
  if (value?.kind !== 'constant')
    throw new ComputeRefusal(
      'compile error',
      `expected a constant value for specialization constant ${declarator.name}`,
      global.position
    );
  return { id, name: declarator.name, type: global.type, defaultValue: value.values[0]! };
}

/** The workgroup size once each `local_size_*_id` takes its specialisation constant's value, if given. */
export function specialisedWorkgroupSize(
  program: ComputeProgram,
  valueOf: (id: number) => number | boolean | undefined
): [number, number, number] {
  return program.workgroupSize.map((size, axis) => {
    const id = program.workgroupSizeIds[axis];
    const value = id === undefined ? undefined : valueOf(id);
    return value === undefined ? size : Number(value);
  }) as [number, number, number];
}

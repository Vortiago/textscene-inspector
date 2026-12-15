import type { ConstantNode, Expression, StructNode } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { isImageType, isSamplerType, isTextureType } from '../language/types.js';
import type { BlockPacking } from '../template/blockLayout.js';
import type {
  GlobalNode,
  GlobalQualifiers,
  InterfaceBlockNode,
  TemplateStageNode,
} from '../template/templateTree.js';
import { ComputeRefusal } from './computeRefusal.js';
import { formatOfQualifier, isFormatQualifier } from './cpu/images.js';
import { byteSize, structType, type MemoryType } from './cpu/memory.js';

export type ComputeResourceKind = 'storage buffer' | 'uniform buffer' | 'image' | 'sampled texture';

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
  /** An image's format, as Godot's `DataFormat` names it: `DATA_FORMAT_R32_UINT`. */
  readonly format?: string;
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

/** The program `stage` describes: its resources, workgroup size and specialisation constants. */
export function computeProgram(path: string, stage: TemplateStageNode): ComputeProgram {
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
        workgroupSizeIds[axis] = layoutNumber(declaration.qualifiers, `${name}_id`, declaration.position);
      });
    } else if (declaration.kind === 'interface block') {
      if (hasLayout(declaration.qualifiers, 'push_constant')) {
        const layout = blockLayoutOf(declaration, 'std430', structOf);
        pushConstant = { layout, bytes: byteSize(layout) };
      } else resources.push(blockResource(declaration, structOf));
    } else if (declaration.kind === 'global') {
      const opaque = opaqueResource(declaration);
      if (opaque) resources.push(opaque);
      const id = layoutNumber(declaration.qualifiers, 'constant_id', declaration.position);
      if (id !== undefined) specializationConstants.push(specializationConstant(declaration, id));
    }
  }
  refuseRepeatedBindings(resources);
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
    minimumBytes: byteSize(layout),
    position: block.position,
  };
}

function opaqueResource(global: GlobalNode): ComputeResource | undefined {
  const { type, qualifiers, position } = global;
  const isImage = isImageType(type);
  if (!isImage && !isSamplerType(type) && !isTextureType(type)) return undefined;
  if (global.declarators.length !== 1 || global.declarators[0]!.arraySize !== undefined)
    throw new ComputeRefusal('unsupported', `expected one ${type}, found an array or a list`, position);
  if (!isImage && !/^[iu]?sampler(1D|2D|3D|2DArray)$/.test(type))
    throw new ComputeRefusal(
      'unsupported',
      `expected a combined sampler of 1, 2 or 3 dimensions, found ${type}`,
      position
    );
  const name = global.declarators[0]!.name;
  const common = { ...bindingOf(qualifiers, position), name, type, position };
  if (!isImage) return { ...common, kind: 'sampled texture', access: 'read' };
  const qualifier = qualifiers.layout.find((entry) => isFormatQualifier(entry.name))?.name;
  const format = qualifier === undefined ? undefined : formatOfQualifier(qualifier);
  if (!format)
    throw new ComputeRefusal(
      'unsupported',
      `expected an image format this port stores, found ${qualifier ?? 'none'} on ${name}`,
      position
    );
  return { ...common, kind: 'image', access: accessOf(qualifiers.words), format: format.name };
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

/** Vulkan refuses two descriptors at one set and binding (VUID-VkDescriptorSetLayoutCreateInfo-binding-00279). */
function refuseRepeatedBindings(resources: readonly ComputeResource[]): void {
  const seen = new Set<string>();
  for (const resource of resources) {
    const key = `${resource.set}:${resource.binding}`;
    if (seen.has(key))
      throw new ComputeRefusal(
        'compile error',
        `expected one resource at set ${resource.set}, binding ${resource.binding}, found two`,
        resource.position
      );
    seen.add(key);
  }
}

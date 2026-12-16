import {
  GLSLANG_WORKGROUP_SIZE_AT_MOST,
  PUSH_CONSTANT_ALIGNMENT,
} from '../../godot/rendering/vulkanDriver.js';
import { bindReads, type ConstantScope } from '../language/constantReads.js';
import { NameScope } from '../language/nameScope.js';
import { asWritten, GlslangFolding, type Lanes } from '../language/glslangFolding.js';
import { FRAGMENT_ONLY_FUNCTIONS } from '../language/instructionTable.generated.js';
import type { Expression, Scalar, StructNode } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { everyExpressionIn, isCall } from '../language/treeWalk.js';
import { isImageType, isSamplerType, isTextureType, opaqueTypeInfo } from '../language/types.js';
import { roundUp, type StructOf } from '../template/blockLayout.js';
import type {
  DefaultLayoutNode,
  GlobalNode,
  GlobalQualifiers,
  InterfaceBlockNode,
  TemplateDeclaration,
  TemplateStageNode,
} from '../template/templateTree.js';
import { bindingsBySlot, numberedResources, type BindingSlot } from './bindingSlots.js';
import { blockLayoutOf, defaultsAfter, NO_DEFAULTS, type StorageDefaults } from './blockQualifiers.js';
import { ComputeRefusal } from './computeRefusal.js';
import type { ComputeBinding, ComputeDispatch, SpecializationValue } from './dispatchTypes.js';
import { withGodotExtent, type SlotType } from './imageExtent.js';
import { hasLayout } from '../template/layoutEntries.js';
import { layoutNumber } from './layoutQualifiers.js';
import { formatOfQualifier, isFormatQualifier } from './cpu/images.js';
import { checkLayoutIdentifiers } from './layoutIdentifiers.js';
import { canonicalDispatch } from './canonicalDispatch.js';
import { convertedLane } from './cpu/lanes.js';
import { byteSize, type MemoryType } from './cpu/memory.js';

export type ComputeResourceKind =
  'storage buffer' | 'uniform buffer' | 'image' | 'sampled texture' | 'texture' | 'sampler';

/** Whether the shader reads a resource, writes it, or both, from its `readonly` and `writeonly` words. */
export type ComputeAccess = 'read' | 'write' | 'read write';

/** A descriptor the program binds: what a caller must give at `set` and `binding` before a dispatch. */
export interface ComputeResource {
  /** Its place in `ComputeProgram.resources`. */
  readonly index: number;
  /** Its place in `ComputeProgram.slots`: declarations at one set and binding share one. */
  readonly slot: number;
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

/** One axis of the workgroup: `local_size_x`, which is 1 where the shader names none, and its `_id`. */
export interface WorkgroupAxis {
  readonly size: number;
  /** The specialisation constant that sets the size. */
  readonly id: number | undefined;
}

type Workgroup = readonly [WorkgroupAxis, WorkgroupAxis, WorkgroupAxis];

/** A user's compute shader, compiled: what it binds, its workgroup and its typed stage. */
export interface ComputeProgram {
  readonly path: string;
  readonly workgroup: Workgroup;
  readonly resources: readonly ComputeResource[];
  /** The distinct set and binding pairs of `resources`, in order of first declaration. */
  readonly slots: readonly BindingSlot[];
  /** The bytes of the push constant block, or nothing for a program without one. */
  readonly pushConstant?: { readonly layout: MemoryType & { kind: 'struct' }; readonly bytes: number };
  readonly specializationConstants: readonly SpecializationConstant[];
  /** The typed tree the CPU dispatch runs. It is plain data, so a worker takes it as it is. */
  readonly stage: TemplateStageNode;
}

const LOCAL_SIZES = ['local_size_x', 'local_size_y', 'local_size_z'];

/** `size` of an axis, or nothing when the layout gives none; glslang refuses 0 and a size past its limit. */
function checkedLocalSize(
  name: string,
  axis: number,
  size: number | undefined,
  position: SourcePosition
): number | undefined {
  if (size === undefined) return undefined;
  // The layout check sees only a literal 0, and a folded expression such as `1 - 1` gives 0 too.
  if (size === 0) throw new ComputeRefusal('compile error', `'${name}' : must be at least 1`, position);
  if (size > GLSLANG_WORKGROUP_SIZE_AT_MOST[axis]!)
    throw new ComputeRefusal(
      'compile error',
      "'local_size' : too large; see gl_MaxComputeWorkGroupSize",
      position
    );
  return size;
}

/** glslang gives a compute stage the derivatives only with `GL_NV_compute_shader_derivatives`. */
const DERIVATIVES: readonly string[] = FRAGMENT_ONLY_FUNCTIONS;

/** glslang refuses a derivative in any function, called or not. */
function checkDerivatives(declaration: TemplateDeclaration): void {
  if (declaration.kind !== 'function') return;
  for (const node of everyExpressionIn(declaration.body))
    if (isCall(node) && DERIVATIVES.includes(node.function))
      throw new ComputeRefusal(
        'compile error',
        `'${node.function}' : required extension not requested: GL_NV_compute_shader_derivatives`,
        node.position
      );
}

/** A constructed sampler of a type no declared sampler may take: `sampler2DShadow(tex, smp)`. */
function checkConstructedSamplers(declaration: TemplateDeclaration): void {
  if (declaration.kind !== 'function') return;
  for (const node of everyExpressionIn(declaration.body))
    if (node.type !== 'sampler' && isSamplerType(node.type) && !isSampledTextureSupported(node.type))
      throw unsupportedSampledType(node.type, node.position);
}

const unsupportedSampledType = (type: string, position: SourcePosition) =>
  new ComputeRefusal(
    'unsupported',
    `expected a texture or a combined sampler of 1D, 2D, 3D, Cube, 2DArray, CubeArray, 2DMS or 2DMSArray, found ${type}`,
    position
  );

/**
 * The program `stage` describes: its resources, workgroup size and specialisation constants.
 * @canonical Describe a compute stage's resources, workgroup and specialisation constants
 */
export function computeProgram(path: string, stage: TemplateStageNode): ComputeProgram {
  stage.declarations.forEach(checkLayoutIdentifiers);
  stage.declarations.forEach(checkDerivatives);
  stage.declarations.forEach(checkConstructedSamplers);
  const structOf = structsOf(stage);
  const drafts: ResourceDraft[] = [];
  let workgroup: Workgroup = [NO_SIZE, NO_SIZE, NO_SIZE];
  let pushConstant: ComputeProgram['pushConstant'];
  const specializationConstants: SpecializationConstant[] = [];
  const constants = new ConstantGlobals();
  let defaults: StorageDefaults = NO_DEFAULTS;
  for (const declaration of stage.declarations) {
    switch (declaration.kind) {
      case 'default layout':
        defaults = defaultsAfter(declaration, defaults);
        if (declaration.qualifiers.words.includes('in'))
          workgroup = readWorkgroupLayout(declaration, workgroup);
        break;
      case 'interface block':
        if (hasLayout(declaration.qualifiers, 'push_constant'))
          pushConstant = readPushConstant(declaration, defaults, structOf);
        else drafts.push(readBlock(declaration, defaults, structOf));
        break;
      case 'global':
        readGlobal(declaration, drafts, specializationConstants, constants);
        break;
      default:
        break;
    }
  }
  const { resources, slots } = numberedResources(drafts);
  return {
    path,
    workgroup,
    resources,
    slots,
    ...(pushConstant ? { pushConstant } : {}),
    specializationConstants,
    stage,
  };
}

type ResourceDraft = Omit<ComputeResource, 'index' | 'slot'>;

const NO_SIZE: WorkgroupAxis = { size: 1, id: undefined };

/** The workgroup once a `layout(local_size_*) in;` declaration changes the axes it names. */
function readWorkgroupLayout({ qualifiers, position }: DefaultLayoutNode, before: Workgroup): Workgroup {
  return before.map((axis, index) => {
    const name = LOCAL_SIZES[index]!;
    return {
      size: checkedLocalSize(name, index, layoutNumber(qualifiers, name, position), position) ?? axis.size,
      id: layoutNumber(qualifiers, `${name}_id`, position) ?? axis.id,
    };
  }) as unknown as Workgroup;
}

function readPushConstant(
  block: InterfaceBlockNode,
  defaults: StorageDefaults,
  structOf: StructOf
): NonNullable<ComputeProgram['pushConstant']> {
  const layout = blockLayoutOf(block, defaults.uniform, 'std430', structOf);
  return { layout, bytes: roundUp(byteSize(layout), PUSH_CONSTANT_ALIGNMENT) };
}

/** A global's resource, if it is an opaque one, and its specialisation constant, if it has an id. */
function readGlobal(
  declaration: GlobalNode,
  resources: ResourceDraft[],
  specializationConstants: SpecializationConstant[],
  constants: ConstantGlobals
): void {
  const opaque = opaqueResource(declaration);
  if (opaque) resources.push(opaque);
  const id = layoutNumber(declaration.qualifiers, 'constant_id', declaration.position);
  if (id !== undefined)
    for (const declarator of declaration.declarators)
      specializationConstants.push(specializationConstant(declaration, declarator, id, constants));
  constants.read(declaration);
}

/** The lanes glslang folds each `const` global read so far to, which a later default may read. */
class ConstantGlobals {
  private readonly scope: ConstantScope = new NameScope();
  private readonly folding = new GlslangFolding(asWritten);

  read(global: GlobalNode): void {
    if (!global.qualifiers.words.includes('const')) return;
    for (const { name, arraySize, value } of global.declarators)
      this.scope.declare(name, value && arraySize === undefined ? this.lanesOf(value) : undefined);
  }

  /** The one lane of `value`, or nothing when it does not fold to a scalar. */
  scalarOf(value: Expression): Scalar | undefined {
    const lanes = this.lanesOf(value);
    return lanes?.length === 1 ? lanes[0] : undefined;
  }

  private lanesOf(value: Expression): Lanes | undefined {
    bindReads(value, this.scope, this.folding);
    return this.folding.lanesOf(value);
  }
}

/** Every struct by name, each interface block's type among them. */
export function structsOf(stage: TemplateStageNode): StructOf {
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

function accessOf(words: readonly string[]): ComputeAccess {
  if (words.includes('readonly')) return 'read';
  return words.includes('writeonly') ? 'write' : 'read write';
}

const bindingOf = (qualifiers: GlobalQualifiers, position: SourcePosition) => ({
  set: layoutNumber(qualifiers, 'set', position) ?? 0,
  binding: layoutNumber(qualifiers, 'binding', position) ?? 0,
});

function readBlock(block: InterfaceBlockNode, defaults: StorageDefaults, structOf: StructOf): ResourceDraft {
  const isStorage = block.qualifiers.words.includes('buffer');
  if (!isStorage && !block.qualifiers.words.includes('uniform'))
    throw new ComputeRefusal(
      'unsupported',
      `expected a buffer or uniform block, found ${block.qualifiers.words.join(' ')}`,
      block.position
    );
  // A uniform block defaults to std140 and a storage block to std430 in Vulkan GLSL.
  const layout = blockLayoutOf(
    block,
    isStorage ? defaults.buffer : defaults.uniform,
    isStorage ? 'std430' : 'std140',
    structOf
  );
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

/** The dimensions glslang reads a sampled texture in: `texture2DArray` and `sampler2DMS` among them. */
function isSampledTextureSupported(type: string): boolean {
  const info = opaqueTypeInfo(type);
  if (!info || type.endsWith('Shadow')) return false;
  if (info.texture === '2D' || info.texture === 'Cube') return true;
  return ['1D', '3D'].includes(info.texture) && !info.isArrayed && !info.isMultisample;
}

function opaqueResource(global: GlobalNode): ResourceDraft | undefined {
  const { type, qualifiers, position } = global;
  const isImage = isImageType(type);
  if (!isImage && !isSamplerType(type) && !isTextureType(type)) return undefined;
  if (global.declarators.length !== 1)
    throw new ComputeRefusal('unsupported', `expected one ${type} in a declaration, found a list`, position);
  const { name, arraySize } = global.declarators[0]!;
  if (arraySize !== undefined && type === 'sampler')
    throw new ComputeRefusal('unsupported', `expected one sampler, found an array of them`, position);
  const common = {
    ...bindingOf(qualifiers, position),
    name,
    type,
    position,
    ...(arraySize === undefined ? {} : { count: arraySize }),
  };
  if (type === 'sampler') return { ...common, kind: 'sampler', access: 'read' };
  if (isImage) return imageResource(common, qualifiers);
  if (!isSampledTextureSupported(type)) throw unsupportedSampledType(type, position);
  return { ...common, kind: isTextureType(type) ? 'texture' : 'sampled texture', access: 'read' };
}

/** A storage image: it names its format, unless it is `writeonly`, which takes the bound image's. */
function imageResource(
  common: Pick<ResourceDraft, 'set' | 'binding' | 'name' | 'type' | 'position' | 'count'>,
  qualifiers: GlobalQualifiers
): ResourceDraft {
  const qualifier = qualifiers.layout.find((entry) => isFormatQualifier(entry.name))?.name;
  const access = accessOf(qualifiers.words);
  if (qualifier === undefined && access === 'write') return { ...common, kind: 'image', access };
  if (qualifier === undefined)
    throw new ComputeRefusal(
      'compile error',
      "'image variables not declared 'writeonly' and without a format layout qualifier' : not supported for this version or the enabled extensions",
      common.position
    );
  const format = formatOfQualifier(qualifier);
  if (!format)
    throw new ComputeRefusal(
      'unsupported',
      `expected an image format this port stores, found ${qualifier} on ${common.name}`,
      common.position
    );
  return { ...common, kind: 'image', access, format: format.name };
}

/** A specialisation constant, its default folded as glslang folds a constant initialiser. */
function specializationConstant(
  global: GlobalNode,
  declarator: GlobalNode['declarators'][number],
  id: number,
  constants: ConstantGlobals
): SpecializationConstant {
  const defaultValue = declarator.value && constants.scalarOf(declarator.value);
  if (defaultValue === undefined)
    throw new ComputeRefusal(
      'compile error',
      `expected a constant value for specialization constant ${declarator.name}`,
      global.position
    );
  return { id, name: declarator.name, type: global.type, defaultValue };
}

/** The workgroup size once each `local_size_*_id` takes its specialisation constant's value, if given. */
export function specialisedWorkgroupSize(
  program: ComputeProgram,
  valueOf: (id: number) => number | boolean | undefined
): [number, number, number] {
  return program.workgroup.map(({ size, id }) => {
    const value = id === undefined ? undefined : valueOf(id);
    return value === undefined ? size : specialisedSize(value);
  }) as [number, number, number];
}

/** The values a dispatch gives its specialisation constants, by id; the last of two for one id wins. */
export const specializationValuesOf = (
  given: readonly SpecializationValue[] = []
): ReadonlyMap<number, number | boolean> => new Map(given.map(({ id, value }) => [id, value]));

type Payload = 'buffer' | 'image' | 'images' | 'sampler';

/** The fields of a binding a resource of each kind reads. */
const PAYLOADS_OF_KIND: Readonly<Record<ComputeResourceKind, readonly Payload[]>> = {
  'storage buffer': ['buffer'],
  'uniform buffer': ['buffer'],
  image: ['image', 'images'],
  'sampled texture': ['image', 'images'],
  texture: ['image', 'images'],
  sampler: ['sampler'],
};

/** The fields each slot's resources read, so a run neither copies nor returns a field no resource reads. */
function payloadsBySlot(program: ComputeProgram): Set<Payload>[] {
  const payloads = program.slots.map(() => new Set<Payload>());
  for (const { slot, kind } of program.resources)
    for (const payload of PAYLOADS_OF_KIND[kind]) payloads[slot]!.add(payload);
  return payloads;
}

function withPayloads(binding: ComputeBinding, payloads: ReadonlySet<Payload>): ComputeBinding {
  const kept: { -readonly [K in keyof ComputeBinding]: ComputeBinding[K] } = {
    set: binding.set,
    binding: binding.binding,
  };
  if (payloads.has('buffer') && binding.buffer) kept.buffer = binding.buffer;
  if (payloads.has('image') && binding.image) kept.image = binding.image;
  if (payloads.has('images') && binding.images) kept.images = binding.images;
  if (payloads.has('sampler') && binding.sampler) kept.sampler = binding.sampler;
  return kept;
}

/** `dispatch` as Godot reads it: its declared fields, what binds each slot, sized as Godot sizes it. */
export function declaredDispatch(program: ComputeProgram, dispatch: ComputeDispatch): ComputeDispatch {
  const typeOfSlot: (SlotType | undefined)[] = [];
  for (const resource of program.resources) typeOfSlot[resource.slot] ??= resource;
  const payloads = payloadsBySlot(program);
  const canonical = canonicalDispatch(dispatch);
  const bindings = bindingsBySlot(program.slots, canonical).flatMap((binding, slot) =>
    binding ? [withGodotExtent(withPayloads(binding, payloads[slot]!), typeOfSlot[slot])] : []
  );
  return withDeclaredSpecialization(program, { ...canonical, bindings });
}

/** Each declared id's first value, which Godot type-checks, then its last, which the run takes. */
function withDeclaredSpecialization(program: ComputeProgram, dispatch: ComputeDispatch): ComputeDispatch {
  const given = dispatch.specialization;
  if (!given) return dispatch;
  const declared = new Set<number>();
  for (const constant of program.specializationConstants) declared.add(constant.id);
  for (const axis of program.workgroup) if (axis.id !== undefined) declared.add(axis.id);
  const firsts = new Map<number, SpecializationValue>();
  const lasts = new Map<number, SpecializationValue>();
  for (const entry of given) {
    if (!declared.has(entry.id)) continue;
    if (!firsts.has(entry.id)) firsts.set(entry.id, entry);
    lasts.set(entry.id, entry);
  }
  const checked = [...firsts.values()].filter((first) => first !== lasts.get(first.id));
  return { ...dispatch, specialization: [...checked, ...lasts.values()] };
}

/**
 * The workgroup size `dispatch` runs with.
 * @canonical The workgroup size a compute dispatch runs with
 */
export function workgroupSizeOf(
  program: ComputeProgram,
  dispatch: Pick<ComputeDispatch, 'specialization'>
): [number, number, number] {
  const values = specializationValuesOf(dispatch.specialization);
  return specialisedWorkgroupSize(program, (id) => values.get(id));
}

/** A specialisation value as the `uint` a size takes: a negative `int` wraps to a size no device runs. */
const specialisedSize = (value: number | boolean) =>
  convertedLane(typeof value === 'boolean' ? 'bool' : 'int', 'uint', value) as number;

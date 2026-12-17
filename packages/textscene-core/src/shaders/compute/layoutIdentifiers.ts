import type { ConstantNode } from '../language/shaderTree.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { hasLayout } from '../template/layoutEntries.js';
import type {
  BlockMember,
  DefaultLayoutNode,
  GlobalNode,
  GlobalQualifiers,
  InterfaceBlockNode,
  LayoutEntry,
  TemplateDeclaration,
} from '../template/templateTree.js';
import { ComputeRefusal, type ComputeRefusalKind } from './computeRefusal.js';
import { isFormatQualifier } from './cpu/images.js';

const fail = (kind: ComputeRefusalKind, text: string, position: SourcePosition): never => {
  throw new ComputeRefusal(kind, text, position);
};

const refuse = (token: string, reason: string, position: SourcePosition): never =>
  fail('compile error', `'${token}' : ${reason}`, position);

const STORAGES = ['in', 'out', 'uniform', 'buffer', 'shared', 'const'];
const isUniformOrBuffer = (storage: string | undefined) => storage === 'uniform' || storage === 'buffer';
const MATRIX_AND_PACKING = ['row_major', 'column_major', 'std140', 'std430'];
const LOCAL_SIZES = ['local_size_x', 'local_size_y', 'local_size_z'];

/** The names glslang reads with no value in a compute stage and no extension (ParseHelper.cpp:5613). */
const BARE_NAMES = new Set([...MATRIX_AND_PACKING, 'push_constant', 'quad_derivatives']);

/** Vulkan GLSL removes these two (ParseHelper.cpp:5626). */
const REMOVED_BY_SPIRV = new Set(['packed', 'shared']);

/** The feature name and the extension that a bare name needs (ParseHelper.cpp:5666). */
const BARE_EXTENSIONS = new Map([
  ['scalar', ['scalar block layout', 'GL_EXT_scalar_block_layout']],
  ['buffer_reference', ['buffer_reference', 'GL_EXT_buffer_reference']],
  ['bindless_sampler', ['bindless_sampler', 'GL_ARB_bindless_texture']],
  ['bindless_image', ['bindless_image', 'GL_ARB_bindless_texture']],
  ['bound_sampler', ['bound_sampler', 'GL_ARB_bindless_texture']],
  ['bound_image', ['bound_image', 'GL_ARB_bindless_texture']],
  ['primitive_culling', ['primitive culling', 'GL_EXT_ray_flags_primitive_culling']],
]);

/** The names glslang reads with a value in a compute stage (ParseHelper.cpp:5971). */
const VALUED_NAMES = new Set([
  'offset',
  'align',
  'location',
  'set',
  'binding',
  'constant_id',
  'component',
  'input_attachment_index',
  ...LOCAL_SIZES,
  ...LOCAL_SIZES.map((name) => `${name}_id`),
]);

const requiredExtension = (feature: string, extension: string) =>
  `'${feature}' : required extension not requested: ${extension}`;

function checkBare(name: string, position: SourcePosition): void {
  if (REMOVED_BY_SPIRV.has(name)) refuse(name, 'not allowed when generating SPIR-V', position);
  const extension = name.startsWith('derivative_group_')
    ? ['compute shader derivatives', 'GL_NV_compute_shader_derivatives']
    : BARE_EXTENSIONS.get(name);
  if (extension) fail('compile error', requiredExtension(extension[0]!, extension[1]!), position);
  if (BARE_NAMES.has(name) || isFormatQualifier(name)) return;
  refuse(
    name,
    'unrecognized layout identifier, or qualifier requires assignment (e.g., binding = 4)',
    position
  );
}

function checkValued(name: string, value: LayoutEntry['value'], position: SourcePosition): void {
  const number = value?.kind === 'constant' ? Number((value as ConstantNode).values[0]) : undefined;
  if (number !== undefined && number < 0) refuse('layout-id value', 'cannot be negative', position);
  if (name.startsWith('xfb_'))
    refuse('transform feedback qualifier', 'not supported in this stage: compute', position);
  if (name === 'num_views')
    fail(
      'compile error',
      requiredExtension('num_views', 'Possible extensions include:\nGL_OVR_multiview\nGL_OVR_multiview2'),
      position
    );
  if (name === 'buffer_reference_align')
    fail('compile error', requiredExtension(name, 'GL_EXT_buffer_reference'), position);
  if (LOCAL_SIZES.includes(name) && number === 0) refuse(name, 'must be at least 1', position);
  if (!VALUED_NAMES.has(name))
    refuse(name, 'there is no such layout identifier for this stage taking an assigned value', position);
}

/** The layout identifiers read in order, as glslang reads them: the name, and its value if given. */
function checkEntries(entries: readonly LayoutEntry[], position: SourcePosition): void {
  for (const { name, value } of entries)
    // `shared` is a keyword, so the grammar reads it as a bare name whatever follows it.
    if (value === undefined || name === 'shared') checkBare(name, position);
    else checkValued(name, value, position);
}

/** A local size above 1 or a size id belongs to a standalone layout (ParseHelper.cpp:6895). */
function checkStandaloneOnly(qualifiers: GlobalQualifiers, position: SourcePosition): void {
  const [x, y, z] = LOCAL_SIZES.map((name) => qualifiers.layout.find((entry) => entry.name === name)?.value);
  if ([x, y, z].some((size) => size?.kind === 'constant' && Number(size.values[0]) > 1))
    refuse('local_size', 'can only apply to a standalone qualifier', position);
  if (LOCAL_SIZES.some((name) => hasLayout(qualifiers, `${name}_id`)))
    refuse('local_size id', 'can only apply to a standalone qualifier', position);
}

/** The layout checks that need no type (ParseHelper.cpp:6765). */
function checkLayoutWithStorage(
  qualifiers: GlobalQualifiers,
  storage: string | undefined,
  position: SourcePosition
): void {
  const has = (name: string) => hasLayout(qualifiers, name);
  if (has('component') && !has('location'))
    refuse('component', "must specify 'location' to use 'component'", position);
  if ((has('location') || has('component')) && storage === 'in')
    refuse('location qualifier on input', 'not supported in this stage: compute', position);
  if (has('binding') && !isUniformOrBuffer(storage))
    refuse('binding', 'requires uniform or buffer storage qualifier', position);
  if (!isUniformOrBuffer(storage) && storage !== 'shared') {
    if (MATRIX_AND_PACKING.some(has))
      refuse('layout', 'matrix or packing qualifiers can only be used on a uniform or buffer', position);
    if (has('offset') || has('align'))
      refuse('layout', 'offset/align can only be used on a uniform or buffer', position);
  }
  if (!has('push_constant')) return;
  if (storage !== 'uniform') refuse('push_constant', 'can only be used with a uniform', position);
  if (has('set')) refuse('set', 'cannot be used with push_constant', position);
  if (has('binding')) refuse('binding', 'cannot be used with push_constant', position);
}

/** What a variable's type adds to the layout checks (ParseHelper.cpp:6503). */
interface LayoutTarget {
  readonly storage: string | undefined;
  readonly isBlock: boolean;
  readonly isScalar: boolean;
}

function checkLayoutWithType(
  qualifiers: GlobalQualifiers,
  { storage, isBlock, isScalar }: LayoutTarget,
  position: SourcePosition
): void {
  const has = (name: string) => hasLayout(qualifiers, name);
  if (isBlock && has('component'))
    refuse('component', 'cannot apply to a matrix, structure, or block', position);
  if (isBlock && has('location') && isUniformOrBuffer(storage))
    refuse('location', 'cannot apply to uniform or buffer block', position);
  if (has('push_constant') && !isBlock) refuse('push_constant', 'can only be used with a block', position);
  if (has('input_attachment_index'))
    refuse('input_attachment_index', 'can only be used with a subpass', position);
  if (!has('constant_id')) return;
  if (storage !== 'const') refuse('constant_id', "can only be applied to 'const'-qualified scalar", position);
  if (!isScalar) refuse('constant_id', 'can only be applied to a scalar', position);
}

/** The storage a default layout takes: only these three reach a compute stage. */
const DEFAULT_STORAGES = ['in', 'uniform', 'buffer'];

function checkQuadDerivativesOnInput(
  qualifiers: GlobalQualifiers,
  storage: string | undefined,
  position: SourcePosition
): void {
  if (hasLayout(qualifiers, 'quad_derivatives') && storage !== 'in')
    refuse('quad_derivatives', 'can only apply to input layout', position);
}

function checkDefaultLayout({ qualifiers, position }: DefaultLayoutNode): void {
  checkEntries(qualifiers.layout, position);
  const storage = storageOf(qualifiers);
  if (!storage || !DEFAULT_STORAGES.includes(storage)) return;
  checkQuadDerivativesOnInput(qualifiers, storage, position);
  if (hasLayout(qualifiers, 'offset') || hasLayout(qualifiers, 'align'))
    refuse(
      'layout qualifier',
      'cannot use offset or align qualifiers in a default qualifier declaration (declaration with no type)',
      position
    );
  checkLayoutWithStorage(qualifiers, storage, position);
  if (hasLayout(qualifiers, 'binding'))
    refuse('binding', 'cannot declare a default, include a type or full declaration', position);
  if (hasLayout(qualifiers, 'location'))
    refuse('location/component/index', 'cannot declare a default, use a full declaration', position);
  if (hasLayout(qualifiers, 'push_constant'))
    refuse('push_constant', 'cannot declare a default, can only be used on a block', position);
  if (hasLayout(qualifiers, 'constant_id'))
    refuse('constant_id', 'cannot declare a default, can only be used on a scalar', position);
  if (hasLayout(qualifiers, 'quad_derivatives'))
    fail('pipeline error', 'compute_pipeline_create failed', position);
}

const storageOf = (qualifiers: GlobalQualifiers) => qualifiers.words.find((word) => STORAGES.includes(word));

function checkBlock(block: InterfaceBlockNode): void {
  const { qualifiers, position } = block;
  checkEntries(qualifiers.layout, position);
  checkQuadDerivativesOnInput(qualifiers, storageOf(qualifiers), position);
  checkStandaloneOnly(qualifiers, position);
  for (const member of block.members) if (member.kind === 'block member') checkMember(member);
  const storage = storageOf(qualifiers);
  checkLayoutWithStorage(qualifiers, storage, position);
  checkLayoutWithType(qualifiers, { storage, isBlock: true, isScalar: false }, position);
}

const checkMember = ({ qualifiers, position }: BlockMember) => checkEntries(qualifiers.layout, position);

const SCALARS = new Set(['bool', 'int', 'uint', 'float', 'double']);

function checkGlobal({ qualifiers, type, position }: GlobalNode): void {
  checkEntries(qualifiers.layout, position);
  const storage = storageOf(qualifiers);
  checkQuadDerivativesOnInput(qualifiers, storage, position);
  checkStandaloneOnly(qualifiers, position);
  checkLayoutWithStorage(qualifiers, storage, position);
  checkLayoutWithType(qualifiers, { storage, isBlock: false, isScalar: SCALARS.has(type) }, position);
}

/** Refuses the layout of `declaration` as glslang does, in a compute stage of Vulkan GLSL 4.50. */
export function checkLayoutIdentifiers(declaration: TemplateDeclaration): void {
  if (declaration.kind === 'default layout') checkDefaultLayout(declaration);
  else if (declaration.kind === 'interface block') checkBlock(declaration);
  else if (declaration.kind === 'global') checkGlobal(declaration);
}

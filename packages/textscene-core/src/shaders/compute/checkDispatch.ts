import { TEXTURE_SAMPLE_COUNTS } from '../../godot/rendering/msaa.js';
import {
  PUSH_CONSTANT_BYTES_AT_MOST,
  VULKAN_WORKGROUP_INVOCATIONS_AT_MOST,
  VULKAN_WORKGROUP_SIZE_AT_MOST,
} from '../../godot/rendering/vulkanDriver.js';
import { isMultisampleType, opaqueTypeInfo } from '../language/types.js';
import { bindingBytesOf, bindingsBySlot } from './bindingSlots.js';
import {
  declaredDispatch,
  workgroupSizeOf,
  type ComputeProgram,
  type ComputeResource,
} from './computeProgram.js';
import { CUBE_FACES, formatOfName, type SamplerSettings } from './cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage } from './dispatchTypes.js';
import { shownValue } from './shownValue.js';
import { isObject } from './canonicalDispatch.js';

/** A dispatch that cannot start: a bad group count, or a binding missing, too small or of another kind. */
export class ComputeDispatchError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`expected a dispatch the program can run, found: ${problems.join('; ')}`);
    this.name = 'ComputeDispatchError';
  }
}

const FILTERS: readonly unknown[] = ['nearest', 'linear'] satisfies SamplerSettings['filter'][];
const REPEATS: readonly unknown[] = ['clamp', 'repeat', 'mirror'] satisfies SamplerSettings['repeat'][];

function samplerProblem(where: string, { filter, repeat }: SamplerSettings): string | undefined {
  if (!FILTERS.includes(filter))
    return `${where}: expected a filter of nearest or linear, found ${shownValue(filter)}`;
  if (!REPEATS.includes(repeat))
    return `${where}: expected a repeat of clamp, repeat or mirror, found ${shownValue(repeat)}`;
  return undefined;
}

const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;

/** The getter, not `instanceof`: it refuses a look-alike object and takes a buffer from another realm. */
function isArrayBuffer(value: unknown): value is ArrayBuffer {
  try {
    arrayBufferByteLength.call(value);
    return true;
  } catch {
    // The getter throws for anything but an ArrayBuffer.
    return false;
  }
}

function bindingProblem(resource: ComputeResource, binding: ComputeBinding | undefined): string | undefined {
  const where = `set ${resource.set}, binding ${resource.binding} (${resource.name})`;
  if (!binding) return `${where}: no ${resource.kind} bound`;
  if (resource.kind === 'sampler')
    return binding.sampler ? samplerProblem(where, binding.sampler) : `${where}: expected sampler settings`;
  const isBuffer = resource.kind === 'storage buffer' || resource.kind === 'uniform buffer';
  if (isBuffer && !binding.buffer) return `${where}: expected a buffer, found an image`;
  if (isBuffer && !isArrayBuffer(binding.buffer))
    return `${where}: expected an ArrayBuffer, found ${shownValue(binding.buffer)}`;
  if (isBuffer && binding.buffer!.byteLength < resource.minimumBytes!)
    return `${where}: expected at least ${resource.minimumBytes} bytes, found ${binding.buffer!.byteLength}`;
  if (isBuffer) return undefined;
  if (resource.count !== undefined) return imagesProblem(resource, where, binding.images);
  if (!binding.image) return `${where}: expected an image, found ${binding.images ? 'an array' : 'a buffer'}`;
  return imageProblem(resource, where, binding.image);
}

/** Godot binds an array of images or textures only with one image per element (uniform_set_create). */
function imagesProblem(
  resource: ComputeResource,
  where: string,
  images: readonly ComputeImage[] | undefined
): string | undefined {
  if (!Array.isArray(images) || images.length !== resource.count)
    return `${where}: expected ${resource.count} images, found ${images ? shownValue(images.length) : 'none'}`;
  for (const image of images) {
    const problem = imageProblem(resource, where, image);
    if (problem) return problem;
  }
  return undefined;
}

function sampleCountProblem(resource: ComputeResource, where: string, samples: number): string | undefined {
  if (!TEXTURE_SAMPLE_COUNTS.includes(samples))
    return `${where}: expected 1, 2, 4, 8, 16, 32 or 64 samples, found ${shownValue(samples)}`;
  if (samples > 1 && !isMultisampleType(resource.type ?? ''))
    return `${where}: expected 1 sample for a ${resource.type}, found ${samples}`;
  return undefined;
}

/** Godot refuses a texture whose width, height or depth is under 1 (rendering_device.cpp:922). */
function imageSizeProblem(where: string, image: ComputeImage): string | undefined {
  const axes = { width: image.width, height: image.height, depth: image.depth ?? 1 };
  for (const [axis, size] of Object.entries(axes))
    if (!Number.isInteger(size) || size < 1)
      return `${where}: expected a ${axis} of 1 or more, found ${shownValue(size)}`;
  return undefined;
}

/** Godot refuses a cube whose layers are not whole sets of 6 faces, or whose faces are not square (:937). */
function cubeProblem(resource: ComputeResource, where: string, image: ComputeImage): string | undefined {
  if (opaqueTypeInfo(resource.type ?? '')?.texture !== 'Cube') return undefined;
  const layers = image.depth ?? 1;
  if (layers % CUBE_FACES !== 0)
    return `${where}: expected a multiple of ${CUBE_FACES} layers in a cube, found ${shownValue(layers)}`;
  if (image.width !== image.height)
    return `${where}: expected square cube faces, found ${shownValue(image.width)} by ${shownValue(image.height)}`;
  return undefined;
}

/** Godot 4.6.3 cannot bind an image buffer (rendering_device_driver_vulkan.cpp:4351). */
function imageTypeProblem(resource: ComputeResource, where: string): string | undefined {
  const info = opaqueTypeInfo(resource.type ?? '');
  if (info?.kind === 'image' && info.texture === 'Buffer')
    return `${where}: expected an image type Godot 4.6.3 binds, found ${resource.type}`;
  return undefined;
}

function imageProblem(resource: ComputeResource, where: string, image: ComputeImage): string | undefined {
  if (!isObject(image)) return `${where}: expected an image, found ${shownValue(image)}`;
  if (!isArrayBuffer(image.bytes))
    return `${where}: expected texels in an ArrayBuffer, found ${shownValue(image.bytes)}`;
  const format = formatOfName(image.format);
  if (!format) return `${where}: expected an image format this port reads, found ${shownValue(image.format)}`;
  if (resource.kind === 'image' && resource.format && image.format !== resource.format)
    return `${where}: expected ${resource.format}, found ${shownValue(image.format)}`;
  const settingsProblem =
    (image.sampler && samplerProblem(where, image.sampler)) ??
    imageTypeProblem(resource, where) ??
    imageSizeProblem(where, image) ??
    cubeProblem(resource, where, image);
  if (settingsProblem) return settingsProblem;
  const samples = image.samples ?? 1;
  const samplesProblem = sampleCountProblem(resource, where, samples);
  if (samplesProblem) return samplesProblem;
  const texelBytes = format.channels * format.channelBytes;
  const bytes = image.width * image.height * (image.depth ?? 1) * samples * texelBytes;
  // rendering_device.cpp:1003.
  if (image.bytes.byteLength !== bytes)
    return `${where}: expected ${bytes} bytes of texels, found ${image.bytes.byteLength}`;
  return undefined;
}

/** The workgroup count each axis may reach on every Vulkan device: `maxComputeWorkGroupCount`'s least. */
const GROUPS_PER_AXIS_AT_MOST = 65_535;

/** Godot refuses a zero or an over-limit count of groups (rendering_device.cpp:5530). */
function groupProblems(groups: ComputeDispatch['groups']): string[] {
  if (groups.length !== 3) return [`expected 3 group counts, found ${shownValue(groups.length)}`];
  return groups.flatMap((count, axis) => {
    const name = 'XYZ'[axis];
    if (!Number.isInteger(count) || count < 1)
      return [`expected 1 or more ${name} groups, found ${shownValue(count)}`];
    if (count > GROUPS_PER_AXIS_AT_MOST)
      return [`expected at most ${GROUPS_PER_AXIS_AT_MOST} ${name} groups, found ${shownValue(count)}`];
    return [];
  });
}

/** The most steps a dispatch may set: far below 2 ** 53, where a step count stops counting. */
const STEP_LIMIT_AT_MOST = 2 ** 32;

/** A limit that is not a bounded count would let a shader that never ends run for ever. */
function stepLimitProblems(stepLimit: number | undefined): string[] {
  if (stepLimit === undefined) return [];
  if (!Number.isFinite(stepLimit) || stepLimit <= 0)
    return [`expected a step limit of a finite number above 0, found ${shownValue(stepLimit)}`];
  if (stepLimit > STEP_LIMIT_AT_MOST)
    return [`expected a step limit of at most ${STEP_LIMIT_AT_MOST}, found ${stepLimit}`];
  return [];
}

/** A workgroup of no invocation, or of more than a device runs, fails pipeline creation. */
function workgroupSizeProblems(program: ComputeProgram, dispatch: ComputeDispatch): string[] {
  const size = workgroupSizeOf(program, dispatch);
  const axes = size.flatMap((count, axis) => {
    const name = `local_size_${'xyz'[axis]}`;
    if (count < 1) return [`expected 1 or more invocations in ${name}, found ${count}`];
    if (count > VULKAN_WORKGROUP_SIZE_AT_MOST)
      return [`expected at most ${VULKAN_WORKGROUP_SIZE_AT_MOST} invocations in ${name}, found ${count}`];
    return [];
  });
  if (axes.length > 0) return axes;
  const invocations = size.reduce((product, count) => product * count, 1);
  return invocations > VULKAN_WORKGROUP_INVOCATIONS_AT_MOST
    ? [
        `expected at most ${VULKAN_WORKGROUP_INVOCATIONS_AT_MOST} invocations in a workgroup, found ${invocations}`,
      ]
    : [];
}

/** Godot refuses a push constant over its limit or of another size than the pipeline's, or none it needs. */
function pushConstantProblems(program: ComputeProgram, pushConstant: ArrayBuffer | undefined): string[] {
  const required = program.pushConstant?.bytes ?? 0;
  if (!pushConstant)
    return required === 0
      ? []
      : [
          "The shader in this pipeline requires a push constant to be set before drawing, but it's not present.",
        ];
  if (!isArrayBuffer(pushConstant))
    return [`expected a push constant in an ArrayBuffer, found ${shownValue(pushConstant)}`];
  // rendering_device.cpp:5505, then :5509.
  if (pushConstant.byteLength > PUSH_CONSTANT_BYTES_AT_MOST)
    return [
      `Push constants can't be bigger than ${PUSH_CONSTANT_BYTES_AT_MOST} bytes to maintain compatibility.`,
    ];
  if (pushConstant.byteLength === required) return [];
  return [
    `This compute pipeline requires (${required}) bytes of push constant data, supplied: (${pushConstant.byteLength})`,
  ];
}

/** The type of each specialisation constant by id; a workgroup size set by an id is a `uint`. */
function specializationTypes(program: ComputeProgram): ReadonlyMap<number, string> {
  const types = new Map<number, string>();
  for (const constant of program.specializationConstants) types.set(constant.id, constant.type);
  for (const axis of program.workgroup)
    if (axis.id !== undefined && !types.has(axis.id)) types.set(axis.id, 'uint');
  return types;
}

/** A JavaScript number is Godot's INT when whole, so a whole number also passes for a `float`. */
function isOfType(value: number | boolean, type: string): boolean {
  if (type === 'bool') return typeof value === 'boolean';
  if (typeof value === 'boolean') return false;
  return type === 'float' || Number.isInteger(value);
}

/** Godot checks the first value for each declared id against its type (rendering_device.cpp:4333). */
function specializationProblems(program: ComputeProgram, given: ComputeDispatch['specialization']): string[] {
  const types = specializationTypes(program);
  const firstValues = new Map<number, number | boolean>();
  for (const { id, value } of given ?? [])
    if (types.has(id) && !firstValues.has(id)) firstValues.set(id, value);
  // Every entry, not only the first Godot checks: a worker clones each value the dispatch keeps.
  const problems = (given ?? []).flatMap(({ id, value }) =>
    typeof value === 'number' || typeof value === 'boolean'
      ? []
      : [`specialisation constant ${id}: expected a number or a boolean, found ${shownValue(value)}`]
  );
  for (const [id, type] of types) {
    const value = firstValues.get(id);
    if (value !== undefined && !isOfType(value, type))
      problems.push(`Specialization constant provided for id (${id}) is of the wrong type.`);
  }
  return problems;
}

/** The images a dispatch may bind in all, each a texel reader per run: a host bound, not Godot's. */
const IMAGES_PER_DISPATCH_AT_MOST = 16_384;

const IMAGE_KINDS: ReadonlySet<string> = new Set(['image', 'texture', 'sampled texture']);

function imageCountProblems(program: ComputeProgram): string[] {
  let images = 0;
  for (const { kind, count } of program.resources) if (IMAGE_KINDS.has(kind)) images += count ?? 1;
  if (images <= IMAGES_PER_DISPATCH_AT_MOST) return [];
  return [`expected at most ${IMAGES_PER_DISPATCH_AT_MOST} images in a dispatch, found ${images}`];
}

/** The bytes a dispatch may bind: each binding is copied, at a slot or into a worker, once per entry. */
const BOUND_BYTES_PER_DISPATCH_AT_MOST = 2 ** 28;

function boundBytesProblems(bindings: readonly ComputeBinding[]): string[] {
  const bytes = bindingBytesOf(bindings);
  if (bytes <= BOUND_BYTES_PER_DISPATCH_AT_MOST) return [];
  return [`expected at most ${BOUND_BYTES_PER_DISPATCH_AT_MOST} bytes bound in a dispatch, found ${bytes}`];
}

const isWholeNumber = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0;

function traceProblems(trace: ComputeDispatch['trace']): string[] {
  if (!trace) return [];
  const { group, lane } = trace;
  return [
    ...(Array.isArray(group) && group.length === 3 && group.every(isWholeNumber)
      ? []
      : [`expected a traced group of 3 whole numbers, found ${shownValue(group)}`]),
    ...(isWholeNumber(lane) ? [] : [`expected a traced lane of a whole number, found ${shownValue(lane)}`]),
  ];
}

/** The fields every later check reads without a guard: an object with an array of binding objects. */
function shapeProblems(given: ComputeDispatch): string[] {
  if (!isObject(given)) return [`expected a dispatch object, found ${shownValue(given)}`];
  if (!Array.isArray(given.bindings))
    return [`expected an array of bindings, found ${shownValue(given.bindings)}`];
  const stray = given.bindings.findIndex((binding) => !isObject(binding));
  if (stray === -1) return [];
  return [`expected binding ${stray} to be an object, found ${shownValue(given.bindings[stray])}`];
}

/** `given` as the program reads it, checked: a program of too many images is refused before a read. */
export function checkedDispatch(program: ComputeProgram, given: ComputeDispatch): ComputeDispatch {
  const programProblems = [...shapeProblems(given), ...imageCountProblems(program)];
  if (programProblems.length > 0) throw new ComputeDispatchError(programProblems);
  const dispatch = declaredDispatch(program, given);
  checkDispatch(program, dispatch);
  return dispatch;
}

/** Throws `ComputeDispatchError` for a bad group count, or a missing, short or mismatched binding. */
function checkDispatch(program: ComputeProgram, dispatch: ComputeDispatch): void {
  const bound = bindingsBySlot(program.slots, dispatch);
  const problems = [
    ...groupProblems(dispatch.groups),
    ...stepLimitProblems(dispatch.stepLimit),
    ...traceProblems(dispatch.trace),
    ...workgroupSizeProblems(program, dispatch),
    ...pushConstantProblems(program, dispatch.pushConstant),
    ...specializationProblems(program, dispatch.specialization),
    ...bindingAndByteProblems(program.resources, bound, dispatch.bindings),
  ];
  if (problems.length > 0) throw new ComputeDispatchError(problems);
}

/** Bytes are counted only once every binding has its declared shape, so no miscounted array is walked. */
function bindingAndByteProblems(
  resources: readonly ComputeResource[],
  bound: readonly (ComputeBinding | undefined)[],
  bindings: readonly ComputeBinding[]
): string[] {
  const problems = bindingProblems(resources, bound);
  return problems.length > 0 ? problems : boundBytesProblems(bindings);
}

function bindingProblems(
  resources: readonly ComputeResource[],
  bound: readonly (ComputeBinding | undefined)[]
): string[] {
  return resources.flatMap((resource) => bindingProblem(resource, bound[resource.slot]) ?? []);
}

/** Throws for a binding short of the layout its specialisation gives a block, before a run reads it. */
export function checkSpecialisedBindings(
  resources: readonly ComputeResource[],
  bound: readonly (ComputeBinding | undefined)[]
): void {
  const problems = bindingProblems(resources, bound);
  if (problems.length > 0) throw new ComputeDispatchError(problems);
}

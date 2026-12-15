import { perObject } from '@textscene/utils/perObject';
import { TEXTURE_SAMPLE_COUNTS } from '../../godot/rendering/msaa.js';
import {
  VULKAN_BUFFER_ALIGNMENT,
  VULKAN_WORKGROUP_INVOCATIONS_AT_MOST,
  VULKAN_WORKGROUP_SIZE_AT_MOST,
} from '../../godot/rendering/vulkanDriver.js';
import { isMultisampleType } from '../language/types.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { roundUp } from '../template/blockLayout.js';
import { specialisedWorkgroupSize, type ComputeProgram, type ComputeResource } from './computeProgram.js';
import { CompiledProgram, type SpecializationValues } from './cpu/compiledProgram.js';
import type { ComputeTraceEntry, ComputeTraceTarget, RunState } from './cpu/frame.js';
import { BoundImage, DEFAULT_SAMPLER, formatOfName, type SamplerSettings } from './cpu/images.js';
import { BoundMemory } from './cpu/memory.js';
import { runGroups, type GroupRange } from './cpu/runDispatch.js';

/** An image's texels, row by row, each layer or slice after the last; a texel's samples run one by one. */
export interface ComputeImage {
  readonly width: number;
  readonly height: number;
  /** Layers or depth; 1 where the caller gives none. */
  readonly depth?: number;
  /** Godot's `DataFormat` name, `DATA_FORMAT_R32_UINT`. */
  readonly format: string;
  readonly bytes: ArrayBuffer;
  readonly sampler?: SamplerSettings;
  /** The values each texel holds, 1 where the caller gives none; more only for a multisample texture. */
  readonly samples?: number;
}

/** What a caller binds at one set and binding: a buffer's bytes or an image. */
export interface ComputeBinding {
  readonly set: number;
  readonly binding: number;
  readonly buffer?: ArrayBuffer;
  readonly image?: ComputeImage;
  /** One image per element of an array of images or textures. */
  readonly images?: readonly ComputeImage[];
  /** A `sampler` resource's settings, which a texture read through `sampler2D(texture, sampler)` takes. */
  readonly sampler?: SamplerSettings;
}

export interface SpecializationValue {
  readonly id: number;
  readonly value: number | boolean;
}

/** One dispatch: the workgroup counts, what it binds, and what may change from one dispatch to the next. */
export interface ComputeDispatch {
  readonly groups: readonly [number, number, number];
  readonly bindings: readonly ComputeBinding[];
  readonly pushConstant?: ArrayBuffer;
  readonly specialization?: readonly SpecializationValue[];
  /** Loop passes and calls the dispatch may run before it stops; a runaway loop ends there. */
  readonly stepLimit?: number;
  /** One invocation whose statements the result lists; a traced dispatch runs on the CPU. */
  readonly trace?: ComputeTraceTarget;
}

/** Where a dispatch ran: on the CPU in the calling thread or over workers, or as WebGL2 draws. */
export type ComputePath = 'cpu' | 'cpu workers' | 'webgl2';

/** What a dispatch wrote and what it cost. The caller's buffers are left as they were. */
export interface ComputeResult {
  readonly bindings: readonly ComputeBinding[];
  readonly path: ComputePath;
  /** Why this path ran. */
  readonly reason: string;
  /** `steps` counts loop passes and calls; the WebGL2 path counts none. */
  readonly statistics: { readonly groups: number; readonly invocations: number; readonly steps?: number };
  /** Accesses out of range, which read zero and write nothing; the WebGL2 path counts none. */
  readonly invalidAccesses?: number;
  readonly firstInvalidAccess?: SourcePosition;
  /** The traced invocation's statements in the order it ran them. */
  readonly trace?: readonly ComputeTraceEntry[];
}

/** A dispatch that cannot start: a bad group count, or a binding missing, too small or of another kind. */
export class ComputeDispatchError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`expected a dispatch the program can run, found: ${problems.join('; ')}`);
    this.name = 'ComputeDispatchError';
  }
}

/** A dispatch with no limit of its own stops after this many loop passes and calls. */
export const DEFAULT_STEP_LIMIT = 100_000_000;

/** One compilation for each set of specialisation values a caller dispatches with. */
const compilationsOf = perObject((_program: ComputeProgram) => new Map<string, CompiledProgram>());

/** The compiled program for `values`, compiled once. */
function compiledFor(
  program: ComputeProgram,
  specialization: readonly SpecializationValue[] = [],
  isTraced: boolean
): CompiledProgram {
  const byValues = compilationsOf(program);
  const key = `${isTraced}${JSON.stringify(specialization)}`;
  const cached = byValues.get(key);
  if (cached) return cached;
  const values: SpecializationValues = new Map(specialization.map(({ id, value }) => [id, value]));
  const compiled = new CompiledProgram(program, values, isTraced);
  byValues.set(key, compiled);
  return compiled;
}

export const keyOf = ({ set, binding }: { set: number; binding: number }) => `${set}:${binding}`;

function bindingProblem(resource: ComputeResource, binding: ComputeBinding | undefined): string | undefined {
  const where = `set ${resource.set}, binding ${resource.binding} (${resource.name})`;
  if (!binding) return `${where}: no ${resource.kind} bound`;
  if (resource.kind === 'sampler') return binding.sampler ? undefined : `${where}: expected sampler settings`;
  const isBuffer = resource.kind === 'storage buffer' || resource.kind === 'uniform buffer';
  if (isBuffer && !binding.buffer) return `${where}: expected a buffer, found an image`;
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
  if (!images || images.length !== resource.count)
    return `${where}: expected ${resource.count} images, found ${images?.length ?? 'none'}`;
  for (const image of images) {
    const problem = imageProblem(resource, where, image);
    if (problem) return problem;
  }
  return undefined;
}

function sampleCountProblem(resource: ComputeResource, where: string, samples: number): string | undefined {
  if (!TEXTURE_SAMPLE_COUNTS.includes(samples))
    return `${where}: expected 1, 2, 4, 8, 16, 32 or 64 samples, found ${samples}`;
  if (samples > 1 && !isMultisampleType(resource.type ?? ''))
    return `${where}: expected 1 sample for a ${resource.type}, found ${samples}`;
  return undefined;
}

function imageProblem(resource: ComputeResource, where: string, image: ComputeImage): string | undefined {
  const format = formatOfName(image.format);
  if (!format) return `${where}: expected an image format this port reads, found ${image.format}`;
  if (resource.kind === 'image' && resource.format && image.format !== resource.format)
    return `${where}: expected ${resource.format}, found ${image.format}`;
  const samples = image.samples ?? 1;
  const samplesProblem = sampleCountProblem(resource, where, samples);
  if (samplesProblem) return samplesProblem;
  const texelBytes = format.channels * format.channelBytes;
  const bytes = image.width * image.height * (image.depth ?? 1) * samples * texelBytes;
  if (image.bytes.byteLength < bytes)
    return `${where}: expected at least ${bytes} bytes of texels, found ${image.bytes.byteLength}`;
  return undefined;
}

/** Godot rounds a buffer's size up, so a runtime-sized array's `length()` counts the padding too. */
const aligned = (buffer: ArrayBuffer) =>
  buffer.byteLength % VULKAN_BUFFER_ALIGNMENT === 0 ? buffer : alignedCopy(buffer);

function alignedCopy(buffer: ArrayBuffer): ArrayBuffer {
  const aligned = new ArrayBuffer(roundUp(buffer.byteLength, VULKAN_BUFFER_ALIGNMENT));
  new Uint8Array(aligned).set(new Uint8Array(buffer));
  return aligned;
}

/** How one batch of a dispatch binds and reports its bytes. */
export interface BatchOptions {
  /** The dispatch is this batch's own clone, as a worker receives it, so its bytes need no copy. */
  readonly ownsBytes?: boolean;
  /** Report which bytes the batch stored, so batches merge as one run in group order. */
  readonly recordsWrites?: boolean;
}

/** The bound bytes, copied unless the batch owns them, so the dispatch leaves the caller's. */
function boundState(
  program: ComputeProgram,
  dispatch: ComputeDispatch,
  byKey: ReadonlyMap<string, ComputeBinding>,
  { ownsBytes = false, recordsWrites = false }: BatchOptions
) {
  // A structured clone keeps one buffer bound at two bindings as one, so the second use is copied.
  const claimed = new Set<ArrayBuffer>();
  const isOwned = (bytes: ArrayBuffer) => {
    if (!ownsBytes || claimed.has(bytes)) return false;
    claimed.add(bytes);
    return true;
  };
  const byBinding = new Map<string, BoundMemory>();
  const memories = program.resources.map((resource) => {
    const key = keyOf(resource);
    const buffer = byKey.get(key)?.buffer;
    if (!buffer) return undefined;
    // Two blocks at one binding alias one buffer, as Godot's shader compiler accepts.
    const memory =
      byBinding.get(key) ?? new BoundMemory(isOwned(buffer) ? aligned(buffer) : alignedCopy(buffer));
    if (recordsWrites && !memory.written) memory.recordWrites();
    byBinding.set(key, memory);
    return memory;
  });
  const samplers = program.resources.map((resource) => byKey.get(keyOf(resource))?.sampler);
  // Two declarations at one binding bind one image, as they alias one buffer above.
  const imagesByBinding = new Map<string, BoundImage[] | undefined>();
  const images = program.resources.map((resource) => {
    const key = keyOf(resource);
    if (imagesByBinding.has(key)) return imagesByBinding.get(key);
    const binding = byKey.get(key);
    const given = binding?.images ?? (binding?.image ? [binding.image] : undefined);
    const bound = given?.map((image) => {
      const each = boundImageOver(image, isOwned(image.bytes) ? image.bytes : image.bytes.slice(0));
      if (recordsWrites) each.recordWrites();
      return each;
    });
    imagesByBinding.set(key, bound);
    return bound;
  });
  const pushBytes = dispatch.pushConstant?.slice(0) ?? new ArrayBuffer(0);
  return { memories: [...memories, new BoundMemory(pushBytes)], images, samplers };
}

const boundImageOver = (image: ComputeImage, bytes: ArrayBuffer) =>
  new BoundImage(
    bytes,
    formatOfName(image.format)!,
    image.width,
    image.height,
    image.depth ?? 1,
    image.sampler ?? DEFAULT_SAMPLER,
    image.samples ?? 1
  );

/** The workgroup count each axis may reach on every Vulkan device: `maxComputeWorkGroupCount`'s least. */
const GROUPS_PER_AXIS_AT_MOST = 65_535;

/** Godot refuses a zero or an over-limit count of groups (rendering_device.cpp:5530). */
function groupProblems(groups: ComputeDispatch['groups']): string[] {
  return groups.flatMap((count, axis) => {
    const name = 'XYZ'[axis];
    if (!Number.isInteger(count) || count < 1) return [`expected 1 or more ${name} groups, found ${count}`];
    if (count > GROUPS_PER_AXIS_AT_MOST)
      return [`expected at most ${GROUPS_PER_AXIS_AT_MOST} ${name} groups, found ${count}`];
    return [];
  });
}

/** A workgroup of no invocation, or of more than a device runs, fails pipeline creation. */
function workgroupSizeProblems(program: ComputeProgram, dispatch: ComputeDispatch): string[] {
  const size = specialisedWorkgroupSize(
    program,
    (id) => dispatch.specialization?.find((constant) => constant.id === id)?.value
  );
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

/** Godot refuses a push constant of another size than the pipeline's, or none (rendering_device.cpp:5509). */
function pushConstantProblems(program: ComputeProgram, pushConstant: ArrayBuffer | undefined): string[] {
  const required = program.pushConstant?.bytes;
  if (required === undefined) return [];
  if (!pushConstant)
    return [
      "The shader in this pipeline requires a push constant to be set before drawing, but it's not present.",
    ];
  if (pushConstant.byteLength === required) return [];
  return [
    `This compute pipeline requires (${required}) bytes of push constant data, supplied: (${pushConstant.byteLength})`,
  ];
}

/** Throws `ComputeDispatchError` for a bad group count, or a missing, short or mismatched binding. */
export function checkDispatch(program: ComputeProgram, dispatch: ComputeDispatch): void {
  const byKey = bindingsByKey(dispatch);
  const problems = [
    ...groupProblems(dispatch.groups),
    ...workgroupSizeProblems(program, dispatch),
    ...pushConstantProblems(program, dispatch.pushConstant),
    ...program.resources.flatMap((resource) => bindingProblem(resource, byKey.get(keyOf(resource))) ?? []),
  ];
  if (problems.length > 0) throw new ComputeDispatchError(problems);
}

export const bindingsByKey = (dispatch: ComputeDispatch) =>
  new Map(dispatch.bindings.map((binding) => [keyOf(binding), binding]));

export const groupCountOf = (dispatch: ComputeDispatch) =>
  dispatch.groups[0] * dispatch.groups[1] * dispatch.groups[2];

/** The invocations of `groups` workgroups of `workgroupSize`. */
export const invocationsOf = (workgroupSize: readonly number[], groups: number) =>
  groups * workgroupSize.reduce((product, size) => product * size, 1);

/** `base` with each byte array of `given` replaced by `bytesAt(original, element)`; a sampler stands. */
export function withBindingBytes(
  given: ComputeBinding,
  base: ComputeBinding,
  bytesAt: (original: ArrayBuffer, element: number) => ArrayBuffer
): ComputeBinding {
  if (given.sampler) return given;
  if (given.images)
    return {
      ...base,
      images: given.images.map((image, element) => ({
        ...base.images![element]!,
        bytes: bytesAt(image.bytes, element),
      })),
    };
  if (given.buffer) return { ...base, buffer: bytesAt(given.buffer, 0) };
  return { ...base, image: { ...base.image!, bytes: bytesAt(given.image!.bytes, 0) } };
}

/** What the workgroups of one range wrote and what they cost, every count the CPU path keeps given. */
export interface GroupsResult extends Omit<ComputeResult, 'path' | 'reason'> {
  readonly statistics: { readonly groups: number; readonly invocations: number; readonly steps: number };
  readonly invalidAccesses: number;
  /** Per binding and element, the mask of bytes stored, when the batch records writes. */
  readonly writes?: readonly (readonly ArrayBuffer[])[];
  readonly lastStep?: SourcePosition;
}

/** Runs the workgroups of `range` on the CPU in this thread, over copies of the bound bytes. */
export function dispatchGroups(
  program: ComputeProgram,
  dispatch: ComputeDispatch,
  range: GroupRange,
  options: BatchOptions = {}
): GroupsResult {
  const byKey = bindingsByKey(dispatch);
  const compiled = compiledFor(program, dispatch.specialization, dispatch.trace !== undefined);
  const { memories, images, samplers } = boundState(program, dispatch, byKey, options);
  const run: RunState = {
    memories,
    images,
    samplers,
    groupCount: dispatch.groups,
    workgroupSize: compiled.workgroupSize,
    steps: 0,
    stepLimit: dispatch.stepLimit ?? DEFAULT_STEP_LIMIT,
    invalidAccesses: 0,
    ...(dispatch.trace ? { traceTarget: dispatch.trace } : {}),
  };
  runGroups(compiled, run, range);
  const keys = program.resources.map(keyOf);
  const written = program.resources.flatMap((_, index) => {
    if (keys.indexOf(keys[index]!) !== index) return [];
    const memory = memories[index];
    const bound = images[index] ?? (memory ? [memory] : []);
    return [bound.map((each) => each.written?.buffer)];
  });
  const bindings = program.resources.flatMap((resource, index): ComputeBinding[] => {
    if (keys.indexOf(keys[index]!) !== index) return [];
    const given = byKey.get(keyOf(resource))!;
    const bound = images[index];
    return [
      withBindingBytes(given, given, (original, element) =>
        bound ? bound[element]!.bytes : trimmed(memories[index]!.bytes, original.byteLength)
      ),
    ];
  });
  const groups = range.end - range.first;
  const invocations = invocationsOf(compiled.workgroupSize, groups);
  return {
    bindings,
    statistics: { groups, invocations, steps: run.steps },
    invalidAccesses: run.invalidAccesses,
    ...(options.recordsWrites ? { writes: written as ArrayBuffer[][] } : {}),
    ...(run.lastStep ? { lastStep: run.lastStep } : {}),
    ...(run.firstInvalidAccess ? { firstInvalidAccess: run.firstInvalidAccess } : {}),
    ...(run.trace ? { trace: run.trace } : {}),
  };
}

/** The bytes the caller bound, without the alignment padding, copied only when there is padding. */
const trimmed = (bytes: ArrayBuffer, byteLength: number) =>
  bytes.byteLength === byteLength ? bytes : bytes.slice(0, byteLength);

/** Why a dispatch ran on the CPU in this thread. */
const IN_THREAD_REASON = 'the host gave no worker, so the CPU dispatch runs in this thread';

/** Runs every workgroup on the CPU in this thread; throws `ComputeDispatchError` for a binding problem. */
export function dispatchCompute(program: ComputeProgram, dispatch: ComputeDispatch): ComputeResult {
  checkDispatch(program, dispatch);
  const result = dispatchGroups(program, dispatch, { first: 0, end: groupCountOf(dispatch) });
  return { ...result, path: 'cpu', reason: IN_THREAD_REASON };
}

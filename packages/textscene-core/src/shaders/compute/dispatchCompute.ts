import { perObject } from '@textscene/utils/perObject';
import { VULKAN_BUFFER_ALIGNMENT } from '../../godot/rendering/vulkanDriver.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { roundUp } from '../template/blockLayout.js';
import { bindingsBySlot } from './bindingSlots.js';
import { checkDispatch } from './checkDispatch.js';
import { specializationValuesOf, type ComputeProgram } from './computeProgram.js';
import { CompiledProgram } from './cpu/compiledProgram.js';
import type { ComputeTraceEntry, RunState } from './cpu/frame.js';
import { BoundImage, DEFAULT_SAMPLER, formatOfName } from './cpu/images.js';
import { BoundMemory } from './cpu/memory.js';
import { runGroups, type GroupRange } from './cpu/runDispatch.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage, SpecializationValue } from './dispatchTypes.js';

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

/** A dispatch with no limit of its own stops after this many loop passes and calls. */
export const DEFAULT_STEP_LIMIT = 100_000_000;

/** One compilation for each set of specialisation values a caller dispatches with. */
const compilationsOf = perObject((_program: ComputeProgram) => new Map<string, CompiledProgram>());

/** The compiled program for `specialization`, compiled once. */
function compiledFor(
  program: ComputeProgram,
  specialization: readonly SpecializationValue[] = [],
  isTraced: boolean
): CompiledProgram {
  const byValues = compilationsOf(program);
  const key = `${isTraced}${JSON.stringify(specialization)}`;
  const cached = byValues.get(key);
  if (cached) return cached;
  const compiled = new CompiledProgram(program, specializationValuesOf(specialization), isTraced);
  byValues.set(key, compiled);
  return compiled;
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

/** What one slot holds in a batch: its buffer's memory, or its images. */
interface BoundSlot {
  readonly memory?: BoundMemory;
  readonly images?: BoundImage[];
}

/** The bound bytes of each slot, copied unless the batch owns them, so the dispatch leaves the caller's. */
function boundSlots(
  program: ComputeProgram,
  given: readonly (ComputeBinding | undefined)[],
  { ownsBytes = false, recordsWrites = false }: BatchOptions
): BoundSlot[] {
  // A structured clone keeps one buffer bound at two bindings as one, so the second use is copied.
  const claimed = new Set<ArrayBuffer>();
  const isOwned = (bytes: ArrayBuffer) => {
    if (!ownsBytes || claimed.has(bytes)) return false;
    claimed.add(bytes);
    return true;
  };
  const isStored = program.slots.map((_, slot) =>
    program.resources.some((resource) => resource.slot === slot && resource.access !== 'read')
  );
  const memories = given.map((binding, slot) => {
    const buffer = binding?.buffer;
    if (!buffer) return undefined;
    const memory = new BoundMemory(isOwned(buffer) ? aligned(buffer) : alignedCopy(buffer));
    if (recordsWrites && isStored[slot]) memory.recordWrites();
    return memory;
  });
  return given.map((binding, slot) => {
    const images = binding?.images ?? (binding?.image ? [binding.image] : undefined);
    return {
      ...(memories[slot] ? { memory: memories[slot] } : {}),
      ...(images
        ? {
            images: images.map((image) => {
              const each = boundImageOver(image, isOwned(image.bytes) ? image.bytes : image.bytes.slice(0));
              if (recordsWrites && isStored[slot]) each.recordWrites();
              return each;
            }),
          }
        : {}),
    };
  });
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

export const groupCountOf = (dispatch: ComputeDispatch) =>
  dispatch.groups[0] * dispatch.groups[1] * dispatch.groups[2];

/** The invocations of `groups` workgroups of `workgroupSize`. */
export const invocationCount = (workgroupSize: readonly number[], groups: number) =>
  groups * workgroupSize.reduce((product, size) => product * size, 1);

/** `base` with each byte array of `given` replaced by `bytesAt(original, element)`; a sampler stands. */
export function withBindingBytes(
  given: ComputeBinding,
  bytesAt: (original: ArrayBuffer, element: number) => ArrayBuffer,
  base: ComputeBinding = given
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
  /** Per binding and element, the mask of bytes stored: nothing where the program never stores. */
  readonly writes?: readonly (readonly (ArrayBuffer | undefined)[])[];
  readonly lastStep?: SourcePosition;
}

/** Runs the workgroups of `range` on the CPU in this thread, over copies of the bound bytes. */
export function dispatchGroups(
  program: ComputeProgram,
  dispatch: ComputeDispatch,
  range: GroupRange,
  options: BatchOptions = {}
): GroupsResult {
  const given = bindingsBySlot(program.slots, dispatch);
  const compiled = compiledFor(program, dispatch.specialization, dispatch.trace !== undefined);
  if (compiled.mainWaits || dispatch.trace) compiled.checkWorkgroupLanes();
  const slots = boundSlots(program, given, options);
  const pushBytes = dispatch.pushConstant?.slice(0) ?? new ArrayBuffer(0);
  const run: RunState = {
    memories: [
      ...program.resources.map((resource) => slots[resource.slot]!.memory),
      new BoundMemory(pushBytes),
    ],
    images: program.resources.map((resource) => slots[resource.slot]!.images),
    samplers: program.resources.map((resource) => given[resource.slot]?.sampler),
    groupCount: dispatch.groups,
    workgroupSize: compiled.workgroupSize,
    steps: 0,
    stepLimit: dispatch.stepLimit ?? DEFAULT_STEP_LIMIT,
    invalidAccesses: 0,
    ...(dispatch.trace ? { traceTarget: dispatch.trace } : {}),
  };
  runGroups(compiled, run, range);
  const bindings = slots.map(({ memory, images }, slot) =>
    withBindingBytes(given[slot]!, (original, element) =>
      images ? images[element]!.bytes : trimmed(memory!.bytes, original.byteLength)
    )
  );
  const groups = range.end - range.first;
  return {
    bindings,
    statistics: { groups, invocations: invocationCount(compiled.workgroupSize, groups), steps: run.steps },
    invalidAccesses: run.invalidAccesses,
    ...(options.recordsWrites ? { writes: slots.map(writtenMasks) } : {}),
    ...(run.lastStep ? { lastStep: run.lastStep } : {}),
    ...(run.firstInvalidAccess ? { firstInvalidAccess: run.firstInvalidAccess } : {}),
    ...(run.trace ? { trace: run.trace } : {}),
  };
}

const writtenMasks = ({ memory, images }: BoundSlot) =>
  // `recordWrites` makes each mask over a plain `ArrayBuffer`.
  (images ?? (memory ? [memory] : [])).map((each) => each.written?.buffer as ArrayBuffer | undefined);

/** The bytes the caller bound, without the alignment padding, copied only when there is padding. */
const trimmed = (bytes: ArrayBuffer, byteLength: number) =>
  bytes.byteLength === byteLength ? bytes : bytes.slice(0, byteLength);

/** Why a dispatch ran on the CPU in this thread. */
const IN_THREAD_REASON = 'the host gave no worker, so the CPU dispatch runs in this thread';

/** Runs every workgroup in this thread, for a dispatch `checkDispatch` has passed. */
export function dispatchChecked(program: ComputeProgram, dispatch: ComputeDispatch): ComputeResult {
  const result = dispatchGroups(program, dispatch, { first: 0, end: groupCountOf(dispatch) });
  return { ...result, path: 'cpu', reason: IN_THREAD_REASON };
}

/** Runs every workgroup on the CPU in this thread; throws `ComputeDispatchError` for a binding problem. */
export function dispatchCompute(program: ComputeProgram, dispatch: ComputeDispatch): ComputeResult {
  checkDispatch(program, dispatch);
  return dispatchChecked(program, dispatch);
}

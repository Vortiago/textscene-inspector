import { perObject } from '@textscene/utils/perObject';
import { VULKAN_BUFFER_ALIGNMENT } from '../../godot/rendering/vulkanDriver.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import type { ComputeProgram, ComputeResource } from './computeProgram.js';
import { CompiledProgram, type SpecializationValues } from './cpu/compiledProgram.js';
import type { RunState } from './cpu/frame.js';
import { BoundImage, DEFAULT_SAMPLER, formatOfName, type SamplerSettings } from './cpu/images.js';
import { BoundMemory } from './cpu/memory.js';
import { runGroups } from './cpu/runDispatch.js';

/** An image's texels, row by row, each layer or slice after the last. */
export interface ComputeImage {
  readonly width: number;
  readonly height: number;
  /** Layers or depth; 1 where the caller gives none. */
  readonly depth?: number;
  /** Godot's `DataFormat` name, `DATA_FORMAT_R32_UINT`. */
  readonly format: string;
  readonly bytes: ArrayBuffer;
  readonly sampler?: SamplerSettings;
}

/** What a caller binds at one set and binding: a buffer's bytes or an image. */
export interface ComputeBinding {
  readonly set: number;
  readonly binding: number;
  readonly buffer?: ArrayBuffer;
  readonly image?: ComputeImage;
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
}

/** What a dispatch wrote and what it cost. The caller's buffers are left as they were. */
export interface ComputeResult {
  readonly bindings: readonly ComputeBinding[];
  readonly path: 'cpu';
  /** Why this path ran. */
  readonly reason: string;
  readonly statistics: { readonly groups: number; readonly invocations: number; readonly steps: number };
  /** Reads and writes outside a buffer, an image or an array: each read zero and wrote nothing. */
  readonly invalidAccesses: number;
  readonly firstInvalidAccess?: SourcePosition;
}

/** A dispatch that cannot start: a binding is missing, too small, or not the kind the program declares. */
export class ComputeDispatchError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`expected the program's bindings, found: ${problems.join('; ')}`);
    this.name = 'ComputeDispatchError';
  }
}

/** A dispatch with no limit of its own stops after this many loop passes and calls. */
export const DEFAULT_STEP_LIMIT = 100_000_000;

/** One compilation for each set of specialisation values a caller dispatches with. */
const compilationsOf = perObject((_program: ComputeProgram) => new Map<string, CompiledProgram>());

/** The compiled program for `values`, compiled once. */
export function compiledFor(
  program: ComputeProgram,
  specialization: readonly SpecializationValue[] = []
): CompiledProgram {
  const byValues = compilationsOf(program);
  const key = JSON.stringify(specialization);
  const cached = byValues.get(key);
  if (cached) return cached;
  const values: SpecializationValues = new Map(specialization.map(({ id, value }) => [id, value]));
  const compiled = new CompiledProgram(program, values);
  byValues.set(key, compiled);
  return compiled;
}

const keyOf = ({ set, binding }: { set: number; binding: number }) => `${set}:${binding}`;

function bindingProblem(resource: ComputeResource, binding: ComputeBinding | undefined): string | undefined {
  const where = `set ${resource.set}, binding ${resource.binding} (${resource.name})`;
  if (!binding) return `${where}: no ${resource.kind} bound`;
  const isBuffer = resource.kind === 'storage buffer' || resource.kind === 'uniform buffer';
  if (isBuffer && !binding.buffer) return `${where}: expected a buffer, found an image`;
  if (isBuffer && binding.buffer!.byteLength < resource.minimumBytes!)
    return `${where}: expected at least ${resource.minimumBytes} bytes, found ${binding.buffer!.byteLength}`;
  if (!isBuffer && !binding.image) return `${where}: expected an image, found a buffer`;
  if (!isBuffer && !formatOfName(binding.image!.format))
    return `${where}: expected an image format this port reads, found ${binding.image!.format}`;
  if (resource.kind === 'image' && binding.image!.format !== resource.format)
    return `${where}: expected ${resource.format}, found ${binding.image!.format}`;
  return undefined;
}

/** Godot rounds a buffer's size up, so a runtime-sized array's `length()` counts the padding too. */
function alignedCopy(buffer: ArrayBuffer): ArrayBuffer {
  const aligned = new ArrayBuffer(
    Math.ceil(buffer.byteLength / VULKAN_BUFFER_ALIGNMENT) * VULKAN_BUFFER_ALIGNMENT
  );
  new Uint8Array(aligned).set(new Uint8Array(buffer));
  return aligned;
}

/** Copies of the bound bytes, so the dispatch writes its own and leaves the caller's. */
function boundState(program: ComputeProgram, dispatch: ComputeDispatch, byKey: Map<string, ComputeBinding>) {
  const byBinding = new Map<string, BoundMemory>();
  const memories = program.resources.map((resource) => {
    const key = keyOf(resource);
    const buffer = byKey.get(key)?.buffer;
    if (!buffer) return undefined;
    // Two blocks at one binding alias one buffer, as Godot's shader compiler accepts.
    const memory = byBinding.get(key) ?? new BoundMemory(alignedCopy(buffer));
    byBinding.set(key, memory);
    return memory;
  });
  const images = program.resources.map((resource) => {
    const image = byKey.get(keyOf(resource))?.image;
    if (!image) return undefined;
    return new BoundImage(
      image.bytes.slice(0),
      formatOfName(image.format)!,
      image.width,
      image.height,
      image.depth ?? 1,
      image.sampler ?? DEFAULT_SAMPLER
    );
  });
  const pushBytes = new ArrayBuffer(program.pushConstant?.bytes ?? 0);
  if (dispatch.pushConstant)
    new Uint8Array(pushBytes).set(new Uint8Array(dispatch.pushConstant).subarray(0, pushBytes.byteLength));
  return { memories: [...memories, new BoundMemory(pushBytes)], images };
}

/** Runs `dispatch` on the CPU, every workgroup in this thread. Throws `ComputeDispatchError` for a binding problem. */
export function dispatchCompute(program: ComputeProgram, dispatch: ComputeDispatch): ComputeResult {
  const byKey = new Map(dispatch.bindings.map((binding) => [keyOf(binding), binding]));
  const problems = program.resources.flatMap(
    (resource) => bindingProblem(resource, byKey.get(keyOf(resource))) ?? []
  );
  if (problems.length > 0) throw new ComputeDispatchError(problems);
  const compiled = compiledFor(program, dispatch.specialization);
  const { memories, images } = boundState(program, dispatch, byKey);
  const groups = dispatch.groups[0] * dispatch.groups[1] * dispatch.groups[2];
  const run: RunState = {
    memories,
    images,
    groupCount: dispatch.groups,
    workgroupSize: compiled.workgroupSize,
    steps: 0,
    stepLimit: dispatch.stepLimit ?? DEFAULT_STEP_LIMIT,
    invalidAccesses: 0,
  };
  runGroups(compiled, run, { first: 0, end: groups });
  const keys = program.resources.map(keyOf);
  const bindings = program.resources.flatMap((resource, index): ComputeBinding[] => {
    if (keys.indexOf(keys[index]!) !== index) return [];
    const given = byKey.get(keyOf(resource))!;
    const image = images[index];
    return [
      image
        ? { ...given, image: { ...given.image!, bytes: image.bytes } }
        : { ...given, buffer: memories[index]!.bytes.slice(0, given.buffer!.byteLength) },
    ];
  });
  const invocations = groups * compiled.workgroupSize.reduce((product, size) => product * size, 1);
  return {
    bindings,
    path: 'cpu',
    reason: 'the CPU dispatch runs every construct the program uses',
    statistics: { groups, invocations, steps: run.steps },
    invalidAccesses: run.invalidAccesses,
    ...(run.firstInvalidAccess ? { firstInvalidAccess: run.firstInvalidAccess } : {}),
  };
}

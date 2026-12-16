import { TEXTURE_SAMPLE_COUNTS } from '../../godot/rendering/msaa.js';
import {
  PUSH_CONSTANT_BYTES_AT_MOST,
  VULKAN_WORKGROUP_INVOCATIONS_AT_MOST,
  VULKAN_WORKGROUP_SIZE_AT_MOST,
} from '../../godot/rendering/vulkanDriver.js';
import { isMultisampleType } from '../language/types.js';
import { bindingsBySlot } from './bindingSlots.js';
import { workgroupSizeOf, type ComputeProgram, type ComputeResource } from './computeProgram.js';
import { formatOfName } from './cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage } from './dispatchTypes.js';

/** A dispatch that cannot start: a bad group count, or a binding missing, too small or of another kind. */
export class ComputeDispatchError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`expected a dispatch the program can run, found: ${problems.join('; ')}`);
    this.name = 'ComputeDispatchError';
  }
}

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

/** Godot refuses a texture whose width, height or depth is under 1 (rendering_device.cpp:922). */
function imageSizeProblem(where: string, image: ComputeImage): string | undefined {
  const axes = { width: image.width, height: image.height, depth: image.depth ?? 1 };
  for (const [axis, size] of Object.entries(axes))
    if (!Number.isInteger(size) || size < 1)
      return `${where}: expected a ${axis} of 1 or more, found ${size}`;
  return undefined;
}

function imageProblem(resource: ComputeResource, where: string, image: ComputeImage): string | undefined {
  const format = formatOfName(image.format);
  if (!format) return `${where}: expected an image format this port reads, found ${image.format}`;
  if (resource.kind === 'image' && resource.format && image.format !== resource.format)
    return `${where}: expected ${resource.format}, found ${image.format}`;
  const sizeProblem = imageSizeProblem(where, image);
  if (sizeProblem) return sizeProblem;
  const samples = image.samples ?? 1;
  const samplesProblem = sampleCountProblem(resource, where, samples);
  if (samplesProblem) return samplesProblem;
  const texelBytes = format.channels * format.channelBytes;
  const bytes = image.width * image.height * (image.depth ?? 1) * samples * texelBytes;
  if (image.bytes.byteLength < bytes)
    return `${where}: expected at least ${bytes} bytes of texels, found ${image.bytes.byteLength}`;
  return undefined;
}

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

/** Throws `ComputeDispatchError` for a bad group count, or a missing, short or mismatched binding. */
export function checkDispatch(program: ComputeProgram, dispatch: ComputeDispatch): void {
  const bound = bindingsBySlot(program.slots, dispatch);
  const problems = [
    ...groupProblems(dispatch.groups),
    ...workgroupSizeProblems(program, dispatch),
    ...pushConstantProblems(program, dispatch.pushConstant),
    ...program.resources.flatMap((resource) => bindingProblem(resource, bound[resource.slot]) ?? []),
  ];
  if (problems.length > 0) throw new ComputeDispatchError(problems);
}

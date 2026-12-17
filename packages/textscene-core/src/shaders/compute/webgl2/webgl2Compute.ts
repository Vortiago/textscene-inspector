import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { disposeDraw } from '../../template/compute/emitComputePass.js';
import { computeLoadedName } from '../../template/compute/loadedImages.js';
import { TiledDispatch, type StoredImage } from '../../template/compute/tiledDispatch.js';
import { bindingsBySlot } from '../bindingSlots.js';
import { workgroupSizeOf, type ComputeProgram, type ComputeResource } from '../computeProgram.js';
import { BoundImage, DEFAULT_SAMPLER, formatOfName } from '../cpu/images.js';
import { DEFAULT_STEP_LIMIT, groupCountOf, invocationCount, type ComputeResult } from '../dispatchCompute.js';
import { DrawStepLimitError, invocationSteps, stepBudget } from './drawSteps.js';
import { STAGED_BYTES_AT_MOST, STAGED_TEXEL_BYTES, stagedBytes, stagingReason } from './stagedImages.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage } from '../dispatchTypes.js';
import { installNodesHandler } from '../../nodesHandler.js';
import { messageOf } from '@textscene/utils/logger';
import { dispatchReason, webgl2Plan } from './webgl2Plan.js';
import {
  disposeResized,
  fitsKept,
  programsToForget,
  type GivenImage,
  type ImageResources,
} from './keptImages.js';
import { TILE_BYTES_AT_MOST } from '../../template/compute/groupBatches.js';
import { deviceReason } from './deviceReason.js';
import { withOwnBytes } from './ownBytes.js';

/** A GPU path the runner may pick: why it cannot run a program, or its run of one dispatch. */
export interface ComputeGpu {
  /** Nothing when the path runs every part of `program` for `dispatch`. */
  reasonAgainst(program: ComputeProgram, dispatch: ComputeDispatch): string | undefined;
  run(program: ComputeProgram, dispatch: ComputeDispatch): Promise<ComputeResult>;
  /** Frees what the path keeps between dispatches. */
  release?(): void;
}

const CHANNELS = 4;

/** A bound image's bytes read as they are: the caller reads them and never stores, so no copy is made. */
const readOnlyImage = (image: ComputeImage) =>
  new BoundImage(
    image.bytes,
    formatOfName(image.format)!,
    image.width,
    image.height,
    image.depth ?? 1,
    image.sampler ?? DEFAULT_SAMPLER
  );

/** Writes each texel of `image` as four floats, as a float target holds it, into `texels`. */
function writeFloatTexels(image: ComputeImage, texels: Float32Array): void {
  const bound = readOnlyImage(image);
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) bound.loadInto(x, y, 0, texels, (y * image.width + x) * CHANNELS);
}

const WRAPS = {
  clamp: THREE.ClampToEdgeWrapping,
  repeat: THREE.RepeatWrapping,
  mirror: THREE.MirroredRepeatWrapping,
} as const;

/** The GPU side of one program's image: its input texture, and its target where the program stores it. */
/** The texture and target of an image of `width` by `height`, built once and then filled by each dispatch. */
function createResources(image: ComputeImage, isStored: boolean, renderer: THREE.WebGLRenderer) {
  const texture = new THREE.DataTexture(
    new Float32Array(image.width * image.height * CHANNELS),
    image.width,
    image.height,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  const target = isStored
    ? new THREE.WebGLRenderTarget(image.width, image.height, {
        type: THREE.FloatType,
        depthBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
      })
    : undefined;
  if (target) renderer.initRenderTarget(target);
  return { texture, target };
}

/** Uploads `image`'s texels and sampler to the resources' texture, which a dispatch reads. */
function uploadInput(image: ComputeImage, { texture }: ImageResources): void {
  writeFloatTexels(image, texture.image.data as Float32Array);
  const { filter, repeat } = image.sampler ?? DEFAULT_SAMPLER;
  texture.magFilter = texture.minFilter = filter === 'linear' ? THREE.LinearFilter : THREE.NearestFilter;
  texture.wrapS = texture.wrapT = WRAPS[repeat];
  texture.needsUpdate = true;
}

/** The target's texels in the image's own format, each channel rounded as a store to it rounds. */
function readBack(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  image: ComputeImage
): ArrayBuffer {
  const texels = new Float32Array(image.width * image.height * CHANNELS);
  renderer.readRenderTargetPixels(target, 0, 0, image.width, image.height, texels);
  const bound = new BoundImage(
    new ArrayBuffer(image.bytes.byteLength),
    formatOfName(image.format)!,
    image.width,
    image.height,
    1
  );
  const texel: number[] = new Array(CHANNELS).fill(0);
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const at = (y * image.width + x) * CHANNELS;
      for (let channel = 0; channel < CHANNELS; channel++) texel[channel] = texels[at + channel]!;
      bound.store(x, y, 0, texel);
    }
  return bound.bytes;
}

/** Runs `draw`, throwing where a program it draws with fails to compile or link. */
function withShaderErrors(renderer: THREE.WebGLRenderer, draw: () => void): void {
  const { debug } = renderer;
  const { checkShaderErrors, onShaderError } = debug;
  let log: string | undefined;
  debug.checkShaderErrors = true;
  debug.onShaderError = (gl, program) => {
    log = gl.getProgramInfoLog(program) || 'no log';
  };
  try {
    draw();
  } finally {
    debug.checkShaderErrors = checkShaderErrors;
    debug.onShaderError = onShaderError;
  }
  if (log !== undefined) throw new Error(`a WebGL2 program fails to link: ${log}`);
}

/** The bytes a program's kept textures and targets hold on the GPU. */
function keptBytes(images: ReadonlyMap<string, ImageResources>): number {
  let bytes = 0;
  for (const { texture, target } of images.values())
    bytes += texture.image.width * texture.image.height * STAGED_TEXEL_BYTES * (target ? 2 : 1);
  return bytes;
}

/** Programs whose images stay on the GPU between dispatches: a program past it loses its oldest's. */
const PROGRAMS_KEPT = 8;

/** Every kept program's images, tiles and tables together, which leaves a run its whole tile memory. */
const KEPT_BYTES_AT_MOST = STAGED_BYTES_AT_MOST + TILE_BYTES_AT_MOST;

/** Runs programs the existing WebGL2 passes represent whole, on `renderer`, reading each image back. */
export class Webgl2Compute implements ComputeGpu {
  /** Each program's plan, made once: its dispatch, or why it has none. */
  private readonly plans = perObject((program: ComputeProgram) => {
    const plan = webgl2Plan(program);
    if ('reason' in plan) return plan;
    return { dispatch: new TiledDispatch(plan.draws), draws: plan.draws, steps: invocationSteps(program) };
  });

  /** Why each program whose run failed cannot run here, so a later dispatch does not try again. */
  private readonly failures = new WeakMap<ComputeProgram, string>();

  /** Image resources per program, oldest first: written by `resourcesOf`, cleared by `release`. */
  private readonly kept = new Map<ComputeProgram, Map<string, ImageResources>>();

  /** Gives `renderer` a nodes handler where it has none; a renderer that draws a scene already has one. */
  constructor(private readonly renderer: THREE.WebGLRenderer) {
    installNodesHandler(renderer, 'linear');
  }

  reasonAgainst(program: ComputeProgram, dispatch: ComputeDispatch): string | undefined {
    const plan = this.plans(program);
    if ('reason' in plan) return plan.reason;
    return (
      deviceReason(this.renderer, dispatch) ??
      dispatchReason(plan.draws, program, dispatch) ??
      stagingReason(plan.draws, program, dispatch, plan.dispatch.tableBytes) ??
      this.tileReason(plan.dispatch, dispatch) ??
      this.failures.get(program)
    );
  }

  /** Why no batch of the dispatch's groups fits: a tile row past the device's texture or the tile memory. */
  private tileReason(tiled: TiledDispatch, dispatch: ComputeDispatch): string | undefined {
    let rows: number | undefined;
    try {
      rows = tiled.batchRows(dispatch.groups, this.renderer.capabilities.maxTextureSize);
    } catch (error) {
      return `its tiles cannot hold the dispatch: ${messageOf(error)}`;
    }
    if (rows !== 0) return undefined;
    return `the tiles of a row of ${dispatch.groups[0]} groups pass the device's texture or the tile memory`;
  }

  /** Disposes every texture, target and draw this keeps; a later dispatch builds them again. */
  release(): void {
    for (const program of [...this.kept.keys()]) this.forget(program);
  }

  private forget(program: ComputeProgram): void {
    for (const { texture, target } of this.kept.get(program)?.values() ?? []) {
      texture.dispose();
      target?.dispose();
    }
    this.kept.delete(program);
    const plan = this.plans(program);
    if (!('dispatch' in plan)) return;
    plan.dispatch.dispose();
    plan.draws.forEach(disposeDraw);
  }

  /** Forgets the oldest other programs until their images, tiles and tables, and this run's, fit. */
  private makeRoom(program: ComputeProgram, staged: number): void {
    const held = new Map<ComputeProgram, number>();
    for (const [kept, images] of this.kept)
      held.set(kept, keptBytes(images) + this.tileBytesOf(kept) + this.tableBytesOf(kept));
    const needed = staged + TILE_BYTES_AT_MOST + this.tableBytesOf(program);
    for (const oldest of programsToForget(held, program, needed, KEPT_BYTES_AT_MOST)) this.forget(oldest);
  }

  private tileBytesOf(program: ComputeProgram): number {
    const plan = this.plans(program);
    return 'dispatch' in plan ? plan.dispatch.tileBytes : 0;
  }

  private tableBytesOf(program: ComputeProgram): number {
    const plan = this.plans(program);
    return 'dispatch' in plan ? plan.dispatch.tableBytes : 0;
  }

  private resourcesOf(program: ComputeProgram): Map<string, ImageResources> {
    const found = this.kept.get(program);
    if (found) {
      this.kept.delete(program);
      this.kept.set(program, found);
      return found;
    }
    if (this.kept.size >= PROGRAMS_KEPT) this.forget(this.kept.keys().next().value!);
    const made = new Map<string, ImageResources>();
    this.kept.set(program, made);
    return made;
  }

  /** The resources of `given`: those kept for its size, or new ones, once `disposeResized` freed the old. */
  private imageResources(kept: Map<string, ImageResources>, given: GivenImage): ImageResources {
    const found = kept.get(given.name);
    if (found && fitsKept(found, given)) return found;
    const made = createResources(given.image, given.isStored, this.renderer);
    kept.set(given.name, made);
    return made;
  }

  async run(program: ComputeProgram, dispatch: ComputeDispatch): Promise<ComputeResult> {
    const plan = this.plans(program);
    if ('reason' in plan) throw new Error(`expected a program the WebGL2 path runs, found: ${plan.reason}`);
    const tiled = plan.dispatch;
    const given = bindingsBySlot(program.slots, dispatch);
    const imageOf = (resource: ComputeResource) => given[resource.slot]!.image!;
    const stored = new Set(
      tiled.draws.flatMap((draw) => (draw.target.kind === 'image' ? [draw.target.name] : []))
    );
    const targets = new Map<string, StoredImage>();
    this.makeRoom(program, stagedBytes(plan.draws, program, dispatch));
    const values = this.uploadImages(program, imageOf, stored, targets);
    const spend = stepBudget(dispatch.stepLimit ?? DEFAULT_STEP_LIMIT, plan.steps);
    try {
      withShaderErrors(this.renderer, () =>
        tiled.run(this.renderer, dispatch.groups, values, targets, spend)
      );
    } catch (error) {
      // A smaller dispatch of the program stays within its budget, so only a failed draw marks it.
      if (!(error instanceof DrawStepLimitError))
        this.failures.set(program, `its run failed: ${messageOf(error)}`);
      throw error;
    }
    const bindings = program.resources.map((resource): ComputeBinding => {
      const bound = given[resource.slot]!;
      const target = targets.get(resource.name);
      if (!target) return withOwnBytes(bound);
      return {
        ...bound,
        image: { ...bound.image!, bytes: readBack(this.renderer, target.target, bound.image!) },
      };
    });
    const groups = groupCountOf(dispatch);
    const invocations = invocationCount(workgroupSizeOf(program, dispatch), groups);
    return {
      bindings,
      path: 'webgl2',
      reason: 'the existing WebGL2 passes run every part of the program',
      statistics: { groups, invocations },
    };
  }

  /** Fills each kept texture with the dispatch's texels; a stored image's target joins `targets`. */
  private uploadImages(
    program: ComputeProgram,
    imageOf: (resource: ComputeResource) => ComputeImage,
    stored: ReadonlySet<string>,
    targets: Map<string, StoredImage>
  ): Record<string, unknown> {
    const kept = this.resourcesOf(program);
    const given = program.resources.map((resource): GivenImage => ({
      name: resource.name,
      image: imageOf(resource),
      isStored: stored.has(resource.name),
    }));
    disposeResized(kept, given);
    const values: Record<string, unknown> = {};
    for (const each of given) {
      const { name, image } = each;
      const resources = this.imageResources(kept, each);
      uploadInput(image, resources);
      values[name] = resources.texture;
      if (!resources.target) continue;
      // A stored image's loads read its texels from before the dispatch, as WebGL reads no drawn texture.
      values[computeLoadedName(name)] = resources.texture;
      this.renderer.copyTextureToTexture(resources.texture, resources.target.texture);
      targets.set(name, { target: resources.target, size: [image.width, image.height] });
    }
    return values;
  }
}

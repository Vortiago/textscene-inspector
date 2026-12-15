import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { computeLoadedName } from '../../template/compute/loadedImages.js';
import { TiledDispatch, type StoredImage } from '../../template/compute/tiledDispatch.js';
import type { ComputeProgram, ComputeResource } from '../computeProgram.js';
import { BoundImage, DEFAULT_SAMPLER, formatOfName } from '../cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage, ComputeResult } from '../dispatchCompute.js';
import { installNodesHandler } from '../../nodesHandler.js';
import { webgl2Plan } from './webgl2Plan.js';

/** A GPU path the runner may pick: why it cannot run a program, or its run of one dispatch. */
export interface ComputeGpu {
  /** Nothing when the path runs every part of `program`. */
  reasonAgainst(program: ComputeProgram): string | undefined;
  run(program: ComputeProgram, dispatch: ComputeDispatch): Promise<ComputeResult>;
}

const CHANNELS = 4;

/** Each texel as four floats, as a float target holds it. */
function floatTexels(image: ComputeImage): Float32Array {
  const bound = boundImage(image);
  const texels = new Float32Array(image.width * image.height * CHANNELS);
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) texels.set(bound.load(x, y, 0), (y * image.width + x) * CHANNELS);
  return texels;
}

const boundImage = (image: ComputeImage) =>
  new BoundImage(
    image.bytes.slice(0),
    formatOfName(image.format)!,
    image.width,
    image.height,
    1,
    image.sampler
  );

const WRAPS = {
  clamp: THREE.ClampToEdgeWrapping,
  repeat: THREE.RepeatWrapping,
  mirror: THREE.MirroredRepeatWrapping,
} as const;

function inputTexture(image: ComputeImage): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    floatTexels(image),
    image.width,
    image.height,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  const { filter, repeat } = image.sampler ?? DEFAULT_SAMPLER;
  texture.magFilter = texture.minFilter = filter === 'linear' ? THREE.LinearFilter : THREE.NearestFilter;
  texture.wrapS = texture.wrapT = WRAPS[repeat];
  texture.needsUpdate = true;
  return texture;
}

function storedTarget(image: ComputeImage): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(image.width, image.height, {
    type: THREE.FloatType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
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
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const at = (y * image.width + x) * CHANNELS;
      bound.store(x, y, 0, texels.subarray(at, at + CHANNELS) as unknown as number[]);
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

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const keyOf = ({ set, binding }: { set: number; binding: number }) => `${set}:${binding}`;

/** Runs programs the existing WebGL2 passes represent whole, on `renderer`, reading each image back. */
export class Webgl2Compute implements ComputeGpu {
  /** Each program's plan, made once: its dispatch, or why it has none. */
  private readonly plans = perObject((program: ComputeProgram) => {
    const plan = webgl2Plan(program);
    return 'reason' in plan ? plan : { dispatch: new TiledDispatch(plan.draws) };
  });

  /** Why each program whose run failed cannot run here, so a later dispatch does not try again. */
  private readonly failures = new WeakMap<ComputeProgram, string>();

  /** Gives `renderer` a nodes handler where it has none; a renderer that draws a scene already has one. */
  constructor(private readonly renderer: THREE.WebGLRenderer) {
    installNodesHandler(renderer, 'linear');
  }

  reasonAgainst(program: ComputeProgram): string | undefined {
    const plan = this.plans(program);
    return 'reason' in plan ? plan.reason : this.failures.get(program);
  }

  async run(program: ComputeProgram, dispatch: ComputeDispatch): Promise<ComputeResult> {
    const plan = this.plans(program);
    if ('reason' in plan) throw new Error(`expected a program the WebGL2 path runs, found: ${plan.reason}`);
    const tiled = plan.dispatch;
    const byKey = new Map(dispatch.bindings.map((binding) => [keyOf(binding), binding]));
    const imageOf = (resource: ComputeResource) => byKey.get(keyOf(resource))!.image!;
    const stored = new Set(
      tiled.draws.flatMap((draw) => (draw.target.kind === 'image' ? [draw.target.name] : []))
    );
    const textures: THREE.Texture[] = [];
    const targets = new Map<string, StoredImage>();
    const values: Record<string, unknown> = {};
    try {
      for (const resource of program.resources) {
        const image = imageOf(resource);
        const input = inputTexture(image);
        textures.push(input);
        values[resource.name] = input;
        if (!stored.has(resource.name)) continue;
        // A stored image's loads read its texels from before the dispatch, as WebGL reads no drawn texture.
        values[computeLoadedName(resource.name)] = input;
        const target = storedTarget(image);
        this.renderer.initRenderTarget(target);
        this.renderer.copyTextureToTexture(input, target.texture);
        targets.set(resource.name, { target, size: [image.width, image.height] });
      }
      try {
        withShaderErrors(this.renderer, () => tiled.run(this.renderer, dispatch.groups, values, targets));
      } catch (error) {
        this.failures.set(program, `its run failed: ${messageOf(error)}`);
        throw error;
      }
      const bindings = program.resources.map((resource): ComputeBinding => {
        const given = byKey.get(keyOf(resource))!;
        const target = targets.get(resource.name);
        if (!target) return given;
        return {
          ...given,
          image: { ...given.image!, bytes: readBack(this.renderer, target.target, given.image!) },
        };
      });
      const groups = dispatch.groups[0] * dispatch.groups[1] * dispatch.groups[2];
      const invocations = groups * program.workgroupSize.reduce((product, size) => product * size, 1);
      return {
        bindings,
        path: 'webgl2',
        reason: 'the existing WebGL2 passes run every part of the program',
        statistics: { groups, invocations },
      };
    } finally {
      for (const texture of textures) texture.dispose();
      for (const { target } of targets.values()) target.dispose();
    }
  }
}

import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass } from '../template/compute/emitComputePass.js';
import { TiledDispatch } from '../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../template/link.js';

/** `LUMINANCE_REDUCE_READ`, `LUMINANCE_REDUCE` and `LUMINANCE_REDUCE_WRITE` (`luminance.cpp:47-49`). */
const REDUCE_DEFINES = {
  read: '\n#define READ_TEXTURE\n',
  reduce: '\n',
  write: '\n#define WRITE_LUMINANCE\n',
};

const reduceFor = (defines: string) =>
  perObject<THREE.WebGLRenderer, TiledDispatch>(
    () =>
      new TiledDispatch(
        computePasses(ownTemplateStage('effects/luminance_reduce.glsl', 'compute', defines)).map((pass) =>
          emitComputePass(pass)
        )
      )
  );

const REDUCES = {
  read: reduceFor(REDUCE_DEFINES.read),
  reduce: reduceFor(REDUCE_DEFINES.reduce),
  write: reduceFor(REDUCE_DEFINES.write),
};

/** `BLOCK_SIZE` of `luminance_reduce.glsl`: each pass averages blocks of 8 by 8 texels. */
const BLOCK_SIZE = 8;

function luminanceTarget(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.FloatType,
    format: THREE.RedFormat,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
}

/**
 * The reduction chain of one view and its one-texel luminance, kept from frame to frame:
 * `Luminance::LuminanceBuffers` (`luminance.cpp:62-95`). Written only by `reduceLuminance`.
 */
export class LuminanceBuffers {
  readonly reduce: THREE.WebGLRenderTarget[] = [];
  /** The luminance the last reduction left, which the tone map and the glow read. */
  current: THREE.WebGLRenderTarget;

  constructor(readonly size: readonly [number, number]) {
    let [width, height] = size;
    do {
      width = Math.max(Math.floor(width / BLOCK_SIZE), 1);
      height = Math.max(Math.floor(height / BLOCK_SIZE), 1);
      this.reduce.push(luminanceTarget(width, height));
    } while (width > 1 || height > 1);
    // WebGL 2 starts a texture at zero, as `texture_clear` leaves Godot's.
    this.current = luminanceTarget(1, 1);
  }

  dispose(): void {
    for (const target of [...this.reduce, this.current]) target.dispose();
  }
}

/** The adaption of one reduction: `Luminance::luminance_reduction`'s arguments past the buffers. */
export interface LuminanceAdaption {
  readonly minLuminance: number;
  readonly maxLuminance: number;
  /** The step from the last luminance towards this frame's, `adjust_speed * time_step`. */
  readonly adjust: number;
  /** Whether this frame's luminance replaces the last one outright, as after a change of the attributes. */
  readonly isSet: boolean;
}

/** Reduces `source` to `buffers.current`, the average of its brightest channels (`luminance.cpp:202-255`). */
export function reduceLuminance(
  gl: THREE.WebGLRenderer,
  source: THREE.Texture,
  buffers: LuminanceBuffers,
  { minLuminance, maxLuminance, adjust, isSet }: LuminanceAdaption
): void {
  let [width, height] = buffers.size;
  const last = buffers.reduce.length - 1;
  buffers.reduce.forEach((dest, index) => {
    const mode = index === 0 ? 'read' : index === last && !isSet ? 'write' : 'reduce';
    const values = {
      'params.source_size': new THREE.Vector2(width, height),
      'params.max_luminance': maxLuminance,
      'params.min_luminance': minLuminance,
      'params.exposure_adjust': adjust,
      ...(index === 0
        ? { source_texture: source }
        : { source_luminance: buffers.reduce[index - 1]!.texture }),
      ...(mode === 'write' && { prev_luminance: buffers.current.texture }),
    };
    const groups = [Math.ceil(width / BLOCK_SIZE), Math.ceil(height / BLOCK_SIZE), 1] as const;
    REDUCES[mode](gl).run(gl, groups, values, { target: dest, size: [dest.width, dest.height] });
    width = Math.max(Math.floor(width / BLOCK_SIZE), 1);
    height = Math.max(Math.floor(height / BLOCK_SIZE), 1);
  });
  [buffers.current, buffers.reduce[last]] = [buffers.reduce[last]!, buffers.current];
}

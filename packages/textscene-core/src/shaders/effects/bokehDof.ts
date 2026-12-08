import * as THREE from 'three';
import {
  DofBlurQuality,
  DofBokehShape,
  type DofBlur,
  type DofBokeh,
} from '../../godot/rendering/environment/depthOfField.js';
import { computeLoadedName } from '../template/compute/loadedImages.js';
import type { TiledDispatch } from '../template/compute/tiledDispatch.js';
import { effectDispatch } from './effectDispatch.js';

/** The compute variants of `bokeh_dof.glsl` (`bokeh_dof.cpp:42-48`), the ones without a weight left out. */
const MODES = {
  genBlurSize: '\n#define MODE_GEN_BLUR_SIZE\n',
  box: '\n#define MODE_BOKEH_BOX\n#define OUTPUT_WEIGHT\n',
  hexagonal: '\n#define MODE_BOKEH_HEXAGONAL\n#define OUTPUT_WEIGHT\n',
  circular: '\n#define MODE_BOKEH_CIRCULAR\n#define OUTPUT_WEIGHT\n',
  composite: '\n#define MODE_COMPOSITE_BOKEH\n',
} as const;

type BokehMode = keyof typeof MODES;

/** The first pass reads the frame and the depth WebGL drew, and every later pass a target of its own. */
const DRAWN_INPUTS = [computeLoadedName('color_image'), 'source_depth'];

const DISPATCHES = Object.fromEntries(
  Object.entries(MODES).map(([mode, defines]) => [
    mode,
    effectDispatch('effects/bokeh_dof.glsl', defines, mode === 'genBlurSize' ? DRAWN_INPUTS : []),
  ])
) as Record<BokehMode, (gl: THREE.WebGLRenderer) => TiledDispatch>;

/** `bokeh_dof.glsl`'s groups are 8 by 8 (`BLOCK_SIZE`). */
const BLOCK_SIZE = 8;

/** The box and hexagon samples a side at each quality (`bokeh_dof.cpp:131`). */
const QUALITY_STEPS = [6, 12, 12, 24];

/** The circle's radius step at each quality (`bokeh_dof.cpp:186`). */
const QUALITY_SCALE = [8, 4, 1, 0.5];

/** The view a depth of field reads: the scene's depth, and the camera's planes and projection. */
export interface DofView {
  readonly depth: THREE.Texture;
  readonly zNear: number;
  readonly zFar: number;
  readonly isOrthogonal: boolean;
}

/** One of the targets a depth of field draws, `RGBA16F` as the scene buffer is. */
function dofTarget(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
}

/**
 * Godot's Forward+ depth of field of one view, `BokehDOF::bokeh_dof_compute` (`bokeh_dof.cpp:52-257`).
 * Godot blurs its scene buffer in place: here each pass that loads and stores the frame writes the next
 * of two full-size targets instead, as WebGL reads no texture a draw writes. Owns its targets, sized for
 * the last frame.
 */
export class BokehDof {
  private readonly targets = new Map<string, THREE.WebGLRenderTarget>();

  /** Blurs `frame` by `blur` and answers the blurred frame, which the next draw replaces. */
  draw(
    gl: THREE.WebGLRenderer,
    frame: Pick<THREE.WebGLRenderTarget, 'texture' | 'width' | 'height'>,
    blur: DofBlur,
    bokeh: DofBokeh,
    view: DofView
  ): THREE.Texture {
    const [width, height] = [frame.width, frame.height];
    const params = this.paramsOf(blur, bokeh, view);
    const run: Run = (mode, values, target, size) => this.run(gl, params, mode, values, target, size);
    const sized = this.targetFor('sized', width, height);
    const loaded = { [computeLoadedName('color_image')]: frame.texture, source_depth: view.depth };
    run('genBlurSize', loaded, sized, [width, height]);
    if (bokeh.shape === DofBokehShape.CIRCLE) return this.circle(run, sized, bokeh.quality);
    return this.boxOrHexagon(run, params, sized, bokeh);
  }

  private boxOrHexagon(run: Run, params: Params, sized: THREE.WebGLRenderTarget, bokeh: DofBokeh) {
    const mode = bokeh.shape === DofBokehShape.BOX ? 'box' : 'hexagonal';
    const isHalf = bokeh.quality === DofBlurQuality.VERY_LOW || bokeh.quality === DofBlurQuality.LOW;
    const steps = { 'params.blur_steps': QUALITY_STEPS[bokeh.quality] ?? QUALITY_STEPS[0]! };
    const [width, height] = [sized.width, sized.height];
    if (!isHalf) {
      const secondary = this.targetFor('secondary', width, height);
      run(mode, { ...steps, color_texture: sized.texture }, secondary, [width, height]);
      const blurred = this.targetFor('blurred', width, height);
      run(mode, { ...steps, 'params.second_pass': true, color_texture: secondary.texture }, blurred, [
        width,
        height,
      ]);
      return blurred.texture;
    }
    const half: [number, number] = [width >> 1, height >> 1];
    const halfParams = { ...steps, 'params.half_size': true, 'params.blur_size': params.blurSize * 0.5 };
    const first = this.targetFor('half0', ...half);
    run(mode, { ...halfParams, color_texture: sized.texture }, first, half);
    const second = this.targetFor('half1', ...half);
    run(mode, { ...halfParams, 'params.second_pass': true, color_texture: first.texture }, second, half);
    return this.composite(run, sized, second);
  }

  private circle(run: Run, sized: THREE.WebGLRenderTarget, quality: number): THREE.Texture {
    const half: [number, number] = [sized.width >> 1, sized.height >> 1];
    const bokeh = this.targetFor('half0', ...half);
    const values = {
      'params.blur_steps': 0,
      'params.blur_scale': QUALITY_SCALE[quality] ?? QUALITY_SCALE[0]!,
      'params.half_size': true,
      color_texture: sized.texture,
    };
    run('circular', values, bokeh, half);
    return this.composite(run, sized, bokeh);
  }

  /** Mixes the half-size bokeh back into the full-size frame. */
  private composite(run: Run, sized: THREE.WebGLRenderTarget, bokeh: THREE.WebGLRenderTarget): THREE.Texture {
    const blurred = this.targetFor('blurred', sized.width, sized.height);
    const values = { [computeLoadedName('color_image')]: sized.texture, source_bokeh: bokeh.texture };
    run('composite', values, blurred, [sized.width, sized.height]);
    return blurred.texture;
  }

  /** `bokeh_dof.cpp:66-99`: the push constant before the passes change it. */
  private paramsOf(blur: DofBlur, bokeh: DofBokeh, view: DofView): Params {
    const bokehSize = blur.amount * 64;
    const blurSize = blur.nearTransition < 0 && blur.farTransition < 0 ? 32 : bokehSize;
    return {
      blurSize,
      values: {
        'params.blur_far_active': blur.farEnabled,
        'params.blur_far_begin': blur.farDistance,
        'params.blur_far_end': blur.farDistance + blur.farTransition,
        'params.use_physical_far': blur.farTransition < 0,
        'params.blur_size_far': bokehSize,
        'params.blur_near_active': blur.nearEnabled,
        'params.blur_near_begin': blur.nearDistance,
        'params.blur_near_end': blur.nearDistance - blur.nearTransition,
        'params.use_physical_near': blur.nearTransition < 0,
        'params.blur_size_near': bokehSize,
        'params.use_jitter': bokeh.usesJitter,
        'params.jitter_seed': Math.random() * 1000,
        // three's depth runs from 0 at the near plane, so the planes swap for Godot's reversed depth.
        'params.z_near': view.zFar,
        'params.z_far': view.zNear,
        'params.orthogonal': view.isOrthogonal,
        'params.blur_size': blurSize,
        'params.second_pass': false,
        'params.half_size': false,
        'params.blur_scale': 0.5,
      },
    };
  }

  private run(
    gl: THREE.WebGLRenderer,
    params: Params,
    mode: BokehMode,
    values: Record<string, unknown>,
    target: THREE.WebGLRenderTarget,
    size: readonly [number, number]
  ): void {
    const groups = [Math.ceil(size[0] / BLOCK_SIZE), Math.ceil(size[1] / BLOCK_SIZE), 1] as const;
    const all = { ...params.values, 'params.size': new THREE.Vector2(...size), ...values };
    DISPATCHES[mode](gl).run(gl, groups, all, { target, size });
  }

  private targetFor(name: string, width: number, height: number): THREE.WebGLRenderTarget {
    const held = this.targets.get(name);
    if (held && held.width === Math.max(1, width) && held.height === Math.max(1, height)) return held;
    held?.dispose();
    const target = dofTarget(width, height);
    target.texture.name = `PostProcess::dof ${name}`;
    this.targets.set(name, target);
    return target;
  }

  dispose(): void {
    for (const target of this.targets.values()) target.dispose();
    this.targets.clear();
  }
}

interface Params {
  readonly blurSize: number;
  readonly values: Readonly<Record<string, unknown>>;
}

type Run = (
  mode: BokehMode,
  values: Record<string, unknown>,
  target: THREE.WebGLRenderTarget,
  size: readonly [number, number]
) => void;

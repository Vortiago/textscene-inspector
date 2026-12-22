/**
 * When Godot bakes a sky's radiance again, and so at which render's exposure
 * (`servers/rendering/renderer_rd/environment/sky.cpp`, `update_radiance_buffers`). A render that finds
 * the sky dirty bakes its first layer at the render's own exposure (`:1275`, `:1295`), unless an
 * incremental sky is still filtering its other layers, one per render (`:1360-1368`).
 */

import { REAL_TIME_RADIANCE_SIZE } from './skyReflection';
import { vector3IsEqualApprox, type Vector3 } from '../../math/vector';

/** `Sky.process_mode` (`scene/resources/sky.h:51-56`). */
export type SkyProcessMode = 'automatic' | 'quality' | 'incremental' | 'real-time';

/** The mode a sky's radiance updates in once Godot resolves `automatic`. */
export type SkyUpdateMode = Exclude<SkyProcessMode, 'automatic'>;

/** What Godot's Automatic mode reads of a sky, its shader and its scene (`sky.cpp:1001-1012`). */
export interface AutomaticSkyInput extends SkyFrameReads {
  /** The shader reads a `LIGHTn_*` built-in. */
  readonly light: boolean;
  /** The material has a uniform that is not a sampler: `ubo_size > 0`. */
  readonly hasBufferUniforms: boolean;
  readonly radianceSize: number;
  /** The Environment's fog is on with a sun scatter above 0.001. */
  readonly fogScattersSun: boolean;
}

/** The mode Godot runs a sky of `process_mode` Automatic in (`sky.cpp:1001-1012`). */
export function automaticSkyMode(sky: AutomaticSkyInput): SkyUpdateMode {
  if ((sky.time || sky.position) && sky.radianceSize === REAL_TIME_RADIANCE_SIZE) return 'real-time';
  if (sky.light || sky.fogScattersSun || sky.hasBufferUniforms) return 'incremental';
  return 'quality';
}

/** The GLES3 mode of an Automatic sky, at any radiance size (rasterizer_scene_gles3.cpp:676-687). */
export function compatibilityAutomaticSkyMode(sky: Omit<AutomaticSkyInput, 'radianceSize'>): SkyUpdateMode {
  if (sky.time || sky.position) return 'real-time';
  if (sky.light || sky.fogScattersSun || sky.hasBufferUniforms) return 'incremental';
  return 'quality';
}

/** How one sky's radiance updates: its mode, and the layers an incremental sky filters in turn. */
export interface SkyUpdatePlan {
  mode: SkyUpdateMode;
  layers: number;
}

/** A render of the sky: its exposure, and the brightness it bakes, `background_energy_multiplier` times that. */
export interface SkyRender {
  exposure: number;
  brightness: number;
}

/** One sky's radiance update, which the functions of this file alone write. */
export interface SkyRadianceUpdate {
  /** `processing_layer`: the next layer an incremental sky filters, 0 before the first bake. */
  processingLayer: number;
  /** `reflection.dirty`: whether a change waits for the next bake. */
  isDirty: boolean;
  /** The last bake was of layer 0 alone, so the other layers lag until the cycle filters them. */
  isFilteringFirstLayer: boolean;
  /** The render that last baked the first layer, null before any did. */
  baked: SkyRender | null;
  /** `prev_time`: the `TIME` that last dirtied a sky that reads it, a float as Godot keeps it. */
  previousTime: number;
  /** `prev_position`: the camera origin that last dirtied a sky that reads `POSITION`. */
  previousPosition: Vector3;
}

/** A sky no render has drawn yet, which the first render bakes (`sky.cpp:1025-1029`). */
export function newSkyRadianceUpdate(): SkyRadianceUpdate {
  return {
    processingLayer: 0,
    isDirty: true,
    isFilteringFirstLayer: false,
    baked: null,
    previousTime: 0,
    previousPosition: { x: 0, y: 0, z: 0 },
  };
}

/** What one render did to the radiance: nothing, a bake of every layer or of layer 0, or one filter. */
export type SkyRadianceStep =
  | { readonly kind: 'none' }
  | { readonly kind: 'bake'; readonly isFirstLayerOnly: boolean }
  | { readonly kind: 'filter'; readonly layer: number };

const NO_STEP: SkyRadianceStep = { kind: 'none' };
const EVERY_LAYER: SkyRadianceStep = { kind: 'bake', isFirstLayerOnly: false };
const FIRST_LAYER: SkyRadianceStep = { kind: 'bake', isFirstLayerOnly: true };

/** The step a render draws (`sky.cpp:1265-1369`). It comes again until `finishSkyRadianceStep` counts it. */
export function beginSkyRadianceStep(
  update: SkyRadianceUpdate,
  { mode, layers }: SkyUpdatePlan,
  isDirtied: boolean
): SkyRadianceStep {
  if (isDirtied) update.isDirty = true;
  const isSingleFrame = mode !== 'incremental' || update.processingLayer === 0;
  if (update.isDirty && (update.processingLayer >= layers || isSingleFrame))
    return isSingleFrame ? EVERY_LAYER : FIRST_LAYER;
  if (mode !== 'incremental' || update.processingLayer >= layers) return NO_STEP;
  return { kind: 'filter', layer: update.processingLayer };
}

/** Counts `step` once `render` has drawn it (`sky.cpp:1354-1367`). A bake copies `render`. */
export function finishSkyRadianceStep(
  update: SkyRadianceUpdate,
  { mode }: SkyUpdatePlan,
  render: SkyRender,
  step: SkyRadianceStep
): void {
  if (step.kind === 'filter') update.processingLayer = step.layer + 1;
  if (step.kind !== 'bake') return;
  update.baked = { ...render };
  if (mode !== 'real-time') update.processingLayer = 1;
  update.isDirty = false;
  update.isFilteringFirstLayer = step.isFirstLayerOnly;
}

/** Whether the radiance lags a change: one waits for the next bake, or layers lag a layer 0 bake. */
export function isSkyRadianceBehind(update: SkyRadianceUpdate, { layers }: SkyUpdatePlan): boolean {
  return update.isDirty || (update.isFilteringFirstLayer && update.processingLayer < layers);
}

/** What a sky shader reads that changes from render to render. */
export interface SkyFrameReads {
  /** `TIME`. */
  readonly time: boolean;
  /** `POSITION`, the camera's origin. */
  readonly position: boolean;
}

/** Whether a render dirties a sky that reads its `TIME` or camera origin, as `sky.cpp:1031-1050` decides. */
export function noteSkyFrame(
  update: SkyRadianceUpdate,
  reads: SkyFrameReads,
  time: number,
  position: Vector3
): boolean {
  let isDirtied = false;
  if (reads.time && time - update.previousTime > TIME_STEP_THAT_DIRTIES) {
    update.previousTime = Math.fround(time);
    isDirtied = true;
  }
  if (reads.position && !vector3IsEqualApprox(position, update.previousPosition)) {
    const previous = update.previousPosition;
    previous.x = position.x;
    previous.y = position.y;
    previous.z = position.z;
    isDirtied = true;
  }
  return isDirtied;
}

/** Dirties the next render of a `TIME` sky: a capture's pin sets `TIME`, which Godot's clock never does. */
export function restartSkyClock(update: SkyRadianceUpdate): void {
  update.previousTime = Number.NEGATIVE_INFINITY;
}

/** `sky.cpp:1031`: the smallest step of `TIME` that dirties the sky. */
const TIME_STEP_THAT_DIRTIES = 0.00001;

/** The radiance layer the template reads: mip 0 of layer 0 (`sky.cpp:1330`). */
export const SKY_RADIANCE_READ_LAYER = 0;

/** The passes size from a screen of at least this many texels per side (`sky.cpp:996-997`). */
export const SKY_PASS_MIN_SCREEN_SIZE = 4;

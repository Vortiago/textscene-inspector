import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass } from '../template/compute/emitComputePass.js';
import { TiledDispatch, type StoredImage } from '../template/compute/tiledDispatch.js';
import { ownTemplateStage } from '../template/link.js';

/** `copy.glsl`'s glow blur, its version that reads the auto exposure apart (`copy_effects.cpp:90-91`). */
const GLOW = '\n#define MODE_GAUSSIAN_BLUR\n#define MODE_GLOW\n';
const GLOW_AUTO_EXPOSURE = `${GLOW}#define GLOW_USE_AUTO_EXPOSURE\n`;

const glowFor = (defines: string) =>
  perObject<THREE.WebGLRenderer, TiledDispatch>(
    () =>
      new TiledDispatch(
        computePasses(ownTemplateStage('effects/copy.glsl', 'compute', defines)).map((pass) =>
          emitComputePass(pass)
        )
      )
  );

const GLOW_DISPATCHES = { plain: glowFor(GLOW), autoExposed: glowFor(GLOW_AUTO_EXPOSURE) };

/** `COPY_FLAG_GLOW_FIRST_PASS` (`copy.glsl:15`). */
const FLAG_GLOW_FIRST_PASS = 1 << 4;

/** The bright pass of the first level, from the environment (`renderer_scene_render_rd.cpp:606`). */
export interface GlowFirstPass {
  readonly luminanceCap: number;
  readonly exposure: number;
  readonly bloom: number;
  readonly hdrBleedThreshold: number;
  readonly hdrBleedScale: number;
  /** The one-texel luminance of an auto exposure, and its scale, or nothing without one. */
  readonly autoExposure?: { readonly luminance: THREE.Texture; readonly scale: number };
}

/** One level of Godot's glow: `CopyEffects::gaussian_glow` (`copy_effects.cpp:812-853`). */
export interface GlowLevel {
  readonly source: THREE.Texture;
  /** The level's image, `size` texels of a mip of the blur target. */
  readonly dest: StoredImage;
  readonly strength: number;
  /** The first level's bright pass, or nothing for a later level. */
  readonly firstPass?: GlowFirstPass;
}

/** Blurs `level.source` into `level.dest` as one dispatch of `copy.glsl`'s glow mode. */
export function drawGlowLevel(
  gl: THREE.WebGLRenderer,
  { source, dest, strength, firstPass }: GlowLevel
): void {
  const autoExposure = firstPass?.autoExposure;
  const dispatch = GLOW_DISPATCHES[autoExposure ? 'autoExposed' : 'plain'](gl);
  const [width, height] = dest.size;
  const values: Record<string, unknown> = {
    source_color: source,
    'params.section': new THREE.Vector4(0, 0, width, height),
    'params.target': new THREE.Vector2(0, 0),
    'params.flags': firstPass ? FLAG_GLOW_FIRST_PASS : 0,
    'params.glow_strength': strength,
    'params.glow_bloom': firstPass?.bloom ?? 0,
    'params.glow_hdr_threshold': firstPass?.hdrBleedThreshold ?? 1,
    'params.glow_hdr_scale': firstPass?.hdrBleedScale ?? 1,
    'params.glow_exposure': firstPass?.exposure ?? 1,
    'params.glow_luminance_cap': firstPass?.luminanceCap ?? 16,
    ...(autoExposure && {
      source_auto_exposure: autoExposure.luminance,
      'params.glow_auto_exposure_scale': autoExposure.scale,
    }),
  };
  // `compute_list_dispatch_threads` rounds each axis up to whole groups of 8.
  dispatch.run(gl, [Math.ceil(width / 8), Math.ceil(height / 8), 1], values, dest);
}

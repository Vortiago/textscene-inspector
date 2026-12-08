/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import type { StoredImage } from '../template/compute/tiledDispatch.js';
import { effectDispatch, type ChainSource } from './effectDispatch.js';

/** `copy.glsl`'s glow blur, its version that reads the auto exposure apart (`copy_effects.cpp:90-91`). */
const GLOW = '\n#define MODE_GAUSSIAN_BLUR\n#define MODE_GLOW\n';
const GLOW_AUTO_EXPOSURE = `${GLOW}#define GLOW_USE_AUTO_EXPOSURE\n`;

const glowFor = (defines: string) => ({
  topFirst: effectDispatch('effects/copy.glsl', defines),
  drawn: effectDispatch('effects/copy.glsl', defines, ['source_color']),
});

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
  readonly source: ChainSource;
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
  const dispatches = GLOW_DISPATCHES[autoExposure ? 'autoExposed' : 'plain'];
  const dispatch = (source.isTopFirst ? dispatches.topFirst : dispatches.drawn)(gl);
  const [width, height] = dest.size;
  const values: Record<string, unknown> = {
    source_color: source.texture,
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

/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { effectDispatch } from '../effectDispatch.js';
import { groupsOf, imageOf } from '../dispatchShapes.js';
import type { LastFrameBuffers } from './lastFrameBuffers.js';

/** The frame WebGL drew stores its bottom row first; each level after it reads one this copy stored. */
const COPIES = {
  whole: effectDispatch('effects/copy.glsl', '\n#define MODE_SIMPLE_COPY\n', ['source_color']),
  halved: effectDispatch('effects/copy.glsl', '\n#define MODE_MIPMAP\n', ['source_color']),
  level: effectDispatch('effects/copy.glsl', '\n#define MODE_MIPMAP\n'),
};

/** `COPY_FLAG_SANITIZE_INF_NAN` (`copy.glsl:20`). */
const FLAG_SANITIZE_INF_NAN = 1 << 9;

/** `copy_internal_texture_to_last_frame` of the finished `frame` (`ss_effects.cpp:398-420`). */
export function copyLastFrame(
  gl: THREE.WebGLRenderer,
  buffers: LastFrameBuffers,
  frame: THREE.Texture
): void {
  const [base, ...levels] = buffers.levels;
  const { width, height } = frame.image as { width: number; height: number };
  const isWhole = width === base!.width && height === base!.height;
  COPIES[isWhole ? 'whole' : 'halved'](gl).run(
    gl,
    groupsOf(base!),
    copyValues(frame, base!, isWhole ? FLAG_SANITIZE_INF_NAN : 0),
    imageOf(base!)
  );
  let source = base!;
  for (const level of levels) {
    COPIES.level(gl).run(gl, groupsOf(level), copyValues(source.texture, level, 0), imageOf(level));
    source = level;
  }
}

/** `CopyPushConstant` for a copy of `source` into the whole of `dest`. */
function copyValues(source: THREE.Texture, dest: THREE.WebGLRenderTarget, flags: number) {
  return {
    source_color: source,
    'params.section': new THREE.Vector4(0, 0, dest.width, dest.height),
    'params.target': new THREE.Vector2(0, 0),
    'params.flags': flags,
  };
}

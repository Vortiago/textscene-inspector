/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type * as THREE from 'three';
import { effectStageReader } from '../effectStageReader.js';
import { drawMipmap, drawWholeFrame } from '../imageCopy.js';
import type { LastFrameBuffers } from './lastFrameBuffers.js';

/** `copy_internal_texture_to_last_frame` of the finished `frame` (`ss_effects.cpp:398-420`). */
export function copyLastFrame(
  gl: THREE.WebGLRenderer,
  buffers: LastFrameBuffers,
  frame: THREE.Texture
): void {
  const levels = buffers.levels;
  const base = levels[0]!;
  const { width, height } = frame.image as { width: number; height: number };
  if (width === base.width && height === base.height) drawWholeFrame(gl, frame, base);
  else drawMipmap(gl, frame, base);
  for (let i = 1; i < levels.length; i++) drawMipmap(gl, levels[i - 1]!.texture, levels[i]!);
  effectStageReader()?.(gl, 'last frame', levels);
}

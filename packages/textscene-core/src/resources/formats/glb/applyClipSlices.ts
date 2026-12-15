import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import type { ClipImportOptions } from '../../../godot/import/animationImport.js';
import { codePointDifference } from '../../../godot/string/stringOrder.js';
import { sliceClip, SliceRangeError } from './clipSlices';
import { setImportedLoopMode } from './importedLoopMode';

/** Cuts can replace later inputs, but transport keeps glTF order (resource_importer_scene.cpp:1304-1347). */
export function applyClipSlices(
  clips: THREE.AnimationClip[],
  options: ClipImportOptions,
  path: string
): THREE.AnimationClip[] {
  const library = new Map(clips.map((clip) => [clip.name, clip]));
  const replacements = new Map<string, string[]>();
  for (const name of [...library.keys()].sort(codePointDifference)) {
    const clip = library.get(name)!;
    const mode = options.sidecarLoopModes.get(name);
    if (mode !== undefined) setImportedLoopMode(clip, mode);
    const slices = options.slices.get(name);
    if (!slices) continue;
    let baked;
    try {
      baked = sliceClip(clip, slices, options.fps);
    } catch (error) {
      if (!(error instanceof SliceRangeError)) throw error;
      logger.warn(`[GLBProcessor] ${path}: keeping '${name}' uncut. ${error.message}`);
      continue;
    }
    replacements.set(
      name,
      baked.map((slice) => slice.name)
    );
    library.delete(name);
    for (const slice of baked) library.set(slice.name, slice);
  }
  // Keep the first slot for each name, with the last clip assigned to it.
  const order = new Set(clips.flatMap(({ name }) => replacements.get(name) ?? [name]));
  return [...order].flatMap((name) => library.get(name) ?? []);
}

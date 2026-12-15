import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import type { ClipImportOptions } from '../../../godot/import/animationImport.js';
import { codePointDifference } from '../../../godot/string/stringOrder.js';
import { bakedClip, ClipBakePlan, type ClipSource, SliceRangeError } from './clipSlices';

/** Cuts can replace later inputs, but transport keeps glTF order (resource_importer_scene.cpp:1304-1347). */
export function applyClipSlices(
  clips: THREE.AnimationClip[],
  options: ClipImportOptions,
  path: string
): THREE.AnimationClip[] {
  const plan = new ClipBakePlan(options.fps);
  const library = new Map<string, ClipSource>(clips.map((clip) => [clip.name, clip]));
  const replacements = new Map<string, string[]>();
  for (const name of [...library.keys()].sort(codePointDifference)) {
    const clip = library.get(name)!;
    const mode = options.sidecarLoopModes.get(name);
    if (!('tracks' in clip) && mode !== undefined) clip.loopMode = mode;
    const slices = options.slices.get(name);
    if (!slices) continue;
    let cuts;
    try {
      cuts = plan.add(clip, slices);
    } catch (error) {
      if (!(error instanceof SliceRangeError)) throw error;
      logger.warn(
        `[GLBProcessor] ${path}: keeping all clips uncut because '${name}' failed preflight. ${error.message}`
      );
      return clips;
    }
    replacements.set(
      name,
      cuts.map((slice) => slice.name)
    );
    library.delete(name);
    for (const slice of cuts) library.set(slice.name, slice);
  }
  plan.bake();
  // Keep the first slot for each name, with the last clip assigned to it.
  const order = new Set(clips.flatMap(({ name }) => replacements.get(name) ?? [name]));
  return [...order].flatMap((name) => library.get(name) ?? []).map(bakedClip);
}

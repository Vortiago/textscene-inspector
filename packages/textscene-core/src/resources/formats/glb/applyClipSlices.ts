import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import type { ClipImportOptions } from '../../../godot/import/animationImport.js';
import { codePointDifference } from '../../../godot/string/stringOrder.js';
import { bakedClip, ClipBakePlan, type ClipSource, MAX_BAKED_FLOATS, SliceRangeError } from './clipSlices';

export class ClipBakeBudget {
  private remaining = MAX_BAKED_FLOATS;
  // A hot reload can leave a pinned template and its replacement under the same path.
  private readonly reservations = new WeakMap<THREE.Object3D, number>();

  release(mesh: THREE.Object3D): void {
    this.remaining += this.reservations.get(mesh) ?? 0;
    this.reservations.delete(mesh);
  }

  /** Cuts can replace inputs while transport keeps glTF order (resource_importer_scene.cpp:1304-1347). */
  apply(mesh: THREE.Object3D, options: ClipImportOptions, path: string): void {
    const clips = mesh.animations;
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
        return;
      }
      replacements.set(
        name,
        cuts.map((slice) => slice.name)
      );
      library.delete(name);
      for (const slice of cuts) library.set(slice.name, slice);
    }
    const cost = plan.requiredFloats;
    if (cost > this.remaining) {
      logger.warn(
        `[GLBProcessor] ${path}: keeping all clips uncut. Slices need ${cost} floats, but only ${this.remaining} of ${MAX_BAKED_FLOATS} remain in the preview budget.`
      );
      return;
    }
    this.remaining -= cost;
    this.reservations.set(mesh, cost);
    try {
      plan.bake();
      // Keep the first slot for each name, with the last clip assigned to it.
      const order = new Set(clips.flatMap(({ name }) => replacements.get(name) ?? [name]));
      mesh.animations = [...order].flatMap((name) => library.get(name) ?? []).map(bakedClip);
    } catch (error) {
      this.release(mesh);
      throw error;
    }
  }
}

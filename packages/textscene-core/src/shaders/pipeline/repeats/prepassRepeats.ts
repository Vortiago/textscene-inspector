import type * as THREE from 'three';
import { compareSurfaceKeys } from '../../../godot/rendering/surfaceRepeats.js';
import type { Surface } from '../opaqueSurfaces.js';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats } from './repeatRuns.js';
import { fillSurfaceRepeat, SurfaceRepeat, type RepeatView } from './surfaceRepeat.js';

/** Sorting the prepass changes no pixel, and Godot repeats in it (render_forward_clustered.cpp:1884). */
export class PrepassRepeats {
  /** Each surface's repeat fields by its place in the walk, kept from frame to frame. */
  private readonly repeats: SurfaceRepeat[] = [];
  private readonly repeated = new RepeatedDraws();
  private readonly view: RepeatView = {
    scene: null as unknown as THREE.Scene,
    camera: null as unknown as THREE.Camera,
    pass: 'colour',
    width: 0,
  };

  /** @perFrame */
  merge(surfaces: Surface[], renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const { view, repeats } = this;
    view.scene = scene;
    view.camera = camera;
    view.width = renderer.domElement.width;
    for (let index = 0; index < surfaces.length; index++) {
      const surface = surfaces[index]!;
      const repeat = (repeats[index] ??= new SurfaceRepeat());
      surface.repeat = fillSurfaceRepeat(repeat, surface, surface.geometry, view) ? repeat : null;
    }
    surfaces.sort(bySurfaceKey);
    this.repeated.reset();
    mergeRepeats(surfaces, this.repeated);
  }
}

/**
 * The material first, as Godot's `sort_key2` holds it (`render_forward_clustered.h:516-519`).
 * @perFrame
 */
function bySurfaceKey(a: Surface, b: Surface): number {
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  if (!a.repeat || !b.repeat) return 0;
  return compareSurfaceKeys(a.repeat.key, b.repeat.key);
}

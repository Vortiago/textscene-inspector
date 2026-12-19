import type * as THREE from 'three';
import { compareSurfaceKeys } from '../../../godot/rendering/surfaceRepeats.js';
import type { Surface } from '../opaqueSurfaces.js';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats } from './repeatRuns.js';
import { fillSurfaceRepeat, RepeatView, SurfaceRepeat } from './surfaceRepeat.js';

/** Sorting the prepass changes no pixel, and Godot repeats in it (render_forward_clustered.cpp:1884). */
export class PrepassRepeats {
  /** One level for each prepass under way: a render nested in a prepass merges into a level of its own. */
  private readonly levels: PrepassLevel[] = [];
  /** Written only by `startDrawing` and `endDrawing`: how many merged prepasses are drawing now. */
  private drawing = 0;
  private readonly view = new RepeatView();

  /** @perFrame */
  merge(surfaces: Surface[], renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const { view } = this;
    const { repeats, repeated } = (this.levels[this.drawing] ??= new PrepassLevel());
    view.scene = scene;
    view.lookThrough(camera);
    view.width = renderer.domElement?.width ?? 0;
    for (let index = 0; index < surfaces.length; index++) {
      const surface = surfaces[index]!;
      const repeat = (repeats[index] ??= new SurfaceRepeat());
      surface.repeat = fillSurfaceRepeat(repeat, surface, surface.geometry, view) ? repeat : null;
    }
    surfaces.sort(bySurfaceKey);
    repeated.reset();
    mergeRepeats(surfaces, repeated);
  }

  /** @perFrame */
  startDrawing(): void {
    this.drawing++;
  }

  /** @perFrame */
  endDrawing(): void {
    this.drawing--;
  }
}

/** The repeat fields and runs of one prepass, kept from frame to frame. */
class PrepassLevel {
  /** Each surface's repeat fields by its place in the walk. */
  readonly repeats: SurfaceRepeat[] = [];
  readonly repeated = new RepeatedDraws();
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

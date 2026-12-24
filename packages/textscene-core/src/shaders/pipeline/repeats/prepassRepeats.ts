import type * as THREE from 'three';
import { drawSortDepth } from '../drawDepth.js';
import { compareOpaqueOrder } from '../opaqueOrder.js';
import type { Surface } from '../opaqueSurfaces.js';
import { fillSortFields } from '../surfaceSortFields.js';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats } from './repeatRuns.js';
import { repeatMaterialOf } from './repeatSources.js';
import { fillSurfaceRepeat, RepeatView, SurfaceRepeat } from './surfaceRepeat.js';

/** Godot repeats in the prepass too (render_forward_clustered.cpp:1884). */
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
      const rule = repeatMaterialOf(surface.material);
      if (!rule) {
        surface.repeat = null;
        continue;
      }
      surface.repeat = repeats[index] ??= new SurfaceRepeat();
      const depth = drawSortDepth(surface.object, surface.geometry, view);
      fillSurfaceRepeat(surface.repeat, rule, surface, surface.geometry, view, depth);
    }
    fillSortFields(surfaces, camera);
    surfaces.sort(compareOpaqueOrder);
    repeated.reset();
    mergeRepeats(surfaces, repeated);
    view.scene = null;
  }

  /** @perFrame */
  startDrawing(): void {
    this.drawing++;
  }

  /**
   * Lets go of the runs drawn, as a nested level may never merge again.
   * @perFrame
   */
  endDrawing(): void {
    this.levels[--this.drawing]!.repeated.reset();
  }
}

/** The repeat fields and runs of one prepass, kept from frame to frame. */
class PrepassLevel {
  /** Each surface's repeat fields by its place in the walk. */
  readonly repeats: SurfaceRepeat[] = [];
  readonly repeated = new RepeatedDraws();
}

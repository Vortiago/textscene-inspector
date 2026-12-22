import type * as THREE from 'three';
import { compareSurfaceKeys } from '../../../godot/rendering/surfaceRepeats.js';
import { compareMaterialOrder, groupOrderOf } from '../opaqueOrder.js';
import type { Surface } from '../opaqueSurfaces.js';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats } from './repeatRuns.js';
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
      const repeat = (repeats[index] ??= new SurfaceRepeat());
      surface.repeat = fillSurfaceRepeat(repeat, surface, surface.geometry, view) ? repeat : null;
      // Once a surface, not in the sort: the walk up the ancestors would run at each comparison.
      surface.groupOrder = groupOrderOf(surface.object);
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
 * The colour pass's opaque order, which Godot's prepass draws (render_forward_clustered.cpp:1882).
 * @perFrame
 */
function bySurfaceKey(a: Surface, b: Surface): number {
  const byGroup = a.groupOrder! - b.groupOrder!;
  if (byGroup !== 0) return byGroup;
  const byStencil = Number(a.material.stencilWrite) - Number(b.material.stencilWrite);
  if (byStencil !== 0) return byStencil;
  if (a.object.renderOrder !== b.object.renderOrder) return a.object.renderOrder - b.object.renderOrder;
  const byMaterial = compareMaterialOrder(a.material, b.material);
  if (byMaterial !== 0) return byMaterial;
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  if (!a.repeat || !b.repeat) return 0;
  return compareSurfaceKeys(a.repeat.key, b.repeat.key);
}

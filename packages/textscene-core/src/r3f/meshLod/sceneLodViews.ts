import type * as THREE from 'three';
import { lodDistanceMultiplier, DEFAULT_MESH_LOD_THRESHOLD } from '../../godot/rendering/meshLod';
import { renderUnderWay } from '../viewportRender/worldRender';

/** What every LOD pick in one render of a scene reads: its main camera, which the shadow passes read too. */
export interface SceneLodView {
  /** Unique to the render, so an instance measures itself once a render. */
  id: number;
  readonly cameraPosition: [number, number, number];
  isOrthogonal: boolean;
  /** The colour pass's multiplier, over the project's 3D scale (renderer_scene_render_rd.cpp:1368-1373). */
  colourMultiplier: number;
  /** The shadow passes' multiplier, which no 3D scale divides (render_forward_clustered.cpp:1518). */
  shadowMultiplier: number;
  meshLodThreshold: number;
  /** The render's target, whose width spreads the threshold; null for the canvas. */
  target: THREE.WebGLRenderTarget | null;
}

/** Written only by `open`, which numbers each render. */
let lastId = 0;

/** The view of each render of one scene under way, the innermost last: a render may nest another. */
export class SceneLodViews {
  /** Pooled by depth, so a render allocates no view. */
  private readonly views: SceneLodView[] = [];
  private depth = 0;

  get current(): SceneLodView | null {
    return this.depth > 0 ? this.views[this.depth - 1]! : null;
  }

  /** @perFrame */
  open(camera: THREE.Camera, target: THREE.WebGLRenderTarget | null): void {
    const view = (this.views[this.depth++] ??= newView());
    const render = renderUnderWay();
    const position = camera.matrixWorld.elements;
    const multiplier = lodDistanceMultiplier(camera.projectionMatrix.elements[0]!);
    view.id = ++lastId;
    view.cameraPosition[0] = position[12]!;
    view.cameraPosition[1] = position[13]!;
    view.cameraPosition[2] = position[14]!;
    view.isOrthogonal = (camera as THREE.OrthographicCamera).isOrthographicCamera === true;
    view.colourMultiplier = Math.fround(multiplier * (1 / (render?.viewport.lodScaling3dScale ?? 1)));
    view.shadowMultiplier = multiplier;
    view.meshLodThreshold =
      render?.probeCapture?.meshLodThreshold ??
      render?.viewport.meshLodThreshold ??
      DEFAULT_MESH_LOD_THRESHOLD;
    view.target = target;
  }

  /** @perFrame */
  close(): void {
    if (this.depth > 0) this.depth--;
  }
}

function newView(): SceneLodView {
  return {
    id: 0,
    cameraPosition: [0, 0, 0],
    isOrthogonal: false,
    colourMultiplier: 1,
    shadowMultiplier: 1,
    meshLodThreshold: DEFAULT_MESH_LOD_THRESHOLD,
    target: null,
  };
}

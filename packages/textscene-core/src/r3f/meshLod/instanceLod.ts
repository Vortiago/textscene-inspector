import * as THREE from 'three';
import {
  lodDistance,
  lodModelScale,
  screenMeshLodThreshold,
  surfaceLodIndex,
} from '../../godot/rendering/meshLod';
import type { SurfaceLod } from '../../resources/meshes/surfaceLods';
import type { SceneLodView, SceneLodViews } from './sceneLodViews';

/** What an instance's LOD pick measures: its world box and its node's world transform. */
export interface LodSubject {
  /** False while the instance cannot be measured, which draws it at full detail. */
  readonly isPlaced: boolean;
  worldBox(target: THREE.Box3): void;
  nodeMatrixWorld(target: THREE.Matrix4): boolean;
}

const f = Math.fround;

/** Scratch for one measurement: an instance measures once a render, one at a time. */
const box = new THREE.Box3();
const matrix = new THREE.Matrix4();
const boxMin: number[] = [0, 0, 0];
const boxMax: number[] = [0, 0, 0];

/** One GeometryInstance3D's pick of each surface's LOD for the render under way. */
export class InstanceLod {
  /** `lod_bias`, which React writes after each commit. */
  bias = 1;
  /** The views of the scene the instance draws in, from its registration until it leaves. */
  views: SceneLodViews | null = null;
  private measuredViewId = 0;
  private colourDistance = 0;
  private shadowDistance = 0;
  private modelScale = 1;

  constructor(private readonly subject: LodSubject) {}

  /** @perFrame */
  pickColourLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null {
    const view = this.measuredView();
    if (!view) return null;
    return this.pickAt(lods, f(this.colourDistance * view.colourMultiplier), view, canvasWidth);
  }

  /**
   * A shadow pass measures as a perspective main camera (render_forward_clustered.cpp:1536).
   * @perFrame
   */
  pickShadowLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null {
    const view = this.measuredView();
    if (!view) return null;
    return this.pickAt(lods, f(this.shadowDistance * view.shadowMultiplier), view, canvasWidth);
  }

  /** @perFrame */
  private pickAt(
    lods: readonly SurfaceLod[],
    distanceThreshold: number,
    view: SceneLodView,
    canvasWidth: number
  ): SurfaceLod | null {
    const threshold = screenMeshLodThreshold(view.meshLodThreshold, view.target?.width ?? canvasWidth);
    if (!(threshold > 0)) return null;
    const index = surfaceLodIndex(lods, f(this.modelScale * this.bias), distanceThreshold, threshold);
    return index === 0 ? null : lods[index - 1]!;
  }

  /**
   * The render's view once this instance is measured in it, or null when it cannot be.
   * @perFrame
   */
  private measuredView(): SceneLodView | null {
    const view = this.views?.current;
    return view && this.measure(view) ? view : null;
  }

  /** @perFrame */
  private measure(view: SceneLodView): boolean {
    if (this.measuredViewId === view.id) return true;
    if (!this.subject.isPlaced || !this.subject.nodeMatrixWorld(matrix)) return false;
    this.subject.worldBox(box);
    if (box.isEmpty()) return false;
    box.min.toArray(boxMin);
    box.max.toArray(boxMax);
    this.colourDistance = lodDistance(boxMin, boxMax, view.cameraPosition, view.isOrthogonal);
    this.shadowDistance = lodDistance(boxMin, boxMax, view.cameraPosition, false);
    this.modelScale = lodModelScale(matrix.elements);
    this.measuredViewId = view.id;
    return true;
  }
}

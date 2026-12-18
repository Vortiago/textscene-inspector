import * as THREE from 'three';
import {
  lodDistance,
  lodModelScale,
  screenMeshLodThreshold,
  surfaceLodIndex,
} from '../../godot/rendering/meshLod';
import type { SurfaceLod } from '../../resources/meshes/surfaceLods';
import type { SceneLodViews } from './sceneLodViews';

/** What an instance's LOD pick measures: its world box and its node's world transform. */
export interface LodSubject {
  /** False while the instance cannot be measured, which draws it at full detail. */
  readonly isPlaced: boolean;
  worldBox(target: THREE.Box3): void;
  nodeMatrixWorld(target: THREE.Matrix4): boolean;
}

/** Scratch for one measurement: an instance measures once a render, one at a time. */
const box = new THREE.Box3();
const matrix = new THREE.Matrix4();
const basis = new Float64Array(9);
const boxMin: number[] = [0, 0, 0];
const boxMax: number[] = [0, 0, 0];

/** One GeometryInstance3D's pick of each surface's LOD for the render under way. */
export class InstanceLod {
  /** `lod_bias`, which React writes after each commit. */
  bias = 1;
  /** The views of the scene the instance draws in, from its registration until it leaves. */
  views: SceneLodViews | null = null;
  private measuredView = 0;
  private colourDistance = 0;
  private shadowDistance = 0;
  private modelScale = 1;

  constructor(private readonly subject: LodSubject) {}

  /**
   * A shadow pass measures as a perspective main camera (render_forward_clustered.cpp:1536).
   * @perFrame
   */
  pick(lods: readonly SurfaceLod[], isShadow: boolean, canvasWidth: number): SurfaceLod | null {
    const view = this.views?.current;
    if (!view || !this.measure(view.id)) return null;
    const threshold = screenMeshLodThreshold(view.meshLodThreshold, view.target?.width ?? canvasWidth);
    if (!(threshold > 0)) return null;
    const distance = isShadow ? this.shadowDistance : this.colourDistance;
    const multiplier = isShadow ? view.shadowMultiplier : view.colourMultiplier;
    const index = surfaceLodIndex(
      lods,
      Math.fround(this.modelScale * this.bias),
      Math.fround(distance * multiplier),
      threshold
    );
    return index === 0 ? null : lods[index - 1]!;
  }

  /** @perFrame */
  private measure(viewId: number): boolean {
    if (this.measuredView === viewId) return true;
    const view = this.views!.current!;
    if (!this.subject.isPlaced || !this.subject.nodeMatrixWorld(matrix)) return false;
    this.subject.worldBox(box);
    if (box.isEmpty()) return false;
    box.min.toArray(boxMin);
    box.max.toArray(boxMax);
    this.colourDistance = lodDistance(boxMin, boxMax, view.cameraPosition, view.isOrthogonal);
    this.shadowDistance = lodDistance(boxMin, boxMax, view.cameraPosition, false);
    const e = matrix.elements;
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 3; column++) basis[row * 3 + column] = e[column * 4 + row]!;
    this.modelScale = lodModelScale(basis);
    this.measuredView = viewId;
    return true;
  }
}

import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Aabb } from '../../godot/math/aabb.js';
import { CMP_EPSILON } from '../../godot/math/math.js';
import { placedMeshFrame } from '../../resources/formats/glb/skinnedMeshSpace.js';
import { surfaceSkinBounds } from '../../resources/meshes/godotSurface.js';
import { transformBox } from '../../shaders/pipeline/transformBox.js';
import { copyAabb } from '../visibilityRange/placements.js';

interface Surface {
  readonly base: THREE.Box3;
  readonly bones: readonly (THREE.Box3 | undefined)[];
}

function boxOf(aabb: Aabb): THREE.Box3 {
  const box = new THREE.Box3();
  copyAabb(box, aabb);
  return box;
}

/** Every nonzero influence contributes the whole vertex to its bone (rendering_server.cpp:923-977). */
function generatedSurface(geometry: THREE.BufferGeometry): Surface {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const positions = geometry.getAttribute('position');
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const bones: THREE.Box3[] = [];
  const point = new THREE.Vector3();
  if (joints && weights) {
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i);
      for (let lane = 0; lane < weights.itemSize; lane++) {
        if (weights.getComponent(i, lane) === 0) continue;
        const index = joints.getComponent(i, lane);
        const box = bones[index];
        if (box) box.expandByPoint(point);
        else bones[index] = new THREE.Box3(point.clone(), point.clone().addScalar(CMP_EPSILON));
      }
    }
  }
  return { base: geometry.boundingBox!, bones };
}

/** Only the bind pose belongs to the shared geometry. */
const surfacesOf = perObject((geometry: THREE.BufferGeometry): Surface[] => {
  const stored = surfaceSkinBounds(geometry);
  if (!stored) return [generatedSurface(geometry)];
  return stored.map(({ surface, bones }) => ({
    base: boxOf(surface),
    bones: bones.map((bone) => {
      const { x, y, z } = bone.size;
      return x === -1 && y === -1 && z === -1 ? undefined : boxOf(bone);
    }),
  }));
});

/** Written by SkinnedBounds.current and valid until its next measurement. */
const matrix = new THREE.Matrix4();
const toLocal = new THREE.Matrix4();
const transformed = new THREE.Box3();
const surfaceBox = new THREE.Box3();

/** Godot merges the transformed boxes of the bones on each surface (mesh_storage.cpp:705-820). */
export class SkinnedBounds {
  private readonly surfaces: Surface[];
  private readonly box = new THREE.Box3();
  private readonly inputs: THREE.Matrix4[];
  private readonly previous: THREE.Matrix4[];
  private readonly mesh?: THREE.SkinnedMesh;
  private readonly frame?: THREE.Object3D;
  private readonly child?: THREE.SkinnedMesh;
  private hasMeasured = false;

  constructor(
    geometry: THREE.BufferGeometry,
    private readonly skeleton: THREE.Skeleton,
    private readonly bindCount: number,
    glb?: { mesh: THREE.SkinnedMesh; owner: THREE.Object3D }
  ) {
    this.surfaces = surfacesOf(geometry);
    this.inputs = skeleton.bones.map((bone) => bone.matrixWorld);
    if (glb) {
      const { mesh, owner } = glb;
      this.mesh = mesh;
      this.inputs.push(...skeleton.boneInverses, mesh.bindMatrix, mesh.bindMatrixInverse);
      if (mesh === owner) this.frame = placedMeshFrame(mesh);
      else this.child = mesh;
      if (this.frame) this.inputs.push(this.frame.matrixWorld);
      if (this.child) this.inputs.push(this.child.matrix);
    }
    this.previous = this.inputs.map(() => new THREE.Matrix4());
  }

  /** @perFrame */
  private changed(): boolean {
    if (!this.hasMeasured) return true;
    for (let i = 0; i < this.inputs.length; i++) {
      if (!this.previous[i]!.equals(this.inputs[i]!)) return true;
    }
    return false;
  }

  /** @perFrame */
  current(): THREE.Box3 {
    if (!this.changed()) return this.box;
    this.hasMeasured = true;
    for (let i = 0; i < this.inputs.length; i++) this.previous[i]!.copy(this.inputs[i]!);
    this.box.makeEmpty();
    if (this.mesh) {
      toLocal.copy(this.mesh.bindMatrixInverse);
      // godotMatrixWorld applies the skeleton frame once. Strip it from the GLB joints here.
      if (this.frame) toLocal.premultiply(matrix.copy(this.frame.matrixWorld).invert());
      if (this.child) toLocal.premultiply(this.child.matrix);
    }
    for (let i = 0; i < this.surfaces.length; i++) {
      const { base, bones } = this.surfaces[i]!;
      if (this.bindCount && bones.length > this.bindCount) continue;
      surfaceBox.makeEmpty();
      for (let j = 0; this.bindCount && j < bones.length; j++) {
        const box = bones[j];
        if (!box) continue;
        const pose = this.skeleton.bones[j]!.matrixWorld;
        if (this.mesh) {
          matrix
            .multiplyMatrices(toLocal, pose)
            .multiply(this.skeleton.boneInverses[j]!)
            .multiply(this.mesh.bindMatrix);
        }
        surfaceBox.union(transformBox(transformed.copy(box), this.mesh ? matrix : pose));
      }
      if (surfaceBox.isEmpty() || surfaceBox.min.equals(surfaceBox.max)) {
        surfaceBox.copy(base);
        if (this.child) transformBox(surfaceBox, this.child.matrix);
      }
      this.box.union(surfaceBox);
    }
    return this.box;
  }
}

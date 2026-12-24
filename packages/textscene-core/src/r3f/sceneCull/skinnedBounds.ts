import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Aabb } from '../../godot/math/aabb.js';
import { CMP_EPSILON } from '../../godot/math/math.js';
import { placedMeshFrame, vertexScaleOf } from '../../resources/formats/glb/skinnedMeshSpace.js';
import { primitiveVertexSubset } from '../../resources/formats/glb/primitiveBounds.js';
import { surfaceBoneCounts, surfaceSkinBounds } from '../../resources/meshes/godotSurface.js';
import { surfaceStartsOf, vertexStageBones } from '../../shaders/spatial/meshAttributes.js';
import { transformBox } from '../../shaders/pipeline/transformBox.js';
import { scaleBox } from '../bounds.js';
import { copyAabb } from '../visibilityRange/placements.js';
import type { SurfacedPart } from '../meshes/meshContent.js';
import { fitSurfaceBox } from '../meshes/surfaceBox.js';

interface Surface {
  readonly base: THREE.Box3;
  readonly bones: readonly (THREE.Box3 | undefined)[];
}

function boxOf(aabb: Aabb): THREE.Box3 {
  const box = new THREE.Box3();
  copyAabb(box, aabb);
  return box;
}

// rendering_server.cpp:923-977
function generatedSurface(
  geometry: THREE.BufferGeometry,
  start: number,
  end: number,
  count?: number,
  subset?: Int32Array
): Surface {
  const positions = geometry.getAttribute('position');
  const skin = count === 0 ? undefined : vertexStageBones(geometry);
  const bones: THREE.Box3[] = new Array(count ?? 0);
  const base = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let at = start; at < end; at++) {
    const i = subset?.[at] ?? at;
    point.fromBufferAttribute(positions, i);
    base.expandByPoint(point);
    if (skin) {
      const { indices, weights } = skin;
      for (let lane = 0; lane < weights.itemSize; lane++) {
        if (weights.getComponent(i, lane) === 0) continue;
        const index = indices.getComponent(i, lane);
        const box = bones[index];
        if (box) box.expandByPoint(point);
        else bones[index] = new THREE.Box3(point.clone(), point.clone().addScalar(CMP_EPSILON));
      }
    }
  }
  fitSurfaceBox(base);
  return { base, bones };
}

/** Only the bind pose belongs to the shared geometry. */
const surfacesOf = perObject((geometry: THREE.BufferGeometry): Surface[] => {
  const positions = geometry.getAttribute('position');
  if (!positions) return [];
  const stored = surfaceSkinBounds(geometry);
  const starts = surfaceStartsOf(geometry);
  const counts = surfaceBoneCounts(geometry);
  return starts.map((start, i) => {
    const saved = stored?.[i];
    if (!saved) {
      const end = starts[i + 1] ?? positions.count;
      return generatedSurface(geometry, start, end, counts?.[i]);
    }
    return {
      base: boxOf(saved.surface),
      bones: saved.bones.map((bone) => {
        const { x, y, z } = bone.size;
        return x === -1 && y === -1 && z === -1 ? undefined : boxOf(bone);
      }),
    };
  });
});

/** One GLB primitive can share a position accessor with others. */
const importedSurfacesOf = perObject((geometry: THREE.BufferGeometry): Surface[] => {
  const subset = primitiveVertexSubset(geometry);
  return subset ? [generatedSurface(geometry, 0, subset.length, undefined, subset)] : surfacesOf(geometry);
});

/** Restore the mesh's surface order after grouping by primitive and skin. */
function meshSurfaces(source: THREE.BufferGeometry | readonly SurfacedPart[]): Surface[] {
  if ('attributes' in source) return surfacesOf(source);
  if (source.length === 1) return surfacesOf(source[0]!.geometry);
  const ordered: Surface[] = [];
  for (const { geometry, surfaceIndices } of source) {
    surfacesOf(geometry).forEach((surface, i) => {
      ordered[surfaceIndices[i]!] = surface;
    });
  }
  return ordered.filter(Boolean);
}

/** Written by SkinnedBounds.current and valid until its next measurement. */
const matrix = new THREE.Matrix4();
const toLocal = new THREE.Matrix4();
const transformed = new THREE.Box3();
const surfaceBox = new THREE.Box3();

// mesh_storage.cpp:705-820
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
    source: THREE.BufferGeometry | readonly SurfacedPart[],
    private readonly skeleton: THREE.Skeleton,
    private readonly bindCount: number,
    glb?: { mesh: THREE.SkinnedMesh; owner: THREE.Object3D }
  ) {
    this.surfaces = glb ? importedSurfacesOf(glb.mesh.geometry) : meshSurfaces(source);
    this.inputs = skeleton.bones.map((bone) => bone.matrixWorld);
    if (glb) {
      const { mesh, owner } = glb;
      this.mesh = mesh;
      this.inputs.push(...skeleton.boneInverses, mesh.bindMatrix, mesh.bindMatrixInverse);
      if (mesh !== owner) this.child = mesh;
      this.frame = placedMeshFrame(owner);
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
      if (this.child) toLocal.premultiply(this.child.matrix);
      // godotMatrixWorld applies the skeleton frame once. Strip it from the GLB joints here.
      if (this.frame) toLocal.premultiply(matrix.copy(this.frame.matrixWorld).invert());
    }
    for (let i = 0; i < this.surfaces.length; i++) {
      const { base, bones } = this.surfaces[i]!;
      if (this.bindCount && bones.length > this.bindCount) {
        // mesh_storage.cpp:812-816
        if (i === 0) {
          this.box.min.setScalar(0);
          this.box.max.setScalar(0);
        }
        continue;
      }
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
        if (this.mesh) scaleBox(surfaceBox, vertexScaleOf(this.mesh));
        if (this.child) transformBox(surfaceBox, this.child.matrix);
      }
      this.box.union(surfaceBox);
    }
    return this.box;
  }
}

import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { SkinDraw } from '../../shaders/pipeline/drawable';

type Primitive = THREE.Points | THREE.LineSegments;

// The mesh reads the same four weights as a triangle with an identity bind in mesh space.
const skinOf = perObject((skeleton: THREE.Skeleton) => {
  const mesh = new THREE.SkinnedMesh(undefined, []);
  mesh.skeleton = skeleton;
  return mesh;
});

const vertex = new THREE.Vector3();
const vertexCount = (draw: Primitive) => draw.geometry.getAttribute('position').count;

/** Only picking needs CPU vertices. Reuse their storage as long as the vertex count stays the same. */
const pickOf = perObject(
  (draw: Primitive) => {
    const positions = new THREE.BufferAttribute(new Float32Array(vertexCount(draw) * 3), 3);
    const geometry = new THREE.BufferGeometry().setAttribute('position', positions);
    const pick =
      draw instanceof THREE.Points ? new THREE.Points(geometry, []) : new THREE.LineSegments(geometry, []);
    return { positions, pick };
  },
  { stamp: vertexCount }
);

/** Let three pick the posed primitive with its usual thresholds, indices and draw range. */
export function raycastSkinnedPrimitive(
  this: Primitive & SkinDraw,
  ray: THREE.Raycaster,
  hits: THREE.Intersection[]
): void {
  const { geometry, godotSkeleton } = this;
  if (!godotSkeleton || !geometry.hasAttribute('skinIndex') || !geometry.hasAttribute('skinWeight')) {
    const native = this instanceof THREE.Points ? THREE.Points.prototype : THREE.LineSegments.prototype;
    native.raycast.call(this, ray, hits);
    return;
  }
  const { positions, pick } = pickOf(this);
  const mesh = skinOf(godotSkeleton);
  const empty = mesh.geometry;
  try {
    mesh.geometry = geometry;
    mesh.morphTargetInfluences = this.morphTargetInfluences;
    for (let i = 0; i < positions.count; i++) {
      mesh.getVertexPosition(i, vertex);
      positions.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
  } finally {
    mesh.geometry = empty;
    mesh.morphTargetInfluences = undefined;
  }
  pick.geometry.setIndex(geometry.index);
  pick.geometry.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  pick.geometry.computeBoundingSphere();
  pick.matrixWorld.copy(this.matrixWorld);
  pick.scale.copy(this.scale);
  const first = hits.length;
  try {
    pick.raycast(ray, hits);
  } finally {
    pick.geometry.setIndex(null);
  }
  for (let i = first; i < hits.length; i++) hits[i]!.object = this;
}

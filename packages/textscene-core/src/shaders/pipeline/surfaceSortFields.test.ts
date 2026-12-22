import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { visibleSurfaces, type Surface } from './opaqueSurfaces';
import { fillSortFields } from './surfaceSortFields';

const MATERIAL = new THREE.MeshBasicMaterial();
const NEAR_Z = 4;
const FAR_Z = -4;

function cameraAtFive(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  return camera;
}

function meshAt(z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), MATERIAL);
  mesh.position.z = z;
  return mesh;
}

function filled(camera: THREE.Camera, ...objects: THREE.Object3D[]): Surface[] {
  const scene = new THREE.Scene();
  scene.add(...objects);
  scene.updateMatrixWorld();
  const surfaces = visibleSurfaces(scene, camera, () => true);
  fillSortFields(surfaces, camera);
  return surfaces;
}

describe('fillSortFields', () => {
  it('gives the nearer surface the lower depth', () => {
    const [near, far] = filled(cameraAtFive(), meshAt(NEAR_Z), meshAt(FAR_Z));

    expect(near!.z).toBeLessThan(far!.z);
  });

  it("gives an instanced and a skinned mesh three's variants", () => {
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), MATERIAL, 1);
    const skinned = Object.assign(meshAt(0), { isSkinnedMesh: true });

    const surfaces = filled(cameraAtFive(), meshAt(0), instanced, skinned);

    expect(surfaces.map(({ materialVariant }) => materialVariant)).toEqual([0, 2, 1]);
  });

  it("gives the nearer surface the lower depth under a reversed depth buffer, as three's list does", () => {
    const camera = Object.assign(cameraAtFive(), { _reversedDepth: true });
    camera.updateProjectionMatrix();

    const [near, far] = filled(camera, meshAt(NEAR_Z), meshAt(FAR_Z));

    expect(near!.z).toBeLessThan(far!.z);
  });
});

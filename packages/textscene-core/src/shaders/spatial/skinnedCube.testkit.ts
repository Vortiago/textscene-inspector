import * as THREE from 'three';

/** Two corners of a unit cube round the origin, on one bone at `z` on the view axis. */
export function skinnedCubeAt(z: number): THREE.SkinnedMesh {
  const geometry = new THREE.BufferGeometry();
  const attribute = (values: readonly number[], itemSize: number) =>
    new THREE.BufferAttribute(new Float32Array(values), itemSize);
  geometry.setAttribute('position', attribute([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], 3));
  geometry.setAttribute('skinIndex', attribute([0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', attribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  const bone = new THREE.Bone();
  bone.position.set(0, 0, z);
  bone.updateMatrixWorld(true);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]), new THREE.Matrix4());
  mesh.skeleton.update();
  return mesh;
}

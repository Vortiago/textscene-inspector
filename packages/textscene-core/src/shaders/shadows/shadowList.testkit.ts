import * as THREE from 'three';
import { castGodotShadows } from './godotCasters';
import { transpileSpatial } from '../spatial/transpileSpatial';
import { ShadowList } from './shadowList';
import { SceneCasters } from './sceneCasters';

export function plainMaterial(): THREE.Material {
  return transpileSpatial('shader_type spatial; void fragment() { ALBEDO = vec3(0.7); }', {
    renderingMethod: 'forward_plus',
  }).material;
}

export function boxes(
  count = 2,
  material = plainMaterial()
): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  const geometry = new THREE.BoxGeometry();
  return Array.from({ length: count }, () => {
    const box = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, material);
    box.position.z = -4;
    box.castShadow = true;
    castGodotShadows(box);
    box.updateMatrixWorld();
    return box;
  });
}

export function shadows(
  scene: THREE.Scene,
  list = new ShadowList(),
  camera: THREE.Camera = new THREE.PerspectiveCamera(60, 1, 0.1, 32)
): ShadowList {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  list.begin(scene, camera, 800);
  list.cull(camera, camera.layers, frustum, new SceneCasters().collect(scene));
  list.merge();
  return list;
}

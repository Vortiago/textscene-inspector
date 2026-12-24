import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { WorldTransforms } from '../sceneCull/worldTransforms.js';
import { fireSceneRender, fireSceneRenderEnd } from './fireSceneRender.js';

/** Tests a draw at the point three projects it, after the scene has culled its instances. */
export function cameraCull(scene: THREE.Scene, camera: THREE.Camera) {
  const transforms = new WorldTransforms(scene);
  const projection = new ProjectedObjects(scene);
  const lists = new WebGLRenderLists(new WebGLProperties());
  const frustum = new THREE.Frustum();
  return (draw: THREE.Object3D) => {
    transforms.update();
    camera.updateMatrixWorld();
    projection.begin(camera, lists, transforms);
    try {
      fireSceneRender(scene, camera);
      const list = lists.get(scene, 0);
      list.init();
      const visible = draw.intersectsFrustum(cameraFrustum(camera, frustum));
      list.finish();
      return visible;
    } finally {
      fireSceneRenderEnd(scene, camera);
      projection.end();
    }
  };
}

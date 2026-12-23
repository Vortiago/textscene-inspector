import type * as THREE from 'three';
import { synthesiseGLBScene } from '../glbRoot';
import type { FakeResourceLoader } from './createFakeResourceLoader';

export function seedGlbInstance(fake: FakeResourceLoader, path: string, glb: THREE.Object3D): void {
  fake.scenes.seed(path, synthesiseGLBScene(path));
  fake.glbMeshes.seed(path, glb);
}

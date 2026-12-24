import { describe, expect, it } from 'vitest';
import { createGLBMesh } from '../glbProcessing';
import { godotScene } from '../godotNodes';
import { NO_SIDECAR } from './noSidecar';
import { skinnedRigGlb } from './skinnedRigGlb';

// Godot 4.6.3 imports these paths under both versions (measured).
describe.each([1, 2])('skinnedRigGlb under naming version %d', (namingVersion) => {
  const pathsOf = async (glb: ArrayBuffer) => {
    const importOptions = { ...NO_SIDECAR.importOptions, namingVersion };
    return godotScene(await createGLBMesh(glb, { ...NO_SIDECAR, importOptions })).map(({ path }) => path);
  };

  it('holds the skeleton in the armature', async () => {
    expect(await pathsOf(skinnedRigGlb([0, 0, 0]))).toEqual([
      'Armature',
      'Armature/Skeleton3D',
      'Armature/Skeleton3D/Body',
    ]);
  });

  it('holds the skeleton at the root for a bare rig', async () => {
    expect(await pathsOf(skinnedRigGlb([0, 0, 0], { isBare: true }))).toEqual([
      'Skeleton3D',
      'Skeleton3D/Body',
    ]);
  });
});

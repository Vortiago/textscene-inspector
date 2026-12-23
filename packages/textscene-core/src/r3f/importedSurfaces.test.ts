import { describe, expect, it } from 'vitest';
import { createGLBMesh, tagImportMaterial } from '../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';
import { importedSurfacesOf } from './importedSurfaces';
import { rigScene } from './internal/glb-scene-root/rigScene.testkit';

/** The material files of the surfaces of the node at `path`, in a scene of `headings` over a glTF. */
async function filesAt(path: string, headings = '') {
  const glb = await createGLBMesh(
    nodesGlb([
      { name: 'Body', mesh: 0 },
      { name: 'Pair', mesh: 1 },
    ]),
    NO_SIDECAR
  );
  const body = glb.getObjectByName('Body') as unknown as {
    material: Parameters<typeof tagImportMaterial>[0];
  };
  body.material = body.material.clone();
  tagImportMaterial(body.material, 'res://skin.tres');
  const { tree } = await rigScene(headings, glb);
  return importedSurfacesOf(tree, tree.at(path)!)?.map(({ ref }) => ref) ?? null;
}

describe('importedSurfacesOf', () => {
  it('names the file that the import takes a material from', async () => {
    expect(await filesAt('Root/Model/Body')).toEqual(['res://skin.tres']);
  });

  it('names no file for a surface that keeps the material of the glTF', async () => {
    expect(await filesAt('Root/Model/Pair')).toEqual([undefined, undefined]);
  });

  it('is null for a node that is no imported mesh', async () => {
    expect(await filesAt('Root/Model')).toBeNull();
  });

  it('is null once a heading writes the mesh', async () => {
    expect(await filesAt('Root/Model/Body', '[node name="Body" parent="Model"]\nmesh = null\n')).toBeNull();
  });
});

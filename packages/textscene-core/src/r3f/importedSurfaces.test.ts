import { describe, expect, it } from 'vitest';
import { createGLBMesh, tagImportMaterial } from '../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';
import { importedSurfaceCountOf, importedSurfacesOf } from './importedSurfaces';
import { rigScene } from './internal/glb-scene-root/rigScene.testkit';

/** A scene of `headings` over a glTF whose Body has one surface, Pair two and Empty no mesh. */
async function treeOf(headings: string) {
  const glb = await createGLBMesh(
    nodesGlb([{ name: 'Body', mesh: 0 }, { name: 'Pair', mesh: 1 }, { name: 'Empty' }]),
    NO_SIDECAR
  );
  const body = glb.getObjectByName('Body') as unknown as {
    material: Parameters<typeof tagImportMaterial>[0];
  };
  body.material = body.material.clone();
  tagImportMaterial(body.material, 'res://skin.tres');
  return (await rigScene(headings, glb)).tree;
}

/** The material files of the surfaces of the node at `path`. */
async function filesAt(path: string, headings = '') {
  const tree = await treeOf(headings);
  return importedSurfacesOf(tree, tree.at(path)!)?.map(({ ref }) => ref) ?? null;
}

async function countAt(path: string, headings = '') {
  const tree = await treeOf(headings);
  return importedSurfaceCountOf(tree, tree.at(path)!);
}

describe('importedSurfacesOf', () => {
  it('names the file that the import takes a material from', async () => {
    expect(await filesAt('Root/Model/Body')).toEqual(['res://skin.tres']);
  });

  it('names no file for a surface that keeps the material of the glTF', async () => {
    expect(await filesAt('Root/Model/Pair')).toEqual([undefined, undefined]);
  });

  it('is null for the root of the glTF', async () => {
    expect(await filesAt('Root/Model')).toBeNull();
  });

  it('is null for an imported node that is no mesh', async () => {
    expect(await filesAt('Root/Model/Empty')).toBeNull();
  });

  it('is null once a heading writes the mesh', async () => {
    expect(await filesAt('Root/Model/Body', '[node name="Body" parent="Model"]\nmesh = null\n')).toBeNull();
  });
});

describe('importedSurfaceCountOf', () => {
  it('counts each primitive of an imported mesh', async () => {
    expect(await countAt('Root/Model/Pair')).toBe(2);
  });

  it('is null for an imported node that is no mesh', async () => {
    expect(await countAt('Root/Model/Empty')).toBeNull();
  });

  it('keeps the count of the import once a heading writes the mesh', async () => {
    expect(await countAt('Root/Model/Pair', '[node name="Pair" parent="Model"]\nmesh = null\n')).toBe(2);
  });
});

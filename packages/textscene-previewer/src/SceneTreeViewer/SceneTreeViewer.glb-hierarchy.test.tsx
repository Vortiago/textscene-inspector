import { fireEvent } from '@testing-library/react';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fileBytes } from '@textscene/dev-kit';
import { useSelectedPath } from '../TscnPreviewShell/previewSelection';
import { PAIR_AND_EYE_GLTF, PAIR_ROOT_GLTF } from '../testing/gltfModel.testkit';
import { expandAllRows, renderSceneTree, rowAt, rowPaths, type TreeFiles } from './sceneTree.testkit';

/** Rig, its mesh Torso, and Arm below Torso. */
const RIG_GLB = fileBytes(join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-glb-rig.glb'));

const WRAPPER = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://rig.glb" id="rig"]

[node name="WrapperRoot" instance=ExtResource("rig")]
`;

const FILES: TreeFiles = { 'res://rig.glb': RIG_GLB, 'res://wrapper.tscn': WRAPPER };

async function renderTree(source: string, lastLoaded: string, rootScenePath?: string) {
  const { scene } = await renderSceneTree(source, { files: FILES, rootScenePath });
  await expandAllRows(scene, lastLoaded);
}

describe('<SceneTreeViewer> glTF rows', () => {
  it('lists each node of a glTF the host opens on its own below its Node3D root', async () => {
    await renderTree('', 'Rig/Torso/Arm', 'res://rig.glb');

    expect(rowPaths()).toEqual(['rig', 'rig/Rig', 'rig/Rig/Torso', 'rig/Rig/Torso/Arm']);
    expect(rowAt('rig')!.querySelector('[title="Node3D"]')).not.toBeNull();
  });

  it('lists a node the inheriting scene adds inside the glTF under the glTF node it names', async () => {
    await renderTree(
      `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://rig.glb" id="rig"]

[node name="Rig" instance=ExtResource("rig")]

[node name="Marker" type="Marker3D" parent="Rig/Torso"]
`,
      'Rig/Torso/Arm'
    );

    expect(rowPaths()).toEqual([
      'Rig',
      'Rig/Rig',
      'Rig/Rig/Torso',
      'Rig/Rig/Torso/Arm',
      'Rig/Rig/Torso/Marker',
    ]);
  });

  it('lists the glTF a sub-scene root inherits below the editable node that instances the sub-scene', async () => {
    await renderTree(
      `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://wrapper.tscn" id="wrapper"]

[node name="Main" type="Node3D"]

[node name="Body" parent="." instance=ExtResource("wrapper")]

[editable path="Body"]
`,
      'Body/Rig/Torso/Arm'
    );

    expect(rowPaths()).toEqual([
      'Main',
      'Main/Body',
      'Main/Body/Rig',
      'Main/Body/Rig/Torso',
      'Main/Body/Rig/Torso/Arm',
    ]);
    expect(rowAt('Main/Body')!.querySelector('[title="Node3D"]')).not.toBeNull();
  });

  it('draws a row for each of two children of one name, a host child beside the glTF node', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await renderTree(
      `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://rig.glb" id="rig"]

[node name="Main" type="Node3D"]

[node name="Body" parent="." instance=ExtResource("rig")]

[node name="Rig" type="Node3D" parent="Body"]

[editable path="Body"]
`,
      'Body/Rig/Torso/Arm'
    );

    const duplicateKeys = consoleError.mock.calls.filter(([text]) => String(text).includes('same key'));
    consoleError.mockRestore();
    expect(duplicateKeys).toEqual([]);
  });
});

/** A scene with an editable instance named Model of the glTF at `path`. */
const editableModel = (path: string) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${path}" id="model"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("model")]
[editable path="Model"]`;

const SKIN_FILES: TreeFiles = {
  'res://skin.glb': fileBytes(
    join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-glb-skeleton.glb')
  ),
};

const titleOf = (path: string) => rowAt(path)?.querySelector('[title]')?.getAttribute('title');

describe('<SceneTreeViewer> rows of the parts of a glTF that are no nodes', () => {
  function SelectedPath() {
    return <output data-testid="selected">{useSelectedPath()}</output>;
  }
  const selectedPath = () => document.querySelector('[data-testid="selected"]')!.textContent;

  async function renderPair() {
    const source = editableModel('res://pair.gltf');
    const files = { 'res://pair.gltf': PAIR_AND_EYE_GLTF };
    const { scene } = await renderSceneTree(source, { files, beside: <SelectedPath /> });
    await expandAllRows(scene, 'Model/Pair');
  }

  it('lists each primitive below its mesh node, without an eye', async () => {
    await renderPair();
    expect(rowPaths()).toEqual([
      'Root',
      'Root/Model',
      'Root/Model/Pair',
      'Root/Model/Pair/Halves',
      'Root/Model/Pair/Halves_1',
      'Root/Model/Eye',
    ]);
    expect(titleOf('Root/Model/Pair')).toBe('MeshInstance3D');
    expect(titleOf('Root/Model/Pair/Halves')).toBe('GLBMesh');
    expect(rowAt('Root/Model/Pair/Halves')!.querySelector('[aria-label="Hide node"]')).toBeNull();
  });

  describe('a glTF whose root is the mesh', () => {
    const editable = editableModel('res://root.gltf');
    const files = { 'res://root.gltf': PAIR_ROOT_GLTF };
    const halves = ['Root/Model/Halves', 'Root/Model/Halves_1'];

    it('lists the primitives below an editable instance', async () => {
      const { scene } = await renderSceneTree(editable, { files });
      await expandAllRows(scene, 'Model/Tip');
      expect(rowPaths()).toEqual(['Root', 'Root/Model', 'Root/Model/Tip', ...halves]);
    });

    it('lists no primitive below an instance that hides its nodes', async () => {
      const hiding = editable.replace('[editable path="Model"]', '');
      const { scene } = await renderSceneTree(hiding, { files });
      await expandAllRows(scene, 'Model/Tip');
      expect(rowPaths()).toEqual(['Root', 'Root/Model']);
    });

    it('lists the primitives below the root of the glTF the host opens on its own', async () => {
      const { scene } = await renderSceneTree('', { files, rootScenePath: 'res://root.gltf' });
      await expandAllRows(scene, 'Tip');
      expect(rowPaths()).toEqual(['root', 'root/Tip', 'root/Halves', 'root/Halves_1']);
    });
  });

  it('lists each bone below its skeleton, beside the attachment of the same name', async () => {
    const { scene } = await renderSceneTree(editableModel('res://skin.glb'), { files: SKIN_FILES });
    const skeleton = 'Root/Model/Armature/Skeleton3D';
    await expandAllRows(scene, 'Model/Armature/Skeleton3D');
    expect(titleOf(`${skeleton}/Hip`)).toBe('BoneAttachment3D');
    expect(titleOf(`${skeleton}/Hip@1`)).toBe('GLBBone');
  });

  it('selects the mesh node for a click on a primitive', async () => {
    await renderPair();
    const row = rowAt('Root/Model/Pair/Halves')!.querySelector<HTMLElement>('[role="treeitem"]')!;
    fireEvent.click(row);
    expect(selectedPath()).toBe('Root/Model/Pair');
    expect(rowAt('Root/Model/Pair')!.querySelector('[aria-selected="true"]')).not.toBeNull();
  });

  it('moves the focus through the primitives with the arrow keys', async () => {
    await renderPair();
    const rowOf = (path: string) => rowAt(path)!.querySelector<HTMLElement>('[role="treeitem"]')!;
    rowOf('Root/Model/Pair/Halves').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowOf('Root/Model/Pair/Halves_1'));
    expect(selectedPath()).toBe('Root/Model/Pair');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(rowOf('Root/Model/Pair'));
  });
});

it('shows a writable eye on an editable imported skeleton', async () => {
  const { scene } = await renderSceneTree(editableModel('res://skin.glb'), { files: SKIN_FILES });
  const path = 'Model/Armature/Skeleton3D';
  await expandAllRows(scene, path);
  const row = rowAt('Root/' + path)!;
  expect(row.querySelector('[title="Skeleton3D"]')).not.toBeNull();
  expect(rowAt('Root/' + path + '/Body')).not.toBeNull();
  fireEvent.click(row.querySelector('[aria-label="Hide node"]')!);
  await vi.waitFor(async () => expect(await scene.getNode(path).get('visible')).toBe(false));
});

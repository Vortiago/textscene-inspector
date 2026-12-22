import { fireEvent } from '@testing-library/react';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fileBytes } from '@textscene/dev-kit';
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

it('shows a writable eye on an editable imported skeleton', async () => {
  const files = {
    'res://skin.glb': fileBytes(
      join(import.meta.dirname, '../../../../scenes/fixtures/meshes/unit-glb-skeleton.glb')
    ),
  };
  const { scene } = await renderSceneTree(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://skin.glb" id="skin"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("skin")]
[editable path="Model"]`,
    { files }
  );
  const path = 'Model/Armature/Skeleton3D';
  await expandAllRows(scene, path);
  const row = rowAt('Root/' + path)!;
  expect(row.querySelector('[title="Skeleton3D"]')).not.toBeNull();
  expect(rowAt('Root/' + path + '/Body')).not.toBeNull();
  fireEvent.click(row.querySelector('[aria-label="Hide node"]')!);
  await vi.waitFor(async () => expect(await scene.getNode(path).get('visible')).toBe(false));
});

/**
 * An override of an instanced scene's node, `[node name="Torso" parent="."]`, is no node of the
 * instancing scene: Godot takes the existing node by name (`packed_scene.cpp:280-283`). While the
 * instanced scene is unknown, or missing, nothing can take it, so it and what is written below it
 * draw nothing. A missing instance is a `MissingNode` in the editor (`packed_scene.cpp:267-269`),
 * and a node it cannot find is skipped (`:310`). The host's own children hang below it.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode } from '../parser/types';
import { parsedNode } from '../parser/testing/parserKit';
import { TscnParser } from '../parser/TscnParser';
import { synthesiseGLBScene } from '../resources/processors/createSceneProcessor';
import { contextOver } from './liveSceneTree.testkit';
import { deepestEditableNodeOf } from './editableInstance';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../resources/testing/seedGlbInstance';
import { NodeDispatcher } from './NodeDispatcher';
import { SceneStack } from './testing/SceneStack';
import { settleLoads } from './testing/settleLoads';

import './nodes/index';
import '../nodes/node/index';
import '../nodes/base/node3d/index';
import '../nodes/3d/meshinstance3d/index';

const GLB_PATH = 'res://rig.glb';
const BOX_MESH = { id: 'Box', type: 'BoxMesh', data: {} };

const mesh = (name: string): TscnNode =>
  parsedNode({ name, type: 'MeshInstance3D' }, { mesh: 'SubResource("Box")' });

const rig: TscnNode = {
  ...parsedNode({ name: 'Rig', type: 'Node', instance: 'ExtResource("rig")' }, {}),
  children: [
    { ...parsedNode({ name: 'Torso', type: 'Node' }, {}), overridesExistingNode: true },
    { ...mesh('Hat'), instanceSubPath: 'Torso' },
    mesh('Direct'),
  ],
};

/** The names of the nodes the render mounts a mesh for, in the order found. */
async function drawnMeshes(prepare: (fake: ReturnType<typeof createFakeResourceLoader>) => void) {
  const fake = createFakeResourceLoader();
  prepare(fake);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: [BOX_MESH],
        externalResources: [{ id: 'rig', path: GLB_PATH, type: 'PackedScene' }],
      }}
    >
      <NodeDispatcher nodes={[rig]} />
    </SceneStack>
  );
  await settleLoads();
  return [...new Set(renderer.scene.findAllByType('Mesh').map((m) => m.instance as THREE.Object3D))];
}

describe('an instance whose scene is not loaded', () => {
  it('draws only the host child, not the override or what is written below it, while it loads', async () => {
    const meshes = await drawnMeshes(() => {});

    expect(meshes).toHaveLength(1);
  });

  it('draws the host child and the missing-instance box when the load fails', async () => {
    const meshes = await drawnMeshes((fake) => fake.scenes.seed(GLB_PATH, null));

    expect(meshes).toHaveLength(2);
  });

  it('draws the host child once the GLB is loaded', async () => {
    const meshes = await drawnMeshes((fake) => seedGlbInstance(fake, GLB_PATH, new THREE.Group()));

    expect(meshes).toHaveLength(1);
  });
});

describe('a closed instance whose base GLB has no object', () => {
  const partPath = 'res://part.tscn';
  const part = new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="PackedScene" path="${GLB_PATH}" id="rig"]

[sub_resource type="BoxMesh" id="Box"]

[node name="Part" instance=ExtResource("rig")]

[node name="Leaf" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
`);
  const main = new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="PackedScene" path="${partPath}" id="part"]

[node name="Main" type="Node3D"]

[node name="Part" parent="." instance=ExtResource("part")]
`);
  const model = synthesiseGLBScene(GLB_PATH);

  it.each(['pending', 'failed'])(
    'keeps the direct child mounted and owned by Part while the GLB is %s',
    async (state) => {
      const fake = createFakeResourceLoader();
      fake.scenes.seed(partPath, part);
      fake.scenes.seed(GLB_PATH, model);
      if (state === 'failed') fake.glbMeshes.seed(GLB_PATH, null);
      const renderer = await ReactThreeTestRenderer.create(
        <SceneStack loader={fake.loader} scene={main}>
          <NodeDispatcher nodes={main.nodes} />
        </SceneStack>
      );
      await settleLoads();
      expect(renderer.scene.instance.getObjectByName('Leaf')).toBeDefined();
      const ctx = {
        ...contextOver(main, { [partPath]: part, [GLB_PATH]: model }),
        glbCache: fake.glbMeshes,
      };
      expect(deepestEditableNodeOf('Main/Part/Leaf', main.nodes, ctx, [])).toBe('Main/Part');
    }
  );
});

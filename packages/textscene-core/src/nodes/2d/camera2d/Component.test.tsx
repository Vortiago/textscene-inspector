import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { expect, it } from 'vitest';
import { mutableTransform2D } from '../../../godot/math/transform2d';
import { TscnParser } from '../../../parser/TscnParser';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { snappedCanvasTransformInto } from '../../../r3f/snappedCanvasTransform';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import '../../base/node2d/index.r3f';
import './index.r3f';

// renderer_canvas_cull.cpp:360-363
it.each(['Node2D', 'Camera2D'])('rounds the origin of a %s before it places a child', async (type) => {
  const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="Root" type="Node2D"]
[node name="Parent" type="${type}" parent="."]
position = Vector2(0.4, 0.4)
[node name="Child" type="Node2D" parent="Parent"]
position = Vector2(0.4, 0.4)
`);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack scene={scene} loader={createFakeResourceLoader().loader} workspace="2d">
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
  try {
    const child = renderer.scene.findByProps({ name: 'Child' }).instance as THREE.Object3D;
    child.updateWorldMatrix(true, false);
    expect(snappedCanvasTransformInto(mutableTransform2D(), child)).toMatchObject({ tx: 0, ty: 0 });
  } finally {
    await renderer.unmount();
  }
});

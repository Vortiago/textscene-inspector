import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NodeDispatcher } from './NodeDispatcher';
import { ControlCanvasLayer } from './controls/native/ControlCanvasLayer';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';
import { TscnParser } from '../parser/TscnParser';
import { SceneStack } from './testing/SceneStack';

import './nodes/index';
import './controls/index';
import { settleLoads } from './testing/settleLoads';

/** A `Control` carrying `modulate` above a `CanvasLayer` with a `ColorRect` child. */
const SCENE = `[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="TintedControl" type="Control" parent="."]
modulate = Color(0.5, 0.5, 0.5, 1)
offset_right = 640.0
offset_bottom = 400.0

[node name="ControlLayer" type="CanvasLayer" parent="TintedControl"]

[node name="Fill" type="ColorRect" parent="TintedControl/ControlLayer"]
offset_right = 64.0
offset_bottom = 64.0
color = Color(1, 1, 1, 1)
`;

async function renderScene(): Promise<THREE.Object3D | null> {
  const parsed = new TscnParser().parse(SCENE);
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="2d" loader={fake.loader} scene={parsed}>
      <NodeDispatcher nodes={parsed.nodes} />
      <ControlCanvasLayer nodes={parsed.nodes} />
    </SceneStack>
  );
  await settleLoads();
  const first = (renderer.scene as unknown as { children?: Array<{ instance?: THREE.Object3D }> })
    .children?.[0]?.instance;
  let root: THREE.Object3D | null | undefined = first;
  while (root?.parent) root = root.parent;
  return root ?? null;
}

/** Every drawn mesh's material colour, keyed by the nearest named ancestor. */
function meshColorUnder(root: THREE.Object3D, ancestorName: string): THREE.Color | null {
  let host: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (o.name === ancestorName) host = o;
  });
  if (!host) return null;
  let color: THREE.Color | null = null;
  (host as THREE.Object3D).traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (color === null && mesh.isMesh) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      if (material.color) color = material.color;
    }
  });
  return color;
}

// renderer_canvas_cull.cpp:82,326, canvas_layer.cpp:57-63, canvas_item.cpp:565,264,269
describe('a CanvasLayer severs the inherited modulate chain', () => {
  let root: THREE.Object3D | null = null;
  beforeAll(async () => {
    root = await renderScene();
  });

  it("draws a Control-path layer child UNtinted by its Control ancestor's modulate", () => {
    expect(root).not.toBeNull();
    const color = meshColorUnder(root!, 'ColorRect:Fill');
    expect(color).not.toBeNull();
    // White, not 0.5: the layer's canvas seeds its root items at pure white.
    expect(color!.r).toBeCloseTo(1, 5);
  });
});

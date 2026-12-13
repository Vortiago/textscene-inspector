/**
 * `<CanvasItem2D>` resolves a node's material once, `use_parent_material` walk
 * included, and hands it to the slice's `body`. Polygon2D shows the blend state
 * reaching a rendered material: `blend_mode = 1` (Add) over a translucent fill.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../parser/TscnParser';
import { NodeDispatcher } from '../NodeDispatcher';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { SceneStack } from '../testing/SceneStack';
import { ownerName } from '../lighting2d/testing/lightPassProbe';

import '../nodes/index';
import { settleLoads } from '../testing/settleLoads';
import { loadSimulate } from '../../nodes/2d/cpuparticles2d/simulateModule';

const TRI = 'PackedVector2Array(0, 0, 16, 0, 16, 16)';

async function materialsByNodeName(tscn: string): Promise<Map<string, THREE.MeshBasicMaterial>> {
  const scene = new TscnParser().parse(tscn);
  const fake = createFakeResourceLoader();
  // A sprite slice draws a placeholder with no blend state until its texture
  // loads, so every external image is seeded.
  for (const ext of scene.externalResources) {
    if (ext.type !== 'Texture2D') continue;
    const tex = new THREE.Texture();
    (tex as unknown as { image: { width: number; height: number } }).image = { width: 8, height: 8 };
    fake.textures.seed(ext.path, tex);
  }
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="2d" loader={fake.loader} scene={scene}>
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
  await settleLoads();
  const out = new Map<string, THREE.MeshBasicMaterial>();
  let root: THREE.Object3D | null | undefined = (
    renderer.scene as unknown as { children?: Array<{ instance?: THREE.Object3D }> }
  ).children?.[0]?.instance;
  while (root?.parent) root = root.parent;
  root?.traverse((o) => {
    // The mesh is anonymous; its enclosing CanvasItem group carries the name.
    const owner = ownerName(o);
    if ((o as THREE.Mesh).isMesh && owner) {
      out.set(owner, (o as THREE.Mesh).material as THREE.MeshBasicMaterial);
    }
  });
  return out;
}

// <CPUParticles2D> loads its simulation lazily, so the chunk lands before the first render.
beforeAll(loadSimulate);

describe('<CanvasItem2D> CanvasItemMaterial', () => {
  it('leaves a node with no material on Godot default MIX blending', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="Plain" type="Polygon2D" parent="."]
polygon = ${TRI}
`);
    expect(mats.get('Plain')!.blending).toBe(THREE.NormalBlending);
  });

  it('applies additive blending from blend_mode = 1', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="1"]
blend_mode = 1

[node name="Root" type="Node2D"]

[node name="TopLight" type="Polygon2D" parent="."]
material = SubResource("1")
polygon = ${TRI}
`);
    const mat = mats.get('TopLight')!;
    expect(mat.blending).toBe(THREE.CustomBlending);
    expect(mat.blendEquation).toBe(THREE.AddEquation);
    expect(mat.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(mat.blendDst).toBe(THREE.OneFactor);
  });

  it('applies multiply blending from blend_mode = 3', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="1"]
blend_mode = 3

[node name="Shade" type="Polygon2D" parent="."]
material = SubResource("1")
polygon = ${TRI}
`);
    const mat = mats.get('Shade')!;
    expect(mat.blendSrc).toBe(THREE.DstColorFactor);
    expect(mat.blendDst).toBe(THREE.ZeroFactor);
  });

  it('keeps the material of a chain start and passes it on, even with use_parent_material', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="Add"]
blend_mode = 1

[node name="Root" type="Node2D"]
material = SubResource("Add")
use_parent_material = true

[node name="Child" type="Polygon2D" parent="."]
use_parent_material = true
polygon = ${TRI}

[node name="Plain" type="Node" parent="."]

[node name="Alone" type="Polygon2D" parent="Plain"]
use_parent_material = true
material = SubResource("Add")
polygon = ${TRI}

[node name="Top" type="Polygon2D" parent="."]
top_level = true
use_parent_material = true
material = SubResource("Add")
polygon = ${TRI}

[node name="Empty" type="Node2D" parent="."]

[node name="Masked" type="Polygon2D" parent="Empty"]
use_parent_material = true
material = SubResource("Add")
polygon = ${TRI}
`);
    for (const name of ['Child', 'Alone', 'Top']) expect(mats.get(name)!.blendDst).toBe(THREE.OneFactor);
    expect(mats.get('Masked')!.blending).toBe(THREE.NormalBlending);
  });

  it('inherits the parent material when use_parent_material is set', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="1"]
blend_mode = 1

[node name="Root" type="Node2D"]
material = SubResource("1")

[node name="Child" type="Polygon2D" parent="."]
use_parent_material = true
polygon = ${TRI}
`);
    expect(mats.get('Child')!.blending).toBe(THREE.CustomBlending);
    expect(mats.get('Child')!.blendDst).toBe(THREE.OneFactor);
  });

  it('gives a y-sort-lifted `use_parent_material` item its tree parent’s material, not the sort root’s', async () => {
    // `_collect_ysort_children` hands each child its own material owner (`renderer_canvas_cull.cpp:132`).
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="mul"]
blend_mode = 3

[sub_resource type="CanvasItemMaterial" id="add"]
blend_mode = 1

[node name="Root" type="Node2D"]
y_sort_enabled = true
material = SubResource("mul")

[node name="Parent" type="Node2D" parent="."]
y_sort_enabled = true
material = SubResource("add")

[node name="Child" type="Polygon2D" parent="Parent"]
use_parent_material = true
polygon = ${TRI}
`);
    expect(mats.get('Child')!.blendDst).toBe(THREE.OneFactor);
  });

  it('does NOT inherit without use_parent_material — Godot requires the opt-in', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="1"]
blend_mode = 1

[node name="Root" type="Node2D"]
material = SubResource("1")

[node name="Child" type="Polygon2D" parent="."]
polygon = ${TRI}
`);
    expect(mats.get('Child')!.blending).toBe(THREE.NormalBlending);
  });

  it('applies the blend to EVERY canvas-item slice, not just Polygon2D', async () => {
    // A blend that only reached one slice would silently mis-composite sprites,
    // lines and tilemaps while looking implemented.
    const mats = await materialsByNodeName(`[gd_scene format=3]

[ext_resource type="Texture2D" path="res://textures/sprite2d-marker.png" id="tex"]

[sub_resource type="CanvasItemMaterial" id="1"]
blend_mode = 1

[sub_resource type="SpriteFrames" id="frames"]
animations = [{
"frames": [{
"duration": 1.0,
"texture": ExtResource("tex")
}],
"loop": true,
"name": &"default",
"speed": 5.0
}]

[node name="Root" type="Node2D"]

[node name="Sprite" type="Sprite2D" parent="."]
material = SubResource("1")
texture = ExtResource("tex")

[node name="Line" type="Line2D" parent="."]
material = SubResource("1")
points = PackedVector2Array(0, 0, 32, 32)

[node name="Poly" type="Polygon2D" parent="."]
material = SubResource("1")
polygon = ${TRI}

[node name="Animated" type="AnimatedSprite2D" parent="."]
material = SubResource("1")
sprite_frames = SubResource("frames")

[node name="Particles" type="CPUParticles2D" parent="."]
material = SubResource("1")
`);
    for (const name of ['Sprite', 'Line', 'Poly', 'Animated', 'Particles']) {
      const mat = mats.get(name);
      expect(mat, `${name} should render a mesh`).toBeDefined();
      expect(mat!.blending, `${name} should blend additively`).toBe(THREE.CustomBlending);
      expect(mat!.blendDst, `${name} should blend additively`).toBe(THREE.OneFactor);
    }
  });

  it('draws every light mode as one double-sided transparent pass', async () => {
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="CanvasItemMaterial" id="unshaded"]
light_mode = 1

[sub_resource type="CanvasItemMaterial" id="lightOnly"]
light_mode = 2

[node name="Root" type="Node2D"]

[node name="Normal" type="Polygon2D" parent="."]
polygon = ${TRI}

[node name="Unshaded" type="Polygon2D" parent="."]
material = SubResource("unshaded")
polygon = ${TRI}

[node name="LightOnly" type="Polygon2D" parent="."]
material = SubResource("lightOnly")
polygon = ${TRI}
`);
    for (const name of ['Normal', 'Unshaded', 'LightOnly']) {
      const mat = mats.get(name);
      expect(mat, `${name} should render a mesh`).toBeDefined();
      expect(mat!.transparent, `${name} should blend`).toBe(true);
      expect(mat!.side, `${name} should face both ways`).toBe(THREE.DoubleSide);
      expect(mat!.forceSinglePass, `${name} should draw once`).toBe(true);
    }
  });

  it('ignores a material reference that is not a CanvasItemMaterial', async () => {
    // ShaderMaterial is unimplemented; inventing blend state for it would be
    // worse than Godot's plain default.
    const mats = await materialsByNodeName(`[gd_scene format=3]

[sub_resource type="ShaderMaterial" id="1"]

[node name="Shaded" type="Polygon2D" parent="."]
material = SubResource("1")
polygon = ${TRI}
`);
    expect(mats.get('Shaded')!.blending).toBe(THREE.NormalBlending);
  });
});
